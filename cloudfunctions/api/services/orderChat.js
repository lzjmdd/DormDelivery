const crypto = require('crypto');
const { assertActive, requireUserRole } = require('../common/permissions');
const { ok, fail } = require('../common/response');
const { markOrderChatRead, markOrderChatMessage } = require('../common/chatNotifications');
const { nonNegativeInteger } = require('../common/pagination');

const PAGE_SIZE = 50;
const MAX_TEXT_LENGTH = 500;

async function userByOpenid(db, openid) {
  const result = await db.collection('users').where({ openid }).limit(1).get();
  return result.data[0] || null;
}

function orderIdFrom(data) {
  const orderId = String(data?.orderId || '').trim();
  if (!orderId) throw fail('INVALID_ORDER_ID', '订单信息无效');
  return orderId;
}

function isOrderParticipant(order, userId) {
  return Boolean(order?.receiverId)
    && (order.publisherId === userId || order.receiverId === userId);
}

async function participantContext(db, openid, orderId) {
  const current = requireUserRole(assertActive(await userByOpenid(db, openid)));
  const order = (await db.collection('orders').doc(orderId).get()).data;
  if (!order) throw fail('NOT_FOUND', '订单不存在');
  if (!order.receiverId || !order.acceptedAt) throw fail('CHAT_NOT_AVAILABLE', '订单接取后才能发送消息');
  if (!isOrderParticipant(order, current._id)) throw fail('FORBIDDEN', '仅订单双方可以查看消息');
  return { current, order };
}

function normalizeMessagePayload(data) {
  const type = data?.type;
  const clientMessageId = String(data?.clientMessageId || '').trim();
  if (!clientMessageId || clientMessageId.length > 80) {
    throw fail('VALIDATION_ERROR', '消息标识无效');
  }
  if (type === 'TEXT') {
    const text = String(data?.text || '');
    if (!text.trim()) throw fail('VALIDATION_ERROR', '请输入消息');
    if (text.length > MAX_TEXT_LENGTH) throw fail('VALIDATION_ERROR', `消息不能超过${MAX_TEXT_LENGTH}字`);
    return { type, text, imageFileId: '', clientMessageId };
  }
  if (type === 'IMAGE') {
    const imageFileId = String(data?.imageFileId || '').trim();
    if (!imageFileId.startsWith('cloud://') || imageFileId.length > 1024) {
      throw fail('VALIDATION_ERROR', '消息图片格式不正确');
    }
    return { type, text: '', imageFileId, clientMessageId };
  }
  throw fail('VALIDATION_ERROR', '消息类型无效');
}

function messageDocumentId(orderId, senderId, clientMessageId) {
  return `msg_${crypto.createHash('sha256')
    .update(`${orderId}:${senderId}:${clientMessageId}`)
    .digest('hex')
    .slice(0, 28)}`;
}

function publicMessage(message, currentUserId) {
  return {
    id: message._id,
    orderId: message.orderId,
    type: message.type,
    text: message.text || '',
    imageFileId: message.imageFileId || '',
    senderId: message.senderId,
    isMine: message.senderId === currentUserId,
    createdAt: message.createdAt
  };
}

async function list({ db, openid, data }) {
  const orderId = orderIdFrom(data);
  const { current } = await participantContext(db, openid, orderId);
  const page = nonNegativeInteger(data?.page);
  const result = await db.collection('orderMessages')
    .where({ orderId })
    .orderBy('createdAt', 'desc')
    .skip(page * PAGE_SIZE)
    .limit(PAGE_SIZE)
    .get();
  if (page === 0 && result.data[0]?.createdAt) {
    await markOrderChatRead(db, orderId, current._id, result.data[0].createdAt);
  }
  return ok({
    items: result.data.map((message) => publicMessage(message, current._id)).reverse(),
    page,
    hasMore: result.data.length === PAGE_SIZE
  });
}

async function send({ db, openid, data }) {
  const orderId = orderIdFrom(data);
  const payload = normalizeMessagePayload(data);
  const { current } = await participantContext(db, openid, orderId);
  const messageId = messageDocumentId(orderId, current._id, payload.clientMessageId);
  const now = new Date();
  const message = {
    orderId,
    senderId: current._id,
    senderOpenid: current.openid,
    type: payload.type,
    text: payload.text,
    imageFileId: payload.imageFileId,
    clientMessageId: payload.clientMessageId,
    createdAt: now
  };
  const existingResult = await db.collection('orderMessages').where({ _id: messageId }).limit(1).get();
  const existing = existingResult.data[0];
  if (existing) {
    await markOrderChatMessage(db, orderId, current._id, existing.createdAt);
    return ok(publicMessage(existing, current._id));
  }
  // A deterministic document ID makes retries idempotent. `set` creates the
  // first message directly and replaces the same request instead of duplicating it.
  await db.collection('orderMessages').doc(messageId).set({ data: message });
  await markOrderChatMessage(db, orderId, current._id, now);
  return ok(publicMessage({ ...message, _id: messageId }, current._id));
}

module.exports = {
  list,
  send,
  isOrderParticipant,
  normalizeMessagePayload,
  messageDocumentId
};
