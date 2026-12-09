import { test, expect } from '@playwright/test';
import { mockAdminApi } from './helpers/mockApi.js';

test('R19: administrator can review original bill values and submit an audited adjustment',async({page},info)=>{
  await mockAdminApi(page,{startAuthenticated:true}); let saved;
  await page.route('**/api/billing/bills/*/adjustments',async route=>{
    if(route.request().method()==='GET')return route.fulfill({json:[]});
    saved=route.request().postDataJSON();return route.fulfill({json:saved.id});
  });
  await page.goto('/'); await page.locator('button[aria-label="Billing"]:visible').click();
  await page.getByRole('button',{name:/View details \/ receipts for/}).click();
  await page.getByRole('button',{name:'Adjust bill / history'}).click();
  const dialog=page.getByRole('dialog',{name:'Adjust bill'});
  await expect(dialog).toContainText('Original total:');
  await dialog.getByLabel('Rent amount').fill('2600');
  await dialog.getByLabel('Adjustment reason').fill('Corrected agreed rent after checking the test lease');
  await page.screenshot({path:info.outputPath('bill-adjustment.png'),fullPage:true});
  await dialog.getByRole('button',{name:'Save adjustment'}).click(); await expect(dialog).toHaveCount(0);
  expect(saved.expected).toEqual({rent_amount:2500,electricity_amount:0,water_amount:0});
  expect(saved.rent_amount).toBe('2600'); expect(saved.reason).toContain('test lease');
});

test('R7 R15: lease renewal submits the expected previous end and required reason',async({page},info)=>{
  await mockAdminApi(page,{startAuthenticated:true});let saved;
  const tenant={id:'22222222-2222-4222-8222-222222222222',status:'active',full_name:'Synthetic Family Representative',email:'family@example.test',phone:'09123456789',monthly_rent:3000,move_in:'2026-07-01',lease_end:'2098-12-31',rooms:{room_number:'101',buildings:{name:'Test Building'}},billing:{status:'Paid',balance:0,overdue:0,billCount:1}};
  await page.route('**/api/tenants**',async route=>{
    const path=new URL(route.request().url()).pathname;
    if(path.endsWith('/leases'))return route.fulfill({json:[{id:'33333333-3333-4333-8333-333333333333',status:'active',lease_end_date:'2098-12-31',move_in_date:'2026-07-01',rooms:tenant.rooms}]});
    if(path.endsWith('/renew')){saved=route.request().postDataJSON();return route.fulfill({json:saved.id});}
    return route.fulfill({json:{data:[tenant],total:1,offset:0,limit:9}});
  });
  await page.goto('/');await page.locator('button[aria-label="Tenants"]:visible').click();
  await page.getByRole('button',{name:'View details',exact:true}).click();await page.getByRole('button',{name:'Renew lease',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Renew lease'});
  await dialog.getByLabel('New lease end').fill('2099-12-31');await dialog.getByLabel('Renewal reason').fill('Synthetic agreed extension');
  await page.screenshot({path:info.outputPath('lease-renewal.png'),fullPage:true});
  await dialog.getByRole('button',{name:'Save renewal'}).click();await expect(dialog).toHaveCount(0);
  expect(saved.expectedEnd).toBe('2098-12-31');expect(saved.end).toBe('2099-12-31');expect(saved.reason).toBe('Synthetic agreed extension');
});

test('R29 R35 R75: date-range screen and downloaded PDF use the same snapshot on desktop and mobile',async({page},info)=>{
  await mockAdminApi(page,{startAuthenticated:true});
  await page.route('**/api/analytics/collections?**',route=>route.fulfill({json:{from:'2026-07-01',to:'2026-07-31',count:1,collected:1234.56,loadedAt:'2026-12-10T00:00:00Z',payments:[{id:'payment-synthetic',payment_date:'2026-07-15',amount:1234.56,bills:{billing_period:'2026-06-01',leases:{profiles:{full_name:'Synthetic Family Representative'}}}}]}}));
  await page.goto('/');await page.locator('button[aria-label="Analytics & Reports"]:visible').click();
  await page.getByText('More report options',{exact:true}).click();await page.getByRole('button',{name:'Date-range collections',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Date-range collections'});
  await dialog.getByLabel('From',{exact:true}).fill('2026-07-01');await dialog.getByLabel('To',{exact:true}).fill('2026-07-31');
  await dialog.getByRole('button',{name:'View collections'}).click();await expect(dialog).toContainText('1,234.56');
  for(const width of info.project.name==='mobile-chrome'?[360,390]:[1280,1366]){
    await page.setViewportSize({width,height:800});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await page.screenshot({path:info.outputPath(`collection-range-${width}.png`),fullPage:true});
  }
  const download=page.waitForEvent('download');await dialog.getByRole('button',{name:'Download range PDF'}).click();
  const file=await download;const chunks=[];for await(const chunk of await file.createReadStream())chunks.push(chunk);
  const pdf=Buffer.concat(chunks).toString();for(const value of ['1,234.56','2026-07-01 to 2026-07-31','payment-synthetic','2026-06'])expect(pdf).toContain(value);
});
