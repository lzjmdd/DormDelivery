const { fail } = require('./response');

function toClientUser(user) {
  const dormSnapshot = user.dormSnapshot && typeof user.dormSnapshot === 'object'
    ? user.dormSnapshot
    : {};

  return {
    id: user._id,
    realName: user.realName || '',
    studentNo: user.studentNo || '',
    dormBuildingId: user.dormBuildingId || null,
    dormBuildingName: dormSnapshot.buildingName || '',
    dormRoomId: user.dormRoomId || null,
    roomNo: dormSnapshot.roomNo || '',
    doorplateNo: dormSnapshot.doorplateNo || '',
    floorNo: dormSnapshot.floorNo || null,
    contributionScore: Math.trunc(Number(user.contributionScore ?? 60)),
    postingQuota: user.postingQuota ?? 3,
    consecutiveInactiveWeeks: user.consecutiveInactiveWeeks ?? 0,
    role: user.role,
    accountStatus: user.accountStatus,
    publishBlocked: user.publishBlocked === true,
    acceptBlocked: user.acceptBlocked === true,
    publishBlockedReason: user.publishBlockedReason || '',
    acceptBlockedReason: user.acceptBlockedReason || '',
    unreadPublishedOrderCount: Math.max(0, Number(user.unreadPublishedOrderCount || 0)),
    unreadPublishedChatCount: Math.max(0, Number(user.unreadPublishedChatCount || 0)),
    unreadReceivedChatCount: Math.max(0, Number(user.unreadReceivedChatCount || 0)),
    contributionRecordsUnread: user.contributionRecordsUnread === true,
    locks: user.locks && typeof user.locks === 'object' ? user.locks : {},
    profileCompleted: Boolean(user.profileCompleted)
  };
}

function assertProfileInput(data) {
  if (typeof data?.realName !== 'string' || !data.realName.trim()) {
    throw fail('VALIDATION_ERROR', '请填写姓名');
  }
  assertStudentNo(data.studentNo);
  if (typeof data.dormBuildingId !== 'string' || !data.dormBuildingId.trim()) {
    throw fail('VALIDATION_ERROR', '请选择宿舍楼');
  }
  if (!Number.isInteger(Number(data.floorNo)) || Number(data.floorNo) <= 0) {
    throw fail('VALIDATION_ERROR', '请选择楼层');
  }
  if (typeof data.dormRoomId !== 'string' || !data.dormRoomId.trim()) {
    throw fail('VALIDATION_ERROR', '请选择门牌号');
  }
}

function assertStudentNo(value) {
  if (typeof value !== 'string' || !value.trim()) {
    throw fail('VALIDATION_ERROR', '请输入学号');
  }
  if (!/^\d{8}$/.test(value.trim())) {
    throw fail('VALIDATION_ERROR', '学号为8位数字，请重新输入');
  }
}

function compareByStudentNo(left, right) {
  const leftNo = String(left?.studentNo || '').trim();
  const rightNo = String(right?.studentNo || '').trim();
  if (!leftNo && rightNo) return 1;
  if (leftNo && !rightNo) return -1;
  const studentNoOrder = leftNo.localeCompare(rightNo, 'zh-CN', { numeric: true });
  if (studentNoOrder !== 0) return studentNoOrder;
  return String(left?.realName || '').localeCompare(String(right?.realName || ''), 'zh-CN');
}

function assertUnlocked(user, field, value) {
  const identityFields = ['realName', 'studentNo', 'dormBuildingId', 'dormRoomId'];
  const identityLocked = identityFields.some((key) => user.locks?.[key] === true);
  if (identityFields.includes(field) && identityLocked && user[field] !== value) {
    throw fail('FIELD_LOCKED', '已锁定');
  }
}

module.exports = { toClientUser, assertProfileInput, assertStudentNo, compareByStudentNo, assertUnlocked };
