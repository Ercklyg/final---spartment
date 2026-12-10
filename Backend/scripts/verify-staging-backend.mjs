import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {readStagingContext} from './staging-context.mjs';

const context=await readStagingContext(process.env.STAGING_CONTEXT_FILE);
const checks=[];
async function check(name,url,expected,options={}) {
  const start=performance.now();
  const response=await fetch(url,{...options,signal:AbortSignal.timeout(120000)});
  assert.equal(response.status,expected,name);
  checks.push({name,status:response.status,elapsedMs:Math.round(performance.now()-start),result:'Pass'});
  return response;
}
const health=await check('Backend identifies the isolated staging project',context.backendUrl+'/health',200);
const identity=await health.json();
assert.equal(identity.environment,'staging');assert.equal(identity.testProjectRef,context.projectRef);
const config=await check('Public API configuration identifies staging',context.backendUrl+'/api/public/config',200);
const marker=await config.json();
assert.equal(marker.environment,'staging');assert.equal(marker.testProjectRef,context.projectRef);
for(const path of ['/api/tenants','/api/billing','/api/analytics','/api/notifications','/api/requests'])
  await check('Signed-out request rejected: '+path,context.backendUrl+path,401);
for(const name of ['create-tenant','recovery-state','email-change'])
  await check('Edge handler rejects missing credentials: '+name,`https://${context.projectRef}.supabase.co/functions/v1/${name}`,401,{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
const output=new URL('../../outputs/system-revisions/staging/backend-smoke.json',import.meta.url);
await mkdir(new URL('./',output),{recursive:true});
await writeFile(output,JSON.stringify({observedAt:new Date().toISOString(),scope:'Actual staging HTTP requests without authentication; no records written',projectRef:context.projectRef,checks},null,2)+'\n');
console.log(JSON.stringify({passed:checks.length,failed:0,evidence:'outputs/system-revisions/staging/backend-smoke.json'}));
