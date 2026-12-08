\set ON_ERROR_STOP 0
insert into auth.users(id,email) values ('00000000-0000-0000-0000-0000000000d1','own@x'),('00000000-0000-0000-0000-0000000000d2','t1@x'),('00000000-0000-0000-0000-0000000000d3','t2@x'),('00000000-0000-0000-0000-0000000000d4','o2@x');
insert into schools(id,slug,name,type,state,owner_id,status,trial_ends_at) values
 ('10000000-0000-0000-0000-000000000001','alpha','Alpha','nursery_primary','Anambra','00000000-0000-0000-0000-0000000000d1','trial',now()+interval '20 days'),
 ('10000000-0000-0000-0000-000000000002','beta','Beta','nursery_primary','Enugu','00000000-0000-0000-0000-0000000000d4','trial',now()+interval '20 days');
insert into members(school_id,user_id,role) values ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000d1','owner'),('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000d2','teacher'),('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000d3','teacher'),('10000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-0000000000d4','owner');
insert into classes(id,school_id,name,section) values ('20000000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000001','Primary 3','primary'),('20000000-0000-0000-0000-000000000004','10000000-0000-0000-0000-000000000001','Primary 4','primary'),('20000000-0000-0000-0000-000000000009','10000000-0000-0000-0000-000000000002','Beta P4','primary');
insert into students(id,school_id,admission_no,full_name,class_id) values
 ('30000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','A1','Amaka','20000000-0000-0000-0000-000000000003'),
 ('30000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','A2','Chidi','20000000-0000-0000-0000-000000000003'),
 ('30000000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000002','B1','Beta kid','20000000-0000-0000-0000-000000000009');
insert into teacher_assignments(school_id,user_id,class_id) values ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000d2','20000000-0000-0000-0000-000000000003');
insert into scores(school_id,student_id,class_id,subject,session,term,ca,exam,status,released) values
 ('10000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003','Maths','2026/2027',1,30,50,'approved',true),
 ('10000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003','Maths','2026/2027',2,35,55,'approved',true),
 ('10000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003','Maths','2026/2027',3,10,10,'draft',false);
\echo === 1 assigned teacher saves ratings (expect ok)
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000d2',false) \gset
select save_ratings('30000000-0000-0000-0000-000000000001','2026/2027',1,'{"Neatness":5,"Punctuality":4}');
\echo === 2 other teacher (expect not allowed)
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000d3',false) \gset
select save_ratings('30000000-0000-0000-0000-000000000001','2026/2027',1,'{"Neatness":1}');
\echo === 3 bad item and bad rating (expect two check errors)
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000d2',false) \gset
select save_ratings('30000000-0000-0000-0000-000000000001','2026/2027',1,'{"Cheating":5}');
select save_ratings('30000000-0000-0000-0000-000000000001','2026/2027',1,'{"Neatness":6}');
\echo === 4 owner reads card: ratings, cumulative (t3 draft must be null), template
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000d1',false) \gset
select r->'ratings' as ratings, r->'cumulative' as cum, r->>'template' as tpl from (select report_card('30000000-0000-0000-0000-000000000001','2026/2027',1) r) x;
update schools set report_template='compact' where slug='alpha';
select report_card('30000000-0000-0000-0000-000000000001','2026/2027',1)->>'template' as tpl_after;
\echo === 5 teacher tries to promote (expect not allowed)
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000d2',false) \gset
select promote_students(array['30000000-0000-0000-0000-000000000001']::uuid[],'20000000-0000-0000-0000-000000000004');
\echo === 6 other school owner tries (expect not allowed)
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000d4',false) \gset
select promote_students(array['30000000-0000-0000-0000-000000000001']::uuid[],'20000000-0000-0000-0000-000000000009');
\echo === 7 owner promotes to a class of another school (expect not allowed) then duplicate ids (expect not allowed)
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000d1',false) \gset
select promote_students(array['30000000-0000-0000-0000-000000000001']::uuid[],'20000000-0000-0000-0000-000000000009');
select promote_students(array['30000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001']::uuid[],'20000000-0000-0000-0000-000000000004');
\echo === 8 owner promotes both (expect 2), then graduates one
select promote_students(array['30000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000002']::uuid[],'20000000-0000-0000-0000-000000000004');
select promote_students(array['30000000-0000-0000-0000-000000000002']::uuid[],null);
reset role;
select admission_no, class_id is not null as has_class, status from students order by admission_no;
select action, detail from audit_log where action like 'students:%' order by action;
