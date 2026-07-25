<template>
  <view class="page">
    <view class="title">个人中心</view>
    <view v-if="loading" class="empty">加载中…</view>
    <view v-else-if="errorMessage" class="empty">{{ errorMessage }}</view>
    <template v-else-if="me">
    <view class="card">
      <view class="profile-name">{{ me.realName }}</view>
      <view v-if="me.role === 'ADMIN'" class="admin-label">管理员</view>
      <view class="metrics">
        <view class="metric-item"><view class="muted">贡献值</view><view class="metric">{{ me.contributionScore }}</view></view>
        <view class="metric-item"><view class="muted">剩余发单</view><view><text class="metric">{{ me.postingQuota }}</text><text class="metric-unit">次</text></view></view>
      </view>
      <view class="dorm-label">{{ me.dormBuildingName }}·{{ me.floorNo }}层·{{ me.roomNo }}号</view>
    </view>
    <navigator class="btn profile-link" url="/pages/profile-edit/index">编辑资料</navigator>
    <template v-if="me.role !== 'SUPER_ADMIN'">
      <navigator class="btn secondary menu-button profile-link" url="/pages/my-published-orders/index">
        我的发单
        <view v-if="hasUnreadPublishedOrders" class="menu-dot"></view>
      </navigator>
      <navigator class="btn secondary menu-button profile-link" url="/pages/my-received-orders/index">
        我的接单
        <view v-if="hasUnreadReceivedOrders" class="menu-dot"></view>
      </navigator>
      <navigator class="btn secondary profile-link" url="/pages/my-complaints/index">我的投诉</navigator>
    </template>
    <navigator class="btn secondary menu-button profile-link" url="/pages/contribution-records/index">
      贡献值记录
      <view v-if="hasUnreadContributionRecords" class="menu-dot"></view>
    </navigator>
    <navigator class="btn secondary profile-link" url="/pages/quota-records/index">贡献值与发单次数</navigator>
    <navigator class="btn secondary menu-button profile-link" url="/pages/announcements/index">
      公告中心
      <view v-if="hasUnreadAnnouncements" class="menu-dot"></view>
    </navigator>
    <button v-if="me.role === 'ADMIN'" class="btn secondary" @click="enterAdmin">进入管理端</button>
    <button v-if="me.role === 'SUPER_ADMIN'" class="btn secondary" @click="enterSuper">进入超级管理端</button>
    <button class="btn danger" @click="logout">退出登录</button>
    </template>
  </view>
</template>

<script setup>
import { onHide, onShow, onUnload } from '@dcloudio/uni-app';
import { computed, ref, watch } from 'vue';
import { useUserStore } from '../../stores/user';
import { api } from '../../utils/request';
import { syncRoleSurface } from '../../utils/roleNavigation';
import { safeReLaunch } from '../../utils/navigation';
import {
  NOTIFICATION_STATE_CHANGED,
  applyOptimisticUnreadClear,
  applyProfileNotificationState
} from '../../utils/notificationState';
const store = useUserStore();
const me = ref(store.profile || null);
const loading = ref(false);
const errorMessage = ref('');
const refreshing = ref(false);
let profileRefreshTimer = null;
let profileSilentRefreshing = false;
const hasUnreadPublishedOrders = computed(() => (
  Number(me.value?.unreadPublishedOrderCount || 0) > 0
  || Number(me.value?.unreadPublishedChatCount || 0) > 0
));
const hasUnreadReceivedOrders = computed(() => Number(me.value?.unreadReceivedChatCount || 0) > 0);
const hasUnreadContributionRecords = computed(() => me.value?.contributionRecordsUnread === true);
const hasUnreadAnnouncements = ref(false);

function setProfile(profile) {
  me.value = applyProfileNotificationState(store, profile) || me.value;
}

watch(() => store.profile, (profile) => {
  if (profile) me.value = profile;
});

async function silentRefreshProfile() {
  if (refreshing.value || profileSilentRefreshing) return;
  profileSilentRefreshing = true;
  try {
    const [profile, announcementSummary] = await Promise.all([
      store.fetchMe(),
      api.announcementUnreadSummary()
    ]);
    setProfile(profile);
    hasUnreadAnnouncements.value = announcementSummary.hasUnread === true;
  } catch {
    // Keep current values and retry on the next interval.
  } finally {
    profileSilentRefreshing = false;
  }
}

function stopProfileSilentRefresh() {
  if (profileRefreshTimer !== null) clearInterval(profileRefreshTimer);
  profileRefreshTimer = null;
  profileSilentRefreshing = false;
}

function startProfileSilentRefresh() {
  stopProfileSilentRefresh();
  profileRefreshTimer = setInterval(silentRefreshProfile, 10000);
}

function handleNotificationStateChanged(detail = {}) {
  if (detail.profile) setProfile(detail.profile);
  else {
    const nextProfile = applyOptimisticUnreadClear(me.value, detail);
    if (nextProfile !== me.value) setProfile(nextProfile);
  }
  if (typeof detail.hasUnreadAnnouncements === 'boolean') {
    hasUnreadAnnouncements.value = detail.hasUnreadAnnouncements;
  }
}

uni.$on(NOTIFICATION_STATE_CHANGED, handleNotificationStateChanged);

onShow(async () => {
  if (refreshing.value) return;
  stopProfileSilentRefresh();
  me.value = store.profile || me.value;
  loading.value = !me.value;
  errorMessage.value = '';
  refreshing.value = true;
  try {
    const auth=await syncRoleSurface(store,'USER');
    if(!auth.allowed)return;
    setProfile(auth.profile);
    const announcementSummary = await api.announcementUnreadSummary();
    hasUnreadAnnouncements.value = announcementSummary.hasUnread === true;
  }
  catch (error) {
    if (!me.value) errorMessage.value = typeof error?.code === 'string' && error?.message ? error.message : '个人信息加载失败，请稍后重试';
  } finally {
    loading.value = false;
    refreshing.value = false;
    startProfileSilentRefresh();
  }
});
onHide(stopProfileSilentRefresh);
onUnload(() => {
  stopProfileSilentRefresh();
  uni.$off(NOTIFICATION_STATE_CHANGED, handleNotificationStateChanged);
});
function enterAdmin() { safeReLaunch('/pages-admin/profile/index'); }
function enterSuper() { safeReLaunch('/pages-super/dashboard/index'); }
function logout() {
  uni.showModal({
    title: '退出登录',
    content: '确认退出当前账号？',
    success: ({ confirm }) => { if (confirm) store.logout(); }
  });
}
</script>

<style scoped>
.profile-name { font-size: 32rpx; font-weight: 600; }
.metrics { display: flex; gap: 96rpx; margin: 28rpx 0 20rpx; }
.metric-item { min-width: 120rpx; }
.metric-unit { margin-left: 6rpx; color: #6a7d76; font-size: 24rpx; }
.dorm-label { color: #6a7d76; font-size: 26rpx; }
.admin-label{display:inline-block;margin-top:10rpx;padding:4rpx 12rpx;border-radius:6rpx;background:#e2f3ed;color:#0e6658;font-size:22rpx}
.profile-link{height:88rpx;line-height:88rpx;text-align:center;box-sizing:border-box}
.menu-button{position:relative}
.menu-dot{position:absolute;top:14rpx;right:18rpx;width:18rpx;height:18rpx;border-radius:50%;background:#e52d2d}
</style>
