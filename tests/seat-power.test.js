const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const vm=require('node:vm');
const ts=require('../apps/client/node_modules/typescript');
const vue=require('../apps/client/node_modules/vue');

function create({question,seatGuide,resume=false,storage=new Map(),uid='u',visits=[],request=async()=>{}}={}){
 const src=readFileSync('apps/client/src/components/SeatPower.vue','utf8').split('<script setup lang="ts">')[1].split('</script>')[0].replace(/^import .*$/gm,'');
 const js=ts.transpileModule(src+';globalThis.power={field,prompt,sent,expanded,skip,answer,navigate,busy,message}',{compilerOptions:{target:ts.ScriptTarget.ES2020}}).outputText;
 const events={},emitted=[],calls=[];
 let mount,unmount;
 const target={addEventListener:(k,f)=>events[k]=f,removeEventListener:k=>delete events[k]};
 const session=vue.ref(uid?{userId:uid,displayName:'Test'}:null);
 const scope={...vue,session,defineExpose:obj=>scope.exposed=obj,defineProps:()=>({place:{id:'here',seatGuide},clock:Date.now(),visits,resume,question}),defineEmits:()=>k=>emitted.push(k),
   onMounted:f=>mount=f,onBeforeUnmount:f=>unmount=f,window:target,document:{...target,hidden:false,getElementById:()=>({scrollIntoView:()=>events.scrolled=true})},
   uni:{pageScrollTo(){},getStorageSync:k=>storage.get(k),setStorageSync:(k,v)=>storage.set(k,v)},openLocation(){},
   ApiError:class extends Error{},errorMessage:e=>e.message,request:(...args)=>{calls.push(args);return request(...args)}};
 vm.runInNewContext(js,scope);
 mount();
 return {...scope.power,...scope.exposed,session,events,emitted,calls,unmount};
}
test('指南的主动入口展开并定位座位问题，已反馈者不再展开',async()=>{
 const c=create({seatGuide:{},question:'wifi'});
 await c.ask();assert.equal(c.expanded.value,true);assert.equal(c.events.scrolled,true);
 c.skip();await c.ask();assert.equal(c.expanded.value,true);
 await c.answer('connected');c.skip();await c.ask();assert.equal(c.expanded.value,false);
});
test('高德返回时才自动询问，当天跳过后再次返回不展开，不产生反馈',()=>{
 const storage=new Map();
 const first=create({storage});
 first.events.focus();assert.equal(first.expanded.value,false);
 first.navigate();assert.equal(first.expanded.value,false);
 first.events.focus();assert.equal(first.expanded.value,true);
 first.skip();assert.equal(first.expanded.value,false);
 first.unmount();assert.equal(Object.keys(first.events).length,0);
 const next=create({storage});next.navigate();next.events.pageshow();
 assert.equal(next.expanded.value,false);
 assert.equal(first.calls.length+next.calls.length,0);
});
test('未登录、未设置署名和已反馈不重复提交，快速双击只发一条，服务失败可重试',async()=>{
 const a=create({uid:''});await a.answer('available');a.session.value={userId:'u',displayName:''};await a.answer('available');
 assert.equal(a.calls.length,0);
 const b=create({visits:[{kind:'seat-power',date:new Date(Date.now()+8*3600000).toISOString().slice(0,10),own:true}]});
 await b.answer('available');assert.equal(b.calls.length,0);
 let attempts=0;
 const c=create({request:async()=>{if(!attempts++)throw Error('网络未连接')}});
 await c.answer('not-found');assert.equal(c.message.value,'网络未连接');assert.equal(c.busy.value,false);
 await Promise.all([c.answer('not-found'),c.answer('available')]);
 assert.equal(c.calls.length,2);
 assert.deepEqual(JSON.parse(JSON.stringify(c.calls[1])),['places/here/seat-power','POST',{value:'not-found'}]);
 assert.equal(c.sent.value,true);assert.deepEqual(c.emitted,['submitted']);
});
function runPage(source,scope){
 const js=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2020}}).outputText;
 vm.runInNewContext(js,scope);return scope;
}
test('跨地点、切账号、同地点先后刷新或销毁后，旧社区响应不能串写供电体验、空位与闭店数',async()=>{
 const source=readFileSync('apps/client/src/pages/index/index.vue','utf8');
 const requests=[];let envUnload;
 const env=runPage(source.slice(source.indexOf('let communitySequence='),source.indexOf('function contribute()')),{
  watch:vue.watch,session:vue.ref({userId:'a'}),place:vue.ref({id:'1'}),places:vue.ref([{id:'1'},{id:'2'}]),
  feedback:vue.ref({visits:[]}),closureCount:vue.ref(0),onUnload:fn=>envUnload=fn,
  request:()=>new Promise(resolve=>requests.push(resolve))
 });
 const response=id=>({question:id==='2'?'desk':'wifi',visits:[{id,kind:'seat-power',own:true}],seat:{status:id},closureReports:Number(id)});
 const a=env.community();env.place.value={id:'2'};const b=env.community();
 requests[1](response('2'));await b;requests[0](response('1'));await a;
 assert.equal(env.feedback.value.visits[0].id,'2');assert.equal(env.feedback.value.question,'desk');assert.equal(env.closureCount.value,2);
 assert.equal(env.places.value[1].seat.status,'2');assert.equal(env.places.value[0].seat,undefined);
 const c=env.community();env.session.value={userId:'b'};requests[2](response('3'));await c;
 assert.equal(env.feedback.value.visits.length,0);assert.equal(env.closureCount.value,0);
 const d=env.community(),e=env.community();requests[4](response('5'));await e;requests[3](response('4'));await d;
 assert.equal(env.feedback.value.visits[0].id,'5');
 const f=env.community();envUnload();requests[5](response('6'));await f;
 assert.equal(env.feedback.value.visits[0].id,'5');assert.equal(env.closureCount.value,5);
});
test('只从供电入口完成署名才回到原地点并展开问题，普通账号入口及非法跳转参数不触发',async()=>{
 const source=readFileSync('apps/client/src/pages/me/index.vue','utf8');
 const script=source.split('<script setup lang="ts">')[1].split('</script>')[0].replace(/^import .*$/gm,'');
 for(const powerPlace of ['guide-hz-city',undefined,'https://example.org/','bad&query']){
  const urls=[];let load,show,hasProfile=false;
  const session=vue.ref(null);
  const env=runPage(script,{ref:vue.ref,session,readView:()=>'',cities:[],onLoad:f=>load=f,onShow:f=>show=f,
   loadSession:async()=>session.value={userId:'u',displayName:hasProfile?'署名':''},notify(){},
   request:async()=>{hasProfile=true;},uni:{reLaunch:o=>urls.push(o.url)}});
  load({powerPlace});await show();assert.equal(urls.length,0);
  await env.saveProfile();await show();
  assert.deepEqual(urls,powerPlace==='guide-hz-city'?['/pages/index/index?id=guide-hz-city&power=1']:[]);
 }
 const power=create({resume:true});assert.equal(power.expanded.value,true);assert.equal(power.events.scrolled,true);
 assert.equal(create().expanded.value,false);
});
test('指南反馈逐题匹配选项，旧版、非指南或未知题型回退到供电',async()=>{
 for(const [question,options] of Object.entries({power:['available','not-found'],quiet:['quiet','noisy'],wifi:['connected','failed'],desk:['fits','tight']})){
  for(const value of options){
   const c=create({question,seatGuide:{}});
   assert.equal(c.field.value,question);
   assert.deepEqual(Array.from(c.prompt.value.options,o=>o[0]),options);
   await c.answer('invalid');assert.equal(c.calls.length,0);
   await c.answer(value);assert.equal(c.calls.length,1);
   assert.deepEqual(JSON.parse(JSON.stringify(c.calls[0][2])),question==='power'?{value}:{field:question,value});
  }
 }
 for(const inputs of [{question:'quiet'},{question:'constructor',seatGuide:{}},{seatGuide:{}}]){
  assert.equal(create(inputs).field.value,'power');
 }
});
test('同一地点当天已有旧版供电反馈时不再提交其他题目',async()=>{
 const visits=[{kind:'seat-power',own:true,date:new Date(Date.now()+8*3600000).toISOString().slice(0,10)}];
 const c=create({question:'desk',seatGuide:{},visits});
 await c.answer('fits');assert.equal(c.sent.value,true);assert.equal(c.calls.length,0);
});
test('维护资料与旧确认链接分流，提交只发选中项，返回原详情且不能混合身份入口',async()=>{
 const source=readFileSync('apps/client/src/pages/merchant/index.vue','utf8');
 const script=source.split('<script setup lang="ts">')[1].split('</script>')[0].replace(/^import .*$/gm,'');
 const field={key:'wifi',current:null};
 for(const [query,path] of [[{managed:'guide-bj-city'},'managed/guide-bj-city'],[{token:'abcdef'},'merchant/abcdef'],[{managed:'../x'},null],[{managed:'x',token:'abcdef'},null]]){
  const calls=[],routes=[];let load;
  const env=runPage(script+';globalThis.page={contact,error,done}',{...vue,onLoad:f=>load=f,
   errorMessage:e=>e.message,notify:msg=>assert.fail(msg),uni:{reLaunch:o=>routes.push(o.url)},
   request:async(...args)=>{calls.push(args);return {place:{name:'图书馆'},fields:[field,{key:'entry',current:null}]}}});
  await load(query);
  if(!path){assert.equal(calls.length,0);assert.ok(env.page.error.value);continue;}
  env.pickMode(field,'fix');env.choose('wifi',false);env.page.contact.value='服务台';
  await env.submit();await env.submit();
  assert.equal(env.page.done.value,true);
  assert.deepEqual(JSON.parse(JSON.stringify(calls)),[[path],[path,'POST',{answers:{wifi:false},contact:'服务台',note:''}]]);
  env.returnToPlace();assert.deepEqual(routes,query.managed?['/pages/index/index?id=guide-bj-city']:[]);
 }
});
test('座位反馈仅呈现有效题目，逐题区分有限样本，零人不显示统计或评分',async()=>{
 const source=readFileSync('apps/client/src/components/FeedbackTrust.vue','utf8');
 const script=source.split('<script setup lang="ts">')[1].split('</script>')[0].replace(/^import .*$/gm,'');
 const render=vue.compile(source.split('<template>')[1].split('</template>')[0],{isCustomElement:tag=>['view','text'].includes(tag)});
 async function show(trust,canAnswer=true){
  const scope=runPage(script+';globalThis.rows=rows',{computed:vue.computed,defineProps:()=>({trust,canAnswer}),defineEmits:()=>()=>{}});
  const app=vue.createSSRApp({render,setup:()=>({rows:scope.rows,canAnswer,emit(){}})});
  app.component('ActionButton',{render(){return vue.h('button',this.$slots.default());}});
  return require('../apps/client/node_modules/vue/server-renderer').renderToString(app);
 }
 const empty=await show({});
 assert.match(empty,/近 30 天暂无已审核的座位反馈/);assert.match(empty,/反馈座位体验/);assert.doesNotMatch(empty,/样本有限|供电/);
 const sample=await show({power:{positive:1,negative:1,latest:'2027-01-02'},wifi:{positive:0,negative:3,latest:'2027-01-03'}},false);
 assert.match(sample,/1 人能接电 · 1 人没找到插座/);assert.match(sample,/2027-01-02 · 样本有限/);
 assert.match(sample,/0 人连上 Wi-Fi · 3 人试过没连上/);assert.doesNotMatch(sample,/2027-01-03 · 样本有限|声音|桌面|评分|反馈座位体验/);
});
