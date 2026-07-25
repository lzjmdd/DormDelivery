<template>
  <view class="page">
    <view class="title">{{ title }}</view>
    <view v-if="items.length === 0" class="empty">暂无数据</view>
    <view v-for="(item, index) in items" :key="item.id || index" class="card">
      <view v-for="(value, key) in item" :key="key" class="muted">{{ key }}：{{ value }}</view>
    </view>
  </view>
</template>

<script setup>
import { onShow } from '@dcloudio/uni-app';
import { ref } from 'vue';
const props = defineProps({ title: String, loader: Function });
const items = ref([]);
onShow(async () => { items.value = await props.loader(); });
</script>

