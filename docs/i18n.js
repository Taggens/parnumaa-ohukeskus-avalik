/* Local UI translations. Raw weather records, IDs and form values stay intact. */
(() => {
 'use strict';
 const entries=new Map(),textSources=new WeakMap(),attributeSources=new WeakMap();
 let matcher=null,started=false,observer;
 let language='et';
 let requested=null,saved=null;
 try{requested=new URL(location.href).searchParams.get('lang')}catch{}
 try{saved=localStorage.getItem('parnu-language')}catch{}
 language=['et','en'].includes(requested)?requested:saved==='en'?'en':'et';
 const escape=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
 const letter=c=>!!c&&/[\p{L}\p{M}]/u.test(c);
 function add(rows){
  for(const [source,et,en] of rows){
   if(typeof source!=='string'||!source||typeof et!=='string'||typeof en!=='string')throw new TypeError('Invalid translation entry');
   entries.set(source,{et,en});
  }
  matcher=null;
 }
 function translate(value,lang=language){
  const source=String(value??'');
  if(entries.has(source))return entries.get(source)[lang]??source;
  const trimmed=source.trim();
  if(trimmed&&entries.has(trimmed)){
   const start=source.indexOf(trimmed);
   return source.slice(0,start)+(entries.get(trimmed)[lang]??trimmed)+source.slice(start+trimmed.length);
  }
  if(!matcher){
   const keys=[...entries.keys()].sort((a,b)=>b.length-a.length).map(escape);
   matcher=keys.length?new RegExp(keys.join('|'),'gu'):/(?!)/gu;
  }
  return source.replace(matcher,(match,offset,whole)=>{
   // A short label must never alter a place name or a longer source word.
   if(letter(match[0])&&letter(whole[offset-1])||letter(match.at(-1))&&letter(whole[offset+match.length]))return match;
   return entries.get(match)[lang]??match;
  });
 }
 function excluded(node){
  return !!(node.nodeType===1?node:node.parentElement)?.closest('script,style,noscript,[translate="no"],[data-no-translate]');
 }
 function rewriteText(node){
  const current=node.nodeValue;
  let record=textSources.get(node);
  if(!record||current!==record.rendered)record={source:current,rendered:current};
  const translated=translate(record.source);
  record.rendered=translated;textSources.set(node,record);
  if(current!==translated)node.nodeValue=translated;
 }
 const attributes=['aria-label','title','placeholder','alt','label'];
 function rewriteAttributes(node){
  if(node.tagName==='OPTION'&&!node.hasAttribute('value'))node.setAttribute('value',node.textContent);
  let records=attributeSources.get(node);
  if(!records){records=new Map();attributeSources.set(node,records);}
  const names=node.tagName==='META'&&['description','apple-mobile-web-app-title'].includes(node.name)?[...attributes,'content']:attributes;
  for(const name of names){
   if(!node.hasAttribute(name))continue;
   const current=node.getAttribute(name);
   let record=records.get(name);
   if(!record||current!==record.rendered)record={source:current,rendered:current};
   const translated=translate(record.source);record.rendered=translated;records.set(name,record);
   if(current!==translated)node.setAttribute(name,translated);
  }
 }
 function walk(root){
  if(!root||excluded(root))return;
  if(root.nodeType===3){rewriteText(root);return;}
  if(root.nodeType!==1&&root.nodeType!==9&&root.nodeType!==11)return;
  if(root.nodeType===1){rewriteAttributes(root);if(root.tagName==='TEXTAREA')return;}
  for(const child of root.childNodes)walk(child);
 }
 function setLanguage(value,{remember=true}={}){
  if(!['et','en'].includes(value))return;
  language=value;document.documentElement.lang=value;
  const select=document.getElementById('site-language');if(select)select.value=value;
  if(remember){
   try{localStorage.setItem('parnu-language',value)}catch{}
   const url=new URL(location.href);url.searchParams.set('lang',value);
   history.replaceState(history.state,'',url);
  }
  walk(document.documentElement);
  document.dispatchEvent(new CustomEvent('weather-language-changed',{detail:{language:value}}));
 }
 function start(){
  if(started)return;started=true;
  const select=document.getElementById('site-language');
  if(select)select.addEventListener('change',()=>setLanguage(select.value));
  observer=new MutationObserver(records=>{
   const roots=new Set();
   for(const record of records){
    if(record.type==='childList')for(const node of record.addedNodes)roots.add(node);
    else roots.add(record.target);
   }
   for(const root of roots)if(root.isConnected)walk(root);
  });
  observer.observe(document.documentElement,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:[...attributes,'content']});
  setLanguage(language,{remember:false});
 }
 globalThis.WeatherI18n={add,translate,setLanguage,start,get language(){return language},get locale(){return language==='en'?'en-GB':'et-EE'}};
 if(typeof document!=='undefined')document.documentElement.lang=language;
})();
