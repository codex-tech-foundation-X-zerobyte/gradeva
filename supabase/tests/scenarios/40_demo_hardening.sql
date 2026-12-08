insert into auth.users(id,email) values ('00000000-0000-0000-0000-0000000000f1','demo-owner@x'),('00000000-0000-0000-0000-0000000000f2','demo-bursar@x');
insert into schools(id,slug,name,type,state,owner_id,status,is_demo) values ('10000000-0000-0000-0000-0000000000dd','demo','Demo School','nursery_primary','Anambra','00000000-0000-0000-0000-0000000000f1','readonly',true);
insert into members(school_id,user_id,role) values ('10000000-0000-0000-0000-0000000000dd','00000000-0000-0000-0000-0000000000f1','owner'),('10000000-0000-0000-0000-0000000000dd','00000000-0000-0000-0000-0000000000f2','bursar');
insert into classes(id,school_id,name,section) values ('20000000-0000-0000-0000-0000000000dd','10000000-0000-0000-0000-0000000000dd','Primary 1','primary');
insert into students(id,school_id,admission_no,full_name,class_id) values ('30000000-0000-0000-0000-0000000000dd','10000000-0000-0000-0000-0000000000dd','D1','Demo Pupil','20000000-0000-0000-0000-0000000000dd');
\echo === A visitor (not signed in): dangerous functions refused, public lookups work
set role anon;
select notify_users('10000000-0000-0000-0000-0000000000dd','{00000000-0000-0000-0000-0000000000f1}','Fake','Click http://evil','http://evil','k');
select next_receipt_no('10000000-0000-0000-0000-0000000000dd');
select student_balance('30000000-0000-0000-0000-0000000000dd','2026/2027',1);
select report_card('30000000-0000-0000-0000-0000000000dd','2026/2027',1);
select slug_available('newschool') as slug_ok;
select name as public_name from get_school_public('demo');
reset role;
\echo === B signed-in user: internal functions refused
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000f1',false) \gset
select notify_users('10000000-0000-0000-0000-0000000000dd','{00000000-0000-0000-0000-0000000000f1}','Fake','x','http://evil','k');
select next_receipt_no('10000000-0000-0000-0000-0000000000dd');
select student_due('30000000-0000-0000-0000-0000000000dd','2026/2027',1);
\echo === C normal use still works for a signed-in member (RLS helpers run): sees own school pupil
select count(*) as pupils_visible from students;
select has_role('10000000-0000-0000-0000-0000000000dd', array['owner']) as is_owner;
\echo === D demo owner cannot change the school, open a ticket, finish setup, set hold flag, or un-demo it
update schools set name='Hacked' where slug='demo'; select name from schools where slug='demo';
update schools set is_demo=false, status='active' where slug='demo';
insert into tickets(school_id,subject,created_by) values ('10000000-0000-0000-0000-0000000000dd','spam',auth.uid());
select complete_setup('10000000-0000-0000-0000-0000000000dd');
select set_hold_for_fees('10000000-0000-0000-0000-0000000000dd', true);
\echo === E demo bursar cannot record a payment, change a pupil, or add a discount
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000f2',false) \gset
select record_payment('30000000-0000-0000-0000-0000000000dd', 5000, 'cash');
insert into fee_adjustments(school_id,student_id,session,term,kind,value,reason) values ('10000000-0000-0000-0000-0000000000dd','30000000-0000-0000-0000-0000000000dd','2026/2027',1,'discount_amount',100,'x');
update students set full_name='Changed' where admission_no='D1';
reset role;
select name, status, is_demo from schools where slug='demo'; select full_name from students where admission_no='D1'; select count(*) as tickets, (select count(*) from payments) as payments, (select count(*) from fee_adjustments) as adj from tickets;
\echo === F server (service role) can still run internal functions
set role service_role; select next_receipt_no('10000000-0000-0000-0000-0000000000dd') as receipt_no; reset role;
