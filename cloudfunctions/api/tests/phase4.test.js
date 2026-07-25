const assert = require('assert');
const { normalizeRules, bandForScore } = require('../services/businessRules');
const { computeWeeklySettlement, shanghaiMonday, isoWeekKey } = require('../services/weeklyMaintenance');
const {
  deliveryOutcome,
  normalizeOrderType,
  orderTypeOf,
  resolveTimeLimitMinutes,
  normalizeAttachmentFiles,
  matchesOrderType
} = require('../services/orders');
const { inferredEverAccepted, inferredOffShelfType, calculateAcceptanceStats } = require('../services/admin');
const { assertProfileInput, compareByStudentNo } = require('../common/users');

const rules = normalizeRules();
assert.strictEqual(rules.completionReward, 5);
assert.strictEqual(rules.contributionBands.length, 10);
assert.strictEqual(bandForScore(rules, 82).weeklyPostingQuota, 5);

const acceptedAt = new Date('2026-07-20T00:00:00.000Z');
assert.strictEqual(deliveryOutcome({ acceptedAt, rewardPolicyVersion: 1 }, new Date(acceptedAt.getTime() + 599000)).deliveryOverdue, false);
assert.strictEqual(deliveryOutcome({ acceptedAt, rewardPolicyVersion: 1 }, new Date(acceptedAt.getTime() + 600000)).deliveryOverdue, false);
assert.strictEqual(deliveryOutcome({ acceptedAt, rewardPolicyVersion: 1 }, new Date(acceptedAt.getTime() + 601000)).deliveryOverdue, true);
assert.strictEqual(deliveryOutcome({ acceptedAt }, new Date(acceptedAt.getTime() + 601000)).deliveryOverdue, false);
assert.strictEqual(deliveryOutcome({ acceptedAt, rewardPolicyVersion: 1, timeLimitMinutes: 120 }, new Date(acceptedAt.getTime() + 120 * 60000)).deliveryOverdue, false);
assert.strictEqual(deliveryOutcome({ acceptedAt, rewardPolicyVersion: 1, timeLimitMinutes: 120 }, new Date(acceptedAt.getTime() + 120 * 60000 + 1)).deliveryOverdue, true);
assert.strictEqual(normalizeOrderType(), 'DORM_PICKUP');
assert.strictEqual(normalizeOrderType('OTHER'), 'OTHER');
assert.strictEqual(orderTypeOf({}), 'DORM_PICKUP');
assert.strictEqual(orderTypeOf({ orderType: 'OTHER' }), 'OTHER');
assert.strictEqual(matchesOrderType({}, 'DORM_PICKUP'), true);
assert.strictEqual(matchesOrderType({ orderType: 'OTHER' }, 'DORM_PICKUP'), false);
assert.strictEqual(matchesOrderType({ orderType: 'OTHER' }, 'ALL'), true);
assert.strictEqual(resolveTimeLimitMinutes({ timeLimitHours: 9, timeLimitMinutePart: 15 }, 'OTHER'), 555);
assert.strictEqual(resolveTimeLimitMinutes({ timeLimitHours: 11, timeLimitMinutePart: 45 }, 'OTHER'), 705);
assert.strictEqual(resolveTimeLimitMinutes({ timeLimitHours: 12, timeLimitMinutePart: 0 }, 'OTHER'), 720);
assert.strictEqual(resolveTimeLimitMinutes({ timeLimitHours: 0, timeLimitMinutePart: 15 }, 'OTHER'), 15);
assert.strictEqual(resolveTimeLimitMinutes({ timeLimitHours: 12, timeLimitMinutePart: 15 }, 'DORM_PICKUP'), 10);
assert.throws(() => resolveTimeLimitMinutes({ timeLimitHours: 0, timeLimitMinutePart: 0 }, 'OTHER'));
assert.throws(() => resolveTimeLimitMinutes({ timeLimitHours: 12, timeLimitMinutePart: 15 }, 'OTHER'));
assert.throws(() => resolveTimeLimitMinutes({ timeLimitHours: 1, timeLimitMinutePart: 10 }, 'OTHER'));
assert.throws(() => resolveTimeLimitMinutes({ timeLimitHours: 1, timeLimitMinutePart: 60 }, 'OTHER'));
assert.deepStrictEqual(normalizeAttachmentFiles([{
  fileId: 'cloud://env.bucket/order-attachments/test.pdf',
  name: '测试.pdf',
  size: 1024,
  extension: 'pdf'
}], 'OTHER'), [{
  fileId: 'cloud://env.bucket/order-attachments/test.pdf',
  name: '测试.pdf',
  size: 1024,
  extension: 'pdf'
}]);
assert.throws(() => normalizeAttachmentFiles([{
  fileId: 'cloud://env.bucket/order-attachments/test.pdf',
  name: '测试.pdf',
  size: 1024,
  extension: 'pdf'
}], 'DORM_PICKUP'));
assert.throws(() => normalizeAttachmentFiles([{
  fileId: 'wxfile://tmp/test.pdf',
  name: '测试.pdf',
  size: 1024,
  extension: 'pdf'
}], 'OTHER'));

function weekly(user, completedDeliveryCount = 0) {
  const now = new Date('2026-07-20T00:00:00.000Z');
  return computeWeeklySettlement({ user, rules, completedDeliveryCount, rewardedDeliveryCount: 0,
    overtimeDeliveryCount: 0, now, periodStart: new Date(now - 7 * 86400000), periodEnd: now, weekKey: '2026-W30' });
}
const score82 = weekly({ contributionScore: 82, postingQuota: 2, consecutiveInactiveWeeks: 0, createdAt: '2026-01-01T00:00:00Z' }, 1);
assert.strictEqual(score82.scoreAfter, 63);
assert.strictEqual(score82.newPostingQuota, 5);
assert.strictEqual(score82.discardedPostingQuota, 2);
assert.strictEqual(weekly({ contributionScore: 60, postingQuota: 3, consecutiveInactiveWeeks: 1, createdAt: '2026-01-01T00:00:00Z' }).inactiveExtraPenaltyApplied, 0);
assert.strictEqual(weekly({ contributionScore: 60, postingQuota: 3, consecutiveInactiveWeeks: 2, createdAt: '2026-01-01T00:00:00Z' }).inactiveExtraPenaltyApplied, 10);
assert.strictEqual(weekly({ contributionScore: 60, postingQuota: 3, consecutiveInactiveWeeks: 8, createdAt: '2026-07-18T00:00:00Z' }).newUserProtected, true);
assert.strictEqual(weekly({ contributionScore: 60, postingQuota: 3, consecutiveInactiveWeeks: 8, createdAt: '2026-07-18T00:00:00Z' }).totalDeduction, 0);
assert.strictEqual(inferredEverAccepted({ receiverId: 'u1' }), true);
assert.strictEqual(inferredOffShelfType({ withdrawn: true }), 'LEGACY_MANUAL_OFFSHELF');
const rate = calculateAcceptanceStats([
  { everAccepted: true, status: 'COMPLETED', offShelfType: 'NONE' },
  { everAccepted: false, status: 'EXPIRED', offShelfType: 'NONE' },
  { everAccepted: false, status: 'EXPIRED', offShelfType: 'PUBLISHER_WITHDRAW' },
  { everAccepted: false, status: 'WAITING', offShelfType: 'NONE', expiresAt: '2099-01-01T00:00:00Z' }
], new Date('2026-07-20T00:00:00Z'));
assert.deepStrictEqual(rate, { eligibleOrderCount: 3, nonOffShelfOrderCount: 3, acceptedCount: 1,
  naturallyExpiredUnacceptedCount: 1, manuallyExcludedCount: 1, currentWaitingExcludedCount: 1, acceptanceRate: 33 });
assert.strictEqual(calculateAcceptanceStats([], new Date()).acceptanceRate, null);
assert.throws(() => normalizeRules({ completionReward: -1 }), (error) => error.code === 'VALIDATION_ERROR');
assert.throws(() => normalizeRules({ completionReward: 1.5 }), (error) => error.code === 'VALIDATION_ERROR');
assert.doesNotThrow(() => assertProfileInput({ realName: '张三', studentNo: '20260001', dormBuildingId: 'building-1', floorNo: 2, dormRoomId: 'room-201' }));
assert.throws(() => assertProfileInput({ realName: '  ', studentNo: '20260001', dormBuildingId: 'building-1', floorNo: 2, dormRoomId: 'room-201' }), (error) => error.message === '请填写姓名');
assert.throws(() => assertProfileInput({ realName: '张三', studentNo: '  ', dormBuildingId: 'building-1', floorNo: 2, dormRoomId: 'room-201' }), (error) => error.message === '请输入学号');
assert.throws(() => assertProfileInput({ realName: '张三', studentNo: '1234567', dormBuildingId: 'building-1', floorNo: 2, dormRoomId: 'room-201' }), (error) => error.message === '学号为8位数字，请重新输入');
assert.throws(() => assertProfileInput({ realName: '张三', studentNo: '1234567A', dormBuildingId: 'building-1', floorNo: 2, dormRoomId: 'room-201' }), (error) => error.message === '学号为8位数字，请重新输入');
const sortedUsers = [
  { studentNo: '', realName: '未完善' },
  { studentNo: '23120796', realName: '乙' },
  { studentNo: '12345678', realName: '甲' }
].sort(compareByStudentNo);
assert.deepStrictEqual(sortedUsers.map((item) => item.studentNo), ['12345678', '23120796', '']);
const adminServiceSource = require('fs').readFileSync(require('path').join(__dirname, '../services/admin.js'), 'utf8');
const superAdminServiceSource = require('fs').readFileSync(require('path').join(__dirname, '../services/superAdmin.js'), 'utf8');
assert.ok(adminServiceSource.includes('const USER_PAGE_SIZE = 50;'));
assert.ok(superAdminServiceSource.includes('const ACCOUNT_PAGE_SIZE = 50;'));
assert.throws(() => assertProfileInput({ realName: '张三', studentNo: '20260001', dormBuildingId: '', floorNo: 2, dormRoomId: 'room-201' }), (error) => error.message === '请选择宿舍楼');
assert.throws(() => assertProfileInput({ realName: '张三', studentNo: '20260001', dormBuildingId: 'building-1', floorNo: null, dormRoomId: 'room-201' }), (error) => error.message === '请选择楼层');
assert.throws(() => assertProfileInput({ realName: '张三', studentNo: '20260001', dormBuildingId: 'building-1', floorNo: 2, dormRoomId: null }), (error) => error.message === '请选择门牌号');
assert.strictEqual(shanghaiMonday(new Date('2026-07-20T08:00:00+08:00')).toISOString(), '2026-07-19T16:00:00.000Z');
assert.ok(/^2026-W\d{2}$/.test(isoWeekKey(new Date('2026-07-19T16:00:00.000Z'))));
console.log('phase 4 tests passed');
