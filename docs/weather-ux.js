(() => {
 const names={parnu:'Pärnu',haademeeste:'Häädemeeste',tostamaa:'Tõstamaa',sindi:'Sindi'};
 const targets={parnu:'Pärnu linn',haademeeste:'Häädemeeste',tostamaa:'Tõstamaa',sindi:'Sindi'};
 const $=id=>document.getElementById(id),make=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
 const bar=make('div');bar.className='place-preference';
 const label=make('label','Sajuprognoosi asukoht '),select=make('select');select.id='preferred-place';select.setAttribute('aria-label','Sajuprognoosi asukoht');
 for(const [id,name] of Object.entries(names)){const option=make('option',name);option.value=id;select.append(option);}
 label.append(select);bar.append(label,make('small','Valik mõjutab 12 tunni sajuprognoosi. Kaardil on näha kõik seirekohad.'));
 document.querySelector('#radar .rain-outlook').before(bar);
 let place='parnu',radar=null;
 try{const saved=localStorage.getItem('parnu-place');if(names[saved])place=saved;}catch{}
 function setPlace(value){
  if(!names[value])return;place=value;select.value=value;$('okf-place').value=value;
  try{localStorage.setItem('parnu-place',value)}catch{}
  renderForecast();render();document.dispatchEvent(new Event('weather-data-updated'));
 }
 select.value=place;$('okf-place').value=place;
 select.addEventListener('change',()=>setPlace(select.value));
 $('okf-place').addEventListener('change',()=>setPlace($('okf-place').value));
 $('okf-model').addEventListener('change',render);
 const fmtTime=t=>new Intl.DateTimeFormat((globalThis.WeatherI18n?.locale||'et-EE'),{timeZone:'Europe/Tallinn',hour12:false,hour:'2-digit',minute:'2-digit'}).format(t*1000);
 function render(){
  const now=Date.now()/1000,reading=air(),outlook=PrecipStart.estimate(radar,state,targets[place],now);
  const summary=$('quick-weather');summary.replaceChildren();
  function chip(label,value){const box=make('div');box.append(make('small',label),make('strong',value));summary.append(box);}
  chip('Pärnu sadam · mõõdetud õhk',reading?temp(reading.temperature_c):'Värske näit puudub');
  chip('Pärnu sadam · mõõdetud tuul',reading?wind(reading.wind_ms)+' · puhang '+wind(reading.gust_ms):'Värske näit puudub');
  let onset=outlook.kind==='ongoing'?'Sadu võib olla alanud':outlook.kind==='no_start'?'Algust 24 h jooksul ei leitud':'Hinnang puudub';
  if(outlook.kind==='model'||outlook.kind==='radar')onset=(outlook.start<=now?'Praegune tund':fmtTime(outlook.start))+'–'+fmtTime(outlook.end)+' · '+(outlook.kind==='radar'?'radar':'mudel');
  chip(names[place]+' · võimalik sajualgus',onset);
  const status=make('p',$('live-situation-title')?.textContent||'Ilmaolukorra kontroll ootel.');status.className='quick-status';summary.append(status);
  const model=forecastModel(place,$('okf-model').value),rows=PrecipStart.hourlyTimeline(model,now);
  const caption=$('rain-timeline-source');caption.textContent=names[place]+' · '+(model?modelNames[model.id]:'Värske mudel puudub')+' · tunniprognoos, mitte radarimõõtmine';
  const timeline=$('rain-timeline');timeline.replaceChildren();
  for(const h of rows){
   const cell=make('div');cell.className='rain-hour'+(h.precip===null?' missing':'');
   const amount=h.precip===null?'—':fmt(h.precip,1)+' mm';
   cell.append(make('time',fmtTime(h.t)),make('strong',amount));
   const meter=make('span');meter.className='rain-meter';meter.style.height=(h.precip===null?0:Math.min(36,2+h.precip*10))+'px';cell.append(meter);
   cell.append(make('small',h.precip===null?'Andmed puuduvad':h.precip<0.1?'Alla 0,1 mm':h.type||'Saju liik teadmata'));timeline.append(cell);
  }
 }
 document.addEventListener('weather-data-updated',render);
 document.addEventListener('weather-language-changed',render);
 document.addEventListener('radar-data-updated',e=>{radar=e.detail;render();});
 renderForecast();render();
})();
