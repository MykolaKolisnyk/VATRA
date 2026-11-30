do $$ begin
 if has_function_privilege('anon','public.restricted_member_names(bigint[])','execute') or has_function_privilege('anon','admin_private.restricted_member_names(bigint[])','execute') then raise exception 'Anonymous grant'; end if;
end $$;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false);
do $$ begin
 if (select count(*) from public.restricted_member_names(array[2,3,4,5,6]::bigint[]))<>1 then raise exception 'Incorrect name scope'; end if;
 if (select display_name from public.restricted_member_names(array[2]::bigint[]))<>'Allowed name' then raise exception 'Missing allowed name'; end if;
 if exists(select 1 from public.public_profiles) then raise exception 'Direct profile opened'; end if;
 if exists(select 1 from public.restricted_member_names(array(select generate_series(1,101)::bigint))) then raise exception 'Oversized request accepted'; end if;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',false);
do $$ begin
 if exists(select 1 from public.restricted_member_names(array[2,4,6]::bigint[])) then raise exception 'Blocked viewer gained access';end if;
end $$;
reset role;
