function unreadPublishedOrderCount(user) {
  return Math.max(0, Number(user?.unreadPublishedOrderCount || 0));
}

async function actualUnreadPublishedOrderCount(db, userId) {
  let count = 0;
  for (let offset = 0; ; offset += 100) {
    const result = await db.collection('orders').where({ publisherId: userId }).skip(offset).limit(100).get();
    count += result.data.filter((order) => order.publisherStatusUnread === true).length;
    if (result.data.length < 100) return count;
  }
}

async function markPublisherStatusUnread(tx, order, status, now) {
  const shouldIncrement = order.publisherStatusUnread !== true;
  if (shouldIncrement && order.publisherId) {
    const publisher = (await tx.collection('users').doc(order.publisherId).get()).data;
    if (publisher) {
      await tx.collection('users').doc(order.publisherId).update({
        data: {
          unreadPublishedOrderCount: unreadPublishedOrderCount(publisher) + 1,
          updatedAt: now
        }
      });
    }
  }
  return {
    publisherStatusUnread: true,
    publisherStatusUnreadStatus: status,
    publisherStatusChangedAt: now,
    publisherStatusReadAt: null
  };
}

async function markPublisherStatusRead(db, userId, orderId, now = new Date()) {
  return db.runTransaction(async (tx) => {
    const order = (await tx.collection('orders').doc(orderId).get()).data;
    if (!order || order.publisherId !== userId || order.publisherStatusUnread !== true) return order;

    const publisher = (await tx.collection('users').doc(userId).get()).data;
    await tx.collection('orders').doc(orderId).update({
      data: {
        publisherStatusUnread: false,
        publisherStatusReadAt: now,
        updatedAt: now
      }
    });
    if (publisher) {
      await tx.collection('users').doc(userId).update({
        data: {
          unreadPublishedOrderCount: Math.max(0, unreadPublishedOrderCount(publisher) - 1),
          updatedAt: now
        }
      });
    }

    return { ...order, publisherStatusUnread: false, publisherStatusReadAt: now, updatedAt: now };
  });
}

module.exports = {
  unreadPublishedOrderCount,
  actualUnreadPublishedOrderCount,
  markPublisherStatusUnread,
  markPublisherStatusRead
};
