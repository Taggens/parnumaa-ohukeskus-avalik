import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const read=name=>fs.readFileSync(path.join(root,'docs',name),'utf8');
const html=read('index.html');
const sourceLine=prefix=>{const line=html.split(/\r?\n/).find(line=>line.startsWith(prefix));assert.ok(line,prefix);return line;};
const sourceSlice=(start,end)=>{const a=html.indexOf(start),b=html.indexOf(end,a);assert.ok(a>=0&&b>a,start);return html.slice(a,b);};
// Exercise the same time labels as the host in every case. Integration cases
// additionally load its actual selection/freshness functions, not a resolver stub.
const hostHelpers=[...['const numeric=','const timestamp=','const fresh=','const local='].map(sourceLine),sourceSlice('function sourceAgeLabel(','function upcoming(')].join('\n');
const hostModelDetails=sourceSlice('function okfSelectedModelInfo(',"$('okf-accuracy-sort').addEventListener");
const hostModelSelection=['let state=stateFixture;',sourceLine('const modelNames='),sourceLine('const modelOrder='),sourceSlice('function active(){','function roads(){'),sourceSlice("function forecastModel(place,selected='auto'){",'function sourceAgeLabel(')].join('\n');
// Read the actual forecast options: adding a model must also add it on radar.
const modelOptions=[...html.match(/<select id="okf-model"[^>]*>(.*?)<\/select>/s)[1].matchAll(/<option value="([^"]+)">([^<]+)<\/option>/g)].map(([,id,label])=>({id,label}));
let checks=0;
function equal(actual,expected,message){assert.equal(actual,expected,message);checks++;}
function ok(value,message){assert.ok(value,message);checks++;}

class Events {
 constructor(){this.listeners=new Map();}
 addEventListener(type,callback,capture=false){const list=this.listeners.get(type)||[];list.push({callback,capture});this.listeners.set(type,list);}
 dispatchEvent(event){event.target=this;const list=this.listeners.get(event.type)||[];for(const capture of [true,false])for(const item of list)if(item.capture===capture)item.callback.call(this,event);return true;}
}
class Text {
 constructor(value){this.nodeType=3;this.nodeValue=String(value);this.parentElement=null;}
 get textContent(){return this.nodeValue;}
 get isConnected(){return !!this.parentElement?.isConnected;}
}
class Element extends Events {
 constructor(tag,attrs={}){super();this.nodeType=1;this.tagName=tag.toUpperCase();this.attrs=new Map(Object.entries(attrs));this.childNodes=[];this.parentElement=null;this.style={};this.root=false;this.selection=null;}
 get isConnected(){return this.root||!!this.parentElement?.isConnected;}
 get id(){return this.getAttribute('id');}set id(value){this.setAttribute('id',value);}
 get name(){return this.getAttribute('name');}
 get textContent(){return this.childNodes.map(node=>node.textContent).join('');}
 set textContent(value){this.replaceChildren(new Text(value));}
 get options(){return this.childNodes.filter(node=>node.tagName==='OPTION');}
 get value(){if(this.tagName==='SELECT')return this.selection??this.options[0]?.value??'';return this.getAttribute('value')??this.textContent;}
 set value(value){value=String(value);if(this.tagName==='SELECT')this.selection=this.options.some(option=>option.value===value)?value:'';else this.setAttribute('value',value);}
 append(...nodes){for(let node of nodes){if(typeof node==='string')node=new Text(node);node.parentElement=this;this.childNodes.push(node);}}
 replaceChildren(...nodes){for(const child of this.childNodes)child.parentElement=null;this.childNodes=[];this.append(...nodes);}
 before(node){const parent=this.parentElement;node.parentElement=parent;parent.childNodes.splice(parent.childNodes.indexOf(this),0,node);}
 hasAttribute(name){return this.attrs.has(name);}
 getAttribute(name){return this.attrs.get(name)??null;}
 setAttribute(name,value){this.attrs.set(name,String(value));}
 closest(){for(let el=this;el;el=el.parentElement)if(['SCRIPT','STYLE','NOSCRIPT'].includes(el.tagName)||el.getAttribute('translate')==='no'||el.hasAttribute('data-no-translate'))return el;return null;}
}
const now=Date.parse('2026-11-29T12:15:00Z'),first=Math.floor(now/3600000)*3600+3600;
class FixedDate extends Date {static now(){return now;}}
function create({savedPlace='parnu',initialModel='auto',storageBlocked=false,stateFixture=null}={}){
 const document=new Events(),tree=new Element('html'),body=new Element('body'),radar=new Element('section',{id:'radar'}),outlook=new Element('div');
 tree.root=true;tree.append(body);body.append(radar);radar.append(outlook);outlook.className='rain-outlook';
 const add=(tag,id,parent=body)=>{const node=new Element(tag,{id});parent.append(node);return node;};
 const forecastPlace=add('select','okf-place'),forecastSelect=add('select','okf-model');
 for(const [select,options] of [[forecastPlace,['parnu','haademeeste','tostamaa','sindi'].map(id=>({id,label:id}))],[forecastSelect,modelOptions]])for(const {id,label} of options){const option=new Element('option',{value:id});option.textContent=label;select.append(option);}
 forecastSelect.value=initialModel;
 add('div','okf-model-list');add('p','okf-model-note');
 add('p','rain-timeline-source',radar);add('div','rain-timeline',radar);
 const find=(node,id)=>{if(node.id===id)return node;for(const child of node.childNodes)if(child.nodeType===1){const found=find(child,id);if(found)return found;}return null;};
 Object.assign(document,{documentElement:tree,createElement:tag=>new Element(tag),getElementById:id=>find(tree,id),querySelector:query=>query==='#radar .rain-outlook'?outlook:null});
 const storage=new Map([['parnu-place',savedPlace]]),observers=[],forecastRenders=[],modelCalls=[];
 const data=new Map(modelOptions.filter(({id})=>id!=='auto').map(({id},index)=>[id,{id,source_received_at_utc:new Date(now).toISOString(),hours:Array.from({length:12},(_,i)=>({t:first+i*3600,precip:index+1,weather_code:61}))}]));
 const resolve=(place,choice)=>{modelCalls.push({place,choice});return data.get(choice==='auto'?'ecmwf_ifs025':choice)||null;};
 const renderForecast=()=>forecastRenders.push({place:forecastPlace.value,model:forecastSelect.value});
 // Match the host: forecast listeners exist before weather-ux.js is loaded.
 forecastSelect.addEventListener('change',renderForecast);
 forecastPlace.addEventListener('change',renderForecast);
 const Event=class{constructor(type){this.type=type;}};
 const context=vm.createContext({document,Date:FixedDate,Intl,URL,Event,CustomEvent:class extends Event{constructor(type,options){super(type);this.detail=options.detail;}},
  location:{href:'https://example.test/#radar'},history:{state:null,replaceState(){}},
  MutationObserver:class{constructor(callback){this.callback=callback;observers.push(this);}observe(){}},
  localStorage:{getItem(key){if(storageBlocked)throw Error('blocked');return storage.get(key)??null;},setItem(key,value){if(storageBlocked)throw Error('blocked');storage.set(key,String(value));}},
  renderForecast,stateFixture,el:(p,t,c,x)=>{const n=new Element(t);n.className=c;if(x!==undefined)n.textContent=x;p.append(n);return n;},put:(id,x)=>{document.getElementById(id).textContent=x;},$:id=>document.getElementById(id),forecastModel:resolve,modelNames:Object.fromEntries(modelOptions.map(({id,label})=>[id,label])),fmt:value=>value.toFixed(1)
 });
 vm.runInContext(hostHelpers+(stateFixture?'\n'+hostModelSelection+'\n'+hostModelDetails:''),context,{filename:'index.html:host-helpers'});
 for(const name of ['i18n.js','i18n-static.js','i18n-main.js','i18n-radar.js','precip-start.js','weather-ux.js'])vm.runInContext(read(name),context,{filename:name});
 context.WeatherI18n.start();
 const get=id=>document.getElementById(id),change=select=>select.dispatchEvent(new Event('change'));
 const update=type=>document.dispatchEvent(new Event(type));
 const translate=()=>observers.forEach(observer=>observer.callback([{type:'childList',target:tree,addedNodes:[tree]}]));
 return {context,get,change,update,translate,storage,data,forecastRenders,modelCalls,forecastSelect,forecastPlace,outlook};
}

{
 const c=create({savedPlace:'sindi',initialModel:'icon_eu'}),picker=c.get('rain-model');
 equal(picker.parentElement.textContent.startsWith('12 tunni prognoosi mudel'),true,'radar model has a visible label');
 equal(picker.getAttribute('aria-label'),'12 tunni prognoosi mudel');
 assert.deepEqual(picker.options.map(option=>option.value),modelOptions.map(option=>option.id));checks++;
 equal(picker.value,'icon_eu','initial forecast selection is reflected on radar');
 equal(c.get('preferred-place').value,'sindi','saved location is preserved');
 equal(c.forecastPlace.value,'sindi');
 equal(c.outlook.parentElement.childNodes[0].className,'place-preference','both controls precede the outlook');
 equal(c.get('rain-timeline').childNodes.length,12);
 ok(c.get('rain-timeline-source').textContent.includes('DWD ICON-EU'));
 equal(c.get('rain-timeline').childNodes[0].childNodes[1].textContent,'2.0 mm');

 picker.value='gfs_global';c.change(picker);
 equal(c.forecastSelect.value,'gfs_global','radar changes forecast selection');
 equal(c.forecastRenders.at(-1).model,'gfs_global','radar changes immediately rerender forecast');
 equal(c.modelCalls.at(-1).choice,'gfs_global','radar changes immediately rerender timeline');
 equal(c.get('rain-timeline').childNodes[0].childNodes[1].textContent,'3.0 mm');
 ok(c.get('rain-timeline-source').textContent.includes('NOAA GFS'));

 c.forecastSelect.value='metno_nordic';c.change(c.forecastSelect);
 equal(picker.value,'metno_nordic','forecast changes update radar');
 equal(c.modelCalls.at(-1).choice,'metno_nordic');
 equal(c.forecastRenders.at(-1).model,'metno_nordic');

 // Scripts that update forecast settings are reconciled on data/language refresh.
 c.forecastSelect.value='auto';c.update('weather-data-updated');
 equal(picker.value,'auto');equal(c.modelCalls.at(-1).choice,'auto');
 ok(c.get('rain-timeline-source').textContent.includes('ECMWF IFS'),'automatic mode names the model actually used');
 c.forecastSelect.value='fmi_meps';c.context.WeatherI18n.setLanguage('en');c.translate();
 equal(picker.value,'fmi_meps');
 equal(picker.getAttribute('aria-label'),'12-hour forecast model');
 equal(picker.options[0].textContent,'Automatic selection');
 assert.deepEqual(picker.options.map(option=>option.value),modelOptions.map(option=>option.id),'English labels retain model IDs');checks++;
 ok(picker.parentElement.parentElement.textContent.includes('Onset estimates use radar or weather models'));
 c.context.WeatherI18n.setLanguage('et');c.translate();
 equal(picker.options[0].textContent,'Automaatne valik');equal(picker.value,'fmi_meps');

 // Unknown IDs cannot reach either the forecast renderer or timeline model lookup.
 for(const invalid of ['__proto__','<script>','unknown','']){
  picker.value=invalid;c.change(picker);
  equal(picker.value,'fmi_meps');equal(c.forecastSelect.value,'fmi_meps');
  equal(c.forecastRenders.at(-1).model,'fmi_meps');equal(c.modelCalls.at(-1).choice,'fmi_meps');
  c.forecastSelect.value=invalid;c.change(c.forecastSelect);
  equal(c.forecastRenders.at(-1).model,'fmi_meps','capture listener validates before the host renders');
  equal(picker.value,'fmi_meps');equal(c.modelCalls.at(-1).choice,'fmi_meps');
 }
 c.forecastSelect.value='unknown';c.update('weather-data-updated');
 equal(c.forecastSelect.value,'fmi_meps');equal(picker.value,'fmi_meps');

 c.get('preferred-place').value='tostamaa';c.change(c.get('preferred-place'));
 equal(c.forecastPlace.value,'tostamaa');equal(c.storage.get('parnu-place'),'tostamaa');equal(c.modelCalls.at(-1).place,'tostamaa');
 c.forecastPlace.value='haademeeste';c.change(c.forecastPlace);
 equal(c.get('preferred-place').value,'haademeeste');equal(c.storage.get('parnu-place'),'haademeeste');

 // Selecting an unavailable model keeps that selection and missing cells; it
 // must not silently substitute a different model or turn missing rain into 0.
 c.data.delete('fmi_meps');c.update('weather-data-updated');
 equal(picker.value,'fmi_meps');
 ok(c.get('rain-timeline-source').textContent.includes('Värske mudel puudub'));
 ok(c.get('rain-timeline').childNodes.every(cell=>cell.className.includes('missing')&&cell.childNodes[1].textContent==='—'));
 const partial=c.data.get('icon_eu');partial.hours[0].precip=0;partial.hours.splice(1,1);
 picker.value='icon_eu';c.change(picker);
 equal(c.get('rain-timeline').childNodes[0].childNodes[1].textContent,'0.0 mm');
 equal(c.get('rain-timeline').childNodes[1].childNodes[1].textContent,'—');
 ok(c.get('rain-timeline').childNodes[1].className.includes('missing'));
}
for(const options of [{savedPlace:'__proto__'},{storageBlocked:true},{initialModel:'unknown'}]){
 const c=create(options);equal(c.get('preferred-place').value,'parnu');equal(c.get('rain-model').value,'auto');
}

// A retained 24-hour-old package is deliberately usable only when explicitly
// selected. Its radar timeline must expose the same retained/failed-refresh
// information as the forecast page, including the original reception time.
const iso=value=>new Date(value).toISOString();
function fixture({ageHours=24,retained=true,failed=true,id='icon_eu'}={}){
 return {schema:1,published_at_utc:iso(now),roads:{},weather:{places:{parnu:{models:[{
  id,source_received_at_utc:iso(now-ageHours*3600000),run_utc:null,retained_previous:retained,last_poll_failed:failed,
  hours:Array.from({length:12},(_,i)=>({t:first+i*3600,precip:1.2,weather_code:61}))
 }]}}}};
}
{
 const data=fixture(),c=create({initialModel:'icon_eu',stateFixture:data}),caption=c.get('rain-timeline-source');
 const received=vm.runInContext('local(stateFixture.weather.places.parnu.models[0].source_received_at_utc)',c.context);
 const amounts=()=>c.get('rain-timeline').childNodes.map(cell=>cell.childNodes[1].textContent);
 equal(vm.runInContext("forecastModel('parnu','icon_eu')?.id",c.context),'icon_eu','actual host accepts the explicitly selected retained package');
 c.translate();
 ok(amounts().every(amount=>amount==='1.2 mm'),'retained hourly quantities remain available');
 ok(caption.textContent.includes('⚠ Viimane salvestatud prognoos · vastu võetud '+received));
 ok(caption.textContent.includes('viimane päring ebaõnnestus'));
 ok(caption.textContent.includes('(Eesti aeg)'));
 ok(caption.className.includes('stat-risk'),'retained source has a visible warning treatment');
 const retainedText=caption.textContent;

 c.context.WeatherI18n.setLanguage('en');c.translate();
 ok(caption.textContent.includes('Last saved forecast · received '));
 ok(caption.textContent.includes('latest request failed'));
 ok(caption.textContent.includes('(Estonian time)'));
 ok(!/salvestatud|vastu võetud|päring|Eesti aeg/.test(caption.textContent),'retained warning is fully translated with all three catalogs loaded');
 equal(c.get('rain-model').value,'icon_eu','language changes preserve model selection');

 c.context.WeatherI18n.setLanguage('et');c.translate();
 equal(caption.textContent,retainedText,'Estonian warning survives a language round trip');
 data.weather.places.parnu.models[0].last_poll_failed=false;c.update('weather-data-updated');c.translate();
 ok(caption.textContent.includes(' · aegunud'));
 ok(!caption.textContent.includes('päring ebaõnnestus'),'resolved failure does not leave an obsolete failure notice');
 c.context.WeatherI18n.setLanguage('en');c.translate();
 ok(caption.textContent.includes(' · outdated'));
 ok(!caption.textContent.includes('latest request failed'));

 // A newly received package clears the retained warning on the next refresh.
 Object.assign(data.weather.places.parnu.models[0],{source_received_at_utc:iso(now),retained_previous:false,last_poll_failed:false});
 c.update('weather-data-updated');c.translate();
 ok(caption.textContent.includes('Data received '));
 ok(!caption.textContent.includes('Last saved forecast'));
 ok(!caption.className.includes('stat-risk'),'a successful refresh removes the warning treatment');
 c.context.WeatherI18n.setLanguage('et');c.translate();
 ok(caption.textContent.includes('Andmed vastu võetud '));
 ok(!caption.textContent.includes('Viimane salvestatud prognoos'));

 c.get('rain-model').value='auto';c.change(c.get('rain-model'));c.translate();
 equal(vm.runInContext("forecastModel('parnu','auto')?.id",c.context),'icon_eu','automatic selection accepts the fresh replacement');
 ok(amounts().every(amount=>amount==='1.2 mm'));
 ok(caption.textContent.includes('Andmed vastu võetud '));
 ok(!caption.textContent.includes('⚠'));
}
for(const [options,selection] of [
 [{},'auto'],[{retained:false},'icon_eu'],[{ageHours:121},'icon_eu'],[{id:'fmi_meps'},'fmi_meps']
]){
 const c=create({initialModel:selection,stateFixture:fixture(options)});
 equal(vm.runInContext(`forecastModel('parnu',${JSON.stringify(selection)})`,c.context),null,'actual host rejects stale automatic/unretained/expired/MEPS forecasts');
 equal(c.get('rain-model').value,selection,'a rejected package does not change the selected model');
 ok(c.get('rain-timeline').childNodes.every(cell=>cell.childNodes[1].textContent==='—'));
 ok(!c.get('rain-timeline-source').textContent.includes('Viimane salvestatud prognoos'),'missing data never keeps an old retained warning');
}
{
 const data=fixture({ageHours:0});
 const [preferred]=data.weather.places.parnu.models;
 const freshOther={...preferred,id:'gfs_global',retained_previous:false,last_poll_failed:false,source_received_at_utc:iso(now-25*60000)};
 data.weather.places.parnu.models.push(freshOther);
 const c=create({stateFixture:data});
 const auto=()=>vm.runInContext("forecastModel('parnu')?.id",c.context);
 equal(auto(),'gfs_global','freshly received retained model cannot outrank fresh alternative');
 preferred.retained_previous=false;
 equal(auto(),'gfs_global','failed flag alone blocks automatic selection');
 preferred.last_poll_failed=false;
 equal(auto(),'icon_eu','successful replacement restores automatic priority');
 const details=()=>{vm.runInContext("okfSelectedModelInfo('parnu')",c.context);return Object.fromEntries(c.get('okf-model-list').childNodes.map(row=>row.childNodes.map(n=>n.textContent)));};
 let rows=details();
 equal(rows['Mudeli lähtejooks'],'Teadmata');
 equal(rows['Allika märgitud tulemuse aeg'],'Teadmata');
 ok(rows['Andmed vastu võetud'].includes('min tagasi'));
 ok(rows['Avaliku andmepaketi aeg']&&!rows['Avaliku andmepaketi aeg'].includes('min tagasi'));
 ok(rows['Saadaolevad prognoosi kehtivusajad'].includes('12 h'));
 Object.assign(preferred,{run_utc:iso(now-3*3600000),result_utc:iso(now-3600000)});
 rows=details();
 ok(rows['Mudeli lähtejooks']!==rows['Allika märgitud tulemuse aeg']);
 preferred.result_utc=iso(now+3600000);
 equal(details()['Allika märgitud tulemuse aeg'],'Kinnitamata');
}
console.log(`Weather UX: ${checks} assertions passed.`);
