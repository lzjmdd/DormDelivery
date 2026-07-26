const { ROLES, assertActive, requireExactRole, requireUserRole } = require('../common/permissions');
const { ok, fail } = require('../common/response');
const { effectiveExpiresAt, expireWaitingOrderInTransaction, expireWaitingOrder, expireEligibleOrdersBatch } = require('./maintenance');
const { generateOrderNo, createWithOrderNoRetry, auditOrderNumbers } = require('./orderNumber');
const { loadRules } = require('./businessRules');
const { CONTRIBUTION_POLICY_VERSION, NORMAL_SERVICE_VALUE } = require('./weeklyMaintenance');
const { userOrderSnapshot } = require('../common/orderSnapshots');
const { markPublisherStatusUnread, markPublisherStatusRead } = require('../common/orderNotifications');
const { hasUnreadChat } = require('../common/chatNotifications');
const { nonNegativeInteger } = require('../common/pagination');

const WAITING_HOURS = 12;
const PAGE_SIZE = 20;
const ORDER_TYPES = Object.freeze({
  DORM_PICKUP: 'DORM_PICKUP',
  OTHER: 'OTHER'
});
const ORDER_TYPE_FILTERS = new Set(['ALL', ORDER_TYPES.DORM_PICKUP, ORDER_TYPES.OTHER]);
const CUSTOM_MINUTE_OPTIONS = new Set([0, 15, 30, 45]);
const MIN_CUSTOM_TIME_MINUTES = 15;
const MAX_CUSTOM_TIME_MINUTES = 12 * 60;
const MAX_ATTACHMENT_COUNT = 6;
const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
const ALLOWED_ATTACHMENT_EXTENSIONS = new Set(['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx']);

function normalizeOrderType(value) {
  const type = value || ORDER_TYPES.DORM_PICKUP;
  if (!Object.values(ORDER_TYPES).includes(type)) throw fail('VALIDATION_ERROR', '订单类型无效');
  return type;
}

function orderTypeOf(order) {
  return order?.orderType === ORDER_TYPES.OTHER ? ORDER_TYPES.OTHER : ORDER_TYPES.DORM_PICKUP;
}

function normalizedTimeLimitMinutes(value) {
  const minutes = Number(value);
  return Number.isFinite(minutes) && minutes >= MIN_CUSTOM_TIME_MINUTES && minutes <= MAX_CUSTOM_TIME_MINUTES
    ? minutes
    : 10;
}

function resolveTimeLimitMinutes(data, orderType) {
  if (orderType === ORDER_TYPES.DORM_PICKUP) return 10;
  const hours = Number(data?.timeLimitHours);
  const minutes = Number(data?.timeLimitMinutePart);
  if (!Number.isInteger(hours) || hours < 0 || hours > 12 || !CUSTOM_MINUTE_OPTIONS.has(minutes)) {
    throw fail('VALIDATION_ERROR', '配送时限无效');
  }
  const total = hours * 60 + minutes;
  if (total < MIN_CUSTOM_TIME_MINUTES || total > MAX_CUSTOM_TIME_MINUTES) {
    throw fail('VALIDATION_ERROR', '配送时限不能少于15分钟且不超过12小时');
  }
  return total;
}

function normalizeAttachmentFiles(value, orderType) {
  if (!Array.isArray(value)) throw fail('VALIDATION_ERROR', '订单附件格式不正确');
  if (orderType !== ORDER_TYPES.OTHER && value.length) {
    throw fail('VALIDATION_ERROR', '楼下代取订单不支持附件');
  }
  if (value.length > MAX_ATTACHMENT_COUNT) throw fail('VALIDATION_ERROR', `附件最多${MAX_ATTACHMENT_COUNT}个`);
  const seen = new Set();
  return value.map((item) => {
    const fileId = String(item?.fileId || '').trim();
    const name = String(item?.name || '').trim();
    const size = Number(item?.size);
    const extension = String(item?.extension || name.split('.').pop() || '').trim().toLowerCase();
    if (!fileId.startsWith('cloud://') || seen.has(fileId) || !name || name.length > 120
      || !Number.isInteger(size) || size <= 0 || size > MAX_ATTACHMENT_BYTES
      || !ALLOWED_ATTACHMENT_EXTENSIONS.has(extension)) {
      throw fail('VALIDATION_ERROR', '订单附件格式不正确');
    }
    seen.add(fileId);
    return { fileId, name, size, extension };
  });
}

function matchesOrderType(order, filter) {
  return filter === 'ALL' || orderTypeOf(order) === filter;
}

function deliveryOutcome(order, completedAt) {
  const acceptedAt = order.acceptedAt ? new Date(order.acceptedAt) : null;
  const policyApplies = Boolean(order.rewardPolicyVersion && acceptedAt && Number.isFinite(acceptedAt.getTime()));
  const deliveryDurationSeconds = policyApplies ? Math.max(0, Math.floor((completedAt.getTime() - acceptedAt.getTime()) / 1000)) : null;
  const timeLimitMinutes = normalizedTimeLimitMinutes(order.timeLimitMinutes);
  const deliveryOverdue = policyApplies && Number.isFinite(timeLimitMinutes) && timeLimitMinutes > 0
    ? completedAt.getTime() - acceptedAt.getTime() > timeLimitMinutes * 60 * 1000
    : false;
  return { policyApplies, deliveryDurationSeconds, deliveryOverdue };
}

function requireProfile(user) {
  requireUserRole(user);
  if (!user.profileCompleted || !user.dormSnapshot?.buildingId || !user.dormSnapshot?.roomId) {
    throw fail('PROFILE_REQUIRED', '请先完善宿舍资料');
  }
  return user;
}

function cleanText(value, field, max) {
  const text = String(value || '').trim();
  if (!text) throw fail('VALIDATION_ERROR', `请填写${field}`);
  if (text.length > max) throw fail('VALIDATION_ERROR', `${field}格式不正确`);
  return text;
}

function orderIdFrom(data) {
  const raw = data?.orderId;
  if (!['string', 'number'].includes(typeof raw) || !String(raw).trim()) {
    throw fail('INVALID_ORDER_ID', '订单信息无效');
  }
  return String(raw).trim();
}

function imageIds(value) {
  if (!Array.isArray(value) || value.length > 6 || value.some((id) => typeof id !== 'string' || !id.startsWith('cloud://'))) {
    throw fail('VALIDATION_ERROR', '订单图片格式不正确');
  }
  return [...new Set(value)];
}

function publicOrder(order, currentUserId = null) {
  if (!order) return null;
  return { id: order._id, orderNo: order.orderNo, publisherId: order.publisherId, receiverId: order.receiverId,
    status: order.status, orderType: orderTypeOf(order), itemName: order.itemName, pickupAddress: order.pickupAddress, timeLimitMinutes: normalizedTimeLimitMinutes(order.timeLimitMinutes),
    remark: order.remark || '', imageFileIds: order.imageFileIds || [], attachmentFiles: order.attachmentFiles || [], buildingId: order.buildingId, floorNo: order.floorNo,
    roomId: order.roomId, publisherSnapshot: order.publisherSnapshot, receiverSnapshot: order.receiverSnapshot || null,
    createdAt: order.createdAt, acceptedAt: order.acceptedAt || null, deliveryDeadline: order.deliveryDeadline || null,
    completedAt: order.completedAt || null, expiredAt: order.expiredAt || null, overdue: Boolean(order.overdue),
    rewardStatus: order.rewardStatus || 'NONE', rewardAmount: order.rewardAmount ?? null,
    rewardGrantedAt: order.rewardGrantedAt || null, rewardRejectedAt: order.rewardRejectedAt || null,
    complaintStatus: order.complaintStatus || 'NONE', complaintDeadline: order.complaintDeadline || null,
    deliveryDurationSeconds: order.deliveryDurationSeconds ?? null, deliveryOverdue: Boolean(order.deliveryOverdue),
    rewardEligible: order.rewardEligible ?? null, rewardCancelReason: order.rewardCancelReason || null,
    rewardCanceledAt: order.rewardCanceledAt || null, rewardPolicyVersion: order.rewardPolicyVersion || null,
    everAccepted: order.everAccepted === true || Boolean(order.receiverId || order.acceptedAt),
    publisherStatusUnread: order.publisherStatusUnread === true,
    publisherStatusUnreadStatus: order.publisherStatusUnreadStatus || null,
    publisherStatusChangedAt: order.publisherStatusChangedAt || null,
    chatUnread: hasUnreadChat(order, currentUserId),
    offShelfType: order.offShelfType || (order.withdrawn === true ? 'LEGACY_MANUAL_OFFSHELF' : 'NONE'),
    offShelfAt: order.offShelfAt || order.withdrawnAt || null,
    withdrawn: Boolean(order.withdrawn), withdrawnAt: order.withdrawnAt || null };
}

async function getUser(db, openid) {
  const result = await db.collection('users').where({ openid }).limit(1).get();
  return result.data[0] || null;
}

async function log(tx, orderId, user, operation, detail) {
  await tx.collection('operationLogs').add({ data: { orderId, operatorId: user._id, operatorOpenid: user.openid, operation, detail, createdAt: new Date() } });
}

async function expireIfNeeded(db, order) {
  const now = new Date();
  const expiresAt = effectiveExpiresAt(order);
  if (order.status === 'WAITING' && order.withdrawn !== true && expiresAt && expiresAt <= now) {
    const result = await expireWaitingOrder(db, order._id);
    if (result.expired) {
      order.status = 'EXPIRED'; order.expiresAt = expiresAt; order.expiredAt = now;
    }
  }
  if (order.status === 'DELIVERING' && order.deliveryDeadline && new Date(order.deliveryDeadline) < now && !order.overdue) {
    await db.collection('orders').doc(order._id).update({ data: { overdue: true, updatedAt: now } });
    order.overdue = true;
  }
  return order;
}

async function create({ db, openid, data }) {
  if (!String(data.itemName || '').trim()) return fail('VALIDATION_ERROR', '请填写物品信息');
  const clientRequestId = cleanText(data.clientRequestId, '请求标识', 80);
  const itemName = cleanText(data.itemName, '物品信息', 100);
  const orderType = normalizeOrderType(data.orderType);
  const pickupAddress = '';
  const timeLimitMinutes = resolveTimeLimitMinutes(data, orderType);
  const remark = data.remark ? cleanText(data.remark, '备注', 500) : '';
  const imageFileIds = imageIds(data.imageFileIds || []);
  const attachmentFiles = normalizeAttachmentFiles(data.attachmentFiles || [], orderType);
  const initialUser = await getUser(db, openid); requireProfile(assertActive(initialUser));
  if (initialUser.publishBlocked === true) return fail('PUBLISH_BLOCKED', '已被禁止发单');
  const existing = await db.collection('orders').where({ publisherId: initialUser._id, clientRequestId }).limit(1).get();
  if (existing.data[0]) return ok({ orderId: existing.data[0]._id, duplicate: true });
  if (Number(initialUser.postingQuota || 0) <= 0) return fail('QUOTA_EXHAUSTED', '发布次数已用尽');
  return createWithOrderNoRetry({
    findExisting: async () => {
      const duplicate = await db.collection('orders').where({ publisherId: initialUser._id, clientRequestId }).limit(1).get();
      return duplicate.data[0] ? ok({ orderId: duplicate.data[0]._id, duplicate: true }) : null;
    },
    attemptCreate: (orderNo) => db.runTransaction(async (tx) => {
    const user = await getUser(tx, openid); requireProfile(assertActive(user));
    if (user.publishBlocked === true) { const error = new Error('已被禁止发单'); error.code = 'PUBLISH_BLOCKED'; throw error; }
    const duplicate = await tx.collection('orders').where({ publisherId: user._id, clientRequestId }).limit(1).get();
    if (duplicate.data[0]) return ok({ orderId: duplicate.data[0]._id, duplicate: true });
    const beforeValue = Number(user.postingQuota || 0);
    if (beforeValue <= 0) { const error = new Error('发布次数已用尽'); error.code = 'QUOTA_EXHAUSTED'; throw error; }
    const now = new Date();
    const order = { orderNo, clientRequestId,
      publisherId: user._id, publisherOpenid: user.openid, receiverId: null, receiverOpenid: null, status: 'WAITING', itemName,
      orderType, pickupAddress, timeLimitMinutes, remark, imageFileIds, attachmentFiles, buildingId: user.dormSnapshot.buildingId, floorNo: user.dormSnapshot.floorNo,
      roomId: user.dormSnapshot.roomId, publisherSnapshot: userOrderSnapshot(user), receiverSnapshot: {}, createdAt: now, updatedAt: now,
      expiresAt: new Date(now.getTime() + WAITING_HOURS * 3600000), acceptedAt: null, deliveryDeadline: null, completedAt: null,
      expiredAt: null, overdue: false, deliveryOverdue: false, rewardEligible: null, rewardStatus: 'NONE',
      publisherStatusUnread: false, publisherStatusUnreadStatus: null, publisherStatusChangedAt: null, publisherStatusReadAt: null,
      chatLastMessageAt: null, chatLastSenderId: null, publisherChatReadAt: null, receiverChatReadAt: null,
      everAccepted: false, offShelfType: 'NONE', offShelfAt: null, offShelfBy: null, offShelfByRole: null,
      contributionPolicyVersion: CONTRIBUTION_POLICY_VERSION,
      withdrawn: false, withdrawnAt: null, withdrawnReason: null, version: 1 };
    const added = await tx.collection('orders').add({ data: order });
    await tx.collection('users').doc(user._id).update({ data: { postingQuota: beforeValue - 1, updatedAt: now } });
    await tx.collection('quotaRecords').add({ data: { idempotencyKey: `ORDER_PUBLISH:${added._id}`,
      userId: user._id, openid: user.openid, changeType: 'ORDER_PUBLISH', changeAmount: -1,
      beforeValue, afterValue: beforeValue - 1, relatedOrderId: added._id, createdAt: now } });
    await log(tx, added._id, user, 'CREATE', '发布订单');
    return ok({ orderId: added._id, duplicate: false });
    }),
    generate: generateOrderNo
  });
}

async function available({ db, openid, data }) {
  const user = requireProfile(assertActive(await getUser(db, openid)));
  const mode = data.filterMode || 'MY_FLOOR'; const condition = { status: 'WAITING', withdrawn: false, buildingId: user.dormSnapshot.buildingId };
  const orderTypeFilter = data.orderType || 'ALL';
  if (!ORDER_TYPE_FILTERS.has(orderTypeFilter)) throw fail('VALIDATION_ERROR', '订单类型筛选无效');
  if (mode === 'MY_FLOOR') condition.floorNo = user.dormSnapshot.floorNo;
  else if (mode === 'SPECIFIC_FLOOR') { const floorNo = Number(data.selectedFloorNo); if (!Number.isInteger(floorNo) || floorNo < 1 || floorNo > 11) throw fail('VALIDATION_ERROR', '楼层无效'); condition.floorNo = floorNo; }
  else if (mode !== 'ALL_FLOORS') throw fail('VALIDATION_ERROR', '筛选方式无效');
  const page = nonNegativeInteger(data?.page);
  const requiredCount = (page + 1) * PAGE_SIZE;
  const availableOrders = [];
  for (let offset = 0; offset < 1000 && availableOrders.length < requiredCount + 1; offset += 100) {
    const batch = await db.collection('orders').where(condition).orderBy('createdAt', 'desc').limit(100).skip(offset).get();
    for (const order of batch.data) {
      await expireIfNeeded(db, order);
      if (order.status === 'WAITING' && order.publisherId !== user._id && matchesOrderType(order, orderTypeFilter)) {
        availableOrders.push(publicOrder(order, user._id));
      }
    }
    if (batch.data.length < 100) break;
  }
  return ok({
    items: availableOrders.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE),
    page,
    hasMore: availableOrders.length > (page + 1) * PAGE_SIZE
  });
}

async function detail({ db, openid, data }) {
  const user = requireProfile(assertActive(await getUser(db, openid)));
  const orderId = orderIdFrom(data);
  let order = (await db.collection('orders').doc(orderId).get()).data;
  const participant = order && (order.publisherId === user._id || order.receiverId === user._id);
  if (!order || (!participant && order.buildingId !== user.dormSnapshot.buildingId)) {
    throw fail('NOT_FOUND', '订单不存在');
  }
  await expireIfNeeded(db, order);
  if (order.publisherId === user._id && order.publisherStatusUnread === true) {
    order = await markPublisherStatusRead(db, user._id, order._id) || order;
  }
  const complaintDeadline = order.complaintDeadline || (order.completedAt ? new Date(new Date(order.completedAt).getTime() + 6 * 3600000) : null);
  const canComplain = order.publisherId === user._id && order.status === 'COMPLETED' && ['FROZEN', 'CANCELED', 'WEEKLY_PENDING'].includes(order.rewardStatus)
    && (order.complaintStatus || 'NONE') === 'NONE' && complaintDeadline && new Date() < new Date(complaintDeadline);
  const canChat = Boolean(order.receiverId) && Boolean(order.acceptedAt)
    && (order.publisherId === user._id || order.receiverId === user._id);
  return ok({ ...publicOrder(order, user._id), complaintDeadline, canComplain, canChat });
}

async function accept({ db, openid, data }) {
  const orderId = orderIdFrom(data);
  return db.runTransaction(async (tx) => {
    const user = requireProfile(assertActive(await getUser(tx, openid)));
    if (user.acceptBlocked === true) return fail('ACCEPT_BLOCKED', '已被禁止接单');
    const order = (await tx.collection('orders').doc(orderId).get()).data;
    if (!order) return fail('ORDER_EXPIRED', '订单已失效');
    if (order.withdrawn || order.status === 'EXPIRED') return fail('ORDER_EXPIRED', '订单已失效');
    if (order.status === 'DELIVERING') return fail('ORDER_DELIVERING', '订单正在配送中');
    if (order.status === 'COMPLETED') return fail('ORDER_COMPLETED', '订单已完成');
    const expiresAt = effectiveExpiresAt(order);
    if (!expiresAt || expiresAt <= new Date()) {
      if (expiresAt) await expireWaitingOrderInTransaction(tx, order._id);
      return fail('ORDER_EXPIRED', '订单已失效');
    }
    if (order.status !== 'WAITING') return fail('ORDER_UNAVAILABLE', '订单当前不可接取');
    if (order.publisherId === user._id || order.buildingId !== user.dormSnapshot.buildingId) return fail('FORBIDDEN', '不能接取该订单');
    const now = new Date();
    const rules = await loadRules(tx);
    const receiverSnapshot = userOrderSnapshot(user);
    const publisherReminder = await markPublisherStatusUnread(tx, order, 'DELIVERING', now);
    const timeLimitMinutes = normalizedTimeLimitMinutes(order.timeLimitMinutes);
    await tx.collection('orders').doc(order._id).update({ data: { receiverId: user._id, receiverOpenid: user.openid,
      receiverSnapshot: db.command.set(receiverSnapshot),
      status: 'DELIVERING', everAccepted: true, acceptedAt: now,
      timeLimitMinutes, rewardPolicyVersion: rules.version, deliveryDeadline: new Date(now.getTime() + timeLimitMinutes * 60000),
      ...publisherReminder, updatedAt: now, version: (order.version || 0) + 1 } });
    await log(tx, order._id, user, 'ACCEPT', '接取订单'); return ok({ orderId: order._id });
  });
}

async function complete({ db, openid, data }) {
  const orderId = orderIdFrom(data);
  return db.runTransaction(async (tx) => {
    const user = requireProfile(assertActive(await getUser(tx, openid)));
    const order = (await tx.collection('orders').doc(orderId).get()).data;
    if (!order || order.withdrawn || order.status === 'EXPIRED') return fail('ORDER_EXPIRED', '订单已失效');
    if (order.status === 'COMPLETED') return fail('ORDER_COMPLETED', '订单已完成');
    if (order.status === 'WAITING') return fail('ORDER_WAITING', '订单尚未接取');
    if (order.status !== 'DELIVERING') return fail('ORDER_UNAVAILABLE', '订单当前不可完成');
    if (order.receiverId !== user._id) return fail('FORBIDDEN', '只有接单者可以完成配送');
    const now = new Date();
    const rules = await loadRules(tx);
    const { policyApplies, deliveryDurationSeconds, deliveryOverdue } = deliveryOutcome(order, now);
    const rewardStatus = 'WEEKLY_PENDING';
    const rewardAmount = Number(order.contributionPolicyVersion) >= CONTRIBUTION_POLICY_VERSION
      ? NORMAL_SERVICE_VALUE
      : (policyApplies ? rules.completionReward : Number(order.rewardAmount ?? 8));
    const publisherReminder = await markPublisherStatusUnread(tx, order, 'COMPLETED', now);
    await tx.collection('orders').doc(order._id).update({ data: { status: 'COMPLETED', completedAt: now,
      complaintDeadline: new Date(now.getTime() + 6 * 3600000), complaintStatus: 'NONE', rewardAmount,
      penaltyAmount: rules.upheldComplaintPenalty, deliveryDurationSeconds, deliveryOverdue, overdue: deliveryOverdue,
      rewardEligible: !deliveryOverdue, rewardStatus, rewardCancelReason: deliveryOverdue ? 'DELIVERY_OVERTIME' : null,
      rewardCanceledAt: null,
      contributionPolicyVersion: CONTRIBUTION_POLICY_VERSION,
      weeklyContributionStatus: 'PENDING',
      ...publisherReminder, updatedAt: now, version: (order.version || 0) + 1 } });
    await log(tx, order._id, user, 'COMPLETE', deliveryOverdue ? '完成配送（已超时）' : '完成配送');
    return ok({ orderId: order._id, deliveryOverdue, rewardStatus });
  });
}

async function withdraw({ db, openid, data }) {
  const orderId = orderIdFrom(data);
  return db.runTransaction(async (tx) => {
    const user = requireProfile(assertActive(await getUser(tx, openid)));
    const order = (await tx.collection('orders').doc(orderId).get()).data;
    if (!order || order.publisherId !== user._id) return fail('FORBIDDEN', '只能下架自己的订单');
    if (order.withdrawn || order.status === 'EXPIRED') return fail('ORDER_EXPIRED', '订单已失效');
    if (order.status === 'DELIVERING') return fail('ORDER_DELIVERING', '订单正在配送中');
    if (order.status === 'COMPLETED') return fail('ORDER_COMPLETED', '订单已完成');
    if (order.status === 'WAITING' && new Date(order.expiresAt) <= new Date()) return fail('ORDER_EXPIRED', '订单已失效');
    if (order.status !== 'WAITING') return fail('ORDER_UNAVAILABLE', '订单当前不可下架');
    const now = new Date(); await tx.collection('orders').doc(order._id).update({ data: { withdrawn: true, withdrawnAt: now,
      withdrawnReason: 'PUBLISHER', offShelfType: 'PUBLISHER_WITHDRAW', offShelfAt: now, offShelfBy: user._id,
      offShelfByRole: user.role, updatedAt: now, version: (order.version || 0) + 1 } });
    await log(tx, order._id, user, 'WITHDRAW', '发布者下架订单'); return ok({ orderId: order._id });
  });
}

async function mine({ db, openid, type, data }) {
  const user = requireProfile(assertActive(await getUser(db, openid))); const page = nonNegativeInteger(data?.page);
  const key = type === 'PUBLISHED' ? 'publisherId' : 'receiverId'; const result = await db.collection('orders').where({ [key]: user._id }).orderBy('createdAt', 'desc').limit(PAGE_SIZE).skip(page * PAGE_SIZE).get();
  const items = []; for (const order of result.data) { await expireIfNeeded(db, order); items.push(publicOrder(order, user._id)); }
  return ok({ items, page, hasMore: result.data.length === PAGE_SIZE });
}

async function expireEligibleBatchAction({ db, openid, data }) {
  const operator = assertActive(await getUser(db, openid));
  if (![ROLES.ADMIN, ROLES.SUPER_ADMIN].includes(operator.role)) throw fail('FORBIDDEN', '权限不足');
  return ok(await expireEligibleOrdersBatch(db, { limit: data?.limit }));
}

async function auditOrderNumbersAction({ db, openid, data }) {
  requireExactRole(assertActive(await getUser(db, openid)), ROLES.SUPER_ADMIN);
  return ok(await auditOrderNumbers(db, { maxDocuments: data?.maxDocuments }));
}

module.exports = {
  create,
  available,
  detail,
  accept,
  complete,
  withdraw,
  mine,
  expireEligibleBatchAction,
  auditOrderNumbersAction,
  deliveryOutcome,
  normalizeOrderType,
  orderTypeOf,
  resolveTimeLimitMinutes,
  normalizedTimeLimitMinutes,
  normalizeAttachmentFiles,
  matchesOrderType,
  orderIdFrom
};
