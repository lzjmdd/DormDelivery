const { assertActive, ROLES } = require('../common/permissions');
const { ok, fail } = require('../common/response');
const { nonNegativeInteger } = require('../common/pagination');

const DAY_MS = 24 * 60 * 60 * 1000;
const MONTH_MS = 30 * DAY_MS;
const PAGE_SIZE = 20;
const DATABASE_PAGE_SIZE = 100;
const MAX_SETTLEMENT_USERS = 500;
const MAX_SETTLEMENT_ORDERS = 1000;
const CONTRIBUTION_POLICY_VERSION = 2;
const CONTRIBUTION_MAX = 100;
const NORMAL_SERVICE_VALUE = 5;
const COMPLAINT_PENALTY = 25;
const STATE_DOCUMENT_ID = 'weekly-contribution-state';
const EPSILON = 0.000001;

function shanghaiMonday(reference = new Date()) {
  const shifted = new Date(reference.getTime() + 8 * 60 * 60 * 1000);
  const day = shifted.getUTCDay() || 7;
  shifted.setUTCHours(0, 0, 0, 0);
  shifted.setUTCDate(shifted.getUTCDate() - day + 1);
  return new Date(shifted.getTime() - 8 * 60 * 60 * 1000);
}

function isoWeekKey(periodEnd) {
  const local = new Date(periodEnd.getTime() + 8 * 60 * 60 * 1000);
  const date = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()));
  const day = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  const week = Math.ceil((((date - yearStart) / DAY_MS) + 1) / 7);
  return `${date.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

function validDate(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isFinite(date.getTime()) ? date : null;
}

function roundScore(value) {
  return Math.round((Number(value) || 0) * 1000000) / 1000000;
}

function clampScore(value) {
  return roundScore(Math.max(0, Math.min(CONTRIBUTION_MAX, Number(value) || 0)));
}

function normalizeBalance(value) {
  const rounded = roundScore(value);
  return Math.abs(rounded) <= EPSILON ? 0 : rounded;
}

function quotaForScore(value) {
  const score = clampScore(value);
  if (score < 20) return 0;
  if (score < 40) return 1;
  if (score < 50) return 2;
  if (score < 60) return 3;
  if (score < 70) return 4;
  if (score < 80) return 5;
  if (score < 90) return 6;
  return 7;
}

function emptyCounts() {
  return { G: 0, P: 0, L: 0, O: 0, U: 0 };
}

function isParticipantRole(user) {
  return user && [ROLES.USER, ROLES.ADMIN].includes(user.role);
}

function isFinalizedForPeriod(order, periodEnd) {
  const complaintStatus = order.complaintStatus || 'NONE';
  if (complaintStatus === 'PENDING') return false;
  if (complaintStatus === 'NONE') {
    const deadline = validDate(order.complaintDeadline);
    return Boolean(deadline && deadline <= periodEnd);
  }
  if (!['UPHELD', 'DISMISSED'].includes(complaintStatus)) return false;
  const reviewedAt = validDate(order.complaintReviewedAt)
    || validDate(order.rewardRejectedAt)
    || validDate(order.rewardGrantedAt)
    || validDate(order.updatedAt);
  return Boolean(reviewedAt && reviewedAt <= periodEnd);
}

function classifyFinalOrders(orders, userMap, periodEnd) {
  const counts = new Map();
  const finalizedOrders = [];
  for (const order of orders) {
    if (!isFinalizedForPeriod(order, periodEnd)) continue;
    const publisher = userMap.get(order.publisherId);
    const receiver = userMap.get(order.receiverId);
    if (!isParticipantRole(publisher) || !isParticipantRole(receiver)) {
      throw fail('WEEKLY_USER_MISSING', `订单 ${order.orderNo || order._id} 的参与用户不存在或角色无效`);
    }
    if (!counts.has(publisher._id)) counts.set(publisher._id, emptyCounts());
    if (!counts.has(receiver._id)) counts.set(receiver._id, emptyCounts());
    const publisherCounts = counts.get(publisher._id);
    const receiverCounts = counts.get(receiver._id);
    if ((order.complaintStatus || 'NONE') === 'UPHELD') {
      receiverCounts.U += 1;
    } else if (order.deliveryOverdue === true || order.overdue === true) {
      publisherCounts.L += 1;
      receiverCounts.O += 1;
    } else {
      publisherCounts.P += 1;
      receiverCounts.G += 1;
    }
    finalizedOrders.push(order);
  }
  return { counts, finalizedOrders };
}

function computeUserSettlement(user, counts = emptyCounts()) {
  const scoreBefore = clampScore(user.contributionScore ?? 60);
  const baseChange = NORMAL_SERVICE_VALUE * counts.G
    - NORMAL_SERVICE_VALUE * counts.P
    - NORMAL_SERVICE_VALUE * counts.L;
  const theoreticalScore = roundScore(scoreBefore + baseChange);
  const upperCapLoss = roundScore(Math.max(0, theoreticalScore - CONTRIBUTION_MAX));
  const lowerFloorShortfall = roundScore(Math.max(0, -theoreticalScore));
  const scoreAfterBase = clampScore(theoreticalScore);
  const complaintPenaltyActual = roundScore(Math.min(COMPLAINT_PENALTY * counts.U, scoreAfterBase));
  const scoreAfterPenalty = roundScore(scoreAfterBase - complaintPenaltyActual);
  const effectiveReceivedCount = counts.G + counts.O;
  const effectivePublishedCount = counts.P + counts.L;
  const normalCompensationEligible = user.accountStatus === 'ACTIVE'
    && user.profileCompleted === true
    && effectiveReceivedCount > 0
    && effectiveReceivedCount >= effectivePublishedCount
    && counts.O === 0
    && counts.U === 0
    && scoreAfterPenalty < CONTRIBUTION_MAX;
  return {
    userId: user._id,
    scoreBefore,
    counts: { ...counts },
    baseChange,
    theoreticalScore,
    upperCapLoss,
    lowerFloorShortfall,
    scoreAfterBase,
    complaintPenaltyActual,
    scoreAfterPenalty,
    effectiveReceivedCount,
    effectivePublishedCount,
    normalCompensationEligible,
    oldPostingQuota: Math.max(0, Number(user.postingQuota || 0)),
    compensationAmount: 0,
    staleCompensationAmount: 0,
    scoreAfter: scoreAfterPenalty,
    newPostingQuota: 0
  };
}

function allocationTotal(allocations) {
  return roundScore([...allocations.values()].reduce((sum, value) => sum + value, 0));
}

function allocateEqually(candidates, requestedAmount) {
  const allocations = new Map();
  let remaining = roundScore(Math.max(0, Number(requestedAmount) || 0));
  let active = candidates
    .map((item) => ({
      userId: item.userId,
      headroom: roundScore(Math.max(0, Number(item.headroom) || 0))
    }))
    .filter((item) => item.headroom > EPSILON)
    .sort((left, right) => String(left.userId).localeCompare(String(right.userId)));

  while (remaining > EPSILON && active.length) {
    const equalShare = remaining / active.length;
    const saturated = active.filter((item) => item.headroom <= equalShare + EPSILON);
    if (!saturated.length) {
      for (const item of active) allocations.set(item.userId, roundScore((allocations.get(item.userId) || 0) + equalShare));
      remaining = 0;
      break;
    }
    const saturatedIds = new Set(saturated.map((item) => item.userId));
    for (const item of saturated) {
      allocations.set(item.userId, roundScore((allocations.get(item.userId) || 0) + item.headroom));
      remaining = roundScore(remaining - item.headroom);
    }
    active = active.filter((item) => !saturatedIds.has(item.userId));
  }
  return { allocations, paid: allocationTotal(allocations), remaining: roundScore(Math.max(0, remaining)) };
}

function buildWeeklySettlementPlan({ users, orders, priorState = {}, periodEnd, weekKey }) {
  const participantUsers = users.filter(isParticipantRole);
  const userMap = new Map(participantUsers.map((user) => [user._id, user]));
  const { counts, finalizedOrders } = classifyFinalOrders(orders, userMap, periodEnd);
  const results = participantUsers.map((user) => computeUserSettlement(user, counts.get(user._id) || emptyCounts()));
  const resultMap = new Map(results.map((result) => [result.userId, result]));

  const totalOverdueOrders = results.reduce((sum, item) => sum + item.counts.O, 0);
  const totalUpperCapLoss = roundScore(results.reduce((sum, item) => sum + item.upperCapLoss, 0));
  const totalLowerFloorShortfall = roundScore(results.reduce((sum, item) => sum + item.lowerFloorShortfall, 0));
  const totalComplaintPenalty = roundScore(results.reduce((sum, item) => sum + item.complaintPenaltyActual, 0));
  const currentLoss = roundScore(NORMAL_SERVICE_VALUE * totalOverdueOrders + totalComplaintPenalty + totalUpperCapLoss);
  const priorBalance = roundScore(Number(priorState.compensationBalance || 0));
  const balanceBeforePayout = roundScore(priorBalance + currentLoss - totalLowerFloorShortfall);

  const normalCandidates = results
    .filter((item) => item.normalCompensationEligible)
    .map((item) => ({ userId: item.userId, headroom: CONTRIBUTION_MAX - item.scoreAfterPenalty }));
  const normalAllocation = allocateEqually(normalCandidates, Math.max(0, balanceBeforePayout));
  for (const [userId, amount] of normalAllocation.allocations) {
    const result = resultMap.get(userId);
    result.compensationAmount = amount;
  }

  let balanceAfterNormal = normalizeBalance(balanceBeforePayout - normalAllocation.paid);
  const positiveBalanceSince = validDate(priorState.positiveBalanceSince);
  const staleCompensationTriggered = balanceAfterNormal > EPSILON
    && priorBalance > EPSILON
    && positiveBalanceSince
    && periodEnd.getTime() - positiveBalanceSince.getTime() >= MONTH_MS;

  let staleAllocation = { allocations: new Map(), paid: 0, remaining: Math.max(0, balanceAfterNormal) };
  if (staleCompensationTriggered) {
    const allActiveCandidates = participantUsers
      .filter((user) => user.accountStatus === 'ACTIVE' && user.profileCompleted === true)
      .map((user) => {
        const result = resultMap.get(user._id);
        const scoreAfterNormal = result.scoreAfterPenalty + result.compensationAmount;
        return { userId: user._id, headroom: CONTRIBUTION_MAX - scoreAfterNormal };
      });
    staleAllocation = allocateEqually(allActiveCandidates, balanceAfterNormal);
    for (const [userId, amount] of staleAllocation.allocations) {
      const result = resultMap.get(userId);
      result.staleCompensationAmount = amount;
    }
    balanceAfterNormal = normalizeBalance(balanceAfterNormal - staleAllocation.paid);
  }

  for (const user of participantUsers) {
    const result = resultMap.get(user._id);
    result.scoreAfter = clampScore(result.scoreAfterPenalty + result.compensationAmount + result.staleCompensationAmount);
    result.newPostingQuota = user.accountStatus === 'ACTIVE' ? quotaForScore(result.scoreAfter) : 0;
  }

  const compensationBalance = normalizeBalance(balanceAfterNormal);
  let nextPositiveBalanceSince = null;
  if (compensationBalance > EPSILON) {
    nextPositiveBalanceSince = priorBalance > EPSILON && positiveBalanceSince
      ? positiveBalanceSince
      : periodEnd;
  }

  return {
    weekKey,
    finalizedOrders,
    userResults: results,
    totalOverdueOrders,
    totalUpperCapLoss,
    totalLowerFloorShortfall,
    totalComplaintPenalty,
    currentLoss,
    priorBalance,
    balanceBeforePayout,
    normalCompensationPaid: normalAllocation.paid,
    staleCompensationPaid: staleAllocation.paid,
    staleCompensationTriggered,
    compensationBalance,
    positiveBalanceSince: nextPositiveBalanceSince
  };
}

async function readAll(baseQuery, maximum, description) {
  const items = [];
  for (let offset = 0; ; offset += DATABASE_PAGE_SIZE) {
    const result = await baseQuery.skip(offset).limit(DATABASE_PAGE_SIZE).get();
    if (offset >= maximum && result.data.length) {
      throw fail('WEEKLY_BATCH_TOO_LARGE', `${description}超过单次结算上限，请联系管理员`);
    }
    items.push(...result.data);
    if (result.data.length < DATABASE_PAGE_SIZE) return items;
  }
}

async function loadState(tx) {
  const result = await tx.collection('systemRules').where({ _id: STATE_DOCUMENT_ID }).limit(1).get();
  return result.data[0] || {
    compensationBalance: 0,
    positiveBalanceSince: null,
    modelVersion: CONTRIBUTION_POLICY_VERSION
  };
}

function orderSettlementUpdates(order, now, weekKey) {
  const complaintStatus = order.complaintStatus || 'NONE';
  const overdue = order.deliveryOverdue === true || order.overdue === true;
  const rewardStatus = complaintStatus === 'UPHELD' ? 'REJECTED' : (overdue ? 'CANCELED' : 'GRANTED');
  const updates = {
    weeklyContributionStatus: 'SETTLED',
    contributionSettledAt: now,
    contributionSettlementWeekKey: weekKey,
    contributionSettlementOutcome: complaintStatus === 'UPHELD' ? 'COMPLAINT_UPHELD' : (overdue ? 'OVERDUE' : 'NORMAL'),
    rewardStatus,
    rewardAmount: NORMAL_SERVICE_VALUE,
    updatedAt: now,
    version: (order.version || 0) + 1
  };
  if (rewardStatus === 'GRANTED') updates.rewardGrantedAt = now;
  if (rewardStatus === 'REJECTED') updates.rewardRejectedAt = now;
  if (rewardStatus === 'CANCELED') updates.rewardCanceledAt = order.rewardCanceledAt || now;
  return updates;
}

async function settleWeek(db, options = {}) {
  const now = options.now || new Date();
  const periodEnd = options.periodEnd || shanghaiMonday(now);
  const periodStart = new Date(periodEnd.getTime() - 7 * DAY_MS);
  const weekKey = options.weekKey || isoWeekKey(periodEnd);
  const systemIdempotencyKey = `WEEKLY_CONTRIBUTION_SYSTEM:${weekKey}`;

  return db.runTransaction(async (tx) => {
    const previous = await tx.collection('weeklyQuotaRecords').where({ idempotencyKey: systemIdempotencyKey }).limit(1).get();
    if (previous.data[0]) {
      return {
        settled: false,
        reason: 'ALREADY_SETTLED',
        weekKey,
        scanned: 0,
        usersSettled: 0,
        ordersSettled: 0
      };
    }

    const _ = db.command;
    const users = await readAll(
      tx.collection('users').orderBy('_id', 'asc'),
      MAX_SETTLEMENT_USERS,
      '参与用户数量'
    );
    const orders = await readAll(
      tx.collection('orders').where({
        contributionPolicyVersion: CONTRIBUTION_POLICY_VERSION,
        status: 'COMPLETED',
        weeklyContributionStatus: 'PENDING',
        completedAt: _.lt(periodEnd)
      }).orderBy('completedAt', 'asc'),
      MAX_SETTLEMENT_ORDERS,
      '待结算订单数量'
    );
    const priorState = await loadState(tx);
    const plan = buildWeeklySettlementPlan({ users, orders, priorState, periodEnd, weekKey });

    for (const result of plan.userResults) {
      const user = users.find((item) => item._id === result.userId);
      await tx.collection('users').doc(result.userId).update({ data: {
        contributionScore: result.scoreAfter,
        postingQuota: result.newPostingQuota,
        updatedAt: now
      } });

      const contributionChange = roundScore(result.scoreAfter - result.scoreBefore);
      if (Math.abs(contributionChange) > EPSILON) {
        await tx.collection('contributionRecords').add({ data: {
          idempotencyKey: `WEEKLY_CONTRIBUTION:${result.userId}:${weekKey}`,
          userId: result.userId,
          openid: user?.openid || null,
          changeType: 'WEEKLY_SETTLEMENT',
          changeAmount: contributionChange,
          beforeValue: result.scoreBefore,
          afterValue: result.scoreAfter,
          baseChange: result.baseChange,
          complaintPenaltyActual: result.complaintPenaltyActual,
          compensationAmount: roundScore(result.compensationAmount + result.staleCompensationAmount),
          weekKey,
          description: '每周互助贡献值结算',
          createdAt: now
        } });
      }

      if (result.oldPostingQuota !== result.newPostingQuota) {
        await tx.collection('quotaRecords').add({ data: {
          idempotencyKey: `WEEKLY_QUOTA_RESET:${result.userId}:${weekKey}`,
          userId: result.userId,
          openid: user?.openid || null,
          changeType: 'WEEKLY_QUOTA_RESET',
          changeAmount: result.newPostingQuota - result.oldPostingQuota,
          beforeValue: result.oldPostingQuota,
          afterValue: result.newPostingQuota,
          weekKey,
          createdAt: now
        } });
      }

      await tx.collection('weeklyQuotaRecords').add({ data: {
        idempotencyKey: `WEEKLY_CONTRIBUTION:${result.userId}:${weekKey}`,
        recordType: 'USER_SETTLEMENT',
        settlementModelVersion: CONTRIBUTION_POLICY_VERSION,
        userId: result.userId,
        weekKey,
        periodStart,
        periodEnd,
        scoreBefore: result.scoreBefore,
        counts: result.counts,
        baseChange: result.baseChange,
        scoreAfterBase: result.scoreAfterBase,
        upperCapLoss: result.upperCapLoss,
        lowerFloorShortfall: result.lowerFloorShortfall,
        complaintPenaltyActual: result.complaintPenaltyActual,
        compensationAmount: result.compensationAmount,
        staleCompensationAmount: result.staleCompensationAmount,
        scoreAfter: result.scoreAfter,
        oldPostingQuota: result.oldPostingQuota,
        discardedPostingQuota: result.oldPostingQuota,
        newPostingQuota: result.newPostingQuota,
        createdAt: now
      } });
    }

    for (const order of plan.finalizedOrders) {
      await tx.collection('orders').doc(order._id).update({
        data: orderSettlementUpdates(order, now, weekKey)
      });
    }

    await tx.collection('systemRules').doc(STATE_DOCUMENT_ID).set({ data: {
      stateKey: 'WEEKLY_CONTRIBUTION',
      modelVersion: CONTRIBUTION_POLICY_VERSION,
      compensationBalance: plan.compensationBalance,
      positiveBalanceSince: plan.positiveBalanceSince,
      lastSettledWeekKey: weekKey,
      lastSettledAt: now,
      updatedAt: now
    } });

    await tx.collection('weeklyQuotaRecords').add({ data: {
      idempotencyKey: systemIdempotencyKey,
      recordType: 'SYSTEM_SUMMARY',
      settlementModelVersion: CONTRIBUTION_POLICY_VERSION,
      userId: 'SYSTEM',
      weekKey,
      periodStart,
      periodEnd,
      usersSettled: plan.userResults.length,
      ordersSettled: plan.finalizedOrders.length,
      totalOverdueOrders: plan.totalOverdueOrders,
      totalUpperCapLoss: plan.totalUpperCapLoss,
      totalLowerFloorShortfall: plan.totalLowerFloorShortfall,
      totalComplaintPenalty: plan.totalComplaintPenalty,
      currentLoss: plan.currentLoss,
      priorCompensationBalance: plan.priorBalance,
      balanceBeforePayout: plan.balanceBeforePayout,
      normalCompensationPaid: plan.normalCompensationPaid,
      staleCompensationPaid: plan.staleCompensationPaid,
      staleCompensationTriggered: plan.staleCompensationTriggered,
      compensationBalance: plan.compensationBalance,
      positiveBalanceSince: plan.positiveBalanceSince,
      createdAt: now
    } });

    await tx.collection('operationLogs').add({ data: {
      operatorId: 'SYSTEM',
      operatorRole: 'SYSTEM',
      targetType: 'WEEKLY_CONTRIBUTION',
      targetId: weekKey,
      action: 'WEEKLY_CONTRIBUTION_SETTLEMENT',
      detail: `完成每周贡献值与发单次数结算：${plan.userResults.length}名用户，${plan.finalizedOrders.length}个订单`,
      createdAt: now
    } });

    return {
      settled: true,
      reason: 'SETTLED',
      weekKey,
      scanned: users.length,
      usersSettled: plan.userResults.length,
      ordersSettled: plan.finalizedOrders.length,
      currentLoss: plan.currentLoss,
      compensationPaid: roundScore(plan.normalCompensationPaid + plan.staleCompensationPaid),
      compensationBalance: plan.compensationBalance,
      staleCompensationTriggered: plan.staleCompensationTriggered
    };
  });
}

async function settleBatch(db, options = {}) {
  const result = await settleWeek(db, options);
  return {
    scanned: result.scanned || 0,
    settled: result.settled ? result.usersSettled : 0,
    skipped: result.settled ? 0 : 1,
    failed: 0,
    nextOffset: 0,
    hasMore: false,
    errors: [],
    ...result
  };
}

async function recordList({ db, openid, data }) {
  const found = await db.collection('users').where({ openid }).limit(1).get();
  const user = assertActive(found.data[0]);
  const page = nonNegativeInteger(data?.page);
  const result = await db.collection('weeklyQuotaRecords').where({ userId: user._id })
    .orderBy('periodEnd', 'desc')
    .skip(page * PAGE_SIZE)
    .limit(PAGE_SIZE)
    .get();
  return ok({
    items: result.data.map((item) => ({ ...item, id: item._id })),
    page,
    hasMore: result.data.length === PAGE_SIZE
  });
}

module.exports = {
  CONTRIBUTION_POLICY_VERSION,
  NORMAL_SERVICE_VALUE,
  shanghaiMonday,
  isoWeekKey,
  quotaForScore,
  computeUserSettlement,
  allocateEqually,
  buildWeeklySettlementPlan,
  settleWeek,
  settleBatch,
  recordList
};
