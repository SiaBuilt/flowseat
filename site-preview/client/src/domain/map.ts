import {validLocation,type Place} from './place';
export function mapPlaces(places:Place[],city='上海'){
 return places.filter(p=>!p.demo&&(p.city??'上海')===city&&validLocation(p));
}
