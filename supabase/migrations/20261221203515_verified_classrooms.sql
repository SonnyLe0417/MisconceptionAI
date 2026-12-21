begin;
create schema if not exists learning;
revoke all on schema learning from public, anon, authenticated;
grant usage on schema learning to service_role;

create table learning.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('teacher','student')),
  name text not null check (char_length(name) between 1 and 80),
  deleting boolean not null default false
);
create table learning.classrooms (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null references learning.profiles(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  description text not null check (char_length(description) <= 1000),
  archived boolean not null default false,
  code_digest text unique check (code_digest ~ '^[a-f0-9]{64}$')
);
create table learning.memberships (
  room uuid references learning.classrooms(id) on delete cascade,
  student uuid references learning.profiles(id) on delete cascade,
  status text not null check (status in ('active','left','removed')),
  primary key (room,student)
);
create index on learning.memberships(student);
create table learning.join_limits (
  actor uuid references learning.profiles(id) on delete cascade,
  window_start timestamptz not null,
  attempts integer not null,
  primary key(actor)
);
create table learning.assignments (
  id uuid primary key default gen_random_uuid(),
  room uuid not null references learning.classrooms(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  instructions text not null check (char_length(instructions) <= 8000),
  due date,
  state text not null default 'draft' check (state in ('draft','published','unpublished','archived'))
);
create index on learning.assignments(room);
create table learning.attachments (
  id uuid primary key default gen_random_uuid(),
  assignment uuid not null references learning.assignments(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 160),
  mime text not null check (mime in ('application/pdf','image/png','image/jpeg')),
  bytes bytea not null check (octet_length(bytes) between 1 and 2000000),
  unique (assignment)
);
create table learning.work (
  id uuid primary key default gen_random_uuid(),
  student uuid not null references learning.profiles(id) on delete cascade,
  assignment uuid references learning.assignments(id) on delete cascade,
  title text not null default 'Independent worksheet',
  lines jsonb not null default '[]' check (jsonb_typeof(lines) = 'array' and jsonb_array_length(lines) <= 20),
  revision integer not null default 0,
  status text not null default 'In Progress' check (status in ('In Progress','Submitted','Needs Revision','Reviewed')),
  updated_at timestamptz not null default now(),
  unique (assignment,student)
);
create index on learning.work(student,updated_at desc);
create table learning.versions (
  work_id uuid references learning.work(id) on delete cascade,
  version integer not null check (version > 0),
  retry uuid not null,
  lines jsonb not null,
  skill integer check (skill between 0 and 16),
  review text check (review in ('Needs Revision','Reviewed')),
  feedback text,
  submitted_at timestamptz not null default now(),
  primary key(work_id,version),
  unique(work_id,retry)
);
create table learning.progress (
  student uuid references learning.profiles(id) on delete cascade,
  proof text not null,
  skill integer not null check (skill between 0 and 16),
  recorded_at timestamptz not null default now(),
  primary key(student,proof)
);

-- Private schema plus RLS and explicit grants. Authenticated browsers cannot
-- query these tables or pass an actor ID to the server-only command function.
do $$
declare t text;
begin
  foreach t in array array['profiles','classrooms','memberships','join_limits','assignments','attachments','work','versions','progress'] loop
    execute format('alter table learning.%I enable row level security',t);
    execute format('revoke all on learning.%I from public, anon, authenticated',t);
    execute format('grant select, insert, update, delete on learning.%I to service_role',t);
  end loop;
end $$;

create or replace function public.learning_command(actor uuid, action text, args jsonb default '{}'::jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  profile learning.profiles%rowtype;
  room learning.classrooms%rowtype;
  assignment learning.assignments%rowtype;
  draft learning.work%rowtype;
  item learning.versions%rowtype;
  requested_id uuid := nullif(args->>'id','')::uuid;
  target uuid;
  owner boolean;
  active boolean;
  n integer;
begin
  if actor is null then return '{"error":"sign-in"}'; end if;
  select * into profile from learning.profiles p where p.id=actor for update;
  if action='onboard' and profile.id is null then
    -- The only caller is the service role after server-side Auth verification.
    insert into learning.profiles(id,role,name)
      values(actor,args->>'role',args->>'name')
      on conflict do nothing;
    select * into profile from learning.profiles p where p.id=actor;
  end if;
  if action in ('profile','onboard') then
    return jsonb_build_object('profile',case when profile.id is null then null
      else jsonb_build_object('id',profile.id,'role',profile.role,'name',profile.name,'deleting',profile.deleting) end);
  end if;
  if profile.id is null then return '{"error":"onboard"}'; end if;
  if action='begin-delete' then
    update learning.profiles p set deleting=true where p.id=actor;
    update learning.classrooms c set archived=true,code_digest=null where c.owner=actor;
    return '{"ok":true}';
  end if;
  if profile.deleting then return '{"error":"deleting"}'; end if;
  if action='rename' then
    update learning.profiles p set name=args->>'name' where p.id=actor;
    return '{"ok":true}';
  end if;
  if action='list' then
    return jsonb_build_object(
      'rooms', coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'description',c.description,'archived',c.archived,'owner',c.owner=actor) order by c.archived,c.name)
        from learning.classrooms c where c.owner=actor or exists
          (select 1 from learning.memberships m where m.room=c.id and m.student=actor and m.status='active')),'[]'::jsonb),
      'independent', coalesce((select jsonb_agg(to_jsonb(w)) from
        (select w.id,w.title,w.updated_at from learning.work w where w.student=actor and w.assignment is null order by w.updated_at desc limit 30) w),'[]'::jsonb),
      'progress', coalesce((select jsonb_agg(to_jsonb(p)) from
        (select p.skill,count(*)::integer as verified from learning.progress p where p.student=actor group by p.skill order by p.skill) p),'[]'::jsonb));
  end if;
  if action='create-room' and profile.role='teacher' then
    insert into learning.classrooms(owner,name,description,code_digest)
      values(actor,args->>'name',args->>'description',args->>'digest') returning * into room;
    return jsonb_build_object('id',room.id);
  end if;
  if action='join' and profile.role='student' then
    insert into learning.join_limits as l(actor,window_start,attempts)
      values(actor,now(),1) on conflict on constraint join_limits_pkey do update
      set attempts=case when l.window_start <= now()-interval '15 minutes' then 1 else l.attempts+1 end,
          window_start=case when l.window_start <= now()-interval '15 minutes' then now() else l.window_start end
      returning attempts into n;
    if n>10 then return '{"error":"rate"}'; end if;
    select * into room from learning.classrooms c where c.code_digest=args->>'digest' and not c.archived for update;
    if room.id is null then return '{"error":"invalid-code"}'; end if;
    insert into learning.memberships as m(room,student,status) values(room.id,actor,'active')
      on conflict on constraint memberships_pkey do update set status='active' where m.status<>'removed';
    if not found then return '{"error":"invalid-code"}'; end if;
    return jsonb_build_object('id',room.id);
  end if;

  if action='independent' and profile.role='student' then
    insert into learning.work(student,title,lines) values(actor,args->>'title',coalesce(args->'lines','[]'::jsonb)) returning * into draft;
    return jsonb_build_object('id',draft.id);
  end if;
  if action in ('work','save','credit','submit') then
    select * into draft from learning.work w where w.id=requested_id and w.student=actor;
    if draft.id is null or profile.role<>'student' then return '{"error":"forbidden"}'; end if;
    if draft.assignment is not null then
      select * into assignment from learning.assignments a where a.id=draft.assignment;
      select * into room from learning.classrooms c where c.id=assignment.room for update;
      select * into assignment from learning.assignments a where a.id=draft.assignment;
      if not exists (select 1 from learning.memberships m where m.room=room.id and m.student=actor and m.status='active') then
        return '{"error":"forbidden"}';
      end if;
      if action<>'work' and (room.archived or assignment.state<>'published') then
        return '{"error":"read-only"}';
      end if;
    end if;
    select * into draft from learning.work w where w.id=requested_id and w.student=actor for update;
    if not found then return '{"error":"forbidden"}'; end if;
    if action='work' then
      return jsonb_build_object('work',to_jsonb(draft),'assignment',case when assignment.state='published' then
        to_jsonb(assignment)||jsonb_build_object('attachment',exists(select 1 from learning.attachments f where f.assignment=assignment.id)) end,
        'readOnly',coalesce(room.archived or assignment.state<>'published',false),
        'versions',coalesce((select jsonb_agg(to_jsonb(v)-'retry' order by v.version desc) from learning.versions v where v.work_id=draft.id),'[]'::jsonb));
    end if;
    if action='credit' then
      insert into learning.progress(student,proof,skill) values(actor,args->>'proof',(args->>'skill')::integer) on conflict do nothing;
      return '{"ok":true}';
    end if;
    if action='submit' and exists (select 1 from learning.versions v where v.work_id=draft.id and v.retry=(args->>'retry')::uuid) then
      return jsonb_build_object('ok',true,'revision',draft.revision);
    end if;
    if draft.revision<>(args->>'revision')::integer then return '{"error":"conflict"}'; end if;
    if action='save' then
      update learning.work w set lines=args->'lines',revision=w.revision+1,updated_at=now() where w.id=draft.id returning w.revision into n;
      return jsonb_build_object('revision',n);
    end if;
    if draft.assignment is null or draft.status not in ('In Progress','Needs Revision') then return '{"error":"read-only"}'; end if;
    insert into learning.versions(work_id,version,retry,lines,skill)
      select draft.id,coalesce(max(v.version),0)+1,(args->>'retry')::uuid,args->'lines',(args->>'skill')::integer
      from learning.versions v where v.work_id=draft.id;
    update learning.work w set lines=args->'lines',status='Submitted',revision=w.revision+1,updated_at=now() where w.id=draft.id returning w.revision into n;
    return jsonb_build_object('ok',true,'revision',n);
  end if;

  if action in ('assignment-start','assignment-state','assignment-edit','attachment','attachment-set','assignment-review','assignment-submissions') then
    select * into assignment from learning.assignments a where a.id=requested_id;
    if not found then return '{"error":"forbidden"}'; end if;
    select * into room from learning.classrooms c where c.id=assignment.room for update;
    select * into assignment from learning.assignments a where a.id=requested_id;
  else
    select * into room from learning.classrooms c where c.id=requested_id for update;
  end if;
  if room.id is null then return '{"error":"forbidden"}'; end if;
  owner := profile.role='teacher' and room.owner=actor;
  active := exists(select 1 from learning.memberships m where m.room=room.id and m.student=actor and m.status='active');
  if not (owner or active) then return '{"error":"forbidden"}'; end if;
  if action='room' then
    return jsonb_build_object('room',to_jsonb(room)-'code_digest'-'owner','owner',owner,'hasCode',owner and room.code_digest is not null,
      'misconceptions',case when owner then coalesce((
        select jsonb_agg(to_jsonb(t) order by t.total desc,t.skill)
        from (select v.skill,count(*)::integer as total from learning.work w
          join learning.assignments a on a.id=w.assignment
          join learning.profiles p on p.id=w.student and not p.deleting
          join lateral (select v.skill from learning.versions v where v.work_id=w.id order by v.version desc limit 1) v on true
          where a.room=room.id and v.skill is not null group by v.skill) t
      ),'[]'::jsonb) end,
      'assignments',coalesce((select jsonb_agg((case when owner or a.state='published' then to_jsonb(a) else to_jsonb(a)-'instructions'-'due' end)||jsonb_build_object(
          'attachment',exists(select 1 from learning.attachments f where f.assignment=a.id),
          'status',case when not owner then coalesce((select w.status from learning.work w where w.assignment=a.id and w.student=actor),'Not Started') end,
          'counts',case when owner then (select jsonb_object_agg(x.status,x.total) from
            (select coalesce(w.status,'Not Started') status,count(*) total from learning.memberships m
             join learning.profiles p on p.id=m.student and not p.deleting
             left join learning.work w on w.assignment=a.id and w.student=m.student
             where m.room=room.id and m.status='active' group by 1) x) end)
           order by a.title) from learning.assignments a where a.room=room.id and
           (owner or a.state='published' or exists(select 1 from learning.work w join learning.versions v on v.work_id=w.id
             where w.assignment=a.id and w.student=actor))),'[]'::jsonb),
      'roster',case when owner then coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'name',p.name,'status',m.status,
        'turnedIn',(select count(*) from learning.work w join learning.assignments a on a.id=w.assignment where a.room=room.id and w.student=p.id and w.status in ('Submitted','Needs Revision','Reviewed')),
        'reviewed',(select count(*) from learning.work w join learning.assignments a on a.id=w.assignment where a.room=room.id and w.student=p.id and w.status='Reviewed')) order by p.name)
        from learning.memberships m join learning.profiles p on p.id=m.student and not p.deleting where m.room=room.id),'[]'::jsonb) end);
  end if;
  if action='attachment' and (owner or assignment.state='published') then
    return coalesce((select jsonb_build_object('name',f.name,'mime',f.mime,'content',encode(f.bytes,'base64'))
      from learning.attachments f where f.assignment=assignment.id),'{"error":"missing"}'::jsonb);
  end if;
  if action='assignment-submissions' and owner then
    return jsonb_build_object('submissions',coalesce((select jsonb_agg(jsonb_build_object('id',w.id,'name',p.name,'status',w.status,
      'versions',(select jsonb_agg(to_jsonb(v)-'retry' order by v.version desc) from learning.versions v where v.work_id=w.id)) order by p.name)
      from learning.work w join learning.profiles p on p.id=w.student and not p.deleting
      where w.assignment=assignment.id and exists(select 1 from learning.versions v where v.work_id=w.id)),'[]'::jsonb));
  end if;
  if action='archive' and owner then
    update learning.classrooms c set archived=(args->>'archived')::boolean,
      code_digest=case when (args->>'archived')::boolean then null else c.code_digest end where c.id=room.id;
    return '{"ok":true}';
  end if;
  if action='leave' and active then
    update learning.memberships m set status='left' where m.room=room.id and m.student=actor;
    return '{"ok":true}';
  end if;
  if action='assignment-start' and active then
    select * into draft from learning.work w where w.assignment=assignment.id and w.student=actor;
    if draft.id is not null and (assignment.state='published' or exists(select 1 from learning.versions v where v.work_id=draft.id)) then
      return jsonb_build_object('id',draft.id);
    end if;
  end if;
  if room.archived then return '{"error":"read-only"}'; end if;
  if action='assignment-start' and active and assignment.state='published' then
    insert into learning.work as w(student,assignment,title) values(actor,assignment.id,assignment.title)
      on conflict on constraint work_assignment_student_key do update set title=w.title returning * into draft;
    return jsonb_build_object('id',draft.id);
  end if;
  if not owner then return '{"error":"forbidden"}'; end if;
  case action
    when 'edit-room' then
      update learning.classrooms c set name=args->>'name',description=args->>'description' where c.id=room.id;
    when 'code' then
      update learning.classrooms c set code_digest=args->>'digest' where c.id=room.id;
    when 'remove' then
      update learning.memberships m set status='removed' where m.room=room.id and m.student=(args->>'student')::uuid;
    when 'assignment-create' then
      insert into learning.assignments(room,title,instructions,due) values(room.id,args->>'title',args->>'instructions',(args->>'due')::date)
        returning * into assignment;
      return jsonb_build_object('id',assignment.id);
    when 'assignment-edit' then
      if assignment.state='archived' then return '{"error":"read-only"}'; end if;
      update learning.assignments a set title=args->>'title',instructions=args->>'instructions',due=(args->>'due')::date where a.id=assignment.id;
    when 'assignment-state' then
      if assignment.state='archived' then return '{"error":"read-only"}'; end if;
      update learning.assignments a set state=args->>'state' where a.id=assignment.id;
    when 'attachment-set' then
      if assignment.state='archived' then return '{"error":"read-only"}'; end if;
      if args->>'content' is null then
        delete from learning.attachments f where f.assignment=assignment.id;
      else
        insert into learning.attachments(assignment,name,mime,bytes) values(assignment.id,args->>'name',args->>'mime',decode(args->>'content','base64'))
          on conflict on constraint attachments_assignment_key do update set name=excluded.name,mime=excluded.mime,bytes=excluded.bytes;
      end if;
    when 'assignment-review' then
      target := (args->>'work')::uuid;
      if assignment.state='archived' then return '{"error":"read-only"}'; end if;
      select * into draft from learning.work w where w.id=target and w.assignment=assignment.id for update;
      if not found or draft.status not in ('Submitted','Reviewed') then return '{"error":"conflict"}'; end if;
      select * into item from learning.versions v where v.work_id=target order by v.version desc limit 1;
      if not found or item.version<>(args->>'version')::integer then return '{"error":"conflict"}'; end if;
      update learning.versions v set review=args->>'status',feedback=args->>'feedback' where v.work_id=target and v.version=item.version;
      update learning.work w set status=args->>'status' where w.id=target;
    else return '{"error":"forbidden"}';
  end case;
  return '{"ok":true}';
end $$;
revoke all on function public.learning_command(uuid,text,jsonb) from public, anon, authenticated;
grant execute on function public.learning_command(uuid,text,jsonb) to service_role;
commit;
