<script setup lang="ts">
import {ref,computed,watch} from 'vue';
import {session,request,errorMessage} from '../services/api';
import type {Place,Visit} from '../domain/place';
import {merchantLabels} from '../domain/merchant';
import ActionButton from './ActionButton.vue';
const props=defineProps<{place:Place;visits:Visit[];verified?:Record<string,string>;resume:boolean}>();
const state=ref(''),note=ref(''),role=ref(''),proof=ref(''),error=ref(''),busy=ref(false),expanded=ref(props.resume);
const topics:Record<string,string>={power:'供电',desk:'桌面',wifi:'联网',quiet:'安静程度'};
const sources=computed(()=>{
 const p=props.place,rows:string[]=[];
 const group=(origin:string,dates:Record<string,string>,labels:Record<string,string>)=>{
  for(const date of [...new Set(Object.values(dates))].sort().reverse()){
   const names=Object.keys(dates).filter(k=>dates[k]===date).map(k=>labels[k]||k);
   rows.push(origin+' '+date+' · '+names.join('、'));
  }
 };
 if(p.merchant)group('场馆自述',p.merchant.dates||Object.fromEntries(p.merchant.fields.map(f=>[f,p.merchant!.date])),merchantLabels);
 group('到访反馈',props.verified||{},topics);
 return rows;
});
const recent=computed(()=>{
 const p=props.place;
 const dates=[...props.visits.filter(v=>!v.pending&&v.kind!=='seat-power').map(v=>v.date),
  ...Object.values(p.confirmations||{}).map(v=>v.date),...Object.values(p.observations||{}).map(v=>v.date)];
 return dates.sort().pop();
});
let serial=0;
const route=()=> 'claims/'+encodeURIComponent(props.place.id);
async function load(){
 const n=++serial;
 state.value='';note.value='';error.value='';role.value='';proof.value='';
 if(!session.value)return;
 try{const r=await request(route());if(n===serial){state.value=r.status;note.value=r.note;}}
 catch(e){if(n===serial)error.value=errorMessage(e);}
}
watch([()=>props.place.id,()=>session.value?.userId],load,{immediate:true});
function account(){uni.navigateTo({url:'/pages/me/index?claimPlace='+encodeURIComponent(props.place.id)});}
function manage(){uni.navigateTo({url:'/pages/merchant/index?managed='+encodeURIComponent(props.place.id)});}
async function submit(){
 if(busy.value)return;
 if(role.value.trim().length<2||proof.value.trim().length<10){error.value='请填写职务和至少 10 字核验说明';return;}
 const n=serial;busy.value=true;error.value='';
 try{
  await request(route(),'POST',{role:role.value,proof:proof.value});
  if(n===serial){state.value='pending';expanded.value=false;proof.value='';note.value='';}
 }catch(e){if(n===serial)error.value=errorMessage(e);}finally{busy.value=false;}
}
</script>
<template>
 <view class="verification">
  <view class="dates">
   <text>公开资料查阅于 {{place.seatGuide?.checkedAt}}</text>
   <text v-for="source in sources" :key="source">{{source}}</text>
   <text v-if="recent">最近社区记录 {{recent}}</text>
   <text v-if="verified&&!recent&&!sources.length">尚无场馆或访客核实记录</text>
  </view>
  <ActionButton v-if="state==='approved'" class="underlink" @click="manage">维护场馆资料 ↗</ActionButton>
  <text v-else-if="state==='pending'">认领审核中</text>
  <text v-else-if="state==='occupied'">已有认领记录</text>
  <ActionButton v-else class="underlink" @click="expanded=!expanded">{{expanded?'收起':state==='rejected'||state==='revoked'?'重新申请认领':'我是场馆方 · 认领'}}</ActionButton>
 </view>
 <view v-if="note" class="description">处理意见 · {{note}}</view>
 <view v-if="expanded&&!['approved','pending','occupied'].includes(state)" class="claim-form">
  <view>认领 {{place.name}}</view>
  <view class="description">仅限该场馆的授权代表。审核通过后可以提交资料修改，每次修改都需审核。</view>
  <ActionButton v-if="!session?.displayName" class="underlink" @click="account">{{session?'设置署名后认领':'登录后认领'}}</ActionButton>
  <template v-else>
   <view class="field-label">你在场馆的职务</view>
   <input class="form-input" v-model="role" maxlength="40" placeholder="例如，读者服务部负责人"/>
   <view class="field-label">如何核实你的身份？仅审核员可见</view>
   <textarea class="form-input" v-model="proof" maxlength="400" placeholder="请提供可核对的官网公示或官方总机转接方式，至少 10 字。请勿填写证件号码或私人联系方式。"/>
   <ActionButton class="outline-button" :disabled="busy" @click="submit">{{busy?'提交中…':'提交认领申请'}}</ActionButton>
  </template>
 </view>
 <view v-if="error" role="alert">{{error}} <ActionButton v-if="!state" class="underlink" @click="load">重试</ActionButton></view>
</template>
<style scoped>
.verification,.dates{display:flex;gap:6px 18px;flex-wrap:wrap;align-items:center}
.verification{border-top:1px solid #e5e5e2;padding-top:10px;justify-content:space-between;color:#64645e;font-size:12px}
.claim-form{max-width:600px;padding:20px 0}.claim-form .form-input{width:100%;box-sizing:border-box;margin:8px 0 16px}.claim-form textarea,.claim-form uni-textarea{height:100px}
</style>
