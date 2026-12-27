const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const vm = require('node:vm');
const ts = require('../apps/client/node_modules/typescript');
const vue = require('../apps/client/node_modules/vue');

// Run the H5 setup code with Vue's own reactivity and a controlled clock.
function setup(file, bindings, context) {
  const source = readFileSync('apps/client/src/'+file,'utf8')
    .split('<script setup lang="ts">')[1].split('</script>')[0]
    .replace(/^import .*$/gm,'')
    .replace(/\/\/ #ifndef H5[\s\S]*?\/\/ #endif/g,'');
  const js = ts.transpileModule(source+'\n;globalThis.result={'+bindings+'}', {
    compilerOptions:{target:ts.ScriptTarget.ES2020}
  }).outputText;
  const {ref,computed,watch,nextTick} = vue;
  const scope = {ref,computed,watch,nextTick,...context};
  vm.runInNewContext(js,scope);
  return scope.result;
}
function guide({compact=false,reduced=false}={}) {
  const props = vue.reactive({city:'上海',viewMode:'sketch',places:[{id:'tencent-2138397045690600724',name:'北外滩街道图书馆',type:'图书馆'}]});
  const events=[], timers=new Set(), document={hidden:false};
  let mount, unmount;
  const api=setup('components/CityGuide.vue','theme,active,move,paused,artwork,opened',{
    defineProps:()=>props, defineEmits:()=>((...args)=>events.push(args)),
    onMounted:fn=>mount=fn,onBeforeUnmount:fn=>unmount=fn,
    requestAnimationFrame:()=>0,cancelAnimationFrame(){},
    document:Object.assign(document,{addEventListener(k,f){this[k]=f},removeEventListener(k){delete this[k]}}),
    window:{
      matchMedia:q=>({matches:q.includes('reduced-motion')?reduced:compact}),
      setInterval(fn){timers.add(fn);return fn},clearInterval:fn=>timers.delete(fn),
      addEventListener(){},removeEventListener(){}
    }
  });
  mount();
  return {...api,props,events,timers,document,unmount};
}
test('主题椅自动轮播与选城独立，手动翻页不重复启动定时器，隐藏和卸载停播',async()=>{
  const g=guide();
  const tick=()=>{assert.equal(g.timers.size,1);g.timers.values().next().value()};
  for(const name of ['北京','深圳','杭州','大理','上海']){
    tick();
    assert.equal(g.theme.value.name,name);
    assert.equal(g.active.value.name,'上海');
  }
  g.move(4);tick();
  assert.equal(g.theme.value.name,'上海');
  assert.deepEqual(g.events,[]);
  g.props.city='杭州';
  await vue.nextTick();
  assert.equal(g.theme.value.name,'杭州');
  g.document.hidden=true;g.document.visibilitychange();
  assert.equal(g.timers.size,0);
  g.document.hidden=false;g.document.visibilitychange();
  g.paused.value=true;
  await vue.nextTick();
  assert.equal(g.timers.size,0);
  g.paused.value=false;
  await vue.nextTick();
  tick();
  g.unmount();
  assert.equal(g.timers.size,0);
  const quiet=guide({reduced:true});
  assert.equal(quiet.timers.size,0);
  quiet.unmount();
});
test('窄屏默认打开真实地点，预览模式点按切图，切换列表后清除旧预览',async()=>{
  const g=guide({compact:true}), p=g.props.places[0];
  g.artwork(p);
  assert.deepEqual(g.events,[['open',p]]);
  g.props.viewMode='hover';
  await vue.nextTick();
  g.artwork(p);
  assert.equal(g.opened.value,p.id);
  g.artwork(p);
  assert.equal(g.opened.value,'');
  g.artwork(p);
  g.props.places=[];
  await vue.nextTick();
  assert.equal(g.opened.value,'');
  assert.equal(g.events.length,1);
  g.unmount();
});

function domain(name){
  const source=readFileSync('apps/client/src/domain/'+name+'.ts','utf8');
  const exports={};
  vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{
    target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS
  }}).outputText,{exports});
  return exports;
}
test('功能首页默认兼容原上海记录，跨城重置筛选，收藏仅在服务端成功后更新',async()=>{
  const routes=[], requests=[], errors=[], session=vue.ref(null);
  const g=setup('pages/index/index.vue',
    'places,filtered,search,guideDistricts,changeCity,showMap,showGuide,guideSaved,save,saved,savedOnly,open,contribute,mode,place,goSaved,missingPlace,routeLoading',{
      ...domain('guide'),...domain('place'),session,
      onLoad(){},onShow(){},onHide(){},onUnload(){},window:{addEventListener(){}},
      uni:{navigateTo:({url})=>routes.push(decodeURIComponent(url)),reLaunch:({url})=>routes.push(decodeURIComponent(url)),pageScrollTo(){}},
      notify:e=>errors.push(e),errorMessage:e=>e.message,
      request:async(...args)=>{if(!session.value)throw Error('需要登录');requests.push(args)}
    });
  const sh={id:'tencent-2138397045690600724',name:'北外滩街道图书馆',district:'虹口',type:'图书馆',zones:[],demo:false};
  const bj=require('../site-preview/data/city-libraries.json').find(p=>p.city==='北京');
  const {amapLocationLink}=domain('place');
  assert.equal(new URL(amapLocationLink(bj)).searchParams.get('position'),bj.location.lng+','+bj.location.lat);
  assert.equal(new URL(amapLocationLink({...bj,location:undefined})).searchParams.get('city'),'北京');
  g.places.value=[sh,bj];
  const ids=()=>Array.from(g.filtered.value,p=>p.id);
  assert.deepEqual(ids(),[sh.id]);
  g.guideSaved();
  assert.equal(routes.pop(),'/pages/me/index');
  await g.save(sh.id);
  assert.deepEqual(errors,['需要登录']);
  assert.equal(g.saved.value.length,0);
  session.value={name:'user'};
  await g.save(sh.id);
  assert.equal(requests[0][0],'saved/'+sh.id);
  assert.equal(requests[0][1],'PUT');
  assert.equal(requests[0][2].saved,true);
  g.guideSaved();
  assert.deepEqual(ids(),[sh.id]);
  g.search.value='不存在的地点';
  assert.deepEqual(ids(),[]);
  g.changeCity('北京');
  assert.deepEqual(ids(),[bj.id]);
  assert.deepEqual(Array.from(g.guideDistricts.value),['全部片区',bj.district]);
  g.contribute();
  assert.match(routes.pop(),/city=北京/);
  g.open(bj.id);
  assert.ok(routes.pop().endsWith('id='+bj.id));
  g.guideSaved();
  assert.deepEqual(ids(),[]);
  g.changeCity('上海');
  g.showMap();
  assert.equal(g.showGuide.value,false);
  assert.equal(g.mode.value,'map');
  assert.deepEqual(ids(),[sh.id]);
  // Open an external detail link from a fresh page, whose list defaults to Shanghai.
  g.place.value=bj;
  g.contribute();
  assert.match(routes.pop(),/city=北京/);
  g.goSaved();
  assert.equal(routes.pop(),'/pages/index/index?saved=1&city=北京');
  g.place.value=undefined;
  for(const status of [g.missingPlace,g.routeLoading]){
    status.value=true;
    g.goSaved();
    assert.equal(routes.pop(),'/pages/index/index?saved=1&city=上海');
    status.value=false;
  }
});
