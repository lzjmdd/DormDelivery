<template><PublishedOrderListV2 ref="orderList" title="我的发单" :loader="api.myPublished" /></template>
<script setup>
import { onHide, onPullDownRefresh, onShow, onUnload } from '@dcloudio/uni-app';
import { ref } from 'vue';
import PublishedOrderListV2 from '../../shared/PublishedOrderListV2.vue';
import { api } from '../../utils/request';
import { runPullDownRefresh } from '../../utils/pullDownRefresh';
const orderList = ref(null);
let refreshTimer = null;
function stopSilentRefresh(){if(refreshTimer!==null)clearInterval(refreshTimer);refreshTimer=null}
function startSilentRefresh(){stopSilentRefresh();refreshTimer=setInterval(()=>orderList.value?.silentRefresh(),10000)}
onShow(startSilentRefresh);
onHide(stopSilentRefresh);
onUnload(stopSilentRefresh);
onPullDownRefresh(() => runPullDownRefresh(() => orderList.value?.refresh()));
</script>
