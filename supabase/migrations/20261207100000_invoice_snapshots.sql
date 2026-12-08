-- Issued invoices. The fee lines and the class a pupil had are frozen when the bursar issues the term's invoices,
-- so changing the fee structure or moving a pupil later no longer rewrites what was invoiced.
-- Discounts, scholarships and balances brought forward are NOT frozen: they stay live records with their own reasons.

create table invoice_snapshots (
  student_id uuid not null references students(id) on delete cascade,
  school_id uuid not null references schools(id) on delete cascade,
  session text not null,
  term int not null check (term between 1 and 3),
  class_name text not null,
  section text not null check (section in ('nursery','primary','jss','ss')),
  lines jsonb not null,                       -- [{name, amount, required}] for every fee of the section that term
  gross int not null check (gross >= 0),      -- total of the required lines
  issued_by uuid references auth.users(id) default auth.uid(),
  issued_at timestamptz not null default now(),
  primary key (student_id, session, term)
);
create index invoice_snapshots_school on invoice_snapshots (school_id, session, term);
alter table invoice_snapshots enable row level security;
create policy inv_read on invoice_snapshots for select using (has_role(school_id, array['owner','bursar']));
grant select on invoice_snapshots to authenticated;   -- written only by issue_invoices()
create trigger audit_invoice_snapshots after insert or update on invoice_snapshots for each row execute function audit_row_any();

-- Issue the CURRENT term's invoices for pupils still in school. Without p_replace only pupils with none are added;
-- with it every pupil's invoice is rebuilt from today's fees. Pupils whose section has no fees yet are skipped.
create function issue_invoices(p_school uuid, p_replace boolean) returns table (issued int, skipped int)
language plpgsql security definer set search_path = public as $$
declare sess text; trm int; n_issued int := 0; n_skipped int := 0; r record; ls jsonb; g int;
begin
  if not has_role(p_school, array['owner','bursar']) then raise exception 'only the proprietor or bursar can issue invoices'; end if;
  if not school_writable(p_school) then raise exception 'this school is read-only'; end if;
  select current_session, current_term into sess, trm from schools where id = p_school;
  if sess is null or trm is null then raise exception 'set the current session and term first'; end if;
  if not exists (select 1 from fee_items where school_id = p_school and session = sess and term = trm) then raise exception 'set up the fee structure for this term first'; end if;
  for r in select s.id, c.name as class_name, c.section from students s join classes c on c.id = s.class_id
           where s.school_id = p_school and coalesce(s.status, 'active') = 'active' loop
    select jsonb_agg(jsonb_build_object('name', f.name, 'amount', f.amount, 'required', f.required) order by f.name),
           coalesce(sum(f.amount) filter (where f.required), 0)::int into ls, g
      from fee_items f where f.school_id = p_school and f.session = sess and f.term = trm and f.section = r.section;
    if ls is null then n_skipped := n_skipped + 1; continue; end if;
    if p_replace then
      insert into invoice_snapshots (student_id, school_id, session, term, class_name, section, lines, gross) values (r.id, p_school, sess, trm, r.class_name, r.section, ls, g)
        on conflict (student_id, session, term) do update set class_name = excluded.class_name, section = excluded.section, lines = excluded.lines, gross = excluded.gross, issued_by = auth.uid(), issued_at = now();
      n_issued := n_issued + 1;
    else
      insert into invoice_snapshots (student_id, school_id, session, term, class_name, section, lines, gross) values (r.id, p_school, sess, trm, r.class_name, r.section, ls, g)
        on conflict (student_id, session, term) do nothing;
      if found then n_issued := n_issued + 1; end if;
    end if;
  end loop;
  return query select n_issued, n_skipped;
end $$;
grant execute on function issue_invoices(uuid, boolean) to authenticated;

-- One formula everywhere: an issued invoice's gross wins over today's fee structure.
create or replace function student_due(p_student uuid, p_session text, p_term int) returns int language sql stable security definer set search_path = public as $$
  with g as (
    select coalesce(
      (select i.gross from invoice_snapshots i where i.student_id = p_student and i.session = p_session and i.term = p_term),
      (select sum(f.amount) from fee_items f join students s on s.id = p_student join classes c on c.id = s.class_id
        where f.school_id = s.school_id and f.section = c.section and f.required and f.session = p_session and f.term = p_term), 0) as gross),
  a as (
    select coalesce(sum(value) filter (where kind = 'discount_percent'), 0) as pct,
           coalesce(sum(value) filter (where kind = 'discount_amount'), 0) as amt,
           coalesce(sum(value) filter (where kind = 'brought_forward'), 0) as bf
      from fee_adjustments where student_id = p_student and session = p_session and term = p_term)
  select (g.gross - least(g.gross, round(g.gross * least(a.pct, 100) / 100.0)::int + a.amt) + a.bf)::int from g, a $$;
revoke execute on function student_due(uuid,text,int) from authenticated;
