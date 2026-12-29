import {fail,text,one} from './validation.mjs';
import {withResearch} from './research.mjs';

// Distinct states keep private applications out of the public visit and review paths.
const active="status IN ('claim-pending','claim-approved')";
export function eligible(row){
 const p=withResearch({...JSON.parse(row.payload),id:row.id});
 if(!p.seatGuide)fail(404,'该地点暂未开放认领');
 return p;
}
export async function claims({db,first,all,q,uid,now,auth,profile,reviewer,rate,visible,path,method,body,json,uuid}){
 auth();
 const id=path[1];
 if(path.length===1&&method==='GET'){
  reviewer();
  const rows=await all(`SELECT r.*,u.name AS applicant,p.payload AS venue FROM reviews r
   JOIN places p ON p.id=r.place_id LEFT JOIN profiles u ON u.uid=r.author
   WHERE r.${active} ORDER BY r.created_at DESC`);
  return json({claims:rows.map(r=>{
   const {role,proof}=JSON.parse(r.payload),{name,address}=JSON.parse(r.venue);
   return {id:r.id,placeId:r.place_id,name,address,applicant:r.applicant,role,proof,status:r.status.slice(6),createdAt:r.created_at};
  })});
 }
 const audit=(key,action)=>q("INSERT INTO audit(id,actor,subject,action,note,at) SELECT ?,?,?,?,'',? WHERE changes()=1",uuid(),uid,key,action,now);
 if(path.length===3&&path[2]==='decision'&&method==='POST'){
  reviewer();await rate();
  const b=await body(),act=one(b.action,['approve','reject','revoke']),note=text(b.note,6,300);
  const r=await first(`SELECT * FROM reviews WHERE id=? AND ${active}`,id);
  if(!r)fail(409,'申请已处理');
  if(r.author===uid)fail(403,'不能审核自己的认领');
  const state={approve:'approved',reject:'rejected',revoke:'revoked'}[act];
  const expected=act==='revoke'?'claim-approved':'claim-pending';
  if(r.status!==expected)fail(409,'申请状态已变化');
  const venue=act==='approve'?await visible(r.place_id):null;
  if(venue)eligible(venue);
  const guard=venue?" AND EXISTS(SELECT 1 FROM places WHERE id=? AND payload=? AND status IN ('candidate','published'))":"";
  const statement=q('UPDATE reviews SET status=?,note=? WHERE id=? AND status=?'+guard,'claim-'+state,note,id,expected,...(venue?[venue.id,venue.payload]:[]));
  const key=uuid();
  await db.batch([statement,q("INSERT INTO audit(id,actor,subject,action,note,at) SELECT ?,?,?,?, ?,? WHERE changes()=1",key,uid,id,'claim-'+act,note,now)]);
  if(!await first('SELECT id FROM audit WHERE id=?',key))fail(409,'状态已变化，请刷新');
  return json({saved:true,status:state});
 }
 if(path.length!==2)fail(404,'接口不存在');
 const venue=await visible(id);eligible(venue);
 if(method==='GET'){
  const r=await first(`SELECT status,note,author FROM reviews WHERE place_id=? AND ${active}`,id)
   ||await first("SELECT status,note,author FROM reviews WHERE place_id=? AND author=? AND status IN ('claim-rejected','claim-revoked') ORDER BY created_at DESC,rowid DESC LIMIT 1",id,uid);
  if(!r||r.author!==uid)return json({status:r?'occupied':'available',note:''});
  return json({status:r.status.slice(6),note:r.status==='claim-approved'?'':r.note});
 }
 if(method!=='POST')fail(405,'不支持的操作');
 await profile();await rate(5);
 const b=await body(),application={kind:'claim',role:text(b.role,2,40),proof:text(b.proof,10,400)};
 const key=uuid();
 await db.batch([q(`INSERT INTO reviews(id,author,place_id,payload,status,note,created_at)
 SELECT ?,?,?,?,'claim-pending','',? WHERE NOT EXISTS(SELECT 1 FROM reviews WHERE place_id=? AND ${active})
 AND EXISTS(SELECT 1 FROM places WHERE id=? AND payload=? AND status IN ('published','candidate'))`,
 key,uid,id,JSON.stringify(application),now,id,id,venue.payload),audit(key,'claim')]);
 if(!await first('SELECT id FROM reviews WHERE id=?',key))fail(409,'该地点已有认领或资料已更新，请刷新');
 return json({id:key,status:'pending'},201);
}
