begin;
-- Researcher relayed the owner's December 11 confirmation: the extra reserved
-- room is test inventory. Preserve every stored room/lease/payment; only scope
-- operational views using the exact three confirmed test-room identifiers.
create function public.operational_room_scope(p_room uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select coalesce((select not coalesce((to_jsonb(r)->>'is_test')::boolean,false)
   and r.id not in ('4b3b39c3-ebc4-479b-a437-046a2a8d43e2'::uuid,
                   '1d434299-b5e4-4604-8fd2-9a90ac1be39e'::uuid,
                   '70b0790f-cf71-43db-8f0b-7281942954b7'::uuid)
   from public.rooms r where r.id=p_room),false);
$$;
revoke all on function public.operational_room_scope(uuid) from public,anon;
grant execute on function public.operational_room_scope(uuid) to authenticated;

create or replace function public.forecast_lease_in_scope(p_lease uuid) returns boolean
language sql stable security invoker set search_path='' as $$
 select coalesce((select public.operational_room_scope(l.room_id)
   and not coalesce((to_jsonb(p)->>'is_test')::boolean,false)
   from public.leases l join public.profiles p on p.id=l.tenant_id where l.id=p_lease),false);
$$;
revoke all on function public.forecast_lease_in_scope(uuid) from public,anon;
grant execute on function public.forecast_lease_in_scope(uuid) to authenticated;

-- Existing deployments have two supported analytics definitions (with/without
-- explicit test flags). Patch only their operational CTEs and fail atomically
-- if neither known definition is present.
do $$
declare item record; definition text; original text; changed integer:=0;
begin
 for item in select p.oid from pg_proc p join pg_namespace n on n.oid=p.pronamespace
   where n.nspname='public' and p.proname like 'analytics_report%'
 loop
  original:=pg_get_functiondef(item.oid);
  if position('operational_rooms as materialized' in original)=0 then continue; end if;
  definition:=replace(original,'select * from public.rooms where not is_test','select * from public.rooms where public.operational_room_scope(id)');
  definition:=replace(definition,'operational_rooms as materialized (select * from public.rooms)',
     'operational_rooms as materialized (select * from public.rooms r where public.operational_room_scope(r.id))');
  definition:=replace(definition,'not public.is_test_lease(','public.forecast_lease_in_scope(');
  definition:=replace(definition,'select * from public.leases l )','select * from public.leases l where public.forecast_lease_in_scope(l.id))');
  definition:=replace(definition,'join public.bills b on b.id=p.bill_id )','join public.bills b on b.id=p.bill_id where public.forecast_lease_in_scope(b.lease_id))');
  definition:=replace(definition,'from public.billing_facts(cutoff) f where true','from public.billing_facts(cutoff) f where public.forecast_lease_in_scope(f.lease_id)');
  definition:=replace(definition,'left join public.rooms r on r.id=tr.room_id )','left join public.rooms r on r.id=tr.room_id where (tr.room_id is null or public.operational_room_scope(tr.room_id)))');
  definition:=replace(definition,'left join public.rooms r on r.id=i.room_id )','left join public.rooms r on r.id=i.room_id where (i.room_id is null or public.operational_room_scope(i.room_id)))');
  definition:=replace(definition,'not coalesce(r.is_test,false)','(r.id is null or public.operational_room_scope(r.id))');
  if definition=original then raise exception 'Unsupported analytics scope definition'; end if;
  execute definition; changed:=changed+1;
 end loop;
 if changed=0 then raise exception 'No compatible operational analytics definition found'; end if;
end $$;
commit;
