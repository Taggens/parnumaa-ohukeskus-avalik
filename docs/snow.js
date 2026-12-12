(() => {
 'use strict';
 const el=id=>document.getElementById(id), section=el('snow'), form=el('snow-form');
 if(!section||!form)return;
 const DAY=86400000, label=el('snow-state'), formState=el('snow-form-status'), report=el('snow-report'), table=el('snow-table'), selection=el('snow-selected');
 const input=form.elements, send=form.querySelector('button[type="submit"]');
 const zone='Europe/Tallinn', stamps=['et-EE','en-GB'].map(l=>new Intl.DateTimeFormat(l,{timeZone:zone,day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}));
 const clock=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
 const copy={"title":["Lumekaart","Snow map"],"period":["Kogukonna mõõtmised · viimased 24 tundi","Community measurements · last 24 hours"],"notice":["Näidud on kohalike inimeste mõõdetud, mitte ametlikud ilmajaamade andmed.","Readings are submitted by local residents, not by official weather stations."],"map":["Pärnumaa kogukonna lumekaart","Pärnu County community snow map"],"mapHint":["Täpil on lumepaksus sentimeetrites. Täpita piirkonnast pole värsket teadet.","Each marker shows snow depth in centimetres. No marker means there is no recent report for that area."],"recent":["Värsked mõõtmised","Recent measurements"],"placeCol":["Koht","Location"],"measuredCol":["Mõõdetud","Measured"],"report":["Teata kahtlasest näidust","Report a suspicious reading"],"add":["Lisa lumemõõtmine","Add a snow measurement"],"help":["Mõõda tasasel, tallamata kohal, mitte hanges. Ära sisesta koduaadressi ega nime.","Measure on flat, undisturbed ground, not in a drift. Do not enter your name or home address."],"guide":["Mõõda lund lagedal kohal, eemal lumehangedest ja tuisuvaaludest.","Measure in an open area, away from snowbanks and drifts."],"guideLink":["Ilmateenistuse mõõtmisjuhis ↗","Estonian Weather Service measurement guide (in Estonian) ↗"],"area":["Piirkond","Area"],"choose":["Vali piirkond","Select an area"],"depth":["Lumepaksus (cm)","Snow depth (cm)"],"time":["Mõõtmisaeg (Eesti aeg)","Measurement time (Estonian time)"],"honey":["Jäta tühjaks","Leave blank"],"submit":["Saada mõõtmine","Submit measurement"],"loading":["Laadin mõõtmisi…","Loading measurements…"],"offline":["Mõõtmisi ei saa praegu laadida.","Measurements could not be loaded."],"draft":["Lumekaart on ettevalmistamisel. Mõõtmiste saatmine pole veel avatud.","The snow map is being set up. Submissions are not open yet."],"empty":["Värskeid mõõtmisi veel pole.","No recent measurements yet."],"today":["Täna","Today"],"measured":["mõõdetud","measured"],"mapError":["Aluskaart ei laadinud. Vaata mõõtmisi tabelist.","The base map could not be loaded. See the table for measurements."],"notOpen":["Mõõtmiste saatmine ei ole veel avatud.","Submissions are not open yet."],"badTime":["Vali viimase 24 tunni mõõtmisaeg Eesti aja järgi. Tuleviku aega ei saa sisestada.","Choose a measurement time within the past 24 hours, in Estonian time. Future times are not accepted."],"sending":["Saadan mõõtmist…","Submitting measurement…"],"saved":["Mõõtmine salvestatud.","Measurement saved."],"invalid":["Kontrolli piirkonda, lumepaksust ja mõõtmisaega.","Check the area, snow depth and measurement time."],"busy":["Vorm on hetkel hõivatud. Proovi mõne hetke pärast.","The form is busy. Please try again shortly."],"rate":["Siit on tulnud mitu teadet järjest. Proovi mõne minuti pärast.","Too many reports were submitted in quick succession. Try again in a few minutes."],"unavailable":["Salvestamine ei õnnestunud. Proovi hiljem uuesti.","Your measurement could not be saved. Please try again later."],"flagged":["Teade saadetud.","Report sent."],"flagError":["Teatamine ei õnnestunud.","The report could not be sent."],"zoomIn":["Suurenda","Zoom in"],"zoomOut":["Vähenda","Zoom out"]};
 const isEnglish=()=>globalThis.WeatherI18n?.language==='en';
 const t=key=>copy[key][isEnglish()?1:0];
 globalThis.WeatherI18n?.add([['Lumekaart',...copy.title]]);
 let places={}, endpoint, rows=[], activeID, map, pins, loadMap, lastLoad=null, pending=false, revision=0, preparation, configured=false, busy=false, state='loading', renderKey=null, formMessage='', reportMessage='', mapFailed=false;
 // Display groups only; the place IDs and coordinates sent to the map and service are unchanged.
 const placeGroups=[
  [["Pärnu linn","Pärnu city"],"kesklinn papiniidu raama raekyla rannarajoon vana-parnu ulejoe"],
  [["Audru osavald","Audru district"],"audru lavassaare lindi"],
  [["Paikuse osavald","Paikuse district"],"paikuse seljametsa"],
  [["Tõstamaa osavald","Tõstamaa district"],"tostamaa pootsi"],
  [["Häädemeeste vald","Häädemeeste municipality"],"haademeeste ikla kabli reiu soometsa uulu"],
  [["Kihnu vald","Kihnu municipality"],"kihnu"],
  [["Lääneranna vald","Lääneranna municipality"],"koonga lihula virtsu"],
  [["Põhja-Pärnumaa vald","Põhja-Pärnumaa municipality"],"parnu-jaagupi tootsi vandra"],
  [["Saarde vald","Saarde municipality"],"kilingi-nomme"],
  [["Tori vald","Tori municipality"],"are sauga sindi tori"]
 ];
 const groupByPlace=new Map(placeGroups.flatMap(([labels,ids],i)=>ids.split(' ').map(id=>[id,i])));
 const otherPlaces=['Muud piirkonnad','Other areas'];
 const placeGroupNodes=[];
 function renderPlaceOptions(list){
  const buckets=placeGroups.map(()=>[]).concat([[]]);
  for(const [id,p] of Object.entries(list).sort((a,b)=>a[1][0].localeCompare(b[1][0],'et'))){
   const group=groupByPlace.get(id)??placeGroups.length;
   const option=document.createElement('option');
   option.value=id;
   option.textContent=group===0?p[0].replace(/, Pärnu$/,''):p[0];
   buckets[group].push(option);
  }
  for(const [i,options] of buckets.entries()){
   if(!options.length)continue;
   const group=document.createElement('optgroup'), labels=placeGroups[i]?.[0]??otherPlaces;
   group.label=labels[isEnglish()?1:0];
   group.append(...options);
   placeGroupNodes.push([group,labels]);
   input.place.append(group);
  }
 }
 const assets='https://unpkg.com/leaflet@1.9.4/dist/leaflet';
 const timeLocal=t=>{
  const parts=Object.fromEntries(clock.formatToParts(t).map(p=>[p.type,p.value]));
  return parts.year+'-'+parts.month+'-'+parts.day+'T'+parts.hour+':'+parts.minute;
 };
 function toTallinn(s){
  if(!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(s)) return NaN;
  const utc=Date.parse(s+'Z'), candidates=[2,3].map(h=>utc-h*3600000).filter(t=>Number.isFinite(t)&&timeLocal(t)===s);
  return candidates.length===1 ? candidates[0] : NaN;
 }
 function fmt(ms){
  const n=Date.now(), day=timeLocal(ms).slice(0,10), current=timeLocal(n).slice(0,10);
  return day===current ? t('today')+' '+timeLocal(ms).slice(11) : stamps[isEnglish()?1:0].format(ms);
 }
 async function api(url, body){
  const ctrl=new AbortController(), timeout=setTimeout(()=>ctrl.abort(),10000);
  try {
   const options={cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',signal:ctrl.signal};
   if(body){options.method='POST';options.headers={'Content-Type':'text/plain;charset=UTF-8'};options.body=JSON.stringify(body);}
   const rsp=await fetch(url,options);
   if(!rsp.ok)throw Error('unavailable');
   return await rsp.json();
  } finally {clearTimeout(timeout);}
 }
 function latest(){
  const now=Date.now(), p=new Set();
  return rows.filter(r=>r&&Object.hasOwn(places,r.place)&&/^[a-f0-9-]{36}$/.test(r.id)&&Number.isInteger(r.cm)&&r.cm>=0&&r.cm<=150&&Number.isInteger(r.measured)&&r.measured>now-DAY&&r.measured<=now)
   .sort((a,b)=>b.measured-a.measured).filter(r=>!p.has(r.place)&&p.add(r.place));
 }
 function detail(r){return places[r.place][0]+' · '+r.cm+' cm · '+t('measured')+' '+fmt(r.measured);}
 function select(r,skipPopup){
  if(activeID!==r.id)reportMessage='';activeID=r.id;selection.textContent=detail(r)+(reportMessage?' · '+t(reportMessage):'');report.hidden=!endpoint;
  pins?.eachLayer(m=>m.getElement()?.classList.toggle('snow-active',m.snowID===activeID));
  if(!skipPopup) pins?.eachLayer(m=>{if(m.snowID===activeID)m.openTooltip();});
 }
 function setFormMessage(key){formMessage=key;formState.textContent=key?t(key):'';}
 function localize(){
  for(const [group,labels] of placeGroupNodes)group.label=labels[isEnglish()?1:0];
  for(const node of section.querySelectorAll?.('[data-snow-text]')??[])node.textContent=t(node.dataset.snowText);
  for(const node of section.querySelectorAll?.('[data-snow-label]')??[])node.setAttribute('aria-label',t(node.dataset.snowLabel));
  if(mapFailed)el('snow-map').textContent=t('mapError');
  for(const [suffix,key] of [['in','zoomIn'],['out','zoomOut']]){
   const button=el('snow-map').querySelector?.('.leaflet-control-zoom-'+suffix);
   if(button){button.title=t(key);button.setAttribute('aria-label',t(key));}
  }
  setFormMessage(formMessage);
  render();
 }
 function render(){
  const shown=latest(), key=JSON.stringify([shown.map(r=>[r.id,r.place,r.cm,r.measured]),!!map,state,isEnglish(),timeLocal(Date.now()).slice(0,10)]);
  if(key===renderKey)return;renderKey=key;
  label.textContent=state==='loading'?t('loading'):state==='offline'?t('offline'):state==='draft'?t('draft'):shown.length?'':t('empty');
  table.hidden=!shown.length;table.tBodies[0].replaceChildren();pins?.clearLayers();
  if(!shown.some(r=>r.id===activeID)){activeID=null;reportMessage='';selection.textContent='';report.hidden=true;}
  for(const r of shown){
   const tr=table.tBodies[0].insertRow(), button=document.createElement('button');
   button.type='button';button.textContent=places[r.place][0];button.onclick=()=>select(r);
   tr.insertCell().append(button);tr.insertCell().textContent=r.cm;tr.insertCell().textContent=fmt(r.measured);
   if(!pins)continue;
   const node=document.createElement('span');node.textContent=String(r.cm);
   const name=detail(r),tip=document.createElement('span');tip.textContent=name;
   const marker=L.marker(places[r.place].slice(1),{icon:L.divIcon({className:'snow-marker',html:node,iconSize:[33,33],iconAnchor:[16,16]}),title:name}).bindTooltip(tip,{direction:'top',offset:[0,-13]}).addTo(pins);
   marker.snowID=r.id;marker.getElement()?.setAttribute('aria-label',name);
   marker.on('click',()=>select(r,false));marker.on('keydown',e=>{if(e.originalEvent?.key==='Enter'||e.originalEvent?.key===' '){e.originalEvent.preventDefault();select(r,false);}});
   if(r.id===activeID) select(r,true);
  }
 }
 function initMap(){
  if(map){map.invalidateSize();return;}
  if(!window.L){
   if(loadMap)return;
   const css=document.createElement('link'),js=document.createElement('script');
   css.rel='stylesheet';css.href=assets+'.css';js.src=assets+'.js';
   loadMap=js;js.onload=()=>{if(section.classList.contains('active'))initMap();};
   js.onerror=()=>{loadMap=null;mapFailed=true;el('snow-map').textContent=t('mapError');};
   document.head.append(css,js);return;
  }
  mapFailed=false;el('snow-map').textContent='';
  map=L.map('snow-map',{scrollWheelZoom:false,zoomSnap:.25}).fitBounds([[57.88,23.48],[58.76,25.15]],{padding:[12,12]});
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{attribution:'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'}).addTo(map);
  pins=L.layerGroup().addTo(map);localize();
 }
 async function update(force=false){
  if(!section.classList.contains('active')||document.hidden)return;
  initMap();
  const now=Date.now(), interval=state==='offline'?15000:45000;
  if(!force&&(pending||busy||lastLoad!==null&&now-lastLoad<interval)){render();return;}
  if(configured&&!endpoint){render();return;}
  const token=++revision;
  lastLoad=now;pending=true;
  const refresh=el('refresh');
  refresh.setAttribute('aria-busy','true');
  try{
   await prepare();
   if(token!==revision)return;
   if(!endpoint){state='draft';return;}
   const j=await api(endpoint+'?t='+now+'-'+token);
   if(token!==revision)return;
   if(j?.schema!=='community-snow-v1'||j.ok!==true||!Array.isArray(j.rows))throw Error('unavailable');
   rows=j.rows.slice(0,250);state='ready';
  }catch{if(token===revision)state='offline';}
  finally{
   if(token===revision){
    pending=false;refresh.removeAttribute('aria-busy');render();
   }
  }
 }
 function prepare(){
  if(!preparation){
   preparation=Promise.all([api('./snow-places.json'),api('./snow-config.json')]).then(([list,config])=>{
    if(!list||typeof list!=='object'||Array.isArray(list)||!config||typeof config!=='object')throw Error('unavailable');
    places=list;
    renderPlaceOptions(list);
    endpoint=/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(config.endpoint||'')?config.endpoint:null;
    configured=true;send.disabled=!endpoint;
    if(!endpoint)setFormMessage('notOpen');
   }).catch(error=>{preparation=null;throw error;});
  }
  return preparation;
 }
 el('refresh').addEventListener('click',()=>update(true));
 el('snow-add').addEventListener('toggle',event=>{if(event.target.open && !input.measured.value)input.measured.value=timeLocal(Date.now());});
 form.addEventListener('submit',async e=>{
  e.preventDefault();if(!endpoint||busy||!form.reportValidity())return;
  const measured=toTallinn(input.measured.value),now=Date.now();
  if(!Number.isFinite(measured)||measured>now||measured<=now-DAY){
   setFormMessage('badTime');return;
  }
  busy=true;send.disabled=true;setFormMessage('sending');
  try{
   const j=await api(endpoint,{action:'submit',place:input.place.value,cm:input.cm.valueAsNumber,measured,website:input.website.value});
   if(!j?.ok)throw Error(j?.error);
   setFormMessage('saved');input.cm.value='';await update(true);
  }catch(e){setFormMessage(['invalid','busy','rate','unavailable'].includes(e.message)?e.message:'unavailable');}
  finally{busy=false;send.disabled=false;}
 });
 report.onclick=async()=>{
  if(!endpoint||!activeID||report.disabled)return;
  const id=activeID;report.disabled=true;
  try{
   const j=await api(endpoint,{action:'report',id});if(!j?.ok)throw Error(j?.error);
   if(activeID===id){reportMessage='flagged';selection.textContent+=' · '+t(reportMessage);}
  }catch{if(activeID===id){reportMessage='flagError';selection.textContent+=' · '+t(reportMessage);}}
  finally{report.disabled=false;}
 };
 new MutationObserver(()=>update()).observe(section,{attributeFilter:['class']});
 document.addEventListener('visibilitychange',()=>update());
 document.addEventListener('weather-language-changed',localize);
 setInterval(()=>{if(section.classList.contains('active')){render();update();}},10000);
 send.disabled=true;
 update();
})();
