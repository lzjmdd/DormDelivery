const ORDER_SYNC_BATCH_SIZE = 100;

function userOrderSnapshot(user, dormSnapshot = user?.dormSnapshot || {}) {
  return {
    userId: user._id,
    displayName: user.realName || '',
    buildingId: dormSnapshot.buildingId,
    buildingNo: dormSnapshot.buildingNo,
    buildingName: dormSnapshot.buildingName,
    roomId: dormSnapshot.roomId,
    floorNo: dormSnapshot.floorNo,
    doorplateNo: dormSnapshot.doorplateNo,
    roomNo: dormSnapshot.roomNo,
    fullRoomLabel: dormSnapshot.fullRoomLabel
  };
}

async function readAllByUser(db, collectionName, condition) {
  const records = [];
  let offset = 0;

  while (true) {
    const result = await db.collection(collectionName)
      .where(condition)
      .limit(ORDER_SYNC_BATCH_SIZE)
      .skip(offset)
      .get();
    const batch = result.data || [];
    records.push(...batch);
    if (batch.length < ORDER_SYNC_BATCH_SIZE) break;
    offset += ORDER_SYNC_BATCH_SIZE;
  }

  return records;
}

async function updateOrdersPublishedBy(db, userId, snapshot) {
  const orders = await readAllByUser(db, 'orders', { publisherId: userId });
  await Promise.all(orders.map((order) => {
    const data = { publisherSnapshot: db.command.set(snapshot) };
    if (order.status === 'WAITING' && order.withdrawn !== true) {
      data.buildingId = snapshot.buildingId;
      data.floorNo = snapshot.floorNo;
      data.roomId = snapshot.roomId;
    }
    return db.collection('orders').doc(order._id).update({ data });
  }));
  return orders.length;
}

async function updateOrdersReceivedBy(db, userId, snapshot) {
  const orders = await readAllByUser(db, 'orders', { receiverId: userId });
  await Promise.all(orders.map((order) => db.collection('orders').doc(order._id).update({
    data: { receiverSnapshot: db.command.set(snapshot) }
  })));
  return orders.length;
}

async function updateComplaintParty(db, field, userId, snapshot, snapshotField) {
  const complaints = await readAllByUser(db, 'complaints', { [field]: userId });
  await Promise.all(complaints.map((complaint) => {
    const orderSnapshot = complaint.orderSnapshot && typeof complaint.orderSnapshot === 'object'
      ? complaint.orderSnapshot
      : {};
    return db.collection('complaints').doc(complaint._id).update({
      data: {
        orderSnapshot: db.command.set({
          ...orderSnapshot,
          [snapshotField]: snapshot
        })
      }
    });
  }));
  return complaints.length;
}

async function updateComplaintReviewer(db, userId, displayName) {
  const complaints = await readAllByUser(db, 'complaints', { reviewerId: userId });
  await Promise.all(complaints.map((complaint) => db.collection('complaints').doc(complaint._id).update({
    data: { reviewerName: displayName }
  })));
  return complaints.length;
}

async function syncUserBusinessSnapshots(db, user, dormSnapshot = user?.dormSnapshot || {}) {
  const snapshot = userOrderSnapshot(user, dormSnapshot);
  const [publishedOrders, receivedOrders, submittedComplaints, receivedComplaints, reviewedComplaints] = await Promise.all([
    updateOrdersPublishedBy(db, user._id, snapshot),
    updateOrdersReceivedBy(db, user._id, snapshot),
    updateComplaintParty(db, 'complainantId', user._id, snapshot, 'publisherSnapshot'),
    updateComplaintParty(db, 'respondentId', user._id, snapshot, 'receiverSnapshot'),
    updateComplaintReviewer(db, user._id, snapshot.displayName)
  ]);

  return {
    publishedOrders,
    receivedOrders,
    submittedComplaints,
    receivedComplaints,
    reviewedComplaints
  };
}

module.exports = { userOrderSnapshot, syncUserBusinessSnapshots };
