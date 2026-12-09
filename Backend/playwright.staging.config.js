import { defineConfig,devices } from '@playwright/test';
export default defineConfig({
  testDir:'./staging-tests',timeout:120000,expect:{timeout:15000},workers:1,fullyParallel:false,retries:0,
  reporter:[['line'],['json',{outputFile:'../outputs/system-revisions/staging/browser-live.json'}]],
  outputDir:'../outputs/system-revisions/staging/browser-live-artifacts',
  projects:[{name:'staging-chrome',use:{...devices['Desktop Chrome'],channel:'chrome'}},{name:'staging-mobile',use:{...devices['Pixel 7'],channel:'chrome'}}],
  use:{trace:'retain-on-failure',screenshot:'only-on-failure',video:'retain-on-failure'},
});
