/* Short-range radar arrival, with a separately labelled hourly-model outlook. */
(() => {
 const places={'Pärnu linn':'parnu','Pärnu rand':'parnu','Häädemeeste':'haademeeste','Tõstamaa':'tostamaa','Sindi':'sindi'};
 const ids=['icon_eu','gfs_global','ecmwf_ifs025','metno_nordic','dmi_harmonie_arome_europe','fmi_meps'];
 const seconds=x=>typeof x==='string'?Date.parse(x)/1000:NaN;
 const fresh=(x,limit,now)=>Number.isFinite(x)&&now-x>=-300&&now-x<=limit;
 const activeModel=(m,now)=>ids.includes(m?.id)&&m.retained_previous!==true&&m.last_poll_failed!==true&&
  fresh(seconds(m.source_received_at_utc),m.id==='fmi_meps'?12600:14400,now)&&
  (m.id!=='fmi_meps'||fresh(seconds(m.run_utc),32400,now));
 const family=m=>m.related_meps===true||m.id==='metno_nordic'||m.id==='fmi_meps'?'meps':m.id;
 function codeType(code){
  if(!Number.isInteger(code))return null;
  if([51,53,55].includes(code))return 'Uduvihm';
  if([56,57,66,67].includes(code))return 'Jäätuv sadu';
  if([61,63,65,80,81,82].includes(code))return 'Vihm';
  if([68,69].includes(code))return 'Lörts / segasadu';
  if([71,73,75,77,85,86].includes(code))return 'Lumi';
  if([95,96,99].includes(code))return 'Äikesesadu';
  return null;
 }
 function precipType(state,name,start,end,now=Date.now()/1000){
  if(state?.schema!==1||!fresh(seconds(state.published_at_utc),1800,now))return {label:'Liik teadmata',known:0};
  const types=new Set(),seen=new Set(),usedFamilies=new Set();
  const candidates=state.weather?.places?.[places[name]]?.models;
  for(const m of Array.isArray(candidates)?candidates:[]){
   if(!activeModel(m,now)||seen.has(m.id))continue;
   seen.add(m.id);
   const row=(Array.isArray(m.hours)?m.hours:[]).filter(h=>h&&Number.isFinite(h.t)&&h.t>start&&h.t-3600<end&&typeof h.precip==='number'&&h.precip>=0.1&&h.precip<=400).sort((a,b)=>a.t-b.t)[0];
   const type=codeType(row?.weather_code);
   if(type){types.add(type);usedFamilies.add(family(m));}
  }
  return {label:types.size?[...types].sort().join(' või '):'Liik teadmata',known:usedFamilies.size,mixed:types.size>1};
 }
 function estimate(radar,state,name,now=Date.now()/1000){
  const f=radar?.frame,t=radar?.targets?.find(x=>x.name===name);
  // Match the radar header and health check; models retain their 300 s allowance.
  const radarFresh=Number.isFinite(f)&&now-f>=-120&&now-f<=900;
  const reason=!radarFresh?'Radarikaader puudub või on üle 15 minuti vana.':!radar?.motion?'Radarikaja liikumine pole üheselt määratav.':'Radar ei näita selle koha juurde saabuvat sajuala järgmise 90 minuti jooksul.';
  if(radarFresh&&(t?.status==='radarikaja kohal'||radar.observations?.some(x=>x.name===name&&x.echo_detected===true)))
   return {kind:'ongoing',source:'Radar',note:'Viimases kaadris on umbes 6 km lähiümbruses sajukaja. Sadu võib olla juba alanud; radar ei kinnita maapinnasadu.',at:f};
  if(radarFresh&&radar.motion===true&&t?.status==='võimalik saabumine'&&
    Number.isFinite(t.eta_window_start_utc)&&Number.isFinite(t.eta_from_frame_utc)&&Number.isFinite(t.eta_window_end_utc)&&
    f<=t.eta_window_start_utc&&t.eta_window_start_utc<=t.eta_from_frame_utc&&t.eta_from_frame_utc<=t.eta_window_end_utc&&
    t.eta_window_end_utc<=f+5400&&now<t.eta_window_end_utc)
   return {kind:'radar',source:'Radarihinnang · kuni 90 min',start:Math.max(now,t.eta_window_start_utc),end:t.eta_window_end_utc,note:'Läheneva sajuala liikumisest arvutatud algusvahemik umbes 6 km lähiümbruses. Maapinnale jõudmise aeg võib erineda.',at:f};
  if(state?.schema!==1||!fresh(seconds(state.published_at_utc),1800,now))return {kind:'unavailable',reason,note:'Värsket mudeliprognoosi ei ole; algusaega ei saa praegu hinnata.'};
  const models=state.weather?.places?.[places[name]]?.models;
  const first=Math.floor(now/3600)*3600+3600,last=first+23*3600,starts=[];
  const groups=new Map(),seen=new Set();
  for(const m of Array.isArray(models)?models:[]){
   if(!activeModel(m,now)||seen.has(m.id))continue;
   seen.add(m.id);
   const rows=(Array.isArray(m.hours)?m.hours:[]).filter(h=>h&&Number.isFinite(h.t)&&h.t>=first&&h.t<=last).sort((a,b)=>a.t-b.t);
   if(new Set(rows.map(h=>h.t)).size!==rows.length)continue;
   // A missing earlier hour could hide the actual onset. Only use a contiguous
   // valid prefix, and never count incomplete dry records as a dry forecast.
   const prefix=[];
   for(const h of rows){if(h.t!==first+prefix.length*3600||typeof h.precip!=='number'||!Number.isFinite(h.precip)||h.precip<0||h.precip>400)break;prefix.push(h);}
   if(!prefix.length)continue;
   const wet=prefix.find(h=>h.precip>=0.1),key=family(m);
   // Partial dry prefixes are inconclusive, not independent votes against rain.
   if(!wet&&prefix.length!==24)continue;
   const group=groups.get(key)||{wet:false,dry:false};
   if(wet){group.wet=true;starts.push({start:Math.max(now,wet.t-3600),end:wet.t});}else group.dry=true;
   groups.set(key,group);
  }
  const supporting=[...groups.values()].filter(g=>g.wet).length;
  const mixed=[...groups.values()].some(g=>g.wet&&g.dry);
  if(starts.length)return {kind:'model',source:'Mudelihinnang · järgmised 24 h',start:Math.min(...starts.map(x=>x.start)),end:Math.max(...starts.map(x=>x.end)),
   supporting,models:groups.size,mixed,reason,note:'Vahemik hõlmab värskete mudelite esimesi vähemalt 0,1 mm sajutunde. Seotud MET Nordic ja FMI MEPS loetakse üheks mudelipereks.'+
    (mixed?' Toetavas mudeliperes on ka sajuta prognoos.':'')};
  return {kind:groups.size?'no_start':'unavailable',source:groups.size?'Mudelihinnang · järgmised 24 h':null,reason,
   note:groups.size?'Täieliku 24 h katvusega mudelid ei näita vähemalt 0,1 mm sajutundi. Nõrgem või alles kujunev sadu on siiski võimalik.':'Mudeliprognoosi tunnid puuduvad või on puudulikud; algusaega ei saa hinnata.'};
 }
 function hourlyTimeline(model,now=Date.now()/1000){
  const first=Math.floor(now/3600)*3600+3600;
  return Array.from({length:12},(_,i)=>{
   const t=first+i*3600,rows=(Array.isArray(model?.hours)?model.hours:[]).filter(h=>h?.t===t);
   const h=rows.length===1?rows[0]:null;
   const precip=typeof h?.precip==='number'&&Number.isFinite(h.precip)&&h.precip>=0&&h.precip<=400?h.precip:null;
   return {t,precip,type:precip!==null&&precip>=0.1?codeType(h.weather_code):null};
  });
 }
 globalThis.PrecipStart={estimate,precipType,codeType,hourlyTimeline};
})();
