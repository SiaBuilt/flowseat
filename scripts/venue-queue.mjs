// Read a public /api/places snapshot from stdin. Does not contact any venue.
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import contacts from './venue-contacts.json' with {type:'json'};
import guides from '../site-preview/data/seat-guides.json' with {type:'json'};
const areas={
 'tencent-5528072624503891635':'三楼阅读广场',
 'tencent-1323168865883257290':'二楼阅览区',
 'tencent-1495878479948436991':'二楼工作区',
 'guide-bj-national':'总馆北区中文图书区',
 'guide-bj-haidian':'丹棱街总馆自习室',
 'guide-sz-nanshan':'一楼自习室',
 'guide-sz-baoan':'总馆阅览区',
 'guide-hz-city':'二楼自修区',
 'guide-hz-binjiang':'七、八楼',
 'guide-dl-library':'西楼自习区'
};
const fields=[
 ['laptopFriendly','能带自己的电脑连续工作两小时吗，哪些区域允许？'],
 ['deskFits','有能平放笔记本和鼠标的桌位吗，在哪层？'],
 ['plugs','桌边可用插座有几个，能边充边用吗？'],
 ['cost','自习需要付费或最低消费吗？'],
 ['wifi','有访客无线网吗，怎么认证？'],
 ['entry','入座要预约、带证件或办卡吗？'],
 ['hours','工作日和周末自习区分别几点开放？']
];
export function missing(p){
 const known={laptopFriendly:p.laptopFriendly===true,deskFits:p.deskFits===true,
  plugs:!!p.plugs&&!/待|未知/.test(p.plugs),cost:['paid','free','purchase'].includes(p.cost),
  wifi:typeof p.wifi==='boolean',entry:!!p.entry&&!/待确认|未知|待核实/.test(p.entry),hours:!!p.hours&&!/待确认|未知|待核实/.test(p.hours)};
 return fields.filter(([k])=>!known[k]&&!p.evidence?.[k]&&!p.observations?.[k]&&!p.confirmations?.[k]&&!p.merchant?.fields?.includes(k)&&!p.merchant?.dates?.[k]);
}
export function queue(places){
 return places.filter(p=>!p.demo).map(p=>{
  const listed=contacts[p.id],gaps=missing(p);
  const contact=listed&&listed.city===(p.city||'上海')&&listed.name===p.name&&listed.address===p.address?listed:null;
  const guide=guides[p.id];
  const area=guide&&guide.name===p.name&&guide.city===(p.city||'上海')&&guide.address===p.address?areas[p.id]:'';
  const fieldsToAsk=gaps.slice(0,3);
  return {id:p.id,area,city:p.city||'上海',name:p.name,phone:contact?.phone||'',source:contact?.url||p.workSource||p.sourceUrl||'',
   missing:gaps.map(([k])=>k),ask:fieldsToAsk.map(([k])=>k),questions:fieldsToAsk.map(([,question],i)=>i===0&&area?'想确认一下'+area+'，'+question:question)};
 }).filter(r=>r.missing.length).sort((a,b)=>Number(!!b.phone)-Number(!!a.phone)||b.missing.length-a.missing.length||a.id.localeCompare(b.id));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const {places}=JSON.parse(readFileSync(0,'utf8'));
 console.log(JSON.stringify(queue(places),null,2));
}
