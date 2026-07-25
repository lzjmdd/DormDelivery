<template><view class="redirect-page">正在进入首页…</view></template>
<script setup>
import { onLoad } from '@dcloudio/uni-app';
function enterHome() {
  const fallback = setTimeout(() => {
    uni.reLaunch({ url: '/pages/home/index' });
  }, 800);
  uni.redirectTo({
    url: '/pages/home/index',
    success: () => clearTimeout(fallback),
    fail: () => {
      clearTimeout(fallback);
      uni.reLaunch({ url: '/pages/home/index' });
    }
  });
}
onLoad(enterHome);
</script>
<style scoped>.redirect-page{padding:80rpx 0;text-align:center;color:#6a7d76}</style>
