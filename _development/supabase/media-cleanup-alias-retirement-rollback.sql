-- Restore only the two removed service-role aliases; never recreate base tables.
begin;
set local search_path=pg_catalog;
CREATE FUNCTION public.vatra_claim_post_media_cleanup(p_token text)
 RETURNS TABLE(bucket text, object_path text, lease_id uuid)
 LANGUAGE sql
 SET search_path TO ''
AS $function$select * from public."claim_post-media-cleanup"($1)$function$;
revoke all on function public.vatra_claim_post_media_cleanup(text) from public,anon,authenticated,service_role;
grant execute on function public.vatra_claim_post_media_cleanup(text) to service_role;
comment on function public.vatra_claim_post_media_cleanup(text) is 'Temporary compatibility endpoint; migrate clients to claim_post-media-cleanup then remove after deployment verification.';
CREATE FUNCTION public.vatra_finish_post_media_cleanup(p_lease uuid, p_success boolean)
 RETURNS boolean
 LANGUAGE sql
 SET search_path TO ''
AS $function$select public."finish_post-media-cleanup"($1, $2)$function$;
revoke all on function public.vatra_finish_post_media_cleanup(uuid,boolean) from public,anon,authenticated,service_role;
grant execute on function public.vatra_finish_post_media_cleanup(uuid,boolean) to service_role;
comment on function public.vatra_finish_post_media_cleanup(uuid,boolean) is 'Temporary compatibility endpoint; migrate clients to finish_post-media-cleanup then remove after deployment verification.';
notify pgrst,'reload schema';
commit;
