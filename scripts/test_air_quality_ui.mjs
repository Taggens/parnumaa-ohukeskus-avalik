import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const now=Date.parse('2026-12-20T18:20:00Z');
const fresh='2026-12-20T18:00:00Z', old='2026-12-20T12:00:00Z';
const node=()=>({dataset:{},children:[],textContent:'',append(...kids){this.children.push(...kids)},setAttribute(){},replaceChildren(...kids){this.children=kids}});
const elements=new Map(), listeners={};
const card={querySelector(q){if(!elements.has(q))elements.set(q,node());return elements.get(q)}};
const document={hidden:false,documentElement:{lang:'et'},getElementById(id){return id==='live-air-quality'?card:{classList:{contains:()=>true}}},createElement:node,addEventListener(key,fn){listeners[key]=fn}};
let readings;
vm.runInNewContext(readFileSync(new URL('../docs/air-quality.js',import.meta.url),'utf8'),{
 document,fetch:async()=>({ok:true,json:async()=>({schema:'parnu-air-quality-v1',station_id:37,readings})}),
 Date:class extends Date{static now(){return now}},AbortSignal,setInterval:()=>{}
});
const tick=()=>new Promise(r=>setImmediate(r));
const actual=()=>Array.from(elements.get('dl').children,row=>[row.dataset.level,row.children[1].textContent,row.children[2].textContent]);
const take=(ug_m3,observed_at_utc=fresh)=>({ug_m3,observed_at_utc});
readings={pm10:take(25),no2:take(150),o3:take(180)};
await tick();
assert.deepEqual(actual(),[['1','25,0 µg/m³','Väga hea'],['3','150,0 µg/m³','Keskmine'],['4','180,0 µg/m³','Halb']]);
readings={pm10:take(25.1),no2:take(200.1),o3:take(200,old)};
listeners['public-data-refresh']();await tick();
assert.deepEqual(actual(),[['2','25,1 µg/m³','Hea'],['5','200,1 µg/m³','Väga halb'],[undefined,'—','Aegunud']]);
readings={pm10:take(0),o3:take(120.1)};
listeners['public-data-refresh']();await tick();
assert.deepEqual(actual(),[['1','0,0 µg/m³','Väga hea'],[undefined,'—','Näit puudub'],['4','120,1 µg/m³','Halb']]);
document.documentElement.lang='en';listeners['weather-language-changed']();
assert.deepEqual(actual(),[['1','0.0 µg/m³','Very good'],[undefined,'—','No reading'],['4','120.1 µg/m³','Poor']]);
console.log('Air quality UI: five levels, exact boundaries, zero, stale, missing and English verified.');
