\set S '10000000-0000-0000-0000-000000000001'
\set AM '30000000-0000-0000-0000-000000000001'
\set CH '30000000-0000-0000-0000-000000000002'
\set BUR '00000000-0000-0000-0000-0000000000f1'
insert into auth.users(id,email) values (:'BUR','bursar@x');
insert into members(school_id,user_id,role,full_name) values (:'S',:'BUR','bursar','Bursar');
update schools set current_session='2026/2027', current_term=1 where id = :'S';
insert into classes(id,school_id,name,section) values ('20000000-0000-0000-0000-000000000005',:'S','Nursery 1','nursery');
insert into fee_items(school_id,name,section,amount,session,term,required) values
  (:'S','Tuition','primary',45000,'2026/2027',1,true),(:'S','Books','primary',8000,'2026/2027',1,true),(:'S','Uniform','primary',12000,'2026/2027',1,false);
\echo === 1 before issuing, the amount owed follows today's fees: 45000 + 8000 = 53000
select student_due(:'AM','2026/2027',1) as due_live;
\echo === 2 the bursar issues the term's invoices: both pupils, every fee line stored, optional uniform kept but not charged
set role authenticated; select set_config('request.jwt.claim.sub',:'BUR',false) \gset
select * from issue_invoices(:'S', false);
reset role; select class_name, gross, jsonb_array_length(lines) as lines from invoice_snapshots order by student_id;
\echo === 3 fees go up and a pupil changes class; the issued invoice does not move
update fee_items set amount = 50000 where name='Tuition' and school_id=:'S';
update students set class_id='20000000-0000-0000-0000-000000000005' where id=:'CH';
select student_due(:'AM','2026/2027',1) as amaka_still_53000, student_due(:'CH','2026/2027',1) as chidi_still_53000;
\echo === 4 a discount added after issue still applies, because adjustments stay live (10 percent of 53000 = 5300 off)
insert into fee_adjustments(school_id,student_id,session,term,kind,value,reason) values (:'S',:'AM','2026/2027',1,'discount_percent',10,'sibling');
select student_due(:'AM','2026/2027',1) as due_with_discount;
\echo === 5 a pupil admitted after issue has none and pays live fees until issued; issuing without replace adds only that pupil
insert into students(id,school_id,admission_no,full_name,class_id) values ('30000000-0000-0000-0000-0000000000a1',:'S','A9','Late pupil','20000000-0000-0000-0000-000000000003');
select student_due('30000000-0000-0000-0000-0000000000a1','2026/2027',1) as late_pupil_live_58000;
set role authenticated; select set_config('request.jwt.claim.sub',:'BUR',false) \gset
select * from issue_invoices(:'S', false);
reset role; select count(*) as snapshots_now from invoice_snapshots; select gross as amaka_unchanged from invoice_snapshots where student_id=:'AM';
\echo === 6 re-issue everything: now Amaka is 58000 and Chidi follows his new class (Nursery has no fees, so he is skipped and keeps his old invoice)
set role authenticated; select set_config('request.jwt.claim.sub',:'BUR',false) \gset
select * from issue_invoices(:'S', true);
reset role; select s.full_name, i.class_name, i.gross from invoice_snapshots i join students s on s.id = i.student_id order by s.full_name;
\echo === 7 a pupil who left keeps their invoice and is not re-issued
update students set status='withdrawn' where id=:'AM';
update fee_items set amount = 60000 where name='Tuition' and school_id=:'S';
set role authenticated; select set_config('request.jwt.claim.sub',:'BUR',false) \gset
select * from issue_invoices(:'S', true);
reset role; select s.full_name, i.gross from invoice_snapshots i join students s on s.id = i.student_id where s.id in (:'AM','30000000-0000-0000-0000-0000000000a1') order by s.full_name;
\echo === 8 refused: a teacher issuing, the owner of another school, issuing with no fee structure for the term, writing a snapshot by hand
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000d2',false) \gset
select * from issue_invoices(:'S', true);
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000d4',false) \gset
select * from issue_invoices(:'S', true);
select set_config('request.jwt.claim.sub',:'BUR',false) \gset
update invoice_snapshots set gross = 1;
insert into invoice_snapshots(student_id,school_id,session,term,class_name,section,lines,gross) values (:'CH',:'S','2026/2027',2,'x','primary','[]',0);
reset role; update schools set current_term = 2 where id = :'S'; set role authenticated; select set_config('request.jwt.claim.sub',:'BUR',false) \gset
select * from issue_invoices(:'S', false);
\echo === 9 who can read the invoices: bursar and owner yes, teacher no, other school no
select count(*) > 0 as bursar_reads from invoice_snapshots;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000d2',false) \gset
select count(*) as teacher_reads from invoice_snapshots;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000d4',false) \gset
select count(*) as other_school_reads from invoice_snapshots;
\echo === 10 the report-card hold for unpaid fees uses the issued amount too (68000 after the re-issue, nothing paid)
reset role; update schools set current_term = 1 where id = :'S';
select student_balance('30000000-0000-0000-0000-0000000000a1','2026/2027',1) as late_pupil_balance;
