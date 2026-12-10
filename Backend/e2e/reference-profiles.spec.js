import {test,expect} from '@playwright/test';
import {mockAdminApi} from './helpers/mockApi.js';

for(const viewport of [{width:1366,height:768},{width:1920,height:1080}]){
 test(`Proposed R74 reference profile ${viewport.width}x${viewport.height}; not actual client-device evidence`,async({page},info)=>{
  await page.setViewportSize(viewport);await mockAdminApi(page,{startAuthenticated:true});await page.goto('/');
  await expect(page.locator('button[aria-label="Rooms"]:visible')).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.screenshot({path:info.outputPath('reference-dashboard.png'),fullPage:true});
  await page.locator('button[aria-label="Analytics & Reports"]:visible').click();
  await expect(page.getByRole('button',{name:'Export PDF',exact:true})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.screenshot({path:info.outputPath('reference-analytics.png'),fullPage:true});
  await page.locator('button[aria-label="Rooms"]:visible').click();await page.getByRole('button',{name:'Add Room',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Add room',exact:true});await expect(dialog).toBeVisible();
  const box=await dialog.boundingBox();expect(box.x).toBeGreaterThanOrEqual(0);expect(box.y).toBeGreaterThanOrEqual(0);expect(box.x+box.width).toBeLessThanOrEqual(viewport.width+1);expect(box.y+box.height).toBeLessThanOrEqual(viewport.height+1);
  await page.getByRole('button',{name:'Close room form'}).click();await expect(dialog).toBeHidden();
 });
}
