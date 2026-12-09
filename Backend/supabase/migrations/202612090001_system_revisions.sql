begin;

-- Keep the existing checked bill writer and add lease/date boundaries.
alter function public.create_bill(uuid,text,date,date,numeric,numeric,numeric) rename to create_bill_before_revision;
revoke all on function public.create_bill_before_revision(uuid,text,date,date,numeric,numeric,numeric) from public,anon,authenticated;
create function public.create_bill(p_lease uuid,p_type text,p_period date,p_due date,p_rent numeric,p_electricity numeric,p_water numeric)
returns uuid language plpgsql security definer set search_path='' as $$
declare l public.leases;
begin
 if not public.is_admin() then raise exception 'Administrator access required'; end if;
 select * into l from public.leases where id=p_lease and status='active' for share;
 if not found then raise exception 'Select an active lease'; end if;
 if p_period is null or p_period<>date_trunc('month',p_period)::date or p_due is null
  or p_due<>(p_period+interval '1 month - 1 day')::date
  or p_period<date_trunc('month',l.move_in_date)::date
  or (l.lease_end_date is not null and p_period>date_trunc('month',l.lease_end_date)::date)
 then raise exception 'Billing month must fall within the lease and use its month-end due date'; end if;
 return public.create_bill_before_revision(p_lease,p_type,p_period,p_due,p_rent,p_electricity,p_water);
end $$;
revoke all on function public.create_bill(uuid,text,date,date,numeric,numeric,numeric) from public,anon;
grant execute on function public.create_bill(uuid,text,date,date,numeric,numeric,numeric) to authenticated;

-- Audit records are append-only to application users.
create table public.bill_adjustments (
 id uuid primary key, bill_id uuid not null references public.bills(id),
 performed_by uuid not null references public.profiles(id), reason text not null,
 previous_values jsonb not null, revised_values jsonb not null,
 created_at timestamptz not null default clock_timestamp(),
 check(length(trim(reason)) between 1 and 500)
);
create table public.lease_renewals (
 id uuid primary key, lease_id uuid not null references public.leases(id),
 performed_by uuid not null references public.profiles(id), reason text not null,
 previous_end date, revised_end date not null,
 created_at timestamptz not null default clock_timestamp(),
 check(length(trim(reason)) between 1 and 500)
);
create table public.forecast_zero_months (
 id uuid primary key default gen_random_uuid(), month date not null unique,
 confirmed_by uuid not null references public.profiles(id), reason text not null,
 confirmed_at timestamptz not null default clock_timestamp(),
 check(month=date_trunc('month',month)::date),check(length(trim(reason)) between 1 and 500)
);
alter table public.bill_adjustments enable row level security;
alter table public.lease_renewals enable row level security;
alter table public.forecast_zero_months enable row level security;
revoke all on public.bill_adjustments,public.lease_renewals,public.forecast_zero_months from public,anon,authenticated;
grant select on public.bill_adjustments,public.lease_renewals,public.forecast_zero_months to authenticated;
grant all on public.bill_adjustments,public.lease_renewals,public.forecast_zero_months to service_role;
create policy admin_read on public.bill_adjustments for select to authenticated using(public.is_admin());
create policy admin_read on public.lease_renewals for select to authenticated using(public.is_admin());
create policy admin_read on public.forecast_zero_months for select to authenticated using(public.is_admin());

create function public.adjust_bill(p_id uuid,p_bill uuid,p_rent numeric,p_electricity numeric,p_water numeric,p_reason text,p_expected jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare b public.bills; old_values jsonb; revised jsonb; prior public.bill_adjustments; paid numeric;
begin
 if not public.is_admin() then raise exception 'Administrator access required'; end if;
 if p_id is null or p_bill is null or p_reason is null or length(trim(p_reason)) not between 1 and 500
  or p_rent is null or p_electricity is null or p_water is null
  or p_rent<0 or p_electricity<0 or p_water<0 or p_rent+p_electricity+p_water<=0
  or p_rent+p_electricity+p_water>9999999999.99
  or p_rent<>round(p_rent,2) or p_electricity<>round(p_electricity,2) or p_water<>round(p_water,2)
 then raise exception 'Check adjustment amounts and reason'; end if;
 select * into b from public.bills where id=p_bill for update;
 if not found then raise exception 'Bill not found'; end if;
 revised:=jsonb_build_object('rent_amount',p_rent,'electricity_amount',p_electricity,'water_amount',p_water);
 select * into prior from public.bill_adjustments where id=p_id;
 if found then
  if prior.bill_id=p_bill and prior.revised_values=revised and prior.reason=trim(p_reason) and prior.previous_values=p_expected then return p_id; end if;
  raise exception 'Adjustment identifier already used';
 end if;
 if (b.bill_type='rent' and (p_electricity<>0 or p_water<>0)) or (b.bill_type='utility' and p_rent<>0) then raise exception 'Amounts do not match bill type'; end if;
 old_values:=jsonb_build_object('rent_amount',b.rent_amount,'electricity_amount',b.electricity_amount,'water_amount',b.water_amount);
 if p_expected is distinct from old_values then raise exception 'Bill changed. Refresh before adjusting'; end if;
 if revised=old_values then raise exception 'Change at least one amount'; end if;
 select coalesce(sum(amount),0) into paid from public.payments where bill_id=p_bill;
 if p_rent+p_electricity+p_water<paid then raise exception 'Adjusted bill cannot be less than payments already recorded'; end if;
 insert into public.bill_adjustments(id,bill_id,performed_by,reason,previous_values,revised_values)
 values(p_id,p_bill,auth.uid(),trim(p_reason),old_values,revised);
 update public.bills set rent_amount=p_rent,electricity_amount=p_electricity,water_amount=p_water,
 status=case when paid>=p_rent+p_electricity+p_water then 'paid'::public.bill_status when paid>0 then 'partially_paid'::public.bill_status else 'pending'::public.bill_status end where id=p_bill;
 insert into public.notifications(tenant_id,title,message,kind,source_id)
 select tenant_id,'Bill adjusted','Your '||b.bill_type||' bill for '||to_char(b.billing_period,'YYYY-MM')||' was adjusted. Reason: '||trim(p_reason),'bill',p_bill from public.leases where id=b.lease_id;
 return p_id;
end $$;

create function public.renew_lease(p_id uuid,p_tenant uuid,p_lease uuid,p_end date,p_expected_end date,p_reason text)
returns uuid language plpgsql security definer set search_path='' as $$
declare l public.leases; prior public.lease_renewals;
begin
 if not public.is_admin() then raise exception 'Administrator access required'; end if;
 if p_id is null or p_end is null or p_reason is null or length(trim(p_reason)) not between 1 and 500 then raise exception 'Check renewal date and reason'; end if;
 -- Match move-out's lock order to avoid concurrent renew/move-out deadlocks.
 perform 1 from public.tenant_assignments where id=p_tenant and status='active' for update;
 if not found then raise exception 'Active tenant assignment not found'; end if;
 select * into l from public.leases where id=p_lease and tenant_id=p_tenant for update;
 if not found then raise exception 'Lease not found'; end if;
 select * into prior from public.lease_renewals where id=p_id;
 if found then
  if prior.lease_id=p_lease and prior.revised_end=p_end and prior.previous_end is not distinct from p_expected_end and prior.reason=trim(p_reason) then return p_id; end if;
  raise exception 'Renewal identifier already used';
 end if;
 if l.status<>'active' or l.lease_end_date is distinct from p_expected_end then raise exception 'Lease changed. Refresh before renewing'; end if;
 if p_end<=coalesce(l.lease_end_date,l.move_in_date) or p_end<(now() at time zone 'Asia/Manila')::date then raise exception 'Renewal must extend the lease to today or a later date'; end if;
 insert into public.lease_renewals(id,lease_id,performed_by,reason,previous_end,revised_end) values(p_id,p_lease,auth.uid(),trim(p_reason),l.lease_end_date,p_end);
 update public.leases set lease_end_date=p_end where id=p_lease;
 update public.tenant_assignments set lease_end=p_end where id=p_tenant;
 insert into public.notifications(tenant_id,title,message,kind,source_id) values(p_tenant,'Lease renewed','Your lease end date is now '||p_end||'. Existing bills and agreed rent are unchanged.','tenancy',p_id);
 return p_id;
end $$;

-- Compare-and-set serializes competing admin reservations. Lease occupancy
-- is only set by the assignment transaction, never by an inventory status edit.
create function public.set_room_status(p_room uuid,p_status text,p_expected text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.rooms;
begin
 if not public.is_admin() then raise exception 'Administrator access required'; end if;
 if p_status is null or p_status not in ('available','reserved','maintenance') then raise exception 'Occupied status requires a tenant assignment'; end if;
 select * into r from public.rooms where id=p_room for update;
 if not found then raise exception 'Room not found'; end if;
 if r.status::text is distinct from p_expected then raise exception 'Room status changed. Refresh before retrying'; end if;
 if exists(select 1 from public.leases where room_id=p_room and status='active') then raise exception 'Room has an active lease'; end if;
 update public.rooms set status=p_status::public.room_status where id=p_room returning * into r;
 return to_jsonb(r)||jsonb_build_object('buildings',(select jsonb_build_object('name',name) from public.buildings where id=r.building_id),
  'tenant_assignments',coalesce((select jsonb_agg(jsonb_build_object('full_name',full_name)) from public.tenant_assignments where room_id=r.id),'[]'::jsonb));
end $$;

-- Force status changes through the locked transition function. Ordinary room
-- details remain editable through the existing admin RLS policy.
revoke update on public.rooms from authenticated;
grant update(building_id,room_number,floor,size_sqm,monthly_rate,capacity,description) on public.rooms to authenticated;

-- Confirm an administrator-held reservation inside account/lease creation.
-- The trigger still takes the room lock before it can become occupied.
create or replace function public.assign_tenant_room() returns trigger language plpgsql security definer set search_path='' as $$
begin
 perform 1 from public.rooms where id=new.room_id and status in ('available','reserved') for update;
 if not found then raise exception 'Room is no longer available or reserved'; end if;
 update public.rooms set status='occupied' where id=new.room_id;
 return new;
end $$;

create function public.confirm_zero_collection_month(p_month date,p_reason text) returns uuid
language plpgsql security definer set search_path='' as $$
declare result uuid;
begin
 if not public.is_admin() then raise exception 'Administrator access required'; end if;
 if p_month is null or p_month<>date_trunc('month',p_month)::date or p_month>=date_trunc('month',now() at time zone 'Asia/Manila')::date
  or p_reason is null or length(trim(p_reason)) not between 1 and 500 then raise exception 'Select a completed month and provide a verification reason'; end if;
 if exists(select 1 from public.payments p join public.bills b on b.id=p.bill_id where b.billing_period=p_month) then raise exception 'Month has payment records; it cannot be confirmed as zero'; end if;
 insert into public.forecast_zero_months(month,confirmed_by,reason) values(p_month,auth.uid(),trim(p_reason))
 on conflict(month) do nothing returning id into result;
 return coalesce(result,(select id from public.forecast_zero_months where month=p_month));
end $$;

-- A new RPC preserves compatibility with existing consumers of forecast_payments.
-- Correction history allows point-in-time amounts and dates to be reconstructed.
create function public.forecast_payment_history()
returns table(id uuid,amount numeric,payment_date date,billing_period date,recorded_at timestamptz,revisions jsonb,is_coverage boolean)
language plpgsql stable security definer set search_path='' as $$
begin
 if not public.is_admin() then raise exception 'Administrator access required'; end if;
 return query select p.id,p.amount,p.payment_date,b.billing_period,p.created_at,
 coalesce((select jsonb_agg(jsonb_build_object('created_at',c.created_at,'previous_values',c.previous_values) order by c.created_at,c.id) from public.payment_corrections c where c.payment_id=p.id),'[]'::jsonb),false
 from public.payments p join public.bills b on b.id=p.bill_id
 union all select z.id,0::numeric,(z.month+interval '1 month - 1 day')::date,z.month,z.confirmed_at,'[]'::jsonb,true
 from public.forecast_zero_months z;
end $$;

revoke all on function public.adjust_bill(uuid,uuid,numeric,numeric,numeric,text,jsonb),public.renew_lease(uuid,uuid,uuid,date,date,text),public.set_room_status(uuid,text,text),public.confirm_zero_collection_month(date,text),public.forecast_payment_history() from public,anon;
grant execute on function public.adjust_bill(uuid,uuid,numeric,numeric,numeric,text,jsonb),public.renew_lease(uuid,uuid,uuid,date,date,text),public.set_room_status(uuid,text,text),public.confirm_zero_collection_month(date,text),public.forecast_payment_history() to authenticated;
notify pgrst,'reload schema';
commit;
