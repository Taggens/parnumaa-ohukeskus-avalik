// Lazy, on-device card. This module never requests weather data or publishes anything.
const en=()=>document.documentElement.lang.startsWith('en'),L=(et,eng)=>en()?eng:et;
const words={'PÄRNU SADAM  ·  HETKEILM':'PÄRNU HARBOUR  ·  CURRENT WEATHER','Mudeli hinnang:':'Model estimate:','Lennujaama vaatlus:':'Airport observation:','Taevaolud teadmata':'Sky conditions unknown','TalTech · Eesti aeg':'TalTech · Estonian time','Tuul':'Wind','Puhang':'Gust','Õhurõhk':'Pressure','Kohalik ilm · Pärnu ja Pärnumaa':'Local weather · Pärnu and Pärnu County','Värsket sadamajaama näitu pole':'No fresh harbour observation','LAHEVALVE  /  58°23′ N':'LAHEVALVE  /  58°23′ N','põhjast':'from the north','kirdest':'from the northeast','idast':'from the east','kagust':'from the southeast','lõunast':'from the south','edelast':'from the southwest','läänest':'from the west','loodest':'from the northwest','Udu':'Fog','Jäätuv udu':'Freezing fog','Udu laiguti':'Patches of fog','Osaline udu':'Partial fog','Madal udu':'Shallow fog','Udu lennujaama ümbruses':'Fog near the airport','Uduvine':'Mist','Uduvihm':'Drizzle','Nõrk uduvihm':'Light drizzle','Tugev uduvihm':'Heavy drizzle','Jäätuv uduvihm':'Freezing drizzle','Selge':'Clear','Vähene pilvisus':'Mostly clear','Vahelduv pilvisus':'Partly cloudy','Pilves':'Overcast','Nõrk vihm':'Light rain','Vihm':'Rain','Tugev vihm':'Heavy rain','Jäätuv vihm':'Freezing rain','Nõrk lumesadu':'Light snow','Lumesadu':'Snow','Tugev lumesadu':'Heavy snow','Lumeterad':'Snow grains','Hoovihm':'Rain showers','Tugev hoovihm':'Heavy rain showers','Lumehood':'Snow showers','Tugevad lumehood':'Heavy snow showers','Äike':'Thunderstorm','Äike ja rahe':'Thunderstorm with hail'};
function translate(t){return en()&&typeof t==='string'?t.split(' + ').map(s=>words[s]||s).join(' + '):t}
let dialog,cv,c,getSource,result,blob,signature='',revision=0,timer,nativeSharePending=false;
const $=key=>dialog.querySelector('[data-card="'+key+'"]');
const fmt=(n,d=1)=>Number.isFinite(n)?n.toFixed(d).replace('.',en()?'.':','):'—';
const local=t=>new Intl.DateTimeFormat(en()?'en-GB':'et-EE',{timeZone:'Europe/Tallinn',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(t));
const fresh=(t,limit,now)=>typeof t==='string'&&Number.isFinite(Date.parse(t))&&now>=Date.parse(t)&&now-Date.parse(t)<limit*60000;
const dirs=['põhjast','kirdest','idast','kagust','lõunast','edelast','läänest','loodest'];
const fogs={FG:'Udu',FZFG:'Jäätuv udu',BCFG:'Udu laiguti',PRFG:'Osaline udu',MIFG:'Madal udu',VCFG:'Udu lennujaama ümbruses'};
const dzs={DZ:'Uduvihm','-DZ':'Nõrk uduvihm','+DZ':'Tugev uduvihm',FZDZ:'Jäätuv uduvihm','-FZDZ':'Jäätuv uduvihm','+FZDZ':'Jäätuv uduvihm'};
function extract(state,marine,now=Date.now()){
 const p=state?.weather?.live;
 if(!p||p.station!=='Pärnu sadam'||!fresh(state.published_at_utc,30,now)||!fresh(p.observed_at_utc,30,now)||!Number.isFinite(p.temperature_c))return null;
 const bearing=p.wind_direction_deg;
 const direction=Number.isFinite(bearing)&&bearing>=0&&bearing<=360?dirs[Math.round(bearing/45)%8]:'';
 let condition='',detail='',kind='unknown',conditionSource='',conditionExpires=Infinity;
 const air=marine?.airport;
 if(air?.code==='EEPU'&&fresh(air.observed_at_utc,60,now)){
 const fog=Object.hasOwn(fogs,air.reported_fog)&&fogs[air.reported_fog]||(air.reported_mist===true?'Uduvine':'');
 const drizzle=Object.hasOwn(dzs,air.reported_drizzle)?dzs[air.reported_drizzle]:'';
 if(fog||drizzle){condition=[fog,drizzle].filter(Boolean).join(' + ');conditionSource='Lennujaama vaatlus';detail='EEPU · '+local(air.observed_at_utc);conditionExpires=Date.parse(air.observed_at_utc)+60*60000;kind=fog?'fog':'rain'}
 }
 if(!condition){
 const models=state?.weather?.places?.parnu?.models;
 const model=Array.isArray(models)&&models.find(m=>m?.id==='icon_eu'&&!m.retained_previous&&!m.last_poll_failed);
 const h=Array.isArray(model?.hours)&&model.hours.filter(h=>Number.isFinite(h?.t)&&h.t*1000<=now&&now-h.t*1000<3600000).sort((a,b)=>b.t-a.t)[0];
 const code=h?.weather_code;
 const names={0:'Selge',1:'Vähene pilvisus',2:'Vahelduv pilvisus',3:'Pilves',45:'Udu',48:'Jäätuv udu',51:'Nõrk uduvihm',53:'Uduvihm',55:'Tugev uduvihm',56:'Jäätuv uduvihm',57:'Jäätuv uduvihm',61:'Nõrk vihm',63:'Vihm',65:'Tugev vihm',66:'Jäätuv vihm',67:'Jäätuv vihm',71:'Nõrk lumesadu',73:'Lumesadu',75:'Tugev lumesadu',77:'Lumeterad',80:'Hoovihm',81:'Hoovihm',82:'Tugev hoovihm',85:'Lumehood',86:'Tugevad lumehood',95:'Äike',96:'Äike ja rahe',99:'Äike ja rahe'};
 if(Number.isInteger(code)&&Object.hasOwn(names,code)){condition=names[code];conditionSource='Mudeli hinnang';detail='ICON-EU · '+local(h.t*1000);conditionExpires=h.t*1000+3600000;kind=[45,48].includes(code)?'fog':[71,73,75,77,85,86].includes(code)?'snow':code>=51?'rain':code<=2?'clear':'clouds'}
 }
 const validUntil=Math.min(Date.parse(state.published_at_utc)+30*60000,Date.parse(p.observed_at_utc)+30*60000,conditionExpires);
 return {temp:p.temperature_c,wind:p.wind_ms,gust:p.gust_ms,pressure:p.pressure_hpa,direction,observed:p.observed_at_utc,condition,detail,kind,conditionSource,validUntil};
}
function exportable(d,now=Date.now()){return !!d&&Number.isFinite(d.validUntil)&&now<d.validUntil}
function label(t,x,y,size,color='#eef8f4',weight=500,family='system-ui'){t=translate(t);c.font=weight+' '+size+'px '+family;c.fillStyle=color;c.fillText(t,x,y)}
function fit(t,x,y,size,max,color,weight=600){t=translate(t);c.font=weight+' '+size+'px system-ui';while(c.measureText(t).width>max&&size>22){size-=2;c.font=weight+' '+size+'px system-ui'}label(t,x,y,size,color,weight)}
function poly(points,fill){c.beginPath();c.moveTo(...points[0]);points.slice(1).forEach(p=>c.lineTo(...p));c.closePath();c.fillStyle=fill;c.fill()}
function wave(y,fill,a=24){c.beginPath();c.moveTo(0,y);c.bezierCurveTo(210,y-a,360,y+a,550,y-5);c.bezierCurveTo(730,y-a*1.5,900,y+a,1080,y-a);c.lineTo(1080,1080);c.lineTo(0,1080);c.closePath();c.fillStyle=fill;c.fill()}
function art(kind){
 const g=c.createLinearGradient(0,0,1080,720);g.addColorStop(0,'#123236');g.addColorStop(.55,kind==='clear'?'#345f66':'#37565a');g.addColorStop(1,'#78928c');c.fillStyle=g;c.fillRect(0,0,1080,1080);
 wave(350,'#254a4e',48);wave(425,'#14383e',62);wave(485,'#164349',36);wave(565,'#21535a',26);wave(650,'#0b2a30',38);
 c.save();c.translate(868,305);
 const lg=c.createRadialGradient(0,0,6,0,0,108);lg.addColorStop(0,'#ffecaa90');lg.addColorStop(1,'#ffecaa00');c.fillStyle=lg;c.beginPath();c.arc(0,0,108,0,Math.PI*2);c.fill();
 c.fillStyle='#ffebae26';c.beginPath();c.moveTo(0,0);c.lineTo(-520,136);c.lineTo(-520,181);c.closePath();c.fill();
 poly([[-38,356],[-22,34],[22,34],[42,356]],'#dfd6ba');c.save();c.beginPath();c.moveTo(-38,356);c.lineTo(-22,34);c.lineTo(22,34);c.lineTo(42,356);c.closePath();c.clip();poly([[-50,111],[48,65],[48,132],[-50,178]],'#a24c3b');poly([[-50,252],[48,206],[48,273],[-50,319]],'#a24c3b');c.restore();
 c.fillStyle='#102b30';c.fillRect(-6,88,12,24);c.fillRect(-6,206,12,26);c.fillRect(-10,315,20,41);
 c.fillRect(-33,13,66,21);c.fillRect(-24,-15,48,28);c.fillStyle='#ffe0a2';[-17,-3,11].forEach(x=>c.fillRect(x,-10,8,19));poly([[-39,-17],[0,-43],[39,-17]],'#102b30');c.fillStyle='#102b30';c.fillRect(-2,-62,4,22);c.restore();
 if(kind==='fog'){for(let i=0;i<5;i++){c.fillStyle='rgba(194,220,211,.07)';c.fillRect(0,290+i*62,1080,35)}}
 if(kind==='rain'||kind==='snow'){c.strokeStyle='#d2eee445';c.lineWidth=2;for(let i=0;i<48;i++){let x=(i*173)%1080,y=190+(i*83)%420;c.beginPath();if(kind==='rain'){c.moveTo(x,y);c.lineTo(x-12,y+27)}else{c.arc(x,y,3,0,Math.PI*2)}c.stroke()}}
 const shade=c.createLinearGradient(0,0,1080,0);shade.addColorStop(0,'#091f25d9');shade.addColorStop(.53,'#091f2566');shade.addColorStop(1,'#091f2500');c.fillStyle=shade;c.fillRect(0,0,1080,735);
 c.fillStyle='#10282b';c.fillRect(0,735,1080,345);
}
function draw(d,unavailable='Värsket sadamajaama näitu pole'){
 const windDir=d&&Number.isFinite(d.wind)&&d.wind>0?d.direction:'';
 const reading=(n,unit)=>Number.isFinite(n)?fmt(n)+' '+unit:L('näit puudub','unavailable');
 cv.setAttribute('aria-label',d?[L('Pärnu sadam: ','Pärnu harbour: ')+fmt(d.temp)+' °C.',
  (d.conditionSource?translate(d.conditionSource+':')+' '+translate(d.condition)+' ('+d.detail+')':translate('Taevaolud teadmata'))+'.',
  L('TalTechi mõõtmine: ','TalTech observation: ')+local(d.observed)+' ('+L('Eesti aeg','Estonian time')+').',
  translate('Tuul')+': '+reading(d.wind,'m/s')+(windDir?' '+translate(windDir):'')+'.',
  translate('Puhang')+': '+reading(d.gust,'m/s')+'.',translate('Õhurõhk')+': '+reading(d.pressure,'hPa')+'.'].join(' '):translate(unavailable));
 art(d?.kind);c.save();c.translate(62,48);c.scale(1.5,1.5);c.strokeStyle='#b4eadc';c.lineWidth=1.5;c.stroke(new Path2D('M21 2L39 12V34L21 44 3 34V12Z M14 32L18 17H24L28 32M15 17H27M17 16V12L21 9 25 12V16M17 23H25M10 33Q15 29 21 33T32 33'));c.restore();
 label('Pärnu Ilmakeskus',140,92,42,'#eaf6f0',700);label('LAHEVALVE  /  58°23′ N',140,122,22,'#b3d5ce',500,'monospace');
 label('PÄRNU SADAM  ·  HETKEILM',64,219,28,'#b1e0d5',600,'monospace');
 if(d){label(fmt(d.temp)+'°',58,411,172,'#f5f4e8',400,'Georgia');label('C',Math.min(600,c.measureText(fmt(d.temp)+'°').width+70),353,52,'#eaf6ef',600);
 if(d.conditionSource){
  fit(d.conditionSource+':',64,471,41,710,'#baf2dc',700);
  fit(d.condition,64,526,51,710,'#f3f7ef',700);
  fit(d.detail,64,568,32,710,'#d3ebe2',500);
 }else fit('Taevaolud teadmata',64,503,46,710,'#f3f7ef',700);
 fit(L('Mõõdetud ','Observed ')+local(d.observed),64,665,30,780,'#d2e7df',600);label('TalTech · Eesti aeg',64,704,24,'#bdd7d0',400);
 }else{label('—',64,407,150);fit(translate(unavailable),64,500,44,890,'#ffd28d',600);label(L('Oota värsket mõõtmist.','Waiting for fresh observations.'),64,568,32,'#d7e8df')}
 const facts=[['Tuul',d&&Number.isFinite(d.wind)?fmt(d.wind)+' m/s':'—',windDir],['Puhang',d&&Number.isFinite(d.gust)?fmt(d.gust)+' m/s':'—',''],['Õhurõhk',d&&Number.isFinite(d.pressure)?fmt(d.pressure)+' hPa':'—','']];
 facts.forEach(([n,v,sub],i)=>{let x=64+i*338;if(i){c.fillStyle='#35585a';c.fillRect(x-25,783,2,130)}label(n,x,798,26,'#a8c9c4',500);fit(v,x,859,44,300,'#e7f5eb',700);if(sub)label(sub,x,900,23,'#b2d1ca')});
 c.strokeStyle='#35575a';c.beginPath();c.moveTo(64,936);c.lineTo(1016,936);c.stroke();
 label('parnuilmakeskus.ee',64,1000,43,'#a9ecdb',700);
 label('Kohalik ilm · Pärnu ja Pärnumaa',64,1042,23,'#b1d1cb');
}
function nativePayload(image){
 if(typeof navigator.share!=='function'||typeof navigator.canShare!=='function'||typeof File!=='function')return null;
 try{const payload={files:[new File([image],'parnu-hetkeilm.png',{type:'image/png'})]};return navigator.canShare(payload)?payload:null}catch{return null}
}

function read(){
 const {state,marine}=getSource();const d=extract(state,marine);
 return exportable(d)?d:null;
}
function buttons(block){$('download').disabled=block;$('share').disabled=block||nativeSharePending||!nativePayload(blob)}
function invalidate(){revision++;result=null;blob=null;signature='';buttons(true)}
function sync(force=false){
 if(!dialog?.open)return;
 const d=read(),key=JSON.stringify([en(),d]);if(key===signature&&!force)return;
 clearTimeout(timer);invalidate();signature=key;const rev=revision;draw(d);
 if(d)timer=setTimeout(()=>sync(),Math.max(1,d.validUntil-Date.now()));
 if(!d){$('status').textContent=L('Värsket kinnitatud sadamanäitu pole. Ootame lehe järgmist andmeuuendust.','No fresh confirmed harbour reading. Waiting for the next site update.');return}
 $('status').textContent=L('Valmistan pilti…','Preparing image…');
 try{cv.toBlob(image=>{
  if(rev!==revision||!dialog.open)return;
  if(!image){$('status').textContent=L('PNG loomine ebaõnnestus. Sule vaade ja proovi uuesti.','PNG creation failed. Close the preview and try again.');return}
  if(JSON.stringify([en(),read()])!==signature){sync(true);return}
  result=d;blob=image;buttons(false);
  $('status').textContent=$('share').disabled?L('Salvesta PNG ning jaga seda pildina.','Save the PNG and share it as an image.'):L('Valmis jagamiseks · 1080 × 1080 PNG','Ready to share · 1080 × 1080 PNG');
 },'image/png')}catch{invalidate();$('status').textContent=L('PNG loomine ebaõnnestus.','PNG creation failed.')}
}
function current(){if(blob&&result&&exportable(result)&&JSON.stringify([en(),read()])===signature)return true;sync(true);return false}
function wording(){
 $('heading').textContent=L('Jaga Pärnu sadama ilma','Share Pärnu harbour weather');
 $('intro').textContent=L('Pildil on TalTechi sadamajaama mõõtmised. Ilma kirjelduse juures on selle allikas ja aeg.','The image uses TalTech harbour observations. The sky description has its own source and time.');
 $('share').textContent=L('Jaga pilti','Share image');$('download').textContent=L('Salvesta PNG','Save PNG');$('close').textContent=L('Sulge','Close');
}
function create(){
 dialog=document.createElement('dialog');dialog.id='share-weather-dialog';dialog.setAttribute('aria-labelledby','share-weather-title');dialog.setAttribute('translate','no');
 dialog.innerHTML='<header><h2 id="share-weather-title" data-card="heading"></h2><button type="button" data-card="close" autofocus></button></header><p data-card="intro"></p><canvas width="1080" height="1080" role="img"></canvas><div class="share-weather-actions"><button type="button" data-card="share" disabled></button><button type="button" data-card="download" disabled></button></div><p data-card="status" role="status" aria-live="polite"></p>';
 document.body.append(dialog);cv=dialog.querySelector('canvas');c=cv.getContext('2d');
 $('close').onclick=()=>dialog.close();
 dialog.addEventListener('click',event=>{if(event.target!==dialog)return;const b=dialog.getBoundingClientRect();if(event.clientX<b.left||event.clientX>b.right||event.clientY<b.top||event.clientY>b.bottom)dialog.close()});
 dialog.addEventListener('close',()=>{clearTimeout(timer);invalidate();getSource=null;document.querySelector('#vlinks [data-view="share-weather"]')?.focus({preventScroll:true})});
 $('download').onclick=()=>{if(!current())return;const u=URL.createObjectURL(blob),a=document.createElement('a');a.href=u;a.download='parnu-hetkeilm-'+new Date(result.observed).toISOString().slice(0,16).replace(/:/g,'')+'Z.png';document.body.append(a);try{a.click()}finally{a.remove();setTimeout(()=>URL.revokeObjectURL(u),60000)}};
 $('share').onclick=async()=>{if(nativeSharePending||!current())return;const item=nativePayload(blob);if(!item)return;
  nativeSharePending=true;$('share').disabled=true;
  try{await navigator.share(item)}catch(e){if(e.name!=='AbortError'&&dialog.open)$('status').textContent=L('Jagamine ei õnnestunud. Salvesta PNG ja jaga seda pildina.','Sharing failed. Save the PNG and share it as an image.')}
  finally{nativeSharePending=false;if(dialog.open&&blob)buttons(false)}
 };
 ['weather-data-updated','v4change','marine-data-updated'].forEach(evt=>document.addEventListener(evt,()=>sync()));
 document.addEventListener('weather-language-changed',()=>{if(dialog.open){wording();sync()}});
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)sync()});
 window.addEventListener('hashchange',()=>{if(dialog.open)dialog.close()});
}
export function openWeatherCard(source){
 if(!dialog)create();if(dialog.open)return;
 getSource=source;document.getElementById('share-weather-error').textContent='';wording();dialog.showModal();sync(true);

}
