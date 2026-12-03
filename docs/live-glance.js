(function(root,factory){
 const api=factory();
 if(typeof module==='object'&&module.exports)module.exports=api;
 else root.LiveGlance=api;
})(globalThis,function(){
 'use strict';
 const et=['põhjast','kirdest','idast','kagust','lõunast','edelast','läänest','loodest'];
 const en=['from N','from NE','from E','from SE','from S','from SW','from W','from NW'];
 const threshold=(n,min,max)=>typeof n==='number'&&Number.isFinite(n)&&n>=min&&n<=max;
 const utc=value=>typeof value==='string'&&/(?:Z|[+-]\d\d:\d\d)$/.test(value)&&Number.isFinite(Date.parse(value))?value:null;
 function readings(air,sea,confirmedTrend,language='et'){
  const observed=utc(air?.observed_at_utc);
  const seaTime=sea?.vertical_datum==='EH2000'?utc(sea.observed_at_utc):null;
  const temperature=observed&&threshold(air?.temperature_c,-70,60)?air.temperature_c:null;
  const wind=observed&&threshold(air?.wind_ms,0,100)?air.wind_ms:null;
  const direction=wind!==null&&wind>=.5&&threshold(air?.wind_direction_deg,0,360)?air.wind_direction_deg%360:null;
  const level=seaTime&&threshold(sea?.level_cm,-500,1100)?sea.level_cm:null;
  const earlier=utc(sea?.comparison_time_utc);
  const minutes=seaTime&&earlier?(Date.parse(seaTime)-Date.parse(earlier))/60000:null;
  const change=level!==null&&confirmedTrend===true&&sea?.trend_verified===true&&
     threshold(sea.change_last_hour_cm,-1100,1100)&&threshold(minutes,50,70)?sea.change_last_hour_cm:null;
  return {temperature,wind,level,observed,seaTime,
   direction:direction===null?null:(language==='en'?en:et)[Math.round(direction/45)%8],
   heading:direction===null?null:(direction+180)%360,change,minutes};
 }
 function render(doc,air,sea,confirmedTrend,lang='et'){
  const $=id=>doc.getElementById('glance-'+id);
  if(!$('title'))return;
  const english=lang==='en',locale=english?'en-GB':'et-EE';
  const value=readings(air,sea,confirmedTrend,lang);
  const fmt=(n,d=0)=>new Intl.NumberFormat(locale,{minimumFractionDigits:d,maximumFractionDigits:d}).format(n);
  const set=(id,v)=>{const e=$(id);if(e.textContent!==v)e.textContent=v};
  const fixedDate=new Intl.DateTimeFormat(locale,{timeZone:'Europe/Tallinn',day:'2-digit',month:'2-digit'});
  const fixedTime=new Intl.DateTimeFormat(locale,{timeZone:'Europe/Tallinn',hourCycle:'h23',hour:'2-digit',minute:'2-digit'});
  function timeFor(id,seen){
   const el=$(id+'-time');el.hidden=!seen;
   if(seen){
    const instant=new Date(seen);
    el.dateTime=seen;
    const label=fixedDate.format(instant)+' · '+fixedTime.format(instant);
    set(id+'-time',label);
    el.title=english?'Measured in Estonian time':'Mõõtmine Eesti ajas';
   }else{el.removeAttribute('datetime');set(id+'-time','')}
   set(id+'-source',!seen?(english?'Fresh reading unavailable':'Värske näit puudub'):
     id==='sea'?(english?'Pärnu harbour · EH2000':'Pärnu sadam · EH2000'):'TalTech · '+(english?'harbour':'sadam'));
  }
  set('title',english?'Pärnu at a glance':'Pärnu hetkeilm');
  set('temp-label',english?'Temperature':'Temperatuur');
  set('wind-label',english?'Mean wind':'Keskmine tuul');
  set('sea-label',english?'Sea level':'Meretase');
  set('temp-value',value.temperature===null?'—':fmt(value.temperature));
  set('wind-value',value.wind===null?'—':fmt(value.wind,1));
  set('sea-value',value.level===null?'—':(value.level>=0?'+':'')+fmt(value.level));
  for(const [id,n] of [['temp',value.temperature],['wind',value.wind],['sea',value.level]])$(id+'-unit').hidden=n===null;
  timeFor('temp',value.temperature===null?null:value.observed);
  timeFor('wind',value.wind===null?null:value.observed);
  timeFor('sea',value.level===null?null:value.seaTime);
  $('compass').toggleAttribute('hidden',value.heading===null);
  $('direction').hidden=value.direction===null;
  if(value.heading!==null)$('compass-arrow').style.transform='rotate('+value.heading+'deg)';
  set('direction',value.direction?(english?'Wind ':'Tuul ')+value.direction:'');
  $('sea-arrow').toggleAttribute('hidden',value.change===null);
  if(value.change===null){set('sea-change',value.level===null?'':(english?'Change not confirmed':'Muutus kinnitamata'));return}
  const up=value.change>0,down=value.change<0;
  $('sea-line').setAttribute('d',up?'M2 17 L64 3':down?'M2 3 L64 17':'M2 10 L64 10');
  const label=english?(up?'Rising':down?'Falling':'Unchanged'):(up?'Tõuseb':down?'Langeb':'Püsib');
  set('sea-change',label+' · '+(up?'+':'')+fmt(value.change,1)+' cm / '+Math.round(value.minutes)+' min');
 }
 return {readings,render};
});
