<template><PublishedOrderListV2 ref="orderList" title="我的发单" :loader="api.myPublished" /></template>
<script setup>
import { onPullDownRefresh } from '@dcloudio/uni-app';
import { ref } from 'vue';
import PublishedOrderListV2 from '../../shared/PublishedOrderListV2.vue';
import { api } from '../../utils/request';
import { runPullDownRefresh } from '../../utils/pullDownRefresh';
const orderList = ref(null);
onPullDownRefresh(() => runPullDownRefresh(() => orderList.value?.refresh()));
</script>
