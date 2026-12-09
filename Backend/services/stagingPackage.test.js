import test from 'node:test';
import assert from 'node:assert/strict';
import { stagingSettings, stagingVercel } from '../scripts/prepare-staging.mjs';
const input={frontendUrl:'https://spartment-staging.vercel.app',backendUrl:'https://spartment-staging.onrender.com',projectRef:'abcdefghijklmnopqrst'};
test('staging export rejects production, warehouse and credential-bearing destinations',()=>{
  for(const invalid of [{backendUrl:'https://final-spartment-1.onrender.com'},{frontendUrl:'https://final-spartment.vercel.app'},
    {projectRef:'nbuwnbcnhzgkvjteggfb'},{projectRef:'loguqemvodoawcnafhli'},{backendUrl:'https://user:password@example.com'},
    {frontendUrl:'http://example.com'},{projectRef:''}])assert.throws(()=>stagingSettings({...input,...invalid}));
});
test('staging rewrite and noindex are applied only to the exported configuration',()=>{
  const original={headers:[{source:'/(.*)',headers:[]}],rewrites:[{source:'/api/:path*',destination:'https://final-spartment-1.onrender.com/api/:path*'},{source:'/reset-password',destination:'/index.html'}]};
  const exported=stagingVercel(original,stagingSettings(input));
  assert.equal(exported.rewrites[0].destination,input.backendUrl+'/api/:path*');
  assert.equal(exported.rewrites[1].destination,'/index.html');
  assert.equal(exported.headers[0].headers[0].key,'X-Robots-Tag');
  assert.equal(original.headers[0].headers.length,0);assert.ok(original.rewrites[0].destination.includes('final-spartment-1'));
});
test('draft packages are explicitly incomplete and cannot start with a placeholder project reference',()=>{
  const result=stagingSettings({...input,projectRef:undefined,draft:true});assert.equal(result.projectRef,'REPLACE_WITH_STAGING_PROJECT_REF');assert.equal(result.draft,true);
});
