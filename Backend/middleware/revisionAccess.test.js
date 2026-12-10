import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import router from '../routes/apiRoutes.js';
import { errorHandler } from './errors.js';

test('R10 R67 R68: real HTTP routes reject unsigned requests before any financial or tenant operation',async()=>{
  const app=express(); app.use(express.json()); app.use('/api',router); app.use(errorHandler);
  const server=app.listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve));
  try {
    const root=`http://127.0.0.1:${server.address().port}/api`;
    const record='11111111-1111-4111-8111-111111111111';
    for(const [method,path] of [['GET','/tenants'],['GET','/billing'],['GET','/billing/workspace'],['GET','/analytics'],
      ['GET',`/payments/${record}/receipt`],['GET','/analytics/collections?from=2026-07-01&to=2026-07-31'],
      ['GET',`/billing/bills/${record}/adjustments`],['POST',`/billing/bills/${record}/adjustments`],
      ['POST',`/tenants/${record}/renew`],['POST','/analytics/zero-months'],['POST','/billing/payments'],['PATCH',`/rooms/${record}/status`]]) {
      const response=await fetch(root+path,{method});
      assert.equal(response.status,401,`${method} ${path}`); assert.equal((await response.json()).error,'Sign in to continue.');
    }
  } finally { await new Promise(resolve=>server.close(resolve)); }
});
