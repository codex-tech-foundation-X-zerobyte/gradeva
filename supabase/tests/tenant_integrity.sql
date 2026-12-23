-- Run after migrations. Fails if any link between two school-scoped tables can point at another school's row.
-- It looks at the real foreign keys, so a table added later without a same-school guard fails here until it gets one.
do $$
declare bad text;
begin
  with sc as (select c.oid, c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
               join pg_attribute a on a.attrelid = c.oid and a.attname = 'school_id' and not a.attisdropped
              where n.nspname = 'public' and c.relkind = 'r'),
  fks as (select child.oid as child_oid, child.relname as child, att.attname as col, parent.relname as parent
            from pg_constraint k join sc child on child.oid = k.conrelid join sc parent on parent.oid = k.confrelid
            join pg_attribute att on att.attrelid = k.conrelid and att.attnum = k.conkey[1]
           where k.contype = 'f' and array_length(k.conkey, 1) = 1 and att.attname <> 'school_id' and parent.relname <> 'schools')
  select string_agg(child || '.' || col || ' -> ' || parent, ', ') into bad from fks
   where not exists (select 1 from pg_trigger t where t.tgrelid = fks.child_oid and not t.tgisinternal and t.tgname like 'ss\_%'
                       and pg_get_triggerdef(t.oid) like '%enforce_same_school(''' || fks.col || ''', ''' || fks.parent || '''%');
  if bad is not null then raise exception 'links that are not guarded against crossing schools: %', bad; end if;
  raise notice 'tenant integrity OK';
end $$;
