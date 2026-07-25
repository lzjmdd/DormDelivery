<template>
  <view class="chat-page">
    <scroll-view
      class="message-list"
      :style="messageListStyle"
      scroll-y
      :scroll-into-view="scrollTarget"
      :scroll-with-animation="true"
      @scrolltoupper="loadOlder"
    >
      <view v-if="hasMore && messages.length" class="history-tip">下拉查看更多消息</view>
      <view v-if="!messages.length && !loading" class="empty-chat">暂无消息</view>
      <view
        v-for="message in messages"
        :id="`message-${message.id}`"
        :key="message.id"
        class="message-row"
        :class="{ mine: message.isMine }"
      >
        <view class="message-bubble" :class="{ mine: message.isMine, 'image-message': message.type === 'IMAGE' }">
          <text v-if="message.type === 'TEXT'" class="message-text">{{ message.text }}</text>
          <image
            v-else
            class="message-image"
            :src="message.imageFileId"
            mode="widthFix"
            @click="previewImage(message.imageFileId)"
          />
        </view>
      </view>
      <view id="message-bottom" class="message-bottom"></view>
    </scroll-view>

    <view class="composer" :style="composerStyle">
      <button class="image-button" :disabled="sending" @click="chooseAndSendImage">图片</button>
      <textarea
        v-model="text"
        class="message-input"
        :style="messageInputStyle"
        :disabled="sending"
        maxlength="500"
        confirm-type="return"
        :show-confirm-bar="false"
        :adjust-position="false"
        placeholder="输入消息"
        @focus="scrollToBottom"
        @linechange="handleLineChange"
        @keydown="handleKeydown"
      />
      <button
        class="send-button"
        :disabled="sending || !text.trim()"
        @click="handleSendTap"
        @longpress="insertNewline"
      >发送</button>
    </view>
  </view>
</template>

<script setup>
import { onHide, onLoad, onShow, onUnload } from '@dcloudio/uni-app';
import { computed, nextTick, ref } from 'vue';
import { api } from '../../utils/request';
import { uploadCloudFile } from '../../utils/cloudStorage';
import { useUserStore } from '../../stores/user';
import { emitNotificationStateChanged } from '../../utils/notificationState';

const store = useUserStore();
const orderId = ref('');
const messages = ref([]);
const text = ref('');
const page = ref(0);
const hasMore = ref(false);
const loading = ref(false);
const sending = ref(false);
const scrollTarget = ref('');
const keyboardHeight = ref(0);
const inputLineCount = ref(1);
const visibleLineCount = computed(() => Math.min(5, Math.max(1, inputLineCount.value)));
const composerHeightPx = ref(48);
const composerStyle = computed(() => `bottom:${keyboardHeight.value}px`);
const messageListStyle = computed(() => `bottom:${composerHeightPx.value + keyboardHeight.value}px`);
const messageInputStyle = computed(() => `height:${72 + (visibleLineCount.value - 1) * 42}rpx`);
let pollingTimer = null;
let keyboardListener = null;
let longPressTriggered = false;
let profileSyncRunning = false;

async function syncUnreadProfile() {
  if (profileSyncRunning) return;
  profileSyncRunning = true;
  try {
    const profile = await store.fetchMe();
    emitNotificationStateChanged({ profile });
  } finally {
    profileSyncRunning = false;
  }
}

function clientMessageId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

function sortMessages(items) {
  return items.sort((left, right) => new Date(left.createdAt) - new Date(right.createdAt));
}

function mergeMessages(items) {
  const merged = new Map(messages.value.map((item) => [item.id, item]));
  for (const item of items) merged.set(item.id, item);
  messages.value = sortMessages([...merged.values()]);
}

async function scrollToBottom() {
  await nextTick();
  scrollTarget.value = '';
  await nextTick();
  scrollTarget.value = 'message-bottom';
}

async function loadLatest(scroll = false) {
  if (!orderId.value || loading.value) return;
  loading.value = true;
  try {
    const knownIds = new Set(messages.value.map((item) => item.id));
    const result = await api.chatMessages({ orderId: orderId.value, page: 0 });
    const hasNewIncomingMessage = (result.items || []).some(
      (item) => item.isMine !== true && !knownIds.has(item.id)
    );
    mergeMessages(result.items || []);
    page.value = Math.max(page.value, 1);
    hasMore.value = result.hasMore === true;
    if (scroll) await scrollToBottom();
    if (scroll || hasNewIncomingMessage) await syncUnreadProfile();
  } finally {
    loading.value = false;
  }
}

async function loadOlder() {
  if (!orderId.value || loading.value || !hasMore.value) return;
  loading.value = true;
  try {
    const result = await api.chatMessages({ orderId: orderId.value, page: page.value });
    mergeMessages(result.items || []);
    page.value += 1;
    hasMore.value = result.hasMore === true;
  } finally {
    loading.value = false;
  }
}

async function sendText() {
  const value = text.value;
  if (!value.trim() || sending.value) return;
  sending.value = true;
  try {
    const message = await api.sendChatMessage({
      orderId: orderId.value,
      type: 'TEXT',
      text: value,
      clientMessageId: clientMessageId()
    });
    text.value = '';
    inputLineCount.value = 1;
    mergeMessages([message]);
    await scrollToBottom();
  } finally {
    sending.value = false;
  }
}

function handleLineChange(event) {
  inputLineCount.value = Math.min(5, Math.max(1, Number(event?.detail?.lineCount || 1)));
  measureComposer();
}

function handleKeydown(event) {
  const key = event?.key || event?.detail?.key;
  const shiftKey = event?.shiftKey === true || event?.detail?.shiftKey === true;
  if (key === 'Enter' && !shiftKey) {
    event?.preventDefault?.();
    sendText();
  }
}

function insertNewline() {
  if (sending.value || text.value.length >= 500) return;
  longPressTriggered = true;
  text.value += '\n';
  inputLineCount.value = Math.min(5, inputLineCount.value + 1);
  measureComposer();
}

function handleSendTap() {
  if (longPressTriggered) {
    longPressTriggered = false;
    return;
  }
  sendText();
}

async function measureComposer() {
  await nextTick();
  uni.createSelectorQuery().select('.composer').boundingClientRect((rect) => {
    if (rect?.height) composerHeightPx.value = rect.height;
  }).exec();
}

async function chooseAndSendImage() {
  if (sending.value) return;
  let localPaths = [];
  try {
    const result = await uni.chooseImage({ count: 6, sizeType: ['compressed'] });
    localPaths = Array.isArray(result.tempFilePaths) ? result.tempFilePaths.filter(Boolean) : [];
  } catch (error) {
    const cancelled = String(error?.errMsg || error?.message || '').toLowerCase().includes('cancel');
    if (!cancelled) uni.showToast({ title: '图片选择失败，请重试', icon: 'none' });
    return;
  }
  if (!localPaths.length) return;

  sending.value = true;
  const pendingFileIds = [];
  try {
    for (const localPath of localPaths) {
      pendingFileIds.push((await uploadCloudFile(localPath, 'order-messages')).fileID);
    }
    const batchId = clientMessageId();
    for (let index = 0; index < pendingFileIds.length; index += 1) {
      const fileId = pendingFileIds[index];
      const message = await api.sendChatMessage({
        orderId: orderId.value,
        type: 'IMAGE',
        imageFileId: fileId,
        clientMessageId: `${batchId}-${index}`
      });
      mergeMessages([message]);
      pendingFileIds[index] = '';
    }
    await scrollToBottom();
  } catch (error) {
    const orphanFileIds = pendingFileIds.filter(Boolean);
    if (orphanFileIds.length) {
      try { await wx.cloud.deleteFile({ fileList: orphanFileIds }); } catch (_) {}
    }
    if (!error?.code) uni.showToast({ title: '图片发送失败，请稍后重试', icon: 'none' });
  } finally {
    sending.value = false;
  }
}

function previewImage(fileId) {
  wx.previewImage({ current: fileId, urls: [fileId] });
}

function startPolling() {
  stopPolling();
  pollingTimer = setInterval(() => loadLatest(false).catch(() => {}), 3000);
}

function stopPolling() {
  if (pollingTimer) clearInterval(pollingTimer);
  pollingTimer = null;
}

function startKeyboardListener() {
  if (typeof wx === 'undefined' || !wx.onKeyboardHeightChange || keyboardListener) return;
  keyboardListener = ({ height }) => {
    keyboardHeight.value = Math.max(0, Number(height || 0));
    if (keyboardHeight.value > 0) scrollToBottom();
  };
  wx.onKeyboardHeightChange(keyboardListener);
}

function stopKeyboardListener() {
  if (keyboardListener && typeof wx !== 'undefined' && wx.offKeyboardHeightChange) {
    wx.offKeyboardHeightChange(keyboardListener);
  }
  keyboardListener = null;
  keyboardHeight.value = 0;
}

function previousOrderId() {
  if (typeof getCurrentPages !== 'function') return '';
  const pages = getCurrentPages();
  const previous = pages.length > 1 ? pages[pages.length - 2] : null;
  return String(previous?.options?.id || previous?.$page?.options?.id || '').trim();
}

onLoad(async (options) => {
  orderId.value = String(options?.orderId || previousOrderId() || uni.getStorageSync('currentOrderDetailId') || '').trim();
  if (!orderId.value) {
    uni.showToast({ title: '订单信息无效', icon: 'none' });
    return;
  }
  await loadLatest(true);
});
onShow(() => {
  startPolling();
  startKeyboardListener();
  measureComposer();
});
onHide(() => {
  stopPolling();
  stopKeyboardListener();
});
onUnload(() => {
  stopPolling();
  stopKeyboardListener();
});
</script>

<style scoped>
.chat-page{position:fixed;top:0;right:0;bottom:0;left:0;background:#ededed;overflow:hidden;box-sizing:border-box}
.message-list{position:absolute;left:0;right:0;top:0;height:auto;padding:24rpx;box-sizing:border-box}
.history-tip,.empty-chat{text-align:center;color:#7b8783;font-size:24rpx;padding:18rpx}
.message-row{display:flex;align-items:flex-start;justify-content:flex-start;margin:18rpx 0}
.message-row.mine{justify-content:flex-end}
.message-bubble{display:inline-block;flex:none;width:auto;min-width:0;max-width:72%;padding:18rpx 22rpx;border-radius:8px;background:#fff;box-sizing:border-box;overflow:hidden}
.message-bubble.mine{background:#95ec69}
.message-bubble.image-message,.message-bubble.image-message.mine{padding:0;border-radius:0;background:transparent;overflow:visible}
.message-text{display:inline;font-size:30rpx;line-height:1.5;word-break:break-all;white-space:pre-wrap}
.message-image{display:block;width:320rpx;max-width:100%;border-radius:6px}
.message-bottom{height:2rpx}
.composer{position:absolute;left:0;right:0;display:flex;align-items:flex-end;gap:12rpx;min-height:92rpx;padding:10rpx 18rpx;background:#f7f7f7;border-top:1rpx solid #d9d9d9;box-sizing:border-box}
.image-button,.send-button{flex-shrink:0;height:72rpx;line-height:72rpx;margin:0;padding:0 20rpx;border-radius:6px;font-size:26rpx}
.image-button{background:#fff;color:#263632}
.send-button{background:#07c160;color:#fff}
.message-input{flex:1;min-width:0;min-height:72rpx;max-height:240rpx;padding:14rpx 18rpx;border-radius:6px;background:#fff;font-size:28rpx;line-height:42rpx;overflow-y:auto;box-sizing:border-box}
button::after{border:0}
</style>
