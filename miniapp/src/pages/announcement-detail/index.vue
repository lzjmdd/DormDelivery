<template><view class="page"><view v-if="item"><view class="title">{{ item.title }}</view><view class="muted published">{{ formatDateTime(item.publishedAt) }}</view><view class="card content">{{ item.content }}</view></view><view v-else-if="errorMessage" class="empty">{{ errorMessage }}</view><view v-else class="empty">加载中…</view></view></template>
<script setup>
import { onLoad } from '@dcloudio/uni-app';
import { ref } from 'vue';
import { api } from '../../utils/request';
import { formatDateTime } from '../../utils/orderDisplay';
import { emitNotificationStateChanged } from '../../utils/notificationState';
const item=ref(null);
const errorMessage=ref('');
onLoad(async(options)=>{
  const announcementId=String(options?.announcementId||options?.id||'').trim();
  if(!announcementId){errorMessage.value='公告信息无效';return}
  try{item.value=await api.announcementDetail(announcementId);const summary=await api.announcementUnreadSummary();emitNotificationStateChanged({hasUnreadAnnouncements:summary.hasUnread===true})}
  catch(error){errorMessage.value=typeof error?.code==='string'&&error?.message?error.message:'公告加载失败，请稍后重试'}
})
</script>
<style scoped>.published{margin-bottom:22rpx}.content{white-space:pre-wrap;line-height:1.8}</style>
