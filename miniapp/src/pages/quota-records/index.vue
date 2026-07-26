<template>
  <view class="page">
    <view class="title">贡献值与发单次数</view>
    <view v-for="item in items" :key="item.id" class="card settlement-card">
      <view class="settlement-date">{{ item.periodText }}</view>
      <view class="detail-row">
        <text>贡献值</text>
        <text>{{ item.scoreBeforeText }} → {{ item.scoreAfterText }}</text>
      </view>
      <view class="detail-row">
        <text>本周贡献值变化</text>
        <text>{{ item.scoreChangeText }}</text>
      </view>
      <template v-if="item.isCurrentModel">
        <view v-if="item.showComplaintPenalty" class="detail-row">
          <text>其中投诉成立扣除</text>
          <text>{{ item.complaintPenaltyText }}</text>
        </view>
        <view v-if="item.showCompensation" class="detail-row">
          <text>其中补偿贡献值</text>
          <text>{{ item.compensationText }}</text>
        </view>
      </template>
      <view class="detail-row">
        <text>新一周发单次数</text>
        <text>{{ item.newPostingQuotaText }}</text>
      </view>
    </view>
    <view v-if="!items.length && !loading" class="empty">暂无每周结算记录</view>
  </view>
</template>

<script setup>
import { onReachBottom, onShow } from '@dcloudio/uni-app';
import { ref } from 'vue';
import { api } from '../../utils/request';

const items = ref([]);
const page = ref(0);
const hasMore = ref(true);
const loading = ref(false);

function displayNumber(value) {
  return Math.trunc(Number(value) || 0);
}

function signedNumber(number) {
  return `${number > 0 ? '+' : ''}${number}`;
}

function formatDate(value) {
  if (!value) return '';
  const date = value instanceof Date ? value : new Date(value.$date ?? value);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (number) => String(number).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function toDisplayItem(item) {
  const scoreBefore = displayNumber(item.scoreBefore);
  const scoreAfter = displayNumber(item.scoreAfter);
  const complaintPenalty = displayNumber(item.complaintPenaltyActual);
  const compensation = displayNumber(
    Number(item.compensationAmount || 0) + Number(item.staleCompensationAmount || 0)
  );
  return {
    id: item.id,
    periodText: formatDate(item.periodEnd || item.createdAt),
    scoreBeforeText: String(scoreBefore),
    scoreAfterText: String(scoreAfter),
    scoreChangeText: signedNumber(scoreAfter - scoreBefore),
    isCurrentModel: Number(item.settlementModelVersion) >= 2,
    showComplaintPenalty: complaintPenalty > 0,
    complaintPenaltyText: `-${complaintPenalty}`,
    showCompensation: compensation > 0,
    compensationText: `+${compensation}`,
    newPostingQuotaText: `${displayNumber(item.newPostingQuota)}次`
  };
}

async function load(reset = false) {
  if (loading.value || (!reset && !hasMore.value)) return;
  if (reset) {
    items.value = [];
    page.value = 0;
    hasMore.value = true;
  }
  loading.value = true;
  try {
    const result = await api.quotaRecords({ page: page.value });
    const records = Array.isArray(result.items) ? result.items : [];
    items.value.push(...records.map(toDisplayItem));
    page.value += 1;
    hasMore.value = result.hasMore;
  } finally {
    loading.value = false;
  }
}

onShow(() => load(true));
onReachBottom(() => load());
</script>

<style scoped>
.settlement-card {
  line-height: 1.6;
}

.settlement-date {
  margin-bottom: 12rpx;
  font-weight: 600;
}

.detail-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 24rpx;
  min-height: 48rpx;
}

.detail-row text:first-child {
  flex: 1;
}

.detail-row text:last-child {
  flex: none;
  text-align: right;
}
</style>
