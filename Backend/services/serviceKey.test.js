import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveServiceKey } from '../supabase/functions/_shared/serviceKey.js';
const env = values => ({ get: name => values[name] });
test('staging functions use the project-specific server key when explicitly configured',()=>{
  assert.equal(resolveServiceKey(env({SPARTMENT_SERVICE_KEY:' stage-key ',SUPABASE_SECRET_KEYS:'{"spartment_production":"old-key"}'})),'stage-key');
});
test('existing named deployments remain compatible and fresh projects can use their own role/default keys',()=>{
  assert.equal(resolveServiceKey(env({SUPABASE_SECRET_KEYS:'{"spartment_production":"named-key"}',SUPABASE_SERVICE_ROLE_KEY:'role-key'})),'named-key');
  assert.equal(resolveServiceKey(env({SUPABASE_SERVICE_ROLE_KEY:'new-project-role-key'})),'new-project-role-key');
  assert.equal(resolveServiceKey(env({SUPABASE_SECRET_KEYS:'{"default":"new-project-secret"}'})),'new-project-secret');
});
test('missing or malformed server keys never fall back to a public key',()=>{
  for(const values of [{},{SUPABASE_ANON_KEY:'public-key'},{SUPABASE_SECRET_KEYS:'bad json'},{SUPABASE_SECRET_KEYS:'null'},{SUPABASE_SECRET_KEYS:'{"default":123}'}])assert.equal(resolveServiceKey(env(values)),null);
  assert.equal(resolveServiceKey(env({SUPABASE_SECRET_KEYS:'bad json',SUPABASE_SERVICE_ROLE_KEY:'server-key'})),'server-key');
});
