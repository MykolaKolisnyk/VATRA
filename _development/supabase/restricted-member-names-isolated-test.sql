do $$ begin
 if has_function_privilege('anon','public."search_restricted-members"(text,integer)','execute') or has_function_privilege('anon','security_private."search_restricted-members"(text,integer)','execute') or has_function_privilege('anon','public."restricted_member-names"(bigint[])','execute') or has_function_privilege('anon','security_private."restricted_member-names"(bigint[])','execute') then raise exception 'Anonymous grant'; end if;
end $$;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false);
do $$ begin
 if (select count(*) from public."restricted_member-names"(array[2,3,4,5,6]::bigint[]))<>1 then raise exception 'Incorrect name scope'; end if;
 if (select display_name from public."restricted_member-names"(array[2]::bigint[]))<>'Allowed name' then raise exception 'Missing allowed name'; end if;
 if (select count(*) from public."search_restricted-members"('Allowed',20))<>1 or (select count(*) from public."search_restricted-members"('id2',20))<>1 then raise exception 'Name and ID search failed';end if;
 if exists(select 1 from public."search_restricted-members"('Personal',20)) or exists(select 1 from public."search_restricted-members"('Deleted',20)) or exists(select 1 from public."search_restricted-members"('Expired',20)) or exists(select 1 from public."search_restricted-members"('%_',20)) then raise exception 'Search exposed a restricted identity or wildcard';end if;
 if exists(select 1 from public.public_profiles) then raise exception 'Direct profile opened'; end if;
 if exists(select 1 from public."restricted_member-names"(array(select generate_series(1,101)::bigint))) then raise exception 'Oversized request accepted'; end if;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',false);
do $$ begin
 if exists(select 1 from public."search_restricted-members"('Allowed',20)) then raise exception 'Blocked viewer can search';end if;
 if exists(select 1 from public."restricted_member-names"(array[2,4,6]::bigint[])) then raise exception 'Blocked viewer gained access';end if;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000099',false);
do $$ begin
 if exists(select 1 from public."search_restricted-members"('Allowed',20)) or exists(select 1 from public."restricted_member-names"(array[2]::bigint[])) then raise exception 'Unknown account gained access';end if;
end $$;
select set_config('request.jwt.claim.sub','',false);
do $$ begin
 if exists(select 1 from public."search_restricted-members"('Allowed',20)) or exists(select 1 from public."restricted_member-names"(array[2]::bigint[])) then raise exception 'Missing identity gained access';end if;
end $$;
reset role;
