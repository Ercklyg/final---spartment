import {test,expect,request} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {readStagingContext,verifyStagingMarker} from '../scripts/staging-context.mjs';

let context;
test.beforeAll(async()=>{context=await readStagingContext(process.env.STAGING_CONTEXT_FILE);if(!context.fixtures?.completed)throw new Error('Synthetic fixtures are required.');});
async function client(account){
  const api=await request.newContext({baseURL:context.frontendUrl,extraHTTPHeaders:{Origin:context.frontendUrl,'X-Spartment-Request':'1'}});
  await verifyStagingMarker(api,context);
  expect((await api.post('/api/auth/login',{data:{email:account.email,password:account.password}})).ok()).toBe(true);
  return api;
}
async function json(response){expect(response.ok(),`HTTP ${response.status()}`).toBe(true);return response.json();}

test('live reservation conflicts and lease renewal retain occupancy and financial history',async()=>{
  const api=await client(context.fixtures.admin);
  try{
    const room=await json(await api.post('/api/rooms',{data:{building:'STAGING reservation '+randomUUID(),room:'901',floor:1,size:9,rate:3000,capacity:'1',notes:'Synthetic reservation verification'}}));
    expect((await api.patch(`/api/rooms/${room.id}/status`,{data:{status:'reserved',expected:'available'}})).ok()).toBe(true);
    expect((await api.patch(`/api/rooms/${room.id}/status`,{data:{status:'maintenance',expected:'available'}})).status()).toBe(409);
    const publicRooms=await json(await api.get('/api/public/rooms'));expect(publicRooms.some(r=>r.id===room.id)).toBe(false);
    expect((await api.patch(`/api/rooms/${room.id}/status`,{data:{status:'available',expected:'reserved'}})).ok()).toBe(true);
    const tenant=context.fixtures.tenants[0],leases=await json(await api.get(`/api/tenants/${tenant.id}/leases`));
    const active=leases.find(l=>l.id===tenant.leaseId);expect(active).toBeTruthy();
    const before=await json(await api.get('/api/billing'));
    const end=new Date(active.lease_end_date+'T12:00:00Z');end.setUTCMonth(end.getUTCMonth()+1);
    const body={id:randomUUID(),leaseId:active.id,expectedEnd:active.lease_end_date,end:end.toISOString().slice(0,10),reason:'Synthetic renewal verification'};
    expect((await api.post(`/api/tenants/${tenant.id}/renew`,{data:body})).ok()).toBe(true);
    expect((await api.post(`/api/tenants/${tenant.id}/renew`,{data:body})).ok()).toBe(true);
    const after=await json(await api.get(`/api/tenants/${tenant.id}/leases`));expect(after.find(l=>l.id===active.id).lease_end_date).toBe(body.end);
    expect(await json(await api.get('/api/billing'))).toEqual(before);
    const rooms=await json(await api.get('/api/rooms'));expect(rooms.find(r=>r.id===tenant.room).status).toBe('occupied');
  }finally{await api.dispose();}
});

test('live private attachments enforce tenant ownership and close uploads after resolution',async()=>{
  const tenant=await client(context.fixtures.tenants[0]),other=await client(context.fixtures.tenants[1]),admin=await client(context.fixtures.admin);
  try{
    const id=randomUUID();
    expect((await tenant.post('/api/requests/submit',{data:{id,kind:'maintenance',form:{issue:'STAGING synthetic leak',description:'Synthetic storage lifecycle check',priority:'Normal'}}})).ok()).toBe(true);
    const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jWZkAAAAASUVORK5CYII=','base64');
    const upload=()=>tenant.post(`/api/requests/${id}/attachments?name=staging-pixel.png`,{data:png,headers:{'Content-Type':'image/png'}});
    const attachment=await json(await upload());
    expect((await other.get(`/api/requests/${id}/attachments/${attachment.id}`)).status()).toBe(404);
    const signed=await json(await tenant.get(`/api/requests/${id}/attachments/${attachment.id}`));
    expect(new URL(signed.url).host).toBe(context.projectRef+'.supabase.co');
    const file=await tenant.get(signed.url);expect(file.ok()).toBe(true);expect(await file.body()).toEqual(png);
    expect((await admin.patch(`/api/requests/${id}`,{data:{status:'Resolved',admin_note:'Synthetic repair confirmed'}})).ok()).toBe(true);
    expect((await upload()).status()).toBe(409);
    const retained=await json(await tenant.get(`/api/requests/${id}/attachments/${attachment.id}`));expect((await tenant.get(retained.url)).ok()).toBe(true);
    const requests=await json(await tenant.get('/api/requests'));expect(requests.find(r=>r.id===id).status).toBe('Resolved');
  }finally{await tenant.dispose();await other.dispose();await admin.dispose();}
});

test('live announcement notifications persist acknowledgement and reject another tenant acknowledgement',async()=>{
  const admin=await client(context.fixtures.admin),tenant=await client(context.fixtures.tenants[0]),other=await client(context.fixtures.tenants[1]);
  try{
    const id=randomUUID(),data={id,title:'STAGING notice '+test.info().project.name,message:'Synthetic notification delivery verification'};
    const created=await json(await admin.post('/api/announcements',{data}));expect(created.recipient_count).toBe(2);
    const unread=await json(await tenant.get('/api/notifications/announcements'));const notice=unread.data.find(n=>n.source_id===id);expect(notice).toBeTruthy();
    expect((await other.post(`/api/notifications/announcements/${notice.id}/acknowledge`,{data:{revision:notice.announcement_revision}})).status()).toBe(409);
    expect((await tenant.post(`/api/notifications/announcements/${notice.id}/acknowledge`,{data:{revision:notice.announcement_revision}})).ok()).toBe(true);
    const refreshed=await json(await tenant.get('/api/notifications/announcements'));expect(refreshed.data.some(n=>n.source_id===id)).toBe(false);
    const feed=await json(await tenant.get('/api/notifications'));const saved=feed.data.find(n=>n.id===notice.id);expect(saved.is_read).toBe(true);expect(saved.acknowledged_at).toBeTruthy();
  }finally{await admin.dispose();await tenant.dispose();await other.dispose();}
});
