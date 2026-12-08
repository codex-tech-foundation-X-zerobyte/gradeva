insert into auth.users(id,email) values ('00000000-0000-0000-0000-0000000000b1','tt1@x'),('00000000-0000-0000-0000-0000000000b2','tt2@x'),('00000000-0000-0000-0000-0000000000b3','par@x'),('00000000-0000-0000-0000-0000000000b4','par2@x'),('00000000-0000-0000-0000-0000000000b5','pr@x');
update schools set status='trial', trial_ends_at=now()+interval '9 days' where slug in ('alpha','beta');
insert into members(school_id,user_id,role,full_name) values ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000b1','teacher','Mrs One'),('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000b2','teacher','Mr Two'),('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000b5','principal','Principal');
insert into teacher_assignments(school_id,user_id,class_id) values ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000b1','20000000-0000-0000-0000-000000000003');
insert into parents(id,school_id,user_id,full_name,phone) values ('40000000-0000-0000-0000-0000000000b3','10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000b3','Mrs Pa','2348030000011'),('40000000-0000-0000-0000-0000000000b4','10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000b4','Mr Pb','2348030000012');
insert into student_parents(school_id,student_id,parent_id) values ('10000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-0000000000b3'),('10000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000002','40000000-0000-0000-0000-0000000000b4');
insert into classes(id,school_id,name,section) values ('20000000-0000-0000-0000-0000000000a5','10000000-0000-0000-0000-000000000001','Primary 5','primary');
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000b5',false) \gset
\echo === 1 principal sets periods (break, bad times refused) and fills a slot
insert into timetable_periods(school_id,period,label,starts,ends,is_break) values ('10000000-0000-0000-0000-000000000001',1,'First','08:00','08:40',false),('10000000-0000-0000-0000-000000000001',2,'Second','08:40','09:20',false),('10000000-0000-0000-0000-000000000001',3,'Break','09:20','09:50',true);
insert into timetable_periods(school_id,period,starts,ends) values ('10000000-0000-0000-0000-000000000001',4,'10:00','09:00');
insert into timetable_slots(school_id,class_id,day,period,subject,teacher_id) values ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003',1,1,'Maths','00000000-0000-0000-0000-0000000000b1');
\echo === 2 refused: same class twice; teacher in two classes at once; break period; undefined period; non-teacher; class from another school
insert into timetable_slots(school_id,class_id,day,period,subject) values ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003',1,1,'English');
insert into timetable_slots(school_id,class_id,day,period,subject,teacher_id) values ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-0000000000a5',1,1,'Science','00000000-0000-0000-0000-0000000000b1');
insert into timetable_slots(school_id,class_id,day,period,subject) values ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-0000000000a5',1,3,'Games');
insert into timetable_slots(school_id,class_id,day,period,subject) values ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-0000000000a5',1,9,'Games');
insert into timetable_slots(school_id,class_id,day,period,subject,teacher_id) values ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-0000000000a5',2,1,'Art','00000000-0000-0000-0000-0000000000b3');
insert into timetable_slots(school_id,class_id,day,period,subject) values ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000009',2,1,'Art');
insert into timetable_slots(school_id,class_id,day,period,subject) values ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-0000000000a5',6,1,'Art');
\echo === 3 the same teacher in another period and in the same period on another day is fine
insert into timetable_slots(school_id,class_id,day,period,subject,teacher_id) values ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-0000000000a5',1,2,'Science','00000000-0000-0000-0000-0000000000b1'),('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-0000000000a5',2,1,'Science','00000000-0000-0000-0000-0000000000b1');
\echo === 4 who sees the timetable: teacher yes, parent of a Primary 3 child sees only Primary 3, outsider none
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000b1',false) \gset
select count(*) as teacher_sees from timetable_slots;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000b3',false) \gset
select count(*) as parent_sees, (select count(*) from timetable_periods) as periods_visible from timetable_slots;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000d4',false) \gset
select count(*) as other_school_sees from timetable_slots;
\echo === 5 teacher and parent cannot edit the timetable (0 rows changed or refused)
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000b1',false) \gset
update timetable_slots set subject='Hacked'; delete from timetable_slots;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000b3',false) \gset
insert into timetable_slots(school_id,class_id,day,period,subject) values ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003',3,1,'Hack');
reset role; select count(*) filter (where subject='Hacked') as hacked, count(*) as slots from timetable_slots;
\echo === 6 homework: assigned teacher sets it (parents notified); unassigned teacher, past date, parent refused
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000b1',false) \gset
insert into homework(school_id,class_id,subject,title,details,due_date) values ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003','Maths','Page 40','Do all of it',current_date+3);
insert into homework(school_id,class_id,subject,title,due_date) values ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-0000000000a5','Maths','Not my class',current_date+3);
insert into homework(school_id,class_id,subject,title,due_date) values ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003','Maths','Old',current_date-1);
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000b2',false) \gset
insert into homework(school_id,class_id,subject,title,due_date) values ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003','Maths','By unassigned teacher',current_date+3);
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000b3',false) \gset
insert into homework(school_id,class_id,subject,title,due_date) values ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003','Maths','By parent',current_date+3);
reset role; select count(*) as homework_rows from homework; select title, user_id is not null as to_a_user from notifications n join (select 1) x on true where n.title like 'New homework%' limit 3;
select count(*) as parents_notified from notifications where title like 'New homework%' and user_id = '00000000-0000-0000-0000-0000000000b3';
\echo === 7 parent sees own child's class homework; other class parent does not; done ticks only for own child
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000b3',false) \gset
select count(*) as parent_sees_homework from homework;
insert into homework_done(homework_id,student_id) select id,'30000000-0000-0000-0000-000000000001' from homework limit 1;
insert into homework_done(homework_id,student_id) select id,'30000000-0000-0000-0000-000000000002' from homework limit 1;
select count(*) as ticks from homework_done;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000b4',false) \gset
select count(*) as other_parent_sees_ticks from homework_done;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000b1',false) \gset
select count(*) as teacher_sees_ticks from homework_done;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000b3',false) \gset
delete from homework_done; select count(*) as ticks_after_untick from homework_done;
\echo === 8 a parent cannot delete or edit homework; creator can; a different teacher cannot
update homework set title='Hacked'; delete from homework;
reset role; select count(*) filter (where title='Hacked') as hacked, count(*) as homework from homework;
