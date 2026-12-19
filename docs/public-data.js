(() => {
 'use strict';
 const mirror='https://raw.githubusercontent.com/Taggens/parnumaa-ohukeskus-avalik/main/docs/data/';
 const files={
  state:[d=>d?.schema===1&&!!d.weather&&!!d.roads,d=>Date.parse(d.published_at_utc),18,30,5],
  radar:[d=>Number.isFinite(d?.frame)&&typeof d.image==='string'&&d.image.length>0,d=>d.frame*1000,9,20,2],
  'roads-fallback':[d=>d?.schema==='tark-tee-roads-v1'&&Array.isArray(d.stations),d=>Date.parse(d.checked_at_utc),20,40,5],
  marine:[d=>d?.schema==='marine-monitor-v1'&&!!d.official_observations,d=>Date.parse(d.generated_at_utc),22,90,5],
  rivers:[d=>d?.schema==='river-monitor-v1'&&!!d.observations,d=>Date.parse(d.generated_at_utc),22,180,0],
  warnings:[d=>d?.schema==='official-warnings-v1'&&Array.isArray(d.items),d=>Date.parse(d.checked_at_utc),19,35,1],
  power:[d=>d?.schema==='power-monitor-v1',d=>Date.parse(d.checked_at_utc),19,30,5]
 };
 const used=new Map();
 function current(ts,minutes,future){const age=Date.now()-ts;return Number.isFinite(age)&&age>=-future*60000&&age<=minutes*60000}
 async function fetchJson(url,outer,wait){
  const ctrl=new AbortController();
  const cancel=()=>ctrl.abort();
  if(outer?.aborted)throw new Error('Public data request cancelled');
  outer?.addEventListener('abort',cancel,{once:true});
  const timer=setTimeout(cancel,wait);
  try{
   const r=await fetch(url,{cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',signal:ctrl.signal});
   if(!r.ok)throw new Error('Public data HTTP '+r.status);
   return await r.json();
  }finally{clearTimeout(timer);outer?.removeEventListener('abort',cancel)}
 }
 async function read(name,{signal}={}){
  if(!Object.hasOwn(files,name))throw new Error('Unknown public data file');
  const [valid,stamp,tryAfter,limit,future]=files[name],path=name+'.json?v='+Date.now();
  let primary, backup;
  try{const x=await fetchJson('./data/'+path,signal,3600);if(valid(x))primary=x}catch{}
  if(primary&&current(stamp(primary),tryAfter,future)){used.set(name,false);return primary}
  try{const x=await fetchJson(mirror+path,signal,4200);if(valid(x))backup=x}catch{}
  const original=primary?stamp(primary):NaN,alternate=backup?stamp(backup):NaN;
  const chronologicalFloor=primary&&(name==='warnings'||name==='power')
   ?Math.max(Number.isFinite(original)?original:-Infinity,Date.parse(primary.attempted_at_utc)||-Infinity)
   :(Number.isFinite(original)?original:-Infinity);
  if(current(alternate,limit,future)&&alternate>chronologicalFloor&&
     ((name!=='warnings'&&name!=='power')||backup.status==='ok')){
   used.set(name,true);return backup;
  }
  if(primary){used.set(name,false);return primary}
  throw new Error('Public data unavailable: '+name);
 }
 globalThis.PublicData=Object.freeze({read,fromRepository:name=>used.get(name)===true});
})();
