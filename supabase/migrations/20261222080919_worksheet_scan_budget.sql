create table learning.worksheet_scan_usage (
  account uuid not null references learning.profiles(id) on delete cascade,
  day date not null,
  scans integer not null check (scans between 1 and 10),
  primary key (account, day)
);

alter table learning.worksheet_scan_usage enable row level security;
revoke all on learning.worksheet_scan_usage from public, anon, authenticated;
grant select, insert, update, delete on learning.worksheet_scan_usage to service_role;

create function public.learning_scan_budget(actor uuid, reserve boolean)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  today date := (statement_timestamp() at time zone 'UTC')::date;
  used integer;
  accepted boolean := true;
begin
  if not exists (select from learning.profiles p where p.id = actor and not p.deleting) then
    return jsonb_build_object('error', 'profile');
  end if;
  if reserve then
    insert into learning.worksheet_scan_usage as usage (account, day, scans)
    values (actor, today, 1)
    on conflict (account, day) do update set scans = usage.scans + 1
    where usage.scans < 10
    returning scans into used;
    if used is null then
      used := 10;
      accepted := false;
    end if;
  else
    select scans into used from learning.worksheet_scan_usage where account = actor and day = today;
  end if;
  return jsonb_build_object('remaining', 10 - coalesce(used, 0),
    'resetsAt', ((today + 1)::timestamp at time zone 'UTC'), 'accepted', accepted);
end;
$$;

revoke all on function public.learning_scan_budget(uuid, boolean) from public, anon, authenticated;
grant execute on function public.learning_scan_budget(uuid, boolean) to service_role;
