<script setup lang="ts">
import {computed,ref,onMounted,onBeforeUnmount,watch} from 'vue';
import {costLabels,zoneLabels,venuePhoto,type Place} from '../domain/place';
import ActionButton from './ActionButton.vue';
import AppIcon from './AppIcon.vue';

const props=defineProps<{
 viewMode:'sketch'|'hover';city:string;places:Place[];saved:string[];savedOnly:boolean;
 search:string;district:string;category:string;cost:string;
 districts:string[];categories:string[];loading:boolean;error:string;
}>();
const emit=defineEmits<{
 (e:'city'|'search'|'district'|'category'|'cost',value:string):void;
 (e:'open'|'favorite',value:Place):void;
 (e:'map'|'me'|'contribute'|'savedOnly'|'retry'|'reset'):void;
}>();
const cities=[
 {name:'上海',image:'shanghai',chair:'钢管悬臂椅',color:'#e3331b',hue:0},
 {name:'北京',image:'beijing',chair:'明式圈椅',color:'#bc3226',hue:-5},
 {name:'深圳',image:'shenzhen',chair:'人体工学椅',color:'#204bdf',hue:225},
 {name:'杭州',image:'hangzhou',chair:'竹藤编织椅',color:'#00794b',hue:145},
 {name:'大理',image:'dali',chair:'白族扎染木椅',color:'#29439e',hue:227}
];
const selected=computed(()=>Math.max(0,cities.findIndex(c=>c.name===props.city)));
const slide=ref(selected.value),theme=computed(()=>cities[slide.value]);
const active=computed(()=>cities[selected.value]);
const preview=computed(()=>props.viewMode==='hover'),opened=ref(''),touch=ref(false);
function toTop(){uni.pageScrollTo({scrollTop:0,duration:0})}
const reduced=window.matchMedia('(prefers-reduced-motion: reduce)');
const compact=window.matchMedia('(max-width:760px), (hover:none)');
const paused=ref(reduced.matches);
const failedPhotos=ref(new Set<string>());
function scene(p:Place){return failedPhotos.value.has(p.id)?'':venuePhoto(p)}
function reducedChanged(){paused.value=reduced.matches}
let timer:number|undefined,observer:ResizeObserver|undefined,frame=0;
const root=ref<HTMLElement>(),stage=ref<HTMLElement>(),thread=ref('');
const value=(e:Event)=>(e.target as HTMLSelectElement).value;
function searchChanged(e:Event){
 const input=e as CustomEvent<{value:string}>;
 emit('search',input.detail?.value??(e.target as HTMLInputElement).value);
}
function artIndex(p:Place){
 if(p.type==='咖啡馆')return 2;
 if(p.type==='图书馆')return p.name.includes('书院')?1:Array.from(p.id).reduce((n,c)=>n+c.charCodeAt(0),0)%2;
 return Math.abs(p.drawing||0)%3
}
watch(preview,()=>opened.value='');
function artwork(p:Place){
 if(preview.value&&touch.value)opened.value=opened.value===p.id?'':p.id;
 else emit('open',p);
}
function resize(){touch.value=compact.matches;opened.value='';scheduleLine()}
function schedule(){
 window.clearInterval(timer);
 if(!document.hidden&&!paused.value)timer=window.setInterval(()=>slide.value=(slide.value+1)%cities.length,5500);
}
function move(i:number){slide.value=(i+cities.length)%cities.length;schedule()}
watch(selected,i=>{move(i);opened.value=''});
watch(paused,schedule);
let start=0;
function swipe(e:PointerEvent){const dx=e.clientX-start;if(Math.abs(dx)>40)move(slide.value+(dx<0?1:-1))}
function scheduleLine(){cancelAnimationFrame(frame);frame=requestAnimationFrame(drawLine)}
// The anchor coordinates correspond to the red thread in each cropped ink drawing.
function drawLine(){
 if(!root.value||!stage.value)return;
 const box=root.value.getBoundingClientRect(),hero=stage.value.getBoundingClientRect();
 let x=hero.left-box.left+hero.width*79/1026,y=hero.top-box.top+hero.height*390/460;
 let path='';
 const sketches=root.value.querySelectorAll<HTMLElement>('.cg-sketch');
 sketches.forEach((el,j)=>{
  const i=Number(el.dataset.seat),rect=el.getBoundingClientRect();
  const u=rect.left-box.left+rect.width*[146,121,158][i]/280,v=rect.top-box.top;
  if(j===0&&window.innerWidth<=760){
   const toolbar=root.value!.querySelector('.cg-filters')!.getBoundingClientRect();
   const edge=-box.width*.025,top=toolbar.top-box.top,end=toolbar.bottom-box.top;
   path+='M'+x+' '+y+' Q'+edge+' '+y+' '+edge+' '+top+'V'+end+' Q'+edge+' '+v+' '+u+' '+v;
  }else if(j===0&&props.search){
   // Route the thread through the gap before the count, clear of typed text.
   const search=root.value!.querySelector('.cg-search')!.getBoundingClientRect();
   const count=root.value!.querySelector('.cg-count')!.getBoundingClientRect();
   const gap=(search.right+count.left)/2-box.left,mid=search.top-box.top+search.height/2;
   path+='M'+x+' '+y+' C'+(x-36)+' '+y+' '+gap+' '+(mid-38)+' '+gap+' '+mid+
    ' C'+gap+' '+(mid+38)+' '+(u+28)+' '+(v-36)+' '+u+' '+v;
  }else{
   const bend=Math.min(62,(v-y)*.45);
   path+='M'+x+' '+y+' C'+(x-bend)+' '+(y+bend)+' '+(u+bend*.7)+' '+(v-bend)+' '+u+' '+v;
  }
  x=rect.left-box.left+rect.width*[137,161,70][i]/280;
  y=rect.bottom-box.top;
  if(i===2&&j<sketches.length-1)path+='M'+x+' '+(y-rect.height*.35)+' q16 '+rect.height*.2+' 0 '+rect.height*.35;
 });
 thread.value=path;
}
watch(()=>props.places,()=>{opened.value='';scheduleLine()},{flush:'post'});
onMounted(()=>{
 if(typeof ResizeObserver!=='undefined'){observer=new ResizeObserver(scheduleLine);observer.observe(root.value!)}
 compact.addEventListener?.('change',resize);reduced.addEventListener?.('change',reducedChanged);
 document.addEventListener('visibilitychange',schedule);
 window.addEventListener('resize',resize);
 resize();schedule();
});
onBeforeUnmount(()=>{
 window.clearInterval(timer);cancelAnimationFrame(frame);observer?.disconnect();
 compact.removeEventListener?.('change',resize);reduced.removeEventListener?.('change',reducedChanged);window.removeEventListener('resize',resize);
 document.removeEventListener('visibilitychange',schedule);
});
</script>
<template>
<div ref="root" class="cg" :style="{'--tone':theme.color,'--guide':active.color,'--hue':active.hue+'deg'}">
 <svg class="cg-thread" aria-hidden="true"><path :d="thread" fill="none" stroke="var(--guide)" stroke-width="1.2" /></svg>
 <header>
  <ActionButton class="cg-logo" aria-label="流动工位首页" @click="emit('reset')">
   <svg width="25" height="32" viewBox="0 0 30 34" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M26 7C15 -4 0 6 7 21H26M11 21L5 32M20 21L26 32"/></svg>
   FlowSeat<span>流动工位</span>
  </ActionButton>
  <nav>
   <select aria-label="地点城市" :value="city" @change="emit('city',value($event))"><option v-for="c in cities" :key="c.name" :value="c.name">{{c.name}}</option></select>
   <ActionButton aria-label="我的收藏" :aria-pressed="savedOnly" @click="emit('savedOnly')"><AppIcon name="heart"/><span class="cg-wide">我的收藏</span></ActionButton>
   <ActionButton aria-label="推荐地点" @click="emit('contribute')"><AppIcon name="plus"/><span class="cg-wide">推荐地点</span></ActionButton>
   <ActionButton aria-label="我的账号" @click="emit('me')"><AppIcon name="user-round"/></ActionButton>
  </nav>
 </header>
 <section class="cg-hero" aria-label="城市主题椅轮播">
  <div class="cg-copy"><small>Find your seat. Find your flow.</small><h1>找个地方，<br><em>进入心流<span>。</span></em></h1></div>
  <div class="cg-artwork">
   <div ref="stage" class="cg-stage" @pointerdown="start=$event.clientX;stage?.setPointerCapture($event.pointerId)" @pointerup="swipe">
    <img v-for="(c,i) in cities" :key="c.image" :class="{active:i===slide}" :src="'/static/guide/'+c.image+'.jpg'" :alt="c.name+' · '+c.chair" :aria-hidden="i!==slide" draggable="false"/>
   </div>
   <ActionButton class="cg-visit" :aria-label="'浏览'+theme.name+'工位'" @click="emit('city',theme.name)">
    <em><svg width="15" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.2"><path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.7"/></svg>{{theme.name}}</em><span>{{theme.chair}}</span>
   </ActionButton>
   <div class="cg-dots" role="group" aria-label="切换城市主题椅">
    <ActionButton v-for="(c,i) in cities" :key="c.name" :aria-label="c.name+' · '+c.chair" :aria-current="i===slide" @click="move(i)"><span/></ActionButton>
   </div>
  </div>
 </section>
 <div class="cg-filters">
  <div class="cg-search"><AppIcon name="search"/><input aria-label="搜索地点或片区" :value="search" placeholder="搜索地点或片区" @input="searchChanged"/></div>
  <span class="cg-count" aria-live="polite">{{savedOnly?'收藏 · ':city+' · '}}{{places.length}} 处</span>
  <select aria-label="片区" :value="district" @change="emit('district',value($event))"><option v-for="d in districts" :key="d" :value="d">{{d}}</option></select>
  <select aria-label="空间类型" :value="category" @change="emit('category',value($event))"><option v-for="k in categories" :key="k" :value="k">{{k==='全部类型'?'空间类型':k}}</option></select>
  <select aria-label="费用" :value="cost" @change="emit('cost',value($event))"><option value="all">费用</option><option v-for="(label,k) in costLabels" :key="k" :value="k">{{label}}</option></select>
  <ActionButton class="cg-map" aria-label="地图模式" @click="emit('map')"><AppIcon name="map"/><span class="cg-wide">地图模式</span></ActionButton>
 </div>
 <div class="cg-note">线稿为座位示意，照片来源见地点详情。</div>
 <div v-if="error" class="cg-empty" role="alert">{{error}}<ActionButton @click="emit('retry')">重试</ActionButton></div>
 <div v-else-if="loading" class="cg-empty" role="status">正在读取地点…</div>
 <div v-else-if="!places.length" class="cg-empty">{{savedOnly?'没有符合条件的收藏':'没有符合条件的地点'}}<ActionButton @click="emit('reset')">返回全部地点</ActionButton></div>
 <main v-else :class="{'cg-preview':preview&&!touch}">
  <article v-for="p in places" :key="p.id" class="cg-item">
   <ActionButton class="cg-art" :class="{show:opened===p.id}" :aria-label="p.name+' · 座位示意图'" @click="artwork(p)">
    <img class="cg-sketch" :data-seat="artIndex(p)" :src="'/static/guide/seat'+artIndex(p)+'.jpg'" alt=""/>
    <img v-if="preview&&scene(p)" class="cg-photo" :src="scene(p)" loading="lazy" :alt="p.photoCaption||p.name" @error="failedPhotos.add(p.id)"/>
    <img v-else-if="preview" class="cg-photo" :src="'/static/guide/scene'+artIndex(p)+'.jpg'" alt="空间示意图"/>
    <span v-if="preview">{{scene(p)?(p.photoCaption||p.name)+(p.photoCredit?' · '+p.photoCredit:''):'空间示意图'}}</span>
   </ActionButton>
   <ActionButton class="cg-info" @click="emit('open',p)">
    <span class="cg-area">{{p.district}}　/　{{p.type}}</span>
    <h2>{{p.name}}</h2>
    <span class="cg-address">{{p.seatGuide?.summary||p.workTip||p.address}}</span>
    <span class="cg-meta"><span>{{costLabels[p.cost]}}</span><span>{{p.zones?.map(z=>zoneLabels[z]).join(' · ') || (p.seatGuide?'选座指南':p.discovery?'办公条件待核实':'查看详情 ↗')}}</span></span>
   </ActionButton>
   <ActionButton class="cg-save" :aria-pressed="saved.includes(p.id)" :aria-label="(saved.includes(p.id)?'取消收藏':'收藏')+p.name" @click="emit('favorite',p)">
    <svg width="17" height="21" viewBox="0 0 20 23" stroke="currentColor" :fill="saved.includes(p.id)?'currentColor':'none'" stroke-width="1.5"><path d="M3 2H17V21L10 16L3 21Z"/></svg>
   </ActionButton>
  </article>
 </main>
 <footer><strong>FlowSeat</strong> 移动办公选座指南<ActionButton @click="toTop">回到顶部 ↑</ActionButton></footer>
</div>
</template>
<style scoped>
.cg{background:white;box-shadow:0 0 0 6vw white;position:relative;width:91%;max-width:1440px;margin:auto;font:15px Arial,"PingFang SC",sans-serif;color:#161616}
.cg *{box-sizing:border-box}
.cg header,.cg nav,.cg footer,.cg-filters,.cg-search,.cg-dots,.cg button,.cg-visit em{display:flex;align-items:center;gap:10px}
.cg button{justify-content:center;min-height:40px;white-space:normal;overflow:visible}
.cg button:hover,.cg button[aria-pressed=true]{color:var(--guide)}
.cg :focus-visible{outline:2px solid var(--guide);outline-offset:3px}
.cg header{height:66px;border-bottom:1px solid #ddd;justify-content:space-between}
.cg nav{gap:clamp(12px,2vw,32px);font-size:14px}
.cg-logo{font-size:23px;font-weight:700;letter-spacing:-1.2px}
.cg-logo span{font:500 14px Arial,sans-serif;letter-spacing:.14em;border-left:1px solid #aaa;padding-left:16px;margin-left:5px}
.cg select{appearance:none;font:inherit;color:inherit;cursor:pointer;min-width:0;max-width:9em;height:40px;border:none;border-radius:0;padding:0 17px 0 0;background:transparent url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6'%3E%3Cpath d='M1 1l4 4 4-4' fill='none' stroke='%23222'/%3E%3C/svg%3E") no-repeat right center}
.cg :deep(.app-icon){width:18px;height:18px;flex:none}
.cg-hero{display:grid;grid-template-columns:36% 64%;align-items:center;padding:clamp(26px,3vw,42px) 0}
.cg-copy{position:relative;z-index:1;pointer-events:none}
.cg-copy small{white-space:nowrap;font:italic clamp(14px,1.45vw,21px)/1.2 Georgia,serif}
.cg h1{font-size:clamp(46px,5.3vw,82px);line-height:1.18;font-weight:650;letter-spacing:-.055em;margin:19px 0}
.cg h1 em,.cg-visit em{font:600 1.04em/1.2 "Songti SC","STSong","Noto Serif CJK SC",serif;letter-spacing:.015em}
.cg h1 span{color:var(--tone);font-size:.78em}
.cg-artwork,.cg-stage{position:relative}
.cg-stage{aspect-ratio:1026/460;touch-action:pan-y}
.cg-stage img{width:100%;height:100%;position:absolute;inset:0;opacity:0;transition:opacity .45s;pointer-events:none}
.cg-stage img.active{opacity:1}
.cg-stage:after{content:"";position:absolute;right:0;top:0;width:20%;height:24%;background:white}
.cg .cg-visit{position:absolute;top:0;right:0;display:block;text-align:right;color:#333}
.cg-visit em{font-size:clamp(16px,1.5vw,23px);letter-spacing:.09em;justify-content:flex-end;gap:4px}
.cg-visit span{display:block;font-size:11px;color:#666;letter-spacing:.08em;margin-top:5px}
.cg .cg-visit:hover{color:var(--tone)}
.cg-dots{position:absolute;bottom:-16px;right:-7px;gap:0}
.cg-dots button{min-height:32px;width:14px}
.cg-dots span{width:3px;height:3px;border-radius:50%;background:#bbb}
.cg-dots button[aria-current=true] span,.cg-dots button:hover span{background:var(--tone);transform:scale(1.4)}
.cg-thread{position:absolute;inset:0;width:100%;height:100%;overflow:visible;pointer-events:none;z-index:2}
.cg-filters{border-block:1px solid #cfcfca;gap:clamp(15px,2vw,42px);min-height:58px;font-size:14px}
.cg-search{flex:1;min-width:0}.cg-search :deep(uni-input){flex:1;min-width:0}@media(pointer:coarse){.cg .cg-dots button{width:24px}}
.cg input{min-width:0;flex:1;font:inherit}
.cg-count,.cg-note,.cg-area{font-size:11px;letter-spacing:.04em;color:#666}
.cg-count{white-space:nowrap}
.cg-note{text-align:right;padding-top:12px}
.cg-map{color:var(--guide);white-space:nowrap}
.cg-item{display:grid;align-items:center;grid-template-columns:29% minmax(0,1fr) 40px;gap:5%;padding:clamp(20px,2vw,32px) 0;border-bottom:1px solid #dfdfdc}
.cg-art{position:relative;width:100%;aspect-ratio:1.46}
.cg-sketch{height:100%;width:auto;aspect-ratio:280/270;max-width:100%;position:absolute;filter:hue-rotate(var(--hue))}
.cg-photo{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:0;z-index:3;transition:opacity .28s}
.cg-art span{position:absolute;bottom:4px;right:4px;max-width:96%;overflow-wrap:anywhere;z-index:4;color:#fff;background:#111a;font-size:11px;padding:2px 5px;opacity:0}
.cg-preview .cg-art:is(:hover,:focus-visible) :is(.cg-photo,span),.cg-art.show :is(.cg-photo,span){opacity:1}
.cg .cg-info{display:grid;text-align:left;grid-template-columns:minmax(0,1fr) 8em;column-gap:12px;row-gap:0;align-items:center}
.cg-info>*{grid-column:1}
.cg-area{letter-spacing:.13em}
.cg h2{font-size:clamp(18px,2.1vw,30px);margin:9px 0 6px;font-weight:600;line-height:1.35;letter-spacing:.01em;overflow-wrap:anywhere}
.cg-address{line-height:1.7;color:#454545;font-size:clamp(13px,1.25vw,16px)}
.cg-meta{grid-column:2;grid-row:1/4;display:grid;gap:9px;color:#51514d;font-size:13px}
.cg-empty{padding:70px 0;text-align:center}
.cg-empty button{margin:auto;text-decoration:underline}
.cg footer{font-size:12px;color:#666;padding:20px 0}
.cg footer strong{font:bold italic 16px Georgia,serif;color:#161616}
.cg footer button{margin-left:auto}
@media(max-width:930px){.cg nav,.cg-filters{font-size:13px}.cg select{max-width:7em}.cg .cg-info{grid-template-columns:minmax(0,1fr) 7em}}
@media(max-width:760px){
 .cg header{height:58px}.cg-logo{font-size:20px}.cg nav{gap:12px}.cg .cg-wide,.cg-logo span{display:none}
 .cg-hero{display:block;padding:24px 0 30px}.cg h1{font-size:40px;margin:12px 0}.cg-artwork{margin-top:12px}
 .cg .cg-visit{top:-7px}.cg-visit em{font-size:15px}.cg-visit span{font-size:10px;letter-spacing:0;margin-top:3px}.cg-dots{bottom:-24px}
 .cg-filters{flex-wrap:wrap;gap:6px;justify-content:space-between;padding:8px 0}
 .cg-filters:after{content:"";order:1;width:100%;height:0;border-top:1px solid #eee}
 .cg-filters select,.cg-map{order:2;max-width:27%;padding-right:12px}.cg-filters .cg-map{padding:0}
 .cg-search{flex:1 1 58%;height:38px}.cg-count{flex:none}.cg-note{font-size:10px}
 .cg-item{grid-template-columns:32% minmax(0,1fr) 30px;gap:3%;padding:22px 0}
 .cg-art{aspect-ratio:1.05}.cg-sketch{height:auto;width:100%}
 .cg .cg-info{display:block}.cg h2{font-size:18px}.cg-address{font-size:12px}
 .cg-area{font-size:10px;letter-spacing:1px}.cg-meta{display:flex;gap:8px;flex-wrap:wrap;font-size:11px;margin-top:10px}
 .cg-save{align-self:start}.cg footer{font-size:11px;gap:6px}
}
@media(max-width:360px){.cg nav{gap:7px}.cg-filters{font-size:12px;gap:3px}.cg-logo{font-size:18px}.cg .cg-logo{gap:4px}}
@media(prefers-reduced-motion:reduce){.cg *{transition:none!important}}
</style>
