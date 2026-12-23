-- Read-only. Run in the development project's SQL Editor before migrating.
-- Do not include keys, connection strings or user data in the response.
select 'column' as kind, table_name as object, column_name || ' ' || udt_name as detail
from information_schema.columns
where table_schema = 'public' and table_name in ('users','budget','purchases','orders','items','approvals')
union all
select 'policy', tablename, concat_ws(' ', policyname, cmd, qual, with_check)
from pg_policies
where schemaname = 'public' and tablename in ('users','budget','purchases','orders','items','approvals')
union all
select 'trigger', event_object_table, trigger_name || ' ' || action_statement
from information_schema.triggers
where (event_object_schema = 'public' and event_object_table in ('users','budget','purchases'))
   or (event_object_schema = 'auth' and event_object_table = 'users')
union all
select 'check function references', n.nspname, p.proname
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname in ('public','private') and p.prokind = 'f'
  and p.prosrc ~* '(user_id|slack_userid|picture|purchases)'
order by 1, 2, 3;
