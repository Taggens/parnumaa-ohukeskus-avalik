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
