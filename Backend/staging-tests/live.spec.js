import { test,expect,request } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { readStagingContext,verifyStagingMarker } from '../scripts/staging-context.mjs';

let context;
test.beforeAll(async()=>{context=await readStagingContext(process.env.STAGING_CONTEXT_FILE);if(!context.fixtures?.completed)throw new Error('Create the synthetic staging fixtures first.');});
async function client(account) {
  const api=await request.newContext({baseURL:context.frontendUrl,extraHTTPHeaders:{Origin:context.frontendUrl,'X-Spartment-Request':'1'}});
  await verifyStagingMarker(api,context);
  if(account){const response=await api.post('/api/auth/login',{data:{email:account.email,password:account.password}});expect(response.ok()).toBe(true);}
  return api;
}

test('actual signed-out and tenant sessions cannot retrieve administrator or another tenant records',async()=>{
  const guest=await client(),first=await client(context.fixtures.tenants[0]),second=await client(context.fixtures.tenants[1]);
  try {
    expect((await guest.get('/api/tenants')).status()).toBe(401);
    expect((await second.get('/api/analytics?month=2026-01&period=Monthly')).status()).toBe(403);
    const own=await first.get('/api/billing');expect(own.ok()).toBe(true);
    const privateBill=(await own.json()).find(b=>b.payments?.length);expect(privateBill).toBeTruthy();
    const forbidden=await second.get(`/api/payments/${privateBill.payments[0].id}/receipt`);expect(forbidden.ok()).toBe(false);
    const otherBills=await second.get('/api/billing');expect(otherBills.ok()).toBe(true);
    for(const bill of await otherBills.json())expect(bill.lease_id).toBe(context.fixtures.tenants[1].leaseId);
  } finally {await guest.dispose();await first.dispose();await second.dispose();}
});

test('actual login and navigation work without mocked API responses',async({page},info)=>{
  const marker=await client();await marker.dispose();
  await page.goto(context.frontendUrl);
  await expect(page.getByLabel('Staging environment')).toBeVisible();
  await page.getByLabel('Email',{exact:true}).fill(context.fixtures.admin.email);
  await page.locator('input#password').fill(context.fixtures.admin.password);
  await page.getByRole('button',{name:'Sign in',exact:true}).click();
  await expect(page.locator('button[aria-label="Dashboard"]:visible')).toBeVisible();
  await page.locator('button[aria-label="Analytics & Reports"]:visible').click();
  await expect(page.getByRole('heading',{name:'Analytics & Reports',exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Export PDF',exact:true})).toBeEnabled();
  const confirmation=page.getByRole('button',{name:'Dismiss confirmation',exact:true});
  if(await confirmation.isVisible())await confirmation.click();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  await page.screenshot({path:info.outputPath('actual-staging-analytics.png'),fullPage:true});
});

test('actual partial payment, rejected excess, adjustment and export use the same stored bill',async()=>{
  const admin=await client(context.fixtures.admin);
  try {
    const tenant=context.fixtures.tenants[1],today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
    const month=today.slice(0,7),[y,m]=month.split('-').map(Number),due=new Date(Date.UTC(y,m,0)).toISOString().slice(0,10);
    // Use a fresh seed for each run. Separate bill types prevent the two browser
    // projects from creating duplicate bills for the same month.
    const type=test.info().project.name==='staging-mobile'?'utility':'rent';
    const form={type,lease:tenant.leaseId,period:month,due,rent:1250,electricity:1000,water:250};
    expect((await admin.post('/api/billing/bills',{data:form})).ok()).toBe(true);
    const bills=await admin.get('/api/billing');const bill=(await bills.json()).find(b=>b.lease_id===tenant.leaseId&&b.billing_period===month+'-01'&&b.bill_type===type);expect(bill).toBeTruthy();
    const payment={id:randomUUID(),billId:bill.id,form:{amount:500,date:today,reference:'STAGING verification'}};
    expect((await admin.post('/api/billing/payments',{data:payment})).ok()).toBe(true);
    expect((await admin.post('/api/billing/payments',{data:payment})).ok()).toBe(true);
    expect((await admin.post('/api/billing/payments',{data:{...payment,id:randomUUID(),form:{...payment.form,amount:751}}})).ok()).toBe(false);
    const original={rent_amount:type==='rent'?1250:0,electricity_amount:type==='utility'?1000:0,water_amount:type==='utility'?250:0};
    const revised={...original,[type==='rent'?'rent_amount':'water_amount']:type==='rent'?1200:200};
    const adjustment=await admin.post(`/api/billing/bills/${bill.id}/adjustments`,{data:{id:randomUUID(),...revised,expected:original,reason:'Synthetic dispute reviewed; entered charge corrected'}});expect(adjustment.ok()).toBe(true);
    const updated=(await (await admin.get('/api/billing')).json()).find(b=>b.id===bill.id);expect(updated.total).toBe(1200);expect(updated.paid).toBe(500);expect(updated.balance).toBe(700);
    const range=await admin.get(`/api/analytics/collections?from=${today}&to=${today}`);expect(range.ok()).toBe(true);
    expect((await range.json()).payments.some(p=>p.id===payment.id&&Number(p.amount)===500)).toBe(true);
  } finally {await admin.dispose();}
});
