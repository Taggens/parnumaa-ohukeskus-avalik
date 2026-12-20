(function(root,factory){
 const api=factory();
 if(typeof module==='object'&&module.exports)module.exports=api;
 else api.mount(root);
})(globalThis,function(){
 'use strict';
 const SOURCE='https://www.ilmateenistus.ee/ilm/prognoosid/hoiatused/';
 const MAX_AGE=35*60000;
 const BANNER_LEAD_MS=3*60*60000;
 const areaKey=value=>value.trim().replace(/\s+/gu,' ').toLocaleLowerCase('et');
 const countyAreas=new Set(['pärnu','pärnu linn','pärnu maakond','pärnumaa']);
 const marineAreas=new Set(['liivi laht','liivi lahe põhjaosa']);
 const nationalAreas=new Set(['eesti','eesti tervikuna','kogu eesti']);
 const marineRelevant=area=>marineAreas.has(areaKey(area))||nationalAreas.has(areaKey(area));
 const localRelevant=area=>countyAreas.has(areaKey(area))||marineRelevant(area);
 const texts={
  et:{active:'Kehtib praegu',future:'Algab hiljem',unknown:'Kehtivusaeg kinnitamata',stale:'Hoiatusseis kontrollimata',none:'Pärnumaa ega Liivi lahe põhjaosa kohta ei ole voos kehtivat ega eelseisvat hoiatust.',loading:'Kontrollin hoiatusvoogu…',checked:'Hoiatusvoogu kontrollitud',source:'Ametlik hoiatuskaart ↗',other:'Teiste piirkondade hoiatused',panel:'Keskkonnaagentuuri ametlikud hoiatused',more:'Vaata hoiatusi →',until:'kuni',from:'alates',noSafety:'Ilmahoiatuseta ei pruugi olud olla ohutud.',unknownLink:'Vaata seisu Ilmateenistusest ↗',localTitle:'Ametlik hoiatus',eet:'Eesti aeg'},
  en:{active:'Active now',future:'Starts later',unknown:'Validity period not confirmed',stale:'Warning status not verified',none:'The feed has no current or upcoming warning for Pärnu County or the northern Gulf of Riga.',loading:'Checking the warning feed…',checked:'Warning feed last checked',source:'Official warning map ↗',other:'Warnings for other areas',panel:'Official Environment Agency warnings',more:'View warnings →',until:'until',from:'from',noSafety:'No warning does not mean conditions are safe.',unknownLink:'Check the official weather service ↗',localTitle:'Official warning',eet:'Estonian time'}
 };
 function stamp(value){
  return typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:Z|\+00:00)$/.test(value)?Date.parse(value):NaN;
 }
 function view(feed,now=Date.now()){
  const checked=stamp(feed?.checked_at_utc);
  const items=feed?.items;
  if(feed?.schema!=='official-warnings-v1'||feed.status!=='ok'||!Array.isArray(items)||
     !Number.isFinite(checked)||now-checked>MAX_AGE||checked-now>60000||
     items.some(item=>!item||typeof item.area!=='string'||!item.area.trim()||typeof item.message!=='string'||!item.message.trim())){
   return {status:'stale',local:[],other:[]};
  }
  const local=[],other=[];
  for(const item of items){
   const start=stamp(item.starts_at_utc),end=stamp(item.ends_at_utc);
   const timed=Number.isFinite(start)&&Number.isFinite(end)&&start<end;
   if(timed&&end<=now)continue;
   const status=!timed?'unknown':start>now?'future':'active';
   (localRelevant(item.area)?local:other).push({...item,status,start,end});
  }
  const rank={active:0,future:1,unknown:2};
  const order=(a,b)=>rank[a.status]-rank[b.status]||((a.status==='active'?a.end:a.start)-(b.status==='active'?b.end:b.start))||0;
  local.sort(order);other.sort(order);
  return {status:local[0]?.status||'none',local,other,checked};
 }
 function bannerItem(local,now){
  return local.find(item=>item.status!=='future'||item.start-now<=BANNER_LEAD_MS);
 }
 function messageBody(text){
  return text.replace(/\s*\d{4}-\d{2}-\d{2} [0-2]\d:[0-5]\d\s*[-–—]\s*\d{4}-\d{2}-\d{2} [0-2]\d:[0-5]\d[ .]*$/,'').trim();
 }
 function displayText(item,english){
  const hasEnglish=english&&typeof item.message_en==='string'&&item.message_en.trim();
  const message=hasEnglish?item.message_en:item.message;
  return {area:english&&item.area_en?item.area_en:item.area,message:item.status==='unknown'?message:messageBody(message)||message,lang:hasEnglish?'en':'et'};
 }
 function mount(win){
  const doc=win.document,$=id=>doc.getElementById(id);
  const section=$('official-warnings'),box=$('official-warning-list'),strip=$('live-official-warnings'),badge=$('situation-warning-count');
  if(!section||!box||!strip||!badge)return;
  let feed=null,pending=false,started=false,previous='';
  function node(parent,tag,cls,value){
   const child=doc.createElement(tag);if(cls)child.className=cls;if(value!==undefined)child.textContent=value;
   parent.append(child);return child;
  }
  function render(){
   const english=win.WeatherI18n?.language==='en',l=texts[english?'en':'et'];
   const now=Date.now();
   const next=started?view(feed,now):{status:'loading',local:[],other:[]};
   const first=bannerItem(next.local,now);
   const key=JSON.stringify([english,next.status,next.checked,next.local,next.other,first]);
   if(previous===key)return;
   previous=key;
   section.dataset.situationWarning=next.status;
   const fmt=ts=>new Intl.DateTimeFormat(english?'en-GB':'et-EE',{timeZone:'Europe/Tallinn',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(ts);
   const source=SOURCE+(english?'?lang=en':'');
   $('official-warning-title').textContent=l.panel;
   const map=$('official-warning-link');
   map.href=source;map.textContent=l.source;
   const activeCount=next.local.filter(item=>item.status==='active').length;
   badge.hidden=next.local.length===0;
   badge.textContent=String(next.local.length);
   badge.classList.toggle('is-upcoming',activeCount===0);
   section.classList.toggle('is-local',activeCount>0);
   strip.hidden=true;delete strip.dataset.warningState;strip.replaceChildren();box.replaceChildren();
   function renderCard(parent,item,isOther){
    const value=displayText(item,english);
    const card=node(parent,'article','official-warning-item'+(isOther?' is-other':'')+' warning-'+item.status);
    const head=node(card,'h4','official-warning-area',value.area);
    head.lang=english&&item.area_en?'en':'et';
    node(card,'p','official-warning-status',l[item.status]+(item.status==='unknown'?'':' · '+fmt(item.start)+' – '+fmt(item.end)+' ('+l.eet+')'));
    node(card,'p','official-warning-message',value.message).lang=value.lang;
   }
   const bay=$('bay-warnings');
   if(bay){
    bay.replaceChildren();
    if(next.status==='loading'||next.status==='stale')node(bay,'p','',l[next.status]);
    else{
     const items=next.local.filter(item=>marineRelevant(item.area));
     node(bay,'p','fineprint',l.checked+' '+fmt(next.checked)+' ('+l.eet+').');
     if(!items.length)node(bay,'p','',english?'No matching marine warning in the feed.':'Voos puudub selle mereala hoiatus.');
     items.forEach(item=>renderCard(bay,item,false));
    }
   }
   if(next.status==='loading'||next.status==='stale'){
    node(box,'p','official-warning-status',l[next.status]);
   }else{
    next.local.forEach(item=>renderCard(box,item,false));
    if(next.status==='none')node(box,'p','official-warning-status',l.none+' '+l.noSafety);
    node(box,'p','fineprint',l.checked+' '+fmt(next.checked)+' ('+l.eet+').');
    if(next.other.length){
     const other=node(box,'details','official-warning-other');
     node(other,'summary','',l.other);
     next.other.forEach(item=>renderCard(other,item,true));
    }
   }
   if(first){
    const value=displayText(first,english);
    strip.hidden=false;strip.dataset.warningState=first.status;
    node(strip,'strong','',l.localTitle+' · '+value.area+' · '+l[first.status]+(first.status==='active'?' · '+l.until+' '+fmt(first.end):first.status==='future'?' · '+fmt(first.start):''));
    const excerpt=value.message.length>155?value.message.slice(0,152).trimEnd()+'…':value.message;
    node(strip,'p','official-warning-preview',excerpt).lang=value.lang;
    node(strip,'a','',l.more).href='#situation/warnings';
   }else if(next.status==='stale'){
    strip.hidden=false;strip.dataset.warningState='stale';
    node(strip,'strong','',l.stale);
    const link=node(strip,'a','',l.unknownLink);
    link.href=source;link.target='_blank';link.rel='noopener noreferrer';
   }
   doc.dispatchEvent(new Event('situation-warning-updated'));
  }
  async function load(){
   if(pending)return;
   pending=true;
   const ctrl=new AbortController(),timer=win.setTimeout(()=>ctrl.abort(),10000);
   try{
    if(win.PublicData)feed=await win.PublicData.read('warnings',{signal:ctrl.signal});
    else{
     const response=await win.fetch('./data/warnings.json?v='+Date.now(),{cache:'no-store',credentials:'omit',signal:ctrl.signal});
     if(!response.ok)throw Error('Warning feed HTTP error');
     feed=await response.json();
    }
   }catch(_){feed=null}
   finally{win.clearTimeout(timer);pending=false;started=true;render()}
  }
  doc.addEventListener('weather-language-changed',render);
  doc.addEventListener('public-data-refresh',load);
  win.setInterval(render,30000);
  win.setInterval(()=>{if(!doc.hidden)load()},180000);
  render();load();
 }
 return {view,bannerItem,displayText,mount,MAX_AGE,BANNER_LEAD_MS};
});
