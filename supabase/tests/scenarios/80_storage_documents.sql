\set S '10000000-0000-0000-0000-000000000001'
\set ST '30000000-0000-0000-0000-000000000001'
\set REG '00000000-0000-0000-0000-0000000000e1'
\set PAR '00000000-0000-0000-0000-0000000000e2'
\set SUP '00000000-0000-0000-0000-0000000000e3'
insert into auth.users(id,email) values (:'REG','reg@x'),(:'PAR','par@x'),(:'SUP','sup@x');
insert into members(school_id,user_id,role,full_name) values (:'S',:'REG','registrar','Registrar');
insert into parents(id,school_id,user_id,full_name,phone) values ('40000000-0000-0000-0000-0000000000e2',:'S',:'PAR','Parent','2348030000099');
insert into student_parents(school_id,student_id,parent_id) values (:'S',:'ST','40000000-0000-0000-0000-0000000000e2');
insert into platform_admins(user_id,role) values (:'SUP','super');
insert into plans(id,name,student_limit,price_term,price_year,storage_gb) values ('50000000-0000-0000-0000-000000000001','One GB',100,0,0,1);
update schools set plan_id = '50000000-0000-0000-0000-000000000001' where id = :'S';
\echo === 1 registrar uploads a birth certificate and a photo; the real size is recorded, not what the app says
set role authenticated; select set_config('request.jwt.claim.sub',:'REG',false) \gset
reset role; insert into storage.objects(bucket_id,name,metadata) values ('pupil-files',:'S'||'/'||:'ST'||'/doc-1.pdf','{"size": 400000}'),('pupil-files',:'S'||'/'||:'ST'||'/photo-1.jpg','{"size": 150000}'); set role authenticated; select set_config('request.jwt.claim.sub',:'REG',false) \gset
insert into pupil_documents(school_id,student_id,kind,file_name,path,size_bytes) values (:'S',:'ST','birth_certificate','birth.pdf',:'S'||'/'||:'ST'||'/doc-1.pdf',1);
insert into pupil_documents(school_id,student_id,kind,file_name,path) values (:'S',:'ST','photo','amaka.jpg',:'S'||'/'||:'ST'||'/photo-1.jpg');
select kind, size_bytes from pupil_documents order by kind;
\echo === 2 refused: no uploaded file behind the record; a second photo; a photo stored as a document; a file in another school folder
insert into pupil_documents(school_id,student_id,kind,file_name,path) values (:'S',:'ST','other','ghost.pdf',:'S'||'/'||:'ST'||'/doc-ghost.pdf');
insert into pupil_documents(school_id,student_id,kind,file_name,path) values (:'S',:'ST','photo','second.jpg',:'S'||'/'||:'ST'||'/photo-2.jpg');
insert into pupil_documents(school_id,student_id,kind,file_name,path) values (:'S',:'ST','other','sneaky.jpg',:'S'||'/'||:'ST'||'/photo-1.jpg');
insert into pupil_documents(school_id,student_id,kind,file_name,path) values (:'S',:'ST','other','x.pdf','10000000-0000-0000-0000-000000000002/'||:'ST'||'/doc-1.pdf');
reset role; insert into storage.objects(bucket_id,name,metadata) values ('pupil-files',:'S'||'/'||:'ST'||'/photo-2.jpg','{"size": 100}'); set role authenticated; select set_config('request.jwt.claim.sub',:'REG',false) \gset
\echo === 2b the file for a second photo exists, but a pupil may have only one photo
insert into pupil_documents(school_id,student_id,kind,file_name,path) values (:'S',:'ST','photo','second.jpg',:'S'||'/'||:'ST'||'/photo-2.jpg');
\echo === 3 refused: a teacher uploads; an owner of another school uploads to our pupil; a file for a pupil of another school
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000d2',false) \gset
insert into storage.objects(bucket_id,name,metadata) values ('pupil-files',:'S'||'/'||:'ST'||'/doc-t.pdf','{"size": 10}');
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000d4',false) \gset
insert into storage.objects(bucket_id,name,metadata) values ('pupil-files',:'S'||'/'||:'ST'||'/doc-o.pdf','{"size": 10}');
select set_config('request.jwt.claim.sub',:'REG',false) \gset
insert into storage.objects(bucket_id,name,metadata) values ('pupil-files',:'S'||'/30000000-0000-0000-0000-000000000003/doc-b.pdf','{"size": 10}');
\echo === 4 who can see the files: the registrar yes, a teacher and a parent no
select count(*) as registrar_sees_files from storage.objects where bucket_id='pupil-files';
select count(*) as registrar_sees_records from pupil_documents;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000d2',false) \gset
select count(*) as teacher_sees_files from storage.objects where bucket_id='pupil-files';
select count(*) as teacher_sees_records from pupil_documents;
select set_config('request.jwt.claim.sub',:'PAR',false) \gset
select count(*) as parent_sees_files from storage.objects where bucket_id='pupil-files';
\echo === 5 the school fills its 1 GB: uploads are refused, but a parent can still upload a payment proof
reset role; insert into storage.objects(bucket_id,name,metadata) values ('payment-proofs',:'S'||'/'||:'ST'||'/old-proof.png','{"size": 1073741824}'); set role authenticated;
select set_config('request.jwt.claim.sub',:'REG',false) \gset
select used > allowance as over_limit, allowance from storage_status(:'S');
insert into storage.objects(bucket_id,name,metadata) values ('pupil-files',:'S'||'/'||:'ST'||'/doc-2.pdf','{"size": 1000}');
select set_config('request.jwt.claim.sub',:'PAR',false) \gset
insert into storage.objects(bucket_id,name,metadata) values ('payment-proofs',:'S'||'/'||:'ST'||'/new-proof.png','{"size": 50000}');
select count(*) as parent_proof_uploaded from storage.objects where name like '%new-proof.png';
\echo === 6 a record cannot slip past the limit even if its file was already uploaded
reset role; insert into storage.objects(bucket_id,name,metadata) values ('pupil-files',:'S'||'/'||:'ST'||'/doc-3.pdf','{"size": 1000}'); set role authenticated; select set_config('request.jwt.claim.sub',:'REG',false) \gset
insert into pupil_documents(school_id,student_id,kind,file_name,path) values (:'S',:'ST','other','late.pdf',:'S'||'/'||:'ST'||'/doc-3.pdf');
\echo === 7 breakdown: proofs, documents, photos
select proofs, documents, photos from storage_status(:'S');
\echo === 8 only the owner clears old payment proofs; the registrar cannot
delete from storage.objects where name like '%old-proof.png';
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000d1',false) \gset
delete from storage.objects where name like '%old-proof.png';
select used < allowance as under_limit_again from storage_status(:'S');
\echo === 9 owner asks for a storage pack; a duplicate and a teacher request are refused
\set PACK `psql postgres -Atc "select id from packs where kind='storage' limit 1"`
insert into pack_requests(school_id,pack_id) values (:'S',:'PACK');
insert into pack_requests(school_id,pack_id) values (:'S',:'PACK');
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000d2',false) \gset
insert into pack_requests(school_id,pack_id) values (:'S',:'PACK');
\echo === 10 only the platform grants: the owner cannot; the super admin can, and the school gets the GB
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000d1',false) \gset
select decide_pack_request((select id from pack_requests limit 1), true);
select set_config('request.jwt.claim.sub',:'SUP',false) \gset
select decide_pack_request((select id from pack_requests limit 1), true);
select decide_pack_request((select id from pack_requests limit 1), true);
reset role; select status from pack_requests; select kind, delta, reason from credit_ledger where school_id = :'S';
set role authenticated; select set_config('request.jwt.claim.sub',:'REG',false) \gset
select allowance / 1073741824 as gb_now from storage_status(:'S');
\echo === 11 a school that left the demo-style readonly state cannot upload
reset role; update schools set status='readonly' where id = :'S'; set role authenticated; select set_config('request.jwt.claim.sub',:'REG',false) \gset
insert into storage.objects(bucket_id,name,metadata) values ('pupil-files',:'S'||'/'||:'ST'||'/doc-r.pdf','{"size": 10}');
