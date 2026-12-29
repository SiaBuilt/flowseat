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
