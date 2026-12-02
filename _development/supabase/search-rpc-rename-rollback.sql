-- Emergency rollback to the legacy RPC; requires legacy endpoint to exist.
-- All function metadata and privileges except the reviewed source reference stay unchanged.
set local lock_timeout='3s';
set local statement_timeout='45s';
do $migration$
declare f oid:='public.search_site(text,integer)'::regprocedure; old_body text; new_body text; before_meta jsonb; after_meta jsonb; old_ref text:='public."has_block-between"'; new_ref text:='public.vatra_has_block_between';
begin
 select prosrc,to_jsonb(p)-'prosrc' into strict old_body,before_meta from pg_proc p where p.oid=f;
 if md5(replace(old_body,old_ref,new_ref))<>'a5b1f2b50e99200bce3c6485a916598b' or (length(old_body)-length(replace(old_body,old_ref,'')))/length(old_ref)<>1 then raise exception 'Search function changed; review required'; end if;
 if to_regprocedure('public.vatra_has_block_between(bigint)') is null then raise exception 'Missing canonical block RPC'; end if;
 execute replace(pg_get_functiondef(f),old_ref,new_ref);
 select prosrc,to_jsonb(p)-'prosrc' into strict new_body,after_meta from pg_proc p where p.oid=f;
 if new_body is distinct from replace(old_body,old_ref,new_ref) or before_meta is distinct from after_meta then raise exception 'Unexpected search function change'; end if;
end
$migration$;
notify pgrst,'reload schema';
