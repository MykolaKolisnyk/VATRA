-- Remove an unused overlapping index for per-avatar comment pagination.
-- All four indexed columns are NOT NULL; the retained index supports both ASC
-- and DESC scans for created_at,id when owner_vatra_id and avatar_path are fixed.
begin;
set local lock_timeout='3s';
set local statement_timeout='30s';
set local search_path=pg_catalog;
lock table public.avatar_comments in access exclusive mode;
do $guard$
declare a record; b record;
begin
 select i.*,c.relname,c.relam,c.reloptions into strict a from pg_index i join pg_class c on c.oid=i.indexrelid where c.oid=to_regclass('public."avatar_comments-owner-newest-idx"');
 select i.*,c.relname,c.relam,c.reloptions into strict b from pg_index i join pg_class c on c.oid=i.indexrelid where c.oid=to_regclass('public."avatar_comments-photo-idx"');
 if a.indrelid<>'public.avatar_comments'::regclass or b.indrelid<>a.indrelid or a.indkey::text<>'2 3 6 1' or a.indkey<>b.indkey or a.indclass<>b.indclass or a.indcollation<>b.indcollation or a.indnkeyatts<>4 or b.indnkeyatts<>4 or a.indnatts<>4 or b.indnatts<>4 or a.relam<>b.relam or a.reloptions is distinct from b.reloptions or a.indpred is not null or b.indpred is not null or a.indexprs is not null or b.indexprs is not null or a.indoption::text<>'0 0 3 3' or b.indoption::text<>'0 0 0 0' or not(a.indisvalid and a.indisready and a.indislive and b.indisvalid and b.indisready and b.indislive) or a.indisunique or a.indisprimary or a.indisreplident or a.indisclustered or a.indisexclusion then raise exception 'Unexpected index definition'; end if;
 if (select count(*) from pg_attribute where attrelid=a.indrelid and attnum in (1,2,3,6) and attnotnull)<>4 or exists(select 1 from pg_constraint where conindid=a.indexrelid) or exists(select 1 from pg_depend where refclassid='pg_class'::regclass and refobjid=a.indexrelid) or obj_description(a.indexrelid,'pg_class') is not null or coalesce((select idx_scan from pg_stat_user_indexes where indexrelid=a.indexrelid),-1)<>0 then raise exception 'Index still needed or inventory changed'; end if;
end
$guard$;
drop index public."avatar_comments-owner-newest-idx" restrict;
commit;
