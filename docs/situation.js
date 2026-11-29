/* Compact situation overview. Counts describe Elektrilevi's network only. */
function powerSummary(data, now=Date.now()) {
 const age=now-Date.parse(data?.checked_at_utc);
 if(data?.schema!=='power-monitor-v1'||data.status!=='ok'||!Number.isFinite(age)||age < -300000||age>30*60000)return null;
 const valid=row=>row&&['faults','fault_customers','planned','planned_customers'].every(k=>Number.isInteger(row[k])&&row[k]>=0&&row[k]<=2000000)&&
  (row.faults!==0||row.fault_customers===0)&&(row.planned!==0||row.planned_customers===0);
 const names=['Pärnu linn','Häädemeeste vald','Kihnu vald','Lääneranna vald','Põhja-Pärnumaa vald','Saarde vald','Tori vald'];
 if(data.county?.name!=='Pärnu maakond'||!valid(data.county)||!Array.isArray(data.municipalities)||data.municipalities.length!==7)return null;
 if(names.some(name=>data.municipalities.filter(row=>row?.name===name&&valid(row)).length!==1))return null;
 return data;
}
(() => {
 'use strict';
 let power=null,pending=false,transportFailed=false;
 const tr=(et,en)=>globalThis.WeatherI18n?.language==='en'?en:et;
 const node=(tag,text)=>{const item=document.createElement(tag);if(text!==undefined)item.textContent=text;return item;};
 const set=(id,text)=>{document.getElementById(id).textContent=text;};
 function render(){
  const a=air(),s=sea();
  const gust=a&&numeric(a.gust_ms)&&a.gust_ms>=0&&a.gust_ms<=100?a.gust_ms:null;
  set('situation-gust',gust===null?'—':wind(gust));
  set('situation-wind-time',gust===null?tr('Värske mõõtmine puudub.','No recent observation available.'):
   tr('Mõõdetud ','Observed ')+local(a.observed_at_utc));
  set('situation-wind-mean',a&&numeric(a.wind_ms)&&a.wind_ms>=0&&a.wind_ms<=100?
   tr('Keskmine tuul ','Mean wind ')+wind(a.wind_ms):tr('Keskmise tuule näit puudub.','Mean wind unavailable.'));
  set('situation-sea',s&&numeric(s.level_cm)?(s.level_cm>0?'+':'')+fmt(s.level_cm,0)+' cm':'—');
  set('situation-sea-time',s&&numeric(s.level_cm)?tr('Mõõdetud ','Observed ')+local(s.observed_at_utc):
   tr('Värske kinnitatud mõõtmine puudub.','No recent verified observation available.'));
  set('situation-sea-trend',document.getElementById('marine-trend').textContent);
  const data=transportFailed?null:powerSummary(power),old=power?.checked_at_utc;
  set('power-status',data?tr('Elektrilevi võrgu teadaolevad katkestused.','Known outages on the Elektrilevi network.'):
   tr('Katkestuste värske seis on kinnitamata. Vaata Elektrilevi kaarti.','The current outage situation is unverified. Check the Elektrilevi map.'));
  document.getElementById('power-status').classList.toggle('stat-risk',!data);
  set('power-checked',old&&Number.isFinite(Date.parse(old))?
   (data?tr('Andmed loetud ','Data retrieved '):tr('Viimane õnnestunud päring ','Last successful retrieval '))+local(old):
   tr('Andmeid pole veel õnnestunud kontrollida.','Data has not yet been verified.'));
  for(const [id,key] of [['power-faults','faults'],['power-customers','fault_customers'],['power-planned','planned'],['power-planned-customers','planned_customers']]){
   set(id,data?fmt(data.county[key],0):'—');
  }
  const list=document.getElementById('power-areas');list.replaceChildren();
  const affected=data?.municipalities.filter(row=>row.faults>0||row.planned>0)||[];
  document.getElementById('power-area-details').hidden=!affected.length;
  for(const row of affected){
   const item=node('li');item.append(node('strong',row.name+' · '),node('span',
    tr('rikked ','faults ')+fmt(row.faults,0)+' / '+fmt(row.fault_customers,0)+tr(' klienti; plaanilised ',' customers; planned ')+
    fmt(row.planned,0)+' / '+fmt(row.planned_customers,0)+tr(' klienti',' customers')));list.append(item);
  }
 }
 async function loadPower(){
  if(pending)return;pending=true;
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),12000);
  try{
   const response=await fetch('./data/power.json?v='+Date.now(),{cache:'no-store',credentials:'omit',signal:controller.signal});
   if(!response.ok)throw Error('power HTTP');
   power=await response.json();transportFailed=false;
  }catch{transportFailed=true; /* Never show retained counts as a verified current situation. */ }
  finally{pending=false;clearTimeout(timer);render();}
 }
 document.addEventListener('weather-data-updated',render);
 document.addEventListener('weather-language-changed',render);
 document.getElementById('refresh').addEventListener('click',loadPower);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)loadPower();});
 setInterval(render,60000);
 setInterval(()=>{if(!document.hidden)loadPower();},300000);
 render();loadPower();
})();
