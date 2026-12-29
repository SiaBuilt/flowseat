<script setup lang="ts">
import {ref,onMounted} from 'vue';
import {request,errorMessage} from '../services/api';
import ActionButton from './ActionButton.vue';
type Claim={id:string;name:string;address:string;applicant:string;role:string;proof:string;status:string;createdAt:number};
const emit=defineEmits(['count']);
const rows=ref<Claim[]>([]),notes=ref<Record<string,string>>({}),busy=ref(false),message=ref('');
async function load(){
 try{rows.value=(await request('claims')).claims;emit('count',rows.value.filter(r=>r.status==='pending').length);}
 catch(e){message.value=errorMessage(e);}
}
async function decide(id:string,action:string){
 const note=notes.value[id]?.trim();
 if(!note||note.length<6){message.value='请写至少 6 字核验依据或退回原因';return;}
 if(busy.value)return;
 busy.value=true;
 try{
  await request('claims/'+id+'/decision','POST',{action,note});
  message.value=action==='approve'?'已通过认领，资料修改仍需审核':action==='reject'?'已退回申请':'已撤销维护权限';
  delete notes.value[id];await load();
 }catch(e){message.value=errorMessage(e);}finally{busy.value=false;}
}
onMounted(load);
</script>
<template>
 <view class="section-title">场馆认领</view>
 <view v-if="message" class="notice" role="status">{{message}}</view>
 <view v-if="!rows.length&&!message" class="empty-note">暂无认领记录。</view>
 <view v-for="r in rows" :key="r.id" class="contribution-card">
  <view class="card-name">{{r.name}} · {{r.status==='approved'?'已认领':'待核验'}}</view>
  <view class="meta">{{r.address}} · {{new Date(r.createdAt).toLocaleDateString()}}</view>
  <view>{{r.applicant}} · {{r.role}}</view><view style="overflow-wrap:anywhere">{{r.proof}}</view>
  <view class="description">请独立查找官方渠道核对分店及代表身份。退回或撤销原因会发给申请人，请勿写入隐私。</view>
  <input class="form-input" v-model="notes[r.id]" maxlength="300" placeholder="核验依据或处理原因，至少 6 字"/>
  <view class="chips">
   <template v-if="r.status==='pending'">
    <ActionButton class="outline-button" :disabled="busy" @click="decide(r.id,'approve')">已核验，通过认领</ActionButton>
    <ActionButton class="underlink" :disabled="busy" @click="decide(r.id,'reject')">退回申请</ActionButton>
   </template>
   <ActionButton v-else class="underlink" :disabled="busy" @click="decide(r.id,'revoke')">撤销认领</ActionButton>
  </view>
 </view>
</template>
