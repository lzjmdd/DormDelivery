<template>
  <view class="page" v-if="order">
    <view class="title">{{ order.itemName }}</view>
    <view class="card">
      <view class="row"><text>状态</text><text class="status" :class="{ done: order.status === 'COMPLETED', warning: order.status === 'DELIVERING' }">{{ getOrderStatusLabel(order) }}</text></view>
      <view>订单编号：{{ order.orderNo || '未记录' }}</view>
      <view>订单类型：{{ orderTypeLabel }}</view>
      <view v-if="order.pickupAddress">取件：{{ order.pickupAddress }}</view>
      <view>送达：{{ order.publisherSnapshot?.fullRoomLabel }}</view>
      <view>发布者：{{ order.publisherSnapshot?.displayName }}</view>
      <view>发布时间：{{ formatDateTime(order.createdAt) }}</view><view>时限：{{ formatDuration(order.timeLimitMinutes) }}</view>
      <view v-if="order.remark">备注：{{ order.remark }}</view>
      <image v-for="fileId in order.imageFileIds" :key="fileId" class="order-image" :src="fileId" mode="aspectFill" @click="preview(fileId)" />
      <view v-if="order.attachmentFiles?.length" class="attachment-area">
        <view class="attachment-title">附件</view>
        <button v-for="attachment in order.attachmentFiles" :key="attachment.fileId" class="attachment-button" @click="openAttachment(attachment)">
          {{ attachment.name }}
        </button>
      </view>
      <view v-if="order.acceptedAt">接单时间：{{ formatDateTime(order.acceptedAt) }}</view><view v-if="order.completedAt">完成时间：{{ formatDateTime(order.completedAt) }}</view>
      <view v-if="showRewardInfo" class="reward-area">
        <view v-if="isReceiver && completionMessage" class="completion-message">{{ completionMessage }}</view>
        <view v-if="order.complaintDeadline">投诉截止时间：{{ formatDateTime(order.complaintDeadline) }}</view>
        <view>投诉状态：{{ complaintStatusLabel }}</view>
        <view v-if="isReceiver">贡献值状态：{{ rewardStatusLabel }}</view>
        <view v-if="isReceiver && order.rewardAmount !== null && order.rewardAmount !== undefined">贡献值数值：{{ order.rewardAmount }}</view>
      </view>
      <view v-if="order.overdue">已超时</view>
    </view>
    <navigator class="btn secondary action-link message-link" v-if="canChat" url="/pages/order-chat-v5/index" @click="markChatReadLocally">
      消息
      <view v-if="order.chatUnread" class="message-dot"></view>
    </navigator>
    <button class="btn" v-if="canAccept" @click="accept">接取订单</button>
    <button class="btn" v-if="canComplete" @click="complete">完成配送</button>
    <button class="btn danger" v-if="canWithdraw" @click="expire">下架订单</button>
    <navigator class="btn complaint-action action-link" v-if="!viewOnly && order.canComplain" url="/pages/complaint-create/index">提交投诉</navigator>
  </view>
</template>

<script setup>
import { onHide, onLoad, onPullDownRefresh, onShow, onUnload } from '@dcloudio/uni-app';
import { computed, ref } from 'vue';
import { useUserStore } from '../../stores/user';
import { api } from '../../utils/request';
import { formatDateTime, getOrderStatusLabel } from '../../utils/orderDisplay';
import { runPullDownRefresh } from '../../utils/pullDownRefresh';
import { openCloudAttachment } from '../../utils/cloudStorage';
import { emitNotificationStateChanged } from '../../utils/notificationState';
const id = ref(null);
const order = ref(null);
const invalidNoticeShown = ref(false);
const viewOnly = ref(false);
const store = useUserStore();
let visible = false;
let globalRefreshRunning = false;
let detailRefreshTimer = null;
const canWithdraw = computed(() => !viewOnly.value && order.value?.status === 'WAITING' && !order.value.withdrawn && order.value.publisherId === store.profile?.id);
const canAccept = computed(() => !viewOnly.value && order.value?.status === 'WAITING' && !order.value.withdrawn && order.value.publisherId !== store.profile?.id);
const canComplete = computed(() => !viewOnly.value && order.value?.status === 'DELIVERING' && order.value.receiverId === store.profile?.id);
const canChat = computed(() => !viewOnly.value && order.value?.canChat === true);
const isReceiver = computed(() => Boolean(order.value?.receiverId) && order.value.receiverId === store.profile?.id);
const orderTypeLabel = computed(() => order.value?.orderType === 'OTHER' ? '其它' : '楼下代取');
const complaintStatusLabel = computed(() => ({ PENDING: '待审核', UPHELD: '投诉成立', DISMISSED: '投诉不成立' }[order.value?.complaintStatus] || '暂无投诉'));
const rewardStatusLabel = computed(() => ({ NONE: '暂无贡献值', FROZEN: '贡献值冻结中', GRANTED: '贡献值已发放', REJECTED: '贡献值已取消', CANCELED: '贡献值已取消' }[order.value?.rewardStatus] || '暂无贡献值'));
const completionMessage = computed(() => {
  if (order.value?.rewardStatus === 'CANCELED' && order.value?.complaintStatus === 'UPHELD') return '本次配送超时且投诉成立，已扣除贡献值';
  if (order.value?.rewardStatus === 'CANCELED') return '配送用时超过10分钟，本次贡献值奖励已取消';
  if (order.value?.rewardStatus === 'FROZEN') return '配送已完成，奖励处于投诉期冻结状态';
  return '';
});
const showRewardInfo = computed(() => order.value?.status === 'COMPLETED' || order.value?.rewardStatus && order.value.rewardStatus !== 'NONE');
onLoad((q) => {
  id.value = String(q.id || '').trim();
  viewOnly.value = q.viewOnly === '1';
  if (id.value) uni.setStorageSync('currentOrderDetailId', id.value);
});
onShow(async () => {
  visible = true;
  stopDetailSilentRefresh();
  if (!id.value) return;
  try {
    await load();
    const profile = await store.fetchMe();
    emitNotificationStateChanged({ profile });
  } finally {
    startDetailSilentRefresh();
  }
});
onHide(() => { visible = false; stopDetailSilentRefresh(); });
onUnload(() => {
  visible = false;
  stopDetailSilentRefresh();
});
onPullDownRefresh(() => runPullDownRefresh(async () => {
    if (id.value) {
      await load();
      const profile = await store.fetchMe();
      emitNotificationStateChanged({ profile });
    }
}));
async function load() {
  order.value = await api.orderDetail(id.value);
  const unavailable = order.value?.withdrawn || order.value?.status === 'EXPIRED';
  const viewingAsReceiver = order.value?.publisherId !== store.profile?.id;
  if (!viewOnly.value && unavailable && viewingAsReceiver && !invalidNoticeShown.value) {
    invalidNoticeShown.value = true;
    uni.showModal({ title: '提示', content: '订单已失效', showCancel: false });
  }
}
function markChatReadLocally() {
  if (order.value?.chatUnread !== true) return;
  const publishedChatRead = order.value.publisherId === store.profile?.id;
  order.value = { ...order.value, chatUnread: false };
  emitNotificationStateChanged({
    source: 'local-read',
    orderId: id.value,
    publishedChatRead,
    receivedChatRead: !publishedChatRead
  });
}
async function silentRefreshDetail() {
  if (!visible || !id.value || globalRefreshRunning) return;
  globalRefreshRunning = true;
  try {
    await load();
    if (order.value?.publisherId === store.profile?.id) {
      const profile = await store.fetchMe();
      emitNotificationStateChanged({ source: 'detail-read', profile });
    }
  } catch {
    // Keep the current detail and retry on the next global notification poll.
  } finally {
    globalRefreshRunning = false;
  }
}
function startDetailSilentRefresh() {
  stopDetailSilentRefresh();
  detailRefreshTimer = setInterval(silentRefreshDetail, 10000);
}
function stopDetailSilentRefresh() {
  if (detailRefreshTimer !== null) clearInterval(detailRefreshTimer);
  detailRefreshTimer = null;
}
async function accept() { try { await confirmThen('确认接单后请及时完成配送', () => api.acceptOrder(id.value)); await load(); } catch (error) { if (error?.message === 'cancelled') return; if (error?.code === 'ORDER_EXPIRED') invalidNoticeShown.value = true; await load(); } }
async function complete() { try { await confirmThen('确认物品已送达？', () => api.completeOrder(id.value)); await load(); } catch (error) { if (error?.message === 'cancelled') return; await load(); } }
async function expire() { try { await confirmThen('确认下架此订单？', () => api.expireOrder(id.value)); await load(); } catch (error) { if (error?.message === 'cancelled') return; if (error?.code === 'ORDER_EXPIRED') invalidNoticeShown.value = true; await load(); } }
function preview(fileId) { wx.previewImage({ current: fileId, urls: order.value.imageFileIds }); }
function formatDuration(value) {
  const total = Math.max(0, Number(value || 0));
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  if (!hours) return `${minutes}分钟`;
  if (!minutes) return `${hours}小时`;
  return `${hours}小时${minutes}分钟`;
}
async function openAttachment(attachment) {
  uni.showLoading({ title: '正在打开' });
  try {
    await openCloudAttachment(attachment);
    uni.hideLoading();
  } catch {
    uni.hideLoading();
    uni.showToast({ title: '附件打开失败，请稍后重试', icon: 'none' });
  }
}
function confirmThen(content, action) {
  return new Promise((resolve, reject) => uni.showModal({ title: '请确认', content, success: async ({ confirm }) => {
    if (!confirm) return reject(new Error('cancelled'));
    try { await action(); resolve(); } catch (error) { reject(error); }
  }}));
}
</script>

<style scoped>.order-image { width: 180rpx; height: 180rpx; margin: 16rpx 16rpx 0 0; border-radius: 6px; }.attachment-area{margin-top:14rpx}.attachment-title{font-weight:600}.attachment-button{width:100%;min-height:68rpx;line-height:1.4;margin-top:10rpx;padding:14rpx 18rpx;background:#edf5f2;color:#176b5d;text-align:left;font-size:25rpx;word-break:break-all}.attachment-button::after{border:0}.reward-area{margin-top:20rpx;padding-top:16rpx;border-top:1rpx solid #deebe7;line-height:1.9}.completion-message{color:#9a5a00;margin-bottom:8rpx}.action-link{height:88rpx;line-height:88rpx;text-align:center;box-sizing:border-box}.message-link{position:relative}.message-dot{position:absolute;top:12rpx;right:18rpx;width:18rpx;height:18rpx;border-radius:50%;background:#e52d2d}.complaint-action{background:#e52d2d;color:#fff}.complaint-action:active{background:#bd2020}</style>
