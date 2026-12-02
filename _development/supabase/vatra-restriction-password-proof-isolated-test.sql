begin;
set local role authenticated;
do $$ begin
 begin perform public.restriction_password_proof('blocked@example.test','SyntheticTestPassword!');raise exception 'public password verifier';exception when insufficient_privilege then null;end;
 begin perform public.restriction_capability_action(repeat('a',64));raise exception 'public capability endpoint';exception when insufficient_privilege then null;end;
end $$;
reset role;
set local role service_role;
do $$ declare r jsonb; token text; begin
 r:=public.restriction_password_proof('blocked@example.test','Wrong');
 if r is distinct from '{"ok":false}'::jsonb then raise exception 'wrong password disclosed notice';end if;
 r:=public.restriction_password_proof('unknown@example.test','SyntheticTestPassword!');
 if r is distinct from '{"ok":false}'::jsonb then raise exception 'unknown identity disclosed information';end if;
 r:=public.restriction_password_proof('blocked@example.test','SyntheticTestPassword!');
 if r->>'ok' is distinct from 'true' or r->'notice'->>'reason' is distinct from 'test' or r ? 'expires_in' then raise exception 'correct password proof failed';end if;
 token:=r->>'token';if token !~ '^[0-9a-f]{64}$' or r ? 'access_token' or r ? 'refresh_token' then raise exception 'invalid capability';end if;
 perform set_config('vatra.test.restriction_token',token,true);
end $$;
reset role;
-- Simulate a session opened a day ago; the moderation decision remains active.
update admin_private.restriction_capabilities set issued_at=clock_timestamp()-interval '1 day';
set local role service_role;
do $$ declare r jsonb; token text:=current_setting('vatra.test.restriction_token'); old_token text; begin
 r:=public.restriction_capability_action(token);
 if r->>'ok' is distinct from 'true' then raise exception 'old active restricted access unexpectedly expired';end if;
 old_token:=token;
 r:=public.restriction_password_proof('blocked@example.test','SyntheticTestPassword!');
 token:=r->>'token';
 if token is null or token=old_token then raise exception 'proof rotation failed';end if;
 if public.restriction_capability_action(old_token) is distinct from '{"ok":false}'::jsonb then raise exception 'old token survived new sign-in';end if;
 r:=public.restriction_capability_action(token,'This is a test of my account appeal.');
 if r->'ticket'->>'status' is distinct from 'pending' then raise exception 'scoped appeal failed';end if;
 r:=public.restriction_capability_action(repeat('a',64));
 if r is distinct from '{"ok":false}'::jsonb then raise exception 'forged token accepted';end if;
 r:=public.restriction_capability_action(token,null,true);
 if r->>'ok' is distinct from 'true' then raise exception 'revocation failed';end if;
 r:=public.restriction_capability_action(token);
 if r is distinct from '{"ok":false}'::jsonb then raise exception 'revoked token accepted';end if;
end $$;
reset role;
insert into auth.mfa_factors values('00000000-0000-4000-8000-000000000003','verified');
set local role service_role;
do $$ declare r jsonb; begin
 r:=public.restriction_password_proof('second@example.test','SyntheticTestPassword!');
 if r is distinct from '{"ok":false}'::jsonb then raise exception 'MFA bypass';end if;
 for i in 1..5 loop
  r:=public.restriction_password_proof('blocked@example.test','Wrong');
  if r is distinct from '{"ok":false}'::jsonb then raise exception 'wrong password';end if;
 end loop;
 r:=public.restriction_password_proof('blocked@example.test','SyntheticTestPassword!');
 if r is distinct from '{"ok":false}'::jsonb then raise exception 'per-account limit failed';end if;
end $$;
reset role;
do $$ begin
 if exists(select 1 from admin_private.restriction_capabilities) then raise exception 'revoked token retained';end if;
 if (select state from public.account_states where member_id=2) is distinct from 'blocked' then raise exception 'proof lifted ban';end if;
end $$;
rollback;
