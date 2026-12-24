/* OPERA CIRRUS is a labelled, optional maximum-reflectivity view.
   It must never enter V4.radar, KAIA history, arrival estimates or warnings. */
(function(root){
  'use strict';
  const AGE=900, BOUNDS=[20.8,57.3,28.7,60.05];
  const colors=['#7a88ac','#62a8e0','#397dd6','#1aa68b','#f2cb4b','#f2853d','#de3e6b'];
  function primaryFrame(kaia){
    return Number.isInteger(kaia?.frame)&&typeof kaia.image==='string'&&kaia.image.length>0 ? kaia.frame:null;
  }
  function delayed(kaia,now){
    const f=primaryFrame(kaia);
    return f===null || f>now || now-f>AGE;
  }
  function valid(p){
    return p?.schema===1 && p.source==='OPERA CIRRUS' && p.quantity==='DBZH' && p.product==='MAX' && p.unit==='dBZ' &&
      Number.isInteger(p.frame)&&p.frame%300===0&&Number.isInteger(p.window_start)&&p.frame-p.window_start>=540&&p.frame-p.window_start<=600 &&
      Number.isInteger(p.last_modified)&&p.last_modified>=p.frame &&
      Array.isArray(p.bounds)&&p.bounds.length===4&&p.bounds.every((v,i)=>v===BOUNDS[i]) &&
      typeof p.coverage_pct==='number'&&Number.isFinite(p.coverage_pct)&&p.coverage_pct>=95&&p.coverage_pct<=100 &&
      (p.quality_median===null||typeof p.quality_median==='number'&&Number.isFinite(p.quality_median)&&p.quality_median>=0&&p.quality_median<=1) &&
      typeof p.image==='string'&&p.image.length<=2_000_000&&/^iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/.test(p.image);
  }
  function visible(p,kaia,now){
    if(!valid(p)||!delayed(kaia,now)||p.frame>now||now-p.frame>AGE||p.last_modified>now+60)return false;
    const f=primaryFrame(kaia);
    return f===null||f>now||p.frame>f;
  }
  if(typeof module==='object'&&module.exports){module.exports={valid,visible,delayed,primaryFrame};return;}
  if(typeof document==='undefined')return;
  const section=document.getElementById('radar');
  const layout=section?.querySelector('.radar-layout');
  const base=document.querySelector('#radar-map-fallback svg');
  if(!section||!layout||!base)return;

  const panel=document.createElement('article');
  panel.className='panel';panel.id='opera-radar-panel';panel.hidden=true;
  panel.style.marginBottom='14px';panel.style.borderColor='#a08859';
  const heading=document.createElement('h3');
  const status=document.createElement('p');status.setAttribute('role','status');
  status.style.color='#ffd18e';
  const content=document.createElement('div');content.hidden=true;
  const svg=base.cloneNode(true);
  svg.removeAttribute('id');svg.removeAttribute('tabindex');
  svg.setAttribute('viewBox','0 0 960 643');
  svg.setAttribute('role','img');svg.removeAttribute('aria-hidden');
  svg.style.width='100%';svg.style.height='auto';svg.style.maxHeight='520px';
  const image=svg.querySelector('#radar-overview-frame');
  const outline=svg.querySelector('#radar-overview-bounds');
  if(!image)return;
  image.removeAttribute('id');image.removeAttribute('href');
  image.setAttribute('x','0');image.setAttribute('y','0');
  image.setAttribute('width','960');image.setAttribute('height','643');
  outline?.remove();
  // Only original trusted static basemap paths and place labels are cloned.
  svg.querySelectorAll('[id]').forEach(n=>n.removeAttribute('id'));
  const detail=document.createElement('p');detail.className='fineprint';
  const legend=document.createElement('div');legend.className='radar-scale';
  const legendTitle=document.createElement('strong');
  const scale=document.createElement('div');
  for(const [i,label] of ['< 0','0','10','20','30','40','50+'].entries()){
    const s=document.createElement('span');s.style.setProperty('--rate',colors[i]);s.textContent=label;scale.append(s);
  }
  const note=document.createElement('p');note.className='fineprint';
  const credits=document.createElement('p');credits.className='fineprint';
  const credit=document.createElement('a');credit.href='https://eumetnet.github.io/openradardata-documentation/1-ORD-API-overview/';credit.target='_blank';credit.rel='noopener noreferrer';credit.textContent='EUMETNET / Météo-France · OPERA CIRRUS';
  const license=document.createElement('a');license.href='https://creativecommons.org/licenses/by/4.0/';license.target='_blank';license.rel='noopener noreferrer';license.textContent='CC BY 4.0';
  credits.append(credit,' · ',license);
  legend.append(legendTitle,scale);
  content.append(svg,legend,detail,note,credits);
  panel.append(heading,status,content);
  layout.before(panel);
  const english=()=>root.WeatherI18n?.language==='en'||document.documentElement.lang==='en';
  const fmt=(s,en)=>new Intl.DateTimeFormat(en?'en-GB':'et-EE',{timeZone:'Europe/Tallinn',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}).format(s*1000);
  let packet=null,loading=false,lastRequest=0,lastImage=null,failed=false;
  function show(){
    const now=Date.now()/1000,kaia=root.V4?.radar,en=english();
    const active=section.classList.contains('active');
    panel.hidden=!active||!delayed(kaia,now);
    if(panel.hidden){content.hidden=true;image.removeAttribute('href');lastImage=null;return;}
    heading.textContent=en?'OPERA backup radar · European radar reflectivity (dBZ)':'OPERA varuradar · Euroopa radarikaja (dBZ)';
    const ok=visible(packet,kaia,now);
    content.hidden=!ok;
    if(!ok){
      image.removeAttribute('href');lastImage=null;
      status.textContent=loading?(en?'KAIA delayed · checking backup radar…':'KAIA viibib · kontrollin varuradarit…'):
        failed?(en?'KAIA delayed · backup data could not be verified.':'KAIA viibib · varuandmeid ei saanud kontrollida.'):
        (en?'KAIA delayed · no verified newer backup frame available.':'KAIA viibib · värskemat kinnitatud varukaadrit pole.');
      return;
    }
    const age=Math.floor((now-packet.frame)/60);
    status.textContent=(en?'KAIA delayed · OPERA frame ':'KAIA viibib · OPERA kaader ')+fmt(packet.frame,en)+' · '+age+' '+(en?'min ago':'min tagasi')+(packet.quality_median===0?(en?' · low quality index':' · madal kvaliteediindeks'):packet.quality_median===null?(en?' · quality unknown':' · kvaliteet teadmata'):'');
    if(lastImage!==packet.image){image.setAttribute('href','data:image/png;base64,'+packet.image);lastImage=packet.image;}
    svg.setAttribute('aria-label',en?'OPERA maximum reflectivity map in dBZ':'OPERA maksimaalse radarikaja kaart dBZ ühikus');
    legendTitle.textContent=en?'Maximum reflectivity (dBZ), not rainfall intensity':'Maksimaalne radarikaja (dBZ), mitte saju intensiivsus';
    detail.textContent=(en?'Observation window: ':'Vaatlusaken: ')+fmt(packet.window_start,en)+' – '+fmt(packet.frame,en)+' · '+(en?'coverage ':'katvus ')+packet.coverage_pct+'%';
    const quality=packet.quality_median===null?(en?'unknown':'teadmata'):packet.quality_median.toLocaleString(en?'en-GB':'et-EE',{maximumFractionDigits:2});
    note.textContent=(en?'Producer quality index median (echo pixels): ':'Tootja kvaliteediindeksi mediaan kajapikslitel: ')+quality+' / 1. '+
      (en?'Low or unknown quality limits precision. Hatching means no data; transparent areas mean no detected radar echo, not a guarantee of dry conditions. No arrival estimate based on OPERA.':'Madal või teadmata kvaliteet piirab täpsust. Viirutus tähendab andmete puudumist; läbipaistev ala tähendab tuvastamata radarikaja, mitte kindlalt kuiva ilma. OPERA põhjal saabumisaja hinnangut ei anta.');
  }
  async function check(){
    show();
    if(document.hidden||panel.hidden||loading||Date.now()-lastRequest<120000)return;
    loading=true;lastRequest=Date.now();show();
    const ctl=new AbortController(),timeout=setTimeout(()=>ctl.abort(),12000);
    try{
      const fetchPacket=async url=>{
        const response=await fetch(url,{cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',signal:ctl.signal});
        if(!response.ok)throw Error('HTTP '+response.status);
        const raw=await response.text();
        if(raw.length>2_100_000)throw Error('size');
        return JSON.parse(raw);
      };
      let p=null;
      try{p=await fetchPacket('./data/radar-opera.json');}catch{}
      // Pages delivery can lag behind the producer commit. Only when KAIA
      // is still delayed and neither cached nor Pages packet is usable, try
      // the repository mirror (never OPERA directly from each visitor).
      if(!visible(p,root.V4?.radar,Date.now()/1000)&&
         !visible(packet,root.V4?.radar,Date.now()/1000)&&
         delayed(root.V4?.radar,Date.now()/1000)){
        p=await fetchPacket('https://raw.githubusercontent.com/Taggens/parnumaa-ohukeskus-avalik/main/docs/data/radar-opera.json?v='+Date.now());
      }
      // A stale or invalid response must not erase a newer verified image.
      if(visible(p,root.V4?.radar,Date.now()/1000)&&(!packet||p.frame>=packet.frame)){
        const img=new Image();
        img.src='data:image/png;base64,'+p.image;
        await img.decode();
        if(img.naturalWidth!==960||img.naturalHeight!==643)throw Error('dimensions');
        packet=p;
      }
      failed=false;
    }catch{failed=true;}
    finally{clearTimeout(timeout);loading=false;show();}
  }
  document.addEventListener('radar-data-updated',check);
  document.addEventListener('visibilitychange',check);
  window.addEventListener('hashchange',()=>setTimeout(check,0));
  new MutationObserver(check).observe(section,{attributes:true,attributeFilter:['class']});
  setInterval(check,15000);
  check();
})(globalThis);
