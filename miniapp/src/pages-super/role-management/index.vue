<template>
  <view class="page">
    <view class="title">管理员管理</view>
    <view class="search-row">
      <input class="input search" v-model="keyword" placeholder="姓名或学号" confirm-type="search" @confirm="load(true)" />
      <button class="search-btn" @click="load(true)">查询</button>
    </view>
    <view class="filter-row">
      <picker class="filter-picker" :range="roleLabels" :value="roleIndex" @change="changeRole">
        <view>{{ roleLabels[roleIndex] || '全部用户' }}</view>
      </picker>
      <picker class="filter-picker" :range="buildingLabels" :value="buildingIndex" @change="changeBuilding">
        <view>{{ buildingLabels[buildingIndex] || '全部楼栋' }}</view>
      </picker>
    </view>

    <view v-if="errorMessage" class="error-state">
      <view>{{ errorMessage }}</view>
      <button class="retry" @click="load(true)">重新加载</button>
    </view>
    <view v-else-if="loading && !items.length" class="empty">列表加载中…</view>
    <template v-else>
      <view v-if="items.length" class="admin-table">
        <view class="table-head admin-grid">
          <text>学号</text><text>姓名</text><text>宿舍楼</text><text>身份</text><text>操作</text>
        </view>
        <view v-for="item in items" :key="item.id" class="table-row admin-grid">
          <text class="cell student-number">{{ item.studentNo || '未填写' }}</text>
          <text class="cell">{{ item.realName || '未填写' }}</text>
          <text class="cell">{{ buildingLabel(item) }}</text>
          <text class="cell">{{ roleLabel(item.role) }}</text>
          <button
            class="action-btn"
            :class="{ danger: item.role === 'ADMIN' }"
            :disabled="operatingId !== ''"
            @click.stop="setRole(item, item.role === 'ADMIN' ? 'USER' : 'ADMIN')"
          >{{ operatingId === item.id ? '处理中' : item.role === 'ADMIN' ? '取消' : '任命' }}</button>
        </view>
      </view>
      <view v-if="!items.length" class="empty">暂无可管理用户</view>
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
const buildings = ref([]);
const buildingId = ref('');
const buildingsLoaded = ref(false);
const buildingLabels = ref(['全部楼栋']);
const buildingIndex = ref(0);
const roleLabels = ['全部用户', '普通用户', '管理员'];
const roleValues = ['', 'USER', 'ADMIN'];
const roleIndex = ref(0);

function roleLabel(role) {
  return role === 'ADMIN' ? '管理员' : '普通用户';
}

function buildingLabel(item) {
  if (item.dormBuildingName) return item.dormBuildingName;
  const matched = buildings.value.find((building) => building.buildingId === item.dormBuildingId);
  return matched?.buildingName || item.dormBuildingId || '未填写';
}

function readableError(error, fallback) {
  const message = typeof error?.message === 'string' ? error.message.trim() : '';
  return message && message !== 'null' && message !== 'undefined' ? message : fallback;
}

async function prepareBuildings() {
  if (buildingsLoaded.value) return;
  try {
    const result = await api.buildings();
    buildings.value = Array.isArray(result)
      ? result.filter((item) => item?.buildingId && item?.buildingName).map((item) => ({ buildingId: String(item.buildingId), buildingName: String(item.buildingName) }))
      : [];
    buildingLabels.value = ['全部楼栋', ...buildings.value.map((item) => item.buildingName)];
  } catch (error) {
    buildings.value = [];
    buildingLabels.value = ['全部楼栋'];
    buildingId.value = '';
    buildingIndex.value = 0;
    console.warn('building filter unavailable', { action: 'dorm.getBuildings', page: '管理员管理', code: error?.code, message: error?.message });
  } finally {
    buildingsLoaded.value = true;
  }
}

function changeRole(event) {
  roleIndex.value = Number(event.detail.value) || 0;
  load(true);
}

function changeBuilding(event) {
  const index = Number(event.detail.value);
  buildingIndex.value = Number.isInteger(index) && index >= 0 ? index : 0;
  buildingId.value = index > 0 ? buildings.value[index - 1]?.buildingId || '' : '';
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
    await prepareBuildings();
    const result = await api.superAccounts({ page: page.value, keyword: keyword.value, role: roleValues[roleIndex.value], buildingId: buildingId.value, roleManageable: true });
    const nextItems = Array.isArray(result?.items) ? result.items.filter((item) => item?.id) : [];
    items.value.push(...nextItems);
    page.value += 1;
    hasMore.value = result.hasMore === true;
  } catch (error) {
    console.error('admin management list failed', { action: 'super.accountList', page: '管理员管理', code: error?.code, message: error?.message });
    errorMessage.value = readableError(error, '列表加载失败，请稍后重试');
  } finally {
    loading.value = false;
  }
}

function setRole(item, role) {
  uni.showModal({
    title: '确认操作',
    content: role === 'ADMIN' ? '确认任命该用户为管理员？' : '确认取消该用户的管理员身份？',
    success: async ({ confirm }) => {
      if (!confirm || operatingId.value) return;
      operatingId.value = item.id;
      try {
        await api.setSuperAdminRole({ userId: item.id, role });
        uni.showToast({ title: '操作成功', icon: 'success' });
        await load(true);
      } catch (error) {
        console.error('admin role update failed', { action: 'super.adminRole', page: '管理员管理', code: error?.code, message: error?.message });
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
.search-row { display: flex; gap: 12rpx; margin-bottom: 20rpx; }
.search { flex: 1; min-width: 0; margin: 0; }
.search-btn { flex: 0 0 150rpx; background: #147a69; color: #fff; font-size: 27rpx; }
.filter-row { display: flex; gap: 12rpx; margin-bottom: 20rpx; }
.filter-picker { flex: 1; min-width: 0; padding: 20rpx 12rpx; background: #fff; border: 1px solid #cfded9; border-radius: 6px; text-align: center; color: #1d5b50; }
.admin-table { overflow: hidden; background: #fff; border: 1rpx solid #d8e6e2; border-radius: 6px; }
.admin-grid { display: grid; grid-template-columns: minmax(142rpx, 1.25fr) minmax(78rpx, .72fr) minmax(92rpx, .78fr) minmax(102rpx, .88fr) minmax(92rpx, .78fr); align-items: center; column-gap: 8rpx; padding: 0 12rpx; }
.table-head { min-height: 64rpx; color: #52635e; font-size: 22rpx; font-weight: 600; background: #edf5f2; }
.table-row { min-height: 80rpx; border-top: 1rpx solid #e4eeeb; font-size: 23rpx; }
.cell { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.student-number { font-variant-numeric: tabular-nums; }
.action-btn { width: 100%; min-height: 52rpx; line-height: 52rpx; margin: 0; padding: 0 4rpx; border-radius: 5px; background: #147a69; color: #fff; font-size: 22rpx; }
.action-btn.danger { background: #dc2626; }
.action-btn[disabled] { opacity: .55; }
.action-btn::after { border: 0; }
.error-state { text-align: center; color: #b42318; padding: 70rpx 0; }
.retry { width: 220rpx; margin-top: 20rpx; font-size: 26rpx; }
.end { text-align: center; color: #6a7d76; padding: 24rpx; }
</style>
