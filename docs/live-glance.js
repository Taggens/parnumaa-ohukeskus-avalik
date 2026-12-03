(function(root,factory){
 const api=factory();
 if(typeof module==='object'&&module.exports)module.exports=api;
 else root.LiveGlance=api;
})(globalThis,function(){
 'use strict';
 function windHeading(air){
  const speed=air?.wind_ms,direction=air?.wind_direction_deg;
  return Number.isFinite(speed)&&speed>=.5&&speed<=100&&
    Number.isFinite(direction)&&direction>=0&&direction<=360?(direction+180)%360:null;
 }
 function seaPath(change){
  return !Number.isFinite(change)?null:change>0?'M2 17 L64 3':change<0?'M2 3 L64 17':'M2 10 L64 10';
 }
 function renderWind(doc,air){
  const icon=doc.getElementById('glance-compass'),heading=windHeading(air);
  icon.toggleAttribute('hidden',heading===null);
  if(heading!==null)doc.getElementById('glance-compass-arrow').style.transform='rotate('+heading+'deg)';
 }
 function renderSea(doc,change){
  const graph=doc.getElementById('glance-sea-arrow'),path=seaPath(change);
  graph.toggleAttribute('hidden',path===null);
  if(path!==null)doc.getElementById('glance-sea-line').setAttribute('d',path);
 }
 const bounds={temperature:[-70,60],pressure:[800,1100],humidity:[0,100]};
 const ageLimits={taltech:30,coast:110,airport:60};
 const utcMillis=v=>typeof v==='string'&&/(?:Z|[+-]\d{2}:\d{2})$/.test(v)?Date.parse(v):NaN;
 const valid=(metric,v)=>Object.hasOwn(bounds,metric)&&Number.isFinite(v)&&v>=bounds[metric][0]&&v<=bounds[metric][1];
 function metricChange(station,metric,current,history,now=Date.now()){
  const time=utcMillis(current?.time),value=current?.[metric];
  if(!Object.hasOwn(ageLimits,station)||(station==='airport'&&metric==='humidity')||!valid(metric,value)||!Number.isFinite(time)||
     now-time>ageLimits[station]*60000||time>now||history?.schema!=='parnu-observation-history-v1')return null;
  const samples=history.stations?.[station];
  if(!Array.isArray(samples))return null;
  let best=null;
  for(const row of samples){
   if(!valid(metric,row?.[metric]))continue;
   const gap=(time-utcMillis(row.time))/60000;
   if(!Number.isFinite(gap)||gap<45||gap>75)continue;
   if(!best||Math.abs(gap-60)<Math.abs(best.gap-60)||
     (Math.abs(gap-60)===Math.abs(best.gap-60)&&gap<best.gap))best={gap,value:row[metric]};
  }
  return best?{minutes:Math.round(best.gap),change:Math.round((value-best.value)*10)/10}:null;
 }
 function renderMetrics(doc,prefix,station,current,history,language='et'){
  const english=language==='en',formatter=new Intl.NumberFormat(english?'en-GB':'et-EE',{maximumFractionDigits:1});
  for(const [metric,unit] of Object.entries({temperature:'°C',pressure:'hPa',humidity:english?'pp':'pp'})){
   const id=prefix+'-'+metric+'-trend',group=doc.getElementById(id);
   const result=metricChange(station,metric,current,history);
   group.hidden=!result;
   if(!result)continue;
   const {change,minutes}=result;
   doc.getElementById(id+'-line').setAttribute('d',seaPath(change));
   const label=doc.getElementById(id+'-text');
   const direction=change>0?(english?'Rising':'Tõuseb'):change<0?(english?'Falling':'Langeb'):(english?'Unchanged':'Püsib');
   const number=(change>0?'+':'')+formatter.format(change);
   const text=(change>0?'↑ ':change<0?'↓ ':'→ ')+number+' '+unit;
   const period=station==='coast'?(english?' min between XML updates':' min XML-voo uuenduste vahel'):' min';
   const description=direction+' · '+number+' '+(metric==='humidity'?(english?'percentage points':'protsendipunkti'):unit)+' / '+minutes+period;
   if(label.textContent!==text)label.textContent=text;
   group.setAttribute('aria-label',description);
   group.title=description;
  }
 }
 function freshnessLabel(status,minutes,language='et'){
  if(status==='fresh')return '';
  const english=language==='en',old=status==='earlier';
  const lead=english?(old?'Earlier reading, not current':'No recent reading'):(old?'Varasem näit, mitte hetkenäit':'Värske näit puudub');
  if(!Number.isFinite(minutes)||minutes<0)return lead;
  const age=Math.floor(minutes);
  const duration=age<60?age+' min':Math.floor(age/60)+' h '+age%60+' min';
  return lead+(english?' · last observed '+duration+' ago':' · viimati mõõdetud '+duration+' tagasi');
 }
 return {windHeading,seaPath,renderWind,renderSea,metricChange,renderMetrics,freshnessLabel};
});
