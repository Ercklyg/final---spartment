import { defineConfig,devices } from '@playwright/test';
import {fileURLToPath} from 'node:url';
const evidence=path=>fileURLToPath(new URL('../outputs/system-revisions/staging/'+path,import.meta.url));
export default defineConfig({
  testDir:'./staging-tests',timeout:120000,expect:{timeout:15000},workers:1,fullyParallel:false,retries:0,
  reporter:[['line'],['json',{outputFile:evidence('browser-live.json')}]],
  outputDir:evidence('browser-live-artifacts'),
  projects:[{name:'staging-chrome',use:{...devices['Desktop Chrome'],channel:'chrome'}},{name:'staging-mobile',use:{...devices['Pixel 7'],channel:'chrome'}}],
  use:{trace:'retain-on-failure',screenshot:'only-on-failure',video:'retain-on-failure'},
});
