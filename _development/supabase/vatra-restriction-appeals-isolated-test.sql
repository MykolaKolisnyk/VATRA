begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
do $$ begin
 begin perform public.restriction_appeal_owner(auth.uid(),'2026-11-30T00:00:00Z',repeat('x',20));raise exception 'member reached trusted gateway';exception when insufficient_privilege then null;end;
 begin perform public.restriction_appeal_list(0);raise exception 'member read private appeals';exception when insufficient_privilege then null;end;
 begin perform public.restriction_appeal_review(gen_random_uuid(),'resolved','test');raise exception 'member reviewed appeal';exception when insufficient_privilege then null;end;
end $$;
reset role;
set local role service_role;
do $$ declare r jsonb; first_id text; begin
 r:=public.restriction_appeal_owner('00000000-0000-4000-8000-000000000002','2026-11-30T00:00:00Z');
 if r->>'ok' is distinct from 'true' or r->'ticket' is distinct from 'null'::jsonb then raise exception 'empty ticket failed';end if;
 r:=public.restriction_appeal_owner('00000000-0000-4000-8000-000000000002','2026-11-29T00:00:00Z',repeat('x',20));
 if r->>'ok' is distinct from 'false' then raise exception 'old restriction proof accepted';end if;
 r:=public.restriction_appeal_owner('00000000-0000-4000-8000-000000000004','2026-11-30T00:00:00Z',repeat('x',20));
 if r->>'ok' is distinct from 'false' then raise exception 'unrestricted account accepted';end if;
 r:=public.restriction_appeal_owner('00000000-0000-4000-8000-000000000002','2026-11-30T00:00:00Z','short');
 if r->>'ok' is distinct from 'false' then raise exception 'short statement accepted';end if;
 r:=public.restriction_appeal_owner('00000000-0000-4000-8000-000000000002','2026-11-30T00:00:00Z','This restriction is incorrect.');
 first_id:=r->'ticket'->>'id';
 if first_id is null or r->'ticket'->>'status' is distinct from 'pending' then raise exception 'submission failed';end if;
 r:=public.restriction_appeal_owner('00000000-0000-4000-8000-000000000002','2026-11-30T00:00:00Z','A different statement to duplicate the appeal.');
 if r->'ticket'->>'id' is distinct from first_id or r->'ticket'->>'statement' is distinct from 'This restriction is incorrect.' then raise exception 'duplicate overwrote ticket';end if;
 r:=public.restriction_appeal_owner('00000000-0000-4000-8000-000000000003','2026-11-30T00:00:00Z');
 if r->'ticket' is distinct from 'null'::jsonb then raise exception 'cross-account ticket access';end if;
end $$;
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
do $$ declare r jsonb; ticket uuid; begin
 r:=public.restriction_appeal_list(0);
 if jsonb_array_length(r)<>1 then raise exception 'incorrect admin list';end if;
 ticket:=(r->0->>'id')::uuid;
 r:=public.restriction_appeal_review(ticket,'resolved','Рішення переглянуто.');
 if r->>'ok' is distinct from 'true' then raise exception 'review failed';end if;
 r:=public.restriction_appeal_review(ticket,'rejected','Overwrite');
 if r->>'ok' is distinct from 'false' then raise exception 'duplicate review accepted';end if;
end $$;
reset role;
do $$ begin
 if (select count(*) from admin_private.admin_audit where action='restriction_appeal_review')<>1 then raise exception 'audit missing or duplicated';end if;
 if (select state from public.account_states where member_id=2) is distinct from 'blocked' then raise exception 'review unexpectedly changed restriction';end if;
end $$;
set local role service_role;
do $$ declare r jsonb; begin
 r:=public.restriction_appeal_owner('00000000-0000-4000-8000-000000000002','2026-11-30T00:00:00Z');
 if r->'ticket'->>'response' is distinct from 'Рішення переглянуто.' then raise exception 'response not visible to owner';end if;
end $$;
reset role;
update admin_private.account_restrictions set blocked_at='2026-12-01T00:00:00Z' where member_id=2;
set local role service_role;
do $$ declare r jsonb; begin
 r:=public.restriction_appeal_owner('00000000-0000-4000-8000-000000000002','2026-11-30T00:00:00Z');
 if r->>'ok' is distinct from 'false' then raise exception 'revoked restriction proof accepted';end if;
end $$;
rollback;
