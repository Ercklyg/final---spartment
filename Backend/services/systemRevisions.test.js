import test from 'node:test';
import assert from 'node:assert/strict';
import { collectionRange, adjustBill, renewLease, setRoomStatus } from './systemRevisions.js';
import { generateCollectionRangePdf } from '../../Frontend/src/lib/collectionRangePdf.js';
import { createBill, summarizeBill } from '../models/billing.js';
import { buildAdminNotifications } from '../models/adminNotifications.js';

test('R29 R35: custom range is inclusive, paginated, exact in cents, and exported from the same snapshot',async()=>{
  const rows=[{id:'p1',amount:'0.10',payment_date:'2026-07-01',bills:{billing_period:'2026-06-01'}},
    {id:'p2',amount:'0.20',payment_date:'2026-07-31',bills:{billing_period:'2026-07-01'}}];
  const filters=[];
  const db={from(table){assert.equal(table,'payments');return {select(){return this;},gte(field,value){filters.push([field,'gte',value]);return this;},lte(field,value){filters.push([field,'lte',value]);return this;},order(){return this;},async range(offset){return {data:rows.slice(offset,offset+1)};}};}};
  const result=await collectionRange({db,query:{from:'2026-07-01',to:'2026-07-31'}});
  assert.equal(result.collected,0.30); assert.equal(result.count,2);
  assert.ok(filters.every(([field,operator,value])=>field==='payment_date'&&value===(operator==='gte'?'2026-07-01':'2026-07-31')));
  const pdf=new TextDecoder().decode(generateCollectionRangePdf(result));
  for(const value of ['0.30','2026-07-01 to 2026-07-31','2026-06','p1','p2'])assert.ok(pdf.includes(value));
});
test('R29: invalid or future ranges are rejected before reading records',async()=>{
  for(const query of [{from:'2026-02-30',to:'2026-03-01'},{from:'2026-07-02',to:'2026-07-01'},{from:'2026-07-01',to:'2099-01-01'}])
    await assert.rejects(collectionRange({db:{from(){assert.fail('must not read');}},query}),{status:400});
});
test('R19 R7 R13: revision requests validate identifiers, reasons, amounts and stale-state inputs',async()=>{
  const db={rpc(){assert.fail('invalid forms must not write');}}, params={id:'11111111-1111-4111-8111-111111111111'};
  await assert.rejects(async()=>adjustBill({db,params,body:{id:params.id,expected:{},reason:'x'}}),{status:400});
  await assert.rejects(async()=>renewLease({db,params,body:{id:params.id,leaseId:params.id,end:'bad',reason:'x'}}),{status:400});
  await assert.rejects(async()=>setRoomStatus({db,params,body:{status:'occupied',expected:'available'}}),{status:400});
});
test('R18: final utility bill amounts are accepted without inventing meter rates or consumption',async()=>{
  let saved;
  const form={type:'utility',lease:'11111111-1111-4111-8111-111111111111',period:'2026-07',due:'2026-07-31',electricity:'765.40',water:'100.20'};
  await createBill({async rpc(name,args){assert.equal(name,'create_bill');saved=args;return {error:null};}},form);
  assert.equal(saved.p_electricity,765.40);assert.equal(saved.p_water,100.20);assert.equal(saved.p_rent,0);
  assert.equal(summarizeBill({rent_amount:0,electricity_amount:765.40,water_amount:100.20,payments:[],due_date:'2099-01-31'}).total,865.60);
  await assert.rejects(createBill({rpc(){assert.fail('must not write');}},{...form,electricity:'-1'}),{status:400});
});
test('R15: expiration notices honor 30-day and 7-day boundaries and disappear after renewal or termination',()=>{
  const base={bills:[],rooms:[],requests:[],inquiries:[]};
  const notices=buildAdminNotifications({...base,leases:[
    {id:'31',status:'active',lease_end_date:'2026-12-02'},
    {id:'30',status:'active',lease_end_date:'2026-12-01'},
    {id:'8',status:'active',lease_end_date:'2026-11-09'},
    {id:'7',status:'active',lease_end_date:'2026-11-08'},
    {id:'ended',status:'ended',lease_end_date:'2026-11-02'},
  ]},'2026-11-01');
  assert.deepEqual(notices.map(item=>[item.id,item.priority]),[['lease:7','High'],['lease:8','Normal'],['lease:30','Normal']]);
  assert.equal(buildAdminNotifications({...base,leases:[{id:'7',status:'active',lease_end_date:'2027-01-01'}]},'2026-11-01').length,0);
});
