const test=require('node:test'),assert=require('node:assert/strict');
test('资料清单区分未核实和明确否定，跳过已答字段，每次仅问三项',async()=>{
 const {queue}=await import('../scripts/venue-queue.mjs');
 const blank={id:'guide-bj-haidian',name:'海淀区图书馆（中关村总馆）',city:'北京',address:'北京市海淀区丹棱街16号海兴大厦C座',wifi:null,laptopFriendly:false,deskFits:false,entry:'进入条件待确认',hours:'开放时间待确认',cost:'unknown',plugs:'待确认'};
 const known={...blank,id:'other',wifi:false,observations:{deskFits:{value:false}},merchant:{fields:['laptopFriendly']},cost:'free'};
 const rows=queue([known,{...blank,demo:true},blank]);
 assert.equal(rows.length,2);
 assert.deepEqual(rows[0].ask,['laptopFriendly','deskFits','plugs']);
 assert.deepEqual(rows[1].missing,['plugs','entry','hours']);
 assert.match(rows[0].phone,/^010-/);
 assert.equal(rows[1].phone,'');
 assert.equal(queue([{...blank,address:'迁址'}])[0].phone,'');
});
test('历史上海地点依然按名称和地址核对电话，跨城不得带出',async()=>{
 const {queue}=await import('../scripts/venue-queue.mjs');
 const p={id:'tencent-1323168865883257290',name:'徐家汇书院(徐汇区图书馆)',address:'上海市徐汇区漕溪北路158号'};
 assert.equal(queue([p])[0].phone,'021-64271320');
 assert.equal(queue([{...p,city:'杭州'}])[0].phone,'');
});
test('十处逐区核实，仅精确匹配出问题，保留历次商家答复',async()=>{
 const {queue}=await import('../scripts/venue-queue.mjs');
 const guides=require('../site-preview/data/seat-guides.json');
 const places=Object.entries(guides).map(([id,p])=>({id,...p,merchant:{fields:[],dates:{deskFits:'2026-12-01'}}}));
 const rows=queue(places);
 assert.equal(rows.length,10);
 assert.equal(rows.filter(r=>r.phone).length,8);
 for(const r of rows){
  assert.ok(r.area&&r.questions[0].includes(r.area));
  assert.ok(!r.missing.includes('deskFits'));
 }
 assert.equal(queue([{...places[0],address:'已迁址'}])[0].area,'');
});
