insert into auth.users(id,email) values ('00000000-0000-0000-0000-0000000000a1','s@x'),('00000000-0000-0000-0000-0000000000d5','reg@x');
insert into platform_admins values ('00000000-0000-0000-0000-0000000000a1','super');
insert into members(school_id,user_id,role) values ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000d5','registrar');
\echo === 1 teacher tries to withdraw a pupil (expect not allowed)
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000d2',false) \gset
select leave_school('30000000-0000-0000-0000-000000000001','withdrawn','x');
\echo === 2 other school owner (expect not allowed)
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000d4',false) \gset
select leave_school('30000000-0000-0000-0000-000000000001','withdrawn','x');
\echo === 3 registrar withdraws; wrong reason refused; second leave refused
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000d5',false) \gset
select leave_school('30000000-0000-0000-0000-000000000001','graduated','x');
select leave_school('30000000-0000-0000-0000-000000000001','transferred','Moved to Lagos');
select leave_school('30000000-0000-0000-0000-000000000001','withdrawn','again');
reset role; select admission_no,status,class_id is null as no_class from students order by 1;
\echo === 4 trigger: giving a left pupil a class is ignored
update students set class_id='20000000-0000-0000-0000-000000000003' where admission_no='A1'; select class_id is null as still_no_class from students where admission_no='A1';
\echo === 5 reinstate: other-school class refused, own class ok
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000d5',false) \gset
select reinstate_student('30000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000009');
select reinstate_student('30000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000004');
reset role; select admission_no,status,class_id is not null as has_class from students where admission_no='A1';
\echo === 6 platform list counts active pupils only (Alpha has A1 active, A2 withdrawn)
update students set status='withdrawn' where admission_no='A2';
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000a1',false) \gset
select slug, student_count from admin_schools() order by slug; reset role;
select action, detail->>'note' as note from audit_log where action like 'students:%' order by created_at;
