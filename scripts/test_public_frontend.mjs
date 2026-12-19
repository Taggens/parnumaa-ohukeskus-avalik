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
// TalTech has one reading per metric, with direction and change graphics integrated.
{
 const {windHeading,seaPath,renderWind,renderSea}=createRequire(import.meta.url)('../docs/live-glance.js');
 const air={wind_ms:4.5,wind_direction_deg:315};
 assert.equal(windHeading(air),135);
 assert.equal(windHeading({...air,wind_ms:0}),null);
 assert.equal(windHeading({...air,wind_direction_deg:null}),null);
 assert.equal(windHeading(null),null);
 assert.equal(windHeading({...air,wind_direction_deg:360}),180);
 assert.equal(seaPath(null),null);
 assert.equal(seaPath(-6),'M2 3 L64 17');
 assert.equal(seaPath(0),'M2 10 L64 10');
 assert.equal(seaPath(6),'M2 17 L64 3');
 const nodes=new Map();
 const doc={getElementById(id){
  if(!nodes.has(id))nodes.set(id,{style:{},toggleAttribute(k,v){this[k]=v},setAttribute(k,v){this[k]=v}});
  return nodes.get(id);
 }};
 renderWind(doc,air);renderSea(doc,-6);
 assert.equal(nodes.get('glance-compass-arrow').style.transform,'rotate(135deg)');
 assert.equal(nodes.get('glance-sea-line').d,'M2 3 L64 17');
 renderWind(doc,null);renderSea(doc,null);
 assert.equal(nodes.get('glance-compass').hidden,true);
 assert.equal(nodes.get('glance-sea-arrow').hidden,true);
 assert.match(html,/<section id="live"[^>]*>[\s\S]*?<div class="station-comparison">/);
 assert.match(html,/id="taltech-station-panel"[\s\S]*id="live-temperature"[\s\S]*id="glance-compass"[\s\S]*id="bay-speed"[\s\S]*id="sea-risk-card"[\s\S]*id="marine-value"[\s\S]*<\/article>\s*<article[^>]*>\s*<div class="panel-title"><div><h3>Keskkonnaagentuuri/);
 for(const id of ['live-temperature','bay-speed','marine-value','sea-risk-card']){
  assert.equal(html.split('id="'+id+'"').length,2);
 }
 assert.doesNotMatch(html,/id="live-glance"|id="glance-temp-value"|id="glance-wind-value"|id="glance-sea-value"/);
 assertions+=20;
}
// Trends are station-specific, use real timestamps, and never use wind chill or kastepunkt.
{
 const {metricChange,freshnessLabel}=createRequire(import.meta.url)('../docs/live-glance.js');
 const air={temperature:4.2,pressure:1022,humidity:86,time:'2026-12-03T20:30:00Z'};
 const now=Date.parse('2026-12-03T20:45:00Z');
 const sample={time:'2026-12-03T19:30:00Z',temperature:3.9,pressure:1023,humidity:81};
 const history={schema:'parnu-observation-history-v1',stations:{
  taltech:[{...sample,time:'2026-12-03T19:15:00Z'},sample,{...sample,time:'2026-12-03T20:00:00Z'}],
  coast:[{...sample,humidity:88}],airport:[sample]
 }};
 assert.deepEqual(metricChange('taltech','temperature',air,history,now),{minutes:60,change:.3});
 assert.equal(metricChange('taltech','temperature',air,history,now+900001),null);
 assert.equal(metricChange('unknown','temperature',air,history,now),null);
 assert.deepEqual(metricChange('coast','humidity',air,history,now),{minutes:60,change:-2});
 assert.deepEqual(metricChange('airport','pressure',air,history,now),{minutes:60,change:-1});
 assert.equal(metricChange('airport','humidity',air,history,now),null);
 assert.equal(metricChange('taltech','humidity',{...air,humidity:101},history,now),null);
 assert.equal(metricChange('coast','pressure',air,{...history,stations:{taltech:[sample]}},now),null);
 assert.equal(freshnessLabel('fresh',10),'');
 assert.equal(freshnessLabel('earlier',42.9),'Varasem näit, mitte hetkenäit · viimati mõõdetud 42 min tagasi');
 assert.equal(freshnessLabel('missing',null),'Värske näit puudub');
 assert.match(freshnessLabel('missing',64,'en'),/1 h 4 min ago/);
 for(const prefix of ['live','ka'])for(const metric of ['temperature','pressure','humidity'])
  assert.match(html,new RegExp('id="'+prefix+'-'+metric+'-trend"'));
 assert.doesNotMatch(html,/id="(?:live|ka)-windchill-trend"/);
 assertions+=19;
}
// The chart uses only six hours of confirmed Pärnu harbour levels and does not bridge outages.
{
 const {build}=createRequire(import.meta.url)('../docs/sea-history.js');
 const now=Date.parse('2026-12-03T20:45:00Z');
 const row=(time,level)=>({time:'2026-12-03T'+time+':00Z',level});
 const rows=[row('14:44',2),row('14:45',10),row('15:00',11),row('19:30',21),row('20:05',20),row('20:46',22),row('20:10','23')];
 const live={station:'Pärnu',vertical_datum:'EH2000',observed_at_utc:'2026-12-03T20:05:00Z',level_cm:19};
 const shape=build(rows,live,now);
 assert.deepEqual(shape.runs.map(run=>run.map(x=>x.level)),[[10,11],[21,19]]);
 assert.equal(build(rows,{...live,vertical_datum:'other'},now).points.at(-1).level,20);
 assert.equal(build([],null,now).points.length,0);
 assert.match(html,/id="sea-risk-card"[\s\S]*id="sea-history-details"/);
 assert.match(html,/id="radar-parnu-arrival"[\s\S]*id="radar-map-fallback"[\s\S]*id="radar-history"/);
 assertions+=5;
}
// The forecast band compares identical UTC hours and never fills missing data.
{
 const {build}=createRequire(import.meta.url)('../docs/model-range.js');
 const t=Date.parse('2026-12-03T22:00:00Z')/1000;
 const model=(id,rows,retained_previous=false)=>({id,hours:rows.map(([offset,temp])=>({t:t+offset*3600,temp,precip:temp})),retained_previous});
 const data=build([model('a',[[0,0],[1,1],[2,2],[4,4],[5,5],[5,6]]),model('b',[[0,3],[1,2],[3,3],[4,4],[5,5]]),
  model('c',[[0,9],[1,9]],true),model('d',[[4,8]])],'temp',t-720);
 assert.equal(data.series.length,4);
 assert.deepEqual(data.span[0]&&[data.span[0].min,data.span[0].max,data.span[0].count],[0,3,2]);
 assert.equal(data.span[2],null);
 assert.equal(data.span[3],null);
 assert.equal(data.span[5],null);
 assert.equal(data.bands.length,2);
 assert.deepEqual(data.bands.map(b=>b.map(p=>p.i)),[[0,1],[4]]);
 assert.match(html,/<th>Teekate °C<\/th><th>Nähtavus<\/th><th>Õhk °C<\/th><th>Teekatte seisund<\/th>/);
 assert.match(html,/id="model-range-toggle" type="checkbox"/);
 assertions+=9;
}
// River chart time slots, quiet/old states and comparisons all use the separate hourly means.
{
 const {build}=createRequire(import.meta.url)('../docs/river-trend.js');
 const end=Date.parse('2026-12-03T08:00:00Z'),hour=3600000;
 const row=(i,cm)=>({t:new Date(end-i*hour).toISOString(),cm});
 const series=Array.from({length:75},(_,i)=>row(i,100-i/2)).filter((_,i)=>i!==5&&i!==43);
 const graph=build([...series,row(-1,500),row(29,999),row(15,NaN)],end);
 assert.equal(graph.latest.cm,100);
 assert.equal(graph.start,end-71*hour);
 assert.equal(graph.points.length,69);
 assert.equal(graph.runs.length,4);
 assert.equal(graph.change,12);
 assert.equal(build(series.filter(p=>p.t!==row(24,0).t),end).change,null);
 assert.equal(build(series,end+49*hour).old,true);
 assert.equal(build(series,end+49*hour).change,null);
 assert.equal(build(Array.from({length:25},(_,i)=>row(i,100)),end).change,0);
 assert.equal(build([row(0,100),row(24,80)],end).change,null);
 assert.equal(build([row(0,Infinity)],end).latest,null);
 assert.doesNotMatch(html,/id="rivers-observed"/);
 assert.match(html,/id="rivers-history"/);
 assert.match(html,/river-xml-reading[\s\S]*river-history-label/);
 assert.match(html,/xmlAvailable=feedGood&&numeric/);
 assertions+=15;
}
// Exercise the real radar refresh and shared transport against a hung primary,
// then confirm the next request can succeed and stale Pages can use the mirror.
let time=100000,attempts=0,timerId=0;
const timers=new Map(),fetches=[];
class Clock extends Date{static now(){return time}}
const ctx=vm.createContext({Date:Clock,AbortController,CustomEvent:class{constructor(type,init){this.type=type;this.detail=init.detail}},document:{hidden:false,dispatchEvent(){}},section:{classList:{contains:()=>true}},activateMap:()=>{},render:()=>{},setTimeout:(cb)=>{const id=++timerId;timers.set(id,cb);return id},clearTimeout:id=>timers.delete(id),fetch:(url,options)=>{
 attempts++;fetches.push(url);assert.equal(options.credentials,'omit');assert.equal(options.referrerPolicy,'no-referrer');assert.ok(options.signal);assertions+=3;
 if(attempts===1)return new Promise((resolve,reject)=>options.signal.addEventListener('abort',()=>reject(new Error('aborted')),{once:true}));
 const frame=attempts===3?Math.floor(time/1000)-2400:Math.floor(time/1000)-1;
 return Promise.resolve({ok:true,json:async()=>({frame,image:'png',history:[]})});
}});
vm.runInContext(fs.readFileSync(new URL('../docs/public-data.js',import.meta.url),'utf8'),ctx);
vm.runInContext('let loading=false,lastFetch=0,selectedFrame=null,data=null;'+slice(radar,'async function refresh(){'," document.getElementById('radar-history').addEventListener"),ctx);
const pending=ctx.refresh();
assert.equal(vm.runInContext('loading',ctx),true);assertions++;
await ctx.refresh();assert.equal(attempts,1);assertions++;
for(const callback of [...timers.values()])callback();
await pending;assert.equal(vm.runInContext('loading',ctx),false);assert.equal(timers.size,0);assertions+=2;
time+=31000;await ctx.refresh();
assert.equal(attempts,2);assert.equal(vm.runInContext('data.frame',ctx),130);assert.equal(vm.runInContext('loading',ctx),false);assert.equal(timers.size,0);assertions+=4;
time+=31000;await ctx.refresh();
assert.equal(attempts,4);
assert.ok(fetches[3].startsWith('https://raw.githubusercontent.com/Taggens/parnumaa-ohukeskus-avalik/main/docs/data/radar.json'));
assert.equal(vm.runInContext('data.frame',ctx),161);
assert.equal(ctx.PublicData.fromRepository('radar'),true);
assert.equal(timers.size,0);assertions+=5;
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

// A GFS gust below instantaneous wind is not safe to compare: consumers get a
// gap, while wind, other models, and measured gusts retain their original values.
{
 const ctx=vm.createContext({numeric:v=>typeof v==='number'&&Number.isFinite(v)});
 vm.runInContext(slice(html,'function normalizePublicForecast(','function active('),ctx);
 vm.runInContext(slice(html,'function okfAttention(','function okfAddFlag('),ctx);
 const rejected={t:1,wind:29,gust:26,temp:1,precip:2};
 const sound={t:2,wind:12,gust:16};
 const equal={t:3,wind:15,gust:15};
 const raw={weather:{live:{wind_ms:29,gust_ms:26},places:{parnu:{models:[
  {id:'gfs_global',hours:[rejected,sound,equal,null]},
  {id:'icon_eu',hours:[rejected]}
 ]}}}};
 const [gfs,icon]=ctx.normalizePublicForecast(raw).weather.places.parnu.models;
 assert.equal(gfs.hours[0].gust,null);
 assert.equal(gfs.hours[0].wind,29);
 assert.equal(gfs.hours[0].precip,2);
 assert.equal(gfs.hours[1].gust,16);
 assert.equal(gfs.hours[2].gust,15);
 assert.equal(gfs.hours[3],null);
 assert.equal(icon.hours[0].gust,26);
 assert.equal(raw.weather.live.gust_ms,26);
 assert.equal(rejected.gust,26);
 assert.equal(ctx.okfAttention(gfs.hours[0]).some(x=>x.label.includes('puhang')),false);
 assert.equal(ctx.okfAttention(gfs.hours[0]).some(x=>x.label.includes('keskmine tuul')),true);
 assert.equal(ctx.okfAttention(gfs.hours[1]).some(x=>x.label.includes('puhang')),true);
 assert.match(html,/PublicData\.read\('state',[^\n]+\)[\s\S]*?timestamp\(raw\.published_at_utc\)>=timestamp\(state\.published_at_utc\)[\s\S]*?state=normalizePublicForecast\(raw\)/);
 console.log('PASS: conflicting GFS gust excluded from public forecast consumers, valid values and measured winds kept');
}

// A stale TalTech snapshot may only be replaced on screen by a timed Pärnu EH2000 reading.
{
 const now=Date.parse('2026-12-18T21:31:30Z');
 class FrozenDate extends Date{static now(){return now}}
 const output=new Map(),nodes=new Map(),classes=new Set();
 const old={level_cm:22,observed_at_utc:'2026-12-18T20:50:00+00:00',vertical_datum:'EH2000'};
 const primary={...old,observed_at_utc:'2026-12-18T21:10:00+00:00'};
 const level={observed_at_utc:'2026-12-18T21:20:00Z',sea_level_eh2000_cm:20};
 const station={source:'https://www.ilmateenistus.ee/meri/vaatlusandmed/parnu-sadam/10-minuti-andmed/',level};
 const marine={schema:'marine-monitor-v1',generated_at_utc:'2026-12-18T21:25:00Z',timed_coastal:{41803:station}};
 const withLevel=patch=>({...marine,timed_coastal:{41803:{...station,level:{...level,...patch}}}});
 const noop=()=>{};
 const numeric=Number.isFinite,timestamp=t=>Number.isFinite(Date.parse(t))?Date.parse(t):null;
 const ctx=vm.createContext({Date:FrozenDate,numeric,timestamp,state:{schema:1,weather:{sea:old}},marineState:marine,document:{},
  weather:()=>({sea:ctx.state.weather.sea}),fresh:(t,mins)=>now-Date.parse(t)<=mins*60000&&now>=Date.parse(t),
  hourlyRain:()=>({value_mm:0}),air:()=>null,active:()=>true,local:t=>t,roadText:et=>et,fmt:(v,p=1)=>v.toFixed(p),
  put:(id,value)=>output.set(id,value),applyLiveStatus:noop,renderTalTechTrends:noop,setTemperatureClass:noop,
  renderBayCompass:noop,el:noop,LiveGlance:{renderSea:(_doc,change)=>output.set('sea-trend-value',change)},
  $(id){if(!nodes.has(id))nodes.set(id,{dataset:{},replaceChildren:noop,classList:{
   add:k=>classes.add(id+':'+k),remove:(...keys)=>keys.forEach(k=>classes.delete(id+':'+k)),toggle:noop}});
   return nodes.get(id);}
 });
 vm.runInContext(slice(html,'function sea(){','function hourlyRain(){'),ctx);
 vm.runInContext(slice(html,'function renderLive(){','function okfWeather('),ctx);
 const select=ctx.marineDisplayReading;
 assert.equal(select(primary,marine,now),primary);
 assert.equal(select(old,marine,now).level_cm,20);
 assert.equal(select(null,withLevel({sea_level_eh2000_cm:0}),now).level_cm,0);
 assert.equal(select(null,withLevel({sea_level_eh2000_cm:'20'}),now),null);
 assert.equal(select(null,withLevel({sea_level_eh2000_cm:null}),now),null);
 assert.equal(select(null,withLevel({sea_level_eh2000_cm:601}),now),null);
 assert.equal(select(null,withLevel({observed_at_utc:'2026-12-18T20:51:30Z'}),now).level_cm,20);
 assert.equal(select(null,withLevel({observed_at_utc:'2026-12-18T20:51:29Z'}),now),null);
 assert.equal(select(null,withLevel({observed_at_utc:'2026-12-18T21:32:00Z'}),now),null);
 assert.equal(select(null,withLevel({observed_at_utc:'2026-12-18T21:26:00Z'}),now),null);
 assert.equal(select(null,withLevel({observed_at_utc:'2026-12-18T21:20:00'}),now),null);
 assert.equal(select(null,{...marine,generated_at_utc:'2026-12-18T21:32:00Z'},now),null);
 assert.equal(select(null,{...marine,timed_coastal:{86031:station}},now),null);
 assert.equal(select(null,{...marine,timed_coastal:{41803:{...station,source:'unverified'}}},now),null);
 assert.equal(select(null,{...marine,timed_coastal:{},official_observations:{stations:[level]}},now),null);
 ctx.renderLive();
 assert.equal(output.get('marine-value'),'+20 cm');
 assert.match(output.get('marine-freshness'),/21:20.*Ilmateenistus \(varuallikas\)/);
 ctx.marineState=withLevel({sea_level_eh2000_cm:181});ctx.renderLive();
 assert.equal(output.get('marine-value'),'+181 cm');
 assert.equal(output.get('sea-trend-value'),null);
 assert.match(output.get('live-situation-detail'),/Puuduvad või aegunud:.*värske meretase/);
 assert.equal(classes.has('sea-risk-card:risk-severe'),false);
 ctx.state.weather.sea=primary;ctx.renderLive();
 assert.equal(output.get('marine-value'),'+22 cm');
 assert.doesNotMatch(output.get('marine-freshness'),/varuallikas/);
 ctx.state.weather.sea=old;ctx.marineState=null;ctx.renderLive();
 assert.match(output.get('marine-freshness'),/^Varasem mõõtmine/);
 assert.match(html,/renderMarine\(\);renderLive\(\);document\.dispatchEvent\(new Event\('marine-data-updated'\)\)/);
 console.log('PASS: timed Pärnu EH2000 backup uses 40-minute limit; alerts and trends stay separate');
}

// Automatic forecast selection fills near-term gaps, but only within the existing freshness group.
{
 const now=Date.parse('2026-12-18T21:53:00Z');
 class FrozenDate extends Date{static now(){return now}}
 const first=Math.ceil((now/1000-60)/3600)*3600;
 const good=Array.from({length:6},(_,i)=>({t:first+i*3600,temp:2,wind:3,gust:5,precip:0}));
 const broken=good.map((h,i)=>i<3?{...h,precip:null}:h);
 const stamp=(minutes)=>new Date(now-minutes*60000).toISOString();
 const pool={places:{h:{models:[]}}};
 const ids=['ecmwf_ifs025','icon_eu','metno_nordic'];
 const [IFS,ICON,MET]=ids;
 const m=(id,hours,min=5,more={})=>({id,hours,source_received_at_utc:stamp(min),...more});
 const ctx=vm.createContext({Date:FrozenDate,modelOrder:ids,weather:()=>pool,numeric:Number.isFinite,
  timestamp:t=>Date.parse(t),fresh:(t,minutes)=>now-Date.parse(t)<=minutes*60000});
 vm.runInContext(slice(html,'function forecastModel(','function sourceAgeLabel('),ctx);
 const models=(...value)=>{pool.places.h.models=value};
 const chosen=(choice='auto')=>ctx.forecastModel('h',choice)?.id;
 models(m(IFS,broken),m(ICON,good,10),m(MET,good,8));assert.equal(chosen(),ICON);
 assert.equal(chosen(IFS),IFS);
 models(m(IFS,good),m(ICON,good,1));assert.equal(chosen(),IFS);
 models(m(IFS,broken),m(ICON,good,36));assert.equal(chosen(),IFS);
 models(m(IFS,broken),m(ICON,good,35));assert.equal(chosen(),ICON);
 models(m(IFS,broken),m(ICON,good,5,{retained_previous:true}));assert.equal(chosen(),IFS);
 models(m(IFS,broken),m(ICON,good,5,{last_poll_failed:true}));assert.equal(chosen(),IFS);
 models(m(IFS,broken),m(ICON,broken));assert.equal(chosen(),IFS);
 models(m(IFS,good.slice(1)),m(ICON,good));assert.equal(chosen(),ICON);
 models(m(IFS,good.concat(good[0])),m(ICON,good));assert.equal(chosen(),ICON);
 for(const field of ['temp','wind','gust','precip']){
  models(m(IFS,[{...good[0],[field]:null},...good.slice(1)]),m(ICON,good));
  assert.equal(chosen(),ICON);
 }

 console.log('PASS: auto uses complete six-hour forecasts within the 30-minute reception group; manual, zero and stale handling unchanged');
}

// A delayed official daily history can still be read, but its trend is not current.
{
 const now=Date.parse('2026-12-18T21:59:00Z');
 class FrozenDate extends Date{static now(){return now}}
 const station={code:'41183',hours:[]};
 const source={unit:'cm',datum:'jaama graafiku null',is_live:false,stations:[station]};
 const xml={stations:[{code:'41183',cm:131}]};
 let pointAge=24*3600000; const lines=[],nodes=[];
 const ctx=vm.createContext({Date:FrozenDate,riverInfo:[['41183','Audru','Audru jõgi']],
  WeatherI18n:{language:'et'},RiverTrend:{build:()=>({latest:{t:now-pointAge,cm:25},old:false,change:4,points:[{}]}),render:()=>lines.push('GRAPH')},
  numeric:Number.isFinite,fmt:v=>String(v),riverDate:t=>t,riverAge:()=>Infinity,document:{},
  el:(host,tag,klass,value)=>{if(value)lines.push(value);const node={host,tag,klass,value,dataset:{}};nodes.push(node);return node;}
 });
 vm.runInContext(slice(html,'function renderRiverCards(','function renderRivers()'),ctx);
 ctx.renderRiverCards({},source,xml,true);
 assert.ok(lines.includes('Andmed hilinevad'));
 assert.ok(lines.includes('Ajalugu · 72 h tunnikeskmised'));
 assert.equal(nodes.find(n=>n.tag==='details').open,false);
 assert.equal(nodes.find(n=>n.tag==='summary').id,'river-archive-41183');
 assert.ok(lines.includes('Värsket trendi ei saa hinnata'));
 assert.ok(lines.includes('GRAPH'));
 assert.ok(lines.includes('131 cm')&&lines.includes('25 cm'));
 assert.ok(!lines.some(s=>s.includes('↑ Tõusis')));
 ctx.WeatherI18n.language='en';lines.length=0;ctx.renderRiverCards({},source,xml,true);
 assert.ok(lines.includes('Data delayed'));
 assert.ok(lines.includes('History · 72 h of hourly means'));
 assert.ok(lines.includes('No recent trend estimate'));
 pointAge-=1;lines.length=0;ctx.renderRiverCards({},source,xml,true);
 assert.ok(!lines.includes('Data delayed'));
 assert.ok(lines.includes('↑ Rose 4 cm / 24 h'));
 // Show independent operational readings regardless of archive freshness.
 ctx.WeatherI18n.language='et';pointAge=25*3600000;
 const t=Math.floor(now/3600000)*3600000;
 const operational={source:'https://www.ilmateenistus.ee/siseveed/vaatlusandmed/tabel/',unit:'cm',window_hours:72,
  stations:[{code:'41183',hours:[
   {t:new Date(t-72*3600000).toISOString(),cm:999},
   {t:new Date(t-71*3600000).toISOString(),cm:8},
   {t:new Date(t).toISOString(),cm:0},
   {t:new Date(t+3600000).toISOString(),cm:999}]}]};
 ctx.RiverTrend=createRequire(import.meta.url)('../docs/river-trend.js');
 const origBuild=ctx.RiverTrend.build;
 const renderCalls=[];
 ctx.RiverTrend={build:(rows,at=now)=>rows===station.hours?{latest:{t:now-pointAge,cm:25},change:4,points:[{}]}:origBuild(rows,at),render:(doc,host,result,lang,mode)=>renderCalls.push({host,result,mode})};
 lines.length=0;nodes.length=0;ctx.renderRiverCards({},source,xml,true,operational,{open:new Set(['41183'])});
 assert.ok(lines.includes('Keskkonnaagentuuri operatiivtabel · 72 h'));
 assert.ok(lines.includes('2/72 tunninäitu · puuduvaid tunde: 70'));
 assert.ok(lines.includes('0 cm')&&lines.includes('25 cm')&&lines.includes('131 cm'));
 assert.equal(renderCalls.length,2);
 assert.equal(renderCalls[0].mode,true);
 assert.equal(renderCalls[0].host.tag,'article');
 assert.equal(renderCalls[1].host.tag,'details');
 assert.equal(renderCalls[1].host.open,true);
 assert.equal(renderCalls[0].result.runs.length,2);
 assert.equal(renderCalls[0].result.start,t-71*3600000);
 assert.equal(renderCalls[0].result.end,t);
 assert.deepEqual(renderCalls[0].result.points.map(p=>p.cm),[8,0]);
 assert.ok(!lines.some(s=>s.includes('↑ Tõusis')));
 pointAge=23*3600000;lines.length=0;ctx.renderRiverCards({},source,xml,true,operational);
 assert.ok(lines.includes('Keskkonnaagentuuri operatiivtabel · 72 h'));
 assert.ok(!lines.includes('Andmed hilinevad'));
 ctx.WeatherI18n.language='en';lines.length=0;ctx.renderRiverCards({},source,xml,true,{...operational,stations:[]});
 assert.ok(lines.includes('Environment Agency operational table · 72 h'));
 assert.ok(lines.includes('0/72 hourly readings · missing hours: 72'));
 console.log('PASS: delayed chart separated from dated operational readings, gaps and XML preserved');
}
