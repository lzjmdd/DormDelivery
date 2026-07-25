<template><RecordList title="业务参数" :loader="api.superConfigs" /></template>
<script setup>
import RecordList from '../../shared/RecordList.vue';
import { api } from '../../utils/request';
</script>

