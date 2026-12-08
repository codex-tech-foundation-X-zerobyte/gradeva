insert into auth.users(id,email) values ('00000000-0000-0000-0000-0000000000e1','bursar@x'),('00000000-0000-0000-0000-0000000000e2','parent@x'),('00000000-0000-0000-0000-0000000000e3','par2@x');
insert into members(school_id,user_id,role) values ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000e1','bursar');
insert into parents(id,school_id,user_id,full_name,phone) values ('40000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000e2','Mrs A','2348030000001'),('40000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000e3','Mrs Other','2348030000002');
insert into student_parents(school_id,student_id,parent_id) values ('10000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001');
insert into fee_items(school_id,name,section,amount,session,term,required) values ('10000000-0000-0000-0000-000000000001','Tuition','primary',80000,'2026/2027',2,true),('10000000-0000-0000-0000-000000000001','Books','primary',5000,'2026/2027',2,true),('10000000-0000-0000-0000-000000000001','Trip','primary',9999,'2026/2027',2,false);
insert into payments(school_id,student_id,amount,method,status,session,term) values ('10000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001',40000,'cash','confirmed','2026/2027',2),('10000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001',9000,'cash','awaiting','2026/2027',2);
\echo === 0 no adjustments: due 85000, balance 45000 (awaiting and optional ignored)
select student_due('30000000-0000-0000-0000-000000000001','2026/2027',2) due, student_balance('30000000-0000-0000-0000-000000000001','2026/2027',2) bal;
\echo === 1 bursar adds 10 percent sibling discount + 5000 amount + 12000 brought forward => 85000-8500-5000+12000 = 83500, balance 43500
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000e1',false) \gset
insert into fee_adjustments(school_id,student_id,session,term,kind,value,reason) values
 ('10000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001','2026/2027',2,'discount_percent',10,'Sibling'),
 ('10000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001','2026/2027',2,'discount_amount',5000,'Staff child'),
 ('10000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001','2026/2027',2,'brought_forward',12000,'Term 1 balance');
reset role; select student_due('30000000-0000-0000-0000-000000000001','2026/2027',2) due, student_balance('30000000-0000-0000-0000-000000000001','2026/2027',2) bal;
\echo === 2 full scholarship: 100 percent => only brought forward remains (12000)
insert into fee_adjustments(school_id,student_id,session,term,kind,value,reason) values ('10000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001','2026/2027',2,'discount_percent',95,'Scholarship');
select student_due('30000000-0000-0000-0000-000000000001','2026/2027',2) due;
\echo === 3 rejected: 150 percent, blank reason, negative amount (expect 3 errors)
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000e1',false) \gset
insert into fee_adjustments(school_id,student_id,session,term,kind,value,reason) values ('10000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001','2026/2027',2,'discount_percent',150,'x');
insert into fee_adjustments(school_id,student_id,session,term,kind,value,reason) values ('10000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001','2026/2027',2,'discount_amount',100,'  ');
insert into fee_adjustments(school_id,student_id,session,term,kind,value,reason) values ('10000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001','2026/2027',2,'discount_amount',-5,'neg');
\echo === 4 teacher cannot add; other-school student cannot be adjusted by this bursar (expect 2 errors)
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000d2',false) \gset
insert into fee_adjustments(school_id,student_id,session,term,kind,value,reason) values ('10000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001','2026/2027',2,'discount_amount',1,'t');
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000e1',false) \gset
insert into fee_adjustments(school_id,student_id,session,term,kind,value,reason) values ('10000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000003','2026/2027',2,'discount_amount',1,'cross');
\echo === 5 reads: the child's parent sees 4 rows, another parent 0, teacher 0, bursar 4
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000e2',false) \gset
select count(*) as parent_sees from fee_adjustments;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000e3',false) \gset
select count(*) as other_parent_sees from fee_adjustments;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000d2',false) \gset
select count(*) as teacher_sees from fee_adjustments;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000e1',false) \gset
select count(*) as bursar_sees from fee_adjustments;
\echo === 6 instalments: 50/30/20 ok; 50/30 refused; out-of-order dates refused; parent cannot save; teacher cannot save
select save_instalments('10000000-0000-0000-0000-000000000001','2026/2027',2,'[{"due_date":"2027-01-12","percent":50},{"due_date":"2027-02-09","percent":30},{"due_date":"2027-03-09","percent":20}]');
select save_instalments('10000000-0000-0000-0000-000000000001','2026/2027',2,'[{"due_date":"2027-01-12","percent":50},{"due_date":"2027-02-09","percent":30}]');
select save_instalments('10000000-0000-0000-0000-000000000001','2026/2027',2,'[{"due_date":"2027-02-12","percent":50},{"due_date":"2027-02-09","percent":50}]');
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000e2',false) \gset
select save_instalments('10000000-0000-0000-0000-000000000001','2026/2027',2,'[{"due_date":"2027-01-12","percent":100}]');
select count(*) as parent_reads_plan from instalments;
reset role;
select part, due_date, percent from instalments order by part;
\echo === 7 audit trail rows for adjustments
select action, count(*) from audit_log where action like 'fee_adjustments%' group by 1;
