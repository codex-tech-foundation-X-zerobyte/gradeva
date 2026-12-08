-- Correcting an approved score: principal or owner only, a reason is required, and every correction is kept.
create table score_corrections (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references schools(id) on delete cascade,
  score_id uuid not null references scores(id) on delete cascade,
  old_ca int not null, old_exam int not null, new_ca int not null, new_exam int not null,
  reason text not null check (length(trim(reason)) >= 5),
  corrected_by uuid references auth.users(id) default auth.uid(),
  created_at timestamptz not null default now()
);
alter table score_corrections enable row level security;
create policy corrections_read on score_corrections for select using (has_role(school_id, array['owner','principal']));

create function correct_score(p_score uuid, p_ca int, p_exam int, p_reason text) returns void language plpgsql security definer set search_path = public as $$
declare s scores;
begin
  select * into s from scores where id = p_score;
  if s.id is null or not has_role(s.school_id, array['owner','principal']) then raise exception 'not allowed'; end if;
  if not school_writable(s.school_id) then raise exception 'this school is read-only'; end if;
  if s.status <> 'approved' then raise exception 'only approved scores are corrected here'; end if;
  if p_ca < 0 or p_exam < 0 then raise exception 'scores cannot be negative'; end if;
  if length(trim(coalesce(p_reason, ''))) < 5 then raise exception 'please give a reason'; end if;
  if p_ca = s.ca and p_exam = s.exam then raise exception 'nothing has changed'; end if;
  insert into score_corrections (school_id, score_id, old_ca, old_exam, new_ca, new_exam, reason) values (s.school_id, s.id, s.ca, s.exam, p_ca, p_exam, trim(p_reason));
  update scores set ca = p_ca, exam = p_exam, change_reason = trim(p_reason) where id = s.id;   -- the grading maximums are checked by the existing trigger
end $$;
grant execute on function correct_score(uuid,int,int,text) to authenticated;
