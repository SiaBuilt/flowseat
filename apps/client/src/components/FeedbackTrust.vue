<script setup lang="ts">
import {computed} from 'vue';
import ActionButton from './ActionButton.vue';
import type {Feedback} from '../domain/place';

const props=defineProps<{trust:NonNullable<Feedback['trust']>;canAnswer:boolean}>();
const emit=defineEmits(['answer']);
const topics={
 power:['供电','能接电','没找到插座'],
 quiet:['声音','很安静','有点吵'],
 wifi:['联网','连上 Wi-Fi','试过没连上'],
 desk:['桌面','能放电脑和鼠标','有点挤']
};
const rows=computed(()=>Object.entries(topics).flatMap(([key,[topic,yes,no]])=>{
 const stat=props.trust[key];
 if(!stat||stat.positive+stat.negative===0)return [];
 return [{topic,yes,no,...stat,limited:stat.positive+stat.negative<3}];
}));
</script>
<template>
 <view class="trust">
  <view class="summary">
   <text>{{rows.length?'近 30 天座位反馈 · 每人每项只计最近一次已审反馈':'近 30 天暂无已审核的座位反馈'}}</text>
   <ActionButton v-if="canAnswer" class="underlink" @click="emit('answer')">反馈座位体验</ActionButton>
  </view>
  <view class="observation" v-for="row in rows" :key="row.topic">
   <text>{{row.topic}}</text>
   <text>{{row.positive}} 人{{row.yes}} · {{row.negative}} 人{{row.no}}</text>
   <text class="date">最近 {{row.latest}}{{row.limited?' · 样本有限':''}}</text>
  </view>
 </view>
</template>
<style scoped>
.trust{color:#64645e;font-size:12px;margin-top:4px;font-variant-numeric:tabular-nums}
.summary{display:flex;align-items:center;justify-content:space-between;gap:0 12px;flex-wrap:wrap}
.observation{display:grid;grid-template-columns:4em 1fr auto;align-items:baseline;gap:0 12px;padding:4px 0;font-size:13px}
.observation> :nth-child(2){color:#242424}
.date{font-size:12px}
@media(max-width:540px){.observation{grid-template-columns:3.2em 1fr;column-gap:8px}.date{grid-column:2}}
</style>
