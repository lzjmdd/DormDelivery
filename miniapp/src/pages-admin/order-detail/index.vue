<template>
  <view class="page"><view class="title">订单详情</view>
    <view v-if="errorMessage" class="empty">{{ errorMessage }}</view>
    <view v-else-if="order" class="card detail">
      <view>订单编号：{{ order.orderNo || '未记录' }}</view><view>物品信息：{{ order.itemName || '未记录' }}</view>
      <view>订单类型：{{ order.orderType === 'OTHER' ? '其它' : '楼下代取' }}</view>
      <view>配送时限：{{ formatDuration(order.timeLimitMinutes) }}</view>
      <view>发布者：{{ order.publisherSnapshot?.displayName || '未记录' }}</view>
      <view>宿舍：{{ order.buildingName || '未记录' }} · {{ order.floorNo || '-' }}层 · {{ order.roomNo || '-' }}号</view>
      <view>创建时间：{{ formatDateTime(order.createdAt) }}</view>
      <view v-if="order.attachmentFiles?.length" class="attachments">
        <view>附件</view>
        <button v-for="attachment in order.attachmentFiles" :key="attachment.fileId" class="attachment-button" @click="openAttachment(attachment)">{{ attachment.name }}</button>
      </view>
    </view>
    <button v-if="order?.status==='WAITING'" class="btn danger" :loading="invalidating" @click="invalidate">下架</button>
  </view>
</template>
<script setup>
import { onLoad,onPullDownRefresh } from '@dcloudio/uni-app';import { ref } from 'vue';import { api } from '../../utils/request';import { formatDateTime } from '../../utils/orderDisplay';import { runPullDownRefresh } from '../../utils/pullDownRefresh';import { openCloudAttachment } from '../../utils/cloudStorage';
const orderId=ref(''),order=ref(null),errorMessage=ref(''),invalidating=ref(false);
async function load(){try{errorMessage.value='';order.value=await api.adminOrderDetail(orderId.value)}catch(error){order.value=null;errorMessage.value=typeof error?.code==='string'&&error?.message?error.message:'加载失败，请稍后重试'}}
function confirmInvalidate(){return new Promise(resolve=>uni.showModal({title:'确认下架',content:'是否确认下架该订单？',editable:false,confirmText:'确定',cancelText:'取消',success:result=>resolve(result.confirm),fail:()=>resolve(false)}))}
async function invalidate(){if(invalidating.value)return;if(!await confirmInvalidate())return;invalidating.value=true;try{await api.adminInvalidateOrder({orderId:orderId.value,reason:'管理员下架订单'});uni.showToast({title:'订单已下架',icon:'success'});setTimeout(()=>uni.navigateBack(),500)}catch(error){if(['ORDER_EXPIRED','ORDER_DELIVERING','ORDER_COMPLETED'].includes(error?.code))setTimeout(()=>uni.navigateBack(),500)}finally{invalidating.value=false}}
function formatDuration(value){const total=Math.max(0,Number(value||0));const hours=Math.floor(total/60),minutes=total%60;if(!hours)return`${minutes}分钟`;if(!minutes)return`${hours}小时`;return`${hours}小时${minutes}分钟`}
async function openAttachment(attachment){uni.showLoading({title:'正在打开'});try{await openCloudAttachment(attachment);uni.hideLoading()}catch{uni.hideLoading();uni.showToast({title:'附件打开失败，请稍后重试',icon:'none'})}}
onLoad(query=>{orderId.value=String(query.orderId||'').trim();if(!orderId.value){errorMessage.value='订单信息无效';return}load()});
onPullDownRefresh(()=>runPullDownRefresh(()=>orderId.value?load():undefined));
</script>
<style scoped>.detail{line-height:2}.attachments{margin-top:12rpx}.attachment-button{width:100%;min-height:68rpx;line-height:1.4;margin-top:10rpx;padding:14rpx 18rpx;background:#edf5f2;color:#176b5d;text-align:left;font-size:25rpx;word-break:break-all}.attachment-button::after{border:0}</style>
