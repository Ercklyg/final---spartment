import assert from 'node:assert/strict';
import {request} from '@playwright/test';
import {randomBytes,randomUUID} from 'node:crypto';
import {writeFile,mkdir} from 'node:fs/promises';
import {readStagingContext,verifyStagingMarker} from './staging-context.mjs';

const file=process.env.STAGING_CONTEXT_FILE,context=await readStagingContext(file);
if(!context.fixtures?.completed)throw new Error('Synthetic fixtures must be complete.');
const api=await request.newContext({baseURL:context.frontendUrl,extraHTTPHeaders:{Origin:context.frontendUrl,'X-Spartment-Request':'1'}});
const guest=await request.newContext({baseURL:context.frontendUrl,extraHTTPHeaders:{Origin:context.frontendUrl,'X-Spartment-Request':'1'}});
const evidence=name=>new URL('../../outputs/system-revisions/staging/'+name,import.meta.url);
await mkdir(new URL('./',evidence('flow.json')),{recursive:true});
async function json(response){assert.ok(response.ok(),`Unexpected HTTP ${response.status()}`);return response.json();}
try {
  await verifyStagingMarker(api,context);
  await json(await api.post('/api/auth/login',{data:context.fixtures.admin}));
  if(!context.inquiryFlow){
    const runId=randomUUID(),today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
    const room=await json(await api.post('/api/rooms',{data:{building:'STAGING inquiry '+runId,room:'902',floor:1,size:9,rate:3000,capacity:'1',notes:'Synthetic inquiry confirmation'}}));
    const inquiryId=randomUUID(),email=`inquiry-${runId}@example.test`;
    await json(await guest.post('/api/public/inquiries',{data:{id:inquiryId,form:{fullName:'STAGING Inquiry Tenant',email,contact:'00000000000',preferredRoom:room.room_number,moveInDate:today,message:'Synthetic inquiry-to-confirmation test'}}}));
    let rooms=await json(await api.get('/api/rooms'));assert.equal(rooms.find(r=>r.id===room.id).status,'available');
    const inbox=await json(await api.get('/api/requests/workspace?filter=Inquiry'));assert.ok(inbox.inquiries.some(i=>i.id===inquiryId&&i.status==='New'));
    await json(await api.patch(`/api/inquiries/${inquiryId}`,{data:{status:'Contacted'}}));
    await json(await api.patch(`/api/rooms/${room.id}/status`,{data:{status:'reserved',expected:'available'}}));
    rooms=await json(await api.get('/api/rooms'));assert.equal(rooms.find(r=>r.id===room.id).status,'reserved');
    const account={name:'STAGING Inquiry Tenant',email,password:'Stage!9'+randomBytes(20).toString('hex'),phone:'00000000000',room:room.id,rent:3000,moveIn:today,leaseEnd:'',emergencyName:'STAGING Contact',emergencyPhone:'00000000000',relationship:'Synthetic test'};
    context.inquiryFlow={inquiryId,roomId:room.id,account};await writeFile(file,JSON.stringify(context,null,2),{mode:0o600});
    const tenant=await json(await api.post('/api/tenants',{data:account}));context.inquiryFlow.account.id=tenant.id;await writeFile(file,JSON.stringify(context,null,2),{mode:0o600});
    const leases=await json(await api.get(`/api/tenants/${tenant.id}/leases`));assert.equal(leases.filter(l=>l.status==='active').length,1);
    rooms=await json(await api.get('/api/rooms'));assert.equal(rooms.find(r=>r.id===room.id).status,'occupied');
    await json(await api.patch(`/api/inquiries/${inquiryId}`,{data:{status:'Resolved'}}));
    const repeated=await api.post('/api/tenants',{data:account});assert.equal(repeated.status(),400);
    assert.equal((await json(await api.get(`/api/tenants/${tenant.id}/leases`))).filter(l=>l.status==='active').length,1);
    context.inquiryFlow.completed=true;await writeFile(file,JSON.stringify(context,null,2),{mode:0o600});
    await writeFile(evidence('inquiry-flow.json'),JSON.stringify({observedAt:new Date().toISOString(),result:'Pass',synthetic:true,inquiryId,roomId:room.id,tenantId:tenant.id,observations:['Inquiry leaves room available','Administrator receives and marks inquiry contacted','Reservation leaves room reserved without occupancy','Confirmation creates one active lease and occupies room','Repeated account creation rejected; one lease retained','Inquiry marked resolved']},null,2));
  }else assert.equal(context.inquiryFlow.completed,true,'An incomplete previous flow needs review before retrying.');
  const month=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit'}).format(new Date());
  const measurements=[];
  for(const [operation,path] of [['Dashboard',`/api/analytics?month=${month}&period=Monthly&view=dashboard`],['Analytics',`/api/analytics?month=${month}&period=Monthly`],['Billing workspace','/api/billing/workspace'],['Analytics CSV',`/api/analytics?month=${month}&period=Monthly&export=csv`]]){
    const samples=[];
    for(let i=0;i<10;i++){const start=performance.now();const response=await api.get(path,{timeout:120000});await response.body();samples.push({elapsedMs:Math.round(performance.now()-start),status:response.status()});}
    const sorted=samples.map(s=>s.elapsedMs).sort((a,b)=>a-b),failures=samples.filter(s=>s.status!==200).length;
    measurements.push({operation,repetitions:10,medianMs:(sorted[4]+sorted[5])/2,p95Ms:sorted[9],maximumMs:sorted[9],failures,samples});
  }
  await writeFile(evidence('online-performance.json'),JSON.stringify({observedAt:new Date().toISOString(),scope:'Authenticated HTTPS requests through the staging Vercel origin, Render API and Supabase database',conditions:{host:process.platform,node:process.version,frontend:context.frontendUrl,backend:context.backendUrl,projectRef:context.projectRef,repetitionsPerOperation:10,sequence:'serial; no artificial throttling; first sample retained; no concurrency/load test',data:'Synthetic staging records only',limitations:'Includes network and proxy time. Warm and cold starts depend on provider state. Does not measure Gemini generation, adviser device conditions, or a defined SLA.'},measurements},null,2));
  assert.equal(measurements.reduce((n,m)=>n+m.failures,0),0,'HTTP failures were recorded in performance evidence.');
  console.log(JSON.stringify({inquiryFlow:'Pass',performanceOperations:measurements.length,repetitionsPerOperation:10,failures:0}));
}finally{await api.dispose();await guest.dispose();}
