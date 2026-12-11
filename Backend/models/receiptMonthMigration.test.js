import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

test('receipt-month migration preserves legacy confirmations and financial records, and checks the receipt date', async () => {
  const db = new PGlite();
  const admin='11111111-1111-4111-8111-111111111111';
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; create schema extensions;
      create table auth.users(id uuid primary key,raw_user_meta_data jsonb default '{}');
      create function auth.uid() returns uuid language sql as $$select nullif(current_setting('request.jwt.sub',true),'')::uuid$$;
      create function auth.role() returns text language sql as $$select current_setting('request.jwt.role',true)$$;
      grant usage on schema auth to authenticated,anon;
      grant execute on all functions in schema auth to authenticated,anon;`);
    await db.exec(await readFile(new URL('../supabase/schema.sql',import.meta.url),'utf8'));
    await db.exec("alter table public.notifications add column reminder_bill_ids uuid[] default '{}';");
    for (const name of ['202611190003_test_records.sql','202612090001_system_revisions.sql'])
      await db.exec(await readFile(new URL('../supabase/migrations/'+name,import.meta.url),'utf8'));
    await db.exec(`insert into auth.users(id) values('${admin}');update public.profiles set role='admin' where id='${admin}';
      insert into public.buildings(name) values('Synthetic cash test');
      insert into public.rooms(building_id,room_number,floor,size_sqm,monthly_rate) select id,'CASH',1,9,100 from public.buildings;
      insert into public.leases(tenant_id,room_id,move_in_date) select '${admin}',id,'2024-01-01' from public.rooms;
      insert into public.bills(lease_id,bill_type,billing_period,due_date,rent_amount) select id,'rent','2024-03-01','2024-03-31',100 from public.leases;
      insert into public.payments(bill_id,amount,payment_date) select id,20,'2024-02-10' from public.bills;
      insert into public.forecast_zero_months(month,confirmed_by,reason) values('2024-01-01','${admin}','Legacy bill-month confirmation');`);
    const money = async () => (await db.query('select (select jsonb_agg(b) from public.bills b) bills,(select jsonb_agg(p) from public.payments p) payments')).rows;
    const before = await money();
    await db.exec(await readFile(new URL('../supabase/migrations/202612110001_receipt_month_forecast.sql',import.meta.url),'utf8'));
    assert.deepEqual(await money(), before);
    await db.exec(await readFile(new URL('../supabase/migrations/202612110002_operational_test_inventory.sql',import.meta.url),'utf8'));
    assert.deepEqual(await money(), before);
    assert.equal((await db.query("select public.operational_room_scope('70b0790f-cf71-43db-8f0b-7281942954b7') ok")).rows[0].ok,false);
    assert.equal((await db.query('select basis from public.forecast_zero_months')).rows[0].basis,'bill_month');
    await db.exec(`set role authenticated;select set_config('request.jwt.sub','${admin}',false);select set_config('request.jwt.role','authenticated',false);`);
    assert.equal((await db.query("select public.forecast_lease_in_scope(id) ok from public.leases")).rows[0].ok,true);
    const analytics=(await db.query("select public.analytics_report('2024-03-01') report")).rows[0].report;
    assert.ok(analytics);
    await db.query("select public.confirm_zero_collection_month('2024-01-01','Verified no cash receipts')");
    assert.equal((await db.query("select count(*) n from public.forecast_zero_months where month='2024-01-01'")).rows[0].n,2);
    assert.equal((await db.query("select count(*) n from public.forecast_payment_history() where is_coverage")).rows[0].n,1);
    await assert.rejects(db.query("select public.confirm_zero_collection_month('2024-02-01','Should reject prepayment receipt')"),/Month has payment records/);
    await db.query("select public.confirm_zero_collection_month('2024-03-01','Bill exists but no March receipts')");
    await db.exec('reset role;set role anon;');
    await assert.rejects(db.query('select * from public.forecast_payment_history()'),/permission denied/);
  } finally {await db.close();}
});
