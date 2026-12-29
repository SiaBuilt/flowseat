const {test}=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {readFileSync,existsSync}=require('node:fs');
const {pathToFileURL}=require('node:url');
const {resolve}=require('node:path');
const prefix=existsSync('server/api.mjs')?'':'site-preview/';
const officeFacts=JSON.parse(readFileSync(prefix+'data/office-facts.json','utf8'));
const citySeeds=JSON.parse(readFileSync(prefix+'data/city-libraries.json','utf8'));
const visibleCount=42+citySeeds.length;
let api;
const discoveryReady=import(pathToFileURL(resolve(prefix+'server/discovery.mjs')).href);
const ready=import(pathToFileURL(resolve(prefix+'server/api.mjs')).href).then(m=>api=m.handle);
function database(){const raw=new DatabaseSync(':memory:');raw.exec(readFileSync(prefix+'drizzle/0000_mixed_talkback.sql','utf8'));raw.exec(readFileSync(prefix+'drizzle/0002_merchant_links.sql','utf8'));return{exec(sql){raw.exec(sql);},prepare(sql){return{bind(...args){const p=raw.prepare(sql);return{first:async()=>p.get(...args)||null,all:async()=>({results:p.all(...args)}),run:async()=>p.run(...args),execute:()=>p.run(...args)}}}},async batch(items){raw.exec('BEGIN');try{const result=items.map(p=>p.execute());raw.exec('COMMIT');return result;}catch(e){raw.exec('ROLLBACK');throw e;}}};}
const today=()=>new Date(Date.now()+8*3600000).toISOString().slice(0,10);
const place=()=>({name:'测试工作空间',address:'上海市静安区测试路 123 号',district:'静安',type:'咖啡馆',cost:'purchase',budget:'¥30',basis:'一杯饮品',sourceUrl:'https://merchant.example/place',sourceDate:today(),laptopFriendly:true,deskFits:true,hours:'09:00—18:00',entry:'直接进入',evidence:Object.fromEntries(['laptopFriendly','deskFits','cost','hours'].map(f=>[f,{kind:'official',url:'https://merchant.example/place',date:today(),note:'已逐项核对具体规则'}]))});
async function setup(){
 await ready;
 const db=database();
 // Claim state is also named status. Keep the HTTP code separate from the response body.
 const callRaw=async(path,method='GET',body,uid='a',origin='https://flowseat.example')=>{
  const headers={'Content-Type':'application/json',Origin:origin};
  if(uid)headers['oai-authenticated-user-id']=uid;
  const request=new Request('https://flowseat.example/api/'+path,{method,headers,...(body?{body:JSON.stringify(body)}:{})});
  const response=await api(request,{db,seedDiscovery:false,reviewerIds:'owner'});
  return {body:await response.json(),status:response.status};
 };
 const call=async(...args)=>{
  const {body,status}=await callRaw(...args);
  return {...body,status};
 };
 for(const id of ['a','b','owner'])assert.equal((await call('me','PUT',{displayName:'用户'+id},id)).status,200);
 return {db,call,callRaw};
}
async function published(call){const p=await call('submissions','POST',place());assert.equal(p.status,201);const r=await call('review/place/'+p.id,'POST',{action:'approve',note:'已核对公开来源与两项办公门槛'},'owner');assert.equal(r.status,200);return p.id;}
test('真实接口默认拒绝匿名写入、前端伪造审核角色和跨站写入',async()=>{const{call}=await setup();assert.equal((await call('submissions','POST',place(),'')).status,401);assert.equal((await call('review-queue','GET',undefined,'a')).status,403);assert.equal((await call('me','PUT',{displayName:'测试用户',canReview:true},'a','https://evil.example')).status,403);assert.equal((await call('me','PUT',{displayName:'测试用户',canReview:true},'a')).status,200);assert.equal((await call('me','GET',undefined,'a')).user.canReview,false);});
test('投稿审核前不公开，拒绝重复门店和未确认电脑门槛',async()=>{const{call}=await setup();const p=await call('submissions','POST',{...place(),deskFits:false});assert.equal(p.status,201);assert.deepEqual((await call('places')).places,[]);assert.equal((await call('review/place/'+p.id,'POST',{action:'approve',note:'尝试绕过条件'},'owner')).status,400);assert.equal((await call('submissions','POST',place())).status,409);assert.equal((await call('submissions/'+p.id,'PUT',place(),'b')).status,404);assert.equal((await call('submissions/'+p.id,'PUT',place(),'a')).status,200);assert.equal((await call('review/place/'+p.id,'POST',{action:'approve',note:'两项条件已核对'},'owner')).status,200);assert.equal((await call('places')).places.length,1);});
test('收藏按账号隔离，隐藏后旧链接和收藏均不泄露地点',async()=>{const{call}=await setup(),id=await published(call);assert.equal((await call('saved/'+id,'PUT',{saved:true},'a')).status,200);assert.deepEqual((await call('saved','GET',undefined,'b')).ids,[]);await call('review/place/'+id,'POST',{action:'hide',note:'等待进一步核对'},'owner');assert.equal((await call('places/'+id)).status,404);assert.deepEqual((await call('saved','GET',undefined,'a')).ids,[]);});
test('坐满不会闭店，空位使用服务端时间并自动过期',async()=>{const{call,db}=await setup(),id=await published(call);await call('places/'+id+'/seats','POST',{status:'full',at:9999999999999});assert.equal((await call('places/'+id)).status,200);const c=await call('places/'+id+'/community');assert.equal(c.seat.status,'full');assert.ok(c.seat.at<9999999999999);await db.prepare('UPDATE seats SET at=?').bind(Date.now()-3600001).run();assert.equal((await call('places/'+id+'/community')).seat,null);});
test('体验需审核，不能自赞，其他账号的有帮助去重',async()=>{const{call}=await setup(),id=await published(call);const r=await call('places/'+id+'/reviews','POST',{date:today(),period:'下午',text:'插座好找，椅子舒适，环境安静。',spend:35});assert.equal(r.status,201);assert.equal((await call('places/'+id+'/community','GET',undefined,'b')).visits.length,0);await call('review/review/'+r.id,'POST',{action:'approve',note:'内容符合到访体验要求'},'owner');assert.equal((await call('reviews/'+r.id+'/helpful','PUT',{active:true},'a')).status,400);await call('reviews/'+r.id+'/helpful','PUT',{active:true},'b');await call('reviews/'+r.id+'/helpful','PUT',{active:true},'b');assert.equal((await call('places/'+id+'/community')).visits[0].helps,1);});
test('闭店需要两位用户且来源去重；恢复会清除旧有效反馈',async()=>{const{call}=await setup(),id=await published(call);const report=sourceUrl=>({kind:'closed',reason:'怀疑永久闭店',date:today(),detail:'现场发布了停止营业通知，需要核对。',sourceUrl});await call('places/'+id+'/report','PUT',report('https://merchant.example/notice?share=1'),'a');await call('places/'+id+'/report','PUT',report('https://merchant.example/notice?share=2'),'a');assert.equal((await call('places/'+id)).status,200);await call('places/'+id+'/report','PUT',report('https://merchant.example/notice?share=3'),'b');assert.equal((await call('places/'+id)).status,200);await call('places/'+id+'/report','PUT',report('https://other.example/closure'),'b');assert.equal((await call('places/'+id)).status,404);await call('review/place/'+id,'POST',{action:'restore',note:'核对到新的恢复营业证据'},'owner');assert.equal((await call('places/'+id+'/community')).closureReports,0);await call('places/'+id+'/report','PUT',report('https://merchant.example/new-notice'),'a');assert.equal((await call('places/'+id)).status,200);});
test('日期、链接与费用未知条件不会被误录为已确认',async()=>{const{call}=await setup();assert.equal((await call('submissions','POST',{...place(),sourceUrl:'javascript:alert(1)'})).status,400);assert.equal((await call('submissions','POST',{...place(),sourceDate:'2026-02-30'})).status,400);assert.equal((await call('submissions','POST',{...place(),cost:'free',budget:'¥35'})).status,400);});

test('公开线索导入仅审核员可用、保持待审核并按资料整理署名',async()=>{const{call,db}=await setup();assert.equal((await call('seed-candidates','POST',{},'a')).status,403);await db.prepare('DELETE FROM profiles WHERE uid=?').bind('owner').run();const r=await call('seed-candidates','POST',{},'owner');assert.equal(r.status,200);assert.equal(r.inserted,6);assert.deepEqual((await call('places')).places,[]);const queue=await call('review-queue','GET',undefined,'owner');assert.equal(queue.places.length,6);assert.ok(queue.places.every(p=>p.contributor==='FlowSeat 资料整理'));assert.equal((await call('seed-candidates','POST',{},'owner')).inserted,0);});

test('列表同步最新一小时空位，排除过期和未来数据',async()=>{
 const{call,db}=await setup(),id=await published(call);
 await call('places/'+id+'/seats','POST',{status:'busy'},'a');
 assert.equal((await call('places')).places[0].seat.status,'busy');
 await db.prepare('UPDATE seats SET at=?').bind(Date.now()-3600001).run();
 assert.equal((await call('places')).places[0].seat,undefined);
 await db.prepare('UPDATE seats SET at=?').bind(Date.now()+60000).run();
 assert.equal((await call('places')).places[0].seat,undefined);
 await call('places/'+id+'/seats','POST',{status:'full'},'b');
 assert.equal((await call('places')).places[0].seat.status,'full');
});
test('地点坐标需要上海 GCJ-02，提交和审核保留坐标',async()=>{
 const{call}=await setup();
 for(const location of [{lng:121.47,lat:null,system:'GCJ-02'},{lng:'121.47',lat:31.23,system:'GCJ-02'},{lng:121.47,lat:31.23,system:'WGS84'},{lng:116.4,lat:39.9,system:'GCJ-02'}])assert.equal((await call('submissions','POST',{...place(),location})).status,400);
 const r=await call('submissions','POST',{...place(),location:{lng:121.4701234,lat:31.2305678,system:'GCJ-02'}});
 assert.equal(r.status,201);assert.equal((await call('places')).places.length,0);
 const pending=(await call('review-queue','GET',undefined,'owner')).places.find(p=>p.id===r.id);
 assert.deepEqual(pending.location,{lng:121.470123,lat:31.230568,system:'GCJ-02'});
 await call('review/place/'+r.id,'POST',{action:'approve',note:'来源及地图坐标已核对'},'owner');
 assert.deepEqual((await call('places/'+r.id)).place.location,pending.location);
});
test('公开候选迁移可重复执行，不改动已有审核结果或重复导入',async()=>{
 const{call,db}=await setup();await call('seed-candidates','POST',{},'owner');
 const before=(await call('review-queue','GET',undefined,'owner')).places;
 const id=before[0].id;await call('review/place/'+id,'POST',{action:'reject',note:'保留本次退回结果'},'owner');
 const migration=readFileSync(prefix+'drizzle/0001_public_candidates.sql','utf8');db.exec(migration);db.exec(migration);
 assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM places').bind().first()).n,6);
 assert.equal((await db.prepare('SELECT status FROM places WHERE id=?').bind(id).first()).status,'rejected');
 assert.deepEqual((await call('places')).places,[]);
});
test('空库迁移六条线索全部待审核，旧咖啡馆线索不自动通过',async()=>{
 const{call,db}=await setup();db.exec(readFileSync(prefix+'drizzle/0001_public_candidates.sql','utf8'));
 const queue=await call('review-queue','GET',undefined,'owner');assert.equal(queue.places.length,6);
 assert.ok(queue.places.every(p=>p.reviewStatus==='pending'&&p.contributor==='FlowSeat 资料整理'));
 const cafes=queue.places.filter(p=>p.type==='咖啡馆');assert.equal(cafes.length,2);
 for(const p of cafes)assert.equal((await call('review/place/'+p.id,'POST',{action:'approve',note:'试图直接发布历史线索'},'owner')).status,400);
 assert.deepEqual((await call('places')).places,[]);
});

test('上架和恢复必须具备近期逐项证据与费用时间进入条件',async()=>{
 const {call}=await setup();const input=place();delete input.evidence;
 const r=await call('submissions','POST',input);
 assert.equal((await call('review/place/'+r.id,'POST',{action:'approve',note:'尚无逐项依据'},'owner')).status,400);
 const queue=await call('review-queue','GET',undefined,'owner');assert.ok(queue.places[0].publicationIssues.some(x=>x.includes('逐项依据')));
 for(const patch of [{cost:'unknown'},{hours:'开放时间待确认'},{entry:'进入方式待确认'},{evidence:Object.fromEntries(Object.entries(place().evidence).map(([k,v])=>[k,{...v,date:'2020-01-01'}]))}]){
  assert.equal((await call('submissions/'+r.id,'PUT',{...place(),...patch})).status,200);
  assert.equal((await call('review/place/'+r.id,'POST',{action:'approve',note:'不能绕过核实'},'owner')).status,400);
 }
 assert.equal((await call('submissions/'+r.id,'PUT',place())).status,200);
 assert.equal((await call('review/place/'+r.id,'POST',{action:'approve',note:'逐项核对完成'},'owner')).status,200);
 assert.equal((await call('places/'+r.id)).place.evidence.cost.kind,'official');
 assert.equal((await call('places/'+r.id+'/parking')).state,'no-location');
 await call('review/place/'+r.id,'POST',{action:'hide',note:'需要重新核对'},'owner');
 assert.equal((await call('places/'+r.id+'/parking')).status,404);
});
test('证据白名单与零插座支持，不接受伪造审核状态',async()=>{
 const {call}=await setup();let p=place();p.evidence.cost.kind='verified';assert.equal((await call('submissions','POST',p)).status,400);
 p=place();p.plugs='0 个';p.evidence.cost.reviewed=true;
 const r=await call('submissions','POST',p);assert.equal(r.status,201);
 const q=await call('review-queue','GET',undefined,'owner');assert.equal(q.places[0].plugs,'0 个');assert.equal(q.places[0].evidence.cost.reviewed,undefined);
});

const daysAgo=n=>new Date(Date.now()+8*3600000-n*86400000).toISOString().slice(0,10);
test('到访核对先审核，保留原始依据与字段值，每人每天一次',async()=>{
 const {db,call}=await setup();const input=place();
 for(const key of Object.keys(input.evidence))input.evidence[key]={...input.evidence[key],date:daysAgo(10)};
 const p=await call('submissions','POST',input);assert.equal(p.status,201);
 assert.equal((await call('review/place/'+p.id,'POST',{action:'approve',note:'已核对来源与两项门槛'},'owner')).status,200);
 const before=(await call('places/'+p.id)).place;
 assert.equal((await call('places/'+p.id+'/confirm','POST',{fields:['cost','hours','laptopFriendly'],note:'三项一起核对'})).status,400);
 assert.equal((await call('places/'+p.id+'/confirm','POST',{fields:['cost','bogus'],note:'未知信息项'})).status,400);
 const saved=await call('places/'+p.id+'/confirm','POST',{fields:['cost','hours'],note:'18:10 仍在营业，吧台可充电'});
 assert.equal(saved.status,200);assert.equal(saved.saved,true);assert.equal(saved.status===200,true);
 assert.deepEqual((await call('places/'+p.id)).place.evidence,before.evidence);assert.equal((await call('places/'+p.id)).place.confirmations,undefined);
 assert.equal((await call('review/review/'+saved.id,'POST',{action:'approve',note:'核对内容与当前条件一致'},'owner')).status,200);
 const after=(await call('places/'+p.id)).place;
 assert.equal(after.cost,before.cost);assert.equal(after.hours,before.hours);
 assert.deepEqual(after.evidence,before.evidence);assert.equal(after.confirmations.cost.kind,'visit');assert.equal(after.confirmations.cost.date,today());
 assert.equal(after.publicationIssues.length,0);
 assert.equal((await call('places/'+p.id+'/confirm','POST',{fields:['cost'],note:'同一天再次核对'})).saved,false);
 assert.equal((await call('places/'+p.id+'/confirm','POST',{fields:['cost'],note:'未登录核对'},'')).status,401);
 const raw=JSON.parse((await db.prepare('SELECT payload FROM places WHERE id=?').bind(p.id).first()).payload);raw.hours='开放时间待确认';
 await db.prepare('UPDATE places SET payload=? WHERE id=?').bind(JSON.stringify(raw),p.id).run();
 assert.equal((await call('places/'+p.id+'/confirm','POST',{fields:['hours'],note:'未知字段不能核对'})).status,400);
 const queue=await call('review-queue','GET',undefined,'owner');
 assert.ok(queue.history.some(h=>h.action==='confirm'&&h.note.includes('费用规则')));
});

test('到访核对在条件变动或地点隐藏后不能通过',async()=>{
 const {db,call}=await setup(),id=await published(call);
 let r=await call('places/'+id+'/confirm','POST',{fields:['cost'],note:'确认消费规则'});
 const raw=JSON.parse((await db.prepare('SELECT payload FROM places WHERE id=?').bind(id).first()).payload);raw.cost='paid';
 await db.prepare('UPDATE places SET payload=? WHERE id=?').bind(JSON.stringify(raw),id).run();
 assert.equal((await call('review/review/'+r.id,'POST',{action:'approve',note:'不能通过已变动条件'},'owner')).status,409);
 assert.equal((await call('review/review/'+r.id,'POST',{action:'reject',note:'条件已发生变化'},'owner')).status,200);
 r=await call('places/'+id+'/confirm','POST',{fields:['hours'],note:'确认开放时间'});
 await call('review/place/'+id,'POST',{action:'hide',note:'等待重新核对'},'owner');
 assert.equal((await call('review/review/'+r.id,'POST',{action:'approve',note:'不能通过隐藏地点'},'owner')).status,409);
});

test('真实地点候选公开但不认证办公，普通投稿仍私有；隐藏不会被重新导入',async()=>{
 const {db,call}=await setup();
 db.exec(readFileSync(prefix+'drizzle/0001_public_candidates.sql','utf8'));
 const {ensureDiscovery}=await discoveryReady;await ensureDiscovery(db);
 const list=(await call('places')).places;assert.equal(list.length,visibleCount);
 assert.ok(list.every(p=>p.discovery&&!p.demo&&p.reviewStatus==='candidate'));
 const freeLibraries=new Set(['tencent-5528072624503891635','tencent-1323168865883257290']);
 for(const p of list.filter(p=>!p.city)){
  assert.equal(p.laptopFriendly,false,p.name);
  assert.equal(p.cost,freeLibraries.has(p.id)?'free':'unknown',p.name);
 }
 assert.equal(list.filter(p=>p.location?.system==='GCJ-02'&&!p.city).length,42);
 for(const city of ['北京','深圳','杭州','大理']){
  const rows=list.filter(p=>p.city===city);
  assert.equal(rows.length,citySeeds.filter(p=>p.city===city).length);
  assert.ok(rows.length>2,city+' 应在原两处之外扩点');
  assert.ok(rows.every(p=>p.address&&p.sourceUrl.startsWith('https:')));
 }
 assert.ok(list.every(p=>p.city||p.location.system==='GCJ-02'));
 assert.equal((await call('places/source-7754766b48220f30fe6d5c76')).status,404);
 const id=list.find(p=>p.id==='tencent-2138397045690600724').id;
 assert.equal((await call('saved/'+id,'PUT',{saved:true})).status,200);
 assert.ok((await call('saved')).ids.includes(id));
 assert.equal((await call('places/'+id+'/confirm','POST',{fields:['laptopFriendly'],note:'我看过了'})).status,400);
 assert.equal((await call('review/place/'+id,'POST',{action:'approve',note:'仅有地图坐标'},'owner')).status,400);
 await call('review/place/'+id,'POST',{action:'hide',note:'地点匹配有误，需要重新核对'},'owner');
 await ensureDiscovery(db);assert.equal((await call('places/'+id)).status,404);assert.equal((await call('places')).places.length,visibleCount-1);
 assert.ok(!(await call('saved')).ids.includes(id));
});
test('候选的社区闭店反馈也能隐藏；只有审核员可以补充候选资料',async()=>{
 const {db,call}=await setup();await (await discoveryReady).ensureDiscovery(db);
 const list=(await call('places')).places,id='tencent-2138397045690600724';
 const report=sourceUrl=>({kind:'closed',reason:'怀疑永久闭店',date:today(),detail:'现场有关闭通知，请核对',sourceUrl});
 await call('places/'+id+'/report','PUT',report('https://merchant.example/closed'),'a');
 assert.equal((await call('places/'+id)).status,200);
 await call('places/'+id+'/report','PUT',report('https://other.example/closed'),'b');
 assert.equal((await call('places/'+id)).status,404);
 const second=list.find(p=>p.id==='guide-bj-city');assert.equal((await call('submissions/'+second.id,'PUT',place(),'a')).status,404);
 assert.equal((await call('submissions/'+second.id,'PUT',{...place(),name:second.name,address:second.address,city:second.city,district:second.district,location:second.location},'owner')).status,200);
 assert.equal((await call('places/'+second.id)).status,404);
 await call('review/place/'+second.id,'POST',{action:'approve',note:'逐项核对全部办公条件'},'owner');
 const approved=(await call('places/'+second.id)).place;assert.equal(approved.discovery,false);assert.equal(approved.city,second.city);assert.equal(approved.district,second.district);
});

test('补充一项先审核，按字段更新并保留依据，不自动认证地点',async()=>{
 const {db,call}=await setup();await (await discoveryReady).ensureDiscovery(db);const p=(await call('places')).places.find(p=>p.plugs==='待确认');
 const draft={field:'plugs',value:'1—5 个',date:today(),text:'靠窗一排实见四个插座，其他座位未确认',sourceUrl:''};
 assert.equal((await call('places/'+p.id+'/supplements','POST',draft,'')).status,401);
 assert.equal((await call('places/'+p.id+'/supplements','POST',{...draft,field:'status',value:'published'})).status,400);
 const r=await call('places/'+p.id+'/supplements','POST',draft);assert.equal(r.status,201);
 assert.equal((await call('places/'+p.id)).place.plugs,'待确认');
 assert.equal((await call('places/'+p.id+'/community','GET',undefined,'b')).visits.length,0);
 assert.equal((await call('places/'+p.id+'/supplements','POST',draft)).status,409);
 assert.equal((await call('review/review/'+r.id,'POST',{action:'approve',note:'核对到访依据'},'b')).status,403);
 assert.equal((await call('review/review/'+r.id,'POST',{action:'approve',note:'核对到访依据'},'owner')).status,200);
 const updated=(await call('places/'+p.id)).place;assert.equal(updated.plugs,'1—5 个');assert.equal(updated.observations.plugs.reviewId,r.id);assert.equal(updated.discovery,true);assert.equal(updated.charging,draft.text);
 assert.equal((await call('places/'+p.id+'/community','GET',undefined,'b')).visits.length,1);
});
test('冲突补充不覆盖新依据；否定电脑办公的审核会隐藏地点',async()=>{
 const {call}=await setup(),id=await published(call);const draft={field:'chair',value:'舒适',date:today(),text:'到访看见靠背软垫椅，坐了一个小时',sourceUrl:''};
 const a=await call('places/'+id+'/supplements','POST',draft,'a'),b=await call('places/'+id+'/supplements','POST',{...draft,value:'硬座'},'b');
 await call('review/review/'+a.id,'POST',{action:'approve',note:'通过现场依据'},'owner');
 assert.equal((await call('review/review/'+b.id,'POST',{action:'approve',note:'过期的并发补充'},'owner')).status,409);assert.equal((await call('places/'+id)).place.chair,'舒适');
 const no=await call('places/'+id+'/supplements','POST',{...draft,field:'laptopFriendly',value:false,text:'店内现在明确禁止电脑办公，请核实'},'a');
 await call('review/review/'+no.id,'POST',{action:'approve',note:'已核实不允许电脑办公'},'owner');assert.equal((await call('places/'+id)).status,404);
});
test('核心字段无链接补充不能沿用旧证据，也不自动宣称已核实',async()=>{
 const {call}=await setup(),id=await published(call);const r=await call('places/'+id+'/supplements','POST',{field:'hours',value:'10:00—17:00',date:today(),text:'本周门口告示调整营业时间',sourceUrl:''});
 await call('review/review/'+r.id,'POST',{action:'approve',note:'通过现场补充但缺少公开依据'},'owner');const p=(await call('places/'+id)).place;assert.equal(p.hours,'10:00—17:00');assert.equal(p.discovery,true);assert.equal(p.evidence.hours,undefined);
});

test('商家确认链接仅审核员生成，一次性，新链接撤销旧链接',async()=>{
 const{call,db}=await setup(),id=await published(call);
 assert.equal((await call('merchant-links','POST',{placeId:id},'a')).status,403);
 const first=await call('merchant-links','POST',{placeId:id,fields:['hours','wifi']},'owner');assert.equal(first.status,201);
 assert.equal((await call('merchant/'+first.token,'GET',undefined,'')).fields.length,2);
 const second=await call('merchant-links','POST',{placeId:id},'owner');
 assert.equal((await call('merchant/'+first.token,'GET',undefined,'')).status,404);
 assert.equal((await call('merchant/'+second.token,'POST',{answers:{plugs:'1—5 个'},contact:'店长'},'')).status,201);
 assert.equal((await call('merchant/'+second.token,'GET',undefined,'')).status,404);
 assert.equal((await call('merchant/'+second.token,'POST',{answers:{plugs:'1—5 个'},contact:'店长'},'')).status,404);
 const third=await call('merchant-links','POST',{placeId:id},'owner');await db.prepare('UPDATE merchant_links SET expires_at=?').bind(Date.now()-1).run();
 assert.equal((await call('merchant/'+third.token,'GET',undefined,'')).status,404);
 assert.equal((await call('merchant/not-a-real-token','GET',undefined,'')).status,404);
 assert.equal((await call('merchant/'+first.token,'POST',{answers:{plugs:'1—5 个'},contact:'店长'},'','https://evil.example')).status,403);
});
test('商家确认先审核、不进社区体验，通过后按商家自述更新依据',async()=>{
 const{call}=await setup(),id=await published(call);
 const link=await call('merchant-links','POST',{placeId:id},'owner');
 assert.equal((await call('merchant/'+link.token,'POST',{answers:{hours:'待确认'},contact:'店长'},'')).status,400);
 assert.equal((await call('merchant/'+link.token,'POST',{answers:{cost:'free',budget:'¥30'},contact:'店长'},'')).status,400);
 assert.equal((await call('merchant/'+link.token,'POST',{answers:{hours:'08:00—22:00',plugs:'6—10 个'},contact:'店长 王',note:'靠窗长桌都有插座'},'')).status,201);
 assert.equal((await call('places/'+id)).place.hours,'09:00—18:00');
 assert.equal((await call('places/'+id+'/community')).visits.length,0);
 const queue=await call('review-queue','GET',undefined,'owner'),r=queue.reviews.find(x=>x.payload.kind==='merchant');
 assert.equal(r.payload.previous.hours,'09:00—18:00');
 assert.equal((await call('review/review/'+r.id,'POST',{action:'approve',note:'电话回访一致'},'owner')).status,200);
 const p=(await call('places/'+id)).place;
 assert.equal(p.hours,'08:00—22:00');assert.equal(p.plugs,'6—10 个');assert.equal(p.evidence.hours.kind,'merchant');assert.equal(p.evidence.hours.url,'');assert.equal(p.evidence.cost.kind,'official');
 assert.deepEqual(p.merchant.fields,['hours','plugs']);assert.equal(p.reviewStatus,'published');
 assert.equal((await call('places/'+id+'/community')).visits.length,0);
});
test('商家确认遇到字段已变动拒绝通过；否定电脑办公会隐藏地点',async()=>{
 const{call,db}=await setup(),id=await published(call);
 let link=await call('merchant-links','POST',{placeId:id},'owner');
 await call('merchant/'+link.token,'POST',{answers:{hours:'10:00—20:00'},contact:'前台'},'');
 const row=await db.prepare('SELECT payload FROM places WHERE id=?').bind(id).first(),payload=JSON.parse(row.payload);payload.hours='07:00—23:00';
 await db.prepare('UPDATE places SET payload=? WHERE id=?').bind(JSON.stringify(payload),id).run();
 let r=(await call('review-queue','GET',undefined,'owner')).reviews.find(x=>x.payload.kind==='merchant');
 assert.equal((await call('review/review/'+r.id,'POST',{action:'approve',note:'核对'},'owner')).status,409);
 assert.equal((await call('review/review/'+r.id,'POST',{action:'reject',note:'信息已更新'},'owner')).status,200);
 link=await call('merchant-links','POST',{placeId:id},'owner');
 await call('merchant/'+link.token,'POST',{answers:{laptopFriendly:false},contact:'店长'},'');
 r=(await call('review-queue','GET',undefined,'owner')).reviews.find(x=>x.payload.kind==='merchant');
 const res=await call('review/review/'+r.id,'POST',{action:'approve',note:'商家明确不允许'},'owner');assert.equal(res.status,200);assert.equal(res.visibility,'hidden');
 assert.equal((await call('places/'+id)).status,404);
});


test('费用和菜单补充经审核更新；费用变化清空旧预算并阻止过期预算覆盖',async()=>{
 const {call}=await setup(),id=await published(call);
 const draft=(field,value)=>({field,value,date:today(),text:'本次到访核对门口价目表和使用规则',sourceUrl:''});
 const budget=await call('places/'+id+'/supplements','POST',draft('budget','¥35 / 人'));
 const cost=await call('places/'+id+'/supplements','POST',draft('cost','paid'));
 assert.equal(cost.status,201);
 assert.equal((await call('review/review/'+cost.id,'POST',{action:'approve',note:'核对消费要求'},'owner')).status,200);
 const p=(await call('places/'+id)).place;
 assert.equal(p.cost,'paid');assert.equal(p.budget,'费用待确认');assert.equal(p.evidence.cost,undefined);
 assert.equal((await call('review/review/'+budget.id,'POST',{action:'approve',note:'旧预算'},'owner')).status,409);
 assert.equal((await call('places/'+id+'/supplements','POST',draft('menuUrl','javascript:alert(1)'))).status,400);
 for(const [field,value] of [['menuUrl','https://merchant.example/menu'],['stay','工作日限坐两小时']]){
  const r=await call('places/'+id+'/supplements','POST',draft(field,value),'b');assert.equal(r.status,201);
  assert.notEqual((await call('places/'+id)).place[field],value);
  assert.equal((await call('review/review/'+r.id,'POST',{action:'approve',note:'通过公开规则核对'},'owner')).status,200);
  assert.equal((await call('places/'+id)).place[field],value);
 }
});

test('扩充批次幂等，保留已隐藏地点并公开发现来源',async()=>{
 const {db,call}=await setup();const {ensureDiscovery}=await discoveryReady;
 await ensureDiscovery(db);await ensureDiscovery(db);
 assert.equal((await call('places')).places.length,visibleCount);
 const id='tencent-16435788558534883525';
 assert.ok((await call('places/'+id)).place.leadSources[0].url.startsWith('https:'));
 await call('review/place/'+id,'POST',{action:'hide',note:'等待再次核对'},'owner');
 db.exec("DELETE FROM audit WHERE id='bootstrap:shanghai-expansion-20261025'");
 await ensureDiscovery(db);
 assert.equal((await call('places/'+id)).status,404);
 assert.equal((await call('places')).places.length,visibleCount-1);
});

test('工作分区可多选或明确无分区，审核前不更新且拒绝非法分区',async()=>{
 const {call}=await setup(),id=await published(call);
 const draft=value=>({field:'zones',value,date:today(),text:'本次到访确认了现场分区标识',sourceUrl:''});
 assert.equal((await call('places/'+id+'/supplements','POST',draft(['private']))).status,400);
 assert.equal((await call('places/'+id+'/supplements','POST',draft('quiet'))).status,400);
 const r=await call('places/'+id+'/supplements','POST',draft(['quiet','booth','quiet']));
 assert.equal(r.status,201);
 assert.notDeepEqual((await call('places/'+id)).place.zones,['booth','quiet']);
 assert.equal((await call('review/review/'+r.id,'POST',{action:'approve',note:'核对分区'},'owner')).status,200);
 assert.deepEqual((await call('places/'+id)).place.zones,['booth','quiet']);
 const none=await call('places/'+id+'/supplements','POST',draft([]));
 assert.equal((await call('review/review/'+none.id,'POST',{action:'approve',note:'现已撤除专门分区'},'owner')).status,200);
 const p=(await call('places/'+id)).place;assert.deepEqual(p.zones,[]);assert.deepEqual(p.observations.zones.value,[]);
});

test('地图导入地点同名同址不可重复投稿，忽略空格与全角符号；隐藏后仍不重复',async()=>{
 const {db,call}=await setup();await (await discoveryReady).ensureDiscovery(db);
 const p=(await call('places')).places.find(p=>p.id==='tencent-16435788558534883525');
 const submission={...place(),name:p.name,address:p.address,district:p.district,type:p.type};
 assert.equal((await call('submissions','POST',submission)).status,409);
 assert.equal((await call('submissions','POST',{...submission,name:' '+p.name+' ',address:p.address.replace(/\(/g,'（').replace(/\)/g,'）')})).status,409);
 const other=await call('submissions','POST',{...place(),name:'另一处独立空间'});
 assert.equal(other.status,201);
 assert.equal((await call('submissions/'+other.id,'PUT',submission)).status,409);
 await call('review/place/'+p.id,'POST',{action:'hide',note:'暂不开放'},'owner');
 assert.equal((await call('submissions','POST',submission)).status,409);
 assert.equal((await call('submissions','POST',{...submission,address:'上海市徐汇区另一条路100号'})).status,201);
});

test('免费地点的预算补充不允许非零收费，费用变免费后展示零预算',async()=>{
 const {call}=await setup(),id=await published(call);
 const draft=(field,value)=>({field,value,date:today(),text:'现场核对空间使用不收费，饮品自选',sourceUrl:''});
 const r=await call('places/'+id+'/supplements','POST',draft('cost','free'));
 assert.equal((await call('review/review/'+r.id,'POST',{action:'approve',note:'核对免费使用规则'},'owner')).status,200);
 assert.equal((await call('places/'+id)).place.budget,'¥0');
 assert.equal((await call('places/'+id+'/supplements','POST',draft('budget','¥35'))).status,400);
 const zero=await call('places/'+id+'/supplements','POST',draft('budget','0'));assert.equal(zero.status,201);
 assert.equal((await call('review/review/'+zero.id,'POST',{action:'approve',note:'空间费为零'},'owner')).status,200);
});

test('证据不足的候选隐藏后不会被重新导入，插座松紧占位不再输出',async()=>{
 const {db,call}=await setup();const {ensureDiscovery}=await discoveryReady;
 await ensureDiscovery(db);
 const hunan='tencent-13353016511687307342';
 assert.equal((await call('places/'+hunan)).status,404);
 assert.equal((await db.prepare('SELECT status FROM places WHERE id=?').bind(hunan).first()).status,'hidden');
 db.exec("DELETE FROM audit WHERE id LIKE 'bootstrap:shanghai-expansion%'");await ensureDiscovery(db);
 assert.equal((await call('places/'+hunan)).status,404);
 const list=(await call('places')).places;
 assert.ok(list.every(p=>!String(p.charging).includes('松紧')));
 await db.prepare("UPDATE places SET payload=json_set(payload,'$.charging','数量、位置与松紧待到访确认') WHERE id=?").bind(list[0].id).run();
 assert.equal((await call('places/'+list[0].id)).place.charging,'数量与位置待到访确认');
});

test('退回后本人可修改重提，其他账号不能编辑，重新通过后才公开',async()=>{
 const {call}=await setup();
 const input={...place(),name:'退回流程验收空间'};
 const submitted=await call('submissions','POST',input,'owner');assert.equal(submitted.status,201);
 assert.equal((await call('review/place/'+submitted.id,'POST',{action:'reject',note:'请补充进入方式'},'owner')).status,200);
 const own=(await call('contributions','GET',undefined,'owner')).places.find(p=>p.id===submitted.id);
 assert.equal(own.status,'rejected');assert.equal((await call('places/'+submitted.id)).status,404);
 assert.equal((await call('submissions/'+submitted.id,'PUT',{...input,entry:'出示预约码进入'},'b')).status,404);
 assert.equal((await call('submissions/'+submitted.id,'PUT',{...input,entry:'出示预约码进入'},'owner')).status,200);
 const pending=(await call('review-queue','GET',undefined,'owner')).places.find(p=>p.id===submitted.id);
 assert.equal(pending.reviewStatus,'pending');assert.equal(pending.entry,'出示预约码进入');
 assert.equal((await call('places/'+submitted.id)).status,404);
 assert.equal((await call('review/place/'+submitted.id,'POST',{action:'approve',note:'进入规则已核对'},'owner')).status,200);
 assert.equal((await call('places/'+submitted.id)).status,200);
});

test('旧审核页不能把已发布或隐藏地点再次退回补充',async()=>{
 const {call}=await setup(),id=await published(call);
 assert.equal((await call('review/place/'+id,'POST',{action:'reject',note:'旧页面上的退回操作'},'owner')).status,409);
 assert.equal((await call('places/'+id)).status,200);
 assert.equal((await call('review/place/'+id,'POST',{action:'hide',note:'核对后暂时隐藏'},'owner')).status,200);
 assert.equal((await call('review/place/'+id,'POST',{action:'reject',note:'旧页面上的退回操作'},'owner')).status,409);
 assert.equal((await call('places/'+id)).status,404);
});

test('详情社区与列表都排除未来时间的空位反馈',async()=>{
 const {call,db}=await setup(),id=await published(call);
 await call('places/'+id+'/seats','POST',{status:'full'});
 await db.prepare('UPDATE seats SET at=? WHERE place_id=?').bind(Date.now()+60000,id).run();
 assert.equal((await call('places')).places[0].seat,undefined);
 assert.equal((await call('places/'+id+'/community')).seat,null);
});

test('隐藏地点可由审核员补新依据但保持隐藏，普通作者不能修改，复核后显式恢复',async()=>{
 const {call,db}=await setup(),id=await published(call);
 assert.equal((await call('review/place/'+id,'POST',{action:'hide',note:'旧依据需要重新核对'},'owner')).status,200);
 const stale={...place(),evidence:Object.fromEntries(Object.entries(place().evidence).map(([k,v])=>[k,{...v,date:'2020-01-01'}]))};
 await db.prepare('UPDATE places SET payload=? WHERE id=?').bind(JSON.stringify(stale),id).run();
 assert.equal((await call('review/place/'+id,'POST',{action:'restore',note:'旧依据不能直接恢复'},'owner')).status,400);
 assert.equal((await call('submissions/'+id,'PUT',place(),'a')).status,409);
 assert.equal((await call('submissions/'+id,'PUT',place(),'owner')).status,200);
 assert.equal((await call('places/'+id)).status,404);
 const hidden=(await call('review-queue','GET',undefined,'owner')).places.find(p=>p.id===id);
 assert.equal(hidden.reviewStatus,'hidden');assert.deepEqual(hidden.publicationIssues,[]);
 assert.equal((await call('review/place/'+id,'POST',{action:'restore',note:'新依据已逐项核对'},'owner')).status,200);
 assert.equal((await call('places/'+id)).status,200);
});

test('审核读取后发生状态或内容更新时，旧审核不能覆盖更新',async()=>{
 for(const mutation of ['status','payload']){
  const {call,db}=await setup();const p=await call('submissions','POST',place());
  const batch=db.batch.bind(db);let intervened=false;
  db.batch=async items=>{
   if(!intervened){intervened=true;
    if(mutation==='status')await db.prepare("UPDATE places SET status='hidden' WHERE id=?").bind(p.id).run();
    else await db.prepare("UPDATE places SET payload=json_set(payload,'$.laptopFriendly',json('false')) WHERE id=?").bind(p.id).run();
   }
   return batch(items);
  };
  const r=await call('review/place/'+p.id,'POST',{action:'approve',note:'尝试通过旧审核依据'},'owner');
  assert.equal(r.status,409,mutation);
  assert.equal((await call('places/'+p.id)).status,404);
  assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM audit WHERE subject=? AND action='approve'").bind(p.id).first()).n,0);
 }
});

test('修改投稿期间被审核或隐藏时，旧稿保存不能覆盖新状态',async()=>{
 for(const nextStatus of ['published','hidden']){
  const {call,db}=await setup();const p=await call('submissions','POST',place());
  const batch=db.batch.bind(db);let intervened=false;
  db.batch=async items=>{
   if(!intervened){intervened=true;await db.prepare('UPDATE places SET status=? WHERE id=?').bind(nextStatus,p.id).run();}
   return batch(items);
  };
  const r=await call('submissions/'+p.id,'PUT',{...place(),name:'不应写入的旧稿修改'});
  assert.equal(r.status,409,nextStatus);
  const current=await db.prepare('SELECT status,payload FROM places WHERE id=?').bind(p.id).first();
  assert.equal(current.status,nextStatus);assert.equal(JSON.parse(current.payload).name,place().name);
  assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM audit WHERE subject=? AND action='resubmit'").bind(p.id).first()).n,0);
 }
});

test('体验审核遇到并发退回不能覆盖处理结果',async()=>{
 const {call,db}=await setup(),id=await published(call);
 const r=await call('places/'+id+'/reviews','POST',{date:today(),period:'下午',text:'用于并发审核的测试体验',spend:''});
 const batch=db.batch.bind(db);let intervened=false;
 db.batch=async items=>{if(!intervened){intervened=true;await db.prepare("UPDATE reviews SET status='rejected',note='另一审核已退回' WHERE id=?").bind(r.id).run();}return batch(items);};
 assert.equal((await call('review/review/'+r.id,'POST',{action:'approve',note:'旧审核页面通过'},'owner')).status,409);
 const current=await db.prepare('SELECT status,note FROM reviews WHERE id=?').bind(r.id).first();
 assert.equal(current.status,'rejected');assert.equal(current.note,'另一审核已退回');
 assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM audit WHERE subject=? AND action='approve'").bind(r.id).first()).n,0);
});

test('补充和商家确认被并发退回后不能改动地点',async()=>{
 for(const kind of ['supplement','merchant']){
  const {call,db}=await setup(),id=await published(call);
  let reviewId;
  if(kind==='supplement')reviewId=(await call('places/'+id+'/supplements','POST',{field:'hours',value:'10:00—16:00',date:today(),text:'测试新时间但应因冲突而不写入',sourceUrl:'https://merchant.example/hours'})).id;
  else{
   const link=await call('merchant-links','POST',{placeId:id,fields:['hours']},'owner');
   const submitted=await call('merchant/'+link.token,'POST',{contact:'测试负责人',note:'测试商家确认的新开放时间',answers:{hours:'10:00—16:00'}},'');
   assert.equal(submitted.status,201);
   reviewId=(await call('review-queue','GET',undefined,'owner')).reviews.find(r=>r.payload.kind==='merchant').id;
  }
  const before=await db.prepare('SELECT payload,status FROM places WHERE id=?').bind(id).first();
  const batch=db.batch.bind(db);let intervened=false;
  db.batch=async items=>{if(!intervened){intervened=true;await db.prepare("UPDATE reviews SET status='rejected' WHERE id=?").bind(reviewId).run();}return batch(items);};
  assert.equal((await call('review/review/'+reviewId,'POST',{action:'approve',note:'旧审核页面通过'},'owner')).status,409,kind);
  const after=await db.prepare('SELECT payload,status FROM places WHERE id=?').bind(id).first();
  assert.deepEqual(after,before,kind+' must not mutate the place');
  assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM audit WHERE subject=? AND action='approve'").bind(reviewId).first()).n,0);
 }
});

test('到访确认审批不能覆盖审批期间变化的地点条件或审核结果',async()=>{
 for(const change of ['place','review']){
  const {call,db}=await setup(),id=await published(call);
  const r=await call('places/'+id+'/confirm','POST',{fields:['hours'],note:'确认当前开放时间'});
  const batch=db.batch.bind(db);let intervened=false;
  db.batch=async items=>{if(!intervened){intervened=true;
   if(change==='place')await db.prepare("UPDATE places SET payload=json_set(payload,'$.hours','已变更时间') WHERE id=?").bind(id).run();
   else await db.prepare("UPDATE reviews SET status='rejected' WHERE id=?").bind(r.id).run();
  }return batch(items);};
  assert.equal((await call('review/review/'+r.id,'POST',{action:'approve',note:'旧核对页面审批'},'owner')).status,409,change);
  const payload=JSON.parse((await db.prepare('SELECT payload FROM places WHERE id=?').bind(id).first()).payload);
  assert.equal(payload.confirmations,undefined);
  if(change==='place')assert.equal(payload.hours,'已变更时间');
  assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM audit WHERE subject=? AND action='approve'").bind(r.id).first()).n,0);
 }
});

test('公开访问权限矩阵隔离匿名、普通用户和审核员数据与操作',async()=>{
 const{call}=await setup(),id=await published(call);
 const pending=await call('submissions','POST',{...place(),name:'未公开测试稿',address:'上海市静安区测试路 456 号'});
 const review=await call('places/'+id+'/reviews','POST',{date:today(),period:'下午',text:'仅投稿人和审核员可见的待审体验',spend:35});
 for(const uid of ['', 'b']){
  const denied=uid?403:401;
  for(const [path,method,body] of [
   ['review-queue','GET'],['seed-candidates','POST',{}],
   ['merchant-links','POST',{placeId:id}],
   ['review/place/'+id,'POST',{action:'hide',note:'无权执行操作'}],
   ['review/review/'+review.id,'POST',{action:'approve',note:'无权执行操作'}],
   ['review/report/nonexistent','POST',{action:'resolve',note:'无权执行操作'}],
  ])assert.equal((await call(path,method,body,uid)).status,denied,path+' '+uid);
  assert.equal((await call('places/'+pending.id,'GET',undefined,uid)).status,404);
  assert.deepEqual((await call('places/'+id+'/community','GET',undefined,uid)).visits,[]);
  const visible=(await call('places','GET',undefined,uid)).places;
  assert.deepEqual(visible.map(p=>p.id),[id]);
  for(const p of visible)for(const key of ['author','uid','userId','fingerprint'])assert.equal(p[key],undefined,key);
 }
 for(const path of ['saved','contributions'])assert.equal((await call(path,'GET',undefined,'')).status,401);
 assert.deepEqual((await call('contributions','GET',undefined,'b')).places,[]);
 assert.deepEqual((await call('contributions','GET',undefined,'b')).reviews,[]);
 assert.equal((await call('me','GET',undefined,'')).user,null);
 assert.equal((await call('me','GET',undefined,'b')).user.canReview,false);
 assert.equal((await call('me','GET',undefined,'owner')).user.canReview,true);
 assert.equal((await call('places/'+id+'/community','GET',undefined,'a')).visits.length,1);
 assert.equal((await call('review-queue','GET',undefined,'owner')).reviews.length,1);
});

test('异地投稿保留城市，拒绝伪造城市和上海地图坐标',async()=>{
 const {call}=await setup();
 const item={...place(),city:'杭州',district:'上城'};
 assert.equal((await call('submissions','POST',{...item,city:'未知城市'})).status,400);
 assert.equal((await call('submissions','POST',{...item,location:{lng:121.47,lat:31.23,system:'GCJ-02'}})).status,400);
 const r=await call('submissions','POST',item);
 assert.equal(r.status,201);
 assert.equal((await call('places/'+r.id)).status,404);
 assert.equal((await call('review/place/'+r.id,'POST',{action:'approve',note:'已核对办公条件'},'owner')).status,200);
 assert.equal((await call('places/'+r.id)).place.city,'杭州');
});

test('同名同街道跨城可投稿，同城仍去重',async()=>{
 const {call}=await setup();
 const item={...place(),city:'杭州',district:'上城',address:'中山路100号'};
 assert.equal((await call('submissions','POST',item)).status,201);
 assert.equal((await call('submissions','POST',{...item,city:'北京',district:'朝阳'})).status,201);
 assert.equal((await call('submissions','POST',item)).status,409);
});


test('四城新增候选在列表和详情中逐项保留坐标与来源，不把推荐语当作办公认证',async()=>{
 const {db,call}=await setup();
 await (await discoveryReady).ensureDiscovery(db);
 const list=(await call('places','GET',undefined,'')).places;
 const bounds={北京:[115,118,39,42],深圳:[113,115,22,23],杭州:[118,121,29,31],大理:[99,101,25,27]};
 for(const seed of citySeeds){
  const row=list.find(p=>p.id===seed.id);
  assert.ok(row,seed.id);
  assert.equal(row.reviewStatus,'candidate');
  const detail=(await call('places/'+seed.id,'GET',undefined,'')).place;
  const raw=JSON.parse((await db.prepare('SELECT payload FROM places WHERE id=?').bind(seed.id).first()).payload);
  for(const key of ['name','city','location','workTip','workSource','photoUrl','photoSource','sceneSource','sceneCaption','hours','entry','wifi','cost','charging','hoursSource','wifiSource','workCheckedAt']){
   assert.deepEqual(raw[key],seed[key],seed.id+' 原始记录 '+key);
   const fact=['hours','entry','wifi','cost'].includes(key)&&officeFacts[seed.id]?.find(item=>item.field===key);
   assert.deepEqual(row[key],fact?.value??seed[key],seed.id+' '+key);
   assert.deepEqual(detail[key],row[key],seed.id+' 详情 '+key);
  }
  const [west,east,south,north]=bounds[row.city];
  const {system,lng,lat}=row.location;
  assert.equal(system,'GCJ-02');
  assert.ok(Number.isFinite(lng)&&lng>=west&&lng<=east&&Number.isFinite(lat)&&lat>=south&&lat<=north,seed.name);
  assert.equal(Boolean(row.workTip),Boolean(row.workSource));
  assert.equal(Boolean(row.photoUrl),Boolean(row.photoSource));
  assert.equal(Boolean(row.sceneSource),Boolean(row.sceneCaption),row.name);
  if(row.sceneSource)assert.match(row.workCheckedAt,/^\d{4}-\d{2}-\d{2}$/,row.name);
  for(const url of [row.workSource,row.photoSource,row.sceneSource,row.hoursSource,row.wifiSource].filter(Boolean)){
   const source=new URL(url);
   assert.equal(source.protocol,'https:');
   assert.equal(source.username+source.password,'');
  }
  if(row.photoUrl){
   assert.match(row.photoUrl,/^\/static\/venues\/[\w-]+\.(jpg|webp)$/);
   assert.ok(existsSync((prefix?'apps/client/src':'public')+row.photoUrl),row.photoUrl);
  }
 }
});

test('四城增量更新能升级已执行旧批次的数据库，保留社区字段、隐藏状态和同 ID 异名记录',async()=>{
 const {db,call}=await setup();
 const {ensureDiscovery}=await discoveryReady;
 const previous=['guide-bj-city','guide-bj-capital','guide-sz-north'];
 const old=previous.map(id=>citySeeds.find(p=>p.id===id));
 const {fingerprint}=await import(pathToFileURL(resolve(prefix+'server/validation.mjs')).href);
 const priorHours='社区核实时间 10:00–16:00';
 const observed={kind:'visit',date:today(),note:'到访记录',url:'https://example.org/visit'};
 db.exec("INSERT INTO audit VALUES('bootstrap:city-libraries-v1','system:flowseat','city-libraries','seed','v1',1)");
 for(const [i,seed] of old.entries()){
  const {id,location,workTip,workSource,photoUrl,photoSource,...payload}=seed;
  if(i===0)Object.assign(payload,{hours:priorHours,evidence:{hours:observed},wifi:false,observations:{wifi:{date:today(),value:false}}});
  if(i===2)payload.name='改名后需重新核对的地点';
  await db.prepare('INSERT INTO places VALUES(?,?,?,?,?,?,?,?)').bind(id,'system:flowseat',fingerprint(payload.name,payload.address,payload.city),JSON.stringify(payload),i===1?'hidden':'candidate','此前处理说明',1,1).run();
 }
 await ensureDiscovery(db);
 const read=async()=> (await call('places','GET',undefined,'')).places;
 const list=await read(),updated=list.find(p=>p.id===previous[0]);
 assert.equal(list.length,visibleCount-1);
 assert.deepEqual(updated.location,old[0].location);
 assert.equal(updated.hours,priorHours);
 assert.deepEqual(updated.evidence.hours,observed);
 assert.equal(updated.wifi,false);
 assert.equal(updated.note,'此前处理说明');
 assert.equal(updated.reviewStatus,'candidate');
 assert.equal((await call('places/'+previous[1])).status,404);
 const renamed=list.find(p=>p.id===previous[2]);
 assert.equal(renamed.name,'改名后需重新核对的地点');
 assert.equal(renamed.location,undefined);
 await ensureDiscovery(db);
 assert.deepEqual(await read(),list);
});

test('四城投稿接受本城 GCJ-02 坐标，拒绝异地坐标与错误坐标系',async()=>{
 for(const city of ['北京','深圳','杭州','大理']){
  const {call}=await setup();
  const {district,location}=citySeeds.find(p=>p.city===city);
  const item={...place(),city,district,address:city+'测试路123号',location};
  const wrong=citySeeds.find(p=>p.city===(city==='北京'?'深圳':'北京')).location;
  assert.equal((await call('submissions','POST',{...item,location:wrong})).status,400,city);
  assert.equal((await call('submissions','POST',{...item,location:{...location,system:'WGS84'}})).status,400,city);
  const posted=await call('submissions','POST',item);
  assert.equal(posted.status,201,city);
  const queued=(await call('review-queue','GET',undefined,'owner')).places.find(p=>p.id===posted.id);
  assert.equal(queued.city,city);
  assert.equal(queued.location.system,'GCJ-02');
  assert.ok(Math.abs(queued.location.lng-location.lng)<1e-6&&Math.abs(queued.location.lat-location.lat)<1e-6);
 }
});

test('审核员编辑同一场馆时保留采集来源，客户端无法替换照片、署名或工作建议',async()=>{
 const {db,call}=await setup();
 await (await discoveryReady).ensureDiscovery(db);
 const original=(await call('places/guide-bj-city')).place;
 assert.ok(original.photoUrl&&original.workTip);
 const {id,city,name,address,district,type,location}=original;
 const edit={...place(),city,name,address,district,type,location,photoUrl:'/static/venues/other.jpg',photoSource:'https://example.org/unverified',photoCredit:'未经验证',workTip:'伪造推荐',workSource:'https://example.org/fake'};
 assert.equal((await call('submissions/'+id,'PUT',edit,'owner')).status,200);
 const pending=(await call('review-queue','GET',undefined,'owner')).places.find(p=>p.id===id);
 assert.equal(pending.reviewStatus,'pending');
 for(const key of ['workTip','workSource','photoUrl','photoSource','photoCredit','photoCaption'])assert.equal(pending[key],original[key],key);
 assert.equal(pending.hours,edit.hours);
});

test('v2 现有候选刷新地点提示和实景来源，占位补齐一次，已有人工信息与审核决定保留',async()=>{
 const {db}=await setup();
 const {ensureDiscovery}=await discoveryReady;
 const {fingerprint}=await import(pathToFileURL(resolve(prefix+'server/validation.mjs')).href);
 db.exec("INSERT INTO audit VALUES('bootstrap:city-libraries-v2','system:flowseat','city-libraries','seed','v2',1)");
 const protectedCases=new Map([
  ['guide-bj-city','hidden'],['guide-bj-capital','published'],
  ['guide-sz-central','other-author'],['guide-hz-city','new-address']
 ]);
 const before=new Map();
 const fields=['workTip','workSource','sceneCaption','sceneSource','hours','entry','charging','wifi','cost','budget','price','basis'];
 const volunteer=citySeeds.find(p=>p.wifi===true&&!protectedCases.has(p.id));
 assert.ok(volunteer);
 for(const {id,...seed} of citySeeds){
  const kind=protectedCases.get(id);
  const payload={...seed,workTip:'旧版提示',workSource:'https://example.org/old',hours:'开放时间待确认',entry:'进入条件待确认',charging:'待到访确认',wifi:null};
  delete payload.sceneSource;
  delete payload.sceneCaption;
  if(seed.cost==='free')Object.assign(payload,{cost:'unknown',basis:'旧说明',price:'费用待确认',budget:'费用待确认'});
  if(id===volunteer.id)Object.assign(payload,{
   hours:'社区复核 10:00–15:00',entry:'需读者证',wifi:false,charging:'只有前台可充电',
   evidence:{hours:{kind:'visit',date:today(),note:'现场公告'}},
   confirmations:{entry:{date:today()}},observations:{charging:{date:today(),value:'只有前台可充电'}},
   merchant:{fields:['wifi'],date:today(),contact:'前台'}
  });
  if(kind==='new-address')payload.address='新址另行核对';
  const status=kind==='hidden'||kind==='published'?kind:'candidate';
  const author=kind==='other-author'?'a':'system:flowseat';
  await db.prepare('INSERT INTO places VALUES(?,?,?,?,?,?,?,?)').bind(id,author,fingerprint(seed.name,payload.address,seed.city),JSON.stringify(payload),status,'原审核说明',1,1).run();
  before.set(id,payload);
 }
 const read=async()=> (await db.prepare("SELECT * FROM places WHERE id LIKE 'guide-%' ORDER BY id").bind().all()).results;
 const original=await read();
 await ensureDiscovery(db);
 const rows=await read();
 assert.equal(rows.length,citySeeds.length);
 for(const row of rows){
  const {id}=row,payload=JSON.parse(row.payload),seed=citySeeds.find(p=>p.id===id);
  if(protectedCases.has(id)){
   assert.deepEqual(row,original.find(p=>p.id===id),id);
   continue;
  }
  assert.equal(row.status,'candidate');
  assert.equal(row.note,'原审核说明');
  for(const key of fields){
   const manual=id===volunteer.id&&['hours','entry','charging','wifi'].includes(key);
   assert.deepEqual(payload[key],manual?before.get(id)[key]:seed[key],id+' '+key);
  }
  if(id===volunteer.id)for(const key of ['evidence','confirmations','observations','merchant'])assert.deepEqual(payload[key],before.get(id)[key]);
 }
 await ensureDiscovery(db);
 assert.deepEqual(await read(),rows);
});

test('实景外链只能由资料整理流程写入，编辑同一地点保留来源，移址后不串图',async()=>{
 const {db,call}=await setup();
 await (await discoveryReady).ensureDiscovery(db);
 const original=citySeeds.find(p=>p.sceneSource);
 assert.ok(original,'需要带实景外链的地点');
 const {id,city,name,address,district,type,location}=original;
 const edit={...place(),city,name,address,district,type,location,sceneSource:'https://example.org/not-the-venue',sceneCaption:'伪造图注'};
 const update=async body=>{
  assert.equal((await call('submissions/'+id,'PUT',body,'owner')).status,200);
  return JSON.parse((await db.prepare('SELECT payload FROM places WHERE id=?').bind(id).first()).payload);
 };
 const saved=await update(edit);
 assert.equal(saved.sceneSource,original.sceneSource);
 assert.equal(saved.sceneCaption,original.sceneCaption);
 const moved=await update({...edit,address:address+'（迁址）'});
 assert.equal(moved.sceneSource,undefined);
 assert.equal(moved.sceneCaption,undefined);
});

test('商家确认表区分候选默认值与明确否定，首次填写后仍可按原值审核',async()=>{
 const {db,call}=await setup();
 await (await discoveryReady).ensureDiscovery(db);
 const id='guide-bj-city',fields=['laptopFriendly','deskFits','wifi'];
 const link=await call('merchant-links','POST',{placeId:id,fields},'owner');
 assert.equal(link.status,201);
 const url='merchant/'+link.token;
 const current=async()=>{
  const response=await call(url,'GET',undefined,'');
  assert.equal(response.status,200);
  return Object.fromEntries(response.fields.map(f=>[f.key,f.current]));
 };
 const seed=JSON.parse((await db.prepare('SELECT payload FROM places WHERE id=?').bind(id).first()).payload);
 const update=changes=>db.prepare('UPDATE places SET payload=? WHERE id=?').bind(JSON.stringify({...seed,laptopFriendly:false,deskFits:false,wifi:false,...changes}),id).run();
 await update({});
 assert.deepEqual(await current(),{laptopFriendly:null,deskFits:null,wifi:false});
 for(const source of ['evidence','observations','confirmations','merchant']){
  for(const field of ['laptopFriendly','deskFits']){
   await update({[source]:source==='merchant'?{fields:[field]}:{[field]:{date:today(),value:false}}});
   assert.deepEqual(await current(),{laptopFriendly:null,deskFits:null,wifi:false,[field]:false},source+' '+field);
  }
 }
 await update({deskFits:true});
 assert.deepEqual(await current(),{laptopFriendly:null,deskFits:true,wifi:false});
 assert.equal((await call(url,'POST',{answers:{laptopFriendly:true},contact:'负责人'},'')).status,201);
 const review=(await call('review-queue','GET',undefined,'owner')).reviews.find(r=>r.payload.kind==='merchant');
 assert.equal(review.payload.previous.laptopFriendly,false);
 assert.equal((await call('review/review/'+review.id,'POST',{action:'approve',note:'确定允许电脑办公'},'owner')).status,200);
 const approved=(await call('places/'+id)).place;
 assert.equal(approved.laptopFriendly,true);
 assert.equal(approved.reviewStatus,'candidate');
});

test('候选商家只答无线网不会因未答电脑许可和桌面而被隐藏，明确否定仍隐藏',async()=>{
 const {db,call}=await setup();
 await (await discoveryReady).ensureDiscovery(db);
 const id='guide-bj-city';
 async function answer(answers){
  const {token}=await call('merchant-links','POST',{placeId:id,fields:Object.keys(answers)},'owner');
  assert.equal((await call('merchant/'+token,'POST',{answers,contact:'服务台'},'')).status,201);
  const r=(await call('review-queue','GET',undefined,'owner')).reviews.find(x=>x.payload.kind==='merchant');
  const result=await call('review/review/'+r.id,'POST',{action:'approve',note:'确认商家回复'},'owner');
  assert.equal(result.status,200);
  return result.visibility;
 }
 assert.equal(await answer({wifi:false}),'candidate');
 const updated=(await call('places/'+id,'GET',undefined,'')).place;
 assert.equal(updated.wifi,false);
 assert.deepEqual(updated.merchant.fields,['wifi']);
 assert.equal(await answer({deskFits:false}),'hidden');
 assert.equal((await call('places/'+id,'GET',undefined,'')).status,404);
});

test('座位供电反馈仅登录可提交，选项由服务端限制，审核前仅本人可见',async()=>{
 const {db,call}=await setup();
 await (await discoveryReady).ensureDiscovery(db);
 const path='places/guide-bj-city',post=path+'/seat-power',body={value:'available'};
 assert.equal((await call(post,'POST',body,'')).status,401);
 assert.equal((await call(post,'POST',body,'a','https://other.example')).status,403);
 assert.equal((await call(post,'POST',body,'unregistered')).status,400);
 for(const invalid of [{},{value:false},{value:'unknown'},{...body,date:today()},{...body,text:'自填内容'},{...body,status:'approved'}]){
  assert.equal((await call(post,'POST',invalid)).status,400,JSON.stringify(invalid));
 }
 const before=(await call(path)).place;
 const r=await call(post,'POST',body);
 assert.equal(r.status,201);
 const visits=async who=>(await call(path+'/community','GET',undefined,who)).visits;
 for(const who of ['','b'])assert.deepEqual(await visits(who),[]);
 const [mine]=await visits('a');
 assert.equal(mine.id,r.id);
 assert.equal(mine.kind,'seat-power');
 assert.equal(mine.date,today());
 assert.equal(mine.value,'available');
 assert.equal(mine.pending,true);
 assert.equal(mine.own,true);
 const queued=(await call('review-queue','GET',undefined,'owner')).reviews.find(x=>x.id===r.id);
 assert.equal(queued.payload.kind,'seat-power');
 assert.equal(queued.payload.text,mine.text);
 const approve=who=>call('review/review/'+r.id,'POST',{action:'approve',note:'确认单个座位供电体验'},who);
 assert.equal((await approve('')).status,401);
 assert.equal((await approve('a')).status,403);
 assert.equal((await approve('owner')).status,200);
 assert.equal((await approve('owner')).status,409);
 const [publicItem]=await visits('');
 assert.equal(publicItem.pending,false);
 assert.equal(publicItem.value,'available');
 assert.deepEqual((await call(path)).place,before);
 assert.equal((await call(post,'POST',{value:'not-found'})).status,409);
});

test('未找到插座是座位体验，退回后不公开，同人同地同日并发只写一次',async()=>{
 const {db,call}=await setup();
 await (await discoveryReady).ensureDiscovery(db);
 const path='places/guide-sz-central',post=path+'/seat-power',body={value:'not-found'};
 const before=(await call(path)).place;
 const attempts=await Promise.all([call(post,'POST',body),call(post,'POST',body)]);
 assert.deepEqual(attempts.map(x=>x.status).sort(),[201,409]);
 const id=attempts.find(x=>x.status===201).id;
 const reject=await call('review/review/'+id,'POST',{action:'reject',note:'该反馈待进一步核实'},'owner');
 assert.equal(reject.status,200);
 assert.deepEqual((await call(path+'/community')).visits,[]);
 assert.equal((await call(post,'POST',body)).status,409);
 assert.equal((await call('places/guide-bj-city/seat-power','POST',body)).status,201);
 const other=await call(post,'POST',body,'b');
 assert.equal(other.status,201);
 assert.equal((await call('review/review/'+other.id,'POST',{action:'approve',note:'仅记为本次体验'},'owner')).status,200);
 const visits=(await call(path+'/community','GET',undefined,'')).visits;
 assert.deepEqual(visits.map(v=>v.value),['not-found']);
 assert.deepEqual((await call(path)).place,before);
});

test('隐藏地点不接受座位供电反馈，也不能再批准原有反馈',async()=>{
 const {call}=await setup(),id=await published(call);
 const post='places/'+id+'/seat-power',body={value:'available'};
 const r=await call(post,'POST',body);
 assert.equal(r.status,201);
 assert.equal((await call('review/place/'+id,'POST',{action:'hide',note:'暂停展示'},'owner')).status,200);
 assert.equal((await call(post,'POST',body,'b')).status,404);
 assert.equal((await call('review/review/'+r.id,'POST',{action:'approve',note:'旧页审核'},'owner')).status,409);
 assert.equal((await call('review/review/'+r.id,'POST',{action:'reject',note:'已隐藏退回'},'owner')).status,200);
});

test('十处座位指南只随匹配场馆展示，迁址、改名或换城后不沿用，未写入原始数据',async()=>{
 const {db,call}=await setup();
 await (await discoveryReady).ensureDiscovery(db);
 const list=(await call('places','GET',undefined,'')).places;
 const guides=list.filter(p=>p.seatGuide);
 assert.equal(guides.length,10);
 assert.equal(new Set(guides.map(p=>p.id)).size,10);
 const {withResearch}=await import(pathToFileURL(resolve(prefix+'server/research.mjs')).href);
 for(const row of guides){
  const {id,seatGuide}=row;
  assert.deepEqual((await call('places/'+id,'GET',undefined,'')).place.seatGuide,seatGuide);
  assert.ok(seatGuide.summary.trim(),id);
  assert.match(seatGuide.checkedAt,/^\d{4}-\d{2}-\d{2}$/);
  assert.ok(seatGuide.checkedAt<=today(),id);
  assert.ok(seatGuide.notes.length>0,id);
  for(const item of seatGuide.notes){
   assert.ok(item.label.trim()&&item.text.trim(),id);
   assert.equal(new URL(item.url).protocol,'https:',id);
  }
  if(seatGuide.photos)assert.equal(new URL(seatGuide.photos).protocol,'https:',id);
  const raw=JSON.parse((await db.prepare('SELECT payload FROM places WHERE id=?').bind(id).first()).payload);
  assert.equal(raw.seatGuide,undefined);
  assert.deepEqual(withResearch({...raw,id}).seatGuide,seatGuide,id);
  for(const key of ['city','address','name']){
   const moved=withResearch({...raw,id,[key]:key==='city'?(raw.city==='北京'?'杭州':'北京'):'更新地点资料'});
   assert.equal(moved.seatGuide,undefined,id+' '+key);
  }
 }
});

test('供电反馈按北京时间跨日重开，批准时遇到刚隐藏的地点不写入通过记录',async t=>{
 const {db,call}=await setup(),id=await published(call);
 const path='places/'+id+'/seat-power',body={value:'available'};
 const previous=Date.parse('2026-12-29T23:59:59+08:00');
 const clock=t.mock.method(Date,'now',()=>previous);
 const first=await call(path,'POST',body);
 assert.equal(first.status,201);
 assert.equal((await call(path,'POST',body)).status,409);
 clock.mock.mockImplementation(()=>previous+1000);
 const next=await call(path,'POST',body);
 assert.equal(next.status,201);
 const result=await db.prepare("SELECT json_extract(payload,'$.date') AS date FROM reviews WHERE place_id=? ORDER BY created_at").bind(id).all();
 assert.deepEqual(result.results.map(x=>x.date),['2026-12-29','2026-12-30']);
 const batch=db.batch.bind(db);
 db.batch=async items=>{
  await db.prepare("UPDATE places SET status='hidden' WHERE id=?").bind(id).run();
  return batch(items);
 };
 assert.equal((await call('review/review/'+next.id,'POST',{action:'approve',note:'审核中地点变更'},'owner')).status,409);
 assert.equal((await db.prepare("SELECT status FROM reviews WHERE id=?").bind(next.id).first()).status,'pending');
 assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM audit WHERE subject=? AND action='approve'").bind(next.id).first()).n,0);
});

const seatOptions={power:['available','not-found'],quiet:['quiet','noisy'],wifi:['connected','failed'],desk:['fits','tight']};

test('座位反馈仅十处指南开放四类问题，严格匹配选项，旧版供电参数继续可用',async()=>{
 const {db,call}=await setup();
 await (await discoveryReady).ensureDiscovery(db);
 const places=(await call('places')).places;
 const pilots=places.filter(p=>p.seatGuide);
 assert.equal(pilots.length,10);
 for(const p of places){
  const path='places/'+p.id;
  const {question}=await call(path+'/community','GET',undefined,'');
  if(p.seatGuide)assert.ok(Object.hasOwn(seatOptions,question),p.name);
  else assert.equal(question,'power',p.name);
 }
 const path='places/'+pilots[0].id+'/seat-power';
 const other='places/'+places.find(p=>!p.seatGuide).id+'/seat-power';
 for(const [field,[value]] of Object.entries(seatOptions)){
  if(field!=='power')assert.equal((await call(other,'POST',{field,value})).status,400);
  for(const [different,values] of Object.entries(seatOptions)){
   if(field!==different)assert.equal((await call(path,'POST',{field,value:values[0]})).status,400);
  }
 }
 for(const body of [{field:'unknown',value:'available'},{field:null,value:'available'},{field:'wifi',value:'connected',text:'说明'},{value:'quiet'}]){
  assert.equal((await call(path,'POST',body)).status,400,JSON.stringify(body));
 }
 assert.equal((await call(path,'POST',{value:'available'})).status,201);
 assert.equal((await call(other,'POST',{value:'not-found'})).status,201);
});

test('四类座位体验只公开审核通过的单次记录，未通过不改变问卷，审核后回避近期同题',async()=>{
 const {db,call}=await setup();
 await (await discoveryReady).ensureDiscovery(db);
 const pilots=(await call('places')).places.filter(p=>p.seatGuide);
 for(const [field,values] of Object.entries(seatOptions)){
  for(const value of values){
   const p=pilots.pop(),path='places/'+p.id;
   const before=(await call(path)).place;
   const community=()=>call(path+'/community','GET',undefined,'');
   const prior=await community();
   const r=await call(path+'/seat-power','POST',{field,value});
   assert.equal(r.status,201,field+'/'+value);
   assert.deepEqual(await community(),prior);
   const [mine]=(await call(path+'/community')).visits;
   assert.equal(mine.pending,true);
   assert.equal(mine.field,field);
   assert.equal(mine.value,value);
   assert.equal((await call('review/review/'+r.id,'POST',{action:'approve',note:'仅供到访参考'},'owner')).status,200);
   const after=await community();
   assert.equal(after.visits.length,1);
   assert.equal(after.visits[0].field,field);
   assert.equal(after.visits[0].pending,false);
   assert.notEqual(after.question,field);
   assert.deepEqual((await call(path)).place,before);
  }
 }
});

test('同人同地同日跨题并发只能提交一条，退回后不公开且不能换题重填',async()=>{
 const {db,call}=await setup();
 await (await discoveryReady).ensureDiscovery(db);
 const path='places/guide-bj-national',community=()=>call(path+'/community','GET',undefined,'b');
 const before=await community();
 const post=field=>call(path+'/seat-power','POST',{field,value:seatOptions[field][0]});
 const both=await Promise.all([post('quiet'),post('wifi')]);
 assert.deepEqual(both.map(x=>x.status).sort(),[201,409]);
 const {id}=both.find(x=>x.status===201);
 assert.equal((await call('review/review/'+id,'POST',{action:'reject',note:'本次未采纳'},'owner')).status,200);
 assert.deepEqual(await community(),before);
 assert.equal((await post('desk')).status,409);
});

test('未审回答只影响本人，30 天前或未来体验不参与问卷，旧版体验视作供电',async t=>{
 const {db,call}=await setup();
 await (await discoveryReady).ensureDiscovery(db);
 const now=Date.now();
 t.mock.method(Date,'now',()=>now);
 const path='places/guide-bj-national',ask=async user=>(await call(path+'/community','GET',undefined,user)).question;
 const initial=await ask('');
 const answer=await call(path+'/seat-power','POST',{field:initial,value:seatOptions[initial][0]});
 assert.equal(answer.status,201);
 assert.notEqual(await ask('a'),initial);
 assert.equal(await ask('b'),initial);
 assert.equal((await call('review/review/'+answer.id,'POST',{action:'approve',note:'确认到访情况'},'owner')).status,200);
 assert.notEqual(await ask('b'),initial);
 for(const at of [now-30*86400000,now+1]){
  await db.prepare('UPDATE reviews SET created_at=? WHERE id=?').bind(at,answer.id).run();
  assert.equal(await ask('b'),initial);
 }
 await db.prepare('DELETE FROM reviews').bind().run();
 for(const [i,field] of ['quiet','desk','wifi'].entries()){
  await db.prepare("INSERT INTO reviews VALUES(?,?,?,?,'approved','',?)")
   .bind('r'+i,'a','guide-bj-national',JSON.stringify({kind:'seat-power',field,value:seatOptions[field][0],date:new Date(now-i+8*3600000).toISOString().slice(0,10)}),now-i).run();
 }
 assert.equal(await ask(''),'power');
 await db.prepare("INSERT INTO reviews VALUES(?,?,?,?,'approved','',?)")
  .bind('old','b','guide-bj-national',JSON.stringify({kind:'seat-power',value:'available',date:today()}),now).run();
 assert.equal(await ask(''),'wifi');
 await db.prepare("INSERT INTO reviews VALUES(?,?,?,?,'approved','',?)")
  .bind('invalid','b','guide-bj-national',JSON.stringify({kind:'seat-power',field:'removed'}),now-60).run();
 assert.equal(await ask(''),'wifi');
});

const claimVenue='guide-bj-national';
const application={role:'场馆经理',proof:'请拨打官网公布的总机转场馆运营部，核对值班记录'};
const decision=(action='approve')=>({action,note:'已独立核对门店经营职责'});
const management={answers:{hours:'09:00—18:30',wifi:false},contact:'场馆经理'};
async function claimSetup(){
 const context=await setup(),{db,call,callRaw}=context;
 await (await discoveryReady).ensureDiscovery(db);
 const apply=(uid='a',id=claimVenue)=>callRaw('claims/'+id,'POST',application,uid);
 const decide=(id,action,uid='owner')=>call('claims/'+id+'/decision','POST',decision(action),uid);
 const state=async(uid='a')=>(await callRaw('claims/'+claimVenue,'GET',undefined,uid)).body.status;
 return {...context,apply,decide,state};
}

test('认领限已署名用户与试点场馆，核验材料只进专用审核队列，不允许自审',async()=>{
 const {call,apply,decide,state}=await claimSetup(),path='claims/'+claimVenue;
 assert.equal((await apply('')).status,401);
 assert.equal((await apply('unregistered')).status,400);
 assert.equal((await apply('a','guide-bj-city')).status,404);
 assert.equal((await call(path,'POST',application,'a','https://other.example')).status,403);
 for(const body of [{},{...application,role:'短'},{...application,proof:'太短'}]){
  assert.equal((await call(path,'POST',body)).status,400);
 }
 assert.equal(await state(),'available');
 const r=await apply();
 assert.equal(r.status,201);
 assert.equal(r.body.status,'pending');
 const {id}=r.body;
 assert.equal(await state(),'pending');
 for(const who of ['','a','b'])assert.equal((await call('claims','GET',undefined,who)).status,who?403:401);
 const queue=await call('claims','GET',undefined,'owner');
 assert.equal(queue.status,200);
 assert.equal(queue.claims.find(x=>x.id===id).proof,application.proof);
 assert.equal((await decide(id,'approve','b')).status,403);
 assert.equal((await call('claims/'+id+'/decision','POST',{action:'approve',note:'过短'},'owner')).status,400);
 assert.equal((await call('review/review/'+id,'POST',decision(),'owner')).status,409);
 for(const [route,user] of [[path,'b'],['contributions','a'],['review-queue','owner'],['places/'+claimVenue+'/community','a'],['places/'+claimVenue,'']]){
  const reply=await call(route,'GET',undefined,user);
  assert.ok(!JSON.stringify(reply).includes(application.proof),route);
 }
 assert.equal((await decide(id,'reject')).status,200);
 assert.equal(await state(),'rejected');
 const own=await apply('owner');
 assert.equal(own.status,201);
 assert.equal((await decide(own.body.id,'approve')).status,403);
});

test('同店认领并发只允许一人进入审核，获准后独占，撤销后可重新申请',async()=>{
 const {apply,state,decide}=await claimSetup();
 const pair=await Promise.all([apply('a'),apply('b')]);
 assert.deepEqual(pair.map(x=>x.status).sort(),[201,409]);
 const index=pair.findIndex(x=>x.status===201),{id}=pair[index].body;
 const [winner,other]=index?['b','a']:['a','b'];
 assert.equal(await state(winner),'pending');
 assert.equal(await state(other),'occupied');
 assert.equal((await decide(id,'approve')).status,200);
 assert.equal((await decide(id,'reject')).status,409);
 assert.equal(await state(winner),'approved');
 assert.equal(await state(other),'occupied');
 assert.equal((await apply(other)).status,409);
 assert.equal((await decide(id,'revoke')).status,200);
 assert.equal(await state(winner),'revoked');
 assert.equal((await apply(other)).status,201);
});

test('认领授权仅作用于本店且仍需逐条审核，认领证明与批注不进入公开资料',async()=>{
 const {call,apply,decide}=await claimSetup();
 const path='managed/'+claimVenue,detail='places/'+claimVenue;
 const {id}=(await apply()).body;
 assert.equal((await call(path,'GET',undefined,'')).status,401);
 assert.equal((await call(path,'POST',management)).status,403);
 assert.equal((await decide(id,'approve')).status,200);
 assert.equal((await call(path,'GET',undefined,'b')).status,403);
 assert.equal((await call(path,'POST',management,'b')).status,403);
 assert.equal((await call('managed/guide-hz-city')).status,403);
 const form=await call(path);
 assert.equal(form.status,200);
 assert.deepEqual(form.fields.map(x=>x.key).sort(),['cost','deskFits','entry','hours','laptopFriendly','plugs','wifi']);
 assert.equal((await call(path,'POST',{...management,answers:{name:'改名'}})).status,400);
 const before=(await call(detail)).place;
 const update=await call(path,'POST',management);
 assert.equal(update.status,201);
 assert.deepEqual((await call(detail)).place,before);
 const entry=(await call('review-queue','GET',undefined,'owner')).reviews.find(r=>r.payload.kind==='merchant');
 assert.ok(entry);
 assert.equal((await call('review/review/'+entry.id,'POST',decision(),'a')).status,403);
 assert.equal((await call('review/review/'+entry.id,'POST',decision(),'owner')).status,200);
 const after=(await call(detail,'GET',undefined,'')).place;
 assert.equal(after.hours,management.answers.hours);
 assert.equal(after.wifi,false);
 assert.equal(after.evidence.hours.kind,'merchant');
 assert.deepEqual((await call(detail+'/community','GET',undefined,'')).visits,[]);
 for(const privateText of [application.proof,decision().note]){
  assert.ok(!JSON.stringify(after).includes(privateText));
 }
});

test('撤销认领立即失去管理权限，旧商家修改即使原人再次认领也不能批准',async()=>{
 const {call,apply,decide}=await claimSetup();
 const path='managed/'+claimVenue,detail='places/'+claimVenue;
 const {id}=(await apply()).body;
 assert.equal((await decide(id,'approve')).status,200);
 const before=(await call(detail)).place;
 assert.equal((await call(path,'POST',management)).status,201);
 const entry=(await call('review-queue','GET',undefined,'owner')).reviews.find(r=>r.payload.kind==='merchant');
 const approve=()=>call('review/review/'+entry.id,'POST',decision(),'owner');
 assert.equal((await decide(id,'revoke')).status,200);
 assert.equal((await call(path)).status,403);
 assert.equal((await call(path,'POST',management)).status,403);
 assert.equal((await approve()).status,409);
 const renewed=await apply();
 assert.equal(renewed.status,201);
 assert.equal((await decide(renewed.body.id,'approve')).status,200);
 assert.equal((await approve()).status,409);
 assert.deepEqual((await call(detail)).place,before);
});

test('提交商家修改后门店迁址，拒绝旧认领的待审资料，避免串店',async()=>{
 const {db,call,apply,decide}=await claimSetup();
 const {id}=(await apply()).body;
 assert.equal((await decide(id,'approve')).status,200);
 const update=await call('managed/'+claimVenue,'POST',management);
 assert.equal(update.status,201);
 await db.prepare("UPDATE places SET payload=json_set(payload,'$.address','已搬迁至新址') WHERE id=?").bind(claimVenue).run();
 assert.equal((await call('managed/'+claimVenue)).status,404);
 const before=(await call('places/'+claimVenue)).place;
 assert.equal((await call('review/review/'+update.id,'POST',decision(),'owner')).status,409);
 assert.deepEqual((await call('places/'+claimVenue)).place,before);
});

test('管理资料同一认领仅允许一条待审，审批瞬间撤销不得更新地点或留下批准记录',async()=>{
 const {db,call,apply,decide}=await claimSetup();
 const {id}=(await apply()).body;
 assert.equal((await decide(id,'approve')).status,200);
 const path='managed/'+claimVenue,before=(await call('places/'+claimVenue)).place;
 const save=()=>call(path,'POST',management);
 const both=await Promise.all([save(),save()]);
 assert.deepEqual(both.map(x=>x.status).sort(),[201,409]);
 const reviewId=both.find(x=>x.status===201).id;
 const batch=db.batch.bind(db);
 db.batch=async items=>{
  await db.prepare("UPDATE reviews SET status='claim-revoked' WHERE id=?").bind(id).run();
  return batch(items);
 };
 assert.equal((await call('review/review/'+reviewId,'POST',decision(),'owner')).status,409);
 assert.deepEqual((await call('places/'+claimVenue)).place,before);
 assert.equal((await db.prepare('SELECT status FROM reviews WHERE id=?').bind(reviewId).first()).status,'pending');
 assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM audit WHERE subject=? AND action='approve'").bind(reviewId).first()).n,0);
});

test('所有地点认领范围与指南一致，隐藏地点失去申请资格且不得通过旧申请',async()=>{
 const {call,apply,decide}=await claimSetup();
 const rows=(await call('places')).places;
 for(const row of rows){
  assert.equal((await call('claims/'+row.id)).status,row.seatGuide?200:404,row.id);
 }
 const {id}=(await apply()).body;
 assert.equal((await call('review/place/'+claimVenue,'POST',{action:'hide',note:'请先核实地点状态'},'owner')).status,200);
 assert.equal((await call('claims/'+claimVenue)).status,404);
 assert.equal((await apply('b')).status,404);
 assert.equal((await decide(id,'approve')).status,404);
 assert.equal((await decide(id,'reject')).status,200);
});

test('试点逐题显示最新已通过的到访日期，不计本人待审、退回、其他门店或普通体验',async t=>{
 const {db,call}=await setup();
 await (await discoveryReady).ensureDiscovery(db);
 const start=Date.parse('2026-12-29T12:00:00+08:00');
 const clock=t.mock.method(Date,'now',()=>start);
 const path='places/'+claimVenue;
 const dates=async (user='')=>(await call(path+'/community','GET',undefined,user)).verifiedVisits;
 const answer=async(field,act)=>{
  const r=await call(path+'/seat-power','POST',{field,value:seatOptions[field][0]});
  assert.equal(r.status,201);
  if(act)assert.equal((await call('review/review/'+r.id,'POST',decision(act),'owner')).status,200);
  return r.id;
 };
 assert.deepEqual(await dates(),{});
 const first=await answer('wifi');
 assert.deepEqual(await dates('a'),{});
 clock.mock.mockImplementation(()=>start+86400000);
 await answer('wifi','approve');
 assert.equal((await call('review/review/'+first,'POST',decision(),'owner')).status,200);
 assert.deepEqual(await dates(),{wifi:'2026-12-30'});
 clock.mock.mockImplementation(()=>start+2*86400000);
 await answer('desk','reject');
 clock.mock.mockImplementation(()=>start+3*86400000);
 const legacy=await answer('power','approve');
 await db.prepare("UPDATE reviews SET payload=json_remove(payload,'$.field') WHERE id=?").bind(legacy).run();
 const regular=await call(path+'/reviews','POST',{date:today(),period:'下午',text:'下午到访感受，环境很安静。',spend:0});
 assert.equal((await call('review/review/'+regular.id,'POST',decision(),'owner')).status,200);
 assert.deepEqual(await dates(),{wifi:'2026-12-30',power:'2027-01-01'});
 assert.deepEqual((await call('places/guide-hz-city/community')).verifiedVisits,{});
 const outside=await call('places/guide-bj-city/seat-power','POST',{value:'available'});
 assert.equal((await call('review/review/'+outside.id,'POST',decision(),'owner')).status,200);
 assert.equal((await call('places/guide-bj-city/community')).verifiedVisits,undefined);
});

test('商家逐字段保留历次审核日期，退回不更新，旧版只为曾经回答的字段补日期',async t=>{
 const {call,apply,decide,db}=await claimSetup();
 const start=Date.parse('2026-12-29T12:00:00+08:00');
 const clock=t.mock.method(Date,'now',()=>start);
 const {id}=(await apply()).body;
 assert.equal((await decide(id,'approve')).status,200);
 const merchant=async()=>(await call('places/'+claimVenue)).place.merchant;
 const submit=async(day,answers,act='approve')=>{
  clock.mock.mockImplementation(()=>start+day*86400000);
  const r=await call('managed/'+claimVenue,'POST',{...management,answers});
  assert.equal(r.status,201);
  assert.equal((await call('review/review/'+r.id,'POST',decision(act),'owner')).status,200);
 };
 await submit(0,management.answers);
 assert.deepEqual((await merchant()).dates,{wifi:'2026-12-29',hours:'2026-12-29'});
 await db.prepare("UPDATE places SET payload=json_remove(payload,'$.merchant.dates') WHERE id=?").bind(claimVenue).run();
 await submit(1,{entry:'出示有效证件'});
 assert.deepEqual((await merchant()).dates,{wifi:'2026-12-29',hours:'2026-12-29',entry:'2026-12-30'});
 await submit(2,{wifi:true});
 const dates={wifi:'2026-12-31',hours:'2026-12-29',entry:'2026-12-30'};
 assert.deepEqual((await merchant()).dates,dates);
 await submit(3,{wifi:false},'reject');
 assert.deepEqual((await merchant()).dates,dates);
});

test('已认领的代表不可给自家场馆留座位反馈，历史待审记录只能退回，其他场馆与访客仍可用',async()=>{
 const {call,apply,decide}=await claimSetup();
 const path='places/'+claimVenue+'/seat-power';
 const answer={field:'desk',value:'fits'};
 const existing=await call(path,'POST',answer);
 assert.equal(existing.status,201);
 const {id}=(await apply()).body;
 assert.equal((await decide(id,'approve')).status,200);
 const represented=async who=>(await call('places/'+claimVenue+'/community','GET',undefined,who)).representative;
 assert.equal(await represented('a'),true);
 assert.equal(await represented('b'),false);
 assert.equal(await represented(''),false);
 assert.equal((await call(path,'POST',answer)).status,403);
 assert.equal((await call(path,'POST',{value:'available'})).status,403);
 const review='review/review/'+existing.id;
 assert.equal((await call(review,'POST',decision(),'owner')).status,409);
 assert.equal((await call(review,'POST',decision('reject'),'owner')).status,200);
 assert.equal((await call(path,'POST',answer,'b')).status,201);
 assert.equal((await call('places/guide-hz-city/seat-power','POST',answer)).status,201);
});

test('场馆代表不能以访客身份提交本店体验、核对、补充和空位，旧体验仅能退回',async()=>{
 const {call,apply,decide}=await claimSetup();
 const path='places/'+claimVenue+'/';
 const drafts={
  reviews:{date:today(),period:'下午',text:'现场安静，靠窗有可用座位。',spend:0},
  confirm:{fields:['hours'],note:'已查看门口营业时间'},
  supplements:{field:'plugs',value:'1—5 个',date:today(),text:'靠窗一排看到四个插座',sourceUrl:''},
  seats:{status:'available'}
 };
 const existing=await call(path+'reviews','POST',drafts.reviews);
 assert.equal(existing.status,201);
 const {id}=(await apply()).body;
 assert.equal((await decide(id,'approve')).status,200);
 for(const [route,body] of Object.entries(drafts)){
  assert.equal((await call(path+route,'POST',body)).status,403,route);
 }
 const review='review/review/'+existing.id;
 assert.equal((await call(review,'POST',decision(),'owner')).status,409);
 assert.equal((await call(review,'POST',decision('reject'),'owner')).status,200);
 const publicState=await call(path+'community','GET',undefined,'');
 assert.deepEqual(publicState.visits,[]);
 assert.equal(publicState.seat,null);
 assert.equal((await call(path+'reviews','POST',drafts.reviews,'b')).status,201);
 assert.equal((await call('places/guide-hz-city/reviews','POST',drafts.reviews)).status,201);
});

async function trustFixture(t){
 const context=await claimSetup();
 const {db,call}=context;
 const now=Date.parse('2027-01-15T07:59:59+08:00');
 t.mock.method(Date,'now',()=>now);
 const day=86400000;
 const summary=async (uid='',id=claimVenue)=>(await call('places/'+id+'/community','GET',undefined,uid)).trust;
 let sequence=0;
 async function add(author,field,value,{age=0,status='approved',kind='seat-power',id=claimVenue,
  date=new Date(now-age+8*3600000).toISOString().slice(0,10)}={}){
  const payload=JSON.stringify({kind,field,value,date,text:'未用于汇总的原始内容'});
  await db.prepare("INSERT INTO reviews VALUES(?,?,?,?,?,'',?)").bind('observation-'+(++sequence),author,id,payload,status,now-age).run();
 }
 return {...context,day,add,summary};
}

test('试点近 30 天按账号每题只取最新已审选择，兼容旧供电，不暴露账号或原文',async t=>{
 const {day,add,summary}=await trustFixture(t);
 assert.deepEqual(await summary(),{});
 await add('a',undefined,'available',{age:6*day});
 await add('a','power','not-found',{age:3*day});
 await add('a','power','available',{age:day,status:'pending'});
 await add('b',undefined,'available',{age:2*day});
 await add('a','desk','tight',{age:4*day});
 await add('b','desk','fits',{age:day});
 await add('a','quiet','noisy',{age:5*day});
 await add('b','quiet','quiet',{age:3*day});
 await add('a','wifi','failed',{age:7*day});
 await add('b','wifi','connected',{age:4*day});
 await add('b','wifi','failed',{status:'rejected'});
 const expected={
  power:{positive:1,negative:1,latest:'2027-01-13'},
  desk:{positive:1,negative:1,latest:'2027-01-14'},
  quiet:{positive:1,negative:1,latest:'2027-01-12'},
  wifi:{positive:1,negative:1,latest:'2027-01-11'}
 };
 for(const uid of ['','a','b','owner'])assert.deepEqual(await summary(uid),expected);
 assert.deepEqual(await summary('','guide-hz-city'),{});
});

test('口碑统计取最近 30 天，不计过期、未来、问题无效或未经审核的数据，非试点不返回',async t=>{
 const {add,summary,day}=await trustFixture(t);
 await add('a','wifi','connected',{age:30*day});
 await add('b','quiet','quiet',{age:-1});
 await add('a','quiet','noisy',{status:'pending'});
 await add('a','desk','fits',{status:'rejected'});
 await add('b','power','available',{kind:'supplement'});
 await add('a','power','not-found',{kind:'merchant'});
 await add('b','missing','noisy');
 await add('b','wifi','connected',{date:'2027-01-14'});
 await add('b','power','available',{date:'2027-01-16'});
 await add('a',null,'available');
 await add('b','','not-found');
 await add('b',['power'],'available');
 await add('b','quiet',['quiet']);
 await add('a','desk',null);
 await add('a','quiet','available');
 await add('b','wifi','connected',{id:'guide-hz-city'});
 await add('a','power','available',{id:'guide-bj-city'});
 assert.deepEqual(await summary('a'),{});
 assert.equal(await summary('','guide-bj-city'),undefined);
 await add('a','wifi','connected',{age:30*day-1});
 await add('a','wifi','invalid');
 await add('b','power','not-found');
 assert.deepEqual(await summary(),{
  wifi:{positive:1,negative:0,latest:'2026-12-16'},
  power:{positive:0,negative:1,latest:'2027-01-15'}
 });
});

test('口碑汇总不受社区展示条数限制，当前代表的旧反馈不计入本店但仍计入其他店',async t=>{
 const {add,summary,apply,decide,day}=await trustFixture(t);
 await add('a','power','available',{age:day});
 await add('a','power','available',{age:day,id:'guide-hz-city'});
 for(let i=0;i<61;i++)await add('visitor-'+i,'power','not-found',{age:2*day});
 assert.deepEqual(await summary(),{power:{positive:1,negative:61,latest:'2027-01-14'}});
 const {id}=(await apply()).body;
 assert.equal((await decide(id,'approve')).status,200);
 assert.deepEqual(await summary('a'),{power:{positive:0,negative:61,latest:'2027-01-13'}});
 assert.deepEqual(await summary('','guide-hz-city'),{power:{positive:1,negative:0,latest:'2027-01-14'}});
});

test('十处公开资料附逐项出处，九家公共图书馆普通阅览免费，历史消费线索不代替当前报价',async()=>{
 const {db,call}=await claimSetup();
 const list=(await call('places','GET',undefined,'')).places;
 const pilots=list.filter(p=>p.seatGuide);
 assert.equal(pilots.length,10);
 assert.equal(list.filter(p=>p.publicFacts?.length).length,10);
 const {publicationIssues}=await import(pathToFileURL(resolve(prefix+'server/validation.mjs')).href);
 for(const row of pilots){
  const {id,publicFacts}=row;
  assert.ok(publicFacts?.length,id);
  assert.deepEqual(publicFacts,officeFacts[id].map(({value,...fact})=>fact),id);
  for(const fact of officeFacts[id]){
   if(fact.value!==undefined)assert.equal(row[fact.field],fact.value,id+' '+fact.field);
  }
  assert.equal(row.reviewStatus,'candidate');
  assert.equal(row.discovery,true);
  assert.equal(row.cost,id==='tencent-1495878479948436991'?'unknown':'free',id);
  assert.equal(row.laptopFriendly,false,id);
  assert.equal(row.deskFits,false,id);
  for(const fact of publicFacts){
   assert.ok(fact.field.trim()&&fact.text.trim()&&fact.source.trim(),id);
   assert.equal(new URL(fact.url).protocol,'https:',id);
   assert.match(fact.checkedAt,/^\d{4}-\d{2}-\d{2}$/);
   assert.ok(fact.checkedAt<=today(),id);
  }
  assert.deepEqual(row.publicationIssues,publicationIssues(row),id);
  assert.ok(row.publicationIssues.some(issue=>issue.includes('缺少逐项依据')),id);
  const detail=(await call('places/'+id,'GET',undefined,'')).place;
  assert.deepEqual(detail.publicFacts,publicFacts,id);
  assert.deepEqual(detail.publicationIssues,row.publicationIssues,id);
  const raw=JSON.parse((await db.prepare('SELECT payload FROM places WHERE id=?').bind(id).first()).payload);
  assert.equal(raw.publicFacts,undefined,id);
  assert.deepEqual(row.evidence,raw.evidence,id);
 }
});

test('公开资料只补空缺，不得覆盖人工价格、明确否定或旧地址之外的场馆',async()=>{
 const {db}=await claimSetup();
 const {withResearch}=await import(pathToFileURL(resolve(prefix+'server/research.mjs')).href);
 const id='guide-bj-national';
 const raw=JSON.parse((await db.prepare('SELECT payload FROM places WHERE id=?').bind(id).first()).payload);
 const input={...raw,id};
 assert.equal(input.cost,'unknown');
 assert.equal(withResearch(input).cost,'free');
 assert.equal(input.cost,'unknown');
 for(const [key,value] of Object.entries({name:'更名后分馆',address:'已迁至新馆',city:'杭州'})){
  const changed=withResearch({...input,[key]:value});
  assert.equal(changed.publicFacts,undefined,key);
  assert.equal(changed.cost,'unknown',key);
  assert.equal(changed.entry,input.entry,key);
 }
 for(const source of [{observations:{cost:{}}},{evidence:{cost:{}}},{confirmations:{cost:{}}},{merchant:{dates:{cost:today()}}},{merchant:{fields:['cost']}},{budget:'¥25'}]){
  const result=withResearch({...input,...source});
  assert.equal(result.cost,'unknown');
  assert.equal(result.publicFacts.some(f=>f.field==='cost'),false);
 }
 const actual={cost:'paid',budget:'¥25',price:'¥25',basis:'临时收费规则',entry:'前台现场登记',hours:'本周仅周日开放',wifi:false};
 for(const update of [{},{merchant:{fields:Object.keys(actual)}},{observations:{cost:{value:'paid'},wifi:{value:false}}}]){
  const result=withResearch({...input,...actual,...update});
  for(const [key,value] of Object.entries(actual))assert.equal(result[key],value,key);
 }
});

test('问卷、到访日期和近 30 天统计一致排除当前场馆代表、错误答案和未来记录',async t=>{
 const {call,apply,decide,add}=await trustFixture(t);
 const community=()=>call('places/'+claimVenue+'/community','GET',undefined,'');
 const first=(await community()).question;
 const value=seatOptions[first][0];
 await add('b',first,'invalid');
 await add('b',first,value,{age:-1});
 await add('b',first,value,{date:'2027-01-14'});
 await add('a',first,value);
 const before=await community();
 assert.notEqual(before.question,first);
 assert.deepEqual(before.verifiedVisits,{[first]:'2027-01-15'});
 const {id}=(await apply()).body;
 assert.equal((await decide(id,'approve')).status,200);
 const after=await community();
 assert.equal(after.question,first);
 assert.deepEqual(after.verifiedVisits,{});
 assert.deepEqual(after.trust,{});
});
