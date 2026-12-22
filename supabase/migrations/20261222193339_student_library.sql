create index work_private_library_order on learning.work (student, updated_at desc, id desc)
  where assignment is null;

create function public.learning_library(actor uuid, before_time timestamptz, before_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select case when exists (
    select 1 from learning.profiles p where p.id = actor and p.role = 'student' and not p.deleting
  ) then (
    select coalesce(jsonb_agg(to_jsonb(page) order by page.updated_at desc, page.id desc), '[]'::jsonb)
    from (
      select w.id, w.title, w.lines, w.updated_at
      from learning.work w
      where w.student = actor and w.assignment is null
        and (before_time is null or (w.updated_at, w.id) < (before_time, before_id))
      order by w.updated_at desc, w.id desc
      limit 21
    ) page
  ) end;
$$;

revoke all on function public.learning_library(uuid, timestamptz, uuid) from public, anon, authenticated;
grant execute on function public.learning_library(uuid, timestamptz, uuid) to service_role;
