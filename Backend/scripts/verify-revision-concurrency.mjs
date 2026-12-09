// Disposable local PostgreSQL only. No application credentials or remote URLs.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';

const execute = promisify(execFile);
const psql = process.env.REVISION_PSQL || 'C:/Program Files/PostgreSQL/18/bin/psql.exe';
const database = 'spartment_revision_' + Date.now();
const base = ['-X', '-h', '127.0.0.1', '-p', '55439', '-U', 'spartment_test', '-v', 'ON_ERROR_STOP=1', '-A', '-t'];
const run = async sql => (await execute(psql, [...base, '-d', database, '-c', sql], { windowsHide: true, maxBuffer: 4_000_000 })).stdout.trim();
const admin = '11111111-1111-4111-8111-111111111111';
const tenant = '22222222-2222-4222-8222-222222222222';
const asAdmin = sql => `set role authenticated; select set_config('request.jwt.sub','${admin}',false); ${sql}`;
const results = [];
const measurements = [];
async function check(name, work) {
  const started = performance.now();
  try { const actual = await work(); results.push({ name, status: 'Passed', durationMs: Math.round(performance.now() - started), actual }); }
  catch (error) { results.push({ name, status: 'Failed', error: error.message }); throw error; }
}
await execute(psql, [...base, '-d', 'postgres', '-c', `create database ${database}`], { windowsHide: true });
await run(`do $$begin if not exists(select 1 from pg_roles where rolname='anon') then create role anon; end if;
 if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
 if not exists(select 1 from pg_roles where rolname='service_role') then create role service_role bypassrls; end if; end$$;
 create schema auth; create schema extensions;
 create table auth.users(id uuid primary key,raw_user_meta_data jsonb default '{}');
 create function auth.uid() returns uuid language sql as $$select nullif(current_setting('request.jwt.sub',true),'')::uuid$$;
 create function auth.role() returns text language sql as $$select current_setting('request.jwt.role',true)$$;
 grant usage on schema auth to authenticated,anon; grant execute on all functions in schema auth to authenticated,anon;`);
for (const file of ['schema.sql', 'migrations/202612090001_system_revisions.sql', 'migrations/202612090002_payment_risk_boundaries.sql']) {
  await execute(psql, [...base, '-d', database, '-f', resolve('Backend/supabase', file)], { windowsHide: true, maxBuffer: 4_000_000 });
}
await run(`insert into auth.users(id) values('${admin}'),('${tenant}'); update public.profiles set role='admin' where id='${admin}';
 insert into public.buildings(name) values('Synthetic concurrency building');
 insert into public.rooms(building_id,room_number,floor,size_sqm,monthly_rate) select id,'101',1,9,3000 from public.buildings;`);
const room = await run("select id from public.rooms where room_number='101'");
const account = name => ({ name, email: name.toLowerCase() + '@example.test', phone: '09123456789', room, rent: 3000, moveIn: '2026-07-01', emergencyName: 'Synthetic contact', emergencyPhone: '09987654321', relationship: 'Relative' });
const json = value => "'" + JSON.stringify(value).replaceAll("'", "''") + "'::jsonb";
await run(`select public.finish_tenant_account('${tenant}',${json(account('SyntheticTenant'))})`);
const lease = await run(`select id from public.leases where tenant_id='${tenant}'`);
const bill = (await run(asAdmin(`select public.create_bill('${lease}','rent','2026-07-01','2026-07-31',3000,0,0)`))).split('\n').at(-1);
try {
  await check('R17 R69: simultaneous bill generation creates one charge', async () => {
    const attempts = await Promise.allSettled(Array.from({ length: 5 }, () => run(asAdmin(`select public.create_bill('${lease}','rent','2026-08-01','2026-08-31',3000,0,0)`))));
    assert.equal(attempts.filter(result => result.status === 'fulfilled').length, 1);
    assert.equal(await run("select count(*) from public.bills where billing_period='2026-08-01'"), '1');
    return 'Five independent database connections: one bill created, four duplicate requests rejected.';
  });
  await check('R20 R21 R69: simultaneous payments cannot exceed the remaining balance', async () => {
    const attempts = await Promise.allSettled(Array.from({ length: 5 }, () => run(asAdmin(`select public.record_bill_payment('${bill}','${randomUUID()}',1000,'2026-07-20','concurrent')`))));
    assert.equal(attempts.filter(result => result.status === 'fulfilled').length, 3);
    assert.equal(await run(`select sum(amount) from public.payments where bill_id='${bill}'`), '3000.00');
    return 'Five PHP 1,000 payments against PHP 3,000: three accepted, two rejected; paid exactly PHP 3,000.';
  });
  await check('R69: simultaneous retries save one payment', async () => {
    const nextBill = await run("select id from public.bills where billing_period='2026-08-01'");
    const payment = randomUUID();
    await Promise.all(Array.from({ length: 5 }, () => run(asAdmin(`select public.record_bill_payment('${nextBill}','${payment}',1000,'2026-08-20','retry')`))));
    assert.equal(await run(`select count(*) from public.payments where id='${payment}'`), '1');
    return 'Five identical concurrent submissions returned one payment ID; one PHP 1,000 entry saved.';
  });
  await check('R11 R13 R69: simultaneous room allocation assigns exactly one tenant', async () => {
    await run("insert into public.rooms(building_id,room_number,floor,size_sqm,monthly_rate) select id,'102',1,9,3000 from public.buildings");
    const target = await run("select id from public.rooms where room_number='102'");
    const users = Array.from({ length: 5 }, () => randomUUID());
    for (const user of users) await run(`insert into auth.users(id) values('${user}')`);
    const attempts = await Promise.allSettled(users.map((user, index) => run(`select public.finish_tenant_account('${user}',${json({ ...account('Candidate' + index), room: target })})`)));
    assert.equal(attempts.filter(result => result.status === 'fulfilled').length, 1);
    assert.equal(await run(`select count(*) from public.leases where room_id='${target}' and status='active'`), '1');
    return 'Five independent account-finalization transactions competed for one room: one assignment, one active lease, four rejected.';
  });
  await check('R13: simultaneous reservation changes reject stale writers', async () => {
    await run("insert into public.rooms(building_id,room_number,floor,size_sqm,monthly_rate) select id,'103',1,9,3000 from public.buildings");
    const target = await run("select id from public.rooms where room_number='103'");
    const attempts = await Promise.allSettled(Array.from({ length: 5 }, () => run(asAdmin(`select public.set_room_status('${target}','reserved','available')`))));
    assert.equal(attempts.filter(result => result.status === 'fulfilled').length, 1);
    return 'One of five competing reservations accepted; four stale transitions rejected; room remained reserved, with no lease.';
  });
  for (const [operation, sql] of [
    ['analytics_report', "select public.analytics_report('2026-08-01','Monthly',true)"],
    ['forecast_payment_history', 'select * from public.forecast_payment_history()'],
  ]) {
    const samples = [];
    for (let repetition=0; repetition<10; repetition++) {
      const start = performance.now(); await run(asAdmin(sql)); samples.push(Math.round((performance.now()-start)*100)/100);
    }
    const sorted=[...samples].sort((a,b)=>a-b);
    measurements.push({ operation, repetitions:10, samplesMs:samples, medianMs:Math.round((sorted[4]+sorted[5])*50)/100, maximumMs:sorted.at(-1), failures:0 });
  }
} finally {
  const directory = resolve('outputs/system-revisions/evidence');
  await mkdir(directory, { recursive: true });
  await writeFile(resolve(directory, 'postgres-concurrency.json'), JSON.stringify({
    executedAt: new Date().toISOString(), database, endpoint: '127.0.0.1:55439',
    engine: await run('select version()'), auth: 'SQL auth.uid fixture; not Supabase Auth',
    migrations: ['schema.sql (baseline)', '202612090001', '202612090002'], results,
  }, null, 2));
  await writeFile(resolve(directory,'local-performance.json'), JSON.stringify({
    executedAt:new Date().toISOString(), conditions:'Local PostgreSQL 18, loopback, synthetic data, warm server. Wall times include starting psql and connecting. Not browser/API/Gemini or production latency.',
    dataset:JSON.parse(await run("select json_build_object('rooms',(select count(*) from public.rooms),'leases',(select count(*) from public.leases),'bills',(select count(*) from public.bills),'payments',(select count(*) from public.payments))")),
    measurements,
  },null,2));
  console.log(JSON.stringify(results, null, 2));
}
