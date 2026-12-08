\set S '10000000-0000-0000-0000-000000000001'
\set OWN '00000000-0000-0000-0000-0000000000d1'
\set TCH '00000000-0000-0000-0000-0000000000d2'
\set TCH2 '00000000-0000-0000-0000-0000000000d3'
\set PA '00000000-0000-0000-0000-0000000000a3'
\set PC '00000000-0000-0000-0000-0000000000a4'
\set AM '30000000-0000-0000-0000-000000000001'
\set CH '30000000-0000-0000-0000-000000000002'
\set C3 '20000000-0000-0000-0000-000000000003'
insert into auth.users(id,email) values (:'PA','pa@x'),(:'PC','pc@x');
update students set user_id = :'PA' where id = :'AM'; update students set user_id = :'PC' where id = :'CH';
update schools set current_session = '2026/2027', current_term = 1, grading = '{"ca":40,"exam":60}'::jsonb where id = :'S';
\echo === 1 the class teacher makes an exam (a code is made for it) and cannot make it ready with no questions; another teacher cannot even see it
set role authenticated; select set_config('request.jwt.claim.sub',:'TCH',false) \gset
insert into cbt_exams(school_id,class_id,subject,title,minutes) values (:'S',:'C3','Mathematics','1st term test',30) returning length(code) as code_len, state, session, term;
select id as exam, code from cbt_exams \gset
select cbt_make_ready(:'exam');
insert into cbt_questions(exam_id,school_id,position,body,options,answer,marks) values
 (:'exam',:'S',1,'What is 2+2?','["3","4","5","6"]',1,2), (:'exam',:'S',2,'Which is prime?','["15","21","17","27"]',2,1), (:'exam',:'S',3,'Hexagon sides?','["5","6","7","8"]',1,1);
select cbt_make_ready(:'exam'); select state from cbt_exams;
select set_config('request.jwt.claim.sub',:'TCH2',false) \gset
select count(*) as other_teacher_sees_exams from cbt_exams;
select cbt_start(:'exam');
reset role;
\echo === 2 a bad question is refused by the database: 3 options, answer 4, empty text
set role authenticated; select set_config('request.jwt.claim.sub',:'TCH',false) \gset
insert into cbt_questions(exam_id,school_id,position,body,options,answer) values (:'exam',:'S',4,'Bad','["a","b","c"]',0);
insert into cbt_questions(exam_id,school_id,position,body,options,answer) values (:'exam',:'S',4,'Bad','["a","b","c","d"]',4);
insert into cbt_questions(exam_id,school_id,position,body,options,answer) values (:'exam',:'S',4,' ','["a","b","c","d"]',1);
\echo === 2b changing a question on a READY exam sends it back to draft
update cbt_questions set body = 'What is 2 + 2?' where exam_id = :'exam' and position = 1; select state as after_edit from cbt_exams;
select cbt_make_ready(:'exam');
reset role;
\echo === 3 a pupil cannot read any CBT table (so cannot see answers). Wrong code, and the other school, are refused
set role authenticated; select set_config('request.jwt.claim.sub',:'PA',false) \gset
select count(*) from cbt_questions;
select count(*) from cbt_exams;
select count(*) from cbt_attempts;
select cbt_join('ZZZZZZ');
select cbt_join(:'code') as before_start;
reset role;
\echo === 4 teacher starts; the pupil joins and the questions come WITHOUT the answers; the code is not case sensitive
set role authenticated; select set_config('request.jwt.claim.sub',:'TCH',false) \gset
select cbt_start(:'exam');
select set_config('request.jwt.claim.sub',:'PA',false) \gset
select cbt_join(lower(:'code'))->>'state' as state, jsonb_array_length(cbt_join(:'code')->'questions') as questions, (cbt_join(:'code')::text like '%"answer"%') as leaks_answer, (cbt_join(:'code')->>'seconds_left')::int between 1790 and 1800 as seconds_ok;
\echo === 5 saving ignores ids that are not this exam's and values outside 0 to 3; a submit scores it: Q1 right (2), Q2 wrong, Q3 right (1) = 3 of 4
reset role;
select id as q1 from cbt_questions where exam_id = :'exam' and position = 1 \gset
select id as q2 from cbt_questions where exam_id = :'exam' and position = 2 \gset
select id as q3 from cbt_questions where exam_id = :'exam' and position = 3 \gset
set role authenticated; select set_config('request.jwt.claim.sub',:'PA',false) \gset
select cbt_save(:'exam', jsonb_build_object(:'q1', 1, 'ffffffff-ffff-ffff-ffff-ffffffffffff', 2, :'q2', 9));
reset role; select answers = jsonb_build_object(:'q1', 1) as only_valid_kept from cbt_attempts where student_id = :'AM';
set role authenticated; select set_config('request.jwt.claim.sub',:'PA',false) \gset
select cbt_submit(:'exam', jsonb_build_object(:'q1', 1, :'q2', 0, :'q3', 1));
select cbt_submit(:'exam', jsonb_build_object(:'q1', 0)) as second_submit_ignored;
reset role; select score, max_score, late, auto from cbt_attempts where student_id = :'AM';
\echo === 6 Chidi saves part of his answers but never submits. The teacher cannot add 90 minutes at once; adds 10; a different teacher cannot finish it
set role authenticated; select set_config('request.jwt.claim.sub',:'PC',false) \gset
select cbt_join(:'code')->>'state' as chidi_joined;
select cbt_save(:'exam', jsonb_build_object(:'q1', 1, :'q2', 2));
select set_config('request.jwt.claim.sub',:'TCH',false) \gset
select cbt_extend(:'exam', 90);
select cbt_extend(:'exam', 10);
select set_config('request.jwt.claim.sub',:'TCH2',false) \gset
select cbt_finish(:'exam');
select cbt_monitor(:'exam');
reset role;
\echo === 6b the monitor as the class teacher
set role authenticated; select set_config('request.jwt.claim.sub',:'TCH',false) \gset
select p->>'name' as pupil, p->>'state' as state, p->>'answered' as answered from jsonb_array_elements(cbt_monitor(:'exam')->'pupils') p;
select cbt_results(:'exam');
\echo === 7 questions cannot be edited or deleted while live; the exam cannot be deleted while live
update cbt_questions set body = 'Changed while live?' where exam_id = :'exam'; delete from cbt_questions where exam_id = :'exam'; delete from cbt_exams where id = :'exam';
select count(*) as questions_still_there from cbt_questions where exam_id = :'exam';
\echo === 8 finish: Chidi is auto-submitted from his saved answers (Q1 and Q2 right: 3 of 4)
select cbt_finish(:'exam');
reset role; select s.full_name, a.score, a.max_score, a.auto, a.late from cbt_attempts a join students s on s.id = a.student_id order by 1;
\echo === 8b Chidi's computer reconnects and sends the answers it held: accepted, marked late (4 of 4)
set role authenticated; select set_config('request.jwt.claim.sub',:'PC',false) \gset
select cbt_submit(:'exam', jsonb_build_object(:'q1', 1, :'q2', 2, :'q3', 1));
reset role; select s.full_name, a.score, a.late, a.auto from cbt_attempts a join students s on s.id = a.student_id where s.id = :'CH';
\echo === 8c the finished exam: joining says ended. Saving after the end is refused.
set role authenticated; select set_config('request.jwt.claim.sub',:'PA',false) \gset
select cbt_join(:'code') as amaka_after_end; select cbt_save(:'exam', jsonb_build_object(:'q1', 0)) as save_after_end;
reset role;
\echo === 9 send to CA (cap 40): Amaka 3 of 4 = 30; Chidi would be 40. Chidi already has an APPROVED score so it is skipped. Drafts only. Wrong teacher refused
insert into scores(school_id,student_id,class_id,subject,session,term,ca,exam,status) values (:'S',:'CH',:'C3','Mathematics','2026/2027',1,5,50,'approved');
set role authenticated; select set_config('request.jwt.claim.sub',:'TCH2',false) \gset
select cbt_send_scores(:'exam','ca');
select set_config('request.jwt.claim.sub',:'TCH',false) \gset
select cbt_send_scores(:'exam','total');
select cbt_send_scores(:'exam','ca') as sent;
reset role; select s.full_name, sc.ca, sc.exam, sc.status from scores sc join students s on s.id = sc.student_id where sc.subject = 'Mathematics' order by 1;
\echo === 9b sending again only rewrites drafts: Amaka is edited to 33 by the teacher and set to submitted, so a re-send leaves her alone
update scores set ca = 33, status = 'submitted' where student_id = :'AM' and subject = 'Mathematics';
set role authenticated; select set_config('request.jwt.claim.sub',:'TCH',false) \gset
select cbt_send_scores(:'exam','ca') as resend;
reset role; select ca, status from scores where student_id = :'AM' and subject = 'Mathematics';
\echo === 10 the clock is the server's: an exam that ran past its end says ended, saving is refused, and a late submit after the 10 minute window is refused
update cbt_exams set state = 'ready', started_at = null, finished_at = null, sent_at = null, extra_minutes = 0 where id = :'exam'; delete from cbt_attempts;
set role authenticated; select set_config('request.jwt.claim.sub',:'TCH',false) \gset
select cbt_start(:'exam');
reset role; update cbt_exams set started_at = now() - interval '31 minutes' where id = :'exam';
set role authenticated; select set_config('request.jwt.claim.sub',:'PA',false) \gset
select cbt_join(:'code') as join_after_time;
reset role; update cbt_exams set started_at = now() - interval '29 minutes' where id = :'exam';
set role authenticated; select set_config('request.jwt.claim.sub',:'PA',false) \gset
select cbt_join(:'code')->>'state' as joined_late; select (cbt_join(:'code')->>'seconds_left')::int between 1 and 90 as about_a_minute_left;
reset role; update cbt_exams set started_at = now() - interval '45 minutes' where id = :'exam';
set role authenticated; select set_config('request.jwt.claim.sub',:'PA',false) \gset
select cbt_save(:'exam', jsonb_build_object(:'q1', 1)) as save_45_min_in;
select cbt_submit(:'exam', jsonb_build_object(:'q1', 1)) as submit_45_min_in;
reset role;
\echo === 11 a read-only school (trial ended) cannot start or join
update schools set trial_ends_at = now() - interval '1 day' where id = :'S';
set role authenticated; select set_config('request.jwt.claim.sub',:'PA',false) \gset
select cbt_join(:'code');
reset role;
\echo === 12 the module switched off: a teacher cannot create a new exam
update schools set trial_ends_at = now() + interval '5 days' where id = :'S'; insert into school_modules(school_id,module,enabled) values (:'S','cbt',false);
set role authenticated; select set_config('request.jwt.claim.sub',:'TCH',false) \gset
insert into cbt_exams(school_id,class_id,subject,title,minutes) values (:'S',:'C3','English','Blocked',20);
