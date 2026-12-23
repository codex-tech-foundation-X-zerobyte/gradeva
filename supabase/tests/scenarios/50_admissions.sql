insert into auth.users(id,email) values ('00000000-0000-0000-0000-0000000000a7','reg@x'),('00000000-0000-0000-0000-0000000000a8','t@x'),('00000000-0000-0000-0000-0000000000a9','o2@x');
update schools set status='trial', trial_ends_at=now()+interval '20 days' where slug in ('alpha','beta');
insert into members(school_id,user_id,role) values ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000a7','registrar'),('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000a8','teacher');
\echo === 1 closed by default: public info says closed; applying is refused
set role anon; select name, admissions_open, classes from get_apply_info('alpha');
set role service_role; select submit_application('alpha','Chidi Okafor','2020-05-01','Primary 1','Mrs Okafor','08031234567','hello');
reset role;
\echo === 2 owner opens admissions; a parent applies with a messy phone number
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000d1',false) \gset
update schools set admissions_open = true where slug='alpha'; reset role;
set role anon; select admissions_open from get_apply_info('alpha');
set role service_role; select submit_application('alpha','Chidi Okafor','2020-05-01','Primary 3','Mrs Okafor','0803 123 4567','Please call me') is not null as applied;
reset role; select child_name, parent_phone, status from applications;
\echo === 3 bad input refused with plain messages (name, phone, future date, long note, unknown school)
set role service_role;
select submit_application('alpha','A','2020-05-01','Primary 3','Mrs O','08031234567','');
select submit_application('alpha','Ada Obi','2020-05-01','Primary 3','Mrs O','12345','');
select submit_application('alpha','Ada Obi','2999-01-01','Primary 3','Mrs O','08031234567','');
select submit_application('alpha','Ada Obi','2020-05-01','Primary 3','Mrs O','08031234567',repeat('x',501));
select submit_application('nosuchschool','Ada Obi','2020-05-01','Primary 3','Mrs O','08031234567','');
\echo === 4 a phone number can apply 3 times a day, not 4
select submit_application('alpha','Child Two','2020-05-01','Primary 3','Mrs Okafor','2348031234567','') is not null as second;
select submit_application('alpha','Child Three','2020-05-01','Primary 3','Mrs Okafor','+234 803 123 4567','') is not null as third;
select submit_application('alpha','Child Four','2020-05-01','Primary 3','Mrs Okafor','08031234567','');
\echo === 5 a stranger cannot read applications or call the decision functions
select count(*) from applications;
select admit_application((select id from applications limit 1), '20000000-0000-0000-0000-000000000003', 'ADM/9/001');
reset role;
\echo === 6 the owner and registrar were notified; the demo and a closed school refuse applications
select count(*) as notifications from notifications where title='New admission application';
update schools set is_demo=true, status='readonly' where slug='beta'; update schools set admissions_open=true where slug='beta';
set role service_role; select submit_application('beta','Ada Obi','2020-05-01','Primary 3','Mrs O','08039999999',''); set role anon; select admissions_open from get_apply_info('beta'); reset role;
\echo === 7 who can read: registrar yes, teacher no, other school owner no
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000a7',false) \gset
select count(*) as registrar_sees from applications;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000a8',false) \gset
select count(*) as teacher_sees from applications;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000d4',false) \gset
select count(*) as other_school_sees from applications;
\echo === 8 teacher cannot decide or admit; registrar can waitlist then admit
select decide_application((select id from applications where child_name='Chidi Okafor'),'waitlist','x');
select admit_application((select id from applications where child_name='Chidi Okafor'),'20000000-0000-0000-0000-000000000003','ADM/2026/050');
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000a7',false) \gset
select decide_application((select id from applications where child_name='Chidi Okafor'),'waitlist','Place next term');
select admit_application((select id from applications where child_name='Chidi Okafor'),'20000000-0000-0000-0000-000000000009','ADM/2026/050');
select admit_application((select id from applications where child_name='Chidi Okafor'),'20000000-0000-0000-0000-000000000003','AB');
select admit_application((select id from applications where child_name='Chidi Okafor'),'20000000-0000-0000-0000-000000000003','A1');
select admit_application((select id from applications where child_name='Chidi Okafor'),'20000000-0000-0000-0000-000000000003','ADM/2026/050') is not null as admitted;
select admit_application((select id from applications where child_name='Chidi Okafor'),'20000000-0000-0000-0000-000000000003','ADM/2026/051');
select decide_application((select id from applications where child_name='Chidi Okafor'),'declined','x');
reset role;
select s.full_name, s.admission_no, c.name as class from students s join classes c on c.id=s.class_id where s.admission_no='ADM/2026/050';
select p.full_name, p.phone, (select count(*) from student_parents sp where sp.parent_id=p.id) links from parents p where p.phone='2348031234567';
select status, student_id is not null as linked from applications where child_name='Chidi Okafor';
\echo === 9 a second child of the same parent reuses the parent (no duplicate)
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000a7',false) \gset
select admit_application((select id from applications where child_name='Child Two'),'20000000-0000-0000-0000-000000000003','ADM/2026/052') is not null as admitted2; reset role;
select count(*) as parent_rows_for_phone, (select count(*) from student_parents where parent_id=(select id from parents where phone='2348031234567')) as children from parents where phone='2348031234567';
\echo === 10 cap: 200 waiting applications blocks new ones
insert into applications(school_id,child_name,class_wanted,parent_name,parent_phone) select '10000000-0000-0000-0000-000000000001','Filler '||g,'Primary 1','Parent','2348050000'||lpad(g::text,3,'0') from generate_series(1,200) g;
set role service_role; select submit_application('alpha','Late Child','2020-05-01','Primary 3','Mrs Late','08037777777',''); reset role;
