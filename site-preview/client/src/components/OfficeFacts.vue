<script setup lang="ts">
import {computed} from 'vue';
import type {Place} from '../domain/place';
import {merchantLabels,merchantValue} from '../domain/merchant';
import {openMenu} from '../adapters/platform';
import ActionButton from './ActionButton.vue';
const props=defineProps<{place:Place}>();
const fields=['hours','entry','wifi','plugs','laptopFriendly','deskFits','cost'] as const;
const facts=computed(()=>{
 const p=props.place;
 return fields.flatMap(field=>{
  const source=p.publicFacts?.find(f=>f.field===field);
  const observation=p.observations?.[field];
  const stated=p.merchant?.dates?.[field]||(p.merchant?.fields.includes(field)?p.merchant.date:'');
  const evidence=field==='cost'||field==='laptopFriendly'||field==='deskFits'||field==='hours'?p.evidence?.[field]:undefined;
  const value=p[field];
  if(source)return [{field,text:source.text,origin:(source.partial?"仅供参考 · ":"")+source.source+" · "+source.checkedAt,url:source.url}];
  if(value==null||(!observation&&!evidence&&!stated&&value===false&&field!=='wifi'))return [];
  if(typeof value==='string'&&/待确认|未知|待核实|^unknown$/.test(value))return [];
  const origin=observation&&observation.value===value&&(!stated||observation.date>stated)?'到访补充 · '+observation.date:stated?'场馆自述 · '+stated:'收录资料';
  return [{field,text:merchantValue(field,value),origin,url:''}];
 });
});
const missing=computed(()=>fields.filter(k=>!facts.value.some(f=>f.field===k)||props.place.publicFacts?.some(f=>f.field===k&&f.partial)).map(k=>merchantLabels[k]).join('、'));
</script>
<template>
 <view class="section-title">办公条件</view>
 <view v-for="row in facts" :key="row.field" class="office-row">
  <text class="label">{{merchantLabels[row.field]}}</text>
  <view><view>{{row.text}}</view>
   <ActionButton v-if="row.url" class="underlink" @click="openMenu(row.url)">{{row.origin}} ↗</ActionButton>
   <text v-else class="meta">{{row.origin}}</text>
  </view>
 </view>
 <view v-if="place.chair&&!/待确认|未知|待核实/.test(place.chair)" class="office-row">
  <text class="label">座椅</text><view>{{place.chair}} {{place.chairNote}}</view>
 </view>
 <view v-if="missing" class="gaps">还需核实 · {{missing}}</view>
</template>
<style scoped>
.office-row{display:grid;grid-template-columns:7em 1fr;gap:16px;line-height:1.65;padding:14px 0;border-bottom:1px solid #e6e6e2;font-size:14px}
.label,.gaps,.office-row .underlink{color:#60605a}
.office-row .underlink,.gaps{font-size:12px;line-height:1.7}
.office-row .underlink{min-height:28px}
.gaps{margin:14px 0 22px}
@media(max-width:520px){.office-row{grid-template-columns:5em 1fr;gap:10px;font-size:13px}}
</style>
