-- Partial refunds
alter table payments add column refunded_amount int not null default 0 check (refunded_amount >= 0);

-- Fee reminders: in the app (free) and a log of WhatsApp links the bursar opened (free). Email and the WhatsApp API are not built yet.
create table message_log (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references schools(id) on delete cascade,
  student_id uuid not null references students(id) on delete cascade,
  channel text not null check (channel in ('app','whatsapp')),
  body text not null,
  created_by uuid references auth.users(id) default auth.uid(),
  created_at timestamptz not null default now()
);
create index message_log_school_time on message_log (school_id, created_at desc);
alter table message_log enable row level security;
create policy msglog_read on message_log for select using (has_role(school_id, array['owner','bursar']));
create policy msglog_insert on message_log for insert with check (has_role(school_id, array['owner','bursar']) and school_writable(school_id) and channel = 'whatsapp');

create function send_fee_reminders(p_students uuid[], p_message text) returns int language plpgsql security definer set search_path = public as $$
declare sid uuid; st uuid; n int := 0; msg text := trim(coalesce(p_message, ''));
begin
  if array_length(p_students, 1) is null or array_length(p_students, 1) > 2000 then raise exception 'choose between 1 and 2000 pupils'; end if;
  if length(msg) < 5 or length(msg) > 500 then raise exception 'the message needs 5 to 500 letters'; end if;
  select school_id into sid from students where id = p_students[1];
  if sid is null or not has_role(sid, array['owner','bursar']) then raise exception 'not allowed'; end if;
  if not school_writable(sid) then raise exception 'this school is read-only'; end if;
  foreach st in array p_students loop
    if exists (select 1 from students where id = st and school_id = sid) then
      perform notify_users(sid, parent_users(st), 'Fee reminder', msg, '/parent/fees', 'rem:' || st || ':' || current_date);
      insert into message_log (school_id, student_id, channel, body) values (sid, st, 'app', msg);
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;
grant execute on function send_fee_reminders(uuid[], text) to authenticated;
