// Exact test inventory confirmed by the researcher/owner. Never infer test
// status from a tenant's name or exclude all legitimate reserved rooms.
export const confirmedTestRoomIds = new Set([
  '4b3b39c3-ebc4-479b-a437-046a2a8d43e2',
  '1d434299-b5e4-4604-8fd2-9a90ac1be39e',
  '70b0790f-cf71-43db-8f0b-7281942954b7',
]);
export const isOperationalRoom = room => !room.is_test && !confirmedTestRoomIds.has(room.id);
