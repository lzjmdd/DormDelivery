<template><RecordList title="数据统计" :loader="loader" /></template>
<script setup>
import RecordList from '../../shared/RecordList.vue';
import { api } from '../../utils/request';
const loader = async () => [await api.superStats()];
</script>

