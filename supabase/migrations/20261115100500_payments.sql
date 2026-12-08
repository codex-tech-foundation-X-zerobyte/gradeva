-- Fees and payments. Payments can only change through the functions below, so amounts never change silently.

alter table payments add column session text, add column term int check (term between 1 and 3), add column receipt_no int;
create unique index fee_items_unique on fee_items (school_id, session, term, name, section);
create unique index payments_receipt_unique on payments (school_id, receipt_no) where receipt_no is not null;

create table receipt_counters (school_id uuid primary key references schools(id) on delete cascade, last int not null default 0);
alter table receipt_counters enable row level security;   -- no policies: only the functions below touch it

-- No direct writes to payments from the app; the functions below are the only way in.
drop policy pay_insert_office on payments;
drop policy pay_insert_parent on payments;
drop policy pay_update on payments;

create function next_receipt_no(sid uuid) returns int language sql security definer set search_path = public as
$$ insert into receipt_counters (school_id, last) values (sid, 1)
   on conflict (school_id) do update set last = receipt_counters.last + 1 returning last $$;

-- Cash or POS taken at the bursar's office: recorded as confirmed straight away, with a receipt.
create function record_payment(p_student uuid, p_amount int, p_method text) returns uuid language plpgsql security definer set search_path = public as $$
declare st students; sc schools; pid uuid;
begin
  select * into st from students where id = p_student;
  if st.id is null then raise exception 'pupil not found'; end if;
  if not has_role(st.school_id, array['owner','bursar']) then raise exception 'not allowed'; end if;
  if not school_writable(st.school_id) then raise exception 'this school is read-only'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'enter an amount above zero'; end if;
  if p_method not in ('cash','pos','transfer') then raise exception 'choose a payment method'; end if;
  select * into sc from schools where id = st.school_id;
  insert into payments (school_id, student_id, amount, method, status, session, term, confirmed_by, receipt_no)
    values (st.school_id, st.id, p_amount, p_method, 'confirmed', sc.current_session, sc.current_term, auth.uid(), next_receipt_no(st.school_id))
    returning id into pid;
  return pid;
end $$;

-- A parent says "I paid this much" and attaches proof. It waits for the bursar to confirm.
create function submit_payment_proof(p_student uuid, p_amount int, p_path text) returns uuid language plpgsql security definer set search_path = public as $$
declare st students; sc schools; pid uuid;
begin
  select * into st from students where id = p_student;
  if st.id is null or not is_parent_of(p_student) then raise exception 'not allowed'; end if;
  if not school_writable(st.school_id) then raise exception 'this school is read-only'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'enter an amount above zero'; end if;
  if p_path is null or p_path not like st.school_id::text || '/' || st.id::text || '/%' then raise exception 'invalid proof file'; end if;
  select * into sc from schools where id = st.school_id;
  insert into payments (school_id, student_id, amount, method, status, proof_path, session, term)
    values (st.school_id, st.id, p_amount, 'transfer', 'awaiting', p_path, sc.current_session, sc.current_term)
    returning id into pid;
  return pid;
end $$;

create function confirm_payment(pid uuid) returns void language plpgsql security definer set search_path = public as $$
declare p payments;
begin
  select * into p from payments where id = pid;
  if p.id is null or not has_role(p.school_id, array['owner','bursar']) then raise exception 'not allowed'; end if;
  if not school_writable(p.school_id) then raise exception 'this school is read-only'; end if;
  if p.status <> 'awaiting' then raise exception 'this payment is already dealt with'; end if;
  update payments set status = 'confirmed', confirmed_by = auth.uid(), receipt_no = next_receipt_no(p.school_id) where id = pid;
end $$;

-- Rejects a proof, or reverses a confirmed payment. A reason is always required and kept.
create function reverse_payment(pid uuid, p_reason text) returns void language plpgsql security definer set search_path = public as $$
declare p payments;
begin
  select * into p from payments where id = pid;
  if p.id is null or not has_role(p.school_id, array['owner','bursar']) then raise exception 'not allowed'; end if;
  if not school_writable(p.school_id) then raise exception 'this school is read-only'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'give a reason'; end if;
  if p.status = 'reversed' then raise exception 'already reversed'; end if;
  update payments set status = 'reversed', reverse_reason = trim(p_reason) where id = pid;
end $$;

-- What a parent or staff member needs to see about how to pay.
create function get_payment_info(sid uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not (is_staff(sid) or is_family(sid)) then raise exception 'not allowed'; end if;
  return (select jsonb_build_object('name', s.name, 'current_session', s.current_session, 'current_term', s.current_term, 'payment_methods', s.payment_methods)
            from schools s where s.id = sid);
end $$;

grant execute on function record_payment(uuid,int,text), submit_payment_proof(uuid,int,text), confirm_payment(uuid), reverse_payment(uuid,text), get_payment_info(uuid) to authenticated;
revoke execute on function next_receipt_no(uuid) from authenticated;
alter default privileges in schema public grant execute on functions to authenticated;

-- Proof of payment files: private, one folder per school and pupil.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('payment-proofs', 'payment-proofs', false, 2097152, array['image/png','image/jpeg','image/webp','application/pdf'])
on conflict (id) do nothing;

create policy proofs_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'payment-proofs' and is_parent_of(((storage.foldername(name))[2])::uuid));
create policy proofs_read on storage.objects for select to authenticated
  using (bucket_id = 'payment-proofs' and (has_role(((storage.foldername(name))[1])::uuid, array['owner','bursar'])
         or is_parent_of(((storage.foldername(name))[2])::uuid)));
