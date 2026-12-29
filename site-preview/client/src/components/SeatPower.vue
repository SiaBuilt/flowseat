<script setup lang="ts">
import {computed,nextTick,onMounted,onBeforeUnmount,ref,watch} from 'vue';
import ActionButton from './ActionButton.vue';
import {openLocation} from '../adapters/platform';
import {session,request,errorMessage,ApiError} from '../services/api';
import {validLocation,type Place,type Visit} from '../domain/place';

const props=defineProps<{representative?:boolean;place:Place;visits:Visit[];clock:number;resume?:boolean;question?:string}>();
const prompts={
 power:{label:'反馈座位供电',title:'今天坐的这个位置，能接电吗？',options:[['available','能接电'],['not-found','没找到插座']]},
 quiet:{label:'反馈周围声音',title:'今天坐的这个位置，周围安静吗？',options:[['quiet','很安静'],['noisy','有点吵']]},
 wifi:{label:'反馈联网体验',title:'今天在这个位置，连上场馆的 Wi-Fi 了吗？',options:[['connected','连上了'],['failed','试了没连上']]},
 desk:{label:'反馈桌面空间',title:'今天的桌面，放得下电脑和鼠标吗？',options:[['fits','放得下'],['tight','有点挤']]}
};
const field=computed(()=>props.place.seatGuide&&props.question&&Object.hasOwn(prompts,props.question)?props.question as keyof typeof prompts:'power');
const prompt=computed(()=>prompts[field.value]);
const emit=defineEmits(['account','submitted']);
const expanded=ref(Boolean(props.resume)),busy=ref(false),message=ref(''),submitted=ref(''),skipped=ref('');
const day=(at:number)=>new Date(at+8*3600000).toISOString().slice(0,10);
const today=computed(()=>day(props.clock));
const visitor=computed(()=>session.value?.userId||'');
const sent=computed(()=>submitted.value===today.value||props.visits.some(v=>v.kind==='seat-power'&&v.own&&v.date===today.value));
const storageKey=()=> 'flowseat-power-skip-'+props.place.id;
let navigated='';
async function ask(){
 if(props.representative||sent.value)return;
 expanded.value=true;
 await nextTick();
 // #ifdef H5
 const question=document.getElementById('seat-power-question');
 question?.scrollIntoView({block:'center'});
 question?.querySelector?.('button')?.focus({preventScroll:true});
 // #endif
 // #ifndef H5
 uni.pageScrollTo({selector:'#seat-power-question',duration:0});
 // #endif
}
defineExpose({ask,sent});
function restore(){
 try{skipped.value=uni.getStorageSync(storageKey())||'';}catch{/* Storage is optional. */}
}
function skip(){
 expanded.value=false;
 skipped.value=day(Date.now());
 try{uni.setStorageSync(storageKey(),skipped.value);}catch{/* Keep the in-memory choice. */}
}
function navigate(){
 navigated=day(Date.now());
 openLocation(props.place);
}
function returned(){
 if(!navigated)return;
 // #ifdef H5
 if(document.hidden)return;
 // #endif
 if(navigated===day(Date.now())&&navigated!==skipped.value&&!sent.value)expanded.value=true;
 navigated='';
}
watch(visitor,()=>{submitted.value='';message.value='';});
watch(today,()=>{expanded.value=false;message.value='';});
onMounted(()=>{
 restore();
 // #ifdef H5
 if(props.resume)document.getElementById('seat-power-question')?.scrollIntoView({block:'center'});
 document.addEventListener('visibilitychange',returned);
 window.addEventListener('focus',returned);
 window.addEventListener('pageshow',returned);
 // #endif
});
onBeforeUnmount(()=>{
 // #ifdef H5
 document.removeEventListener('visibilitychange',returned);
 window.removeEventListener('focus',returned);
 window.removeEventListener('pageshow',returned);
 // #endif
});
async function answer(value:string){
 if(!prompt.value.options.some(option=>option[0]===value))return;
 if(busy.value||sent.value||!session.value?.displayName)return;
 const actor=visitor.value;
 busy.value=true;message.value='';
 try{
  await request('places/'+props.place.id+'/seat-power','POST',field.value==='power'?{value}:{field:field.value,value});
  if(actor===visitor.value){submitted.value=day(Date.now());emit('submitted');}
 }catch(e){
  if(actor!==visitor.value)return;
  if(e instanceof ApiError&&e.status===409)submitted.value=day(Date.now());
  else message.value=errorMessage(e);
 }finally{busy.value=false;}
}
</script>
<template>
 <ActionButton class="outline-button" @click="navigate">{{validLocation(place)?'在高德查看地点':'在高德搜索地址'}}</ActionButton>
 <view v-if="!representative" id="seat-power-question" class="power-feedback" aria-live="polite">
  <view v-if="sent">今天已反馈 · 可在「我的贡献」查看</view>
  <ActionButton v-else-if="!expanded" class="underlink" @click="expanded=true">{{prompt.label}}</ActionButton>
  <template v-else>
   <view class="power-question">{{prompt.title}}</view>
   <view v-if="session?.displayName">只记录这一个座位，审核后署名公开。</view>
   <view class="power-actions">
    <template v-if="session?.displayName">
     <ActionButton v-for="option in prompt.options" :key="option[0]" class="chip" :disabled="busy" @click="answer(option[0])">{{option[1]}}</ActionButton>
    </template>
    <ActionButton v-else class="underlink" @click="emit('account')">{{session?'设置署名后反馈':'登录后反馈'}}</ActionButton>
    <ActionButton class="power-skip" :disabled="busy" @click="skip">跳过</ActionButton>
   </view>
   <view v-if="message" role="alert">{{message}}</view>
  </template>
 </view>
</template>
<style scoped>
.power-feedback{font-size:12px;line-height:1.7;color:#646464;margin:0 0 10px}
.power-question{color:#171717;font-weight:600;font-size:14px;margin-bottom:4px}
.power-actions{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:8px}
.power-actions .chip,.power-skip{font-size:12px;padding:8px 10px;min-height:40px}
.power-skip{margin-left:auto;color:#606060}
</style>
