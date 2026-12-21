\set ON_ERROR_STOP on
begin;
insert into auth.users (id,email)
values
 ('09999999-0000-4000-8000-000000000001','teacher-a@example.test'),
 ('09999999-0000-4000-8000-000000000002','teacher-b@example.test'),
 ('09999999-0000-4000-8000-000000000003','student-a@example.test'),
 ('09999999-0000-4000-8000-000000000004','student-b@example.test');

do $$
begin
  assert not has_schema_privilege('authenticated','learning','USAGE');
  assert not has_function_privilege('authenticated','public.learning_command(uuid,text,jsonb)','EXECUTE');
  assert not has_function_privilege('anon','public.learning_command(uuid,text,jsonb)','EXECUTE');
  assert not exists (
    select 1 from pg_tables
    where schemaname='learning' and not rowsecurity
  );
end $$;

set local role service_role;
do $$
declare
  owner_id uuid := '09999999-0000-4000-8000-000000000001';
  other uuid := '09999999-0000-4000-8000-000000000002';
  student uuid := '09999999-0000-4000-8000-000000000003';
  peer uuid := '09999999-0000-4000-8000-000000000004';
  room jsonb;
  second_room jsonb;
  worksheet jsonb;
  draft jsonb;
  private_work jsonb;
  submitted jsonb;
  turn_in jsonb;
  join_code text := repeat('a',64);
  second_code text := repeat('b',64);
begin
  assert public.learning_command(student,'list')->>'error'='onboard';
  perform public.learning_command(owner_id,'onboard','{"name":"Teacher A","role":"teacher"}');
  perform public.learning_command(other,'onboard','{"name":"Teacher B","role":"teacher"}');
  perform public.learning_command(student,'onboard','{"name":"Student A","role":"student"}');
  perform public.learning_command(peer,'onboard','{"name":"Student B","role":"student"}');
  assert public.learning_command(student,'onboard','{"name":"Promote","role":"teacher"}')->'profile'->>'role'='student';
  assert public.learning_command(student,'create-room','{"name":"Forbidden","description":""}')->>'error'='forbidden';
  room := public.learning_command(owner_id,'create-room',jsonb_build_object('name','First room','description','Fixture','digest',join_code));
  second_room := public.learning_command(owner_id,'create-room',jsonb_build_object('name','Second room','description','','digest',second_code));
  assert public.learning_command(other,'room',room)->>'error'='forbidden';
  assert public.learning_command(student,'join',jsonb_build_object('digest',join_code)) = room;
  assert public.learning_command(student,'join',jsonb_build_object('digest',join_code)) = room;
  assert public.learning_command(student,'join',jsonb_build_object('digest',second_code)) = second_room;
  assert jsonb_array_length(public.learning_command(student,'list')->'rooms')=2;
  assert jsonb_array_length(public.learning_command(owner_id,'room',room)->'roster')=1;
  assert public.learning_command(owner_id,'code',room||'{"digest":null}')->>'ok'='true';
  assert public.learning_command(peer,'join',jsonb_build_object('digest',join_code))->>'error'='invalid-code';
  assert public.learning_command(owner_id,'code',room||jsonb_build_object('digest',join_code))->>'ok'='true';
  assert public.learning_command(peer,'join',jsonb_build_object('digest',join_code))=room;
  worksheet:=public.learning_command(owner_id,'assignment-create',room||'{"title":"Fractions","instructions":"Show each step","due":null}');
  assert public.learning_command(student,'assignment-start',worksheet)->>'error'='forbidden';
  assert public.learning_command(other,'assignment-state',worksheet||'{"state":"published"}')->>'error'='forbidden';
  assert public.learning_command(owner_id,'assignment-state',worksheet||'{"state":"published"}')->>'ok'='true';
  assert public.learning_command(owner_id,'attachment-set',worksheet||'{"name":"fixture.pdf","mime":"application/pdf","content":"JVBERi0xLjA="}')->>'ok'='true';
  assert public.learning_command(student,'attachment',worksheet)->>'name'='fixture.pdf';
  assert public.learning_command(other,'attachment',worksheet)->>'error'='forbidden';
  draft:=public.learning_command(student,'assignment-start',worksheet);
  assert draft = public.learning_command(student,'assignment-start',worksheet);
  assert public.learning_command(peer,'work',draft)->>'error'='forbidden';
  assert public.learning_command(owner_id,'work',draft)->>'error'='forbidden';
  assert public.learning_command(student,'save',draft||'{"revision":0,"lines":["3+4","8"]}')->>'revision'='1';
  assert public.learning_command(student,'save',draft||'{"revision":0,"lines":["stale"]}')->>'error'='conflict';
  assert jsonb_array_length(public.learning_command(owner_id,'assignment-submissions',worksheet)->'submissions')=0;
  turn_in := draft||'{"revision":1,"lines":["3+4","8"],"retry":"09999999-0000-4000-8000-000000000011","skill":16}';
  assert public.learning_command(student,'submit',turn_in)->>'ok'='true';
  assert public.learning_command(student,'submit',turn_in)->>'ok'='true';
  submitted:=public.learning_command(owner_id,'assignment-submissions',worksheet)->'submissions'->0;
  assert jsonb_array_length(submitted->'versions')=1;
  assert submitted->>'status'='Submitted';
  assert public.learning_command(other,'assignment-submissions',worksheet)->>'error'='forbidden';
  assert public.learning_command(owner_id,'assignment-review',worksheet||jsonb_build_object('work',draft->>'id','version',1,'status','Needs Revision','feedback','Check the sum.'))->>'ok'='true';
  assert public.learning_command(peer,'submit',turn_in)->>'error'='forbidden';
  assert public.learning_command(student,'submit',draft||'{"revision":2,"lines":["3+4","7"],"retry":"09999999-0000-4000-8000-000000000012","skill":null}')->>'ok'='true';
  submitted:=public.learning_command(owner_id,'assignment-submissions',worksheet)->'submissions'->0;
  assert jsonb_array_length(submitted->'versions')=2;
  assert submitted->'versions'->1->'lines'->>1='8';
  assert public.learning_command(owner_id,'archive',room||'{"archived":true}')->>'ok'='true';
  assert public.learning_command(student,'work',draft)->>'readOnly'='true';
  assert public.learning_command(student,'save',draft||'{"revision":3,"lines":["blocked"]}')->>'error'='read-only';
  assert jsonb_array_length(public.learning_command(owner_id,'assignment-submissions',worksheet)->'submissions'->0->'versions')=2;
  assert public.learning_command(owner_id,'archive',room||'{"archived":false}')->>'ok'='true';
  assert public.learning_command(student,'work',draft)->>'readOnly'='false';
  assert public.learning_command(owner_id,'remove',room||jsonb_build_object('student',student))->>'ok'='true';
  assert public.learning_command(student,'work',draft)->>'error'='forbidden';
  assert public.learning_command(student,'attachment',worksheet)->>'error'='forbidden';
  assert public.learning_command(student,'leave',second_room)->>'ok'='true';
  private_work:=public.learning_command(student,'independent','{"title":"Private worksheet"}');
  assert public.learning_command(owner_id,'work',private_work)->>'error'='forbidden';
  assert public.learning_command(student,'credit',private_work||'{"proof":"fixture-proof","skill":16}')->>'ok'='true';
  assert public.learning_command(student,'credit',private_work||'{"proof":"fixture-proof","skill":16}')->>'ok'='true';
  assert public.learning_command(student,'list')->'progress'->0->>'verified'='1';
  assert public.learning_command(student,'begin-delete')->>'ok'='true';
  assert public.learning_command(student,'work',private_work)->>'error'='deleting';
  for i in 1..9 loop
    assert public.learning_command(peer,'join',jsonb_build_object('digest',repeat('z',64)))->>'error' in ('invalid-code','rate');
  end loop;
  assert public.learning_command(peer,'join',jsonb_build_object('digest',repeat('z',64)))->>'error'='rate';
end $$;
reset role;
delete from auth.users where id='09999999-0000-4000-8000-000000000003';
do $$
begin
  assert not exists(select 1 from learning.work where student='09999999-0000-4000-8000-000000000003');
  assert not exists(select 1 from learning.progress where student='09999999-0000-4000-8000-000000000003');
end $$;
rollback;
select 'PASS private grants, roles, classmates, versions, archives, rates and deletion';
