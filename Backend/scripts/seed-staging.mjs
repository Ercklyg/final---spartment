import { request } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { randomBytes,randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { readStagingContext,verifyStagingMarker } from './staging-context.mjs';

const file=process.env.STAGING_CONTEXT_FILE;
const context=await readStagingContext(file);
if(context.fixtures?.completed)throw new Error('This context already has completed fixtures. Retain them for review; use a new test run instead of overwriting.');
if(!context.serviceKey)throw new Error('The new staging project server key is required for initial administrator creation.');
const api=await request.newContext({baseURL:context.frontendUrl,extraHTTPHeaders:{Origin:context.frontendUrl,'X-Spartment-Request':'1'}});
try {
  await verifyStagingMarker(api,context);
  const runId=context.fixtures?.runId||randomUUID().slice(0,8),password=()=> 'Stage!9'+randomBytes(18).toString('hex');
  const db=createClient(`https://${context.projectRef}.supabase.co`,context.serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
  let admin=context.fixtures?.admin;
  if(!admin){
  admin={email:`admin-${runId}@example.test`,password:password()};
  const result=await db.auth.admin.createUser({...admin,email_confirm:true,user_metadata:{full_name:'STAGING Test Administrator'}});
  if(result.error)throw new Error('Unable to create the staging administrator.');
  admin.id=result.data.user.id;context.fixtures={runId,admin,tenants:[],rooms:[],createdAt:new Date().toISOString(),synthetic:true};
  await writeFile(file,JSON.stringify(context,null,2),{mode:0o600});
  }
  const save=()=>writeFile(file,JSON.stringify(context,null,2),{mode:0o600});
  const role=await db.from('profiles').update({role:'admin'}).eq('id',admin.id);
  if(role.error)throw new Error('Unable to initialize the staging administrator role.');
  const signed=await api.post('/api/auth/login',{data:{email:admin.email,password:admin.password}});
  if(!signed.ok())throw new Error('Staging administrator sign-in failed.');
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  const [year,month]=today.split('-').map(Number);
  const shift=offset=>new Date(Date.UTC(year,month-1+offset,1)).toISOString().slice(0,10);
  const end=period=>{const [y,m]=period.split('-').map(Number);return new Date(Date.UTC(y,m,0)).toISOString().slice(0,10);};
  const post=async(path,data)=>{const response=await api.post(path,{data});if(!response.ok()){const body=await response.json().catch(()=>({}));throw new Error(`Staging fixture operation failed (${response.status()}): ${path}: ${body.error||'No safe error detail'}`);}return response.json();};
  for(let index=context.fixtures.rooms.length;index<4;index++) {
    const room=await post('/api/rooms',{building:'STAGING Synthetic Building '+runId,room:String(101+index),floor:1,size:9,rate:3000+index*1000,capacity:'1',notes:'SYNTHETIC TEST INVENTORY - NOT A REAL LISTING'});
    context.fixtures.rooms.push(room);await save();
  }
  const roomState=await db.from('rooms').select('status').eq('id',context.fixtures.rooms[3].id).single();
  if(roomState.error)throw new Error('Staging room-state lookup failed.');
  if(roomState.data.status==='available'){
    const unavailable=await api.patch(`/api/rooms/${context.fixtures.rooms[3].id}/status`,{data:{status:'maintenance',expected:'available'}});
    if(!unavailable.ok())throw new Error('Staging room-state fixture failed.');
  } else if(roomState.data.status!=='maintenance')throw new Error('Unexpected fixture room state.');
  for(let index=context.fixtures.tenants.length;index<2;index++) {
    const tenant={name:'STAGING Test Tenant '+String.fromCharCode(65+index),email:`tenant-${index}-${runId}@example.test`,password:password(),phone:'00000000000',
      room:context.fixtures.rooms[index].id,rent:3000+index*1000,moveIn:shift(-6),leaseEnd:shift(12),emergencyName:'STAGING Synthetic Contact',emergencyPhone:'00000000000',relationship:'Test fixture'};
    const created=await post('/api/tenants',tenant);context.fixtures.tenants.push({...tenant,id:created.id});await save();
    const leases=await api.get(`/api/tenants/${created.id}/leases`);if(!leases.ok())throw new Error('Staging lease lookup failed.');
    const active=(await leases.json()).find(lease=>lease.status==='active');if(!active)throw new Error('Staging lease was not created.');
    context.fixtures.tenants[index].leaseId=active.id;await save();
  }
  // Dates describe imported synthetic receipts; created_at is never backdated.
  // Historical forecasts must exclude these newly entered records at old issue dates.
  const tenant=context.fixtures.tenants[0];
  for(let offset=-6;offset<0;offset++) {
    const period=shift(offset).slice(0,7);
    await post('/api/billing/bills',{type:'rent',lease:tenant.leaseId,period,due:end(period),rent:tenant.rent});
    const bills=await api.get('/api/billing');if(!bills.ok())throw new Error('Fixture bill lookup failed.');
    const bill=(await bills.json()).find(b=>b.lease_id===tenant.leaseId&&b.billing_period===period+'-01'&&b.bill_type==='rent');
    if(!bill)throw new Error('Fixture bill was not returned.');
    await post('/api/billing/payments',{id:randomUUID(),billId:bill.id,form:{amount:1000+(offset+6)*100,date:period+'-15',reference:'SYNTHETIC imported receipt '+runId}});
  }
  context.fixtures.completed=true;await save();
  console.log(JSON.stringify({status:'synthetic-fixtures-created',runId,accounts:3,rooms:4,historicalBills:6,externalEmailSent:false,credentials:'Saved only to the private staging context file.'}));
} finally {await api.dispose();}
