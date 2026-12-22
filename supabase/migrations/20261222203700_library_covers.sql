create table learning.library_covers (
  work uuid primary key references learning.work(id) on delete cascade,
  image bytea not null check (octet_length(image) between 1 and 90000)
);

alter table learning.library_covers enable row level security;
revoke all on learning.library_covers from public, anon, authenticated;
grant select, insert, update, delete on learning.library_covers to service_role;

create or replace function public.learning_library(actor uuid, before_time timestamptz, before_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select case when exists (
    select 1 from learning.profiles p where p.id = actor and p.role = 'student' and not p.deleting
  ) then (
    select coalesce(jsonb_agg(to_jsonb(page) order by page.updated_at desc, page.id desc), '[]'::jsonb)
    from (
      select w.id, w.title, w.lines, w.updated_at, (c.work is not null) as has_cover
      from learning.work w left join learning.library_covers c on c.work = w.id
      where w.student = actor and w.assignment is null
        and (before_time is null or (w.updated_at, w.id) < (before_time, before_id))
      order by w.updated_at desc, w.id desc
      limit 21
    ) page
  ) end;
$$;

create function public.learning_library_save(actor uuid, args jsonb, cover text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  creation jsonb := public.learning_command(actor, 'independent', args);
begin
  if creation ? 'id' then
    insert into learning.library_covers (work, image)
    values ((creation->>'id')::uuid, decode(cover, 'base64'));
  end if;
  return creation;
end;
$$;

create function public.learning_library_item(actor uuid, target uuid, operation text, cover text default null)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  item record;
  bytes bytea;
begin
  select w.id, w.title, w.lines, w.updated_at, (c.work is not null) as has_cover into item
  from learning.work w
  join learning.profiles p on p.id = w.student and p.role = 'student' and not p.deleting
  left join learning.library_covers c on c.work = w.id
  where w.id = target and w.student = actor and w.assignment is null;
  if not found then return null; end if;
  if operation = 'item' then return to_jsonb(item); end if;
  if operation = 'cover' then
    select c.image into bytes from learning.library_covers c where c.work = target;
    return case when bytes is not null then jsonb_build_object('content', encode(bytes, 'base64')) end;
  end if;
  if operation = 'set-cover' then
    insert into learning.library_covers as c (work, image)
    values (target, decode(cover, 'base64'))
    on conflict (work) do update set image = excluded.image;
    return '{"ok":true}';
  end if;
  return null;
end;
$$;

revoke all on function public.learning_library(uuid, timestamptz, uuid) from public, anon, authenticated;
revoke all on function public.learning_library_save(uuid, jsonb, text) from public, anon, authenticated;
revoke all on function public.learning_library_item(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.learning_library(uuid, timestamptz, uuid) to service_role;
grant execute on function public.learning_library_save(uuid, jsonb, text) to service_role;
grant execute on function public.learning_library_item(uuid, uuid, text, text) to service_role;
