begin;

-- Some existing deployments predate explicit is_test flags. JSON access keeps
-- this read-only classification compatible with both schemas. The two excluded
-- IDs are the previously confirmed test-room inventory, not name heuristics.
create function public.forecast_lease_in_scope(p_lease uuid) returns boolean
language sql stable security invoker set search_path='' as $$
 select coalesce((select
   not coalesce((to_jsonb(r)->>'is_test')::boolean,false)
   and not coalesce((to_jsonb(p)->>'is_test')::boolean,false)
   and r.id not in ('4b3b39c3-ebc4-479b-a437-046a2a8d43e2'::uuid,'1d434299-b5e4-4604-8fd2-9a90ac1be39e'::uuid)
 from public.leases l join public.rooms r on r.id=l.room_id join public.profiles p on p.id=l.tenant_id
 where l.id=p_lease),false);
$$;
revoke all on function public.forecast_lease_in_scope(uuid) from public,anon,authenticated;

-- Preserve the meaning of every earlier confirmation. New confirmations concern
-- calendar receipt months, not the month of a bill being settled.
alter table public.forecast_zero_months
  add column basis text not null default 'bill_month'
  check (basis in ('bill_month','receipt_month'));
alter table public.forecast_zero_months alter column basis set default 'receipt_month';
alter table public.forecast_zero_months drop constraint forecast_zero_months_month_key;
alter table public.forecast_zero_months add constraint forecast_zero_months_month_basis_key unique(month,basis);

create or replace function public.confirm_zero_collection_month(p_month date,p_reason text) returns uuid
language plpgsql security definer set search_path='' as $$
declare result uuid;
begin
 if not public.is_admin() then raise exception 'Administrator access required'; end if;
 if p_month is null or p_month<>date_trunc('month',p_month)::date
  or p_month>=date_trunc('month',now() at time zone 'Asia/Manila')::date
  or p_reason is null or length(trim(p_reason)) not between 1 and 500
 then raise exception 'Select a completed receipt month and provide a verification reason'; end if;
 if exists(select 1 from public.payments p join public.bills b on b.id=p.bill_id
   where p.payment_date>=p_month and p.payment_date<(p_month+interval '1 month')::date
   and public.forecast_lease_in_scope(b.lease_id))
 then raise exception 'Month has payment records; it cannot be confirmed as zero'; end if;
 insert into public.forecast_zero_months(month,confirmed_by,reason,basis)
 values(p_month,auth.uid(),trim(p_reason),'receipt_month')
 on conflict(month,basis) do nothing returning id into result;
 return coalesce(result,(select id from public.forecast_zero_months where month=p_month and basis='receipt_month'));
end $$;

-- Keep the RPC's existing columns and access checks. Consumers group the
-- reconstructed payment_date; billing_period remains informational only.
create or replace function public.forecast_payment_history()
returns table(id uuid,amount numeric,payment_date date,billing_period date,recorded_at timestamptz,revisions jsonb,is_coverage boolean)
language plpgsql stable security definer set search_path='' as $$
begin
 if not public.is_admin() then raise exception 'Administrator access required'; end if;
 return query select p.id,p.amount,p.payment_date,b.billing_period,p.created_at,
 coalesce((select jsonb_agg(jsonb_build_object('created_at',c.created_at,'previous_values',c.previous_values) order by c.created_at,c.id)
   from public.payment_corrections c where c.payment_id=p.id),'[]'::jsonb),false
 from public.payments p join public.bills b on b.id=p.bill_id
 where public.forecast_lease_in_scope(b.lease_id)
 union all select z.id,0::numeric,(z.month+interval '1 month - 1 day')::date,z.month,z.confirmed_at,'[]'::jsonb,true
 from public.forecast_zero_months z where z.basis='receipt_month';
end $$;
revoke all on function public.confirm_zero_collection_month(date,text),public.forecast_payment_history() from public,anon;
grant execute on function public.confirm_zero_collection_month(date,text),public.forecast_payment_history() to authenticated;
commit;
