<template>
  <view class="page">
    <view class="title">{{ title }}</view>
    <view v-if="errorMessage" class="empty">{{ errorMessage }}</view>
    <view v-else-if="items.length === 0 && !loading" class="empty">暂无数据</view>
    <view v-for="item in items" :key="item.id" class="card order-card" @click="go(item)">
      <view class="row">
        <strong>{{ item.itemName }}</strong>
        <view class="order-status-area">
          <view v-if="item.publisherStatusUnread || item.chatUnread" class="unread-dot"></view>
          <text class="status">{{ getOrderStatusLabel(item) }}</text>
        </view>
      </view>
      <view class="muted">发布时间：{{ formatDateTime(item.createdAt) }}</view>
      <view v-if="item.overdue" class="muted">已超时</view>
    </view>
    <view v-if="loading" class="empty">加载中…</view>
    <view v-else-if="items.length && !hasMore" class="end">没有更多了</view>
  </view>
</template>

<script setup>
import { onHide, onReachBottom, onShow } from '@dcloudio/uni-app';
import { onBeforeUnmount, ref } from 'vue';
import { formatDateTime, getOrderStatusLabel } from '../utils/orderDisplay';
import {
  NOTIFICATION_STATE_CHANGED,
  emitNotificationStateChanged
} from '../utils/notificationState';
const props = defineProps({ title: String, loader: Function });
const items = ref([]);
const page = ref(0);
const hasMore = ref(true);
const loading = ref(false);
const silentLoading = ref(false);
const errorMessage = ref('');
let visible = false;
async function load(reset = false, silent = false) {
  if (loading.value || silentLoading.value || (!reset && !hasMore.value)) return;
  const requestPage = reset ? 0 : page.value;
  if (silent) silentLoading.value = true;
  else loading.value = true;
  errorMessage.value = '';
  try {
    const result = await props.loader({ page: requestPage });
    const nextItems = result.items || result;
    if (reset) items.value = [...nextItems];
    else items.value.push(...nextItems);
    page.value = requestPage + 1;
    hasMore.value = result.hasMore === true;
  } catch (error) {
    errorMessage.value = typeof error?.code === 'string' && error?.message ? error.message : '加载失败，请稍后重试';
  } finally {
    loading.value = false;
    silentLoading.value = false;
  }
}
function go(item) {
  const value = String(item?.id || '').trim();
  if (!value) return uni.showToast({ title: '订单信息无效', icon: 'none' });
  if (item.publisherStatusUnread === true) {
    item.publisherStatusUnread = false;
    emitNotificationStateChanged({
      source: 'local-read',
      orderId: value,
      publishedOrderStatusRead: true
    });
  }
  uni.navigateTo({ url: `/pages/order-detail-v2/index?id=${encodeURIComponent(value)}` });
}
defineExpose({ refresh: () => load(true), silentRefresh: () => load(true, true) });
function handleNotificationStateChanged(detail = {}) {
  if (detail.orderId) {
    const item = items.value.find((candidate) => candidate.id === detail.orderId);
    if (item && detail.publishedOrderStatusRead === true) item.publisherStatusUnread = false;
    if (item && detail.publishedChatRead === true) item.chatUnread = false;
  }
}
uni.$on(NOTIFICATION_STATE_CHANGED, handleNotificationStateChanged);
onShow(() => { visible = true; load(true); });
onHide(() => { visible = false; });
onBeforeUnmount(() => uni.$off(NOTIFICATION_STATE_CHANGED, handleNotificationStateChanged));
onReachBottom(() => load());
</script>

<style scoped>
.end{text-align:center;color:#6a7d76;padding:24rpx}
.order-status-area{display:flex;align-items:center;gap:10rpx;flex-shrink:0}
.unread-dot{width:18rpx;height:18rpx;border-radius:50%;background:#e52d2d;flex-shrink:0}
</style>
