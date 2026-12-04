(function(root,factory){
 const api=factory();
 if(typeof module==='object'&&module.exports)module.exports=api;
 else root.SeaHistory=api;
})(globalThis,function(){
 'use strict';
 const HOUR=3600000,MAX_GAP=45*60000;
 function build(rows,live,now=Date.now()){
  const byTime=new Map();
  function add(row){
   const t=typeof row?.time==='string'&&/(?:Z|[+-]\d{2}:\d{2})$/.test(row.time)?Date.parse(row.time):NaN;
   if(Number.isFinite(t)&&t>=now-6*HOUR&&t<=now&&Number.isFinite(row.level)&&row.level>=-500&&row.level<=1100)
    byTime.set(t,{t,level:row.level});
  }
  for(const row of Array.isArray(rows)?rows:[])add(row);
  if(live?.station==='Pärnu'&&live.vertical_datum==='EH2000')add({time:live.observed_at_utc,level:live.level_cm});
  const points=[...byTime.values()].sort((a,b)=>a.t-b.t);
  const runs=[];
  for(const point of points){
   if(!runs.length||point.t-runs.at(-1).at(-1).t>MAX_GAP)runs.push([]);
   runs.at(-1).push(point);
  }
  return {start:now-6*HOUR,end:now,points,runs};
 }
 function render(doc,rows,live,language='et',now=Date.now(),target='sea-history',published=false){
  const chart=doc.getElementById(target+'-chart'),note=doc.getElementById(target+'-note');
  const data=build(rows,live,now),en=language==='en',locale=en?'en-GB':'et-EE';
  const last=data.points.at(-1),first=data.points[0];
  const clock=t=>new Intl.DateTimeFormat(locale,{timeZone:'Europe/Tallinn',hourCycle:'h23',hour:'2-digit',minute:'2-digit'}).format(t);
  const fmt=v=>new Intl.NumberFormat(locale,{maximumFractionDigits:1}).format(v);
  if(!last){
   note.textContent=published?(en?'No published levels in the last six hours.':'Viimase 6 tunni avaldatud näidud puuduvad.'):en?'No verified Pärnu harbour observations in the last six hours.':'Viimase 6 tunni kontrollitud Pärnu sadama mõõtmised puuduvad.';
   chart.replaceChildren();return;
  }
  const low=Math.min(...data.points.map(p=>p.level)),high=Math.max(...data.points.map(p=>p.level));
  const min=Math.floor((low-1)/5)*5,max=Math.ceil((high+1)/5)*5;
  const x=t=>42+(t-data.start)/(data.end-data.start)*284;
  const y=v=>14+(max-v)/(max-min)*87;
  const svg=(tag,attrs,text)=>{
   const node=doc.createElementNS('http://www.w3.org/2000/svg',tag);
   for(const [key,value] of Object.entries(attrs))node.setAttribute(key,String(value));
   if(text!==undefined)node.textContent=text;
   return node;
  };
  const lastLine=(published?(en?'Last published ':'Viimati avaldatud '):en?'Last observation ':'Viimane mõõtmine ')+clock(last.t)+' · '+fmt(last.level)+' cm EH2000';
  const range=first===last?(en?'One observation; no trend yet.':'Üks mõõtmine, trendi veel ei näita.'):
   clock(first.t)+'–'+clock(last.t)+' · '+fmt(low)+'…'+fmt(high)+' cm · '+data.points.length+(en?' observations':' mõõtmist');
  const change=last.level-first.level;
  const direction=change>0?(en?'Rise':'Tõus'):change<0?(en?'Fall':'Langus'):(en?'No net change':'Muutus');
  note.textContent=published?lastLine+'. '+(first===last?(en?'One published value.':'Üks avaldatud näit.'):direction+' '+fmt(Math.abs(change))+' cm ('+clock(first.t)+'–'+clock(last.t)+').') :lastLine+'. '+range;
  const fig=svg('svg',{viewBox:'0 0 338 126',role:'img','aria-label':note.textContent});
  for(const level of [min,(min+max)/2,max]){
   const yy=y(level);
   fig.append(svg('line',{x1:42,y1:yy,x2:326,y2:yy,class:'sea-grid'}),svg('text',{x:37,y:yy+3,'text-anchor':'end',class:'sea-axis'},fmt(level)+' cm'));
  }
  for(const [t,xx,anchor] of [[data.start,42,'start'],[(data.start+data.end)/2,184,'middle'],[data.end,326,'end']]){
   fig.append(svg('text',{x:xx,y:119,'text-anchor':anchor,class:'sea-axis'},clock(t)));
  }
  for(const run of data.runs){
   if(run.length>1)fig.append(svg('polyline',{points:run.map(p=>x(p.t).toFixed(1)+','+y(p.level).toFixed(1)).join(' '),class:'sea-series'}));
   for(const p of run){
    const dot=svg('circle',{cx:x(p.t).toFixed(1),cy:y(p.level).toFixed(1),r:p===last?3.5:2,class:'sea-point'});
    dot.append(svg('title',{},clock(p.t)+' · '+fmt(p.level)+' cm'));fig.append(dot);
   }
  }
  const levelLabel=(last.level>0?'+':'')+fmt(last.level)+' cm';
  const alignLeft=x(last.t)>240;
  fig.append(svg('text',{x:x(last.t)+(alignLeft?-5:5),y:y(last.level)-7,'text-anchor':alignLeft?'end':'start',class:'sea-axis','paint-order':'stroke',stroke:'#102234','stroke-width':3},levelLabel));
  chart.replaceChildren(fig);
 }
 return {build,render};
});
