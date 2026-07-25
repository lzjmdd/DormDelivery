<template>
  <view class="page">
    <view class="title">账号管理</view>
    <view class="filters">
      <view class="search-row">
        <input class="input search" v-model="keyword" placeholder="姓名或学号" confirm-type="search" @confirm="load(true)" />
        <button class="search-btn" @click="load(true)">查询</button>
      </view>
      <view class="filter-row">
        <picker class="filter-picker" :range="roleOptions" range-key="label" :value="roleIndex" @change="changeRole">
          <view>{{ roleOptions[roleIndex].label }}</view>
        </picker>
        <picker class="filter-picker" :range="statusOptions" range-key="label" :value="statusIndex" @change="changeStatusFilter">
          <view>{{ statusOptions[statusIndex].label }}</view>
        </picker>
      </view>
    </view>

    <view v-if="errorMessage" class="error-state">
      <view>{{ errorMessage }}</view>
      <button class="retry" @click="load(true)">重新加载</button>
    </view>
    <view v-else-if="loading && !items.length" class="empty">账号加载中…</view>
    <template v-else>
      <view v-if="items.length" class="account-table">
        <view class="table-head account-grid">
          <text>学号</text><text>姓名</text><text>状态</text><text>操作</text>
        </view>
        <view v-for="item in items" :key="item.id" class="table-row account-grid">
          <text class="cell student-number">{{ item.studentNo || '未填写' }}</text>
          <text class="cell">{{ item.realName || '未填写' }}</text>
          <text class="cell status-text" :class="{ disabled: item.accountStatus !== 'ACTIVE' }">{{ accountStatusLabel(item.accountStatus) }}</text>
          <button
            class="action-btn"
            :class="{ danger: item.accountStatus === 'ACTIVE' }"
            :disabled="operatingId !== ''"
            @click.stop="changeAccountStatus(item)"
          >{{ operatingId === item.id ? '处理中' : item.accountStatus === 'ACTIVE' ? '禁用' : '启用' }}</button>
        </view>
      </view>
      <view v-if="!items.length" class="empty">暂无账号数据</view>
      <view v-else-if="!hasMore" class="end">没有更多了</view>
    </template>
  </view>
</template>

<script setup>
import { onPullDownRefresh, onReachBottom, onShow } from '@dcloudio/uni-app';
import { ref } from 'vue';
import { api } from '../../utils/request';
import { useUserStore } from '../../stores/user';
import { syncRoleSurface } from '../../utils/roleNavigation';
import { runPullDownRefresh } from '../../utils/pullDownRefresh';

const store = useUserStore();
const keyword = ref('');
const items = ref([]);
const page = ref(0);
const hasMore = ref(true);
const loading = ref(false);
const errorMessage = ref('');
const operatingId = ref('');
const roleOptions = [{ label: '全部角色', value: '' }, { label: '普通用户', value: 'USER' }, { label: '管理员', value: 'ADMIN' }];
const statusOptions = [{ label: '全部状态', value: '' }, { label: '正常', value: 'ACTIVE' }, { label: '已禁用', value: 'DISABLED' }];
const roleIndex = ref(0);
const statusIndex = ref(0);

function accountStatusLabel(status) {
  return status === 'ACTIVE' ? '正常' : '已禁用';
}

function readableError(error, fallback) {
  const message = typeof error?.message === 'string' ? error.message.trim() : '';
  return message && message !== 'null' && message !== 'undefined' ? message : fallback;
}

function changeRole(event) {
  roleIndex.value = Number(event.detail.value);
  load(true);
}

function changeStatusFilter(event) {
  statusIndex.value = Number(event.detail.value);
  load(true);
}

async function load(reset = false) {
  if (loading.value || (!reset && !hasMore.value)) return;
  if (reset) {
    items.value = [];
    page.value = 0;
    hasMore.value = true;
  }
  loading.value = true;
  errorMessage.value = '';
  try {
    const auth = await syncRoleSurface(store, 'SUPER');
    if (!auth.allowed) return;
    const result = await api.superAccounts({
      keyword: keyword.value,
      page: page.value,
      role: roleOptions[roleIndex.value].value,
      accountStatus: statusOptions[statusIndex.value].value
    });
    const nextItems = Array.isArray(result?.items) ? result.items.filter((item) => item?.id) : [];
    items.value.push(...nextItems);
    page.value += 1;
    hasMore.value = result.hasMore === true;
  } catch (error) {
    console.error('account list failed', { action: 'super.accountList', page: '账号管理', code: error?.code, message: error?.message });
    errorMessage.value = readableError(error, '账号加载失败，请稍后重试');
  } finally {
    loading.value = false;
  }
}

function changeAccountStatus(item) {
  const next = item.accountStatus === 'ACTIVE' ? 'DISABLED' : 'ACTIVE';
  uni.showModal({
    title: '确认操作',
    content: `确认${next === 'DISABLED' ? '禁用' : '启用'}该账号？`,
    success: async ({ confirm }) => {
      if (!confirm || operatingId.value) return;
      operatingId.value = item.id;
      try {
        await api.setSuperAccountStatus({ userId: item.id, accountStatus: next });
        uni.showToast({ title: '操作成功', icon: 'success' });
        await load(true);
      } catch (error) {
        console.error('account status failed', { action: 'super.accountStatus', page: '账号管理', code: error?.code, message: error?.message });
      } finally {
        operatingId.value = '';
      }
    }
  });
}

onShow(() => load(true));
onReachBottom(() => load());
onPullDownRefresh(() => runPullDownRefresh(() => load(true)));
</script>

<style scoped>
.filters { margin-bottom: 20rpx; }
.search-row { display: flex; gap: 12rpx; }
.search { flex: 1; min-width: 0; margin: 0; }
.search-btn { flex: 0 0 150rpx; background: #147a69; color: #fff; font-size: 27rpx; }
.filter-row { display: flex; gap: 12rpx; margin-top: 14rpx; }
.filter-picker { flex: 1; padding: 20rpx; background: #fff; border: 1px solid #cfded9; border-radius: 6px; text-align: center; color: #1d5b50; }
.account-table { overflow: hidden; background: #fff; border: 1rpx solid #d8e6e2; border-radius: 6px; }
.account-grid { display: grid; grid-template-columns: minmax(150rpx, 1.25fr) minmax(100rpx, .9fr) minmax(92rpx, .75fr) minmax(108rpx, .85fr); align-items: center; column-gap: 12rpx; padding: 0 18rpx; }
.table-head { min-height: 64rpx; color: #52635e; font-size: 23rpx; font-weight: 600; background: #edf5f2; }
.table-row { min-height: 80rpx; border-top: 1rpx solid #e4eeeb; font-size: 25rpx; }
.cell { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.student-number { font-variant-numeric: tabular-nums; }
.status-text { color: #147a69; }
.status-text.disabled { color: #b42318; }
.action-btn { width: 100%; min-height: 54rpx; line-height: 54rpx; margin: 0; padding: 0 6rpx; border-radius: 5px; background: #147a69; color: #fff; font-size: 23rpx; }
.action-btn.danger { background: #dc2626; }
.action-btn[disabled] { opacity: .55; }
.action-btn::after { border: 0; }
.error-state { text-align: center; color: #b42318; padding: 70rpx 0; }
.retry { width: 220rpx; margin-top: 20rpx; font-size: 26rpx; }
.end { text-align: center; color: #6a7d76; padding: 24rpx; }
</style>
