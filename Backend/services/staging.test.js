import test from 'node:test';
import assert from 'node:assert/strict';
import { stagingIdentity, protectedProjectRefs } from '../config/staging.js';
const valid={APP_ENV:'staging',STAGING_PROJECT_REF:'abcdefghijklmnopqrst',SUPABASE_URL:'https://abcdefghijklmnopqrst.supabase.co',FRONTEND_ORIGIN:'https://spartment-staging.vercel.app'};
test('a staging marker requires matching isolated project and frontend configuration',()=>{
  assert.deepEqual(stagingIdentity(valid),{environment:'staging',testProjectRef:valid.STAGING_PROJECT_REF});
  for(const ref of protectedProjectRefs)assert.throws(()=>stagingIdentity({...valid,STAGING_PROJECT_REF:ref,SUPABASE_URL:`https://${ref}.supabase.co`}),/separate/);
  assert.throws(()=>stagingIdentity({...valid,SUPABASE_URL:'https://another.example'}),/match/);
  assert.throws(()=>stagingIdentity({...valid,FRONTEND_ORIGIN:'https://final-spartment.vercel.app'}),/own HTTPS/);
});
test('normal deployment configuration is unchanged and exposes no staging marker',()=>{
  assert.deepEqual(stagingIdentity({APP_ENV:'production'}),{});
  assert.deepEqual(stagingIdentity({}),{});
});
