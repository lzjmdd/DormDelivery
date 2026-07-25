const { assertActive } = require('../common/permissions');
const { ok, fail } = require('../common/response');
const { toClientUser, assertProfileInput, assertUnlocked } = require('../common/users');
const { syncUserBusinessSnapshots } = require('../common/orderSnapshots');
const { actualUnreadPublishedOrderCount } = require('../common/orderNotifications');
const { actualUnreadChatCounts } = require('../common/chatNotifications');

async function me({ db, user }) {
  assertActive(user);
  const actualUnreadCount = await actualUnreadPublishedOrderCount(db, user._id);
  const chatCounts = await actualUnreadChatCounts(db, user._id);
  if (actualUnreadCount !== Math.max(0, Number(user.unreadPublishedOrderCount || 0))) {
    await db.collection('users').doc(user._id).update({
      data: {
        unreadPublishedOrderCount: actualUnreadCount,
        updatedAt: new Date()
      }
    });
  }
  return ok(toClientUser({
    ...user,
    unreadPublishedOrderCount: actualUnreadCount,
    unreadPublishedChatCount: chatCounts.published,
    unreadReceivedChatCount: chatCounts.received
  }));
}

async function completeProfile({ db, user, openid, data }) {
  if (!openid) throw fail('UNAUTHORIZED', '无法获取微信 OpenID');
  if (user) assertActive(user);
  if (user?.role === 'ADMIN' && user.profileCompleted && user.dormBuildingId && user.dormBuildingId !== data.dormBuildingId) {
    throw fail('ADMIN_BUILDING_LOCKED', '管理员不能直接修改宿舍楼，请先由超级管理员取消管理员身份');
  }
  assertProfileInput(data);
  if (user) {
    assertUnlocked(user, 'realName', data.realName);
    assertUnlocked(user, 'studentNo', data.studentNo);
    assertUnlocked(user, 'dormBuildingId', data.dormBuildingId);
    assertUnlocked(user, 'dormRoomId', data.dormRoomId);
  }

  const [buildingResult, roomResult] = await Promise.all([
    db.collection('dormBuildings').where({ buildingId: data.dormBuildingId }).limit(1).get(),
    db.collection('dormRooms').where({ roomId: data.dormRoomId, buildingId: data.dormBuildingId }).limit(1).get()
  ]);
  const building = buildingResult.data[0];
  const room = roomResult.data[0];
  if (!building || building.enabled === false || !room || room.enabled === false || room.floorNo !== Number(data.floorNo)) {
    throw fail('DORM_NOT_FOUND', '宿舍楼或房间信息无效');
  }

  const dormSnapshot = {
    buildingId: building.buildingId,
    buildingNo: building.buildingNo,
    buildingName: building.buildingName,
    roomId: room.roomId,
    floorNo: room.floorNo,
    doorplateNo: room.doorplateNo,
    roomNo: room.roomNo,
    fullRoomLabel: `${building.buildingName} ${room.floorNo}层 ${room.roomNo}室`
  };
  const updates = {
    realName: String(data.realName).trim(),
    studentNo: String(data.studentNo).trim(),
    dormBuildingId: data.dormBuildingId,
    dormRoomId: data.dormRoomId,
    // Replace the entire field so legacy null snapshots do not receive nested updates.
    dormSnapshot: db.command.set(dormSnapshot),
    profileCompleted: true,
    updatedAt: db.serverDate()
  };

  if (!user) {
    const created = {
      openid,
      role: 'USER',
      accountStatus: 'ACTIVE',
      ...updates,
      dormSnapshot,
      locks: {},
      contributionScore: 60,
      postingQuota: 3,
      unreadPublishedOrderCount: 0,
      contributionRecordsUnread: false,
      contributionRecordsUnreadAt: null,
      contributionRecordsReadAt: null,
      announcementReadIds: [],
      consecutiveInactiveWeeks: 0,
      publishBlocked: false,
      acceptBlocked: false,
      publishBlockedReason: '',
      acceptBlockedReason: '',
      publishBlockedAt: null,
      acceptBlockedAt: null,
      publishBlockedBy: null,
      acceptBlockedBy: null,
      createdAt: db.serverDate()
    };
    try {
      const result = await db.collection('users').add({ data: created });
      return ok(toClientUser({ ...created, _id: result._id }));
    } catch (error) {
      const existing = await db.collection('users').where({ openid }).limit(1).get();
      if (!existing.data[0]) throw error;
      assertActive(existing.data[0]);
      return ok(toClientUser(existing.data[0]));
    }
  }
  await db.collection('users').doc(user._id).update({ data: updates });
  await syncUserBusinessSnapshots(db, { ...user, ...updates, dormSnapshot }, dormSnapshot);
  return ok(toClientUser({ ...user, ...updates, dormSnapshot }));
}

module.exports = { me, completeProfile };
