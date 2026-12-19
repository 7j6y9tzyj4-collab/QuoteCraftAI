// Project cover: what the projects list and the project page show as the project's picture. Pure helpers.
import type {Statement,ProjectCover} from "./statement";
import {kindOf} from "./sanity";

/** the chosen cover, else the latest work photo (automatic), else nothing */
export function coverOf(s:Pick<Statement,"cover"|"photos">):(ProjectCover&{auto?:boolean})|null{
  if(s.cover?.path)return s.cover;
  const last=[...(s.photos||[])].filter(p=>p&&p.path).pop();
  return last?{path:last.path,kind:"photo",at:last.at||last.date,photoId:last.id,auto:true}:null;
}
/** a picture for a project with no photo yet, by the kind of work */
export function workIcon(s:Pick<Statement,"project"|"labor">):string{
  const k=kindOf(s.project||"",(s.labor||[]).map(l=>({name:l.description})));
  if(k==="bath")return "🛁";
  if(k==="kitchen")return "🍳";
  const t=(s.project+" "+(s.labor||[]).map(l=>l.description).join(" ")).toLowerCase();
  if(/floor|tile|підлог|плитк|lvp|laminate/.test(t))return "🧱";
  if(/paint|фарб|drywall|гіпсокартон/.test(t))return "🎨";
  if(/deck|fence|тераса|паркан/.test(t))return "🪵";
  return "🏠";
}
/** what the visualization should show: the job's scope in plain words (descriptions only — no prices, no client names) */
export function scopeOf(s:Pick<Statement,"project"|"labor">,max=14):string{
  const lines=(s.labor||[]).map(l=>String(l.description||"").replace(/\$?\d[\d,.]*\s*(\$|usd|дол)?/gi,"").replace(/\s+/g," ").trim()).filter(x=>x.length>2);
  return [s.project||"",...[...new Set(lines)].slice(0,max)].filter(Boolean).join("; ").slice(0,1500);
}
export const coverPath=(uid:string,sid:string,stamp:number,thumb=false)=>`${uid}/${sid}/cover-${stamp}${thumb?"-t":""}.jpg`;
