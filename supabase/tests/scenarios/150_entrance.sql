\set S '10000000-0000-0000-0000-000000000001'
\set OWN '00000000-0000-0000-0000-0000000000d1'
\set TCH '00000000-0000-0000-0000-0000000000d2'
\set REG '00000000-0000-0000-0000-0000000000d5'
\set C3 '20000000-0000-0000-0000-000000000003'
insert into auth.users(id,email) values (:'REG','reg@x'); insert into members(school_id,user_id,role) values (:'S',:'REG','registrar');
update schools set current_session = '2026/2027', current_term = 1 where id = :'S';
\echo === 1 the registrar creates an entrance exam. A teacher cannot, and an entrance exam with a class or without a number prefix is refused by the database
set role authenticated; select set_config('request.jwt.claim.sub',:'TCH',false) \gset
insert into cbt_exams(school_id,subject,title,minutes,kind,class_label,number_prefix) values (:'S','Entrance exam','Teacher try',30,'entrance','JSS 1','AL/ENT/2027');
select set_config('request.jwt.claim.sub',:'REG',false) \gset
insert into cbt_exams(school_id,class_id,subject,title,minutes,kind,class_label,number_prefix) values (:'S',:'C3','Entrance exam','With class',30,'entrance','JSS 1','AL/ENT/2027');
insert into cbt_exams(school_id,subject,title,minutes,kind,class_label) values (:'S','Entrance exam','No prefix',30,'entrance','JSS 1');
insert into cbt_exams(school_id,subject,title,minutes,kind,class_label,number_prefix,pass_mark,instructions) values (:'S','Entrance exam','JSS 1 Entrance 2027',30,'entrance','JSS 1','AL/ENT/2027',50,'Answer every question.') returning kind, state, pass_mark;
select id as exam from cbt_exams where kind = 'entrance' \gset
select set_config('request.jwt.claim.sub',:'TCH',false) \gset
select count(*) as teacher_sees_entrance from cbt_exams where kind = 'entrance';
select set_config('request.jwt.claim.sub',:'REG',false) \gset
insert into cbt_questions(exam_id,school_id,position,body,options,answer,marks) values (:'exam',:'S',1,'What is 2+2?','["3","4","5","6"]',1,2),(:'exam',:'S',2,'Which is prime?','["15","21","17","27"]',2,1),(:'exam',:'S',3,'Hexagon sides?','["5","6","7","8"]',1,1);
select cbt_make_ready(:'exam'); select state from cbt_exams where id = :'exam';
reset role;
\echo === 2 adding candidates: two new, one already an applicant, and bad rows (no name, bad phone, no parent name, a repeat). Exam numbers count up. PINs are 8 digits and come back only now
insert into applications(id,school_id,child_name,class_wanted,parent_name,parent_phone) values ('a0000000-0000-0000-0000-000000000001',:'S','Dayo Bello','JSS 1','Mrs Bello','2348030000009');
set role authenticated; select set_config('request.jwt.claim.sub',:'REG',false) \gset
select r->'added'->0->>'exam_no' as no1, r->'added'->0->>'pin' as pin1, r->'added'->1->>'exam_no' as no2, r->'added'->1->>'pin' as pin2, r->'added'->2->>'exam_no' as no3, r->'added'->2->>'pin' as pin3, jsonb_array_length(r->'added') as added, r->'skipped' as skipped
from (select entrance_add_candidates(:'exam', '[{"name":"Amaka Eze","parent_name":"Mrs Eze","parent_phone":"2348030000001","previous_school":"Kairos"},{"name":"Bayo Ade","parent_name":"Mr Ade","parent_phone":"2348030000002","date_of_birth":"2015-03-04"},{"application_id":"a0000000-0000-0000-0000-000000000001"},{"name":"","parent_name":"X Y","parent_phone":"2348030000003"},{"name":"Bad Phone","parent_name":"X Y","parent_phone":"08030000003"},{"name":"No Parent","parent_name":"","parent_phone":"2348030000004"},{"name":"amaka eze","parent_name":"Mrs Eze","parent_phone":"2348030000001"}]'::jsonb) r) x \gset
\echo skipped rows: :skipped
select :'pin1' ~ '^[0-9]{8}$' as pin_is_8_digits;
select count(*) as applicants_now from applications where school_id = :'S';
select class_wanted, note from applications where child_name = 'Amaka Eze';
\echo === 2b nobody can read the PIN back: not the registrar, not even the scrambled form. A teacher sees no candidates. Only managers can add or reset
select pin_hash from entrance_candidates;
select count(*) as registrar_sees from entrance_candidates;
select set_config('request.jwt.claim.sub',:'TCH',false) \gset
select count(*) as teacher_sees from entrance_candidates;
select entrance_add_candidates(:'exam','[{"name":"X Y","parent_name":"A B","parent_phone":"2348030000008"}]'::jsonb);
reset role;
select (pin_hash = :'pin1') as stored_as_plain_pin from entrance_candidates where exam_no = :'no1';
set role anon; select entrance_add_candidates(:'exam','[]'::jsonb); select entrance_monitor(:'exam'); reset role;
\echo === 3 sign in as a visitor. Unknown school or number: unknown. Wrong PIN four times is fine; the fifth locks that number for 10 minutes, and even the right PIN is refused during the lock
set role anon;
select entrance_login('nosuchschool', :'no1', :'pin1')->>'reason' as wrong_school;
select entrance_login('alpha', 'AL/ENT/2027/099', :'pin1')->>'reason' as wrong_number;
select entrance_login('alpha', :'no1', '000000')->>'reason' as try1; select entrance_login('alpha', :'no1', '111111')->>'reason' as try2; select entrance_login('alpha', :'no1', '222222')->>'reason' as try3; select entrance_login('alpha', :'no1', '333333')->>'reason' as try4;
select entrance_login('alpha', :'no1', '444444')->>'reason' as try5;
select entrance_login('alpha', :'no1', :'pin1')->>'reason' as right_pin_while_locked, (entrance_login('alpha', :'no1', :'pin1')->>'seconds')::int between 590 and 600 as about_10_minutes;
select entrance_login('alpha', :'no2', :'pin2')->>'ok' as other_candidate_unaffected;
reset role;
update entrance_candidates set locked_until = now() - interval '1 second' where exam_no = :'no1';
set role anon; select entrance_login('alpha', lower(:'no1'), :'pin1')->>'ok' as ok_after_lock, entrance_login('alpha', :'no1', :'pin1')->'exam'->>'state' as state_before_start; reset role;
select failed from entrance_candidates where exam_no = :'no1';
\echo === 4 the registrar starts it. The candidate signs in and gets the questions WITHOUT the answers. A made-up token gets nothing
set role authenticated; select set_config('request.jwt.claim.sub',:'REG',false) \gset
select cbt_start(:'exam'); reset role;
set role anon; select entrance_login('alpha', :'no1', :'pin1')->>'token' as tok1 \gset
select entrance_login('alpha', :'no2', :'pin2')->>'token' as tok2 \gset
select entrance_join(:'tok1')->>'state' as state, jsonb_array_length(entrance_join(:'tok1')->'questions') as questions, (entrance_join(:'tok1')::text like '%"answer"%') as leaks_answer, entrance_join(:'tok1')->>'instructions' as instructions;
select entrance_join('not-a-token') as bad_token; select entrance_join('') as empty_token; select entrance_save('not-a-token', '{}'::jsonb) as bad_save; select entrance_submit('not-a-token', '{}'::jsonb) as bad_submit;
reset role;
select id as q1 from cbt_questions where exam_id = :'exam' and position = 1 \gset
select id as q2 from cbt_questions where exam_id = :'exam' and position = 2 \gset
select id as q3 from cbt_questions where exam_id = :'exam' and position = 3 \gset
\echo === 5 saving ignores ids that are not this exam and values outside 0 to 3. Amaka submits Q1 right (2), Q2 wrong, Q3 right (1) = 3 of 4. A second submit is ignored. Bayo saves only Q1
set role anon;
select entrance_save(:'tok1', jsonb_build_object(:'q1', 1, 'ffffffff-ffff-ffff-ffff-ffffffffffff', 2, :'q2', 9));
select entrance_submit(:'tok1', jsonb_build_object(:'q1', 1, :'q2', 0, :'q3', 1));
select entrance_submit(:'tok1', jsonb_build_object(:'q1', 0)) as second_ignored;
select entrance_save(:'tok2', jsonb_build_object(:'q1', 1));
reset role;
select a.score, a.max_score, a.late, a.auto, a.student_id is null as is_candidate from cbt_attempts a join entrance_candidates c on c.id = a.candidate_id where c.exam_no = :'no1';
\echo === 6 resetting a PIN gives a new one, signs the candidate out, and the old PIN stops working
set role authenticated; select set_config('request.jwt.claim.sub',:'REG',false) \gset
select (entrance_reset_pin(c.id))->>'pin' as newpin2 from entrance_candidates c where c.exam_no = :'no2' \gset
select set_config('request.jwt.claim.sub',:'TCH',false) \gset
reset role;
select id as cand2 from entrance_candidates where exam_no = :'no2' \gset
set role authenticated; select set_config('request.jwt.claim.sub',:'TCH',false) \gset
select entrance_reset_pin(:'cand2');
reset role;
set role anon; select entrance_join(:'tok2')->>'state' as old_session; select entrance_login('alpha', :'no2', :'pin2')->>'reason' as old_pin; select entrance_login('alpha', :'no2', :'newpin2')->>'ok' as new_pin; reset role;
\echo === 7 the monitor shows Amaka submitted, Bayo writing, Dayo not signed in
set role authenticated; select set_config('request.jwt.claim.sub',:'REG',false) \gset
select p->>'name' as pupil, p->>'exam_no' as exam_no, p->>'state' as state, p->>'answered' as answered from jsonb_array_elements(entrance_monitor(:'exam')->'pupils') p;
select entrance_results(:'exam');
\echo === 8 finish: Bayo is handed in from his saved answers (Q1 right = 2 of 4). Dayo never sat. Results are ranked with the percentage, and the late sync marks Bayo 4 of 4 late
select cbt_finish(:'exam');
select r->>'name' as name, r->>'pct' as pct, r->>'sat' as sat, r->>'auto' as auto, r->>'late' as late from jsonb_array_elements(entrance_results(:'exam')->'rows') r;
reset role;
set role anon; select entrance_login('alpha', :'no2', :'newpin2')->>'token' as tok2b \gset
select entrance_submit(:'tok2b', jsonb_build_object(:'q1', 1, :'q2', 2, :'q3', 1)) as late_sync; reset role;
set role authenticated; select set_config('request.jwt.claim.sub',:'REG',false) \gset
select r->>'name' as name, r->>'pct' as pct, r->>'late' as late from jsonb_array_elements(entrance_results(:'exam')->'rows') r;
reset role;
\echo === 9 after the exam is finished and the window passed, signing in says ended
set role anon; select entrance_login('alpha', :'no1', :'pin1')->'exam' as ended_view; reset role;
\echo === 10 decisions use the existing Admissions functions: the registrar admits Amaka into Primary 3 (the pupil is made and linked), declines Dayo
set role authenticated; select set_config('request.jwt.claim.sub',:'REG',false) \gset
select a.id as amaka_app from applications a where a.child_name = 'Amaka Eze' \gset
select admit_application(:'amaka_app', :'C3', 'A99') is not null as admitted;
select decide_application('a0000000-0000-0000-0000-000000000001', 'declined', 'Did not sit');
select r->>'name' as name, r->>'app_status' as app_status, (r->>'student_id') is not null as has_student from jsonb_array_elements(entrance_results(:'exam')->'rows') r;
reset role;
\echo === 11 a class pupil is shown class exams that are waiting or open, never an entrance exam
insert into auth.users(id,email) values ('00000000-0000-0000-0000-0000000000a3','pa@x') on conflict do nothing;
update students set user_id = '00000000-0000-0000-0000-0000000000a3' where id = '30000000-0000-0000-0000-000000000001';
insert into cbt_exams(school_id,class_id,subject,title,minutes,state) values (:'S',:'C3','English','Class test',30,'ready'),(:'S',:'C3','Maths','Old test',30,'finished');
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000a3',false) \gset
select jsonb_array_length(cbt_my_exams()) as my_exams, cbt_my_exams()->0->>'title' as title, cbt_my_exams()->0->>'state' as state;
reset role;
\echo === 12 a read-only school (trial ended): candidates cannot sign in
update schools set trial_ends_at = now() - interval '1 day' where id = :'S';
set role anon; select entrance_login('alpha', :'no2', :'newpin2')->>'reason' as readonly_school; reset role;
\echo === 13 the entrance module switched off: a new entrance exam is refused
update schools set trial_ends_at = now() + interval '5 days' where id = :'S'; insert into school_modules(school_id,module,enabled) values (:'S','entrance',false);
set role authenticated; select set_config('request.jwt.claim.sub',:'REG',false) \gset
insert into cbt_exams(school_id,subject,title,minutes,kind,class_label,number_prefix) values (:'S','Entrance exam','Blocked',30,'entrance','JSS 1','AL/ENT/2028');
