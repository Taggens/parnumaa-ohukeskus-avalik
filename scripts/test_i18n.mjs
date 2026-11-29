import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const engine=fs.readFileSync(path.join(root,'docs/i18n.js'),'utf8');
const catalogs=['i18n-static.js','i18n-main.js','i18n-radar.js'];
let checks=0;
function equal(actual,expected,message){assert.equal(actual,expected,message);checks++;}
function ok(value,message){assert.ok(value,message);checks++;}

// Separate catalog files must agree on a shared label; load order must not
// silently change the wording when another section reuses it.
{
 const entries=new Map();
 const catalogContext=vm.createContext({WeatherI18n:{add(rows){for(const row of rows){
  assert.equal(row.length,3);
  if(entries.has(row[0]))assert.deepEqual([...row.slice(1)],[...entries.get(row[0]).slice(1)],row[0]);
  entries.set(row[0],row);checks++;
 }}}});
 for(const name of catalogs)vm.runInContext(fs.readFileSync(path.join(root,'docs',name),'utf8'),catalogContext);
 ok(entries.size>700,'all reviewed catalogs are present');
}

// A deliberately small DOM implements only the APIs used by the translation
// layer. Data objects, values, event dispatch and observer records stay visible
// to the assertions, so these tests exercise behavior rather than source text.
class Text {
 constructor(value){this.nodeType=3;this.nodeValue=value;this.parentElement=null;}
 get isConnected(){return !!this.parentElement?.isConnected;}
 get textContent(){return this.nodeValue;}
 set textContent(value){this.nodeValue=String(value);}
}
class Element {
 constructor(tag,attrs={}){this.nodeType=1;this.tagName=tag.toUpperCase();this.attrs=new Map(Object.entries(attrs));this.childNodes=[];this.parentElement=null;this.listeners=new Map();this.root=false;this.value='';}
 get isConnected(){return this.root||!!this.parentElement?.isConnected;}
 get name(){return this.getAttribute('name');}
 get textContent(){return this.childNodes.map(node=>node.textContent).join('');}
 set textContent(value){this.childNodes=[];this.append(new Text(String(value)));}
 append(...nodes){for(const node of nodes){node.parentElement=this;this.childNodes.push(node);}return this;}
 hasAttribute(name){return this.attrs.has(name);}
 getAttribute(name){return this.attrs.get(name)??null;}
 setAttribute(name,value){this.attrs.set(name,String(value));}
 addEventListener(name,callback){this.listeners.set(name,callback);}
 closest(){
  for(let el=this;el;el=el.parentElement){
   if(['SCRIPT','STYLE','NOSCRIPT'].includes(el.tagName)||el.getAttribute('translate')==='no'||el.hasAttribute('data-no-translate'))return el;
  }
  return null;
 }
}
function create({query='',saved=null,storageBlocked=false}={}){
 const html=new Element('html');html.root=true;
 const head=new Element('head'),body=new Element('body');html.append(head,body);
 const events=[],storage=new Map(saved===null?[]:[['parnu-language',saved]]),observers=[];
 const location={href:'https://example.test/weather/?'+query+'#radar'};
 const history={state:{view:'radar'},calls:[],replaceState(state,_title,url){this.calls.push({state,url:String(url)});location.href=String(url);}};
 const document={documentElement:html,dispatchEvent(event){events.push(event);},getElementById(id){
  function search(el){if(el.getAttribute('id')===id)return el;for(const n of el.childNodes)if(n.nodeType===1){const hit=search(n);if(hit)return hit;}return null;}
  return search(html);
 }};
 const context=vm.createContext({document,location,history,URL,
  CustomEvent:class{constructor(type,options){this.type=type;this.detail=options.detail;}},
  MutationObserver:class{constructor(callback){this.callback=callback;observers.push(this);}observe(target,options){this.target=target;this.options=options;}},
  localStorage:{getItem(key){if(storageBlocked)throw new Error('blocked');return storage.get(key)??null;},setItem(key,value){if(storageBlocked)throw new Error('blocked');storage.set(key,String(value));}}
 });
 vm.runInContext(engine,context,{filename:'i18n.js'});
 for(const name of catalogs)vm.runInContext(fs.readFileSync(path.join(root,'docs',name),'utf8'),context,{filename:name});
 return {context,i18n:context.WeatherI18n,html,head,body,events,storage,history,location,observers};
}

// URL selection takes priority over the saved choice; invalid values are never
// applied as a document language or interpolated into markup.
for(const [options,want] of [
 [{},'et'],[{saved:'en'},'en'],[{saved:'ET'},'et'],[{query:'lang=en',saved:'et'},'en'],
 [{query:'lang=et',saved:'en'},'et'],[{query:'lang=fr',saved:'en'},'en'],
 [{query:'lang=%3Cscript%3E'},'et'],[{query:'lang=en',storageBlocked:true},'en']
]){
 const c=create(options);equal(c.i18n.language,want,JSON.stringify(options));equal(c.html.lang,want);equal(c.i18n.locale,want==='en'?'en-GB':'et-EE');
}

{
 const c=create();
 equal(c.i18n.translate('Minu prognoosikoht'),'Minu prognoosi asukoht');
 equal(c.i18n.translate('Sajuliik (mudel): Vihm või Lumi','en'),'Precipitation type (model): Rain or Snow');
 equal(c.i18n.translate('Mudel · 3/6 mudelit · vähene kooskõla','en'),'Model estimate · 3/6 models · low model agreement');
 equal(c.i18n.translate('Algust järgmise 24 h jooksul ei prognoosita','en'),'No precipitation onset predicted in the next 24 hours');
 equal(c.i18n.translate('KAIA radarikaader 09:10 · 22 min tagasi · aegunud või kinnitamata','en'),'KAIA radar frame 09:10 · 22 min ago · outdated or unverified');
 equal(c.i18n.translate('Sademete algust näitab 3/6 mudelit. Vahemik hõlmab nende esimesi vähemalt 0,1 mm sajutunde; see ei ole täpne minutiprognoos. Mudelid ei pruugi olla sõltumatud.','en'),
  'Precipitation onset predicted by 3/6 models. The window covers their first hours with at least 0.1 mm of precipitation. Timing is approximate; models may not be independent.');
 equal(c.i18n.translate('3 täielikus mudeliprognoosis ei leitud järgmise 24 h jooksul vähemalt 0,1 mm sajutunni algust. Nõrgem või uus tekkiv sadu on siiski võimalik.','en'),
  '3 complete model forecasts show no hour with at least 0.1 mm of precipitation in the next 24 hours. Lighter precipitation or newly developing showers remain possible.');
 equal(c.i18n.translate('Pärnu linn · Tõstamaa · Häädemeeste','en'),'Pärnu city · Tõstamaa · Häädemeeste');
 equal(c.i18n.translate('Andmed puuduvad','en'),'Data unavailable');
 equal(c.i18n.translate(' või „varasem mõõtmine” tähistab kontrollitud, kuid vananenud näitu, mida ei kasutata värske ohuolukorra kinnitamiseks. ','en'),
  ' or “previous observation” identifies a verified but outdated reading. It is not used to assess current caution thresholds. ',
  'a complete help sentence wins over a shorter fragment even with surrounding spaces');

 c.i18n.add([['Katse','Parandus','Test'],['Katse sõna','Terve vaste','Whole match'],['Test','Järgmine','Cascaded'],['õun','õun','apple'],['Lumi','Lumi','Snow']]);
 equal(c.i18n.translate('Katse sõna · Katse','en'),'Whole match · Test','longest matching fragment wins without cascading');
 equal(c.i18n.translate('Katseõun õunapuud õun Õõun õunõ Lumi Lumiste','en'),'Katseõun õunapuud apple Õõun õunõ Snow Lumiste','Unicode word boundaries preserve proper names and inflections');
 equal(c.i18n.translate('Katse sõna · Katse'),'Terve vaste · Parandus');
 equal(c.i18n.translate(null),'');
 equal(c.i18n.translate(12),'12');
 assert.throws(()=>c.i18n.add([['x',null,'y']]),{name:'TypeError',message:'Invalid translation entry'});checks++;
}

{
 const c=create({query:'view=compact&lang=en'});
 const picker=new Element('select',{id:'site-language'}),button=new Element('button',{'aria-label':'Minu prognoosikoht',title:'Andmed puuduvad'});
 const text=new Text('Minu prognoosikoht');button.append(text);
 const dynamic=new Element('p');dynamic.append(new Text('Algust järgmise 24 h jooksul ei prognoosita'));
 const option=new Element('option',{value:'parnu'});option.textContent='Pärnu linn';
 const implicitOption=new Element('option');implicitOption.textContent='Pärnu rand';
 const userInput=new Element('textarea',{placeholder:'Andmed puuduvad'});userInput.value='Minu prognoosikoht';userInput.textContent='Vihm';
 const protectedText=new Element('p',{translate:'no'});protectedText.textContent='Andmed puuduvad';
 const protectedData=new Element('div',{'data-no-translate':''});protectedData.textContent='Sajuliik (mudel): Vihm';
 const script=new Element('script');script.textContent='Andmed puuduvad';
 const meta=new Element('meta',{name:'description',content:'Andmed puuduvad'});
 c.head.append(meta);c.body.append(picker,button,dynamic,option,implicitOption,userInput,protectedText,protectedData,script);
 c.i18n.start();
 equal(text.nodeValue,'My forecast location');equal(button.getAttribute('aria-label'),'My forecast location');equal(button.getAttribute('title'),'Data unavailable');
 equal(option.textContent,'Pärnu city');equal(option.getAttribute('value'),'parnu');
 equal(implicitOption.textContent,'Pärnu beach');equal(implicitOption.getAttribute('value'),'Pärnu rand','implicit option value retains original source');
 equal(userInput.value,'Minu prognoosikoht');equal(userInput.textContent,'Vihm');equal(userInput.getAttribute('placeholder'),'Data unavailable');
 equal(protectedText.textContent,'Andmed puuduvad');equal(protectedData.textContent,'Sajuliik (mudel): Vihm');equal(script.textContent,'Andmed puuduvad');
 equal(meta.getAttribute('content'),'Data unavailable');equal(picker.value,'en');equal(c.observers.length,1);equal(c.history.calls.length,0,'initial language selection does not rewrite URL');
 c.i18n.start();equal(c.observers.length,1,'start is idempotent');

 c.i18n.setLanguage('et');
 equal(text.nodeValue,'Minu prognoosi asukoht');equal(button.getAttribute('aria-label'),'Minu prognoosi asukoht');
 equal(option.textContent,'Pärnu linn');equal(implicitOption.textContent,'Pärnu rand');equal(implicitOption.getAttribute('value'),'Pärnu rand');
 equal(c.storage.get('parnu-language'),'et');equal(new URL(c.location.href).searchParams.get('view'),'compact');equal(new URL(c.location.href).hash,'#radar');equal(new URL(c.location.href).searchParams.get('lang'),'et');
 c.i18n.setLanguage('en');equal(text.nodeValue,'My forecast location','roundtrip uses original source, not the corrected Estonian output');

 // A live rerender replaces a text node with fresh source content. A separate
 // characterData record covers updates that reuse an existing node.
 const fresh=new Text('Sajuliik (mudel): Vihm või Lumi');dynamic.append(fresh);
 c.observers[0].callback([{type:'childList',target:dynamic,addedNodes:[fresh]}]);
 equal(fresh.nodeValue,'Precipitation type (model): Rain or Snow');
 fresh.nodeValue='Andmed puuduvad';
 c.observers[0].callback([{type:'characterData',target:fresh}]);equal(fresh.nodeValue,'Data unavailable');
 button.setAttribute('title','Värske näit puudub');c.observers[0].callback([{type:'attributes',target:button}]);equal(button.getAttribute('title'),'No recent reading available');
 c.i18n.setLanguage('et');equal(fresh.nodeValue,'Andmed puuduvad');equal(button.getAttribute('title'),'Värske näit puudub');
 const before=c.events.length;c.i18n.setLanguage('de');equal(c.events.length,before);equal(c.i18n.language,'et');
 ok(c.events.every(event=>event.type==='weather-language-changed'));
 ok(c.observers[0].options.characterData&&c.observers[0].options.subtree);
}

console.log(`i18n: ${checks} assertions passed; ${catalogs.length} catalogs loaded.`);
