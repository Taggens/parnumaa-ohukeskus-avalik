import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const source=fs.readFileSync(path.join(root,'docs/situation.js'),'utf8');
const pure=source.slice(0,source.indexOf('(() =>'));
const context=vm.createContext({});vm.runInContext(pure,context);
const now=Date.parse('2026-11-29T15:00:00Z');
const row=name=>({name,faults:0,fault_customers:0,planned:0,planned_customers:0});
const original={schema:'power-monitor-v1',status:'ok',checked_at_utc:new Date(now).toISOString(),county:row('Pärnu maakond'),
 municipalities:['Pärnu linn','Häädemeeste vald','Kihnu vald','Lääneranna vald','Põhja-Pärnumaa vald','Saarde vald','Tori vald'].map(row)};
let checks=0;
function check(data,want){context.data=data;context.now=now;assert.equal(Boolean(vm.runInContext('powerSummary(data,now)',context)),want);checks++;}
check(original,true);
for(const age of [-6,31,300])check({...original,checked_at_utc:new Date(now-age*60000).toISOString()},false);
for(const status of ['unavailable','error',null])check({...original,status},false);
for(const value of [null,false,-1,'0',NaN,2000001])check({...original,county:{...original.county,faults:value}},false);
check({...original,checked_at_utc:'not a date'},false);
check({...original,county:{...original.county,name:'Eesti'}},false);
check({...original,county:{...original.county,fault_customers:1}},false);
check({...original,municipalities:original.municipalities.slice(1)},false);
check({...original,municipalities:[original.municipalities[1],...original.municipalities.slice(1)]},false);
check({...original,county:{...original.county,faults:2,fault_customers:25}},true);
// Coastal wind is a separate source: never substitute harbour observations
// or label the XML feed timestamp as an individual station measurement.
const marine={schema:'marine-monitor-v1',generated_at_utc:new Date(now).toISOString(),
 official_observations:{source_status:'ok',feed_timestamp_utc:new Date(now).toISOString(),
  local_weather_stations:[{code:'41803',name:'Pärnu',wind_ms:7.8,gust_ms:9.9}]}};
function coast(data){context.data=data;context.now=now;return JSON.parse(JSON.stringify(vm.runInContext('officialCoastWind(data,now)',context)));}
assert.deepEqual(coast(marine),{wind_ms:7.8,gust_ms:9.9,feed_time:marine.official_observations.feed_timestamp_utc});checks++;
for(const [field,age] of [['generated_at_utc',91],['feed_timestamp_utc',111],['generated_at_utc',-6]]){
 const data=structuredClone(marine),target=field==='generated_at_utc'?data:data.official_observations;
 target[field]=new Date(now-age*60000).toISOString();assert.equal(coast(data),null);checks++;
}
for(const change of [
 data=>{data.schema='unknown';},data=>{data.official_observations.source_status='error';},
 data=>{data.official_observations.feed_timestamp_utc='invalid';},
 data=>{data.official_observations.local_weather_stations[0].code='EEPU';},
 data=>{data.official_observations.local_weather_stations[0].name='Another station';},
 data=>{data.official_observations.local_weather_stations.push({...data.official_observations.local_weather_stations[0]});}
]){const data=structuredClone(marine);change(data);assert.equal(coast(data),null);checks++;}
for(const value of [null,false,'9.9',-1,101]){
 const data=structuredClone(marine);data.official_observations.local_weather_stations[0].gust_ms=value;
 assert.equal(coast(data).gust_ms,null);assert.equal(coast(data).wind_ms,7.8);checks+=2;
}
const calm=structuredClone(marine);calm.official_observations.local_weather_stations[0].wind_ms=0;
calm.official_observations.local_weather_stations[0].gust_ms=0;
assert.equal(coast(calm).wind_ms,0);assert.equal(coast(calm).gust_ms,0);checks+=2;
const html=fs.readFileSync(path.join(root,'docs/index.html'),'utf8');
const section=html.match(/<section id="situation"[\s\S]*?<\/section>/)?.[0];
assert.ok(section?.includes('id="official-warnings"'),'official warnings stay inside the Situation screen');checks++;
assert.equal((html.match(/id="official-warnings"/g)||[]).length,1);checks++;
assert.ok(!html.includes("hasLocalWarning?'data-message':'page-footer'"),'warnings must not be moved outside the screen');checks++;
console.log(`Situation: ${checks} assertions passed.`);
const timestamp=new Date(now).toISOString();
const pap={name:'Papiniidu',status:'varske',measured_at_utc:timestamp,values:{visibility_m:300}};
const road=name=>({...pap,name,values:{visibility_m:2000}});
const normal={air:{wind_ms:4,observed_at_utc:timestamp},sea:{vertical_datum:'EH2000',level_cm:9,observed_at_utc:timestamp},
 coast:{wind_ms:4,feed_time:timestamp},airport:{code:'EEPU',reported_fog:null,observed_at_utc:timestamp},
 expectedRoadNames:['Papiniidu','Nurme'],stations:[road('Papiniidu'),road('Nurme')],now};
function classify(input,warning){
 context.input={...normal,...input};context.warning=warning;
 return JSON.parse(JSON.stringify(vm.runInContext('(() => {const result=situationSignals(input);return {...situationView(warning,result),...result}})()',context)));
}
assert.equal(classify({},'none').quiet,true);
assert.equal(classify({},'stale').quiet,false);
assert.equal(classify({},'loading').quiet,false);
assert.equal(classify({},'future').order,'official');
assert.equal(classify({sea:null},'none').quiet,false);
assert.equal(classify({sea:null},'none').showStatus,true);
assert.equal(classify({air:{...normal.air,wind_ms:14.99,gust_ms:40}},'none').quiet,true);
assert.equal(classify({air:{...normal.air,wind_ms:15}},'none').signals[0].kind,'wind');
assert.equal(classify({sea:{...normal.sea,level_cm:100}},'none').signals[0].kind,'sea');
assert.equal(classify({sea:{...normal.sea,level_cm:180,vertical_datum:'other'}},'none').signals.length,0);
assert.deepEqual(classify({stations:[pap]},'none').signals,[{kind:'visibility',station:'Papiniidu',value:300,time:timestamp}]);
assert.equal(classify({stations:[pap]},'none').order,'local');
assert.equal(classify({stations:[pap]},'future').order,'local');
assert.equal(classify({stations:[pap]},'active').order,'official');
assert.equal(classify({stations:[pap]},'active').showStatus,true);
assert.equal(classify({stations:[{...pap,values:{visibility_m:1000}},road('Nurme')]},'none').quiet,true);
const past={...pap,measured_at_utc:new Date(now-51*60000).toISOString()};
assert.deepEqual(classify({stations:[past,road('Nurme')]},'none').missingRoads,['Papiniidu']);
assert.deepEqual(classify({stations:[past,road('Nurme')]},'none').signals,[]);
assert.deepEqual(classify({stations:[road('Papiniidu'),road('Papiniidu'),road('Nurme')]},'none').missingRoads,['Papiniidu']);
assert.equal(classify({airport:{...normal.airport,reported_fog:'FZFG'}},'none').signals[0].kind,'fog');
assert.deepEqual(classify({airport:{...normal.airport,reported_fog:'invalid'}},'none').missing,['airport']);
assert.deepEqual(classify({airport:{code:'EEPU',observed_at_utc:timestamp}},'none').missing,['airport']);
assert.deepEqual(classify({airport:{...normal.airport,reported_fog:'FZFG',observed_at_utc:new Date(now-61*60000).toISOString()}},'none').signals,[]);
const partial=classify({coast:null,airport:null,stations:[]},'none');
assert.equal(partial.quiet,false);
assert.deepEqual(partial.missing,['coast','airport','roads']);
assert.equal(partial.order,'status');
assert.equal(classify({coast:null,airport:null,stations:[]},'stale').order,'official');
console.log('Situation triggers, freshness, incomplete coverage and display priority passed.');

for(const [kind,station,dest] of [
 ['visibility','Papiniidu','#roads/Papiniidu'],['visibility','Ünnaste','#roads/%C3%9Cnnaste'],
 ['sea',null,'#live/sea'],['wind',null,'#live/harbour-wind'],['coast',null,'#live/coast'],['fog',null,'#live/airport']
]){
 context.linkSignal={kind,station};
 assert.equal(vm.runInContext('situationDestination(linkSignal)',context),dest);
}
console.log('Situation links target their source measurements.');
const situationV51 = fs.readFileSync(path.join(root,'docs/situation-v51.js'),'utf8');
assert.match(situationV51, /href="https:\/\/elektrilevi\.ee\/et\/katkestused\/katkestuste-kaart" target="_blank" rel="noopener noreferrer"/);
console.log('Elektrilevi external link opens safely in a new tab.');
const iso=t=>new Date(t).toISOString();
const mixed={...pap,measured_at_utc:iso(now-1000),readings:{visibility_m:{source:'Tark Tee',measured_at_utc:iso(now-10*60_000)}}};
assert.deepEqual(classify({stations:[mixed]},'none').signals,[{kind:'visibility',station:'Papiniidu',value:300,time:iso(now-10*60_000),source:'Tark Tee'}]);
mixed.readings.visibility_m.measured_at_utc=iso(now-51*60_000);
assert.deepEqual(classify({stations:[mixed]},'none').signals,[]);

await import('./test_road_observations.mjs');
