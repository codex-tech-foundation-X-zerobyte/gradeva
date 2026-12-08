\set S '10000000-0000-0000-0000-000000000001'
\set OWN '00000000-0000-0000-0000-0000000000d1'
\set TCH '00000000-0000-0000-0000-0000000000d2'
\set PRI '00000000-0000-0000-0000-0000000000a1'
\set PAR '00000000-0000-0000-0000-0000000000a2'
\set AM '30000000-0000-0000-0000-000000000001'
\set CH '30000000-0000-0000-0000-000000000002'
\set C3 '20000000-0000-0000-0000-000000000003'
\set C4 '20000000-0000-0000-0000-000000000004'
insert into auth.users(id,email) values (:'PRI','pri@x'),(:'PAR','par@x');
insert into members(school_id,user_id,role,full_name) values (:'S',:'PRI','principal','Principal Okoro');
update members set full_name = 'Mrs Teacher' where user_id = :'TCH';
insert into parents(id,school_id,user_id,full_name,phone) values ('40000000-0000-0000-0000-0000000000a2',:'S',:'PAR','Parent','2348030000077');
insert into student_parents(school_id,student_id,parent_id) values (:'S',:'AM','40000000-0000-0000-0000-0000000000a2');
\echo === 1 birthdays: Amaka turns 9 today, Chidi tomorrow. The principal sends: only Amaka's parent is greeted
update students set date_of_birth = ((now() at time zone 'Africa/Lagos')::date - interval '9 years')::date where id = :'AM';
update students set date_of_birth = ((now() at time zone 'Africa/Lagos')::date + 1 - interval '8 years')::date where id = :'CH';
set role authenticated; select set_config('request.jwt.claim.sub',:'PRI',false) \gset
select send_birthday_greetings(:'S') as greeted;
reset role; select user_id = :'PAR' as to_the_parent, title from notifications where dedupe_key like 'bday:%';
\echo === 1b a second send the same day greets nobody again; a withdrawn pupil is not greeted; a future date of birth is refused
set role authenticated; select set_config('request.jwt.claim.sub',:'OWN',false) \gset
select send_birthday_greetings(:'S') as greeted_again;
reset role; update students set status = 'withdrawn' where id = :'AM'; delete from notifications where dedupe_key like 'bday:%';
set role authenticated; select set_config('request.jwt.claim.sub',:'OWN',false) \gset
select send_birthday_greetings(:'S') as greeted_when_withdrawn;
reset role; update students set date_of_birth = current_date + 3 where id = :'CH';
\echo === 1c refused: a teacher sending, the other school owner sending
set role authenticated; select set_config('request.jwt.claim.sub',:'TCH',false) \gset
select send_birthday_greetings(:'S');
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000d4',false) \gset
select send_birthday_greetings(:'S');
\echo === 2 staff leave: the teacher asks; the owner and principal are told, the teacher herself is not
select set_config('request.jwt.claim.sub',:'TCH',false) \gset
insert into staff_leave(school_id,kind,from_day,to_day,reason) values (:'S','sick',current_date+5,current_date+7,'Hospital');
reset role; select count(*) as told, bool_and(user_id <> :'TCH') as not_the_teacher from notifications where dedupe_key like 'leave:%';
\echo === 2b refused: end before start, more than 90 days, asking as someone else, approving it herself, a non-staff user
set role authenticated; select set_config('request.jwt.claim.sub',:'TCH',false) \gset
insert into staff_leave(school_id,kind,from_day,to_day) values (:'S','sick',current_date+5,current_date+2);
insert into staff_leave(school_id,kind,from_day,to_day) values (:'S','casual',current_date,current_date+200);
insert into staff_leave(school_id,user_id,kind,from_day,to_day) values (:'S',:'OWN','casual',current_date,current_date+1);
insert into staff_leave(school_id,kind,from_day,to_day,status) values (:'S','casual',current_date,current_date+1,'approved');
update staff_leave set status = 'approved';
select decide_leave((select id from staff_leave limit 1), true);
select set_config('request.jwt.claim.sub',:'PAR',false) \gset
insert into staff_leave(school_id,kind,from_day,to_day) values (:'S','casual',current_date,current_date+1);
\echo === 3 the principal approves; the teacher is told; deciding twice is refused; the teacher sees her own request only
select set_config('request.jwt.claim.sub',:'PRI',false) \gset
select decide_leave((select id from staff_leave limit 1), true, 'Get well soon');
select decide_leave((select id from staff_leave limit 1), false);
reset role; select status, decision_note from staff_leave;
select title, user_id = :'TCH' as to_the_teacher from notifications where dedupe_key like 'leaved:%';
set role authenticated; select set_config('request.jwt.claim.sub',:'TCH',false) \gset
select count(*) as teacher_sees from staff_leave;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000d4',false) \gset
select count(*) as other_school_sees from staff_leave;
\echo === 3b the principal cannot approve their own leave; the owner can; an approved request cannot be cancelled by the teacher
select set_config('request.jwt.claim.sub',:'PRI',false) \gset
insert into staff_leave(school_id,kind,from_day,to_day) values (:'S','casual',current_date+10,current_date+10);
select decide_leave((select id from staff_leave where user_id = :'PRI'), true);
select set_config('request.jwt.claim.sub',:'OWN',false) \gset
select decide_leave((select id from staff_leave where user_id = :'PRI'), true);
select set_config('request.jwt.claim.sub',:'TCH',false) \gset
delete from staff_leave where status = 'approved';
select count(*) as still_there from staff_leave where user_id = :'TCH';
\echo === 3c a waiting request can be withdrawn by its owner
insert into staff_leave(school_id,kind,from_day,to_day) values (:'S','other',current_date+20,current_date+21);
delete from staff_leave where status = 'waiting';
select count(*) as waiting_left from staff_leave where status = 'waiting';
\echo === 3d the staff register accepts the leave status
select set_config('request.jwt.claim.sub',:'OWN',false) \gset
insert into staff_attendance(school_id,user_id,day,status) values (:'S',:'TCH',current_date,'leave') on conflict (school_id,user_id,day) do update set status = excluded.status;
select status from staff_attendance;
\echo === 4 lesson plans: the teacher of Primary 3 writes a draft for a Monday; a non-Monday and a class she does not teach are refused
select set_config('request.jwt.claim.sub',:'TCH',false) \gset
\set MON `psql postgres -Atc "select (date_trunc('week', current_date))::date + 7"`
insert into lesson_plans(school_id,class_id,subject,week_of,topic,objectives) values (:'S',:'C3','Mathematics',:'MON','Equivalent fractions','Find equivalent fractions');
insert into lesson_plans(school_id,class_id,subject,week_of,topic) values (:'S',:'C3','English',:'MON'::date + 1,'Not a Monday');
insert into lesson_plans(school_id,class_id,subject,week_of,topic) values (:'S',:'C4','Mathematics',:'MON','Class not taught');
insert into lesson_plans(school_id,class_id,subject,week_of,topic) values (:'S',:'C3','Mathematics',:'MON','Duplicate');
insert into lesson_plans(school_id,class_id,subject,week_of,topic,status,principal_note) values (:'S',:'C3','Science',:'MON','Sneaky','sent','Great plan');
select status, sent_at is null as not_sent_yet from lesson_plans;
\echo === 5 the teacher sends it: the principal is told and sent_at is set; she can still edit it; she cannot mark it seen herself
update lesson_plans set status = 'sent';
update lesson_plans set topic = 'Equivalent fractions (revised)';
update lesson_plans set status = 'seen', seen_at = now();
reset role; select status, sent_at is not null as has_sent_at from lesson_plans; select count(*) as principal_told from notifications where dedupe_key like 'plan:%' and user_id in (:'OWN',:'PRI');
\echo === 6 the principal marks it seen with a comment; the teacher is told; the teacher can no longer change it
set role authenticated; select set_config('request.jwt.claim.sub',:'PRI',false) \gset
select mark_plan_seen((select id from lesson_plans limit 1), 'Good, add a worked example');
select mark_plan_seen((select id from lesson_plans limit 1));
select set_config('request.jwt.claim.sub',:'TCH',false) \gset
update lesson_plans set topic = 'Changed after seen';
delete from lesson_plans;
reset role; select status, principal_note, topic from lesson_plans; select count(*) as teacher_told from notifications where dedupe_key like 'seen:%' and user_id = :'TCH';
\echo === 7 who can read plans: the teacher her own, another teacher none, the principal all
set role authenticated; select set_config('request.jwt.claim.sub',:'TCH',false) \gset
select count(*) as teacher_reads from lesson_plans;
select set_config('request.jwt.claim.sub',:'PAR',false) \gset
select count(*) as parent_reads from lesson_plans;
select set_config('request.jwt.claim.sub',:'PRI',false) \gset
select count(*) as principal_reads from lesson_plans;
\echo === 8 a draft can be deleted by its teacher; the new modules can be switched off
select set_config('request.jwt.claim.sub',:'TCH',false) \gset
insert into lesson_plans(school_id,class_id,subject,week_of,topic) values (:'S',:'C3','Science',:'MON','A draft');
delete from lesson_plans where topic = 'A draft';
select count(*) as drafts_left from lesson_plans where topic = 'A draft';
select set_config('request.jwt.claim.sub',:'OWN',false) \gset
insert into school_modules(school_id,module,enabled) values (:'S','cbt',false),(:'S','lesson_plans',false) on conflict (school_id,module) do update set enabled = excluded.enabled;
select module, enabled from school_modules order by module;
