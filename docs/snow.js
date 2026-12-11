(() => {
 'use strict';
 const el=id=>document.getElementById(id), section=el('snow'), form=el('snow-form');
 if(!section||!form)return;
 const DAY=86400000, label=el('snow-state'), formState=el('snow-form-status'), report=el('snow-report'), table=el('snow-table'), selection=el('snow-selected');
 const input=form.elements, send=form.querySelector('button[type="submit"]');
 const zone='Europe/Tallinn', stamp=new Intl.DateTimeFormat('et-EE',{timeZone:zone,day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});
 const clock=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
 const errorText={
  invalid:'Kontrolli piirkonda, lumepaksust ja mõõtmisaega.',busy:'Vorm on hetkel hõivatud. Proovi mõne hetke pärast.',rate:'Siit on tulnud mitu teadet järjest. Proovi mõne minuti pärast.',unavailable:'Salvestamine ei õnnestunud. Proovi hiljem uuesti.'
 };
 let places={}, endpoint, rows=[], activeID, map, pins, loadMap, lastLoad=null, pending=false, revision=0, preparation, configured=false, busy=false, state='loading', renderKey=null;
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
  return day===current ? 'Täna '+timeLocal(ms).slice(11) : stamp.format(ms);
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
 function detail(r){return places[r.place][0]+' · '+r.cm+' cm · mõõdetud '+fmt(r.measured);}
 function select(r,skipPopup){
  activeID=r.id;selection.textContent=detail(r);report.hidden=!endpoint;
  pins?.eachLayer(m=>m.getElement()?.classList.toggle('snow-active',m.snowID===activeID));
  if(!skipPopup) pins?.eachLayer(m=>{if(m.snowID===activeID)m.openTooltip();});
 }
 function render(){
  const shown=latest(), key=JSON.stringify([shown.map(r=>[r.id,r.place,r.cm,r.measured]),!!map,state,timeLocal(Date.now()).slice(0,10)]);
  if(key===renderKey)return;renderKey=key;
  label.textContent=state==='loading'?'Laadin mõõtmisi…':state==='offline'?'Mõõtmisi ei saa praegu laadida.':state==='draft'?'Lumekaart on ettevalmistamisel. Mõõtmiste saatmine pole veel avatud.':shown.length?'':'Värskeid mõõtmisi veel pole.';
  table.hidden=!shown.length;table.tBodies[0].replaceChildren();pins?.clearLayers();
  if(!shown.some(r=>r.id===activeID)){activeID=null;selection.textContent='';report.hidden=true;}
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
   js.onerror=()=>{loadMap=null;el('snow-map').textContent='Aluskaart ei laadinud. Vaata mõõtmisi tabelist.';};
   document.head.append(css,js);return;
  }
  el('snow-map').textContent='';
  map=L.map('snow-map',{scrollWheelZoom:false,zoomSnap:.25}).fitBounds([[57.88,23.48],[58.76,25.15]],{padding:[12,12]});
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{attribution:'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'}).addTo(map);
  pins=L.layerGroup().addTo(map);render();
 }
 async function update(force=false){
  if(!section.classList.contains('active')||document.hidden)return;
  initMap();
  const now=Date.now(), interval=state==='offline'?15000:45000;
  if(!force&&(pending||busy||lastLoad!==null&&now-lastLoad<interval)){render();return;}
  if(configured&&!endpoint){render();return;}
  const token=++revision;
  lastLoad=now;pending=true;
  const refresh=el('snow-refresh');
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
    const options=Object.entries(list).sort((a,b)=>a[1][0].localeCompare(b[1][0],'et')).map(([id,p])=>{
     const option=document.createElement('option');option.value=id;option.textContent=p[0];return option;
    });
    places=list;
    input.place.append(...options);
    endpoint=/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(config.endpoint||'')?config.endpoint:null;
    configured=true;send.disabled=!endpoint;
    if(!endpoint)formState.textContent='Mõõtmiste saatmine ei ole veel avatud.';
   }).catch(error=>{preparation=null;throw error;});
  }
  return preparation;
 }
 el('snow-refresh').addEventListener('click',()=>update(true));
 el('snow-add').addEventListener('toggle',event=>{if(event.target.open && !input.measured.value)input.measured.value=timeLocal(Date.now());});
 form.addEventListener('submit',async e=>{
  e.preventDefault();if(!endpoint||busy||!form.reportValidity())return;
  const measured=toTallinn(input.measured.value),now=Date.now();
  if(!Number.isFinite(measured)||measured>now||measured<=now-DAY){
   formState.textContent='Vali viimase 24 tunni mõõtmisaeg Eesti aja järgi. Tuleviku aega ei saa sisestada.';return;
  }
  busy=true;send.disabled=true;formState.textContent='Saadan mõõtmist…';
  try{
   const j=await api(endpoint,{action:'submit',place:input.place.value,cm:input.cm.valueAsNumber,measured,website:input.website.value});
   if(!j?.ok)throw Error(j?.error);
   formState.textContent='Mõõtmine salvestatud.';input.cm.value='';await update(true);
  }catch(e){formState.textContent=errorText[e.message]||'Salvestamine ei õnnestunud. Proovi hiljem uuesti.';}
  finally{busy=false;send.disabled=false;}
 });
 report.onclick=async()=>{
  if(!endpoint||!activeID||report.disabled)return;
  const id=activeID;report.disabled=true;
  try{
   const j=await api(endpoint,{action:'report',id});if(!j?.ok)throw Error(j?.error);
   if(activeID===id)selection.textContent+=' · Teade saadetud.';
  }catch{if(activeID===id)selection.textContent+=' · Teatamine ei õnnestunud.';}
  finally{report.disabled=false;}
 };
 new MutationObserver(()=>update()).observe(section,{attributeFilter:['class']});
 document.addEventListener('visibilitychange',()=>update());
 setInterval(()=>{if(section.classList.contains('active')){render();update();}},10000);
 send.disabled=true;
 update();
})();
