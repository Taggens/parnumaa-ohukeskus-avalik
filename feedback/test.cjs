const vm=require('node:vm');
const fs=require('node:fs');
const assert=require('node:assert/strict');

let assertions=0;
function equal(actual,expected,message) {
  assertions++;
  assert.equal(actual,expected,message);
}
function match(actual,expected,message) {
  assertions++;
  assert.match(actual,expected,message);
}
function throws(fn,expected,message) {
  assertions++;
  assert.throws(fn,expected,message);
}
const minute=60*1000;
const day=1440*minute;
const start=Date.parse('2026-12-23T12:00:00Z');
const source=fs.readFileSync(__dirname+'/Code.gs','utf8');
const ok={Leht:'Live-ilm',Teema:'Teata veast','Sõnum':'Poolik hoiatus'};

function harness() {
  let now=start;
  let locked=false, lockAllows=true, lockThrows=false, openThrows=false,
      appendThrows=false, flushThrows=false;
  const rows=[['Aeg','Leht','Teema','Sõnum']];
  const calls={tryLock:0,release:0,open:0,append:0,flush:0,readAll:0,range:[]};
  const sheet={
    getLastRow() {
      assert.equal(locked,true,'row count must be locked');
      return rows.length;
    },
    getRange(first,col,count,width) {
      assert.equal(locked,true,'range read must be locked');
      calls.range.push([first,col,count,width]);
      assert(count<=60,'bounded read');
      return {getValues:()=>rows.slice(first-1,first-1+count)};
    },
    appendRow(row) {
      assert.equal(locked,true,'append must be locked');
      calls.append++;
      if(appendThrows)throw Error('SECRET-APPEND-DETAILS');
      rows.push(row);
    },
    getDataRange() {
      calls.readAll++;
      return {getValues:()=>rows.slice()};
    }
  };
  class TestDate extends Date {
    constructor(...args){ super(...(args.length?args:[now])); }
    static now(){return now;}
  }
  const context=vm.createContext({
    Date:TestDate,
    PropertiesService:{getScriptProperties:()=>({getProperty:key=>({sheet:'sheet-id',reader:'private-test-key'}[key])})},
    SpreadsheetApp:{
      openById(id){assert.equal(id,'sheet-id'); calls.open++;if(openThrows)throw Error('SECRET-OPEN-DETAILS');return {getSheets:()=>[sheet]};},
      flush(){assert.equal(locked,true,'flush must occur before unlock');calls.flush++;if(flushThrows)throw Error('SECRET-FLUSH-DETAILS');}
    },
    LockService:{getScriptLock:()=>({
      tryLock(ms){calls.tryLock++;assert(ms<=2000);if(lockThrows)throw Error('SECRET-LOCK-DETAILS');
        if(!lockAllows)return false;assert.equal(locked,false);locked=true;return true;},
      releaseLock(){calls.release++;assert.equal(locked,true);locked=false;}
    })},
    HtmlService:{createHtmlOutput(html){return {html,setTitle(title){this.title=title;return this;},addMetaTag(){return this;}}}},
    ContentService:{MimeType:{JSON:'json'},createTextOutput(text){return {text,setMimeType(mime){this.mime=mime;return this;}}}}
  });
  vm.runInContext(source,context);
  function request(fields, overrides={}) {
    const params=new URLSearchParams(fields);
    const contents=params.toString();
    return {
      parameter:Object.fromEntries(params),
      postData:{length:Buffer.byteLength(contents,'utf8'),contents,type:'application/x-www-form-urlencoded'},
      ...overrides
    };
  }
  const post=(fields=ok,overrides)=>context.doPost(request(fields,overrides));
  function raw(body,type='application/x-www-form-urlencoded',overrides={}){
    return context.doPost({parameter:{},postData:{contents:body,length:Buffer.byteLength(body,'utf8'),type},...overrides});
  }
  function seed(time,message='old',page='Live-ilm',topic='Muu'){
    rows.push([new TestDate(time),page,topic,message]);
  }
  return {context,request,post,raw,seed,rows,calls,
    set time(t){now=t;},get time(){return now;},
    set lockAllows(v){lockAllows=v;},set lockThrows(v){lockThrows=v;},
    set openThrows(v){openThrows=v;},set appendThrows(v){appendThrows=v;},
    set flushThrows(v){flushThrows=v;},get locked(){return locked;}};
}

{
  const h=harness();
  const out=h.post();
  match(out.html,/Sinu sõnum on salvestatud/);
  equal(h.rows.length,2);
  equal(h.rows[1][0].getTime(),start);
  equal(h.rows[1][1],ok.Leht);
  equal(h.rows[1][2],ok.Teema);
  equal(h.rows[1][3],ok['Sõnum']);
  equal(h.calls.tryLock,1);
  equal(h.calls.flush,1);
  equal(h.calls.release,1);
  equal(h.locked,false);
  equal(h.calls.readAll,0);
  match(h.post({...ok,'Sõnum':'  Poolik hoiatus  '}).html,/juba salvestatud/);
  equal(h.rows.length,2);
  equal(h.calls.release,2,'duplicate releases lock');
  match(h.post({...ok,Teema:'Muu'}).html,/Sinu sõnum on salvestatud/);
  h.time=start+10*minute;
  match(h.post().html,/Sinu sõnum on salvestatud/,'same feedback can be sent after 10 minutes');
  equal(h.rows.length,4);
}
{
  const h=harness();
  const body=h.request(ok).postData.contents;
  const invalid=[
    h.context.doPost(undefined),h.context.doPost({}),
    h.raw(body,'application/json'),
    h.raw(body,'text/plain'),
    h.raw(body,'application/x-www-form-urlencoded',{queryString:'Leht=foo'}),
    h.raw(body+'&Leht=Teeolud'),
    h.raw(body+'&unexpected=x'),
    h.raw('Leht=Live-ilm&Leht=Live-ilm&Teema=Muu'),
    h.raw('Leht=Live-ilm&Teema=Muu&S%C3%B5num=%ZZ'),
    h.raw('Leht=Live-ilm&Teema=Muu&S%C3%B5num=%FF'),
    h.raw('Leht=Live-ilm&Teema=Muu&S%C3%B5num'),
    h.raw('Leht=Live-ilm&Teema=Muu&__proto__=x'),
    h.raw(body,'application/x-www-form-urlencoded',{postData:{contents:body,type:'application/x-www-form-urlencoded',length:60*1024}}),
    h.raw(body+'&'+'x'.repeat(48*1024)),
    h.post({...ok,Leht:'not allowed'}),
    h.post({...ok,Teema:'not allowed'}),
    h.post({...ok,'Sõnum':'   '}),
    h.post({...ok,'Sõnum':'õ'.repeat(4001)}),
    h.post({...ok,'Sõnum':'foo\0bar'})
  ];
  for(const out of invalid)match(out.html,/Kontrolli tagasisidet/);
  equal(h.rows.length,1);
  equal(h.calls.tryLock,0,'invalid posts do not contend for lock');
  equal(h.calls.open,0,'invalid posts do not contact sheet');
  match(h.post({...ok,'Sõnum':'漢'.repeat(4000)}).html,/Sinu sõnum on salvestatud/,'legitimate UTF-8 encoded max length fits cap');
  match(h.raw('Leht=Teeolud&Teema=Muu&S%C3%B5num=first+line%0D%0Asecond','application/x-www-form-urlencoded; charset=UTF-8').html,/Sinu sõnum on salvestatud/);
  equal(h.rows[2][3],'first line\r\nsecond');
  match(h.post({Leht:'Teeolud',Teema:'Muu','Sõnum':'Teeolude tähelepanek | v1\n'+JSON.stringify({place:'Raeküla',observed_at_utc:'2026-12-23T11:30:00Z',text:'Libe tee'})}).html,/Sinu sõnum on salvestatud/);
}
{
  const h=harness();
  const currentPages=['Hetkeilm','Olukord ja hoiatused','Ilmaprognoos','Sajuradar','Lumekaart',
    'Teeolud','Jõeseire','Mereseire','Andmeallikad','Tagasiside','Live-ilm'];
  for(const Leht of currentPages)
    match(h.post({...ok,Leht}).html,/Sinu sõnum on salvestatud/,'current and cached old form menu values accepted');
  equal(h.rows.length,12);
}
{
  const h=harness();
  for(const m of ['=1+1','+1','-1','@test']){
    match(h.post({...ok,'Sõnum':m}).html,/Sinu sõnum on salvestatud/);
    equal(h.rows.at(-1)[3],"'"+m,'formula-like input escapes before write');
    match(h.post({...ok,'Sõnum':m}).html,/juba salvestatud/);
    h.rows.at(-1)[3]=m; // Simulates getValues() exposing displayed text without apostrophe.
    match(h.post({...ok,'Sõnum':m}).html,/juba salvestatud/);
  }
  equal(h.rows.length,5,'formula-escaped duplicates not stored again');
}
{
  const h=harness();
  for(let i=0;i<12;i++)
    match(h.post({...ok,Leht:i%2?'Teeolud':'Live-ilm','Sõnum':'n'+i}).html,/Sinu sõnum on salvestatud/);
  match(h.post({...ok,'Sõnum':'n12'}).html,/Sinu uut sõnumit ei salvestatud/);
  match(h.post({...ok,'Sõnum':'n0'}).html,/juba salvestatud/,'duplicates do not use a new rate slot');
  equal(h.rows.length,13);
  equal(h.calls.release,14);
  h.time=start+10*minute;
  match(h.post({...ok,'Sõnum':'n12'}).html,/Sinu sõnum on salvestatud/);
}
{
  const h=harness();
  // First group has 60 recent rows, all outside the burst window. Older rows
  // must not be read for the write guard, even in a very large spreadsheet.
  for(let i=0;i<300;i++) h.seed(start-2*day,'past'+i);
  for(let i=0;i<60;i++) h.seed(start-2*minute-(60-i)*20*minute,'recent'+i);
  match(h.post().html,/Sinu uut sõnumit ei salvestatud/);
  equal(h.calls.range[0][2],60);
  equal(h.calls.range[0][0],302);
  equal(h.calls.readAll,0);
  equal(h.rows.length,361);
  h.time=start+day;
  match(h.post().html,/Sinu sõnum on salvestatud/);
  equal(h.rows.length,362);
  // Rate window is rolling and does not reset at midnight.
}
{
  const h=harness();
  h.lockAllows=false;
  match(h.post().html,/Sinu sõnumit ei salvestatud/);
  equal(h.calls.open,0);
  equal(h.calls.release,0,'unacquired lock is not released');
  h.lockAllows=true;
  h.lockThrows=true;
  let out=h.post();
  match(out.html,/Salvestamist ei saanud kinnitada/);
  equal(out.html.includes('SECRET'),false);
  equal(h.calls.release,0);
  h.lockThrows=false;
  h.openThrows=true;
  out=h.post();
  match(out.html,/Salvestamist ei saanud kinnitada/);
  equal(out.html.includes('SECRET'),false);
  equal(h.calls.release,1);
  equal(h.locked,false);
  h.openThrows=false;
  h.appendThrows=true;
  out=h.post();
  match(out.html,/Salvestamist ei saanud kinnitada/);
  equal(out.html.includes('SECRET'),false);
  equal(h.calls.release,2);
  equal(h.rows.length,1);
  h.appendThrows=false;
  h.flushThrows=true;
  out=h.post();
  match(out.html,/Salvestamist ei saanud kinnitada/);
  equal(h.calls.release,3);
  equal(h.rows.length,2,'a flush failure can leave a written row');
  h.flushThrows=false;
  match(h.post().html,/juba salvestatud/,'retry after uncertain write is deduplicated');
  equal(h.rows.length,2);
}
{
  const h=harness();
  h.post();
  // The actual reader POST is form-urlencoded mode=read&key=...; its result
  // stays exactly the existing JSON array of 4-column records.
  const got=h.post({mode:'read',key:'private-test-key'});
  equal(got.mime,'json');
  equal(got.text,JSON.stringify(h.rows.slice(1)));
  equal(h.calls.readAll,1);
  equal(h.calls.tryLock,1,'reader does not acquire write lock or consume quota');
  throws(()=>h.post({mode:'read',key:'wrong'}),/Ligipääs puudub/);
  throws(()=>h.post({mode:'read'}),/Ligipääs puudub/);
  equal(h.calls.readAll,1,'unauthenticated read never reaches sheet');
}
console.log('PASS:',assertions,'assertions (anonymous write, strict body, formula escape, deduplication, bounded global throttles, lock/flush and failures, preserved authenticated reader)');
