(function(root,factory){
 const api=factory();
 if(typeof module==='object'&&module.exports)module.exports=api;
 else root.RiverTrend=api;
})(globalThis,function(){
 'use strict';
 const HOUR=3600000,WINDOW=72;
 function build(rows,now=Date.now()){
  const byTime=new Map(),conflicts=new Set();
  for(const p of Array.isArray(rows)?rows:[]){
   const time=typeof p?.t==='string'&&/(?:Z|[+-]\d{2}:\d{2})$/.test(p.t)?Date.parse(p.t):NaN;
   if(!Number.isFinite(time)||time%HOUR!==0||time>now||!Number.isFinite(p.cm)||p.cm< -5000||p.cm>30000)continue;
   if(byTime.has(time)&&byTime.get(time)!==p.cm)conflicts.add(time);
   byTime.set(time,p.cm);
  }
  for(const time of conflicts)byTime.delete(time);
  if(!byTime.size)return {latest:null,points:[],runs:[],change:null,old:false};
  const end=Math.max(...byTime.keys()),start=end-(WINDOW-1)*HOUR;
  const points=[],runs=[];
  for(let t=start;t<=end;t+=HOUR){
   if(!byTime.has(t))continue;
   const point={t,cm:byTime.get(t)};
   const last=runs.at(-1)?.at(-1);
   if(!last||point.t-last.t!==HOUR)runs.push([]);
   runs.at(-1).push(point);points.push(point);
  }
  const latest=points.at(-1),old=now-latest.t>48*HOUR;
  const since=end-24*HOUR,previous=byTime.get(since);
  const recentCoverage=points.filter(p=>p.t>=since).length;
  const delta=Number.isFinite(previous)&&recentCoverage>=18&&!old?Math.round((latest.cm-previous)*10)/10:null;
  return {start,end,latest,points,runs,change:delta===0?0:delta,old};
 }
 function render(doc,host,data,language='et',operational=false){
  if(!data.latest)return;
  const en=language==='en',locale=en?'en-GB':'et-EE';
  const low=Math.min(...data.points.map(p=>p.cm)),high=Math.max(...data.points.map(p=>p.cm));
  const pad=Math.max(1,(high-low)*.12),floor=Math.floor(low-pad),ceil=Math.ceil(high+pad);
  const number=v=>new Intl.NumberFormat(locale,{maximumFractionDigits:1}).format(v);
  const date=t=>new Intl.DateTimeFormat(locale,{timeZone:'Europe/Tallinn',day:'2-digit',month:'2-digit',hour:'2-digit',hourCycle:'h23',minute:'2-digit'}).format(t);
  const svg=(tag,attrs,text)=>{
   const node=doc.createElementNS('http://www.w3.org/2000/svg',tag);
   for(const [key,value] of Object.entries(attrs))node.setAttribute(key,String(value));
   if(text!==undefined)node.textContent=text;
   return node;
  };
  const x=t=>42+(t-data.start)/(data.end-data.start)*268;
  const y=v=>9+(ceil-v)/(ceil-floor)*76;
  const label=(operational?(en?'Operational table · ':'Operatiivtabel · '):(en?'Historical hourly means · ':'Ajaloolised tunnikeskmised · '))+date(data.start)+' – '+date(data.end)+
   ' · '+data.points.length+'/'+(operational?Math.round((data.end-data.start)/HOUR)+1:WINDOW)+' · '+number(low)+'…'+number(high)+' cm';
  const fig=svg('svg',{viewBox:'0 0 322 113',role:'img','aria-label':label,class:'rivers-chart river-trend-chart'});
  for(const value of [floor,ceil]){
   const yy=y(value);
   fig.append(svg('line',{x1:42,y1:yy,x2:310,y2:yy,class:'river-trend-axis-line'}),svg('text',{x:38,y:yy+3,'text-anchor':'end',class:'river-trend-axis'},number(value)+' cm'));
  }
  const midpoint=data.start+Math.round((data.end-data.start)/2/HOUR)*HOUR;
  for(const [t,pos,align] of [[data.start,42,'start'],[midpoint,x(midpoint),'middle'],[data.end,310,'end']]){
   if(align==='middle'&&(t<=data.start||t>=data.end))continue;
   const stamp=svg('text',{x:pos,y:103,'text-anchor':align,class:'river-trend-axis'},date(t));
   fig.append(stamp);
  }
  for(const run of data.runs){
   if(run.length>1)fig.append(svg('polyline',{points:run.map(p=>x(p.t).toFixed(1)+','+y(p.cm).toFixed(1)).join(' '),class:'river-trend-line'}));
   for(const p of run){
    if(run.length!==1&&p!==data.latest)continue;
    const dot=svg('circle',{cx:x(p.t),cy:y(p.cm),r:2.6,class:'river-trend-point'});
    dot.append(svg('title',{},date(p.t)+' · '+number(p.cm)+' cm'));fig.append(dot);
   }
  }
  host.append(fig);
 }
 return {build,render};
});
