import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const html=fs.readFileSync(path.join(root,'docs/index.html'),'utf8');
const radar=fs.readFileSync(path.join(root,'docs/radar.js'),'utf8');
const slice=(text,start,end)=>text.slice(text.indexOf(start),text.indexOf(end,text.indexOf(start)));
let assertions=0;
for(const clock of ['2026-11-28T12:00:00Z','2026-11-28T12:30:00Z','2026-11-28T12:59:59Z']){
 const now=Date.parse(clock)/1000;
 class FrozenDate extends Date{static now(){return now*1000}}
 const ctx=vm.createContext({Date:FrozenDate,numeric:v=>typeof v==='number'&&Number.isFinite(v),okfAttention:()=>[]});
 vm.runInContext(slice(html,'function okfPeriod(model,period){','function okfPeriodRender('),ctx);
 for(const period of [24,48]){
  const first=Math.floor(now/3600)*3600+3600;
  const rows=Array.from({length:period},(_,i)=>({t:first+i*3600,temp:i===period-1?-20:3,gust:i===period-1?30:7,precip:i===period-1?20:1}));
  const good=ctx.okfPeriod({hours:[...rows].reverse()},period);
  assert.equal(good.whole,true);assert.equal(good.rain,period-1+20);assert.equal(good.gust,30);assert.equal(good.low,-20);assertions+=4;
  for(const omitted of [0,Math.floor(period/2),period-1]){
   const bad=ctx.okfPeriod({hours:rows.filter((_,i)=>i!==omitted)},period);
   assert.equal(bad.whole,false);assert.equal(bad.rain,null);assert.equal(bad.gust,null);assert.equal(bad.low,null);assertions+=4;
  }
  assert.equal(ctx.okfPeriod({hours:[...rows,rows[1]]},period).whole,false);assertions++;
  assert.equal(ctx.okfPeriod({hours:[...rows.slice(0,-1),{...rows.at(-1),t:rows.at(-1).t-60}]},period).whole,false);assertions++;
  assert.equal(ctx.okfPeriod({hours:rows.map((h,i)=>i===1?{...h,precip:null}:h)},period).rain,null);assertions++;
  assert.equal(ctx.okfPeriod({hours:[{...rows[0],t:first-3600},...rows,{...rows.at(-1),t:first+period*3600}]},period).rain,good.rain);assertions++;
 }
}
// The hourly headers follow Tallinn dates, even around midnight and DST.
{
 const ctx=vm.createContext({});
 vm.runInContext(slice(html,'function okfHourDays(','function okfHourTable('),ctx);
 const entries=(...times)=>times.map(time=>({t:Date.parse(time)/1000}));
 const days=ctx.okfHourDays(entries('2026-12-03T21:00:00Z','2026-12-03T22:00:00Z','2026-12-03T23:00:00Z'),'et-EE');
 assert.equal(days.length,2);
 assert.equal(days[0].day,'03.12');
 assert.equal(days[1].day,'04.12');
 assert.equal(days[0].hours[0].time,'23:00');
 assert.equal(days[1].hours[0].time,'00:00');
 assert.equal(days[1].hours[0].iso,'2026-12-03T22:00:00.000Z');
 assert.match(days[1].hours[0].label,/4.*detsember/i);
 const dst=ctx.okfHourDays(entries('2026-10-25T00:00:00Z','2026-10-25T01:00:00Z'),'en-GB');
 assert.equal(dst.length,1);
 assert.equal(dst[0].hours[0].time,'03:00');
 assert.equal(dst[0].hours[1].time,'03:00');
 assert.notEqual(dst[0].hours[0].iso,dst[0].hours[1].iso);
 assert.equal(ctx.okfHourDays([],'et-EE').length,0);
 assertions+=12;
}
// Quick mobile tiles use the same validated inputs as the detailed Live view.
{
 const {readings}=createRequire(import.meta.url)('../docs/live-glance.js');
 const air={observed_at_utc:'2026-12-03T19:55:00Z',temperature_c:0,wind_ms:4.5,wind_direction_deg:315};
 const sea={observed_at_utc:'2026-12-03T19:50:00Z',comparison_time_utc:'2026-12-03T19:00:00Z',
  vertical_datum:'EH2000',level_cm:5,trend_verified:true,change_last_hour_cm:-6};
 const sample=readings(air,sea,true);
 assert.equal(sample.temperature,0);assert.equal(sample.wind,4.5);
 assert.equal(sample.direction,'loodest');assert.equal(sample.heading,135);
 assert.equal(sample.change,-6);assert.equal(sample.minutes,50);
 assert.equal(readings({...air,wind_ms:0},sea,true).direction,null);
 assert.equal(readings({...air,wind_direction_deg:null},sea,true).heading,null);
 assert.equal(readings(air,{...sea,trend_verified:false},true).change,null);
 assert.equal(readings(air,sea,false).change,null);
 assert.equal(readings(air,{...sea,vertical_datum:'unknown'},true).level,null);
 assert.equal(readings(null,null,false).temperature,null);
 assert.match(html,/id="live-official-warnings"[^>]*><\/aside>\s*<section id="live-glance"/);
 assertions+=13;
}
// Run the real radar refresh function with a fetch that cannot complete until
// its AbortSignal is triggered, then prove the next request can succeed.
let time=100000,attempts=0,timerId=0;
const timers=new Map();
class Clock extends Date{static now(){return time}}
const ctx=vm.createContext({Date:Clock,AbortController,document:{hidden:false},section:{classList:{contains:()=>true}},activateMap:()=>{},render:()=>{},setTimeout:(cb)=>{const id=++timerId;timers.set(id,cb);return id},clearTimeout:id=>timers.delete(id),fetch:(_url,options)=>{
 attempts++;assert.equal(options.credentials,'omit');assert.ok(options.signal);assertions+=2;
 if(attempts===1)return new Promise((resolve,reject)=>options.signal.addEventListener('abort',()=>reject(new Error('aborted')),{once:true}));
 return Promise.resolve({ok:true,json:async()=>({frame:123456,history:[]})});
}});
vm.runInContext('let loading=false,lastFetch=0,selectedFrame=null,data=null;'+slice(radar,'async function refresh(){'," document.getElementById('radar-history').addEventListener"),ctx);
const pending=ctx.refresh();
assert.equal(vm.runInContext('loading',ctx),true);assertions++;
await ctx.refresh();assert.equal(attempts,1);assertions++;
for(const callback of [...timers.values()])callback();
await pending;assert.equal(vm.runInContext('loading',ctx),false);assert.equal(timers.size,0);assertions+=2;
time+=31000;await ctx.refresh();
assert.equal(attempts,2);assert.equal(vm.runInContext('data.frame',ctx),123456);assert.equal(vm.runInContext('loading',ctx),false);assert.equal(timers.size,0);assertions+=4;
// Render both compasses against the real remaining DOM IDs: removing the
// interpretation must not break measurements, missing data or airport mode.
for(const prefix of ['', 'ka-']){
 const nodes=new Map([...html.matchAll(/id="([^"]+)"/g)].map(m=>[m[1],{textContent:'',style:{},childNodes:[{}],attributes:new Map(),setAttribute(k,v){this.attributes.set(k,v)}}]));
 const get=id=>{assert.ok(nodes.has(id),'Unknown or removed DOM node: '+id);return nodes.get(id)};
 const compass=vm.createContext({$:get,put:(id,value)=>{get(id).textContent=value},wind:v=>v+' m/s',fmt:(v,n)=>v.toFixed(n)});
 vm.runInContext(slice(html,'const publicWindPoints=','function renderLive(){'),compass);
 const measurement={wind_direction_deg:162,wind_ms:6.1,gust_ms:9.2};
 compass.renderBayCompass(prefix,measurement,true,false,true,true,'measured');
 assert.equal(get(prefix+'bay-bearing').textContent,'162°');
 assert.equal(get(prefix+'bay-cardinal').textContent,'Tuul lõunast (S)');
 assert.equal(get(prefix+'wind-bay-arrow').attributes.get('transform'),'translate(260 260) rotate(342)');
 assert.equal(get(prefix+'bay-speed').textContent,'6.1 m/s');assert.equal(get(prefix+'bay-gust').textContent,'9.2 m/s');assertions+=5;
 compass.renderBayCompass(prefix,measurement,true,true,true,true,'earlier');
 assert.equal(get(prefix+'bay-speed').textContent,'6.1 m/s');assertions++;
 compass.renderBayCompass(prefix,{...measurement,wind_ms:0.2},true,false,true,true,'measured');
 assert.equal(get(prefix+'wind-bay-arrow').style.display,'');assertions++;
 compass.renderBayCompass(prefix,measurement,false,false,true,true,'unconfirmed direction');
 assert.equal(get(prefix+'wind-bay-arrow').style.display,'none');assert.equal(get(prefix+'bay-bearing').textContent,'—');
 assert.match(get(prefix+'wind-bay-svg').attributes.get('aria-label'),/puudub või on aegunud/);assertions+=3;
 compass.renderBayCompass(prefix,null,false,false,false,false,'missing');
 assert.equal(get(prefix+'bay-speed').textContent,'—');assert.equal(get(prefix+'bay-gust').textContent,'—');assertions+=2;
 if(prefix==='ka-'){
  compass.renderBayCompass(prefix,measurement,true,false,true,false,'METAR',true);
  assert.equal(get('ka-bay-gust').textContent,'Teates puudub');
  assert.equal(get('ka-compass-speed').textContent,'6.1 m/s');
  assert.equal(get('ka-bay-svg-help').textContent,'Punane nool näitab, kuhu tuul lennujaamas puhub.');assertions+=3;
 }
}
for(const match of html.matchAll(/<script(?![^>]*src=)[^>]*>([\s\S]*?)<\/script>/g))new vm.Script(match[1]);
console.log(`PASS: ${assertions} public forecast, radar recovery and wind compass assertions`);
