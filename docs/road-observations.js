/* Select fresh road observations field by field; keep their original provenance. */
(function(root){
 'use strict';
 const FIELD_RANGES={road_temp_c:[-100,100],air_temp_c:[-100,70],precipitation_mm_h:[0,300],
  visibility_m:[0,100000],wind_ms:[0,100],wind_gust_ms:[0,100],wind_deg:[0,360],dew_point_c:[-100,70],humidity_pct:[0,100]};
 const KNOWN_SURFACES=new Set(['dry','wet','moist','ice','slipperyRoad','slushOnRoad','snowOnTheRoad']);
 const HAZARDS=new Set(['ice','slipperyRoad']);
 const statusTokens=v=>typeof v==='string'?v.split(',').map(p=>p.trim()):[];
 const hazard=v=>statusTokens(v).some(k=>HAZARDS.has(k));
 const statusKnown=v=>statusTokens(v).some(k=>KNOWN_SURFACES.has(k));
 const stamp=s=>typeof s==='string'&&/T.*(?:Z|[+-]\d\d:\d\d)$/.test(s)?Date.parse(s):NaN;
 const fresh=(s,now,min)=>now-stamp(s)>=0&&now-stamp(s)<=min*60_000;
 function fields(v){
  if(!v||typeof v!=='object')return {};
  const out={};
  for(const [k,[min,max]] of Object.entries(FIELD_RANGES)){
   const n=v[k]; if(typeof n==='number'&&Number.isFinite(n)&&min<=n&&n<=max)out[k]=n;
  }
  if(statusKnown(v.road_status))out.road_status=v.road_status;
  if(typeof v.precipitation_type==='string'&&/^[a-zA-Z][a-zA-Z-]{0,40}$/.test(v.precipitation_type))out.precipitation_type=v.precipitation_type;
  return out;
 }
 function eligible(row,now){
  return row?.status==='varske'&&fresh(row.measured_at_utc,now,50);
 }
 function merge(primary,secondary,allowed,now=Date.now()){
  const p=primary?.available===true&&fresh(primary.checked_at_utc,now,40)&&Array.isArray(primary.stations)?primary:null;
  const q=secondary?.schema==='tark-tee-roads-v1'&&fresh(secondary.checked_at_utc,now,40)&&Array.isArray(secondary.stations)?secondary:null;
  if(!p&&!q)return null;
  const source_checks=Object.fromEntries([['DATEX II',p],['Tark Tee',q]].filter(([,data])=>data).map(([source,data])=>[source,data.checked_at_utc]));
  const rows=(data,name)=>{const a=data?.stations.filter(s=>s?.name===name)||[];return a.length===1?a[0]:null};
  const proposed=[];
  for(const name of allowed){
   const a=rows(p,name),b=rows(q,name);
   // DATEX II also provides the station's map coordinates even if the latest observation is absent.
   const metadata=a??b??{name,status:'puudub'};
   const readings={};
   for(const [row,source] of [[a,'DATEX II'],[b,'Tark Tee']]){
    if(!eligible(row,now))continue;
    for(const [k,value] of Object.entries(fields(row.values))){
     const old=readings[k];
     if(old){
      // A newer basic Tark Tee surface label does not negate an explicit, fresh
      // DATEX II ice/slippery observation. Keep its measured time visible.
      if(k==='road_status'&&old.source==='DATEX II'&&hazard(old.value)&&!hazard(value))continue;
      if(stamp(row.measured_at_utc)<=stamp(old.measured_at_utc))continue;
     }
     readings[k]={value,source,measured_at_utc:row.measured_at_utc};
    }
   }
   const displayed=Object.values(readings);
   if(!displayed.length){
    proposed.push({...metadata,status:metadata.status==='puudub'?'puudub':'aegunud',values:{},readings});continue;
   }
   const latest=displayed.reduce((a,b)=>stamp(a.measured_at_utc)>=stamp(b.measured_at_utc)?a:b);
   proposed.push({...metadata,name,status:'varske',measured_at_utc:latest.measured_at_utc,
    values:Object.fromEntries(Object.entries(readings).map(([k,r])=>[k,r.value])),readings});
  }
  const stamps=Object.values(source_checks).sort((a,b)=>stamp(b)-stamp(a));
  return {stations:proposed,checked_at_utc:stamps[0],source_checks};
 }
 function possibleIcing(station){
  const wet=station?.readings?.road_status,temp=station?.readings?.road_temp_c;
  // This is a conservative observational note, never a confirmed hazard.
  return Boolean(station?.status==='varske'&&wet&&temp&&temp.value<0&&!hazard(wet.value)&&
   statusTokens(wet.value).some(k=>k==='wet'||k==='moist')&&Math.abs(stamp(wet.measured_at_utc)-stamp(temp.measured_at_utc))<=20*60_000);
 }
 function publicNames(result,allowed){
  const freshNurme=result?.stations?.some(row=>row.name==='Nurme'&&row.status==='varske');
  return allowed.filter(name=>name!=='Nurme'||freshNurme);
 }
 root.RoadObservations=Object.freeze({merge,possibleIcing,publicNames});
})(globalThis);
