create table learning.worksheet_tutoring (
  student uuid not null references learning.profiles(id) on delete cascade,
  work_id uuid references learning.work(id) on delete cascade,
  proof text not null check (proof ~ '^[a-f0-9]{64}$'),
  skill integer check (skill between 0 and 16),
  corrected boolean not null default false,
  exercise jsonb,
  first_answer boolean,
  answered_at timestamptz,
  solved boolean not null default false,
  shared boolean not null default false,
  shared_corrected boolean not null default false,
  shared_answer boolean,
  shared_solved boolean not null default false,
  unique nulls not distinct (student, work_id, proof),
  check (exercise is null or (skill is not null and corrected)),
  check ((first_answer is null) = (answered_at is null)),
  check (first_answer is null or exercise is not null)
);
create index on learning.worksheet_tutoring (work_id) where work_id is not null;
create index on learning.worksheet_tutoring (student, skill, answered_at) where answered_at is not null;
alter table learning.worksheet_tutoring enable row level security;
revoke all on learning.worksheet_tutoring from public, anon, authenticated;
grant select, insert, update on learning.worksheet_tutoring to service_role;

-- Student drafts and independent work stay private. Turning in an assignment
-- snapshots only tutoring counts; later practice is shared at the next turn-in.
create function learning.share_worksheet_tutoring()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  update learning.worksheet_tutoring t
  set shared = true, shared_corrected = t.corrected,
      shared_answer = t.first_answer, shared_solved = t.solved
  where t.work_id = new.work_id;
  return new;
end $$;
revoke all on function learning.share_worksheet_tutoring() from public, anon, authenticated;
grant execute on function learning.share_worksheet_tutoring() to service_role;
create trigger share_worksheet_tutoring after insert on learning.versions
for each row execute function learning.share_worksheet_tutoring();

create function public.learning_worksheet_tutoring(actor uuid, action text, args jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  account learning.profiles%rowtype;
  attempt learning.worksheet_tutoring%rowtype;
  target_work uuid := (args->>'work')::uuid;
  target_room uuid := (args->>'room')::uuid;
  fingerprint text := args->>'proof';
  predicted integer := (args->>'skill')::integer;
  context jsonb;
  outcome boolean;
begin
  -- Serialize first answers for each student, including across worksheets.
  select * into account from learning.profiles p where p.id = actor for update;
  if account.id is null or account.deleting then return '{"error":"forbidden"}'; end if;

  if action = 'report' then
    if account.role <> 'teacher' or not exists (
      select 1 from learning.classrooms c where c.id = target_room and c.owner = actor
    ) then return '{"error":"forbidden"}'; end if;

    return (with shared as (
      select t.skill, t.shared_corrected, t.shared_answer, t.shared_solved
      from learning.worksheet_tutoring t
      join learning.work w on w.id = t.work_id
      join learning.assignments a on a.id = w.assignment
      where a.room = target_room and t.shared
    )
    select jsonb_build_object(
      'errors', count(*), 'uncertain', count(*) filter (where skill is null),
      'corrected', count(*) filter (where shared_corrected),
      'firstCorrect', count(*) filter (where shared_answer = true),
      'firstIncorrect', count(*) filter (where shared_answer = false),
      'solved', count(*) filter (where shared_solved),
      'predictions', coalesce((select jsonb_agg(to_jsonb(p) order by p.skill) from
        (select skill, count(*) as total from shared where skill is not null group by skill) p), '[]'::jsonb)
    ) from shared);
  end if;

  if account.role <> 'student' then return '{"error":"forbidden"}'; end if;
  if target_work is not null then
    context := public.learning_command(actor, 'work', jsonb_build_object('id',target_work));
    if context ? 'error' then return context; end if;
    if (context->>'readOnly')::boolean then return '{"error":"read-only"}'; end if;
  end if;

  if action in ('check','correct') then
    insert into learning.worksheet_tutoring as t(student, work_id, proof, skill, corrected, exercise)
    values(actor, target_work, fingerprint, predicted, action = 'correct', args->'exercise')
    on conflict (student, work_id, proof) do update set
      corrected = t.corrected or excluded.corrected,
      exercise = coalesce(t.exercise, excluded.exercise)
    returning * into attempt;
    -- Keep the original private correction progress available.
    if action = 'correct' and attempt.skill is not null then
      insert into learning.progress(student, proof, skill)
      values(actor, args->>'progressProof', attempt.skill) on conflict do nothing;
    end if;
  elsif action = 'answer' then
    outcome := (args->>'correct')::boolean;
    update learning.worksheet_tutoring t set
      first_answer = coalesce(t.first_answer, outcome),
      answered_at = coalesce(t.answered_at, clock_timestamp()),
      solved = t.solved or outcome
    where t.student = actor and t.work_id is not distinct from target_work
      and t.proof = fingerprint and t.exercise is not null
    returning * into attempt;
    if not found then return '{"error":"conflict"}'; end if;
    predicted := attempt.skill;
  elsif action = 'state' then
    select * into attempt from learning.worksheet_tutoring t
    where t.student = actor and t.work_id is not distinct from target_work and t.proof = fingerprint;
    predicted := coalesce(attempt.skill, predicted);
  else
    return '{"error":"forbidden"}';
  end if;

  return jsonb_build_object('exercise', attempt.exercise, 'outcomes', coalesce((
    select jsonb_agg(t.first_answer order by t.answered_at, t.proof)
    from (
      select distinct on (proof) proof, first_answer, answered_at
      from learning.worksheet_tutoring t
      where t.student = actor and t.skill = predicted and t.answered_at is not null
      order by proof, answered_at, work_id
    ) t
  ), '[]'::jsonb));
end $$;

revoke all on function public.learning_worksheet_tutoring(uuid,text,jsonb) from public, anon, authenticated;
grant execute on function public.learning_worksheet_tutoring(uuid,text,jsonb) to service_role;
