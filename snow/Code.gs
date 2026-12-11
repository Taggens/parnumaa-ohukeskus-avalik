/** Install as a new standalone Apps Script project. Never publish the sheet itself. */
const PLACES = ["raekyla","rannarajoon","kesklinn","papiniidu","vandra","ulejoe","vana-parnu","audru","sauga","paikuse","sindi","reiu","uulu","haademeeste","kihnu","tostamaa","pootsi","tori","are","koonga","lihula","virtsu","tootsi","ikla","lavassaare","seljametsa","soometsa","raama","lindi","kabli","kilingi-nomme","parnu-jaagupi"];
const DAY = 86400000;
const SHEET_KEY = 'snowSheet';
function setup() {
  const prop = PropertiesService.getScriptProperties();
  if (prop.getProperty(SHEET_KEY)) return;
  const file = SpreadsheetApp.create('Pärnu Ilmakeskus · kogukonna lumemõõtmised');
  file.setSpreadsheetTimeZone('Europe/Tallinn');
  const sheet = file.getSheets()[0].setName('Mõõtmised');
  sheet.appendRow(['ID','Piirkond','Lumepaksus cm','Mõõdetud (ms)','Sisestatud (ms)','Peida (JAH)','Teatatud (ms)']);
  sheet.setFrozenRows(1);
  prop.setProperty(SHEET_KEY, file.getId());
  console.log(file.getUrl());
}
function sheet_() {
  const id = PropertiesService.getScriptProperties().getProperty(SHEET_KEY);
  if (!id) throw new Error('not_configured');
  return SpreadsheetApp.openById(id).getSheetByName('Mõõtmised');
}
function rows_(sheet) {
  const n = Math.min(1200, sheet.getLastRow()-1);
  const from = sheet.getLastRow()-n+1;
  return {from, data: n>0 ? sheet.getRange(from,1,n,7).getValues() : []};
}
function out_(data) {
  return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON);
}
function fresh_(r, now) {
  return PLACES.includes(r[1]) && Number.isInteger(r[2]) && r[2]>=0 && r[2]<=150 &&
    Number.isInteger(r[3]) && r[3]>now-DAY && r[3]<=now && !r[5];
}
function doGet() {
  try {
    const now=Date.now(), result={};
    for (const r of rows_(sheet_()).data) {
      if (!fresh_(r,now) || (result[r[1]] && result[r[1]].measured>r[3])) continue;
      result[r[1]]={id:r[0], place:r[1], cm:r[2], measured:r[3]};
    }
    return out_({schema:'community-snow-v1',ok:true, rows:Object.values(result).sort((a,b)=>b.measured-a.measured)});
  } catch(e) { return out_({ok:false,error:'unavailable'}); }
}
function doPost(e) {
  if (!e || !e.postData || e.postData.length>512) return out_({ok:false,error:'invalid'});
  let p;
  try { p=JSON.parse(e.postData.contents); } catch(_) { return out_({ok:false,error:'invalid'}); }
  if (!p || typeof p!=='object' || Array.isArray(p)) return out_({ok:false,error:'invalid'});
  const now=Date.now(), report=p.action==='report';
  if (!report && (p.action!=='submit'||!PLACES.includes(p.place)||!Number.isInteger(p.cm)||p.cm<0||p.cm>150||
      !Number.isInteger(p.measured)||p.measured<=now-DAY||p.measured>now||p.website)) return out_({ok:false,error:'invalid'});
  if (report && (typeof p.id!=='string'||!/^[a-f0-9-]{36}$/.test(p.id))) return out_({ok:false,error:'invalid'});
  const lock=LockService.getScriptLock();
  if (!lock.tryLock(3500)) return out_({ok:false,error:'busy'});
  try {
    const sheet=sheet_(), all=rows_(sheet);
    if (report) {
      const i=all.data.findIndex(r=>r[0]===p.id && fresh_(r,now));
      if (i<0) return out_({ok:false,error:'invalid'});
      if (!all.data[i][6]) sheet.getRange(all.from+i,7).setValue(now);
    } else {
      const duplicate=all.data.find(r=>r[1]===p.place&&r[2]===p.cm&&r[3]===p.measured&&!r[5]);
      if (duplicate) return out_({ok:true,id:duplicate[0]});
      if (all.data.filter(r=>r[4]>now-DAY).length>=250 ||
          all.data.filter(r=>r[1]===p.place && r[4]>now-3*60000).length>=3) return out_({ok:false,error:'rate'});
      const id=Utilities.getUuid();
      sheet.appendRow([id,p.place,p.cm,p.measured,now,'','']);
      SpreadsheetApp.flush();
      return out_({ok:true,id});
    }
    return out_({ok:true});
  } catch(_) { return out_({ok:false,error:'unavailable'}); }
  finally { lock.releaseLock(); }
}
