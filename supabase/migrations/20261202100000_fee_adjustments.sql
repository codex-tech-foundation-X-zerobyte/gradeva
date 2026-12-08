-- Discounts, scholarships and balances brought forward, plus instalment plans.
-- due = fees for the pupil's section - discounts + brought forward. The same formula is in src/fees/logic.ts.

create table fee_adjustments (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references schools(id) on delete cascade,
  student_id uuid not null references students(id) on delete cascade,
  session text not null,
  term int not null check (term between 1 and 3),
  kind text not null check (kind in ('discount_percent','discount_amount','brought_forward')),
  value int not null check (value >= 0),
  reason text not null check (length(trim(reason)) between 1 and 200),
  created_by uuid references auth.users(id) default auth.uid(),
  created_at timestamptz not null default now(),
  check (kind <> 'discount_percent' or value between 1 and 100)
);
create index fee_adjustments_student on fee_adjustments (student_id, session, term);
alter table fee_adjustments enable row level security;
create policy adj_read on fee_adjustments for select using (
  has_role(school_id, array['owner','principal','bursar']) or is_parent_of(student_id) or is_student(student_id));
create policy adj_insert on fee_adjustments for insert with check (
  has_role(school_id, array['owner','bursar']) and school_writable(school_id)
  and exists (select 1 from students s where s.id = student_id and s.school_id = fee_adjustments.school_id));
create policy adj_delete on fee_adjustments for delete using (has_role(school_id, array['owner','bursar']) and school_writable(school_id));
grant select, insert, delete on fee_adjustments to authenticated;
create function audit_row_any() returns trigger language plpgsql security definer set search_path = public as $$
declare r jsonb := to_jsonb(coalesce(new, old));
begin
  insert into audit_log (school_id, actor, action, detail) values ((r ->> 'school_id')::uuid, auth.uid(), tg_table_name || ':' || tg_op, r);
  return coalesce(new, old);
end $$;
create trigger audit_fee_adjustments after insert or delete on fee_adjustments for each row execute function audit_row_any();

create table instalments (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references schools(id) on delete cascade,
  session text not null,
  term int not null check (term between 1 and 3),
  part int not null check (part between 1 and 6),
  due_date date not null,
  percent int not null check (percent between 1 and 100),
  unique (school_id, session, term, part)
);
alter table instalments enable row level security;
create policy inst_read on instalments for select using (
  has_role(school_id, array['owner','principal','bursar','registrar','teacher'])
  or exists (select 1 from parents p where p.school_id = instalments.school_id and p.user_id = auth.uid())
  or exists (select 1 from students s where s.school_id = instalments.school_id and s.user_id = auth.uid()));
grant select on instalments to authenticated;
-- written only through save_instalments(), which checks the parts add up to 100 percent

create function save_instalments(p_school uuid, p_session text, p_term int, p_parts jsonb) returns void language plpgsql security definer set search_path = public as $$
declare sid uuid; n int; total int := 0; last_d date := null; r jsonb; d date; pc int; i int := 0;
begin
  sid := p_school;
  if sid is null or not has_role(sid, array['owner','bursar']) then raise exception 'not allowed'; end if;
  if not school_writable(sid) then raise exception 'this school is read-only'; end if;
  if jsonb_typeof(p_parts) <> 'array' then raise exception 'parts must be a list'; end if;
  n := jsonb_array_length(p_parts);
  if n > 6 then raise exception 'at most 6 parts'; end if;
  for r in select * from jsonb_array_elements(p_parts) loop
    i := i + 1; d := (r ->> 'due_date')::date; pc := (r ->> 'percent')::int;
    if pc is null or pc < 1 or pc > 100 then raise exception 'each part must be 1 to 100 percent'; end if;
    if last_d is not null and d <= last_d then raise exception 'dates must be in order, one after the other'; end if;
    last_d := d; total := total + pc;
  end loop;
  if n > 0 and total <> 100 then raise exception 'the parts must add up to 100 percent, they add up to %', total; end if;
  delete from instalments where school_id = sid and session = p_session and term = p_term;
  i := 0;
  for r in select * from jsonb_array_elements(p_parts) loop
    i := i + 1; insert into instalments (school_id, session, term, part, due_date, percent) values (sid, p_session, p_term, i, (r ->> 'due_date')::date, (r ->> 'percent')::int);
  end loop;
end $$;
grant execute on function save_instalments(uuid,text,int,jsonb) to authenticated;

-- What a pupil owes this term: required fees, less discounts (never below zero), plus any balance brought forward.
create function student_due(p_student uuid, p_session text, p_term int) returns int language sql stable security definer set search_path = public as $$
  with g as (
    select coalesce((select sum(f.amount) from fee_items f join students s on s.id = p_student join classes c on c.id = s.class_id
                      where f.school_id = s.school_id and f.section = c.section and f.required and f.session = p_session and f.term = p_term), 0) as gross),
  a as (
    select coalesce(sum(value) filter (where kind = 'discount_percent'), 0) as pct,
           coalesce(sum(value) filter (where kind = 'discount_amount'), 0) as amt,
           coalesce(sum(value) filter (where kind = 'brought_forward'), 0) as bf
      from fee_adjustments where student_id = p_student and session = p_session and term = p_term)
  select (g.gross - least(g.gross, round(g.gross * least(a.pct, 100) / 100.0)::int + a.amt) + a.bf)::int from g, a $$;

create or replace function student_balance(p_student uuid, p_session text, p_term int) returns int language sql stable security definer set search_path = public as
$$ select (student_due(p_student, p_session, p_term)
         - coalesce((select sum(p.amount) from payments p where p.student_id = p_student and p.status = 'confirmed' and p.session = p_session and p.term = p_term), 0))::int $$;
revoke execute on function student_due(uuid,text,int) from authenticated;
