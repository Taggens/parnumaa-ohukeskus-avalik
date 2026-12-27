'use strict';
const assert=require('node:assert/strict');
const {visible,valid,delayed,archiveFrames,completeArchive}=require('../docs/opera-radar.js');
const now=1800000000;
const frame=now-300;
const p={schema:1,source:'OPERA CIRRUS',quantity:'DBZH',product:'MAX',unit:'dBZ',frame,window_start:frame-599,last_modified:frame+250,bounds:[20.8,57.3,28.7,60.05],coverage_pct:100,quality_median:0,image:'iVBORw0KGgoABC'};
const kaia=f=>({frame:f,image:'test'});
assert(valid(p));assert(visible(p,kaia(now-901),now));
assert(visible(p,kaia(now-900),now));assert(visible(p,kaia(now-600),now));assert(!visible(p,kaia(frame),now));assert(!visible(p,kaia(now-150),now));
assert(visible(p,null,now));assert(!visible(p,null,now+601));
assert(!visible(p,null,frame-1));assert(!visible({...p,last_modified:now+61},null,now));
assert(!valid({...p,quantity:'RATE'}));assert(!valid({...p,product:'AVG'}));
assert(!valid({...p,window_start:frame-300}));assert(!valid({...p,unit:'mm/h'}));
assert(!valid({...p,image:'javascript:123'}));assert(!valid({...p,coverage_pct:94.99}));
assert(!valid({...p,bounds:[20,50,27,60]}));assert(!valid({...p,quality_median:2}));
assert(valid({...p,quality_median:null}));assert(delayed(null,now));
assert(!delayed(kaia(now-899),now));assert(!visible(p,kaia(now-100),now+1200));
assert(!visible(p,kaia(now-299),now));assert(visible(p,kaia(now+10),now));
assert(visible({...p,quality_median:null},kaia(now-600),now));
assert(!visible({...p,coverage_pct:94},kaia(now-1000),now));
assert(!visible({...p,last_modified:now+121},null,now));
const earlier={...p,frame:frame-300,window_start:frame-900,last_modified:frame-50};
const invalid={...earlier,image:'javascript:123'};
const future={...p,frame:frame+300,window_start:frame-300,last_modified:now+30};
const archive={schema:1,source:'OPERA CIRRUS',frames:[p,invalid,earlier,earlier,future]};
assert.deepEqual(archiveFrames(archive,p,now).map(x=>x.frame),[earlier.frame,p.frame]);
assert.deepEqual(archiveFrames({schema:2,source:'OPERA CIRRUS',frames:[earlier]},p,now),[p]);
assert.deepEqual(archiveFrames(archive,null,now),[]);
assert.deepEqual(archiveFrames({schema:1,source:'OPERA CIRRUS',frames:[{...earlier,frame:frame-9000,window_start:frame-9600}]},p,now),[p]);
const full={schema:1,source:'OPERA CIRRUS',latest_frame:p.frame,frames:[earlier,p]};
assert(completeArchive(full,p,[earlier,p]));
assert(!completeArchive(full,p,[null,p]));
for(const frames of [[earlier],[earlier,invalid,p],[earlier,earlier,p],[p,earlier],[earlier,{...p,image:p.image+'a'}]]){
  const broken={...full,frames};
  const usable=archiveFrames(broken,p,now);
  assert.equal(usable.at(-1).frame,p.frame);
  assert(!completeArchive(broken,p,usable));
}
console.log('OPERA freshness-first UI and historical frame validation checks passed');

// CSP hashes cover HTML parser-normalized inline script text, not raw CRLF.
// A successful unit test cannot excuse a script that the browser will block.
const fs=require('node:fs');
const crypto=require('node:crypto');
const path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../docs/index.html'),'utf8').replace(/\r\n?/g,'\n');
const csp=html.match(/<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]+)"/i)?.[1];
assert(csp,'missing CSP');
const policy=csp.split(';').find(x=>x.trim().startsWith('script-src '));
assert(policy,'missing script-src');
const inline=[...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)].filter(m=>!(/\bsrc\s*=/i.test(m[1]))&&m[2].trim());
assert(inline.length>=20,'unexpected inline script count');
for(const [i,m] of inline.entries()){
  const hash=crypto.createHash('sha256').update(m[2],'utf8').digest('base64');
  assert(policy.includes("'sha256-"+hash+"'"),'inline script '+(i+1)+' not allowed by CSP: '+hash);
}
console.log(inline.length+' inline CSP hashes verified');
