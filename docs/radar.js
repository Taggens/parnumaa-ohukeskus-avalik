(() => {
 const section=document.getElementById('radar');
 const panel=document.getElementById('radar-cards');
 const points={'Pärnu linn':[58.3859,24.4971],'Pärnu rand':[58.3765,24.4845],'Häädemeeste':[58.0825,24.495],'Tõstamaa':[58.3339,23.9921],'Sindi':[58.399,24.655]};
 const clock=s=>new Intl.DateTimeFormat((globalThis.WeatherI18n?.locale||'et-EE'),{timeZone:'Europe/Tallinn',hour12:false,hour:'2-digit',minute:'2-digit'}).format(s*1000);
 let map,layer,data,lastImage,loading=false,lastFetch=0,mapLoading=false,selectedFrame=null;
 const markers=new Map();
 function typeFor(name,outlook,now){
  return globalThis.PrecipStart.precipType(typeof state==='object'?state:null,name,outlook.start??now,outlook.end??now+3600,now);
 }
 function history(){
  const rows=Array.isArray(data?.history)?data.history:[];
  const valid=rows.filter(x=>x&&Number.isFinite(x.frame)&&typeof x.image==='string'&&x.image.length>0);
  if(valid.length)return valid.slice().sort((a,b)=>a.frame-b.frame);
  return Number.isFinite(data?.frame)&&typeof data?.image==='string'?[{frame:data.frame,image:data.image}]:[];
 }
 function renderHistory(){
  const frames=history(),slider=document.getElementById('radar-history');
  if(!frames.length){
   slider.disabled=true;slider.max='0';slider.value='0';
   document.getElementById('radar-history-time').textContent='Kaadrid puuduvad';
   document.getElementById('radar-history-note').textContent='Radari ajalugu ei ole kättesaadav.';
   return;
  }
  let index=frames.findIndex(x=>x.frame===selectedFrame);
  if(index<0){index=frames.length-1;selectedFrame=frames[index].frame;}
  slider.max=String(frames.length-1);slider.value=String(index);slider.disabled=frames.length<2;
  const historical=index!==frames.length-1;
  document.getElementById('radar-history-mode').hidden=!historical;
  document.getElementById('radar-history-mode').textContent=historical?'AJALUGU · '+clock(selectedFrame):'';
  document.getElementById('radar-return-live').hidden=!historical;
  document.getElementById('radar-history-start').textContent=clock(frames[0].frame);
  document.getElementById('radar-history-end').textContent=clock(frames[frames.length-1].frame);
  document.getElementById('radar-history-time').textContent=clock(selectedFrame)+(index===frames.length-1?' · viimane kaader':' · ajalugu');
  document.getElementById('radar-history-note').textContent=frames.length<2
   ?'Ajalugu koguneb automaatselt järgnevate radarikaadritega.'
   :'Sirvi tegelikke KAIA radarikaadreid.'+(historical?' Kõrval olevad prognoosid ja sajuliigisildid käivad praeguse aja kohta.':' Viimane kaader ei ole prognoos.');
 }
 function drawMap(){
  if(!window.L||!section.classList.contains('active'))return;
  if(!map){
   map=L.map('radar-map',{scrollWheelZoom:false}).setView([58.32,24.36],8);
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
  if(lastImage===selected?.frame)return;
  if(layer){layer.remove();layer=null;}
  lastImage=selected?.frame;
  if(selected?.image&&data?.bounds?.length===4){
   const [w,s,e,n]=data.bounds;
   layer=L.imageOverlay('data:image/png;base64,'+selected.image,[[s,w],[n,e]],{opacity:.82}).addTo(map);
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
 function render(){
  const now=Date.now()/1000,f=data?.frame,age=Math.floor((now-f)/60);
  const fresh=Number.isFinite(f)&&now-f>=-120&&now-f<=900;
  document.getElementById('radar-time').textContent=f?'KAIA radarikaader '+clock(f)+' · '+Math.max(0,age)+' min tagasi'+(fresh?'':' · aegunud või kinnitamata'):'Värske radarikaader puudub.';
  renderHistory();
  panel.replaceChildren();
  for(const name of Object.keys(points)){
   const outlook=globalThis.PrecipStart.estimate(data,typeof state==='object'?state:null,name,now);
   const type=typeFor(name,outlook,now);
   const time=s=>new Intl.DateTimeFormat((globalThis.WeatherI18n?.locale||'et-EE'),{timeZone:'Europe/Tallinn',hour12:false,day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}).format(s*1000);
   let value=outlook.kind==='ongoing'?'Sadu võib olla juba alanud':outlook.kind==='no_start'?'Algust järgmise 24 h jooksul ei prognoosita':'Algusaega ei saa praegu hinnata';
   if(outlook.kind==='radar'||outlook.kind==='model')value='Võimalik algus: '+(outlook.start<=now?(outlook.kind==='model'?'praegune tund':'praegusest hetkest'):time(outlook.start))+' – '+time(outlook.end);
   const card=document.createElement('article');card.className='panel';
   const source=outlook.kind==='model'?'Mudel · '+outlook.supporting+'/'+outlook.models+' mudelit'+(outlook.supporting<outlook.models/2?' · vähene kooskõla':''):outlook.source;
   for(const [tag,txt] of [['h3',name],['strong',value],['p',outlook.source?source:'Prognoos puudub']]){const el=document.createElement(tag);if(tag==='p')el.className='radar-source';el.textContent=txt;card.append(el);}
   if(outlook.kind==='model'&&outlook.end-outlook.start>3*3600){const note=document.createElement('p');note.className='radar-source';note.textContent='Mudelite ajastus erineb';card.append(note);}
   if(['radar','model','ongoing'].includes(outlook.kind)){
    const badge=document.createElement('span');badge.className='radar-type';badge.textContent='Sajuliik (mudel): '+type.label;card.append(badge);
   }
   const explanation=document.createElement('details'),summary=document.createElement('summary');summary.textContent='Hinnangu selgitus';explanation.append(summary);
   for(const txt of [outlook.note,outlook.reason||'Värske KAIA radar · kaader '+clock(f)]){const p=document.createElement('p');p.textContent=txt;explanation.append(p);}
   card.append(explanation);
   panel.append(card);
  }
  drawMap();
 }
 async function refresh(){
  if(!section.classList.contains('active')||document.hidden)return;
  activateMap();render();
  if(loading||Date.now()-lastFetch<30000)return;
  loading=true;lastFetch=Date.now();
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),12000);
  try{const r=await fetch('./data/radar.json',{cache:'no-store',credentials:'omit',signal:controller.signal});if(r.ok){const j=await r.json();if(Number.isFinite(j.frame)){
    const followLatest=selectedFrame===null||selectedFrame===data?.frame;
    data=j;
    document.dispatchEvent(new CustomEvent('radar-data-updated',{detail:j}));
    if(followLatest)selectedFrame=j.frame;
   }}}catch{}finally{clearTimeout(timeout);loading=false;render();}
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

