import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const html=fs.readFileSync(path.join(root,'docs/index.html'),'utf8');
const start=html.indexOf('/* Section navigation and the mobile drawer');
const source=html.slice(start,html.indexOf("$('okf-place').addEventListener('change',renderForecast);",start));
let checks=0;
const equal=(actual,want,message)=>{assert.equal(actual,want,message);checks++;};
function setup(mobile=false,queuedFrames=null){
 const document={activeElement:null,events:[],dispatchEvent(event){this.events.push(event);return true;},listeners:{},addEventListener(name,cb){this.listeners[name]=cb;}};
 class Node {
  constructor(id){this.id=id;this.attrs=new Map();this.listeners={};this.classes=new Set();this.dataset={};this.textContent='';this.inert=false;this.children=[];
   this.classList={contains:c=>this.classes.has(c),add:c=>this.classes.add(c),remove:c=>this.classes.delete(c),toggle:(c,yes)=>{yes?this.classes.add(c):this.classes.delete(c);}};}
  querySelectorAll(){return this.children;}
  querySelector(){return this;}
  setAttribute(k,v){this.attrs.set(k,String(v));}
  getAttribute(k){return this.attrs.get(k)??null;}
  removeAttribute(k){this.attrs.delete(k);}
  addEventListener(name,cb){this.listeners[name]=cb;}
  contains(node){return node===this||this.children.includes(node);}
  focus(options){document.activeElement=this;this.focusOptions=options;}
  getClientRects(){return this.hidden?[]:[{}];}
  scrollIntoView(options){this.scrollOptions=options;}
  click(){this.listeners.click?.();}
 }
 document.documentElement=new Node('html');document.body=new Node('body');
 const titles={live:'Live',situation:'Situation',forecast:'Forecast',radar:'Radar',roads:'Roads',rivers:'Rivers',marine:'Marine',sources:'Sources',feedback:'Feedback'};
 const sections=Object.keys(titles),nodes=new Map();
 const $=id=>{if(!nodes.has(id))nodes.set(id,new Node(id));return nodes.get(id);};
 const buttons=sections.map(section=>{const n=new Node(section+'-button');n.dataset.section=section;return n;});
 buttons[0].setAttribute('aria-current','page');
 $('sidebar').children=buttons;
 const shortcut=new Node('shortcut');shortcut.dataset.goto='marine';
 document.querySelectorAll=selector=>selector==='[data-goto]'?[shortcut]:buttons;
 document.querySelector=selector=>selector.startsWith('#nav ')?buttons.find(b=>b.getAttribute('aria-current')==='page'):
  buttons.find(b=>selector.includes('"'+b.dataset.section+'"'));
 const media={matches:mobile,addEventListener(_name,cb){this.change=cb;}};
 const location={hash:'#live'},history={calls:[],replaceState(_s,_t,url){location.hash=url;},pushState(_s,_t,url){this.calls.push(url);location.hash=url;}};
 const window={scrollY:600,listeners:{},matchMedia:q=>q==='all'?{matches:true,addEventListener(){}}:media,scrollTo(options){this.scrollY=options.top;},addEventListener(name,cb){this.listeners[name]=cb;}};
 const context=vm.createContext({CustomEvent,document,window,location,history,titles,sections,$,stationNames:['Papiniidu','Ünnaste'],renderLocalStations:()=>{},requestAnimationFrame:cb=>queuedFrames?queuedFrames.push(cb):cb(),put:(id,text)=>{$(id).textContent=text;},localStorage:{setItem(){}}});
 vm.runInContext(source,context);
 return {context,document,window,media,location,history,$,buttons,shortcut,call:code=>vm.runInContext(code,context),key(key,shiftKey=false){let prevented=false;document.listeners.keydown({key,shiftKey,preventDefault(){prevented=true;}});return prevented;}};
}
{
 const a=setup();equal(a.$('sidebar').inert,true);
 a.buttons[2].click();equal(a.document.events.at(-1).type,'weather-section-changed');equal(a.document.events.at(-1).detail,'forecast');equal(a.window.scrollY,0,'new section starts at top');
 equal(a.document.activeElement,a.$('page-title'),'destination heading gets keyboard focus');
 equal(a.$('forecast').classList.contains('active'),true);equal(a.location.hash,'#forecast');
 equal(a.buttons[2].getAttribute('aria-current'),'page');equal(a.buttons[0].getAttribute('aria-current'),null);
 a.window.scrollY=900;a.shortcut.click();equal(a.window.scrollY,0);equal(a.$('marine').classList.contains('active'),true);
 const count=a.history.calls.length;a.window.scrollY=635;a.$('some-control').focus();a.location.hash='#situation';a.window.listeners.popstate();
 equal(a.window.scrollY,635,'history traversal preserves browser scroll restoration');
 equal(a.document.activeElement,a.$('some-control'),'history traversal does not steal focus');equal(a.history.calls.length,count);
 a.call("selectSection('unknown')");equal(a.$('situation').classList.contains('active'),true);
}
{
 const a=setup(true);equal(a.$('sidebar').inert,true,'closed drawer is inert');equal(a.$('sidebar').getAttribute('aria-hidden'),'true');
 a.$('menu-toggle').click();equal(a.$('sidebar').inert,false);equal(a.$('sidebar').getAttribute('aria-hidden'),null);
 equal(a.document.activeElement,a.buttons[0]);equal(a.$('menu-toggle').getAttribute('aria-expanded'),'true');
 a.buttons.at(-1).focus();equal(a.key('Tab'),true);equal(a.document.activeElement,a.$('phone-menu-close'));
 equal(a.key('Tab',true),true);equal(a.document.activeElement,a.buttons.at(-1));
 equal(a.key('Escape'),true);equal(a.document.activeElement,a.$('phone-more'));equal(a.$('sidebar').inert,true);
 equal(a.$('menu-toggle').getAttribute('aria-expanded'),'false');
 a.$('menu-toggle').click();a.buttons[3].click();equal(a.document.activeElement,a.$('page-title'));
 equal(a.$('sidebar').inert,true);equal(a.window.scrollY,0);
 a.$('menu-toggle').click();a.$('drawer-scrim').click();equal(a.document.activeElement,a.$('phone-more'));equal(a.$('sidebar').inert,true);
 a.media.matches=false;a.media.change();equal(a.$('sidebar').inert,true,'collapsed desktop drawer remains inert');equal(a.$('sidebar').getAttribute('aria-hidden'),'true');
 a.media.matches=true;a.media.change();equal(a.$('sidebar').inert,true);
}
{
 const a=setup();
 a.location.hash='#roads/Papiniidu';a.window.listeners.hashchange();
 equal(a.$('roads').classList.contains('active'),true);
 equal(a.document.activeElement.id,'road-row-Papiniidu');
 a.$('road-row-Ünnaste').hidden=true;
 a.location.hash='#roads/%C3%9Cnnaste';a.window.listeners.hashchange();
 equal(a.document.activeElement.id,'road-card-Ünnaste','mobile target when desktop row is hidden');
 a.location.hash='#situation/warnings';a.window.listeners.hashchange();
 equal(a.$('situation').classList.contains('active'),true);
 equal(a.document.activeElement.id,'official-warnings');
 a.location.hash='#stations';a.window.listeners.hashchange();
 equal(a.location.hash,'#vcompare');
 equal(a.$('situation').classList.contains('active'),true);
 equal(a.document.activeElement.id,'vcompare','old stations URL opens station comparison');
 for(const hash of ['#region','#situation/temperature']){
  a.location.hash=hash;a.window.listeners.hashchange();
  equal(a.$('situation').classList.contains('active'),true);
  equal(a.document.activeElement.id,'region','temperature route retains fallback if map enhancement is unavailable');
 }
 a.context.openSituationTemperature=()=>{a.$('temperature-layer-button').focus();return true;};
 a.call("selectSection('stations')");
 equal(a.location.hash,'#situation/temperature');
 equal(a.document.activeElement.id,'temperature-layer-button');
 a.location.hash='#live/airport';a.window.listeners.hashchange();
 equal(a.$('ka-station').value,'airport');equal(a.document.activeElement.id,'agency-station-measurement');
 a.location.hash='#live/coast';a.window.listeners.hashchange();
 equal(a.$('ka-station').value,'coast');
 a.location.hash='#live/harbour-wind';a.window.listeners.hashchange();
 equal(a.document.activeElement.id,'harbour-wind-measurement');
 a.location.hash='#live/sea';a.window.listeners.hashchange();
 equal(a.document.activeElement.id,'sea-risk-card');
 for(const hash of ['#roads/%','#roads/Unknown']){
  a.location.hash=hash;equal(a.call('openMeasurement(location.hash)'),false);
 }
}
{
 const a=setup(),graph=a.$('sea-history-details'),summary=a.$('sea-history-title'),wrapper=a.$('vstation-details');
 const outer=a.$('situation-station-compare');outer.tagName='DETAILS';wrapper.tagName='DETAILS';
 wrapper.children.push(graph);graph.parentElement=wrapper;wrapper.parentElement=outer;outer.parentElement=a.$('situation');
 a.location.hash='#sea-history-details';a.window.listeners.hashchange();
 equal(a.$('situation').classList.contains('active'),true);
 equal(a.location.hash,'#sea-history-details','published deep link is unchanged');
 equal(outer.open,true);equal(wrapper.open,true);equal(graph.open,true);
 equal(a.document.activeElement,summary);
 equal(summary.focusOptions.preventScroll,true);
 equal(graph.scrollOptions.block,'start');
 const click=a.$('sea-history-link').listeners.click;
 let prevented=0;
 a.$('sea-history-link').focus();
 click({button:0,ctrlKey:true,preventDefault(){prevented++;}});
 equal(prevented,0,'modified clicks are left to the browser');
 equal(a.document.activeElement,a.$('sea-history-link'));
 click({button:0,preventDefault(){prevented++;}});
 equal(prevented,1,'same-fragment click handles focus without adding a history entry');
 equal(a.document.activeElement,summary);
 equal(a.history.calls.length,0);
 a.document.body.focus();a.window.listeners.pageshow({persisted:false});
 equal(a.document.activeElement,summary,'native initial fragment focus reset is repaired');
 a.$('other-control').focus();a.window.listeners.pageshow({persisted:false});
 equal(a.document.activeElement,a.$('other-control'),'initial focus repair leaves visitor focus alone');
 a.document.body.focus();a.window.listeners.pageshow({persisted:true});
 equal(a.document.activeElement,a.document.body,'back-forward cache preserves restored focus');
 const frames=[],b=setup(false,frames);
 b.location.hash='#sea-history-details';b.window.listeners.hashchange();
 b.location.hash='#forecast';b.window.listeners.hashchange();frames.shift()();
 equal(b.document.activeElement,null,'no delayed focus transfer after leaving the link target');
 equal(b.$('sea-history-details').open,undefined);
}
console.log(`Navigation: ${checks} assertions passed.`);
{
 const cameraContext=vm.createContext({URL});
 vm.runInContext(fs.readFileSync(path.join(root,'docs/road-cameras.js'),'utf8'),cameraContext);
 const camera=cameraContext.RoadCameras;
 const ts=1796473877,now=ts*1000+120000;
 const row={site:286,sitename:'Papiniidu',lastpicture:ts,picture_url:'https://pildid.teeilm.ee/2026/12_05/cam/ee/cam_286_'+ts+'.jpg'};
 const frame=(patch,when=now)=>camera.cameraFrame('Papiniidu',{286:{...row,...patch}},when);
 equal(frame({}).url,row.picture_url,'camera link matches exact station and frame');
 equal(frame({sitename:'Reiu'}).url,undefined,'different evidence cannot masquerade as Papiniidu');
 equal(frame({sitename:1}).url,undefined,'malformed provider label rejected');
 equal(frame({site:87}).url,undefined,'wrong camera id rejected');
 equal(frame({picture_url:row.picture_url.replace('286','87')}).url,undefined);
 equal(frame({picture_url:row.picture_url.replace('pildid.teeilm.ee','example.com')}).url,undefined);
 equal(frame({},ts*1000+3600001).old,true,'old frame is not linked');
 equal(frame({},ts*1000-301000).url,undefined,'far-future frame is not linked');
 equal(camera.cameraFrame('Nurme',{},now).distanceKm,3.6,'nearby camera is not represented as the measurement point');
 equal(camera.cameraFrame('Unknown',{},now),null);
 console.log('Road camera identity, URL, distance and freshness checks passed.');
}
{
 const start=html.indexOf('function roadSearchKey');
 const stop=html.indexOf('function renderRoadStationViews',start);
 const context=vm.createContext({names:['Audru','Häädemeeste','Papiniidu','Reiu','Ünnaste','Võiste']});
 vm.runInContext(html.slice(start,stop),context);
 function search(query){
  context.query=query;
  return Array.from(vm.runInContext('matchingRoadStations(names,query)',context));
 }
 assert.deepEqual(search('  PÄRNU '),['Papiniidu']);
 assert.deepEqual(search('Parnu linn'),['Papiniidu']);
 assert.deepEqual(search('unnaste'),['Ünnaste']);
 assert.deepEqual(search('Reiu'),['Reiu']);
 assert.deepEqual(search('Tallinn'),[]);
 assert.equal(search('  ').length,6);
 console.log('Road station search aliases, diacritics and no-result case passed.');
}
