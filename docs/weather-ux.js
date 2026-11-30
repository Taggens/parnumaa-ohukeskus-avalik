(() => {
 const names={parnu:'Pärnu',haademeeste:'Häädemeeste',tostamaa:'Tõstamaa',sindi:'Sindi'};
 const $=id=>document.getElementById(id),make=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
 const bar=make('div');bar.className='place-preference';
 const label=make('label','Sajuprognoosi asukoht '),select=make('select');select.id='preferred-place';select.setAttribute('aria-label','Sajuprognoosi asukoht');
 for(const [id,name] of Object.entries(names)){const option=make('option',name);option.value=id;select.append(option);}
 const forecastSelect=$('okf-model'),modelSelect=make('select'),modelLabel=make('label','12 tunni prognoosi mudel ');
 modelSelect.id='rain-model';modelSelect.setAttribute('aria-label','12 tunni prognoosi mudel');
 const models=new Set();
 for(const source of forecastSelect.options){const option=make('option',source.textContent);option.value=source.value;models.add(source.value);modelSelect.append(option);}
 let selectedModel=models.has(forecastSelect.value)?forecastSelect.value:'auto';
 function syncModel(value=forecastSelect.value){
  // Keep IDs authoritative even if a script assigns an unknown select value.
  if(models.has(value))selectedModel=value;
  forecastSelect.value=selectedModel;modelSelect.value=selectedModel;
 }
 label.append(select);modelLabel.append(modelSelect);
 bar.append(label,modelLabel,make('small','Valikud mõjutavad ainult 12 tunni ajajoont. Saju algust hinnatakse radari või ilmamudelite järgi; kaardil on kõik seirekohad.'));
 document.querySelector('#radar .rain-outlook').before(bar);
 let place='parnu';
 try{const saved=localStorage.getItem('parnu-place');if(Object.hasOwn(names,saved))place=saved;}catch{}
 function setPlace(value){
  if(!Object.hasOwn(names,value))return;place=value;select.value=value;$('okf-place').value=value;
  try{localStorage.setItem('parnu-place',value)}catch{}
  renderForecast();render();document.dispatchEvent(new Event('weather-data-updated'));
 }
 select.value=place;$('okf-place').value=place;syncModel();
 select.addEventListener('change',()=>setPlace(select.value));
 $('okf-place').addEventListener('change',()=>setPlace($('okf-place').value));
 modelSelect.addEventListener('change',()=>{syncModel(modelSelect.value);renderForecast();render();});
 // Normalize before the forecast page's existing change listener renders.
 forecastSelect.addEventListener('change',()=>syncModel(),true);
 forecastSelect.addEventListener('change',render);
 const fmtTime=t=>new Intl.DateTimeFormat((globalThis.WeatherI18n?.locale||'et-EE'),{timeZone:'Europe/Tallinn',hour12:false,hour:'2-digit',minute:'2-digit'}).format(t*1000);
 function render(){
  // Data and language updates also pick up programmatic forecast selections.
  syncModel();
  const now=Date.now()/1000;
  const model=forecastModel(place,selectedModel),rows=PrecipStart.hourlyTimeline(model,now);
  // Explicit selection may return a retained forecast. Keep its original
  // reception time and refresh failure visible beside the hourly amounts.
  const retained=model&&(model.retained_previous||model.last_poll_failed);
  const sourceTime=model?(model.retained_previous?runTimeLabel(model):'Andmed vastu võetud '+local(model.source_received_at_utc)+(model.last_poll_failed?' · viimane päring ebaõnnestus':'')):'';
  const caption=$('rain-timeline-source');
  caption.className='fineprint'+(retained?' stat-risk':'');
  caption.textContent=names[place]+' · '+(model?modelNames[model.id]:'Värske mudel puudub')+' · tunniprognoos, mitte radarimõõtmine'+(model?' · '+(retained?'⚠ ':'')+sourceTime+' (Eesti aeg)':'');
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
 renderForecast();render();
})();
