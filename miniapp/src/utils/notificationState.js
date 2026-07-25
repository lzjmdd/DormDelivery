export const NOTIFICATION_STATE_CHANGED = 'notification-state-changed';

export function emitNotificationStateChanged(detail = {}) {
  uni.$emit(NOTIFICATION_STATE_CHANGED, detail);
}

export function applyProfileNotificationState(store, profile) {
  if (!profile) return null;
  store.profile = profile;
  uni.setStorageSync('cloudProfile', profile);
  return profile;
}

export function applyOptimisticUnreadClear(profile, detail = {}) {
  if (!profile) return null;
  const next = { ...profile };
  let changed = false;
  const decrease = (field) => {
    next[field] = Math.max(0, Number(next[field] || 0) - 1);
    changed = true;
  };
  if (detail.publishedOrderStatusRead === true) decrease('unreadPublishedOrderCount');
  if (detail.publishedChatRead === true) decrease('unreadPublishedChatCount');
  if (detail.receivedChatRead === true) decrease('unreadReceivedChatCount');
  if (detail.contributionRecordsRead === true) {
    next.contributionRecordsUnread = false;
    changed = true;
  }
  return changed ? next : profile;
}
