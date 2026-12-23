-- Run after migrations:  psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/function_privileges.sql
-- Fails loudly if a visitor can run anything beyond the three public lookups, or if a signed-in user can run an internal function.
do $$
declare bad text;
begin
  select string_agg(p.proname, ', ') into bad from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and has_function_privilege('anon', p.oid, 'execute') and p.proname not in ('get_school_public','slug_available','search_schools','get_apply_info','entrance_login','entrance_join','entrance_save','entrance_submit');
  if bad is not null then raise exception 'visitors (not signed in) can run: %', bad; end if;

  select string_agg(p.proname, ', ') into bad from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and has_function_privilege('authenticated', p.oid, 'execute')
     and p.proname in ('entrance_pin','entrance_state','entrance_resolve','cbt_load','cbt_score','cbt_pupil','cbt_clean','finish_payout_account','ai_credit_kobo','ai_status_internal','ai_reserve','ai_settle','ai_release','reserve_online_payment','enforce_same_school','block_login_domain_signups','submit_application','confirm_billing','confirm_paystack','next_receipt_no','notify_users','parent_users','role_users','start_trial_if_ready','student_balance','student_due','scores_validate','scores_lock','schools_guard','audit_row','audit_row_any','students_left_no_class','seed_demo_school','seed_demo_extras','timetable_slot_check','homework_new','staff_attendance_check','pupil_documents_check');
  if bad is not null then raise exception 'signed-in users can run internal functions: %', bad; end if;

  select string_agg(p.proname, ', ') into bad from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname in ('has_role','is_staff','is_family','is_parent_of','is_student','is_super','is_platform_admin','platform_role_in','school_writable','teaches_class','teaches_subject')
     and not has_function_privilege('authenticated', p.oid, 'execute');
  if bad is not null then raise exception 'row-level security helpers not runnable by signed-in users: %', bad; end if;
  raise notice 'function privileges OK';
end $$;
