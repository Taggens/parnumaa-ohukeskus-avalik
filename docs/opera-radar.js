/* OPERA CIRRUS is a labelled, freshness-first maximum-reflectivity view.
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
    if(!valid(p)||p.frame>now||now-p.frame>AGE||p.last_modified>now+60)return false;
    const f=primaryFrame(kaia);
    return f===null||f>now||p.frame>f;
  }
  function archiveFrames(archive,latest,now){
    if(!valid(latest))return [];
    const source=archive?.schema===1&&archive.source==='OPERA CIRRUS'&&Array.isArray(archive.frames)?archive.frames.slice(-24):[];
    const byTime=new Map();
    for(const f of [...source,latest]){
      if(valid(f)&&f.frame<=latest.frame&&f.frame>=latest.frame-4500&&f.frame<=now&&f.last_modified<=now+60)byTime.set(f.frame,f);
    }
    return [...byTime.values()].sort((a,b)=>a.frame-b.frame).slice(-12);
  }
  function completeArchive(archive,latest,decoded){
    // Merging the live packet for display must not hide an incomplete archive.
    const rows=archive?.frames;
    return archive?.schema===1&&archive.source==='OPERA CIRRUS'&&valid(latest)&&
      archive.latest_frame===latest.frame&&Array.isArray(rows)&&rows.length>=2&&rows.length<=12&&
      rows.length===decoded.length&&rows.every((f,i)=>valid(f)&&f.frame===decoded[i]?.frame&&f.image===decoded[i].image)&&
      rows.at(-1).frame===latest.frame&&rows.at(-1).image===latest.image;
  }
  if(typeof module==='object'&&module.exports){module.exports={valid,visible,delayed,primaryFrame,archiveFrames,completeArchive};return;}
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
  svg.style.width='100%';svg.style.height='auto';svg.style.maxHeight='370px';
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
  const histories=[];
  let decodedArchive=[],selectedFrame=null,historyTimer=null,archiveLoading=false,archiveCheckedFrame=null,archiveLastRequest=0;
  function historyControls(){
    const box=document.createElement('div');box.className='radar-history-box';
    const bar=document.createElement('div');bar.style.display='flex';bar.style.gap='8px';bar.style.alignItems='center';bar.style.flexWrap='wrap';
    const play=document.createElement('button');play.type='button';play.className='subtle-button';play.style.minWidth='44px';play.style.justifyContent='center';play.textContent='▶';
    const range=document.createElement('input');range.type='range';range.min='0';range.max='0';range.step='1';range.value='0';range.disabled=true;range.style.flex='1 1 40px';range.style.minWidth='40px';range.style.accentColor='var(--lv-accent)';
    const latest=document.createElement('button');latest.type='button';latest.className='subtle-button';
    const detail=document.createElement('p');detail.className='fineprint';
    bar.append(play,range,latest);box.append(bar,detail);
    range.addEventListener('input',()=>{
      stopHistory();const f=archiveFrames({schema:1,source:'OPERA CIRRUS',frames:decodedArchive},packet,Date.now()/1000);
      selectedFrame=Number(range.value)===f.length-1?null:f[Number(range.value)]?.frame??null;show();
    });
    latest.addEventListener('click',()=>{stopHistory();selectedFrame=null;show();});
    play.addEventListener('click',()=>{
      if(historyTimer){stopHistory();show();return;}
      historyTimer=setInterval(()=>{
        const f=archiveFrames({schema:1,source:'OPERA CIRRUS',frames:decodedArchive},packet,Date.now()/1000);
        if(document.hidden||(!section.classList.contains('active')&&!live?.classList.contains('active'))||f.length<2||!visible(packet,root.V4?.radar,Date.now()/1000)){stopHistory();selectedFrame=null;show();return;}
        const i=selectedFrame===null?f.length-1:f.findIndex(p=>p.frame===selectedFrame);
        const j=(i+1)%f.length;
        selectedFrame=j===f.length-1?null:f[j].frame;show();
      },650);show();
    });
    histories.push({range,play,latest,detail});
    return box;
  }
  function stopHistory(){if(historyTimer){clearInterval(historyTimer);historyTimer=null;}}
  const fullHistory=historyControls();
  content.append(svg,fullHistory,legend,detail,note,credits);
  panel.append(heading,status,content);
  layout.before(panel);
  // Mini overview: keep the original interactive KAIA history intact, and
  // show the independent OPERA snapshot only while newer and validated.
  const mini=document.querySelector('.mini-radar-panel'),live=document.getElementById('live');
  const miniMap=mini?.querySelector('.vrmap'),miniRange=document.getElementById('vrange');
  const miniControls=miniRange?.parentElement,miniNote=document.getElementById('vrnote');
  const miniToggle=document.createElement('button');miniToggle.type='button';miniToggle.className='subtle-button';miniToggle.hidden=true;
  const miniSnapshot=document.createElement('div');miniSnapshot.id='opera-mini-snapshot';miniSnapshot.hidden=true;
  const miniSvg=svg.cloneNode(true),miniImage=miniSvg.querySelector('image');
  miniSvg.style.maxHeight='';miniSvg.style.display='block';
  const miniStatus=document.createElement('p');miniStatus.className='fineprint';miniStatus.setAttribute('role','status');
  const miniLegend=legend.cloneNode(true),miniLegendTitle=miniLegend.querySelector('strong');
  scale.style.gridTemplateColumns='repeat(7,minmax(0,1fr))';miniLegend.querySelector('div').style.gridTemplateColumns=scale.style.gridTemplateColumns;
  const miniDetail=document.createElement('p');miniDetail.className='fineprint';
  const miniCredits=credits.cloneNode(true);
  const miniHistory=historyControls();
  miniSnapshot.append(miniSvg,miniHistory,miniLegend,miniStatus,miniDetail,miniCredits);
  let miniKaiaOnly=false,miniLastImage=null,miniShowing=false;
  const originals=[miniMap,miniControls,miniNote].filter(Boolean);
  const oldDisplays=originals.map(n=>n.style.display);
  if(mini&&miniImage&&originals.length===3){
    mini.querySelector('.vbar')?.append(miniToggle);
    mini.append(miniSnapshot);
    miniToggle.addEventListener('click',()=>{
      if(miniShowing){miniKaiaOnly=true;stopHistory();selectedFrame=null;show();return;}
      miniKaiaOnly=false;
      const play=document.getElementById('vplay');
      if(play?.textContent==='Ⅱ')play.click();
      miniRange.value=miniRange.max;miniRange.dispatchEvent(new Event('input'));
      show();
    });
  }
  function showMini(ok,en,age,statusText,display){
    if(!mini||!miniImage||originals.length!==3)return;
    const history=Number(miniRange.value)<Number(miniRange.max);
    const playing=document.getElementById('vplay')?.textContent==='Ⅱ';
    const chosen=ok&&!miniKaiaOnly&&!history&&!playing;
    miniShowing=chosen;
    miniToggle.hidden=!ok;
    miniToggle.textContent=chosen?(en?'KAIA history':'KAIA ajalugu'):(en?'OPERA map':'OPERA kaart');
    miniToggle.setAttribute('aria-pressed',String(!chosen));
    miniSnapshot.hidden=!chosen;
    originals.forEach((n,i)=>n.style.display=chosen?'none':oldDisplays[i]);
    if(!chosen){miniImage.removeAttribute('href');miniLastImage=null;return;}
    if(miniLastImage!==display.image){miniImage.setAttribute('href','data:image/png;base64,'+display.image);miniLastImage=display.image;}
    miniSvg.setAttribute('aria-label',en?'OPERA radar reflectivity in dBZ':'OPERA radarikaja dBZ ühikus');
    miniLegendTitle.textContent=en?'Radar reflectivity (dBZ), not rainfall rate':'Radarikaja (dBZ), mitte sajutugevus';
    miniStatus.textContent=statusText;
    miniStatus.style.color='#ffd18e';
    miniDetail.textContent=(en?'Observation window: ':'Vaatlusaken: ')+fmt(display.window_start,en)+' – '+fmt(display.frame,en)+
      (en?' · quality index is not evidence of local accuracy':' · kvaliteediindeks ei tõenda kohalikku täpsust')+
      (en?' · no detected echo is not proof of dry weather; hatching means no data.':' · tuvastamata kaja ei tähenda kindlalt kuiva ilma; viirutus tähendab andmete puudumist.');
  }
  const english=()=>root.WeatherI18n?.language==='en'||document.documentElement.lang==='en';
  const fmt=(s,en)=>new Intl.DateTimeFormat(en?'en-GB':'et-EE',{timeZone:'Europe/Tallinn',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}).format(s*1000);
  let packet=null,loading=false,lastRequest=0,lastImage=null,failed=false;
  function show(){
    const now=Date.now()/1000,kaia=root.V4?.radar,en=english();
    const active=section.classList.contains('active');
    const ok=visible(packet,kaia,now);
    if(!ok){stopHistory();selectedFrame=null;}
    const frames=archiveFrames({schema:1,source:'OPERA CIRRUS',frames:decodedArchive},packet,now);
    if(selectedFrame!==null&&!frames.some(f=>f.frame===selectedFrame)){selectedFrame=null;stopHistory();}
    const display=selectedFrame===null?packet:frames.find(f=>f.frame===selectedFrame)||packet;
    const historical=ok&&selectedFrame!==null;
    const age=ok?Math.floor((now-display.frame)/60):null;
    const statusText=ok?(historical?(en?'OPERA · historical observation ':'OPERA · ajalooline vaatlus '):(en?'OPERA · latest available frame ':'OPERA · värskeim kättesaadav kaader '))+fmt(display.frame,en)+' · '+age+' '+(en?'min ago':'min tagasi')+
      (display.quality_median===null?(en?' · quality unknown':' · kvaliteet teadmata'):(display.quality_median===0?(en?' · low quality index (0/1)':' · madal kvaliteediindeks (0/1)'):(en?' · quality index ':' · kvaliteediindeks ')+display.quality_median.toLocaleString(en?'en-GB':'et-EE',{maximumFractionDigits:2})+'/1')):'';
    for(const h of histories){
      h.range.max=Math.max(0,frames.length-1);h.range.disabled=!ok||frames.length<2;
      h.range.value=selectedFrame===null?Math.max(0,frames.length-1):Math.max(0,frames.findIndex(f=>f.frame===selectedFrame));
      h.range.setAttribute('aria-label',en?'OPERA radar history':'OPERA radarikaadrite ajalugu');
      h.play.textContent=historyTimer?'Ⅱ':'▶';h.play.disabled=h.range.disabled;
      h.play.setAttribute('aria-label',en?'Play or pause OPERA history':'Esita või peata OPERA ajalugu');
      h.latest.textContent=en?'Latest frame':'Uusim kaader';h.latest.disabled=!historical;
      const gaps=frames.length>1?Math.max(0,(frames.at(-1).frame-frames[0].frame)/300+1-frames.length):0;
      h.detail.textContent=(en?'OPERA · '+frames.length+' actual observations':'OPERA · '+frames.length+' tegelikku vaatluskaadrit')+
        (gaps?(en?' · '+gaps+' missing intervals; no interpolated frames.':' · '+gaps+' puuduvat ajasammu; lünki ei interpoleerita.'):(en?'.':'.'));
    }
    showMini(ok,en,age,statusText,display);
    panel.hidden=!active||(!ok&&!delayed(kaia,now));
    if(panel.hidden){content.hidden=true;image.removeAttribute('href');lastImage=null;return;}
    heading.textContent=en?'OPERA · European radar reflectivity (dBZ)':'OPERA · Euroopa radarikaja (dBZ)';
    content.hidden=!ok;
    if(!ok){
      image.removeAttribute('href');lastImage=null;
      status.textContent=loading?(en?'KAIA delayed · checking backup radar…':'KAIA viibib · kontrollin varuradarit…'):
        failed?(en?'KAIA delayed · backup data could not be verified.':'KAIA viibib · varuandmeid ei saanud kontrollida.'):
        (en?'KAIA delayed · no verified newer backup frame available.':'KAIA viibib · värskemat kinnitatud varukaadrit pole.');
      return;
    }
    status.textContent=statusText;
    if(lastImage!==display.image){image.setAttribute('href','data:image/png;base64,'+display.image);lastImage=display.image;}
    svg.setAttribute('aria-label',en?'OPERA maximum reflectivity map in dBZ':'OPERA maksimaalse radarikaja kaart dBZ ühikus');
    legendTitle.textContent=en?'Maximum reflectivity (dBZ), not rainfall intensity':'Maksimaalne radarikaja (dBZ), mitte saju intensiivsus';
    detail.textContent=(en?'Observation window: ':'Vaatlusaken: ')+fmt(display.window_start,en)+' – '+fmt(display.frame,en)+' · '+(en?'coverage ':'katvus ')+display.coverage_pct+'%';
    const quality=display.quality_median===null?(en?'unknown':'teadmata'):display.quality_median.toLocaleString(en?'en-GB':'et-EE',{maximumFractionDigits:2});
    note.textContent=(en?'Producer quality index median (echo pixels): ':'Tootja kvaliteediindeksi mediaan kajapikslitel: ')+quality+' / 1. '+
      (en?'Low or unknown quality limits precision. Hatching means no data; transparent areas mean no detected radar echo, not a guarantee of dry conditions. No arrival estimate based on OPERA.':'Madal või teadmata kvaliteet piirab täpsust. Viirutus tähendab andmete puudumist; läbipaistev ala tähendab tuvastamata radarikaja, mitte kindlalt kuiva ilma. OPERA põhjal saabumisaja hinnangut ei anta.');
  }
  async function refreshHistory(){
    if(!packet||!visible(packet,root.V4?.radar,Date.now()/1000)||archiveLoading||packet.frame===archiveCheckedFrame||Date.now()-archiveLastRequest<60000)return;
    const requested=packet,requestedFrame=requested.frame;
    archiveLoading=true;archiveLastRequest=Date.now();
    const ctl=new AbortController(),timeout=setTimeout(()=>ctl.abort(),12000);
    try{
      const response=await fetch('./data/radar-opera-history.json?v='+requestedFrame,{cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',signal:ctl.signal});
      if(!response.ok)throw Error('history HTTP '+response.status);
      const raw=await response.text();if(raw.length>1_800_000)throw Error('history size');
      const archive=JSON.parse(raw);
      if(archive?.schema!==1||archive.source!=='OPERA CIRRUS'||!Array.isArray(archive.frames)||!Number.isInteger(archive.latest_frame)||archive.latest_frame%300!==0||archive.latest_frame>Math.floor(Date.now()/1000)+60||archive.frames.length>12)throw Error('history schema');
      const candidates=archiveFrames(archive,requested,Date.now()/1000);
      const decoded=await Promise.all(candidates.map(async p=>{
        if(p.frame===requestedFrame)return p;
        try{const img=new Image();img.src='data:image/png;base64,'+p.image;await img.decode();
          return img.naturalWidth===960&&img.naturalHeight===643?p:null;}catch{return null;}
      }));
      if(packet!==requested)return;
      decodedArchive=archiveFrames({schema:1,source:'OPERA CIRRUS',frames:[...decodedArchive,...decoded.filter(Boolean)].sort((a,b)=>a.frame-b.frame)},packet,Date.now()/1000);
      if(completeArchive(archive,requested,decoded))archiveCheckedFrame=requestedFrame;
    }catch{/* current verified frame remains available; retry after normal interval */}
    finally{clearTimeout(timeout);archiveLoading=false;show();}
  }
  async function check(){
    show();
    if(!document.hidden&&(section.classList.contains('active')||live?.classList.contains('active')))refreshHistory();
    if(document.hidden||(!section.classList.contains('active')&&!live?.classList.contains('active'))||loading||Date.now()-lastRequest<60000)return;
    loading=true;lastRequest=Date.now();show();
    try{
      const fetchPacket=async url=>{
        // A slow Pages request must leave time for the repository mirror.
        const ctl=new AbortController(),timeout=setTimeout(()=>ctl.abort(),6000);
        try{
          const response=await fetch(url,{cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',signal:ctl.signal});
          if(!response.ok)throw Error('HTTP '+response.status);
          const raw=await response.text();
          if(raw.length>2_100_000)throw Error('size');
          return JSON.parse(raw);
        }finally{clearTimeout(timeout);}
      };
      // Decode and time-check both responses before choosing a packet. An
      // invalid or future mirror must never displace a usable Pages frame.
      let checked=false;
      async function verified(url){
        try{
          const p=await fetchPacket(url),now=Date.now()/1000;
          if(p?.status==='unavailable'&&p?.source==='OPERA CIRRUS'){checked=true;return null;}
          if(!valid(p)||p.frame>now||p.last_modified>now+60)throw Error('invalid OPERA data');
          if(now-p.frame>AGE||(packet&&p.frame<=packet.frame)){checked=true;return null;}
          const img=new Image();
          img.src='data:image/png;base64,'+p.image;
          await img.decode();
          if(img.naturalWidth!==960||img.naturalHeight!==643)throw Error('dimensions');
          checked=true;return p;
        }catch{return null;}
      }
      let p=await verified('./data/radar-opera.json?v='+Date.now());
      const current=t=>valid(t)&&t.frame<=Date.now()/1000&&Date.now()/1000-t.frame<=540&&t.last_modified<=Date.now()/1000+60;
      // Use only our public Pages/repository; never OPERA upstream per visitor.
      if(!current(p)&&!current(packet)){
        const mirror=await verified('https://raw.githubusercontent.com/Taggens/parnumaa-ohukeskus-avalik/main/docs/data/radar-opera.json?v='+Date.now());
        if(mirror&&(!p||mirror.frame>p.frame))p=mirror;
      }
      if(p&&(!packet||p.frame>packet.frame)){
        const prior=packet;packet=p;
        decodedArchive=archiveFrames({schema:1,source:'OPERA CIRRUS',frames:[...decodedArchive,prior].filter(Boolean).sort((a,b)=>a.frame-b.frame)},packet,Date.now()/1000);
      }
      failed=!checked;
    }catch{failed=true;}
    finally{loading=false;show();if(!document.hidden)refreshHistory();}
  }
  document.addEventListener('radar-data-updated',check);
  document.addEventListener('visibilitychange',check);
  window.addEventListener('hashchange',()=>setTimeout(check,0));
  const sectionObserver=new MutationObserver(check);
  sectionObserver.observe(section,{attributes:true,attributeFilter:['class']});
  if(live)sectionObserver.observe(live,{attributes:true,attributeFilter:['class']});
  miniRange?.addEventListener('input',show);
  document.getElementById('site-language')?.addEventListener('change',show);
  setInterval(check,15000);
  check();
})(globalThis);
