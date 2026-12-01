import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
const source=await readFile(new URL('../docs/visit-statistics.js',import.meta.url),'utf8');
function client(saved){
 const nodes=new Map(),calls=[],storage=new Map(saved?[['parnu-statistics-consent-v1',JSON.stringify(saved)]]:[]);
 class Element{constructor(){this.handlers={};this.hidden=false;}set innerHTML(value){for(const m of value.matchAll(/id="([^"]+)"/g))nodes.set(m[1],new Element());}set id(v){this.name=v;nodes.set(v,this);}get id(){return this.name;}append(){}setAttribute(k,v){this[k]=v;}addEventListener(k,f){(this.handlers[k]??=[]).push(f);}fire(k,e={}){for(const f of this.handlers[k]||[])f(e);}focus(){}}
 const document=new Element();document.body=new Element();document.head=new Element();document.createElement=()=>new Element();document.getElementById=id=>nodes.get(id);document.querySelector=()=>new Element();document.hidden=false;
 const window=new Element();window.WeatherI18n={language:'et'};
 const location={hash:'#live'};const localStorage={getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)};
 vm.runInNewContext(source,{window,document,location,localStorage,Date,JSON,AbortSignal,fetch:(url,options)=>{calls.push({url,options});return Promise.resolve({ok:true});}});
 return {nodes,calls,storage,document,window,location};
}
const c=client();assert.equal(c.calls.length,0);assert.equal(c.nodes.get('statistics-choice').hidden,false);
c.nodes.get('statistics-deny').fire('click');c.location.hash='#radar';c.document.fire('weather-section-changed');assert.equal(c.calls.length,0);
c.nodes.get('statistics-settings').fire('click');c.nodes.get('statistics-allow').fire('click');assert.equal(c.calls.length,1);assert.deepEqual(JSON.parse(c.calls[0].options.body),{page:'radar',consent:true});assert.equal(c.calls[0].options.credentials,'omit');assert.equal(c.calls[0].options.referrerPolicy,'no-referrer');
c.window.fire('hashchange');c.window.fire('popstate');assert.equal(c.calls.length,1);
c.nodes.get('statistics-settings').fire('click');c.nodes.get('statistics-allow').fire('click');assert.equal(c.calls.length,1);
c.location.hash='#forecast';c.document.fire('weather-section-changed');assert.equal(c.calls.length,2);
c.nodes.get('statistics-settings').fire('click');c.nodes.get('statistics-deny').fire('click');c.location.hash='#live';c.document.fire('weather-section-changed');assert.equal(c.calls.length,2);
const declined=JSON.parse(c.storage.get('parnu-statistics-consent-v1'));assert.equal(client(declined).calls.length,0);
assert.equal(client({version:1,allowed:true,expires:Date.now()-1}).calls.length,0);
assert.equal(client({version:1,allowed:true,expires:Date.now()+10000}).calls.length,1);
const d=client({version:1,allowed:true,expires:Date.now()+10000});d.storage.set('parnu-statistics-consent-v1',JSON.stringify(declined));d.window.fire('storage',{key:'parnu-statistics-consent-v1'});d.location.hash='#radar';d.document.fire('weather-section-changed');assert.equal(d.calls.length,1);
console.log('PASS no events before consent, refusal, withdrawal, SPA deduplication, preference expiry and cross-tab withdrawal');