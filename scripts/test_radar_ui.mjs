import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const source=file=>fs.readFileSync(path.join(root,'docs',file),'utf8');

// A small DOM with browser-like focus loss on removal. Rebuilding the cards,
// or moving the focused card through append(), makes these checks fail.
class Element{
 constructor(tag,document){
  this.tagName=tag.toUpperCase();this.nodeType=1;this.ownerDocument=document;
  this.childNodes=[];this.parentNode=null;this.attributes=new Map();this.listeners=new Map();
  this.open=false;this.hidden=false;this.className='';
  this.classList={contains:name=>this.className.split(/\s+/).includes(name),toggle(){}};
 }
 get children(){return this.childNodes.filter(node=>node.nodeType===1)}
 get parentElement(){return this.parentNode}
 get isConnected(){return this===this.ownerDocument.documentElement||!!this.parentNode?.isConnected}
 get textContent(){return this.childNodes.map(node=>node.nodeType===3?node.nodeValue:node.textContent).join('')}
 set textContent(value){
  this.replaceChildren();
  if(value!==null&&value!==undefined&&String(value)!==''){
   const node={nodeType:3,nodeValue:String(value),parentNode:this,get parentElement(){return this.parentNode},get isConnected(){return !!this.parentNode?.isConnected}};
   this.childNodes.push(node);
  }
 }
 contains(node){return node===this||this.childNodes.some(child=>child===node||child.nodeType===1&&child.contains(node))}
 detach(node){
  if(node.nodeType===1&&node.contains(this.ownerDocument.activeElement))this.ownerDocument.activeElement=this.ownerDocument.body;
  this.childNodes.splice(this.childNodes.indexOf(node),1);node.parentNode=null;
 }
 append(...nodes){for(const node of nodes){node.parentNode?.detach(node);node.parentNode=this;this.childNodes.push(node)}}
 insertBefore(node,next){
  assert.ok(this.childNodes.includes(next));node.parentNode?.detach(node);
  node.parentNode=this;this.childNodes.splice(this.childNodes.indexOf(next),0,node);return node;
 }
 remove(){this.parentNode?.detach(this)}
 replaceChildren(...nodes){for(const node of [...this.childNodes])this.detach(node);this.append(...nodes)}
 focus(){assert.ok(this.isConnected);this.ownerDocument.activeElement=this}
 setAttribute(name,value){this.attributes.set(name,String(value))}
 getAttribute(name){return this.attributes.get(name)??null}
 hasAttribute(name){return this.attributes.has(name)}
 closest(){
  for(let node=this;node;node=node.parentNode)if(['SCRIPT','STYLE','NOSCRIPT'].includes(node.tagName)||node.getAttribute('translate')==='no'||node.hasAttribute('data-no-translate'))return node;
  return null;
 }
 addEventListener(type,listener){if(!this.listeners.has(type))this.listeners.set(type,[]);this.listeners.get(type).push(listener)}
 dispatchEvent(event){for(const listener of this.listeners.get(event.type)??[])listener(event);return true}
}

function harness(initial,leaflet){
 let now=Date.parse('2026-11-28T12:00:00Z')/1000,payload=initial,timerId=0;
 const timers=new Map(),intervals=[],fetches=[],events=[],ids=new Map();
 const document={hidden:false,listeners:new Map(),createElement(tag){return new Element(tag,this)},getElementById:id=>ids.get(id)??null,addEventListener:Element.prototype.addEventListener,dispatchEvent(event){events.push(event);return Element.prototype.dispatchEvent.call(this,event)}};
 document.documentElement=document.createElement('html');document.head=document.createElement('head');document.body=document.createElement('body');
 document.documentElement.append(document.head,document.body);document.activeElement=document.body;
 for(const id of ['radar','radar-cards','radar-history','radar-history-time','radar-history-note','radar-history-mode','radar-return-live','radar-history-start','radar-history-end','radar-layer-note','radar-map','radar-time','radar-parnu-arrival','radar-echo-note','refresh']){
  const element=document.createElement(id==='radar-history'?'input':'div');ids.set(id,element);document.body.append(element);
 }
 ids.get('radar').className='active';
 class Clock extends Date{static now(){return now*1000}}
 const context=vm.createContext({document,window:{L:leaflet},L:leaflet,Date:Clock,Intl,URL,location:{href:'https://example.test/?lang=et'},localStorage:{getItem:()=>null},AbortController,
  CustomEvent:class{constructor(type,options={}){this.type=type;this.detail=options.detail}},
  MutationObserver:class{observe(){}},
  setTimeout:callback=>{const id=++timerId;timers.set(id,callback);return id},clearTimeout:id=>timers.delete(id),setInterval:callback=>{intervals.push(callback)},
  state:{},PrecipStart:{estimate:(data,_state,name)=>data?.outlooks?.[name]??{kind:'unknown',note:'Ootel',reason:'Puudub'},precipType:()=>({label:payload.type??'Vihm'})},
  fetch:async(url,options)=>{fetches.push({url,options});const result=payload;return {ok:true,json:async()=>result}}
 });
 for(const file of ['i18n.js','i18n-radar.js','public-data.js','radar.js'])vm.runInContext(source(file),context,{filename:file});
 return {document,context,intervals,fetches,events,timers,get:id=>ids.get(id),advance:seconds=>{now+=seconds},respond:next=>{payload=next},dispatch:type=>document.dispatchEvent({type}),settle:()=>new Promise(resolve=>setImmediate(resolve))};
}

const names=['Pärnu linn','Pärnu rand','Häädemeeste','Tõstamaa','Sindi'];
const frame=Date.parse('2026-11-28T11:55:00Z')/1000;
const model={kind:'model',start:frame+3900,end:frame+18300,source:'Mudel',supporting:1,models:3,note:'Esimene selgitus',reason:'Esimene põhjus'};
const initial={frame,image:'first-image',history:[{frame:frame-300,image:'old-image'},{frame,image:'first-image'}],outlooks:Object.fromEntries(names.map(name=>[name,{...model}]))};
const h=harness(initial),panel=h.get('radar-cards');
const initialCards=[...panel.children];
assert.equal(h.get('radar-time').textContent,'Radarikaadri laadimine…','the first render must not claim that a frame is missing while fetch is pending');
await h.settle();
assert.equal(initialCards.length,5);
assert.match(h.get('radar-parnu-arrival').textContent,/ei saa praegu saabumisaega hinnata/);
const sameCards=()=>{
 assert.equal(panel.children.length,initialCards.length);
 panel.children.forEach((card,index)=>assert.ok(card===initialCards[index],'the same card node must survive every render'));
};
sameCards();
const details=initialCards.map(card=>card.children.find(node=>node.tagName==='DETAILS'));
const summaries=details.map(node=>node.children[0]);
details[0].open=true;details[2].open=true;summaries[0].focus();

// Run the actual scheduled refresh, including its pre-fetch and post-fetch
// renders, while the user is reading and focusing an expanded explanation.
const unsafe='<img src=x onerror=alert(1)>',nextFrame=frame+300;
const next={...initial,frame:nextFrame,image:'second-image',type:unsafe,history:[...initial.history,{frame:nextFrame,image:'second-image'}],outlooks:{...initial.outlooks,
 [names[0]]:{kind:'radar',start:nextFrame+900,end:nextFrame+1800,source:'Uus radar',note:unsafe,reason:'<script>alert(2)</script>'},
 [names[1]]:{kind:'no_start',source:'Mudel',note:'Sadu pole oodata',reason:'Uus põhjus'}
}};
h.respond(next);h.advance(31);assert.equal(h.intervals.length,1);await h.intervals[0]();
sameCards();
for(let i=0;i<names.length;i++){
 assert.strictEqual(initialCards[i].children.find(node=>node.tagName==='DETAILS'),details[i]);
 assert.strictEqual(details[i].children[0],summaries[i]);
 assert.equal(details[i].open,i===0||i===2,'each place keeps its own open state');
}
assert.strictEqual(h.document.activeElement,summaries[0],'the same focused summary survives both refresh renders');
assert.match(initialCards[0].children.find(node=>node.tagName==='STRONG').textContent,/Võimalik algus: /);
assert.match(h.get('radar-parnu-arrival').textContent,/Võimalik saabumine.*radarihinnang/);
assert.equal(initialCards[0].children.find(node=>node.className==='radar-source').textContent,'Uus radar');
assert.equal(details[0].children[1].textContent,unsafe);
assert.equal(details[0].children[2].textContent,'<script>alert(2)</script>');
assert.equal(details[0].children[1].children.length,0,'forecast text must not become HTML');
assert.equal(initialCards[0].children.find(node=>node.className==='radar-type').textContent,'Sajuliik (mudel): '+unsafe);
assert.equal(initialCards[0].children.filter(node=>node.className==='radar-source').length,1,'obsolete model timing note is removed');
assert.equal(initialCards[1].children.some(node=>node.className==='radar-type'),false,'no-start outlook has no model type badge');
assert.equal(h.fetches.length,2);assert.equal(h.timers.size,0);
assert.equal(h.fetches[1].options.credentials,'omit');
assert.ok(h.events.some(event=>event.type==='radar-data-updated'&&event.detail===next));

// Weather events and language changes share the same render path. Keep a
// user-closed explanation closed, retain focus, and restore optional content.
details[0].open=false;summaries[2].focus();
next.outlooks[names[0]]={...model,supporting:2,note:'Värskendatud selgitus'};
h.dispatch('weather-data-updated');
assert.equal(details[0].open,false);assert.equal(details[2].open,true);
assert.strictEqual(h.document.activeElement,summaries[2]);
assert.equal(details[0].children[1].textContent,'Värskendatud selgitus');
assert.match(initialCards[0].children.find(node=>node.className==='radar-source').textContent,/2\/3 mudeliperet/);
assert.deepEqual(initialCards[0].children.map(node=>node.tagName),['H3','STRONG','P','P','SPAN','DETAILS'],'a returning model timing note keeps its original reading order');
h.context.WeatherI18n.setLanguage('en',{remember:false});
assert.strictEqual(h.document.activeElement,summaries[2]);
assert.strictEqual(details[2].children[0],summaries[2]);
assert.equal(summaries[2].textContent,'About this estimate');
assert.equal(details[2].open,true);

// The range's spoken value includes the selected time and latest/history
// state, translated with the production catalog; browsing does not fetch.
const slider=h.get('radar-history');
assert.match(slider.getAttribute('aria-valuetext'),/^\d\d:\d\d · latest frame$/);
assert.equal(slider.value,'2');
slider.value='0';slider.dispatchEvent({type:'input',target:slider});
assert.equal(slider.getAttribute('aria-valuetext'),'13:50 · earlier frame');
assert.equal(h.get('radar-history-mode').hidden,false);
assert.equal(h.get('radar-return-live').hidden,false);
const newer={...next,frame:nextFrame+300,history:[...next.history,{frame:nextFrame+300,image:'third-image'}]};
h.respond(newer);h.advance(31);await h.intervals[0]();
assert.equal(slider.value,'0','a new frame does not move a historical selection');
assert.equal(slider.getAttribute('aria-valuetext'),'13:50 · earlier frame');
h.get('radar-return-live').dispatchEvent({type:'click'});
assert.equal(slider.value,'3');assert.equal(h.get('radar-history-mode').hidden,true);
assert.equal(slider.getAttribute('aria-valuetext'),'14:05 · latest frame');
assert.strictEqual(h.document.activeElement,summaries[2]);
sameCards();

const empty=harness({frame:NaN,history:[]});await empty.settle();
assert.equal(empty.get('radar-history').disabled,true);
assert.equal(empty.get('radar-time').textContent,'Värske radarikaader puudub.');
assert.equal(empty.get('radar-history').getAttribute('aria-valuetext'),'Radarikaadrid puuduvad');
empty.context.WeatherI18n.setLanguage('en',{remember:false});
assert.equal(empty.get('radar-history').getAttribute('aria-valuetext'),'No radar frames available');

const borderlineFrame=Date.parse('2026-11-28T11:42:00Z')/1000;
const borderline=harness({...initial,frame:borderlineFrame,history:[{frame:borderlineFrame,image:'borderline-image'}]});
await borderline.settle();
assert.doesNotMatch(borderline.get('radar-time').textContent,/aegunud või kinnitamata/,'an 18-minute frame is not stale');
assert.match(borderline.get('radar-time').textContent,/viivitusega/);
borderline.advance(120);borderline.dispatch('weather-data-updated');
assert.match(borderline.get('radar-time').textContent,/viivitusega/);
borderline.advance(1);borderline.dispatch('weather-data-updated');
assert.match(borderline.get('radar-time').textContent,/aegunud või kinnitamata/,'a frame older than 20 minutes is marked stale');
console.log('PASS: radar refresh preserves explanation nodes, open state and keyboard focus; text updates safely and history values are translated');

const borders=new Set(),overlays=new Set();
function layer(active,data){
 const entry={addTo(){active.add(data);return this},remove(){active.delete(data)}};
 return entry;
}
const fakeMap={fitBounds(){return this},on(){},getZoom(){return 7},invalidateSize(){}};
const leaflet={
 map:()=>fakeMap,tileLayer:()=>({addTo(){}}),
 circleMarker:()=>({bindTooltip(){return this},addTo(){return this},setTooltipContent(){}}),
 rectangle:(points,style)=>layer(borders,{points,style}),
 imageOverlay:(image,points)=>layer(overlays,{image,points})
};
const localBounds=[22.8,57.75,26.2,58.95],nationalBounds=[20.8,57.3,28.7,60.05];
const coverage=harness({frame,image:'national',bounds:nationalBounds,
 history:[{frame:frame-300,image:'local',bounds:localBounds},{frame,image:'national'}]},leaflet);
await coverage.settle();
const coverageNote=coverage.get('radar-layer-note'),coverageSlider=coverage.get('radar-history');
assert.equal(borders.size,0,'no outline on the national frame');
assert.equal(overlays.size,1,'national image remains visible');
assert.match(coverageNote.textContent,/Viirutatud/);
assert.doesNotMatch(coverageNote.textContent,/katkendjoon/i);
coverageSlider.value='0';coverageSlider.dispatchEvent({type:'input',target:coverageSlider});
assert.equal(borders.size,1,'cropped frames retain their dashed outline');
assert.equal([...borders][0].style.dashArray,'6 5');
assert.equal(overlays.size,1);
assert.match(coverageNote.textContent,/katkendjoonest/);
coverage.context.WeatherI18n.setLanguage('en',{remember:false});
assert.match(coverageNote.textContent,/outside the dashed line/);
coverage.get('radar-return-live').dispatchEvent({type:'click'});
assert.equal(borders.size,0,'local outline is removed when returning to live');
assert.equal(overlays.size,1);
assert.match(coverageNote.textContent,/Hatched areas/);
assert.doesNotMatch(coverageNote.textContent,/dashed line/);
console.log('PASS: nationwide overlay is borderless; cropped history keeps its outline and bilingual coverage notes');

const quietRows=names.map(name=>({name,echo_detected:false,echo_pixels:0}));
const quietFrame={...initial,motion:false,observations:quietRows};
const quiet=harness(quietFrame);await quiet.settle();
assert.equal(quiet.get('radar-echo-note').hidden,false);
assert.match(quiet.get('radar-echo-note').textContent,/Viies seirepunktis/);
quiet.context.WeatherI18n.setLanguage('en',{remember:false});
assert.match(quiet.get('radar-echo-note').textContent,/five monitored locations/);
quiet.get('radar-history').value='0';quiet.get('radar-history').dispatchEvent({type:'input',target:quiet.get('radar-history')});
assert.equal(quiet.get('radar-echo-note').hidden,true);
for(const observations of [quietRows.slice(1),[...quietRows,{...quietRows[0],echo_detected:true,echo_pixels:11}],quietRows.map((x,i)=>i===0?{...x,echo_pixels:9}:x)]){
 const uncertain=harness({...quietFrame,observations});await uncertain.settle();
 assert.equal(uncertain.get('radar-echo-note').hidden,true);
}
quiet.get('radar-return-live').dispatchEvent({type:'click'});
quiet.advance(601);quiet.dispatch('weather-data-updated');
assert.equal(quiet.get('radar-echo-note').hidden,true);
console.log('PASS: no-echo message requires all five fresh, unambiguous observations and hides on historical frames');
