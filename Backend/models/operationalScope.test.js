import test from 'node:test';
import assert from 'node:assert/strict';
import {isOperationalRoom,confirmedTestRoomIds} from './operationalScope.js';
test('exclude exactly confirmed test IDs and explicit flags, while retaining legitimate reservations',()=>{
  assert.equal(confirmedTestRoomIds.size,3);
  for(const id of confirmedTestRoomIds)assert.equal(isOperationalRoom({id,status:'reserved'}),false);
  assert.equal(isOperationalRoom({id:'real-reservation',status:'reserved'}),true);
  assert.equal(isOperationalRoom({id:'another-test',is_test:true}),false);
  assert.equal(isOperationalRoom({id:'real-available',status:'available'}),true);
});
