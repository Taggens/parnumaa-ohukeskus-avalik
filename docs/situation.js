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
function officialCoastWind(data, now=Date.now()) {
 const obs=data?.official_observations;
 const recent=(value,minutes)=>{
  const age=typeof value==='string'?now-Date.parse(value):NaN;
  return Number.isFinite(age)&&age>=-300000&&age<=minutes*60000;
 };
 // Match the coastal feed eligibility used by the Current weather page.
 // Its timestamp describes the XML feed, not a verified station observation.
 if(data?.schema!=='marine-monitor-v1'||obs?.source_status!=='ok'||
    !recent(data.generated_at_utc,90)||!recent(obs.feed_timestamp_utc,110)||
    !Array.isArray(obs.local_weather_stations))return null;
 const matches=obs.local_weather_stations.filter(row=>row?.code==='41803'&&row.name==='Pärnu');
 if(matches.length!==1)return null;
 const valid=value=>typeof value==='number'&&Number.isFinite(value)&&value>=0&&value<=100?value:null;
 return {wind_ms:valid(matches[0].wind_ms),gust_ms:valid(matches[0].gust_ms),feed_time:obs.feed_timestamp_utc};
}
const SITUATION_FOG_CODES=['FZFG','FG','BCFG','PRFG','MIFG','VCFG'];
// A measured distance below 1 km is a local visibility indicator, not a fog diagnosis.
const SITUATION_VISIBILITY_M=1000;
function situationSignals({air,sea,coast,airport,stations=[],expectedRoadNames=[],now=Date.now()}){
 const within=(value,min,max)=>typeof value==='number'&&Number.isFinite(value)&&value>=min&&value<=max;
 const fresh=(value,minutes)=>{
  const age=typeof value==='string'?now-Date.parse(value):NaN;
  return Number.isFinite(age)&&age>=0&&age<=minutes*60000;
 };
 const signals=[],missing=[];
 const airChecked=fresh(air?.observed_at_utc,30)&&within(air.wind_ms,0,100);
 const seaChecked=sea?.vertical_datum==='EH2000'&&fresh(sea?.observed_at_utc,40)&&within(sea.level_cm,-500,600);
 if(seaChecked&&sea.level_cm>=100)signals.push({kind:'sea',value:sea.level_cm,time:sea.observed_at_utc});
 if(airChecked&&air.wind_ms>=15)signals.push({kind:'wind',value:air.wind_ms,time:air.observed_at_utc});
 const coastChecked=fresh(coast?.feed_time,110)&&within(coast.wind_ms,0,100);
 if(coastChecked&&coast.wind_ms>=15)
  signals.push({kind:'coast',value:coast.wind_ms,time:coast.feed_time});
 const airportChecked=airport?.code==='EEPU'&&fresh(airport.observed_at_utc,60)&&
  (airport.reported_fog===null||SITUATION_FOG_CODES.includes(airport.reported_fog));
 if(airportChecked&&airport.reported_fog!==null)
  signals.push({kind:'fog',code:airport.reported_fog,time:airport.observed_at_utc});
 const visibilityTime=station=>station?.readings?.visibility_m?.measured_at_utc ?? station?.measured_at_utc;
 const reports=stations.filter(station=>station?.status==='varske'&&expectedRoadNames.includes(station.name)&&
  fresh(visibilityTime(station),50)&&within(station.values?.visibility_m,0,100000));
 const missingRoads=expectedRoadNames.filter(name=>reports.filter(station=>station.name===name).length!==1);
 const poor=reports.filter(station=>!missingRoads.includes(station.name)&&station.values.visibility_m<SITUATION_VISIBILITY_M)
  .sort((a,b)=>a.values.visibility_m-b.values.visibility_m);
 for(const station of poor)signals.push({kind:'visibility',station:station.name,value:station.values.visibility_m,time:visibilityTime(station),...(station.readings?.visibility_m?.source?{source:station.readings.visibility_m.source}:{})});
 if(!airChecked)missing.push('wind');
 if(!seaChecked)missing.push('sea');
 if(!coastChecked)missing.push('coast');
 if(!airportChecked)missing.push('airport');
 if(!expectedRoadNames.length||missingRoads.length)missing.push('roads');
 return {signals,missing,missingRoads,roadTotal:expectedRoadNames.length,localChecked:missing.length===0};
}
const SITUATION_ICON_PATHS={
 sea:'M2 8c2.5 0 2.5-2 5-2s2.5 2 5 2 2.5-2 5-2 2.5 2 5 2M2 13c2.5 0 2.5-2 5-2s2.5 2 5 2 2.5-2 5-2 2.5 2 5 2M2 18c2.5 0 2.5-2 5-2s2.5 2 5 2 2.5-2 5-2 2.5 2 5 2',
 wind:'M3 8h12a3 3 0 1 0-3-3M2 12h17a2.5 2.5 0 1 0-2.5-2.5M4 16h10a3 3 0 1 1-3 3',
 fog:'M6 13a4 4 0 1 1 1-7 5 5 0 0 1 9 2 3 3 0 0 1 2 5M3 16h18M5 20h14',
 visibility:'M2 12s4-6 10-6 10 6 10 6-4 6-10 6S2 12 2 12Z M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z'
};
function situationDestination({kind,station}){
 return {sea:'#live/sea',wind:'#live/harbour-wind',coast:'#live/coast',fog:'#live/airport',
  visibility:station?'#roads/'+encodeURIComponent(station):'#roads'}[kind];
}
function situationView(warning,{signals,localChecked}){
 const quiet=warning==='none'&&!signals.length&&localChecked;
 return {quiet,showLocal:signals.length>0,showOfficial:warning!=='none',
  showStatus:quiet||!localChecked,
  order:warning==='active'?'official':signals.length?'local':warning==='none'?'status':'official'};
}
(() => {
 'use strict';
 let power=null,pending=false,transportFailed=false;
 const tr=(et,en)=>globalThis.WeatherI18n?.language==='en'?en:et;
 const node=(tag,text)=>{const item=document.createElement(tag);if(text!==undefined)item.textContent=text;return item;};
 const set=(id,text)=>{document.getElementById(id).textContent=text;};
 let lastSituation='';
 function renderSituation(){
  const official=document.getElementById('official-warnings'),warning=official.dataset.situationWarning||'loading';
  const wrapper=document.getElementById('situation-priority'),localPanel=document.getElementById('situation-local');
  const status=document.getElementById('situation-empty');
  const english=globalThis.WeatherI18n?.language==='en';
  const roads=displayRoads();
  const input=situationSignals({air:air(),sea:sea(),coast:officialCoastWind(marineState),
   airport:marineState?.airport,stations:roads?.stations||[],expectedRoadNames:publicRoadNames(roads)});
  const key=JSON.stringify([warning,input,english]);
  if(key===lastSituation)return;
  lastSituation=key;
  const view=situationView(warning,input);
  const nav=document.querySelector('[data-section="situation"]');
  if(view.quiet&&document.activeElement===nav)document.querySelector('[data-section="live"]')?.focus({preventScroll:true});
  nav.hidden=view.quiet;
  localPanel.hidden=!view.showLocal;
  status.hidden=!view.showStatus;
  official.hidden=!view.showOfficial;
  const first={official,local:localPanel,status}[view.order];
  if(wrapper.firstElementChild!==first)wrapper.prepend(first);
  if(!view.quiet&&first!==status&&wrapper.lastElementChild!==status)wrapper.append(status);
  const roadCount=(input.roadTotal-input.missingRoads.length)+'/'+input.roadTotal;
  const labels={
   wind:tr('Pärnu sadama tuul','Pärnu Harbour wind'), sea:tr('Pärnu meretase','Pärnu sea level'),
   coast:tr('Pärnu rannikujaama tuul','Pärnu coastal station wind'),
   airport:tr('Pärnu lennujaama uduvaatlus','Pärnu Airport fog observation'),
   roads:input.roadTotal?tr('teejaamade nähtavus ('+roadCount+' värsket näitu)','road station visibility ('+roadCount+' recent readings)'):
    tr('teejaamade nähtavus','road station visibility')
  };
  status.replaceChildren(
   node('strong',view.quiet?tr('Aktiivseid olukordi pole','No active situations'):
    tr('Osa kohalikke näite on kontrollimata','Some local readings could not be verified')),
   ...(view.quiet?[]:[node('p',tr('Puuduvad või aegunud: ','Missing or stale: ')+input.missing.map(k=>labels[k]).join('; ')+'.')]),
   node('p',tr('Puuduv näit ega hoiatuse puudumine ei tähenda ohutut olukorda.',
    'Missing data or the absence of a warning does not mean conditions are safe.')));
  set('situation-local-title',tr('Kohalikud tähelepanekud','Local observations'));
  set('situation-local-note',tr('Need mõõtmised ei ole ametlikud hoiatused.','These observations are not official warnings.'));
  const reasons=document.getElementById('situation-local-reasons');
  reasons.replaceChildren();
  for(const signal of input.signals){
   const {kind,value,time,code,station,source}=signal;
   const seaLimit=value>=180?180:value>=150?150:100;
   const title={
    sea:()=>tr('Meretase · Pärnu','Sea level · Pärnu')+' '+(value>0?'+':'')+fmt(value,0)+' cm EH2000',
    wind:()=>tr('Keskmine tuul · Pärnu sadam ','Mean wind · Pärnu Harbour ')+wind(value),
    coast:()=>tr('Keskmine tuul · Pärnu rannikujaam ','Mean wind · Pärnu coastal station ')+wind(value),
    fog:()=>airportFogLabel(code)+(code==='VCFG'?'':tr(' · Pärnu lennujaam',' · Pärnu Airport')),
    visibility:()=>station+' · '+tr('nähtavus ','visibility ')+fmt(value,0)+' m'
   }[kind]();
   const detail={
    sea:()=>tr('Kohalik tähelepanupiir +','Local threshold +')+seaLimit+' cm · TalTech',
    wind:()=>tr('Kohalik tähelepanupiir 15 m/s · TalTech','Local threshold 15 m/s · TalTech'),
    coast:()=>tr('Kohalik tähelepanupiir 15 m/s · Keskkonnaagentuur','Local threshold 15 m/s · Environment Agency'),
    fog:()=>tr('Lennujaama vaatlus · METAR','Airport observation · METAR'),
    visibility:()=>tr('Kohalik tähelepanupiir: alla 1 km · Transpordiamet','Local indicator: below 1 km · Transport Administration')+(source?' · '+source:'')
   }[kind]();
   const card=node('a');card.className='situation-local-item';card.href=situationDestination(signal);
   const icon=document.createElementNS('http://www.w3.org/2000/svg','svg');
   icon.setAttribute('viewBox','0 0 24 24');icon.setAttribute('aria-hidden','true');icon.setAttribute('focusable','false');
   const path=document.createElementNS(icon.namespaceURI,'path');
   path.setAttribute('d',SITUATION_ICON_PATHS[kind==='coast'?'wind':kind]);icon.append(path);
   const stamp=(kind==='coast'?tr('XML-andmevoog ','XML feed '):tr('Mõõdetud ','Observed '))+local(time);
   const body=node('div');body.className='situation-local-body';
   const linkText=node('span',kind==='visibility'?tr('Vaata Teeoludest','View road conditions'):tr('Vaata Hetkeilmast','View current weather'));
   linkText.className='situation-local-link';linkText.append(node('span',' ›'));
   linkText.lastChild.setAttribute('aria-hidden','true');
   body.append(node('h4',title),node('p',stamp),node('p',detail),linkText);
   card.append(icon,body);reasons.append(card);
  }
 }
 function render(){
  renderSituation();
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
  document.getElementById('power-area-summary').hidden=!affected.length;
  for(const row of affected){
   const descriptions=[];
   if(row.faults>0)descriptions.push(tr('Rikkekatkestusi ','Unplanned outages ')+fmt(row.faults,0)+
    tr(' · elektrita kliente ',' · customers affected ')+fmt(row.fault_customers,0));
   if(row.planned>0)descriptions.push(tr('Plaanilisi katkestusi ','Planned outages ')+fmt(row.planned,0)+
    tr(' · mõjutatud kliente ',' · customers affected ')+fmt(row.planned_customers,0));
   const item=node('li');item.append(node('strong',row.name+' · '),node('span',descriptions.join('; ')));list.append(item);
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
 document.addEventListener('situation-warning-updated',renderSituation);
 document.addEventListener('road-observations-updated',renderSituation);
 document.addEventListener('weather-data-updated',render);
 document.addEventListener('marine-data-updated',render);
 document.addEventListener('weather-language-changed',render);
 document.getElementById('refresh').addEventListener('click',loadPower);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)loadPower();});
 setInterval(render,60000);
 setInterval(()=>{if(!document.hidden)loadPower();},300000);
 render();loadPower();
})();
