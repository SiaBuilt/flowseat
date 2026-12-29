import {fail,one} from './validation.mjs';

const questions={
 power:{period:'座位供电',answers:{available:'这次坐的位置能接电。','not-found':'这次坐的位置附近没找到可用插座。'}},
 quiet:{period:'座位周围',answers:{quiet:'这次坐的位置周围很安静。',noisy:'这次坐的位置周围有些吵。'}},
 wifi:{period:'无线网络',answers:{connected:'这次在座位上连上了场馆提供的无线网。',failed:'这次在座位上尝试连接场馆无线网，没有连上。'}},
 desk:{period:'桌面空间',answers:{fits:'这次座位的桌面放得下我的电脑和鼠标。',tight:'这次座位的桌面同时放电脑和鼠标有点挤。'}}
};
const fields=Object.keys(questions);
const dayMs=86400000;
const localDay=now=>Math.floor((now+8*3600000)/dayMs);

function seatQuestion(place,answered,now){
 const labels=place.seatGuide.notes.map(note=>note.label);
 const known={
  power:labels.includes('接电')||Boolean(place.plugs&&place.plugs!=='待确认'),
  quiet:labels.includes('安静区')||place.zones?.includes('quiet')||Boolean(place.observations?.zones),
  wifi:labels.includes('联网')||typeof place.wifi==='boolean',
  desk:labels.includes('桌面')||place.deskFits===true||Boolean(place.evidence?.deskFits||place.observations?.deskFits||place.merchant?.dates?.deskFits||place.merchant?.fields?.includes('deskFits'))
 };
 // Prioritize unanswered gaps, then reconfirm known facts, then refresh the oldest observation.
 const unanswered=fields.filter(field=>!answered.has(field));
 const missing=unanswered.filter(field=>!known[field]);
 const pool=missing.length?missing:unanswered.length?unanswered:fields.filter(field=>answered.get(field)===Math.min(...answered.values()));
 const offset=[...place.id].reduce((sum,c)=>sum+c.charCodeAt(0),0);
 return pool[(localDay(now)+offset)%pool.length];
}

export function seatObservation(place,b,now){
 if(Object.keys(b).some(key=>key!=='field'&&key!=='value'))fail(400,'只需选择本次座位的情况');
 const field=one(b.field===undefined?'power':b.field,place.seatGuide?fields:['power']);
 const {period,answers}=questions[field],value=one(b.value,Object.keys(answers));
 return {kind:'seat-power',field,value,period,date:new Date(localDay(now)*dayMs).toISOString().slice(0,10),spend:'',text:answers[value]};
}

// Filter before ranking: a malformed observation cannot eclipse a valid one.
// Aggregate in SQLite so neither the 60-visit preview limit nor account data enters the result.
export async function seatFeedback(place,all,uid,now){
 if(!place.seatGuide)return {question:'power'};
 // Personal pending answers may rotate only the author's next question.
 // Keep the all-time last verified day for clients predating the rolling summary.
 const cutoff=now-30*dayMs;
 const options=fields.flatMap(field=>[field,...Object.keys(questions[field].answers)]);
 const rows=await all(`WITH options(field,yes,no) AS (VALUES ${fields.map(()=>'(?,?,?)').join(',')}),
   observations AS (
    SELECT r.rowid AS sequence,r.author,r.status,r.created_at,json_extract(r.payload,'$.date') AS day,
     CASE WHEN json_type(r.payload,'$.field') IS NULL THEN 'power' ELSE json_extract(r.payload,'$.field') END AS field,
     json_extract(r.payload,'$.value') AS answer
    FROM reviews r WHERE r.place_id=? AND (r.status='approved' OR (r.status='pending' AND r.author=?)) AND r.created_at<=?
     AND json_extract(r.payload,'$.kind')='seat-power' AND trim(r.author)<>''
     AND NOT EXISTS(SELECT 1 FROM reviews c WHERE c.place_id=r.place_id AND c.author=r.author AND c.status='claim-approved')
   ), ranked AS (
    SELECT field,day,created_at,status,answer=yes AS positive,
     ROW_NUMBER() OVER(PARTITION BY author,field,status ORDER BY created_at DESC,sequence DESC) AS rank
    FROM observations JOIN options USING(field)
    WHERE answer IN (yes,no) AND day=date(created_at/1000,'unixepoch','+8 hours')
   )
   SELECT field,
    MAX(created_at) AS asked,
    MAX(day) FILTER(WHERE status='approved') AS latest,
    SUM(positive) FILTER(WHERE status='approved' AND created_at>?) AS positive,
    SUM(1-positive) FILTER(WHERE status='approved' AND created_at>?) AS negative
   FROM ranked WHERE rank=1 GROUP BY field`,...options,place.id,uid,now,cutoff,cutoff);
 const answered=new Map(),trust={},verifiedVisits={};
 for(const {field,asked,latest,positive,negative} of rows){
  if(asked>cutoff)answered.set(field,asked);
  if(latest)verifiedVisits[field]=latest;
  if(positive+negative>0)trust[field]={positive,negative,latest};
 }
 return {question:seatQuestion(place,answered,now),verifiedVisits,trust};
}
