<template>
  <view class="page">
    <view class="title">个人信息</view>
    <view class="card" v-if="me">{{ me.realName }} · {{ me.phone }} · {{ me.role }}</view>
  </view>
</template>
<script setup>
import { onShow } from '@dcloudio/uni-app';
import { ref } from 'vue';
import { api } from '../../utils/request';
const me = ref(null);
onShow(async () => { me.value = await api.me(); });
</script>

