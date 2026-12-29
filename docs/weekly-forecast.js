/* Weekly estimates are a separate display-only field; never use for alerts. */
(function(root){
  'use strict';
  const modelNames={ecmwf_ifs025:'ECMWF IFS',gfs_global:'NOAA GFS'};
  const shortNames={ecmwf_ifs025:'IFS',gfs_global:'GFS'};
  const placeNames={parnu:'Pärnu',haademeeste:'Häädemeeste',tostamaa:'Tõstamaa',sindi:'Sindi'};
  const zone='Europe/Tallinn';
  const finite=(v,min,max)=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max;
  function localDate(ms){
    const p=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(ms));
    const pick=t=>p.find(x=>x.type===t)?.value;
    return pick('year')+'-'+pick('month')+'-'+pick('day');
  }
  function nextDates(now){
    const start=Date.parse(localDate(now)+'T00:00:00Z');
    return Array.from({length:7},(_,i)=>new Date(start+(i+1)*86400000).toISOString().slice(0,10));
  }
  function checkSource(m,now){
    if(!m||!Object.hasOwn(modelNames,m.id)||typeof m.source_received_at_utc!=='string'||
      !/(?:Z|[+-]00:00)$/.test(m.source_received_at_utc)||m.retained_previous===true||m.last_poll_failed===true)return false;
    const t=Date.parse(m.source_received_at_utc),age=now-t;
    return Number.isFinite(t)&&age>=-300000&&age<=4*3600000&&m.days&&typeof m.days==='object'&&!Array.isArray(m.days);
  }
  function read(weekly,place,now){
    const dates=nextDates(now);
    let sources=[];
    if(weekly?.schema==='parnu-weekly-v1'&&weekly.timezone===zone&&Object.hasOwn(placeNames,place)){
      const models=weekly.places?.[place];
      if(Array.isArray(models)&&models.length<=Object.keys(modelNames).length){
        const counts=new Map();
        for(const m of models)counts.set(m?.id,(counts.get(m?.id)||0)+1);
        sources=models.filter(m=>checkSource(m,now)&&counts.get(m.id)===1);
      }
    }
    const rows=dates.map((date,index)=>{
      const result={date,index:index+1,temp:[],precip:[],gust:[],ids:[]};
      for(const m of sources){
        if(!Object.hasOwn(m.days,date))continue;
        const d=m.days[date];
        if(!d||![23,24,25].includes(d.hours))continue;
        let has=false;
        if(finite(d.temp_min_c,-90,65)&&finite(d.temp_max_c,-90,65)&&d.temp_min_c<=d.temp_max_c){
          result.temp.push({id:m.id,lo:d.temp_min_c,hi:d.temp_max_c});has=true;
        }
        if(finite(d.precip_sum_mm,0,350*d.hours)){
          result.precip.push({id:m.id,lo:d.precip_sum_mm,hi:d.precip_sum_mm});has=true;
        }
        if(finite(d.gust_max_ms,0,125)){
          result.gust.push({id:m.id,lo:d.gust_max_ms,hi:d.gust_max_ms});has=true;
        }
        if(has)result.ids.push(m.id);
      }
      return result;
    });
    const contributing=new Set(rows.flatMap(r=>r.ids));
    return {rows,sources:sources.filter(m=>contributing.has(m.id))};
  }
  function render(doc,weekly,place,now,language='et'){
    const section=doc.getElementById('okf-weekly');
    if(!section)return;
    const en=language==='en',locale=en?'en-GB':'et-EE',tr=(et,english)=>en?english:et;
    const el=(parent,tag,value,cls)=>{const n=doc.createElement(tag);if(cls)n.className=cls;if(value!==undefined)n.textContent=value;parent.append(n);return n};
    const set=(id,value)=>{const n=doc.getElementById(id);if(n)n.textContent=value};
    const {rows,sources}=read(weekly,place,now);
    set('okf-weekly-title',tr('7 päeva ilmaprognoos','7-day weather outlook')+' · '+(placeNames[place]||'—'));
    set('okf-weekly-subtitle',tr('Homsest alates · Eesti kalenderpäevad · eraldi pikema vaate mudelid',
      'From tomorrow · Estonian calendar days · separate longer-range models'));
    set('okf-weekly-note',tr('4.–7. päeva prognoos on ebakindlam. Temperatuur on mudelite ööpäevane min…max; sademete ja puhangute vahemik näitab mudelite erinevust, mitte tõenäosust. Sadu on ööpäeva summa; kriips tähendab, et täielik näit puudub.',
      'Days 4–7 are more uncertain. Temperature shows the models’ daily min…max; precipitation and gust ranges show model differences, not probabilities. Precipitation is a daily total; a dash means a complete estimate is unavailable.'));
    set('okf-weekly-day-title',tr('Päev','Day'));
    set('okf-weekly-temp-title',tr('Min…max °C','Min…max °C'));
    set('okf-weekly-rain-title',tr('Sadu mm','Precip. mm'));
    set('okf-weekly-gust-title',tr('Puhang m/s','Gust m/s'));
    set('okf-weekly-info',sources.length?sources.map(m=>modelNames[m.id]+' · '+tr('saadud ','received ')+
      new Intl.DateTimeFormat(locale,{timeZone:zone,day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(m.source_received_at_utc))).join(' · ')+
      ' · '+tr('Lähtejooksu aeg kinnitamata.','Run time unverified.'):
      tr('Värsked tervete päevade prognoosiandmed puuduvad.','No fresh full-day forecast data.'));
    const body=doc.getElementById('okf-weekly-rows');if(!body)return;
    body.replaceChildren();
    const dateFormat=new Intl.DateTimeFormat(locale,{timeZone:'UTC',weekday:'short',day:'2-digit',month:'2-digit'});
    const fmt=v=>v.toLocaleString(locale,{maximumFractionDigits:1,minimumFractionDigits:0});
    const range=list=>{
      if(!list.length)return '—';
      const lo=Math.min(...list.map(x=>x.lo)),hi=Math.max(...list.map(x=>x.hi));
      return lo===hi?fmt(lo):fmt(lo)+'…'+fmt(hi);
    };
    function metric(row,list){
      const td=el(row,'td',range(list));
      if(list.length){
        // Keep the source count visible per field, including fields missing from one model.
        const names=list.map(x=>shortNames[x.id]).join(' / ');
        el(td,'small',names,'weekly-models');
        td.title=list.map(x=>modelNames[x.id]+': '+range([x])).join(' · ');
      }
    }
    for(const entry of rows){
      const row=el(body,'tr',undefined,entry.index>=4?'weekly-later':'');
      const day=el(row,'th',dateFormat.format(new Date(entry.date+'T12:00:00Z')));
      day.scope='row';
      if(entry.ids.length)el(day,'small',entry.ids.length+' '+tr(entry.ids.length===1?'mudel':'mudelit',entry.ids.length===1?'model':'models'),'weekly-models');
      metric(row,entry.temp);metric(row,entry.precip);metric(row,entry.gust);
    }
  }
  const api={read,render,nextDates};
  if(typeof module==='object'&&module.exports)module.exports=api;
  root.WeeklyForecast=api;
})(typeof globalThis!=='undefined'?globalThis:this);
