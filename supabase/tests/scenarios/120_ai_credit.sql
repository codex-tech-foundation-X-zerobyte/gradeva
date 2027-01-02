\set S '10000000-0000-0000-0000-000000000001'
\set OWN '00000000-0000-0000-0000-0000000000d1'
\set TCH '00000000-0000-0000-0000-0000000000d2'
\set PAR '00000000-0000-0000-0000-0000000000a2'
insert into auth.users(id,email) values (:'PAR','par@x');
insert into parents(id,school_id,user_id,full_name,phone) values ('40000000-0000-0000-0000-0000000000a2',:'S',:'PAR','Parent','2348030000077');
update schools set current_session = '2026/2027', current_term = 2 where id = :'S';
insert into plans(id,name,student_limit,price_term,price_year,ai_credit_naira,storage_gb,active,sort) values ('90000000-0000-0000-0000-000000000001','AI test plan',100,0,0,10,1,true,9) on conflict (id) do update set ai_credit_naira = 10;
update schools set plan_id = '90000000-0000-0000-0000-000000000001' where id = :'S';

\echo === 1 AI starts OFF: no price and the switch is off, so enabled is false even for the proprietor. remaining is the plan credit (1000 kobo = N10)
set role authenticated; select set_config('request.jwt.claim.sub',:'OWN',false) \gset
select ai_status(:'S') as off_by_default;
reset role;
\echo === 2 the super admin switches it on. Free-first (2 Jan 2027): on even with price 0 (price only charges overflow packs); still off if the school switched the module off
update platform_settings set value = 'true' where key = 'ai_enabled';
select ai_status_internal(:'S')->>'enabled' as price_zero_still_on_free_first;
update platform_settings set value = '2.5' where key = 'ai_price_per_1k_tokens';
select ai_status_internal(:'S')->>'enabled' as on, ai_status_internal(:'S')->>'price_per_1k' as price;
insert into school_modules(school_id,module,enabled) values (:'S','ai',false);
select ai_status_internal(:'S')->>'enabled' as school_switched_off;
delete from school_modules where school_id = :'S' and module = 'ai';

\echo === 3 credit maths. Plan N10 = 1000 kobo. Term 1 used 700 (under plan: nothing comes from packs). Term 2 used 400. Expect remaining 600
insert into ai_usage(school_id,user_id,feature,session,term,cost_kobo) values (:'S',:'TCH','report_comment','2026/2027',1,700),(:'S',:'TCH','report_comment','2026/2027',2,400);
select ai_credit_kobo(:'S') as expect_600;
\echo === 3b a pack of N50 (5000 kobo) is bought: expect 5600. Then term 2 use goes to 1900 (900 past the plan): expect 0 + (5000 - 900) = 4100
insert into credit_ledger(school_id,kind,delta,reason) values (:'S','ai',50,'Pack: AI pack 1');
select ai_credit_kobo(:'S') as expect_5600;
insert into ai_usage(school_id,user_id,feature,session,term,cost_kobo) values (:'S',:'TCH','lesson_plan','2026/2027',2,1500);
select ai_credit_kobo(:'S') as expect_4100;
\echo === 3c the next term: plan credit comes back (1000) and the pack keeps what is left. Expect 1000 + 4100 = 5100
update schools set current_term = 3 where id = :'S';
select ai_credit_kobo(:'S') as expect_5100;
update schools set current_term = 2 where id = :'S';
\echo === 3d use that runs far past everything never goes below zero. Expect 0
insert into ai_usage(school_id,user_id,feature,session,term,cost_kobo) values (:'S',:'TCH','lesson_plan','2026/2027',2,999999);
select ai_credit_kobo(:'S') as expect_0;

\echo === 4 a teacher can ask if AI is on; a parent cannot
set role authenticated; select set_config('request.jwt.claim.sub',:'TCH',false) \gset
select ai_status(:'S') as teacher_sees;
select set_config('request.jwt.claim.sub',:'PAR',false) \gset
select ai_status(:'S') as parent_refused;
\echo === 5 refused: nobody signed in can run the internal credit functions or write usage rows
select ai_credit_kobo(:'S');
select ai_status_internal(:'S');
insert into ai_usage(school_id,user_id,feature,cost_kobo) values (:'S',:'PAR','lesson_plan',0);
reset role;
\echo === 6 refused by the database: a bad price and a switch that is not true or false
update platform_settings set value = '-1' where key = 'ai_price_per_1k_tokens';
update platform_settings set value = 'yes' where key = 'ai_enabled';
\echo === 7 only the proprietor reads usage rows; a teacher sees none
set role authenticated; select set_config('request.jwt.claim.sub',:'OWN',false) \gset
select count(*) as owner_sees from ai_usage;
select set_config('request.jwt.claim.sub',:'TCH',false) \gset
select count(*) as teacher_sees_none from ai_usage;
