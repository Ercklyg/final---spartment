import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { collectionForecast } from './collectionForecast.js';

let db, room, lease, bill;
const admin='11111111-1111-4111-8111-111111111111', tenant='22222222-2222-4222-8222-222222222222';
const id = n => `99999999-9999-4999-8999-${String(n).padStart(12,'0')}`;
const scalar = async (sql, args=[]) => (await db.query(sql, args)).rows[0].value;
async function as(user=admin) {
  await db.exec('reset role; set role authenticated;');
  await db.query("select set_config('request.jwt.sub',$1,false),set_config('request.jwt.role','authenticated',false)",[user]);
}
before(async () => {
  db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create schema extensions;
    create table auth.users(id uuid primary key,raw_user_meta_data jsonb default '{}');
    create function auth.uid() returns uuid language sql as $$select nullif(current_setting('request.jwt.sub',true),'')::uuid$$;
    create function auth.role() returns text language sql as $$select current_setting('request.jwt.role',true)$$;
    grant usage on schema auth to authenticated,anon;
    grant execute on all functions in schema auth to authenticated,anon;`);
  await db.exec(await readFile(new URL('../supabase/schema.sql',import.meta.url),'utf8'));
  await db.exec(await readFile(new URL('../supabase/migrations/202612090001_system_revisions.sql',import.meta.url),'utf8'));
  await db.exec(await readFile(new URL('../supabase/migrations/202612090002_payment_risk_boundaries.sql',import.meta.url),'utf8'));
  await db.exec(`insert into auth.users(id) values('${admin}'),('${tenant}');
    update public.profiles set role='admin' where id='${admin}';
    insert into public.buildings(name) values('Synthetic test building');`);
  room = await scalar("insert into public.rooms(building_id,room_number,floor,size_sqm,monthly_rate) select id,'101',1,9,3000 from public.buildings returning id value");
  await db.query("select public.finish_tenant_account($1,$2)",[tenant,{name:'Synthetic tenant',email:'tenant@example.test',phone:'09123456789',room,rent:3000,moveIn:'2026-07-01',leaseEnd:'2098-12-31',emergencyName:'Synthetic contact',emergencyPhone:'09987654321',relationship:'Relative'}]);
  lease = await scalar('select id value from public.leases where tenant_id=$1',[tenant]);
  await as();
  bill = await scalar("select public.create_bill($1,'rent','2026-07-01','2026-07-31',3000,0,0) value",[lease]);
});
after(async()=>{await db?.close();});

test('R54: synthetic disputed charge correction recalculates partial-payment risk without a collection pause',async()=>{
  await db.exec('reset role; begin;');
  try {
    const person=id(900), correction=id(903), payment=id(904);
    await db.query('insert into auth.users(id) values($1)',[person]);
    const testRoom=await scalar("insert into public.rooms(building_id,room_number,floor,size_sqm,monthly_rate) select id,'R54-SYNTHETIC',1,9,3000 from public.buildings limit 1 returning id value");
    await db.query('select public.finish_tenant_account($1,$2)',[person,{name:'Synthetic dispute scenario',email:'dispute@example.test',phone:'09123456789',room:testRoom,rent:3000,moveIn:'2026-07-01',leaseEnd:'2026-12-31',emergencyName:'Synthetic contact',emergencyPhone:'09987654321',relationship:'Relative'}]);
    const testLease=await scalar('select id value from public.leases where tenant_id=$1',[person]);
    await as();
    const charge=await scalar("select public.create_bill($1,'rent','2026-07-01','2026-07-31',3000,0,0) value",[testLease]);
    await scalar("select public.create_bill($1,'rent','2026-08-01','2026-08-31',3000,0,0) value",[testLease]);
    await db.query("select public.record_bill_payment($1,$2,1000,'2026-07-20','Synthetic partial payment')",[charge,payment]);
    const risk=async()=>{
      const report=await scalar("select public.analytics_report('2026-09-01','Monthly',true) value");
      return report.snapshot.collectionHealth.repeatLatePayers.find(row=>row.tenantId===person || row.tenant_id===person || row.name==='Synthetic dispute scenario');
    };
    const beforeCorrection=await risk();
    assert.ok(beforeCorrection,'two partially/unpaid past-due bills retain the risk flag before authorized correction');
    assert.equal(beforeCorrection.lateBillCount,2);
    assert.equal(beforeCorrection.overdueBalance,5000);
    for(let attempt=0;attempt<2;attempt++) await db.query('select public.adjust_bill($1,$2,1000,0,0,$3,$4)',[correction,charge,'Synthetic dispute: owner confirms entered charge should be 1000',{rent_amount:3000,electricity_amount:0,water_amount:0}]);
    assert.equal(await scalar('select rent_amount::float value from public.bills where id=$1',[charge]),1000);
    assert.equal(await scalar('select sum(amount)::float value from public.payments where bill_id=$1',[charge]),1000);
    assert.equal(await scalar('select count(*)::int value from public.bill_adjustments where id=$1',[correction]),1);
    assert.equal(await risk(),undefined,'corrected charge paid before due date leaves only one late bill, below the two-bill threshold');
  } finally {
    await db.exec('reset role; rollback;');
    await as();
  }
});

test('R17: repeated billing creates one charge', async()=>{
  await assert.rejects(db.query("select public.create_bill($1,'rent','2026-07-01','2026-07-31',3000,0,0)",[lease]),/duplicate key/);
  assert.equal(await scalar('select count(*)::int value from public.bills'),1);
});
test('R16: billing rejects periods outside lease and invalid month-end due dates', async()=>{
  for(const [period,due] of [['2026-06-01','2026-06-30'],['2099-01-01','2099-01-31'],['2026-08-01','2026-08-30']])
    await assert.rejects(db.query("select public.create_bill($1,'rent',$2,$3,3000,0,0)",[lease,period,due]),/Billing month/);
});
test('R20 R21 R22 R69: partial payment, safe retry and rejected excess leave exact balances', async()=>{
  for(let i=0;i<2;i++) await db.query("select public.record_bill_payment($1,$2,1000,'2026-07-20','partial')",[bill,id(1)]);
  assert.equal(await scalar('select sum(amount)::float value from public.payments where bill_id=$1',[bill]),1000);
  await assert.rejects(db.query("select public.record_bill_payment($1,$2,2000.01,'2026-07-20','excess')",[bill,id(2)]),/exceeds/);
  assert.equal(await scalar('select count(*)::int value from public.payments'),1);
});
test('R19 R28: bill adjustment is audited, retry-safe, and cannot undercut recorded payments',async()=>{
  const original={rent_amount:3000,electricity_amount:0,water_amount:0};
  await db.query('select public.adjust_bill($1,$2,2500,0,0,$3,$4)',[id(3),bill,'Correct entered rent',original]);
  await db.query('select public.adjust_bill($1,$2,2500,0,0,$3,$4)',[id(3),bill,'Correct entered rent',original]);
  assert.equal(await scalar('select count(*)::int value from public.bill_adjustments'),1);
  assert.equal(await scalar('select rent_amount::float value from public.bills where id=$1',[bill]),2500);
  await assert.rejects(db.query('select public.adjust_bill($1,$2,999,0,0,$3,$4)',[id(4),bill,'Invalid reduction',{...original,rent_amount:2500}]),/less than payments/);
  await assert.rejects(db.query('select public.adjust_bill($1,$2,2600,0,0,$3,$4)',[id(5),bill,'Stale edit',original]),/Bill changed/);
  const audit=(await db.query('select * from public.bill_adjustments')).rows[0];
  assert.equal(audit.performed_by,admin); assert.equal(audit.previous_values.rent_amount,3000); assert.equal(audit.revised_values.rent_amount,2500);
});
test('R7 R15: renewal extends the same lease once and preserves rent and bills',async()=>{
  for(let i=0;i<2;i++) await db.query("select public.renew_lease($1,$2,$3,'2099-12-31','2098-12-31','Agreed extension')",[id(6),tenant,lease]);
  assert.equal(await scalar('select count(*)::int value from public.lease_renewals'),1);
  assert.equal(await scalar('select count(*)::int value from public.leases'),1);
  assert.equal(await scalar('select monthly_rent::float value from public.tenant_assignments where id=$1',[tenant]),3000);
  await assert.rejects(db.query("select public.renew_lease($1,$2,$3,'2100-12-31','2098-12-31','Stale')",[id(7),tenant,lease]),/Lease changed/);
});
test('R11 R12 R13 R14: reservation leaves room unoccupied and rejects a stale competing reservation',async()=>{
  await db.exec('reset role');
  const available=await scalar("insert into public.rooms(building_id,room_number,floor,size_sqm,monthly_rate) select id,'102',1,9,2500 from public.buildings returning id value");
  await as();
  const transition=(await db.query("select public.set_room_status($1,'reserved','available') value",[available])).rows[0].value;
  assert.equal(transition.buildings.name,'Synthetic test building');
  assert.deepEqual(transition.tenant_assignments,[]);
  await assert.rejects(db.query("select public.set_room_status($1,'reserved','available')",[available]),/status changed/);
  await assert.rejects(db.query("select public.set_room_status($1,'occupied','reserved')",[available]),/requires a tenant/);
  assert.equal(await scalar('select status::text value from public.rooms where id=$1',[available]),'reserved');
  await assert.rejects(db.query("update public.rooms set status='available' where id=$1",[available]),/permission denied/);
  await assert.rejects(db.query("select public.set_room_status($1,'available','occupied')",[room]),/active lease/);
});
test('R42 R48: zero-month confirmation is dated, and cannot rewrite knowledge before confirmation',async()=>{
  await db.query("select public.confirm_zero_collection_month('2026-06-01','Reviewed synthetic ledger')");
  const rows=(await db.query('select * from public.forecast_payment_history()')).rows;
  const zero=rows.find(row=>row.is_coverage);
  assert.equal(Number(zero.amount),0); assert.ok(zero.recorded_at);
  assert.equal(collectionForecast(rows,'2026-07','2026-12-09').forecast,null);
  await assert.rejects(db.query("select public.confirm_zero_collection_month('2026-07-01','Has payments')"),/has payment/);
});
test('R51 R52 R53 R54: two late bills is the boundary; partial due-today balances do not count as late',async()=>{
  await db.exec('reset role');
  const dueToday=await scalar("insert into public.bills(lease_id,bill_type,billing_period,due_date,rent_amount) values($1,'rent','2026-08-01','2026-08-31',3000) returning id value",[lease]);
  await as();
  const report=async()=>await scalar("select public.analytics_report('2026-08-01','Monthly',true) value");
  assert.equal((await report()).snapshot.collectionHealth.repeatLatePayers.length,0,'one late July bill, August due today');
  await db.query("select public.record_bill_payment($1,$2,1000,'2026-08-31','partial on due date')",[dueToday,id(30)]);
  assert.equal((await report()).snapshot.collectionHealth.repeatLatePayers.length,0);
  await db.exec('reset role');
  await db.query("insert into public.bills(lease_id,bill_type,billing_period,due_date,electricity_amount) values($1,'utility','2026-07-01','2026-07-31',500)",[lease]);
  await as();
  const risk=(await report()).snapshot.collectionHealth.repeatLatePayers;
  assert.equal(risk.length,1); assert.equal(risk[0].lateBillCount,2); assert.equal(risk[0].overdueBalance,2000);
  await db.exec('reset role');
  await db.query("insert into public.bills(lease_id,bill_type,billing_period,due_date,water_amount) values($1,'utility','2026-06-01','2026-06-30',100)",[lease]);
  await as();
  assert.equal((await report()).snapshot.collectionHealth.repeatLatePayers[0].lateBillCount,3);
});
test('R26 R27 R28: billed, cash receipts, applied payments and receivables reconcile independently',async()=>{
  const june=await scalar("select id value from public.bills where bill_type='utility' and billing_period='2026-06-01'");
  await db.query("select public.record_bill_payment($1,$2,100,'2026-08-20','settle earlier bill')",[june,id(31)]);
  const report=await scalar("select public.analytics_report('2026-08-01','Monthly',true) value");
  assert.equal(report.snapshot.collected,1100);
  assert.equal(report.snapshot.selected.reduce((sum,b)=>sum+Number(b.paid),0),1000);
  assert.equal(report.snapshot.outstanding,4000); assert.equal(report.snapshot.overdue,2000);
  assert.equal(report.snapshot.rows.reduce((sum,b)=>sum+Number(b.total)-Number(b.paid),0),4000);
});
test('R25 R30 R31 R33: occupied, available, reserved and maintenance inventory have distinct totals',async()=>{
  await db.exec('reset role');
  await db.exec("insert into public.rooms(building_id,room_number,floor,size_sqm,monthly_rate,status) select id,'103',1,9,4100,'available' from public.buildings; insert into public.rooms(building_id,room_number,floor,size_sqm,monthly_rate,status) select id,'104',1,9,9000,'maintenance' from public.buildings;");
  await as();
  const report=await scalar("select public.analytics_report('2026-08-01','Monthly',true) value");
  assert.equal(report.snapshot.occupancy,25); assert.equal(report.snapshot.available,1); assert.equal(report.snapshot.vacancyGap,4100);
  for(const state of report.snapshot.inventory)assert.equal(state.count,1,state.status);
});
test('R8 R11 R14: reserved room confirms into one family account and duplicate email cannot add a second assignment',async()=>{
  await db.exec('reset role');
  const second=id(40), duplicate=id(41);
  await db.query('insert into auth.users(id) values($1),($2)',[second,duplicate]);
  const reserved=await scalar("select id value from public.rooms where room_number='102'");
  const account={name:'Synthetic family representative',email:'family@example.test',phone:'09123456789',room:reserved,rent:2500,moveIn:'2026-07-01',emergencyName:'Synthetic contact',emergencyPhone:'09987654321',relationship:'Relative'};
  await db.query('select public.finish_tenant_account($1,$2)',[second,account]);
  assert.equal(await scalar('select status::text value from public.rooms where id=$1',[reserved]),'occupied');
  assert.equal(await scalar('select count(*)::int value from public.leases where room_id=$1',[reserved]),1);
  await assert.rejects(db.query('select public.finish_tenant_account($1,$2)',[duplicate,account]),/available|unique|duplicate/);
  const available=await scalar("select id value from public.rooms where room_number='103'");
  await assert.rejects(db.query('select public.finish_tenant_account($1,$2)',[duplicate,{...account,room:available,email:'FAMILY@EXAMPLE.TEST'}]),/duplicate key/);
  assert.equal(await scalar('select status::text value from public.rooms where id=$1',[available]),'available','failed setup rolls back room status');
  await as();
});
test('R16: mid-month move-in and departure use the entered agreed amount without automatic proration',async()=>{
  for(const dates of [['2026-07-16',null],['2026-07-01','2026-07-15']]) {
    await db.exec('reset role; begin;');
    try {
      const target=await scalar('select id value from public.leases where tenant_id=$1',[id(40)]);
      await db.query('update public.leases set move_in_date=$1,lease_end_date=$2 where id=$3',[...dates,target]);
      await db.query('update public.tenant_assignments set move_in=$1,lease_end=$2 where id=$3',[...dates,id(40)]);
      await as();
      const partial=await scalar("select public.create_bill($1,'rent','2026-07-01','2026-07-31',1250,0,0) value",[target]);
      assert.equal(await scalar('select rent_amount::float value from public.bills where id=$1',[partial]),1250);
      assert.equal(await scalar('select monthly_rent::float value from public.tenant_assignments where id=$1',[id(40)]),2500);
      assert.equal(await scalar('select count(*)::int value from public.bills where lease_id=$1',[target]),1);
    } finally { await db.exec('rollback'); await as(); }
  }
});

test('R23: authorized payment correction preserves original values, reason and actor',async()=>{
  const expected={amount:1000,payment_date:'2026-07-20',reference_note:'partial'};
  for(let attempt=0;attempt<2;attempt++) await db.query("select public.correct_bill_payment($1,$2,900,'2026-07-20','corrected','Correct synthetic entry',$3)",[id(50),id(1),expected]);
  const audit=(await db.query('select * from public.payment_corrections where id=$1',[id(50)])).rows[0];
  assert.equal(audit.previous_values.amount,1000);assert.equal(audit.corrected_values.amount,900);assert.equal(audit.corrected_by,admin);
  assert.equal(await scalar('select count(*)::int value from public.payment_corrections where id=$1',[id(50)]),1);
  await assert.rejects(db.query("select public.correct_bill_payment($1,$2,800,'2026-07-20','corrected','',$3)",[id(51),id(1),expected]),/reason/);
});
test('R10 R67 R68: another tenant cannot read financial or audit records or invoke admin operations',async()=>{
  await as(admin); await db.exec('reset role');
  const other=id(20); await db.query('insert into auth.users(id) values($1)',[other]);
  await as(other);
  assert.equal((await db.query('select * from public.bills')).rows.length,0);
  assert.equal((await db.query('select * from public.payments')).rows.length,0);
  assert.equal((await db.query('select * from public.bill_adjustments')).rows.length,0);
  for(const sql of ["select public.forecast_payment_history()",`select public.adjust_bill('${id(21)}','${bill}',2500,0,0,'Unauthorized','{}')`,
    `select public.renew_lease('${id(22)}','${tenant}','${lease}','2100-01-01',null,'Unauthorized')`,
    `select public.set_room_status('${room}','available','occupied')`]) await assert.rejects(db.query(sql),/Administrator access required/);
  await as();
});
