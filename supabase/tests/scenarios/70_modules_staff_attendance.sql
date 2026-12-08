\echo === 1 owner switches homework off, then staff attendance; a missing row means on
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000d1',false) \gset
select module_on('10000000-0000-0000-0000-000000000001','homework') as homework_default_on;
insert into school_modules(school_id,module,enabled) values ('10000000-0000-0000-0000-000000000001','homework',false) on conflict (school_id,module) do update set enabled=excluded.enabled;
select module_on('10000000-0000-0000-0000-000000000001','homework') as homework_now_off, module_on('10000000-0000-0000-0000-000000000001','timetable') as timetable_still_on;
\echo === 2 refused: a teacher switching a module, an unknown module name, an owner of a different school
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000d2',false) \gset
insert into school_modules(school_id,module,enabled) values ('10000000-0000-0000-0000-000000000001','timetable',false);
update school_modules set enabled=true;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000d1',false) \gset
insert into school_modules(school_id,module,enabled) values ('10000000-0000-0000-0000-000000000001','boarding',true);
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000d4',false) \gset
insert into school_modules(school_id,module,enabled) values ('10000000-0000-0000-0000-000000000001','library',true);
reset role; select module, enabled from school_modules order by module;
\echo === 3 a teacher can READ the switches (to hide menu items) but the other school sees none
set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000d2',false) \gset
select count(*) as teacher_sees from school_modules;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000d4',false) \gset
select count(*) as other_school_sees from school_modules;
\echo === 4 owner marks staff attendance (re-marking the same day changes it, does not duplicate)
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000d1',false) \gset
insert into staff_attendance(school_id,user_id,day,status) values ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000d2',current_date,'late')
  on conflict (school_id,user_id,day) do update set status=excluded.status;
insert into staff_attendance(school_id,user_id,day,status) values ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000d2',current_date,'present')
  on conflict (school_id,user_id,day) do update set status=excluded.status;
select status, count(*) as rows_for_day from staff_attendance group by status;
\echo === 5 refused: future day, status not allowed, a person from another school, a teacher marking
insert into staff_attendance(school_id,user_id,day,status) values ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000d2',current_date+2,'present');
insert into staff_attendance(school_id,user_id,day,status) values ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000d2',current_date-1,'sleeping');
insert into staff_attendance(school_id,user_id,day,status) values ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000d4',current_date-1,'present');
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000d2',false) \gset
insert into staff_attendance(school_id,user_id,day,status) values ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000d2',current_date-1,'present');
\echo === 6 a teacher sees only their own line; the owner sees all
select count(*) as teacher_sees from staff_attendance;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000d1',false) \gset
select count(*) as owner_sees from staff_attendance;
\echo === 7 with staff attendance switched off the database refuses new marks
insert into school_modules(school_id,module,enabled) values ('10000000-0000-0000-0000-000000000001','staff_attendance',false) on conflict (school_id,module) do update set enabled=excluded.enabled;
insert into staff_attendance(school_id,user_id,day,status) values ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000d2',current_date-1,'present');
reset role; select count(*) as marks_after_switch_off from staff_attendance;
