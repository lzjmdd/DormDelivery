<template>
  <view class="page home-page">
    <view class="home-header">
      <view class="row">
        <view class="title-group">
          <view class="title">可接订单</view>
          <picker :range="orderTypeOptions" range-key="label" :value="selectedOrderTypeIndex" @change="pickOrderType">
            <view class="type-picker">{{ selectedOrderTypeLabel }}</view>
          </picker>
        </view>
        <button class="btn secondary compact profile-entry" @click="goProfile">
          个人中心
          <view v-if="hasProfileUnread" class="profile-dot"></view>
        </button>
      </view>
      <view class="filter-row">
        <text class="filter-label">楼层范围</text>
        <picker :range="floorFilterOptions" range-key="label" :value="selectedFilterIndex" :disabled="!profile?.dormBuildingId" @change="pickFloorFilter">
          <view class="filter-picker">{{ selectedFilterLabel }}</view>
        </picker>
      </view>
    </view>

    <scroll-view class="order-content" scroll-y refresher-enabled :refresher-triggered="refreshing" @refresherrefresh="refreshHome">
      <view v-if="orders.length === 0" class="empty">暂无可接订单</view>
      <view v-for="order in orders" :key="order.id" class="card" @click="detail(order.id)">
        <view class="row"><strong>{{ order.itemName }}</strong><text class="status">{{ order.floorNo }}层</text></view>
        <view class="muted">{{ orderTypeLabel(order.orderType) }}</view>
        <view v-if="order.pickupAddress" class="muted">{{ order.pickupAddress }}</view>
        <view class="muted">{{ formatDateTime(order.createdAt) }} · {{ formatDuration(order.timeLimitMinutes) }}</view>
      </view>
    </scroll-view>

    <view class="bottom-action">
      <button class="btn publish-button" @click="create">发布订单</button>
    </view>
  </view>
</template>

<script setup>
import { onHide, onShow, onUnload } from '@dcloudio/uni-app';
import { computed, reactive, ref, watch } from 'vue';
import { api } from '../../utils/request';
import { formatDateTime } from '../../utils/orderDisplay';
import { runPullDownRefresh } from '../../utils/pullDownRefresh';
import { useUserStore } from '../../stores/user';
import { syncRoleSurface } from '../../utils/roleNavigation';
import {
  NOTIFICATION_STATE_CHANGED,
  applyOptimisticUnreadClear,
  applyProfileNotificationState
} from '../../utils/notificationState';

const FILTER_MODES = Object.freeze({
  MY_FLOOR: 'MY_FLOOR',
  SPECIFIC_FLOOR: 'SPECIFIC_FLOOR',
  ALL_FLOORS: 'ALL_FLOORS'
});
const orderTypeOptions = Object.freeze([
  { value: 'DORM_PICKUP', label: '楼下代取' },
  { value: 'OTHER', label: '其它' }
]);

const orders = ref([]);
const store=useUserStore();
const profile = ref(null);
const buildingFloors = ref([]);
const refreshing = ref(false);
const hasUnreadAnnouncements = ref(false);
let autoRefreshTimer = null;
let autoRefreshRunning = false;
const filterState = reactive({
  filterMode: FILTER_MODES.MY_FLOOR,
  selectedFloorNo: null,
  orderType: 'DORM_PICKUP'
});
const floorFilterOptions = computed(() => [
  { mode: FILTER_MODES.MY_FLOOR, floorNo: null, label: '我的楼层' },
  ...buildingFloors.value.map((floorNo) => ({
    mode: FILTER_MODES.SPECIFIC_FLOOR,
    floorNo,
    label: `${floorNo} 层`
  })),
  { mode: FILTER_MODES.ALL_FLOORS, floorNo: null, label: '全部楼层' }
]);
const selectedFilterIndex = computed(() => {
  const index = floorFilterOptions.value.findIndex((option) => (
    option.mode === filterState.filterMode && option.floorNo === filterState.selectedFloorNo
  ));
  return index < 0 ? 0 : index;
});
const selectedFilterLabel = computed(() => floorFilterOptions.value[selectedFilterIndex.value]?.label || '我的楼层');
const selectedOrderTypeIndex = computed(() => {
  const index = orderTypeOptions.findIndex((option) => option.value === filterState.orderType);
  return index < 0 ? 0 : index;
});
const selectedOrderTypeLabel = computed(() => orderTypeOptions[selectedOrderTypeIndex.value]?.label || '楼下代取');
const hasProfileUnread = computed(() => (
  Number(profile.value?.unreadPublishedOrderCount || 0) > 0
  || Number(profile.value?.unreadPublishedChatCount || 0) > 0
  || Number(profile.value?.unreadReceivedChatCount || 0) > 0
  || profile.value?.contributionRecordsUnread === true
  || hasUnreadAnnouncements.value
));

watch(() => store.profile, (nextProfile) => {
  if (nextProfile) profile.value = nextProfile;
});

function handleNotificationStateChanged(detail = {}) {
  if (detail.profile) {
    profile.value = applyProfileNotificationState(store, detail.profile) || profile.value;
  } else {
    const nextProfile = applyOptimisticUnreadClear(profile.value, detail);
    if (nextProfile !== profile.value) {
      profile.value = applyProfileNotificationState(store, nextProfile) || profile.value;
    }
  }
  if (typeof detail.hasUnreadAnnouncements === 'boolean') {
    hasUnreadAnnouncements.value = detail.hasUnreadAnnouncements;
  }
}

uni.$on(NOTIFICATION_STATE_CHANGED, handleNotificationStateChanged);

onShow(async () => {
  stopAutoRefresh();
  const auth=await syncRoleSurface(store,'USER');if(!auth.allowed)return;
  profile.value=auth.profile;
  filterState.filterMode = FILTER_MODES.MY_FLOOR;
  filterState.selectedFloorNo = null;
  startAutoRefresh();
  try {
    await loadFilterContext();
    await loadUnreadSummary();
    await load();
  } catch {
    // The timer remains active and retries the complete home sync after 10 seconds.
  }
});

onHide(stopAutoRefresh);
onUnload(() => {
  stopAutoRefresh();
  uni.$off(NOTIFICATION_STATE_CHANGED, handleNotificationStateChanged);
});

async function loadFilterContext() {
  try {
    profile.value = await store.fetchMe();
    buildingFloors.value = profile.value.dormBuildingId
      ? await api.floors(profile.value.dormBuildingId)
      : [];
  } catch {
    profile.value = null;
    buildingFloors.value = [];
  }
}

async function loadUnreadSummary() {
  try {
    const summary = await api.announcementUnreadSummary();
    hasUnreadAnnouncements.value = summary.hasUnread === true;
  } catch {
    hasUnreadAnnouncements.value = false;
  }
}

function pickFloorFilter(event) {
  const option = floorFilterOptions.value[event.detail.value];
  if (!option) return;
  filterState.filterMode = option.mode;
  filterState.selectedFloorNo = option.floorNo;
  load();
}

function pickOrderType(event) {
  const option = orderTypeOptions[Number(event.detail.value)];
  if (!option) return;
  filterState.orderType = option.value;
  load();
}

function orderTypeLabel(value) {
  return value === 'OTHER' ? '其它' : '楼下代取';
}

function formatDuration(value) {
  const total = Math.max(0, Number(value || 0));
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  if (!hours) return `${minutes}分钟`;
  if (!minutes) return `${hours}小时`;
  return `${hours}小时${minutes}分钟`;
}

async function load() {
  const result = await api.availableOrders(filterState);
  orders.value = result.items;
}

async function silentRefreshHome() {
  if (refreshing.value || autoRefreshRunning) return;
  autoRefreshRunning = true;
  try {
    const result = await api.availableOrders({ ...filterState });
    orders.value = result.items;
  } catch {
    // Keep the current list and try again on the next interval.
  } finally {
    autoRefreshRunning = false;
  }
}

function startAutoRefresh() {
  stopAutoRefresh();
  autoRefreshTimer = setInterval(silentRefreshHome, 10000);
}

function stopAutoRefresh() {
  if (autoRefreshTimer !== null) {
    clearInterval(autoRefreshTimer);
    autoRefreshTimer = null;
  }
  autoRefreshRunning = false;
}

async function refreshHome() {
  if (refreshing.value) return;
  refreshing.value = true;
  await runPullDownRefresh(async () => {
    await loadFilterContext();
    await loadUnreadSummary();
    await load();
  }, () => { refreshing.value = false; });
}

function detail(id) { uni.navigateTo({ url: `/pages/order-detail-v2/index?id=${id}` }); }
function create() { uni.navigateTo({ url: '/pages/order-create-v2/index' }); }
function goProfile() { uni.navigateTo({ url: '/pages/profile/index' }); }
</script>

<style scoped>
.home-page {
  height: 100vh;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  padding-bottom: calc(20rpx + env(safe-area-inset-bottom));
}
.home-header { flex: 0 0 auto; }
.title { margin-bottom: 0; }
.title-group{display:flex;align-items:center;gap:12rpx;min-width:0}
.type-picker{height:44rpx;min-width:128rpx;padding:0 14rpx;border:1rpx solid #deebe7;border-radius:6px;background:#fff;color:#147a69;text-align:center;font-size:24rpx;line-height:42rpx;box-sizing:border-box}
.compact { width: auto; min-width: 170rpx; margin: 0; font-size: 26rpx; }
.profile-entry{position:relative}
.profile-dot{position:absolute;top:8rpx;right:10rpx;width:18rpx;height:18rpx;border-radius:50%;background:#e52d2d}
.filter-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 84rpx;
  padding: 0 20rpx;
  margin-bottom: 18rpx;
  border: 1rpx solid #deebe7;
  border-radius: 6px;
  background: #fff;
}
.filter-label { color: #52635e; font-size: 27rpx; }
.filter-picker { min-width: 180rpx; color: #147a69; text-align: right; font-size: 27rpx; }
.order-content { flex: 1; min-height: 0; box-sizing: border-box; padding-bottom: 156rpx; }
.empty { min-height: 100%; display: flex; align-items: center; justify-content: center; padding: 0; }
.bottom-action { flex: 0 0 auto; padding-top: 14rpx; background: #f3f7f6; }
.publish-button { margin: 0; }
</style>
