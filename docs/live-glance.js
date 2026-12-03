(function(root,factory){
 const api=factory();
 if(typeof module==='object'&&module.exports)module.exports=api;
 else root.LiveGlance=api;
})(globalThis,function(){
 'use strict';
 function windHeading(air){
  const speed=air?.wind_ms,direction=air?.wind_direction_deg;
  return Number.isFinite(speed)&&speed>=.5&&speed<=100&&
    Number.isFinite(direction)&&direction>=0&&direction<=360?(direction+180)%360:null;
 }
 function seaPath(change){
  return !Number.isFinite(change)?null:change>0?'M2 17 L64 3':change<0?'M2 3 L64 17':'M2 10 L64 10';
 }
 function renderWind(doc,air){
  const icon=doc.getElementById('glance-compass'),heading=windHeading(air);
  icon.toggleAttribute('hidden',heading===null);
  if(heading!==null)doc.getElementById('glance-compass-arrow').style.transform='rotate('+heading+'deg)';
 }
 function renderSea(doc,change){
  const graph=doc.getElementById('glance-sea-arrow'),path=seaPath(change);
  graph.toggleAttribute('hidden',path===null);
  if(path!==null)doc.getElementById('glance-sea-line').setAttribute('d',path);
 }
 return {windHeading,seaPath,renderWind,renderSea};
});
