begin;

alter table learning.profiles
  add column username text unique check (username ~ '^[a-z0-9_]{1,24}$'),
  add column bio text not null default '' check (char_length(bio) <= 160),
  add column pronouns text not null default '' check (char_length(pronouns) <= 40),
  add column share_bio boolean not null default false,
  add column share_pronouns boolean not null default false;

create table learning.profile_photos (
  profile uuid primary key references learning.profiles(id) on delete cascade,
  version uuid not null default gen_random_uuid(),
  bytes bytea not null check (octet_length(bytes) between 1 and 200000)
);
alter table learning.profile_photos enable row level security;
revoke all on learning.profile_photos from public, anon, authenticated;
grant select, insert, update, delete on learning.profile_photos to service_role;

create or replace function public.learning_profile(actor uuid, action text, args jsonb default '{}'::jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  current_profile learning.profiles%rowtype;
  room_id uuid := nullif(args->>'room','')::uuid;
  target uuid := nullif(args->>'target','')::uuid;
begin
  if actor is null then return '{"error":"sign-in"}'; end if;
  if action='save' then
    select * into current_profile from learning.profiles where id=actor for update;
  else
    select * into current_profile from learning.profiles where id=actor;
  end if;

  if action='get' then
    return jsonb_build_object('profile', case when current_profile.id is null then null else
      jsonb_build_object('id',actor,'role',current_profile.role,'name',current_profile.name,'deleting',current_profile.deleting,
        'username',current_profile.username,'bio',current_profile.bio,'pronouns',current_profile.pronouns,
        'shareBio',current_profile.share_bio,'sharePronouns',current_profile.share_pronouns,
        'photo',(select version from learning.profile_photos where profile=actor)) end);
  end if;
  if current_profile.id is null then return '{"error":"onboard"}'; end if;
  if current_profile.deleting then return '{"error":"deleting"}'; end if;

  if action='save' then
    begin
      update learning.profiles set name=args->>'name', username=nullif(lower(args->>'username'),''),
        bio=args->>'bio', pronouns=args->>'pronouns',
        share_bio=(args->>'shareBio')::boolean, share_pronouns=(args->>'sharePronouns')::boolean
      where id=actor;
      if args ? 'photo' then
        if args->>'photo' is null then
          delete from learning.profile_photos where profile=actor;
        else
          insert into learning.profile_photos(profile,bytes) values(actor,decode(args->>'photo','base64'))
          on conflict (profile) do update set bytes=excluded.bytes, version=gen_random_uuid();
        end if;
      end if;
      return '{"ok":true}';
    exception
      when unique_violation then return '{"error":"username-taken"}';
      when check_violation or not_null_violation then return '{"error":"profile-invalid"}';
    end;
  end if;

  if room_id is null and action='photo' and target=actor then
    return coalesce((select jsonb_build_object('content',encode(bytes,'base64'))
      from learning.profile_photos where profile=actor),'{}'::jsonb);
  end if;

  -- Lock the classroom for reads that depend on current membership. The existing
  -- leave, remove and archive commands acquire an update lock on the same row.
  perform 1 from learning.classrooms c where c.id=room_id and not c.archived for share;
  if not found or not exists(select 1 from learning.classrooms c where c.id=room_id
    and (c.owner=actor or exists(select 1 from learning.memberships m
      where m.room=c.id and m.student=actor and m.status='active'))) then
    return '{"error":"forbidden"}';
  end if;

  if action='members' then
    return jsonb_build_object('members',coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'id',p.id,'name',p.name,'username',p.username,'photo',f.version,'role',p.role,
      'bio',case when p.share_bio then nullif(p.bio,'') end,
      'pronouns',case when p.share_pronouns then nullif(p.pronouns,'') end)) order by lower(p.name),p.id)
      from (select student as id from learning.memberships where room=room_id and status='active'
        union select owner from learning.classrooms where id=room_id) people
      join learning.profiles p on p.id=people.id and not p.deleting
      left join learning.profile_photos f on f.profile=p.id
      ),'[]'::jsonb));
  end if;
  if action='photo' then
    return coalesce((select jsonb_build_object('content',encode(f.bytes,'base64'))
      from learning.profile_photos f join learning.profiles p on p.id=f.profile and not p.deleting
      where f.profile=target and (exists(select 1 from learning.memberships m where m.room=room_id and m.student=target and m.status='active')
        or exists(select 1 from learning.classrooms c where c.id=room_id and c.owner=target))), '{}'::jsonb);
  end if;
  return '{"error":"forbidden"}';
end $$;

revoke all on function public.learning_profile(uuid,text,jsonb) from public, anon, authenticated;
grant execute on function public.learning_profile(uuid,text,jsonb) to service_role;

commit;
