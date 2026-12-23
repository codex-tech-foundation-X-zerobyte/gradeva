-- Pre-launch audit fixes. Each block attacks one fix and raises ASSERT FAILED if the attack works.
\set A '10000000-0000-0000-0000-000000000001'
\set B '10000000-0000-0000-0000-000000000002'
\set AMAKA '30000000-0000-0000-0000-000000000001'
\set CHIDI '30000000-0000-0000-0000-000000000002'
\set BKID '30000000-0000-0000-0000-000000000003'
\set BCLASS '20000000-0000-0000-0000-000000000009'
\set OWNA '00000000-0000-0000-0000-0000000000d1'
\set PARENT '00000000-0000-0000-0000-00000000f001'
\set NEWBIE '00000000-0000-0000-0000-00000000f002'
\set FRESH '00000000-0000-0000-0000-00000000f003'

create function public.zz_fail(q text, needle text) returns void language plpgsql as $$
begin
  begin execute q;
  exception when others then
    if sqlerrm not like '%' || needle || '%' then raise exception 'ASSERT FAILED: expected an error containing "%" but got "%" for: %', needle, sqlerrm, q; end if;
    return;
  end;
  raise exception 'ASSERT FAILED: this should have been refused: %', q;
end $$;
create function public.zz_ok(q text) returns void language plpgsql as $$ begin execute q; end $$;
create function public.zz_eq(label text, got text, want text) returns void language plpgsql as $$
begin if got is distinct from want then raise exception 'ASSERT FAILED: % (got %, wanted %)', label, got, want; end if; end $$;
grant execute on function public.zz_fail(text, text), public.zz_ok(text), public.zz_eq(text, text, text) to authenticated, anon, service_role;

insert into auth.users(id,email) values (:'PARENT','parent@x'),(:'NEWBIE','newbie@x'),(:'FRESH','fresh@x');
insert into parents(id,school_id,user_id,full_name,phone) values ('40000000-0000-0000-0000-0000000000f1',:'A',:'PARENT','Mrs Amaka','2348030000101');
insert into student_parents(school_id,student_id,parent_id) values (:'A',:'AMAKA','40000000-0000-0000-0000-0000000000f1');

\echo === 1 TENANT GUARD: rows cannot point at another school (even for the database owner)
select zz_fail(format($q$insert into student_parents(school_id,student_id,parent_id) values (%L,%L,'40000000-0000-0000-0000-0000000000f1')$q$, :'A', :'BKID'), 'does not belong to this school');
select zz_fail(format($q$insert into payments(school_id,student_id,amount,method,status,session,term) values (%L,%L,1000,'cash','confirmed','2026/2027',2)$q$, :'A', :'BKID'), 'does not belong to this school');
select zz_fail(format($q$update students set class_id = %L where id = %L$q$, :'BCLASS', :'AMAKA'), 'does not belong to this school');
select zz_ok(format($q$update students set class_id = class_id where id = %L$q$, :'AMAKA'));   -- ordinary same-school writes still work

\echo === 2 the owner of school A tries to link his own parent login to a pupil of school B, then read that pupil
set role authenticated; select set_config('request.jwt.claim.sub',:'OWNA',false) \gset
select zz_ok(format($q$insert into parents(id,school_id,user_id,full_name,phone) values ('40000000-0000-0000-0000-0000000000f2',%L,%L,'Attacker','2348039999991')$q$, :'A', :'NEWBIE'));
select zz_fail(format($q$insert into student_parents(school_id,student_id,parent_id) values (%L,%L,'40000000-0000-0000-0000-0000000000f2')$q$, :'A', :'BKID'), 'does not belong to this school');
select set_config('request.jwt.claim.sub',:'NEWBIE',false) \gset
select zz_eq('the attacker sees no pupil of school B', (select count(*)::text from students where school_id = :'B'), '0');
reset role;

\echo === 3 PAYMENT PROOFS: only into your own child's folder in your child's school, only while the school is open, and not without limit
set role authenticated; select set_config('request.jwt.claim.sub',:'PARENT',false) \gset
select zz_ok(format($q$insert into storage.objects(bucket_id,name,owner,metadata) values ('payment-proofs',%L,%L,'{"size":1000}')$q$, :'A'||'/'||:'AMAKA'||'/ok.pdf', :'PARENT'));
select zz_fail(format($q$insert into storage.objects(bucket_id,name,owner,metadata) values ('payment-proofs',%L,%L,'{"size":1000}')$q$, :'B'||'/'||:'AMAKA'||'/other-school-folder.pdf', :'PARENT'), 'row-level security');
select zz_fail(format($q$insert into storage.objects(bucket_id,name,owner,metadata) values ('payment-proofs',%L,%L,'{"size":1000}')$q$, :'A'||'/'||:'CHIDI'||'/not-my-child.pdf', :'PARENT'), 'row-level security');
select zz_fail(format($q$insert into storage.objects(bucket_id,name,owner,metadata) values ('payment-proofs',%L,%L,'{"size":1000}')$q$, :'A'||'/'||:'AMAKA'||'/deep/er.pdf', :'PARENT'), 'row-level security');
reset role;
insert into storage.objects(bucket_id,name,metadata) select 'payment-proofs', :'A'||'/'||:'AMAKA'||'/bulk-'||g||'.pdf', '{"size":10}' from generate_series(1,59) g;   -- 60 files now
set role authenticated; select set_config('request.jwt.claim.sub',:'PARENT',false) \gset
select zz_fail(format($q$insert into storage.objects(bucket_id,name,owner,metadata) values ('payment-proofs',%L,%L,'{"size":1000}')$q$, :'A'||'/'||:'AMAKA'||'/one-too-many.pdf', :'PARENT'), 'row-level security');
reset role;
delete from storage.objects where name like '%bulk-%';
update schools set status = 'readonly', is_demo = true where id = :'A';
set role authenticated; select set_config('request.jwt.claim.sub',:'PARENT',false) \gset
select zz_fail(format($q$insert into storage.objects(bucket_id,name,owner,metadata) values ('payment-proofs',%L,%L,'{"size":1000}')$q$, :'A'||'/'||:'AMAKA'||'/demo-upload.pdf', :'PARENT'), 'row-level security');
\echo === 3b the demo and parent logins cannot register schools either
select zz_fail($q$select register_school('Demo Copy','demo-copy-school','nursery_primary','Lagos')$q$, 'cannot register a school');
select set_config('request.jwt.claim.sub',:'OWNA',false) \gset
select zz_fail($q$select register_school('Demo Copy','demo-copy-school','nursery_primary','Lagos')$q$, 'cannot register a school');
reset role;
update schools set status = 'active', is_demo = false where id = :'A';
set role authenticated; select set_config('request.jwt.claim.sub',:'PARENT',false) \gset
select zz_fail($q$select register_school('Parent School','parent-school-x','nursery_primary','Lagos')$q$, 'cannot register a school');
reset role;

\echo === 4 REGISTERING: reserved and brand-like links refused, a limit per account (a brand-new account)
set role authenticated; select set_config('request.jwt.claim.sub',:'FRESH',false) \gset
select zz_eq('login is reserved', slug_available('login')::text, 'false');
select zz_eq('demo is reserved', slug_available('demo')::text, 'false');
select zz_eq('brand name refused', slug_available('gradeva-official')::text, 'false');
select zz_eq('double dash refused', slug_available('my--school')::text, 'false');
select zz_eq('a normal link is fine', slug_available('green-valley')::text, 'true');
select zz_fail($q$select register_school('Gradeva Official','gradeva-official','nursery_primary','Lagos')$q$, 'not available');
select zz_ok($q$select register_school('Green Valley','green-valley','nursery_primary','Lagos')$q$);
select zz_ok($q$select register_school('Green Hills','green-hills','nursery_primary','Lagos')$q$);
select zz_fail($q$select register_school('Green Three','green-three','nursery_primary','Lagos')$q$, 'limit of schools');
select zz_ok($q$select register_school('Green Valley','green-valley','nursery_primary','Lagos')$q$);   -- registering the same link again just returns your own school
reset role;

\echo === 5 ENTRANCE EXAM: 8-digit PINs; the lockout reads the candidate under a row lock
select zz_eq('new pins are 8 digits', (entrance_pin() ~ '^[0-9]{8}$')::text, 'true');
select zz_eq('entrance_login locks the candidate row before it counts a guess', (pg_get_functiondef('entrance_login(text,text,text)'::regprocedure) ~* 'for update')::text, 'true');

\echo === 6 AI: credit is reserved first, so parallel requests cannot spend past the balance
insert into plans(id,name,student_limit,price_term,price_year,storage_gb,ai_credit_naira) values ('50000000-0000-0000-0000-0000000000a1','AI test',100,0,0,1,10);
update schools set plan_id = '50000000-0000-0000-0000-0000000000a1' where id = :'A';
select zz_eq('plan credit is 10 naira = 1000 kobo', ai_credit_kobo(:'A')::text, '1000');
create temp table r1 as select ai_reserve(:'A', :'OWNA', 'report_comment', 600, 10) as id;
select zz_eq('the reservation counts at once', ai_credit_kobo(:'A')::text, '400');
select zz_fail(format($q$select ai_reserve(%L, %L, 'report_comment', 600, 10)$q$, :'A', :'OWNA'), 'no_credit');
select ai_release((select id from r1));
select zz_eq('a released reservation gives the credit back', ai_credit_kobo(:'A')::text, '1000');
create temp table r2 as select ai_reserve(:'A', :'OWNA', 'report_comment', 600, 10) as id;
select ai_settle((select id from r2), 300, 200, 150);
select zz_eq('settled at the real cost', ai_credit_kobo(:'A')::text, '850');
select zz_fail(format($q$select ai_reserve(%L, %L, 'report_comment', 10, 1)$q$, :'A', :'OWNA'), 'rate_limited');
select zz_eq('only the edge function can reserve', (has_function_privilege('authenticated', 'ai_reserve(uuid,uuid,text,bigint,int)', 'execute'))::text, 'false');

\echo === 7 ONLINE PAYMENTS: the balance check and the insert are one step
insert into fee_items(school_id,name,section,amount,session,term,required) values (:'A','Tuition','primary',80000,'2026/2027',2,true),(:'A','Books','primary',5000,'2026/2027',2,true);
update schools set current_session = '2026/2027', current_term = 2 where id = :'A';
select zz_eq('the pupil owes 85000', student_balance(:'AMAKA', '2026/2027', 2)::text, '85000');
select zz_ok(format($q$select reserve_online_payment(%L, 50000, 'GF-TEST-1', %L)$q$, :'AMAKA', :'PARENT'));
select zz_fail(format($q$select reserve_online_payment(%L, 40000, 'GF-TEST-2', %L)$q$, :'AMAKA', :'PARENT'), 'over_balance');
select zz_ok(format($q$select reserve_online_payment(%L, 35000, 'GF-TEST-3', %L)$q$, :'AMAKA', :'PARENT'));
select zz_fail(format($q$select reserve_online_payment(%L, 100, 'GF-TEST-4', %L)$q$, :'AMAKA', :'PARENT'), 'over_balance');
select zz_fail(format($q$select reserve_online_payment(%L, 50, 'GF-TEST-5', %L)$q$, :'AMAKA', :'PARENT'), 'over_balance');
select zz_eq('only the edge function can start a payment', has_function_privilege('authenticated', 'reserve_online_payment(uuid,int,text,uuid)', 'execute')::text, 'false');

\echo === 8 ADMISSIONS: only the edge function reaches the form; a school cannot be flooded in one hour
select zz_eq('visitors cannot call it', has_function_privilege('anon', 'submit_application(text,text,date,text,text,text,text)', 'execute')::text, 'false');
select zz_eq('signed-in users cannot call it', has_function_privilege('authenticated', 'submit_application(text,text,date,text,text,text,text)', 'execute')::text, 'false');
select zz_eq('the edge function can', has_function_privilege('service_role', 'submit_application(text,text,date,text,text,text,text)', 'execute')::text, 'true');
update schools set admissions_open = true, status = 'active' where id = :'A';
insert into applications(school_id,child_name,class_wanted,parent_name,parent_phone) select :'A', 'Child '||g, 'Primary 1', 'Parent '||g, '234803'||lpad(g::text, 7, '0') from generate_series(1,40) g;
select zz_fail($q$select submit_application('alpha','Flood Child','2020-05-01','Primary 1','Flood Parent','08035550000','')$q$, 'lot of applications in the last hour');

\echo === 9 SIGN-UP: a visitor cannot register a parent's or pupil's predictable login address
update platform_settings set value = 'login.school.test' where key = 'login_domain';
select zz_fail($q$insert into auth.users(id,email) values (gen_random_uuid(),'2348031234567.parent.alpha@login.school.test')$q$, 'reserved for school logins');
select zz_fail($q$insert into auth.users(id,email,raw_user_meta_data) values (gen_random_uuid(),'ADM001.student.alpha@LOGIN.school.test','{"gradeva_login":true}')$q$, 'reserved for school logins');   -- user metadata is set by the visitor, so it does not count
select zz_ok($q$insert into auth.users(id,email,raw_app_meta_data) values (gen_random_uuid(),'2348031234567.parent.alpha@login.school.test','{"gradeva_login":true}')$q$);   -- the create-login function sets app metadata
select zz_ok($q$insert into auth.users(id,email) values (gen_random_uuid(),'someone@gmail.com')$q$);   -- ordinary sign-ups are untouched
update platform_settings set value = '' where key = 'login_domain';

drop function public.zz_fail(text, text), public.zz_ok(text), public.zz_eq(text, text, text);
\echo === hardening scenario finished
