(() => {
 const section=document.getElementById('radar');
 const panel=document.getElementById('radar-cards');
 const points={'Pärnu linn':[58.3859,24.4971],'Pärnu rand':[58.3765,24.4845],'Häädemeeste':[58.0825,24.495],'Tõstamaa':[58.3339,23.9921],'Sindi':[58.399,24.655]};
 const clock=s=>new Intl.DateTimeFormat((globalThis.WeatherI18n?.locale||'et-EE'),{timeZone:'Europe/Tallinn',hour12:false,hour:'2-digit',minute:'2-digit'}).format(s*1000);
 let map,layer,extent,data,lastImage,loading=false,lastFetch=0,mapLoading=false,selectedFrame=null;
 const markers=new Map();
 const cards=new Map();
 function typeFor(name,outlook,now){
  return globalThis.PrecipStart.precipType(typeof state==='object'?state:null,name,outlook.start??now,outlook.end??now+3600,now);
 }
 function history(){
  const rows=Array.isArray(data?.history)?data.history:[];
  const valid=rows.filter(x=>x&&Number.isFinite(x.frame)&&typeof x.image==='string'&&x.image.length>0);
  if(valid.length)return valid.slice().sort((a,b)=>a.frame-b.frame);
  return Number.isFinite(data?.frame)&&typeof data?.image==='string'?[{frame:data.frame,image:data.image}]:[];
 }
 function freshNoEcho(name,now){
  const age=now-data?.frame;
  if(!Number.isFinite(age)||age < -120||age>900||!Array.isArray(data?.observations))return false;
  const rows=data.observations.filter(x=>x?.name===name);
  return rows.length===1&&rows[0].echo_detected===false&&Number.isInteger(rows[0].echo_pixels)&&rows[0].echo_pixels>=0&&rows[0].echo_pixels<7&&
   !(Array.isArray(data.targets)&&data.targets.some(x=>x?.name===name&&x.status==='radarikaja kohal'));
 }
 function renderMapArrival(historical,now=Date.now()/1000){
  const note=document.getElementById('radar-echo-note'),en=globalThis.WeatherI18n?.language==='en';
  if(note){
   const show=!historical&&Object.keys(points).every(name=>freshNoEcho(name,now));
   note.hidden=!show;
   if(show)note.textContent=en?'No precipitation echo was detected at the five monitored locations. Very light precipitation may not appear on radar.':'Viies seirepunktis ei tuvastatud sajukaja. Väga nõrk sadu ei pruugi radarikajana nähtav olla.';
  }
  const element=document.getElementById('radar-parnu-arrival');
  if(!element)return;
  const frame=data?.frame;
  const title=en?'Pärnu city · ':'Pärnu linn · ';
  let line;
  if(historical)line=en?'Viewing an older frame; return to the latest for arrival info.':'Vaatad varasemat kaadrit. Saabumisinfo jaoks naase viimasele kaadrile.';
  else if(!Number.isFinite(frame)||now-frame< -120||now-frame>900)line=en?'A fresh frame is needed for an arrival estimate.':'Saabumisaja hindamiseks on vaja värsket kaadrit.';
  else{
   const outlook=globalThis.PrecipStart.estimate(data,typeof state==='object'?state:null,'Pärnu linn',now);
   if(outlook.kind==='ongoing')line=en?'Radar echo nearby; precipitation may have started.':'Radaril on sajukaja lähedal, sadu võib olla alanud.';
   else if(outlook.kind==='radar'&&Number.isFinite(outlook.start)&&Number.isFinite(outlook.end)&&outlook.end>now)
    line=(en?'Possible arrival ': 'Võimalik saabumine ')+(outlook.start<=now?(en?'from now':'praegusest hetkest'):clock(outlook.start))+'–'+clock(outlook.end)+' '+(en?'(radar estimate)':'(radarihinnang)');
   else line=en?'Radar cannot estimate an arrival time.':'Radarist ei saa praegu saabumisaega hinnata.';
  }
  if(element.textContent!==title+line)element.textContent=title+line;
 }
 function renderHistory(){
  const frames=history(),slider=document.getElementById('radar-history');
  if(!frames.length){
   renderMapArrival(false);
   slider.disabled=true;slider.max='0';slider.value='0';
   slider.setAttribute('aria-valuetext',globalThis.WeatherI18n?.translate?.('Kaadrid puuduvad')??'Kaadrid puuduvad');
   document.getElementById('radar-history-time').textContent='Kaadrid puuduvad';
   document.getElementById('radar-history-note').textContent='Radari ajalugu ei ole kättesaadav.';
   return;
  }
  let index=frames.findIndex(x=>x.frame===selectedFrame);
  if(index<0){index=frames.length-1;selectedFrame=frames[index].frame;}
  slider.max=String(frames.length-1);slider.value=String(index);slider.disabled=frames.length<2;
  const historical=index!==frames.length-1;
  renderMapArrival(historical);
  document.getElementById('radar-history-mode').hidden=!historical;
  document.getElementById('radar-history-mode').textContent=historical?'AJALUGU · '+clock(selectedFrame):'';
  document.getElementById('radar-return-live').hidden=!historical;
  document.getElementById('radar-history-start').textContent=clock(frames[0].frame);
  document.getElementById('radar-history-end').textContent=clock(frames[frames.length-1].frame);
  const frameLabel=clock(selectedFrame)+(index===frames.length-1?' · viimane kaader':' · ajalugu');
  document.getElementById('radar-history-time').textContent=frameLabel;
  slider.setAttribute('aria-valuetext',globalThis.WeatherI18n?.translate?.(frameLabel)??frameLabel);
  document.getElementById('radar-history-note').textContent=frames.length<2
   ?'Ajalugu koguneb automaatselt järgnevate radarikaadritega.'
   :'Sirvi tegelikke KAIA radarikaadreid.'+(historical?' Kõrval olevad prognoosid ja sajuliigisildid käivad praeguse aja kohta.':' Viimane kaader ei ole prognoos.');
 }
 function drawMap(){
  if(!window.L||!section.classList.contains('active'))return;
  if(!map){
   map=L.map('radar-map',{scrollWheelZoom:false,zoomSnap:.25})
    .fitBounds([[57.45,21.65],[59.85,28.25]],{padding:[12,12]});
   const updateLabelZoom=()=>document.getElementById('radar-map').classList.toggle('radar-local-zoom',map.getZoom()>=8);
   map.on('zoomend',updateLabelZoom);updateLabelZoom();
   L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{attribution:'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'}).addTo(map);
   for(const [name,pos] of Object.entries(points)){
    const marker=L.circleMarker(pos,{radius:5,color:'#173957',fillColor:'#fff',fillOpacity:1}).bindTooltip(document.createElement('span'),{permanent:name!=='Pärnu rand',direction:name==='Sindi'?'right':name==='Pärnu linn'?'bottom':name==='Tõstamaa'?'left':'top',className:'radar-place-label'}).addTo(map);
    markers.set(name,marker);
   }
  }
  map.invalidateSize();
  const now=Date.now()/1000;
  for(const [name,marker] of markers){
   const outlook=globalThis.PrecipStart.estimate(data,typeof state==='object'?state:null,name,now),type=typeFor(name,outlook,now),label=document.createElement('span');
   const title=document.createElement('b'),kind=document.createElement('small');title.textContent=name;kind.textContent=outlook.kind==='no_start'?'Saju algust ei leitud':type.label+' (mudel)';label.append(title,document.createElement('br'),kind);marker.setTooltipContent(label);
  }
  const frames=history(),selected=frames.find(x=>x.frame===selectedFrame)||frames[frames.length-1];
  const bounds=selected?.bounds??data?.bounds;
  const hasBounds=Array.isArray(bounds)&&bounds.length===4&&bounds.every(Number.isFinite)&&bounds[0]<bounds[2]&&bounds[1]<bounds[3];
  const legacy=hasBounds&&(bounds[0]>21.65||bounds[2]<28.25||bounds[1]>57.45||bounds[3]<59.85);
  const detail=document.getElementById('radar-layer-note'),en=globalThis.WeatherI18n?.language==='en';
  if(detail){
   detail.hidden=!hasBounds||!selected?.image;
   const note=legacy
    ?(en?'Local frame: there are no radar data outside the dashed line.':'Kohalik kaader: katkendjoonest väljaspool radaripilti ei ole.')
    :(en?'Hatched areas and areas outside the radar image have no data.':'Viirutatud alal ja radaripildist väljaspool andmeid pole.');
   if(detail.textContent!==note)detail.textContent=note;
  }
  const imageKey=selected?.image&&hasBounds?selected.frame+':'+bounds.join(',')+':'+selected.image.length:null;
  if(lastImage===imageKey)return;
  if(layer){layer.remove();layer=null;}
  if(extent){extent.remove();extent=null;}
  lastImage=imageKey;
  if(imageKey){
   const [w,s,e,n]=bounds,rectangle=[[s,w],[n,e]];
   layer=L.imageOverlay('data:image/png;base64,'+selected.image,rectangle,{opacity:.82}).addTo(map);
   if(legacy)extent=L.rectangle(rectangle,{color:'#314e68',weight:2,fill:false,opacity:.8,dashArray:'6 5',interactive:false}).addTo(map);
  }
 }
 function activateMap(){
  if(window.L){drawMap();return;}
  if(mapLoading)return;
  mapLoading=true;
  const css=document.createElement('link');css.rel='stylesheet';css.href='https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';document.head.append(css);
  const js=document.createElement('script');js.src='https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';js.onload=drawMap;
  js.onerror=()=>{mapLoading=false;document.getElementById('radar-map').textContent='Aluskaardi laadimine ebaõnnestus.';};document.head.append(js);
 }
 function cardFor(name){
  if(cards.has(name))return cards.get(name);
  const card=document.createElement('article');card.className='panel';
  const title=document.createElement('h3'),value=document.createElement('strong'),source=document.createElement('p'),note=document.createElement('p'),badge=document.createElement('span');
  title.textContent=name;source.className=note.className='radar-source';badge.className='radar-type';
  const explanation=document.createElement('details'),summary=document.createElement('summary'),detailNote=document.createElement('p'),reason=document.createElement('p');
  summary.textContent='Hinnangu selgitus';explanation.append(summary,detailNote,reason);
  card.append(title,value,source,explanation);
  const view={card,value,source,note,badge,explanation,detailNote,reason};
  cards.set(name,view);panel.append(card);
  return view;
 }
 function render(){
  const now=Date.now()/1000,f=data?.frame,age=Math.floor((now-f)/60);
  // KAIA frames, the updater and GitHub Pages deployment each add a little
  // latency. Twenty minutes avoids a false stale warning at the 15-minute
  // boundary while still making a real interruption visible promptly.
  const fresh=Number.isFinite(f)&&now-f>=-120&&now-f<=1200;
  const delayed=fresh&&now-f>900;
  const radarTime=document.getElementById('radar-time');
  radarTime.setAttribute('style',!f?'':'color:'+(!fresh?'#ff9b94':delayed?'#ffd18e':'#8de6da'));
  radarTime.textContent=f?'KAIA radarikaader '+clock(f)+' · '+Math.max(0,age)+' min tagasi'+(!fresh?' · aegunud või kinnitamata':delayed?' · viivitusega':''):loading?'Radarikaadri laadimine…':'Värske radarikaader puudub.';
  renderHistory();
  for(const name of Object.keys(points)){
   const outlook=globalThis.PrecipStart.estimate(data,typeof state==='object'?state:null,name,now);
   const type=typeFor(name,outlook,now);
   const time=s=>new Intl.DateTimeFormat((globalThis.WeatherI18n?.locale||'et-EE'),{timeZone:'Europe/Tallinn',hour12:false,day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}).format(s*1000);
   let value=outlook.kind==='ongoing'?'Sadu võib olla juba alanud':outlook.kind==='no_start'?'Algust järgmise 24 h jooksul ei prognoosita':'Algusaega ei saa praegu hinnata';
   if(outlook.kind==='radar'||outlook.kind==='model')value='Võimalik algus: '+(outlook.start<=now?(outlook.kind==='model'?'praegune tund':'praegusest hetkest'):time(outlook.start))+' – '+time(outlook.end);
   // Retain the details and summary nodes so an automatic refresh preserves
   // the reader's open explanation and keyboard focus.
   const view=cardFor(name);
   const source=outlook.kind==='model'?'Mudel · '+outlook.supporting+'/'+outlook.models+' mudeliperet'+(outlook.supporting===1?' · ainult üks toetav pere':outlook.supporting<=outlook.models/2||outlook.mixed?' · vähene kooskõla':''):outlook.source;
   const differing=outlook.kind==='model'&&outlook.end-outlook.start>3*3600,hasType=['radar','model','ongoing'].includes(outlook.kind);
   if(differing){if(!view.note.parentNode)view.card.insertBefore(view.note,view.badge.parentNode?view.badge:view.explanation);}else view.note.remove();
   if(hasType){if(!view.badge.parentNode)view.card.insertBefore(view.badge,view.explanation);}else view.badge.remove();
   const quiet=freshNoEcho(name,now)&&data?.motion!==true;
   const cause=quiet?(globalThis.WeatherI18n?.language==='en'?'No precipitation echo was detected near this location.':'Selle seirepunkti ümbruses ei tuvastatud sajukaja.'):(outlook.reason||'Värske KAIA radar · kaader '+clock(f));
   for(const [el,txt] of [[view.value,value],[view.source,outlook.source?source:'Prognoos puudub'],[view.note,differing?'Mudelite ajastus erineb':''],[view.badge,hasType?'Sajuliik (mudel): '+type.label:''],[view.detailNote,outlook.note],[view.reason,cause]]){
    if(el.textContent!==txt)el.textContent=txt;
   }
  }
  drawMap();
 }
 async function refresh(){
  if(!section.classList.contains('active')||document.hidden)return;
  activateMap();
  if(loading||Date.now()-lastFetch<30000){render();return;}
  loading=true;lastFetch=Date.now();
  render();
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),12000);
  try{const j=await PublicData.read('radar',{signal:controller.signal});if(!data||j.frame>=data.frame){
    const followLatest=selectedFrame===null||selectedFrame===data?.frame;
    data=j;
    document.dispatchEvent(new CustomEvent('radar-data-updated',{detail:j}));
    if(followLatest)selectedFrame=j.frame;
   }}catch{}finally{clearTimeout(timeout);loading=false;render();}
 }
 document.getElementById('radar-history').addEventListener('input',event=>{
  const frames=history(),index=Number(event.target.value);
  if(!frames[index])return;
  selectedFrame=frames[index].frame;
  renderHistory();drawMap();
 });
 new MutationObserver(refresh).observe(section,{attributes:true,attributeFilter:['class']});
 document.getElementById('radar-return-live').addEventListener('click',()=>{const frames=history();selectedFrame=frames.at(-1)?.frame??null;render();});
 document.addEventListener('weather-data-updated',()=>{if(section.classList.contains('active'))render();});
 document.addEventListener('weather-language-changed',()=>{if(section.classList.contains('active'))render();});
 document.addEventListener('visibilitychange',refresh);
 document.getElementById('refresh').addEventListener('click',()=>{lastFetch=0;refresh();});
 setInterval(refresh,30000);refresh();
})();

