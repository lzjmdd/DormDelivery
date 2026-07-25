<template>
  <view class="page">
    <view class="title">发布订单</view>
    <view class="card">
      <view class="field-label">订单类型</view>
      <picker :range="typeOptions" range-key="label" :value="selectedTypeIndex" @change="selectType">
        <view class="input picker-value">{{ selectedTypeLabel }}</view>
      </picker>

      <view class="field-label">物品信息</view>
      <input v-model="form.itemName" class="input" placeholder="请输入物品信息" />

      <view class="field-label">备注</view>
      <textarea v-model="form.remark" class="input remark-input" placeholder="请输入备注" />

      <view class="field-label">图片</view>
      <button class="btn secondary" :disabled="submitting || localImages.length >= 6" @click="chooseImages">选择图片</button>
      <view class="images">
        <view v-for="(path, index) in localImages" :key="path" class="image-wrap">
          <image :src="path" mode="aspectFill" @click="preview(path)" />
          <view class="remove-image" @click.stop="removeImage(index)">×</view>
        </view>
      </view>

      <template v-if="isOtherOrder">
        <view class="field-label">附件</view>
        <button class="btn secondary" :disabled="submitting" @click="chooseAttachments">选择附件</button>
        <view class="attachment-list">
          <view v-for="(file, index) in localAttachments" :key="file.key" class="attachment-row">
            <view class="attachment-main">
              <text class="attachment-name">{{ file.name }}</text>
              <text class="attachment-size">{{ formatFileSize(file.size) }}</text>
            </view>
            <button class="remove-attachment" @click="removeAttachment(index)">×</button>
          </view>
        </view>

        <view class="field-label">配送时限</view>
        <view class="time-picker-row">
          <view class="time-value-group">
            <picker class="time-picker" :range="hourLabels" :value="selectedHourIndex" @change="selectHour">
              <view class="input picker-value">{{ hourLabels[selectedHourIndex] }}</view>
            </picker>
            <text class="time-unit">小时</text>
          </view>
          <view class="time-value-group">
            <picker class="time-picker" :range="availableMinuteLabels" :value="selectedMinuteIndex" @change="selectMinute">
              <view class="input picker-value">{{ availableMinuteLabels[selectedMinuteIndex] }}</view>
            </picker>
            <text class="time-unit">分钟</text>
          </view>
        </view>
      </template>

      <button class="btn" :loading="submitting" :disabled="submitting" @click="submit">发布</button>
    </view>
  </view>
</template>

<script setup>
import { computed, reactive, ref } from 'vue';
import { uploadCloudFile } from '../../utils/cloudStorage';

const MAX_FILES = 6;
const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
const ALLOWED_ATTACHMENT_EXTENSIONS = new Set(['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx']);
const typeOptions = Object.freeze([
  { value: 'DORM_PICKUP', label: '楼下代取' },
  { value: 'OTHER', label: '其它' }
]);
const hourValues = Object.freeze(Array.from({ length: 13 }, (_, index) => index));
const minuteValues = Object.freeze([0, 15, 30, 45]);
const hourLabels = Object.freeze(hourValues.map(String));

const form = reactive({
  itemName: '',
  remark: '',
  orderType: 'DORM_PICKUP',
  clientRequestId: ''
});
const localImages = ref([]);
const localAttachments = ref([]);
const selectedHourIndex = ref(1);
const selectedMinuteIndex = ref(0);
const submitting = ref(false);

const selectedTypeIndex = computed(() => Math.max(0, typeOptions.findIndex((option) => option.value === form.orderType)));
const selectedTypeLabel = computed(() => typeOptions[selectedTypeIndex.value]?.label || '楼下代取');
const isOtherOrder = computed(() => form.orderType === 'OTHER');
const availableMinuteValues = computed(() => {
  const hours = hourValues[selectedHourIndex.value];
  if (hours === 0) return [15, 30, 45];
  if (hours === 12) return [0];
  return minuteValues;
});
const availableMinuteLabels = computed(() => availableMinuteValues.value.map(String));

function selectType(event) {
  const option = typeOptions[Number(event.detail.value)];
  if (!option) return;
  form.orderType = option.value;
  if (option.value !== 'OTHER') localAttachments.value = [];
}

function selectHour(event) {
  const previousMinute = availableMinuteValues.value[selectedMinuteIndex.value];
  selectedHourIndex.value = Number(event.detail.value);
  const nextIndex = availableMinuteValues.value.indexOf(previousMinute);
  selectedMinuteIndex.value = nextIndex >= 0 ? nextIndex : 0;
}

function selectMinute(event) {
  selectedMinuteIndex.value = Number(event.detail.value);
}

async function chooseImages() {
  try {
    const result = await uni.chooseImage({
      count: MAX_FILES - localImages.value.length,
      sizeType: ['compressed']
    });
    for (const path of result.tempFilePaths || []) {
      if (!localImages.value.includes(path)) localImages.value.push(path);
    }
  } catch (error) {
    if (!String(error?.errMsg || error?.message || '').toLowerCase().includes('cancel')) {
      uni.showToast({ title: '图片选择失败，请重试', icon: 'none' });
    }
  }
}

function chooseMessageFiles(count) {
  return new Promise((resolve, reject) => {
    wx.chooseMessageFile({
      count,
      type: 'file',
      success: resolve,
      fail: reject
    });
  });
}

function extensionOf(name) {
  const parts = String(name || '').toLowerCase().split('.');
  return parts.length > 1 ? parts.pop() : '';
}

async function chooseAttachments() {
  if (submitting.value) return;
  if (localAttachments.value.length >= MAX_FILES) {
    uni.showToast({ title: '附件数最多为6', icon: 'none' });
    return;
  }
  try {
    const result = await chooseMessageFiles(MAX_FILES - localAttachments.value.length);
    let rejected = false;
    for (const file of result.tempFiles || []) {
      const name = String(file.name || '').trim();
      const size = Number(file.size || 0);
      const extension = extensionOf(name);
      const duplicate = localAttachments.value.some((item) => item.name === name && item.size === size);
      if (duplicate) continue;
      if (!ALLOWED_ATTACHMENT_EXTENSIONS.has(extension) || size <= 0 || size > MAX_ATTACHMENT_BYTES) {
        rejected = true;
        continue;
      }
      localAttachments.value.push({
        key: `${name}:${size}`,
        path: file.path,
        name,
        size,
        extension
      });
    }
    if (rejected) uni.showToast({ title: '仅支持10MB以内的常用文档附件', icon: 'none' });
  } catch (error) {
    if (!String(error?.errMsg || error?.message || '').toLowerCase().includes('cancel')) {
      uni.showToast({ title: '附件选择失败，请重试', icon: 'none' });
    }
  }
}

function removeImage(index) {
  localImages.value.splice(index, 1);
}

function removeAttachment(index) {
  localAttachments.value.splice(index, 1);
}

function preview(path) {
  wx.previewImage({ current: path, urls: localImages.value });
}

function formatFileSize(size) {
  return size >= 1024 * 1024
    ? `${(size / 1024 / 1024).toFixed(1)}MB`
    : `${Math.max(1, Math.ceil(size / 1024))}KB`;
}

function selectedTime() {
  const hours = hourValues[selectedHourIndex.value];
  const minutes = availableMinuteValues.value[selectedMinuteIndex.value];
  return { hours, minutes, total: hours * 60 + minutes };
}

async function cleanupFiles(fileIds) {
  if (!fileIds.length) return;
  try {
    await wx.cloud.deleteFile({ fileList: fileIds });
  } catch {
    // Cleanup is best-effort; the original submit error remains the useful message.
  }
}

function withTimeout(promise, timeoutMs, code, message) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject({ code, message }), timeoutMs);
    })
  ]).finally(() => clearTimeout(timer));
}

function createOrderRequest(data) {
  return new Promise((resolve, reject) => {
    wx.cloud.callFunction({
      name: 'api',
      data: {
        action: 'order.create',
        data
      },
      success: ({ result }) => {
        if (result?.code === 0) {
          resolve(result.data);
          return;
        }

        const error = result || {
          code: 'CLOUD_FUNCTION_ERROR',
          message: '云函数返回异常'
        };
        const messageByCode = {
          ACCOUNT_DISABLED: '账号已被禁用',
          FORBIDDEN: '权限不足',
          PUBLISH_BLOCKED: '已被禁止发单',
          QUOTA_EXHAUSTED: '发布次数已用尽',
          ORDER_NO_GENERATION_FAILED: '订单编号生成失败，请稍后重试'
        };
        uni.showToast({
          title: messageByCode[error.code] || error.message || '订单发布失败，请稍后重试',
          icon: 'none'
        });
        if (error.code === 'ACCOUNT_DISABLED') {
          uni.removeStorageSync('cloudProfile');
          setTimeout(() => uni.reLaunch({ url: '/pages/login/index' }), 500);
        }
        reject(error);
      },
      fail: (error) => {
        uni.showToast({ title: '云函数调用失败，请检查网络和部署状态', icon: 'none' });
        reject(error);
      }
    });
  });
}

async function submit() {
  if (submitting.value) {
    return uni.showToast({ title: '订单正在发布中', icon: 'none' });
  }
  if (!String(form.itemName || '').trim()) {
    return uni.showToast({ title: '请填写物品信息', icon: 'none' });
  }
  const time = selectedTime();
  if (isOtherOrder.value && (time.total < 15 || time.total > 12 * 60)) {
    return uni.showToast({ title: '配送时限不能少于15分钟且不超过12小时', icon: 'none' });
  }

  submitting.value = true;
  uni.showLoading({ title: '正在发布订单', mask: true });
  const uploadedFileIds = [];
  let callingApi = false;
  try {
    const imageFileIds = [];
    for (const path of localImages.value) {
      const uploaded = await withTimeout(
        uploadCloudFile(path, 'orders'),
        15000,
        'UPLOAD_TIMEOUT',
        '图片上传超时，请稍后重试'
      );
      uploadedFileIds.push(uploaded.fileID);
      imageFileIds.push(uploaded.fileID);
    }

    const attachmentFiles = [];
    if (isOtherOrder.value) {
      for (const file of localAttachments.value) {
        const uploaded = await withTimeout(
          uploadCloudFile(file.path, 'order-attachments', file.extension),
          15000,
          'UPLOAD_TIMEOUT',
          '附件上传超时，请稍后重试'
        );
        uploadedFileIds.push(uploaded.fileID);
        attachmentFiles.push({
          fileId: uploaded.fileID,
          name: file.name,
          size: file.size,
          extension: file.extension
        });
      }
    }

    form.clientRequestId = form.clientRequestId || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    callingApi = true;
    const result = await withTimeout(
      createOrderRequest({
        ...form,
        timeLimitHours: isOtherOrder.value ? time.hours : 0,
        timeLimitMinutePart: isOtherOrder.value ? time.minutes : 0,
        imageFileIds,
        attachmentFiles
      }),
      15000,
      'ORDER_CREATE_TIMEOUT',
      '订单发布超时，请重试'
    );
    uni.redirectTo({ url: `/pages/order-detail-v2/index?id=${result.orderId}` });
  } catch (error) {
    console.error('order create failed', {
      stage: callingApi ? 'create' : 'upload',
      code: error?.code || error?.errCode || 'UNKNOWN',
      message: error?.message || error?.errMsg || ''
    });
    if (error?.code !== 'ORDER_CREATE_TIMEOUT') await cleanupFiles(uploadedFileIds);
    if (error?.code === 'ORDER_CREATE_TIMEOUT') {
      uni.showToast({ title: '订单发布超时，请重试', icon: 'none' });
    } else if (!callingApi) {
      uni.showToast({ title: error?.message || '文件上传失败，请稍后重试', icon: 'none' });
    }
  } finally {
    uni.hideLoading();
    submitting.value = false;
  }
}
</script>

<style scoped>
.field-label{margin:18rpx 0 10rpx;font-size:27rpx;font-weight:600}
.picker-value{display:flex;align-items:center}
.remark-input{min-height:180rpx}
.images{display:flex;flex-wrap:wrap;gap:14rpx;margin-top:14rpx}
.image-wrap{position:relative;width:150rpx;height:150rpx}
.image-wrap image{width:100%;height:100%;border-radius:6px}
.remove-image{position:absolute;right:-8rpx;top:-8rpx;width:38rpx;height:38rpx;line-height:35rpx;text-align:center;border-radius:50%;background:#dc2626;color:#fff;font-size:34rpx}
.time-picker-row{display:grid;grid-template-columns:1fr 1fr;gap:14rpx}
.time-value-group{display:flex;align-items:center;gap:10rpx;min-width:0}
.time-picker{flex:1;min-width:0}
.time-unit{flex-shrink:0;color:#40524c;font-size:26rpx}
.attachment-list{margin-top:12rpx}
.attachment-row{display:flex;align-items:center;gap:12rpx;padding:12rpx 0;border-bottom:1rpx solid #deebe7}
.attachment-main{flex:1;min-width:0;display:flex;align-items:center;gap:12rpx}
.attachment-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:26rpx}
.attachment-size{flex-shrink:0;color:#6a7d76;font-size:23rpx}
.remove-attachment{flex-shrink:0;width:52rpx;height:52rpx;line-height:48rpx;margin:0;padding:0;border-radius:50%;background:#e52d2d;color:#fff;font-size:30rpx}
.remove-attachment::after{border:0}
</style>
