\set S '10000000-0000-0000-0000-000000000001'
\set OWN '00000000-0000-0000-0000-0000000000d1'
\set BUR '00000000-0000-0000-0000-0000000000f1'
insert into auth.users(id,email) values (:'BUR','bursar@x');
insert into members(school_id,user_id,role,full_name) values (:'S',:'BUR','bursar','Bursar');
update schools set current_session='2026/2027', current_term=1 where id = :'S';
insert into fee_items(school_id,name,section,amount,session,term,required) values
  (:'S','Tuition','primary',45000,'2026/2027',1,true),(:'S','Books','primary',8000,'2026/2027',1,true),(:'S','Uniform','nursery',12000,'2026/2027',1,false);
\echo === 0 term arithmetic: 1 to 2, 2 to 3, 3 to term 1 of the next session; and back
select * from next_term_after('2026/2027',1);
select * from next_term_after('2026/2027',2);
select * from next_term_after('2026/2027',3);
select * from previous_term_before('2026/2027',3);
select * from previous_term_before('2026/2027',1);
\echo === 0b refused: a bad session, a bad term
select * from next_term_after('2026-2027',1);
select * from next_term_after('2026/2028',1);
select * from next_term_after('2026/2027',4);
\echo === 1 the owner starts term 2 (dates set); invoices and fees of term 1 are not touched
set role authenticated; select set_config('request.jwt.claim.sub',:'OWN',false) \gset
select start_new_term(:'S','2026/2027',2,'2027-01-08','2027-03-26');
reset role; select current_session, current_term, term_starts, term_ends from schools where id=:'S'; select count(*) as term1_fee_items_untouched from fee_items where session='2026/2027' and term=1;
\echo === 2 starting the same term again, skipping a term, or using stale information is refused
set role authenticated; select set_config('request.jwt.claim.sub',:'OWN',false) \gset
select start_new_term(:'S','2026/2027',2,null,null);
select start_new_term(:'S','2027/2028',1,null,null);
\echo === 3 refused: end before start, a bursar, a teacher, the owner of another school
select start_new_term(:'S','2026/2027',3,'2027-05-01','2027-04-01');
select set_config('request.jwt.claim.sub',:'BUR',false) \gset
select start_new_term(:'S','2026/2027',3,null,null);
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000d2',false) \gset
select start_new_term(:'S','2026/2027',3,null,null);
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000d4',false) \gset
select start_new_term(:'S','2026/2027',3,null,null);
\echo === 4 term 2 has no fees yet, so the due amount is 0; copying brings the old fees across
reset role; select student_due('30000000-0000-0000-0000-000000000001','2026/2027',2) as due_before_copy;
set role authenticated; select set_config('request.jwt.claim.sub',:'BUR',false) \gset
select copy_fees_from_previous(:'S') as copied;
reset role; select student_due('30000000-0000-0000-0000-000000000001','2026/2027',2) as due_after_copy;
\echo === 5 copying twice copies nothing new, and a fee already changed in the new term is kept
update fee_items set amount = 50000 where session='2026/2027' and term=2 and name='Tuition';
set role authenticated; select set_config('request.jwt.claim.sub',:'BUR',false) \gset
select copy_fees_from_previous(:'S') as copied_again;
reset role; select name, amount from fee_items where session='2026/2027' and term=2 and name='Tuition';
\echo === 6 refused: a teacher or another school copying fees
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000d2',false) \gset
select copy_fees_from_previous(:'S');
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000d4',false) \gset
select copy_fees_from_previous(:'S');
\echo === 7 term 3 then the next session: term 3 to term 1 of 2027/2028, and fees copy from term 3
select set_config('request.jwt.claim.sub',:'OWN',false) \gset
select start_new_term(:'S','2026/2027',3,null,null);
select start_new_term(:'S','2027/2028',1,'2027-09-13',null);
reset role; select current_session, current_term, term_starts, term_ends from schools where id=:'S';
set role authenticated; select set_config('request.jwt.claim.sub',:'OWN',false) \gset
select copy_fees_from_previous(:'S') as copied_from_term3_that_has_no_fees;
\echo === 8 a school with no term set is refused, and a read-only school
reset role; update schools set current_session=null, current_term=null where id=:'S';
set role authenticated; select set_config('request.jwt.claim.sub',:'OWN',false) \gset
select start_new_term(:'S','2026/2027',2,null,null);
reset role; update schools set current_session='2026/2027', current_term=1, status='readonly' where id=:'S';
set role authenticated; select set_config('request.jwt.claim.sub',:'OWN',false) \gset
select start_new_term(:'S','2026/2027',2,null,null);
select copy_fees_from_previous(:'S');
