const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict');
const now=Date.parse('2026-12-11T16:55:00Z'),uuid=i=>String(i).padStart(8,'0')+'-0000-0000-0000-000000000000';
const rows=[['HEADER']];
const sheet={getLastRow:()=>rows.length,getRange:(start,col,num)=>({getValues:()=>rows.slice(start-1,start-1+num),setValue:v=>rows[start-1][col-1]=v}),appendRow:r=>rows.push(r)};
const c=vm.createContext({Date:class extends Date{static now(){return now}},PropertiesService:{getScriptProperties:()=>({getProperty:()=>1})},SpreadsheetApp:{openById:()=>({getSheetByName:()=>sheet}),flush(){}},ContentService:{MimeType:{JSON:'json'},createTextOutput:t=>({setMimeType:()=>JSON.parse(t)})},LockService:{getScriptLock:()=>({tryLock:()=>true,releaseLock(){}})},Utilities:{getUuid:()=>uuid(rows.length)}});
vm.runInContext(fs.readFileSync(__dirname+'/Code.gs','utf8'),c);
const post=p=>c.doPost({postData:{length:JSON.stringify(p).length,contents:JSON.stringify(p)}});
const get=()=>Array.from(c.doGet().rows);
const ob={action:'submit',cm:0,place:'raekyla',measured:now-60000};
assert.equal(get().length,0);
for(const v of [{cm:-1},{cm:'0'},{cm:999},{place:'=malicious'},{measured:now+1},{measured:now-86400000},{website:'spam'}]) assert.equal(post({...ob,...v}).ok,false);
assert.equal(post(ob).ok,true);assert.equal(get()[0].cm,0);
assert.equal(post(ob).ok,true);assert.equal(rows.length,2);
assert.equal(post({...ob,cm:7,measured:now-30000}).ok,true);assert.equal(get().length,1);assert.equal(get()[0].cm,7);
assert.equal(Object.keys(get()[0]).sort().join(','),'cm,id,measured,place');
assert.equal(post({action:'report',id:get()[0].id}).ok,true);assert.equal(rows[2][6],now);
rows[2][5]='JAH';assert.equal(get()[0].cm,0);
rows[1][3]=now-86400000;assert.equal(get().length,0);
console.log('PASS: anonymous write, real 0, validation, duplicate, latest, report, moderation, strict 24h');

async function testRefresh(){
 const requests=[], events={}, buttons={}, timers=[];
 const make=()=>({
  textContent:'', classList:{contains:()=>true},
  addEventListener:(name,fn)=>{},setAttribute(){},removeAttribute(){},append(){}
 });
 const dom=new Map();
 for(const id of ['snow','snow-form','snow-state','snow-form-status','snow-report','snow-table','snow-selected','snow-add','snow-map','snow-refresh'])dom.set(id,make());
 const table=dom.get('snow-table'), displayed=[];
 table.tBodies=[{replaceChildren:()=>{displayed.length=0;},insertRow:()=>({insertCell:()=>({append(){},set textContent(v){if(typeof v==='number')displayed.push(v);}})})}];
 const form=dom.get('snow-form');form.elements={place:make()};form.querySelector=()=>buttons.submit={};
 dom.get('snow-refresh').addEventListener=(name,fn)=>events.refresh=fn;
 let tick=now;
 const ctx=vm.createContext({
  Date:class extends Date{static now(){return tick}},Intl,AbortController,
  setTimeout:()=>1,clearTimeout(){},setInterval:fn=>timers.push(fn),
  MutationObserver:class{observe(){}},window:{},
  document:{getElementById:id=>dom.get(id),createElement:make,head:{append(){}},addEventListener(){}},
  fetch:url=>new Promise(resolve=>requests.push({url,answer:(body,ok=true)=>resolve({ok,json:async()=>body})}))
 });
 vm.runInContext(fs.readFileSync(__dirname+'/../docs/snow.js','utf8'),ctx);
 const flush=()=>new Promise(resolve=>setImmediate(resolve));
 const data=cm=>({ok:true,schema:'community-snow-v1',rows:[{place:'raekyla',id:uuid(1),cm,measured:now-60000}]});
 const endpoint='https://script.google.com/macros/s/test/exec';
 assert.equal(requests.length,2);
 requests[0].answer(null,false);requests[1].answer({endpoint});
 await flush();
 assert.match(dom.get('snow-state').textContent,/ei saa/);
 tick+=20000;timers[0]();
 assert.equal(requests.length,4,'bootstrap retries after an initial failure');
 requests[2].answer({raekyla:['Raeküla',58,24]});requests[3].answer({endpoint});
 await flush();requests[4].answer(data(1));await flush();assert.deepEqual(displayed,[1]);
 const older=events.refresh();await flush();
 assert.equal(requests.length,6,'manual refresh bypasses the poll interval');
 const newer=events.refresh();await flush();
 assert.equal(requests.length,7,'manual refresh starts even during an older read');
 assert.notEqual(requests[5].url,requests[6].url,'unique even in the same millisecond');
 requests[6].answer(data(9));await newer;
 requests[5].answer(data(3));await older;assert.deepEqual(displayed,[9]);
 const willFail=events.refresh();await flush();const good=events.refresh();await flush();
 requests[8].answer(data(11));await good;requests[7].answer(null,false);await willFail;
 assert.deepEqual(displayed,[11]);assert.equal(dom.get('snow-state').textContent,'');
 console.log('PASS: bootstrap recovery, immediate refresh, and stale successes/failures ignored');
}
testRefresh().catch(e=>{console.error(e);process.exitCode=1;});
