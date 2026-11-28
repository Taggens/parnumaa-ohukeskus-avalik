import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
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
console.log(`PASS: ${assertions} public forecast boundary and radar timeout/recovery assertions`);
