(function(root,factory){
 const api=factory();
 if(typeof module==='object'&&module.exports)module.exports=api;
 else root.ModelRange=api;
})(globalThis,function(){
 'use strict';
 const metrics={
  temp:{unit:'°C',bounds:[-80,65],et:'Õhutemperatuur',en:'Air temperature'},
  wind:{unit:'m/s',bounds:[0,120],et:'Keskmine tuul',en:'Mean wind'},
  gust:{unit:'m/s',bounds:[0,150],et:'Tuulepuhangud',en:'Wind gusts'},
  precip:{unit:'mm',bounds:[0,400],et:'Sademed tunni jooksul',en:'Hourly precipitation'}
 };
 const colors=['#7ddff2','#ffd078','#f59ccd','#a8e68f','#b7abfb','#ffad8b'];
 const dash=['','7 2','2 2','9 3 2 3','4 3','1 3'];
 const HOUR=3600;
 function build(models,metric,now=Date.now()/1000){
  if(!Object.hasOwn(metrics,metric))metric='temp';
  const [min,max]=metrics[metric].bounds,start=Math.floor(now/HOUR)*HOUR+HOUR;
  const times=Array.from({length:24},(_,i)=>start+i*HOUR);
  const seen=new Set(),series=[];
  for(const [index,m] of models.entries()){
   if(!m||typeof m.id!=='string'||seen.has(m.id)||!Array.isArray(m.hours))continue;
   seen.add(m.id);
   const hours=new Map(),duplicate=new Set();
   for(const h of m.hours){
    if(!h||!Number.isInteger(h.t)||h.t%HOUR!==0||h.t<start||h.t>times.at(-1))continue;
    if(hours.has(h.t))duplicate.add(h.t);
    const v=h[metric];
    hours.set(h.t,Number.isFinite(v)&&v>=min&&v<=max?v:null);
   }
   for(const t of duplicate)hours.delete(t);
   const values=times.map(t=>hours.get(t)??null);
   if(values.some(v=>v!==null))series.push({id:m.id,name:m.name||m.id,index,values,includeRange:m.retained_previous!==true&&m.last_poll_failed!==true});
  }
  const span=times.map((time,i)=>{
   const available=series.filter(s=>s.includeRange&&s.values[i]!==null);
   if(available.length<2)return null;
   const values=available.map(s=>s.values[i]);
   return {i,time,count:available.length,key:available.map(s=>s.id).join('|'),min:Math.min(...values),max:Math.max(...values)};
  });
  const bands=[];
  for(const point of span){
   if(!point)continue;
   const last=bands.at(-1)?.at(-1);
   if(!last||last.i+1!==point.i||last.key!==point.key)bands.push([]);
   bands.at(-1).push(point);
  }
  return {times,series,span,bands};
 }
 function render(doc,models,metric,language='et',now=Date.now()/1000){
  if(!Object.hasOwn(metrics,metric))metric='temp';
  const en=language==='en',locale=en?'en-GB':'et-EE',kind=metrics[metric];
  const chart=doc.getElementById('model-range-chart'),legend=doc.getElementById('model-range-legend');
  const status=doc.getElementById('model-range-status'),toggle=doc.getElementById('model-range-toggle');
  const slider=doc.getElementById('model-range-hour'),reading=doc.getElementById('model-range-hour-summary');
  if(!chart)return;
  const data=build(models,metric,now);
  const values=data.series.flatMap(s=>s.values.filter(v=>v!==null));
  const suggested=en?'No comparable forecasts to display.':'Võrreldavaid prognoose pole praegu kuvada.';
  legend.replaceChildren();
  status.textContent=values.length?(en?data.series.length+' of 6 models · next 24 hours · Estonian time':data.series.length+' mudelit 6-st · järgmised 24 tundi · Eesti aeg'):suggested;
  toggle.disabled=!data.span.some(Boolean);
  slider.disabled=!values.length;
  if(!values.length){chart.replaceChildren();reading.textContent='';return}
  const index=Math.max(0,Math.min(23,parseInt(slider.value,10)||0));
  const number=v=>new Intl.NumberFormat(locale,{maximumFractionDigits:1}).format(v);
  const time=(v,full=false)=>new Intl.DateTimeFormat(locale,{timeZone:'Europe/Tallinn',hourCycle:'h23',hour:'2-digit',minute:'2-digit',...(full?{day:'2-digit',month:'2-digit'}:{})}).format(v*1000);
  const current=data.span[index],lines=data.series.filter(s=>s.values[index]!==null);
  const stamp=time(data.times[index],true);
  let picked=current?(en?' · model range ':' · mudelite vahemik ')+number(current.min)+'–'+number(current.max)+' '+kind.unit+' ('+current.count+(en?' models)':' mudelit)'):
   en?' · no range from at least two fresh models':' · vähemalt kahe värske mudeli vahemik puudub';
  if(!toggle.checked)picked='';
  reading.textContent=stamp+picked+' · '+(lines.length?lines.map(s=>s.name+': '+number(s.values[index])+' '+kind.unit).join(' · '):(en?'No model values for this hour.':'Selle tunni mudelinäidud puuduvad.'));
  slider.setAttribute('aria-valuetext',stamp);
  const svg=(tag,attrs,text)=>{
   const node=doc.createElementNS('http://www.w3.org/2000/svg',tag);
   for(const [key,value] of Object.entries(attrs))node.setAttribute(key,String(value));
   if(text!==undefined)node.textContent=text;
   return node;
  };
  const lower=Math.min(...values),upper=Math.max(...values);
  let step=(upper-lower)/4||1;
  const scale=10**Math.floor(Math.log10(step));
  step=([1,2,2.5,5,10].find(v=>v>=step/scale)||10)*scale;
  const ymin=Math.floor(lower/step)*step,ymax=Math.max(ymin+step,Math.ceil(upper/step)*step);
  const width=Math.max(225,Math.min(850,chart.clientWidth||568));
  const right=width-17,x=i=>42+i/23*(right-42);
  const y=v=>18+(ymax-v)/(ymax-ymin)*176;
  const fig=svg('svg',{viewBox:'0 0 '+width+' 222',role:'img','aria-label':kind[language==='en'?'en':'et']+' · '+status.textContent});
  for(let i=0;i<=(ymax-ymin)/step+.001;i++){
   const v=ymin+i*step,yy=y(v);
   fig.append(svg('line',{x1:42,y1:yy,x2:right,y2:yy,class:'model-range-grid'}),svg('text',{x:36,y:yy+4,'text-anchor':'end',class:'model-range-axis'},number(v)));
  }
  fig.append(svg('text',{x:42,y:13,class:'model-range-axis'},kind.unit));
  for(const i of width<380?[0,8,16,23]:[0,6,12,18,23])
   fig.append(svg('text',{x:x(i),y:214,'text-anchor':i===0?'start':i===23?'end':'middle',class:'model-range-axis'},time(data.times[i])));
  if(toggle.checked)for(const run of data.bands){
   if(run.length===1){
    const p=run[0];fig.append(svg('line',{x1:x(p.i),y1:y(p.min),x2:x(p.i),y2:y(p.max),class:'model-range-single'}));continue;
   }
   const side=(points,key)=>points.map(p=>x(p.i)+','+y(p[key])).join(' ');
   fig.append(svg('polygon',{points:side(run,'max')+' '+side([...run].reverse(),'min'),class:'model-range-band'}));
  }
  fig.append(svg('line',{x1:x(index),y1:18,x2:x(index),y2:194,class:'model-range-cursor'}));
  for(const series of data.series){
   const color=colors[series.index%colors.length],pattern=dash[series.index%dash.length];
   const item=doc.createElement('span'),marker=doc.createElement('i');
   marker.style.color=color;marker.style.borderTopStyle=pattern?'dashed':'solid';marker.setAttribute('aria-hidden','true');
   item.append(marker,series.name);legend.append(item);
   let path='',previous=false;
   for(const [i,v] of series.values.entries()){
    if(v===null){previous=false;continue}
    path+=(previous?'L':'M')+x(i).toFixed(1)+' '+y(v).toFixed(1)+' ';
    if(!previous&&series.values[i+1]==null)fig.append(svg('circle',{cx:x(i),cy:y(v),r:2,fill:color}));
    previous=true;
   }
   fig.append(svg('path',{d:path.trim(),stroke:color,'stroke-dasharray':pattern,class:'model-range-series'}));
   if(series.values[index]!==null)fig.append(svg('circle',{cx:x(index),cy:y(series.values[index]),r:3,fill:color}));
  }
  chart.replaceChildren(fig);
 }
 return {build,render};
});
