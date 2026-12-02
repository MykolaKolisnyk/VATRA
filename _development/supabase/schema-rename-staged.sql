-- STAGED ONLY: review exposed schemas and external callers before applying.
-- Preserve existing public RPC names, grants, OIDs and RLS. No DROP.
begin;
set local lock_timeout='3s';
set local statement_timeout='45s';
set local search_path=pg_catalog;
do $migration$
declare
 old_names text[]:=array['vatra_guest_private','vatra_internal','vatra_market_private','vatra_restriction_private','vatra_scheduler','vatra_security_private','vatra_session_api'];
 new_names text[]:=array['guest_private','internal','market_private','restriction_private','scheduler','security_private','session_api'];
 pattern text:='vatra_(guest_private|internal|market_private|restriction_private|scheduler|security_private|session_api)';
 i int; r record; definition text; job_command text;
begin
 for i in 1..array_length(old_names,1) loop
  if not exists(select 1 from pg_namespace where nspname=old_names[i]) or exists(select 1 from pg_namespace where nspname=new_names[i]) then
   raise exception 'Missing source schema or conflicting destination: %',old_names[i];
  end if;
 end loop;
 if exists(select 1 from pg_db_role_setting where array_to_string(setconfig,',') ~ pattern) then
  raise exception 'Review database or role settings before migration';
 end if;
 if exists(select 1 from pg_proc p join pg_language l on l.oid=p.prolang
  where (p.prosrc ~ pattern or array_to_string(p.proconfig,',') ~ pattern)
    and (p.prokind<>'f' or l.lanname not in ('sql','plpgsql') or pg_get_userbyid(p.proowner)<>current_user)) then
  raise exception 'Unexpected routine language, kind or owner';
 end if;
 -- PostgreSQL updates OID-based dependencies, but not string-bodied routines.
 for i in 1..array_length(old_names,1) loop
  execute format('alter schema %I rename to %I',old_names[i],new_names[i]);
 end loop;
 for r in select p.oid,p.proacl,p.proowner,p.prosecdef from pg_proc p
  where p.prosrc ~ pattern or array_to_string(p.proconfig,',') ~ pattern
 loop
  definition:=pg_get_functiondef(r.oid);
  for i in 1..array_length(old_names,1) loop
   definition:=replace(definition,old_names[i],new_names[i]);
  end loop;
  execute definition;
  if not exists(select 1 from pg_proc p where p.oid=r.oid and p.proacl is not distinct from r.proacl and p.proowner=r.proowner and p.prosecdef=r.prosecdef) then
   raise exception 'Routine security attributes changed: %',r.oid;
  end if;
 end loop;
 for r in select jobid,command from cron.job where command ~ pattern loop
  job_command:=r.command;
  for i in 1..array_length(old_names,1) loop
   job_command:=replace(job_command,old_names[i],new_names[i]);
  end loop;
  perform cron.alter_job(r.jobid,command=>job_command);
 end loop;
 if exists(select 1 from pg_proc where prosrc ~ pattern or array_to_string(proconfig,',') ~ pattern)
   or exists(select 1 from cron.job where command ~ pattern)
   or exists(select 1 from pg_namespace where nspname=any(old_names)) then
  raise exception 'Unresolved legacy schema reference';
 end if;
end
$migration$;
notify pgrst,'reload schema';
commit;
