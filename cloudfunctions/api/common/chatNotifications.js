function dateMillis(value) {
  if (!value) return 0;
  const millis = new Date(value).getTime();
  return Number.isFinite(millis) ? millis : 0;
}

function chatReadField(order, userId) {
  if (order?.publisherId === userId) return 'publisherChatReadAt';
  if (order?.receiverId === userId) return 'receiverChatReadAt';
  return null;
}

function hasUnreadChat(order, userId) {
  const readField = chatReadField(order, userId);
  if (!readField || !order?.chatLastMessageAt || order.chatLastSenderId === userId) return false;
  return dateMillis(order[readField]) < dateMillis(order.chatLastMessageAt);
}

async function markOrderChatRead(db, orderId, userId, readAt) {
  if (!readAt) return;
  await db.runTransaction(async (tx) => {
    const order = (await tx.collection('orders').doc(orderId).get()).data;
    const readField = chatReadField(order, userId);
    if (!readField || dateMillis(order[readField]) >= dateMillis(readAt)) return;
    await tx.collection('orders').doc(orderId).update({
      data: {
        [readField]: readAt,
        updatedAt: new Date()
      }
    });
  });
}

async function markOrderChatMessage(db, orderId, userId, messageAt) {
  await db.runTransaction(async (tx) => {
    const order = (await tx.collection('orders').doc(orderId).get()).data;
    const readField = chatReadField(order, userId);
    if (!readField) return;

    const updates = {
      [readField]: messageAt,
      updatedAt: new Date()
    };
    if (dateMillis(order.chatLastMessageAt) <= dateMillis(messageAt)) {
      updates.chatLastMessageAt = messageAt;
      updates.chatLastSenderId = userId;
    }
    await tx.collection('orders').doc(orderId).update({ data: updates });
  });
}

async function unreadChatCountByField(db, field, userId) {
  let count = 0;
  for (let offset = 0; ; offset += 100) {
    const result = await db.collection('orders').where({ [field]: userId }).skip(offset).limit(100).get();
    count += result.data.filter((order) => hasUnreadChat(order, userId)).length;
    if (result.data.length < 100) return count;
  }
}

async function actualUnreadChatCounts(db, userId) {
  const published = await unreadChatCountByField(db, 'publisherId', userId);
  const received = await unreadChatCountByField(db, 'receiverId', userId);
  return { published, received };
}

module.exports = {
  dateMillis,
  chatReadField,
  hasUnreadChat,
  markOrderChatRead,
  markOrderChatMessage,
  actualUnreadChatCounts
};
