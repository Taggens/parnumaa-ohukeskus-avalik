const fs=require('node:fs');
const vm=require('node:vm');
const assert=require('node:assert/strict');
const path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../docs/index.html'),'utf8');
const sl=(a,b)=>html.slice(html.indexOf(a),html.indexOf(b,html.indexOf(a)));
const now=Date.parse('2026-12-25T13:36:00Z');
const t1='2026-12-25T09:30:00Z',t2='2026-12-25T13:25:00Z';
const sample=(t,wind,gust,mins=6)=>({observed_at_utc:t,published_at_utc:new Date(Date.parse(t)+mins*60000).toISOString(),wind_ms:wind,gust_ms:gust});
const archive={schema:'parnu-taltech-wind-day-v1',station:'Pärnu sadam',source:'TalTech',unit:'m/s',local_date:'2026-12-25',samples:[sample(t2,7.4,8.6),sample(t1,3.2,9.3),sample(t2,50,80,5)]};
const record={schema:'parnu-observation-history-v1',wind_daily_history:archive};
const context=cache=>{
 const ctx=vm.createContext({ok:v=>typeof v==='number'&&Number.isFinite(v),window:{},localStorage:{getItem:()=>JSON.stringify(cache),setItem:()=>{}},L:(et,en)=>et,time:t=>new Date(t).toISOString().slice(11,16),num:v=>v.toFixed(1),dayRow:(icon,label,value)=>`${label}: ${value};`});
 vm.runInContext(sl('const localISO=t=>','\n')+'\n'+sl('const extraExtremaSeed=','const coastalDaySources5='),ctx);return ctx;
};
const live={published_at_utc:'2026-12-25T13:31:00Z',weather:{live:{station:'Pärnu sadam',observed_at_utc:t2,wind_ms:70,gust_ms:90}}};
const fresh=context(null),old=context({date:'2026-12-25',wind:{[Date.parse(t1)]:{mean:100,gust:100}}});
const result=(c,h,n=now)=>JSON.parse(JSON.stringify(c.collectExtraExtrema(live,h,null,n)));
const a=result(fresh,record),b=result(old,record);
assert.deepEqual(a.wind,b.wind);assert.deepEqual(JSON.parse(JSON.stringify(fresh.window.v5ExtraSamples().wind)),Object.fromEntries(a.wind));assert.deepEqual(a.highestWind,[Date.parse(t2),7.4]);assert.deepEqual(a.highestGust,[Date.parse(t1),9.3]);
assert.match(fresh.dailyMoreRows(a),/7\.4 m\/s/);assert.match(fresh.dailyMoreRows(a),/9\.3 m\/s/);
for(const bad of [{...record,wind_daily_history:null},{...record,wind_daily_history:{...archive,station:'Pärnu lennujaam'}},{...record,wind_daily_history:{...archive,local_date:'2026-12-24'}},{...record,wind_daily_history:{...archive,samples:[sample(t1,5,7)]}}]){
 const r=result(old,bad);assert.equal(r.highestWind,null);assert.equal(r.highestGust,null);
}
const badRows={...record,wind_daily_history:{...archive,samples:[...archive.samples,sample('2026-12-24T21:59:00Z',60,60),sample('2026-12-25T13:35:00Z',99,99),sample(t1,99,99,31),sample(t1,true,101,8)]}};
assert.deepEqual(result(fresh,badRows).wind,a.wind);
assert.equal(result(old,record,Date.parse('2026-12-25T22:10:00Z')).highestWind,null);
console.log('OK: shared wind maxima, duplicate revisions, empty browser vs cached browser, invalid source/date/values, partial record and midnight.');
