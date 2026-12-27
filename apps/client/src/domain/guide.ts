export const cities=['上海','北京','深圳','杭州','大理'];
export type ViewMode='sketch'|'hover';
const key='flowseat-guide-view';
export function readView():ViewMode{
 try{return localStorage.getItem(key)==='hover'?'hover':'sketch'}catch{return 'sketch'}
}
export function writeView(value:ViewMode){
 try{localStorage.setItem(key,value);return true}catch{return false}
}
