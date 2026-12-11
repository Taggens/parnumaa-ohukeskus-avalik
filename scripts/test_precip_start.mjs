import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';
const ctx=vm.createContext({});vm.runInContext(fs.readFileSync(new URL('../docs/precip-start.js',import.meta.url),'utf8'),ctx);
const estimate=ctx.PrecipStart.estimate,now=Date.parse('2026-11-28T21:30:00Z')/1000;
const iso=t=>new Date(t*1000).toISOString();const first=Math.floor(now/3600)*3600+3600;
const model=(id,onset)=>({id,source_received_at_utc:iso(now),hours:Array.from({length:24},(_,i)=>({t:first+i*3600,precip:i===onset?.valueOf()?0.2:0}))});
const state=models=>({schema:1,published_at_utc:iso(now),weather:{places:{parnu:{models}}}});
const moving={frame:now-300,motion:true,targets:[{name:'Pärnu linn',status:'võimalik saabumine',eta_from_frame_utc:now+900,eta_window_start_utc:now+300,eta_window_end_utc:now+1500}]};
let r=estimate(moving,state([model('icon_eu',8)]),'Pärnu linn',now);assert.equal(r.kind,'radar');assert.equal(r.start,now+300);
r=estimate({...moving,frame:now-901},state([model('icon_eu',2),model('gfs_global',4)]),'Pärnu linn',now);assert.equal(r.kind,'model');assert.equal(r.start,first+3600);assert.equal(r.end,first+4*3600);assert.equal(r.supporting,2);assert.match(r.reason,/15 minuti/);
r=estimate({frame:now,motion:false},state([model('icon_eu',0)]),'Pärnu rand',now);assert.equal(r.kind,'model');assert.equal(r.start,now);assert.match(r.reason,/üheselt/);
r=estimate({frame:now,motion:true,observations:[{name:'Pärnu linn',echo_detected:true}]},null,'Pärnu linn',now);assert.equal(r.kind,'ongoing');
r=estimate(null,state([model('icon_eu',null)]),'Pärnu linn',now);assert.equal(r.kind,'no_start');assert.match(r.note,/0,1 mm/);
let s=state([model('icon_eu',2)]);s.published_at_utc=iso(now-1801);assert.equal(estimate(null,s,'Pärnu linn',now).kind,'unavailable');
s=state([model('icon_eu',2)]);s.weather.places.parnu.models[0].source_received_at_utc=iso(now-14401);assert.equal(estimate(null,s,'Pärnu linn',now).kind,'unavailable');
s=state([model('icon_eu',2)]);s.weather.places.parnu.models[0].hours.shift();assert.equal(estimate(null,s,'Pärnu linn',now).kind,'unavailable');
s=state([model('icon_eu',2)]);s.weather.places.parnu.models[0].hours[0].precip=null;assert.equal(estimate(null,s,'Pärnu linn',now).kind,'unavailable');
s=state([model('icon_eu',2)]);s.weather.places.parnu.models[0].hours.push(s.weather.places.parnu.models[0].hours[2]);assert.equal(estimate(null,s,'Pärnu linn',now).kind,'unavailable');
s=state([model('fmi_meps',2)]);s.weather.places.parnu.models[0].run_utc=iso(now-32401);assert.equal(estimate(null,s,'Pärnu linn',now).kind,'unavailable');
assert.equal(estimate(moving,null,'Pärnu linn',now+2000).kind,'unavailable');
assert.equal(estimate({...moving,targets:[{...moving.targets[0],eta_window_end_utc:NaN}]},null,'Pärnu linn',now).kind,'unavailable');
console.log('PASS: 13 onset scenarios: radar precedence, model fallback/time windows, ongoing echo, no onset, stale/future-invalid/missing/duplicate data, expired ETA');

// Both radar arrival and current echo must expire at the same inclusive
// 15-minute/two-minute bounds as the radar header and source health check.
for(const [age,valid] of [[900,true],[901,false],[-120,true],[-121,false]]){
 const radar={...moving,frame:now-age};
 for(const [input,kind] of [
  [radar,'radar'],
  [{...radar,motion:false,targets:[{name:'Pärnu linn',status:'radarikaja kohal'}]},'ongoing'],
  [{...radar,motion:false,targets:[],observations:[{name:'Pärnu linn',echo_detected:true}]},'ongoing']
 ]){
  assert.equal(estimate(input,null,'Pärnu linn',now).kind,valid?kind:'unavailable',`${kind}: frame age ${age}s without model`);
  assert.equal(estimate(input,state([model('icon_eu',2)]),'Pärnu linn',now).kind,valid?kind:'model',`${kind}: frame age ${age}s with fresh model fallback`);
 }
}
// Tightening radar timestamps must not change the separate model/feed allowance.
for(const [ahead,kind] of [[300,'model'],[301,'unavailable']]){
 let data=state([model('icon_eu',2)]);data.published_at_utc=iso(now+ahead);
 assert.equal(estimate(null,data,'Pärnu linn',now).kind,kind,`publication ${ahead}s in the future`);
 data=state([model('icon_eu',2)]);data.weather.places.parnu.models[0].source_received_at_utc=iso(now+ahead);
 assert.equal(estimate(null,data,'Pärnu linn',now).kind,kind,`model reception ${ahead}s in the future`);
}
console.log('PASS: 28 radar/model freshness boundary assertions: 900/901s old, 120/121s future, ETA/current echo/model fallback and unchanged 300s model allowance');
const {precipType,codeType}=ctx.PrecipStart;
for(const [code,type] of [[61,'Vihm'],[51,'Uduvihm'],[71,'Lumi'],[68,'Lörts / segasadu'],[66,'Jäätuv sadu'],[95,'Äikesesadu'],[3,null],[null,null]])assert.equal(codeType(code),type);
s=state([model('icon_eu',0)]);s.weather.places.parnu.models[0].hours[0].weather_code=71;
assert.equal(precipType(s,'Pärnu linn',now,first,now).label,'Lumi');
s.weather.places.parnu.models.push(model('gfs_global',0));s.weather.places.parnu.models[1].hours[0].weather_code=61;
r=precipType(s,'Pärnu rand',now,first,now);assert.equal(r.mixed,true);assert.match(r.label,/Lumi või Vihm/);assert.equal(r.known,2);
s.weather.places.parnu.models.forEach(m=>m.hours[0].weather_code=null);assert.equal(precipType(s,'Pärnu linn',now,first,now).label,'Liik teadmata');
s.weather.places.parnu.models[0].hours[0].weather_code=71;s.published_at_utc=iso(now-1801);assert.equal(precipType(s,'Pärnu linn',now,first,now).known,0);
assert.equal(precipType(state([model('icon_eu',null)]),'Pärnu linn',now,first,now).known,0);
console.log('PASS: precipitation type mapping, missing/stale codes, model disagreement and dry hours');
let hours=ctx.PrecipStart.hourlyTimeline(model('icon_eu',2),now);assert.equal(hours.length,12);assert.equal(hours[0].t,first);assert.equal(hours[0].precip,0);assert.equal(hours[2].precip,.2);
let broken=model('icon_eu',2);broken.hours.splice(1,1);hours=ctx.PrecipStart.hourlyTimeline(broken,now);assert.equal(hours[1].precip,null);assert.equal(hours[2].precip,.2);
broken.hours.push(broken.hours[0]);assert.equal(ctx.PrecipStart.hourlyTimeline(broken,now)[0].precip,null);
broken.hours[1].precip=NaN;assert.equal(ctx.PrecipStart.hourlyTimeline(broken,now)[2].precip,null);
assert.ok(ctx.PrecipStart.hourlyTimeline(null,now).every(h=>h.precip===null));
console.log('PASS: 12-hour timeline preserves hourly positions and distinguishes zero, missing, duplicate and invalid data');
const fmi=(onset)=>({...model('fmi_meps',onset),run_utc:iso(now-3600),related_meps:true});
const nordic=(onset)=>({...model('metno_nordic',onset),related_meps:true});
r=estimate(null,state([fmi(4),nordic(2),model('icon_eu',null)]),'Pärnu linn',now);
assert.equal(r.supporting,1);assert.equal(r.models,2);assert.equal(r.start,first+3600);assert.equal(r.end,first+4*3600);
r=estimate(null,state([fmi(null),nordic(2),model('icon_eu',null)]),'Pärnu linn',now);
assert.equal(r.supporting,1);assert.equal(r.models,2);assert.equal(r.mixed,true);
for(const flag of ['retained_previous','last_poll_failed']){
 const wet={...model('icon_eu',0),[flag]:true};
 wet.hours[0].weather_code=71;
 assert.equal(estimate(null,state([wet]),'Pärnu linn',now).kind,'unavailable');
 assert.equal(precipType(state([wet]),'Pärnu linn',now,first,now).known,0);
}
const partial=model('icon_eu',null);partial.hours.splice(2,1);
r=estimate(null,state([partial,nordic(2)]),'Pärnu linn',now);
assert.equal(r.models,1);
const typed=[fmi(0),nordic(0)];typed[0].hours[0].weather_code=71;typed[1].hours[0].weather_code=61;
r=precipType(state(typed),'Pärnu linn',now,first,now);assert.equal(r.known,1);assert.equal(r.mixed,true);
console.log('PASS: related models count once, conflicting onset windows remain, incomplete dry records are inconclusive, retained/failed packets are excluded from onset and type');
