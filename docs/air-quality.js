(() => {
 'use strict';
 const maxAge=3*60*60*1000;
 const pollutants=[
  ['pm10','PM₁₀','Peenosakesed PM₁₀','PM₁₀ particles'],
  ['no2','NO₂','Lämmastikdioksiid','Nitrogen dioxide'],
  ['o3','O₃','Osoon','Ozone']
 ];
 // Source: https://ohuseire.ee/api/indicator/et?type=INDICATOR
 // EKUK uses a strict comparison: the exact boundary stays in the lower class.
 const limits={pm10:[25,50,75,100],no2:[50,75,150,200],o3:[50,75,120,180]};
 const ratings=[
  ['Väga hea','Very good'],['Hea','Good'],['Keskmine','Moderate'],
  ['Halb','Poor'],['Väga halb','Very poor']
 ];
 const doc=globalThis.document, card=doc.getElementById('live-air-quality');
 if(!card)return;
 const title=card.querySelector('h3'), list=card.querySelector('dl'), note=card.querySelector('.air-quality-status'),
 source=card.querySelector('a');
 const lang=()=>doc.documentElement.lang==='en'?'en':'et';
 const choose=(et,en)=>lang()==='en'?en:et;
 const time=(stamp)=>new Intl.DateTimeFormat(lang()==='en'?'en-GB':'et-EE',{
  timeZone:'Europe/Tallinn',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'
 }).format(stamp);
 let data={}, busy=false, lastFetch=0;
 function render(){
  const now=Date.now();
  title.textContent=choose('Õhukvaliteet · Pärnu kesklinn','Air quality · Central Pärnu');
  source.textContent=choose('Skaala: Õhuseire.ee ↗','Scale: Õhuseire.ee ↗');
  card.querySelector('.air-quality-location').textContent=choose('EKUK · Endla teatri juures','EKUK · Near Endla Theatre');
  let fresh=0, stale=0;
  const rows=pollutants.map(([key,label,et,en])=>{
   const reading=data[key];
   const when=Date.parse(reading?.observed_at_utc);
   const elapsed=now-when;
   const valid=Number.isFinite(reading?.ug_m3)&&reading.ug_m3>=0&&elapsed>=0;
   const current=valid&&elapsed<=maxAge;
   if(current)fresh++;else if(valid)stale++;
   const row=doc.createElement('div'), labelEl=doc.createElement('dt'), value=doc.createElement('dd'), measured=doc.createElement('small');
   labelEl.textContent=label;labelEl.title=choose(et,en);
   labelEl.setAttribute('aria-label',choose(et,en));
   value.textContent=current?new Intl.NumberFormat(lang(),{minimumFractionDigits:1,maximumFractionDigits:1}).format(reading.ug_m3)+' µg/m³':'—';
   const rating=doc.createElement('span');
   rating.className='air-quality-rating';
   if(current){
    const level=limits[key].filter(limit=>reading.ug_m3>limit).length;
    row.dataset.level=String(level+1);
    rating.textContent=choose(...ratings[level]);
   }else{
    rating.textContent=valid?choose('Aegunud','Stale'):choose('Näit puudub','No reading');
   }
   measured.textContent=valid?time(when):'';
   row.append(labelEl,value,rating,measured);
   return row;
  });
  list.replaceChildren(...rows);
  note.textContent= fresh===3?choose('Tunninäidud · Eesti aeg','Hourly readings · Estonian time'):
    fresh?choose('Osa tunninäite puudub või on aegunud · Eesti aeg','Some readings are missing or stale · Estonian time'):
    stale?choose('Värsked tunninäidud puuduvad · Eesti aeg','No fresh hourly readings · Estonian time'):
    choose('Jaama näidud pole praegu saadaval.','Station readings are currently unavailable.');
 }
 async function refresh(force=false){
  if(busy||(!force&&Date.now()-lastFetch<300000))return;
  busy=true;lastFetch=Date.now();
  try{
   const response=await fetch('./data/air-quality.json?v='+lastFetch,{cache:'no-store',signal:AbortSignal.timeout(6000)});
   if(!response.ok)throw new Error('Station data unavailable');
   const next=await response.json();
   if(next?.schema!=='parnu-air-quality-v1'||next.station_id!==37||!next.readings||typeof next.readings!=='object')return;
   data=next.readings;
  }catch{}finally{busy=false;render()}
 }
 function update(){
  if(!doc.hidden&&doc.getElementById('live')?.classList.contains('active')){render();refresh()}
 }
 doc.addEventListener('weather-language-changed',render);
 doc.addEventListener('weather-section-changed',update);
 doc.addEventListener('visibilitychange',update);
 doc.addEventListener('public-data-refresh',()=>{if(doc.getElementById('live')?.classList.contains('active'))refresh(true)});
 setInterval(update,60000);
 render();update();
})();
