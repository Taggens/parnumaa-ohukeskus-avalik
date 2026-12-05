/* Camera identities checked against Transpordiamet's Tark Tee camera layer and TIK's public gallery.
 * The nearest Tark Tee camera for Nurme is Räägu, 3.6 km away, not the measurement site. */
(() => {
 'use strict';
 const sites={
  Audru:[549,'Audru',0],Häädemeeste:[442,'Häädemeeste',0],Ikla:[31,'Ikla',0],
  Kanaküla:[1198,'Kanaküla',0],Lihula:[42,'Lihula',0],Nurme:[118,'Räägu',3.6],
  Papiniidu:[286,'Papiniidu',0],Reiu:[87,'Reiu',0],Ristiküla:[37,'Ristiküla',0],
  Ünnaste:[32,'Ünnaste',0],Võiste:[30,'Võiste',0]
 };
 const feed='https://tik.teeilm.ee/getData.php?what=96';
 const maxAge=60*60*1000;
 let latest=null,lastCheck=0,pending=false;
 function cameraFrame(station,data,now=Date.now()){
  const entry=Object.hasOwn(sites,station)?sites[station]:null;
  if(!entry)return null;
  const [id,name,distanceKm]=entry, row=data?.[id];
  const base={name,distanceKm};
  if(!row||row.site!==id||(typeof row.sitename!=='string'||row.sitename.trim()!==name))return base;
  const observed=row.lastpicture;
  if(!Number.isSafeInteger(observed)||observed<=0||typeof row.picture_url!=='string')return base;
  if(now-observed*1000>maxAge||observed*1000-now>5*60000)return {...base,old:true};
  let url;try{url=new URL(row.picture_url);}catch{return base;}
  if(url.origin!=='https://pildid.teeilm.ee'||url.username||url.password||url.search||url.hash||
     !/^\/\d{4}\/\d{2}_\d{2}\/cam\/ee\/cam_\d+_\d+\.jpg$/.test(url.pathname)||
     !url.pathname.endsWith('/cam_'+id+'_'+observed+'.jpg'))return base;
  return {...base,url:url.href,observed};
 }
 function forStation(station){return cameraFrame(station,latest);}
 function phase(){return latest?'ready':pending||!lastCheck?'loading':'offline';}
 async function refresh(now=Date.now()){
  if(pending||now-lastCheck<5*60000)return;
  pending=true;lastCheck=now;
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),9000);
  try{
   const response=await fetch(feed,{credentials:'omit',referrerPolicy:'no-referrer',signal:controller.signal});
   if(!response.ok)throw Error('HTTP');
   const body=await response.json();
   if(body?.result!=='OK'||!body.data||typeof body.data!=='object'||Array.isArray(body.data))throw Error('data');
   latest=Object.create(null);
   for(const [id] of Object.values(sites))if(Object.hasOwn(body.data,id))latest[id]=body.data[id];
  }catch{latest=null;}
  finally{
   pending=false;clearTimeout(timer);document.dispatchEvent(new Event('road-cameras-updated'));
  }
 }
 globalThis.RoadCameras={cameraFrame,forStation,phase,refresh};
})();
