/* Aggregate page views, exclusively after consent. No visitor identifier. */
(()=>{
 'use strict';
 const ENDPOINT='https://parnu-ilmakeskus-statistika.lonetern1.chatgpt.site/collect';
 const KEY='parnu-statistics-consent-v1',MAX_AGE=180*24*60*60*1000;
 const PAGES=['live','situation','forecast','radar','roads','rivers','marine','sources','feedback'];
 const EN=()=>window.WeatherI18n?.language==='en';
 let preference=null,lastPage=null,shown=false;
 function readPreference(){try{const p=JSON.parse(localStorage.getItem(KEY));if(p?.version===1&&typeof p.allowed==='boolean'&&Number.isFinite(p.expires)&&p.expires>Date.now()&&p.expires<=Date.now()+MAX_AGE+60000)return p;localStorage.removeItem(KEY);}catch{}return null;}
 preference=readPreference();
 const box=document.createElement('aside');box.id='statistics-choice';box.hidden=true;box.setAttribute('aria-labelledby','statistics-heading');
 box.innerHTML='<h2 id="statistics-heading" tabindex="-1"></h2><p id="statistics-summary"></p><details><summary id="statistics-more"></summary><p id="statistics-detail"></p></details><div class="statistics-buttons"><button type="button" id="statistics-deny"></button><button type="button" id="statistics-allow"></button></div><p id="statistics-current" role="status"></p>';
 document.body.append(box);
 const style=document.createElement('style');style.textContent=`#statistics-choice{position:fixed;z-index:1100;right:20px;bottom:20px;width:min(520px,calc(100vw - 32px));box-sizing:border-box;max-height:85dvh;overflow:auto;background:#102b3e;color:#edf6ff;border:1px solid #68cbd1;border-radius:14px;padding:20px;box-shadow:0 12px 50px #0008;font:1rem/1.5 system-ui}#statistics-choice[hidden]{display:none}#statistics-choice h2{font-size:1.15rem;margin:0 0 8px}#statistics-choice p{margin:8px 0}#statistics-choice summary{cursor:pointer;color:#a7edf2}#statistics-choice details p{font-size:.875rem;color:#c5dbe5}.statistics-buttons{display:flex;gap:12px;margin-top:16px;flex-wrap:wrap}.statistics-buttons button,#statistics-settings{font:inherit;cursor:pointer;border:1px solid #68cbd1;border-radius:8px;background:#15394a;color:#fff;padding:10px 14px;min-height:44px}.statistics-buttons button{flex:1;min-width:140px}#statistics-settings{font-size:.875rem}#statistics-choice button:focus-visible,#statistics-settings:focus-visible{outline:3px solid #f6be57;outline-offset:3px}#statistics-current{font-size:.875rem;color:#c5dbe5}#statistics-current:empty{display:none}@media(max-width:720px){#statistics-choice{right:16px;bottom:12px;padding:16px}}`;
 document.head.append(style);
 const settings=document.createElement('button');settings.id='statistics-settings';settings.type='button';settings.setAttribute('aria-controls',box.id);settings.setAttribute('aria-expanded','false');
 (document.querySelector('#page-footer')||document.body).append(settings);
 const el=id=>document.getElementById(id);
 function translate(){
  el('statistics-heading').textContent=EN()?'Help improve Ilmakeskus?':'Kas aitad Ilmakeskust paremaks teha?';
  el('statistics-summary').textContent=EN()?'With your permission, we count views of page sections to see which weather information is useful. Declining does not affect the weather service.':'Sinu loal loendame leheosade vaatamisi, et näha, millist ilmainfot kasutatakse. Keeldumine ei mõjuta ilmainfo kasutamist.';
  el('statistics-more').textContent=EN()?'What is stored?':'Mida salvestame?';
  el('statistics-detail').textContent=EN()?'Pärnu Ilmakeskus stores daily totals by page section for 12 calendar months. We do not store IP addresses, visitor IDs, full URLs or device details in these statistics. Your choice is saved only in this browser for 180 days; it is not a tracking identifier. You can withdraw consent here at any time. Counting is hosted separately through OpenAI Sites / Cloudflare; hosting providers process connection data to deliver the service. Questions: use Feedback in the menu.':'Pärnu Ilmakeskus säilitab leheosade vaatamiste päevaseid koondarve 12 kalendrikuud. Statistikas ei salvestata IP-aadresse, külastajatunnuseid, täisaadresse ega seadmeandmeid. Sinu valik jääb ainult sellesse brauserisse 180 päevaks; see ei ole jälgimistunnus. Nõusoleku saad siin igal ajal tagasi võtta. Loendur töötab eraldi OpenAI Sitesi / Cloudflare’i teenuses; majutusteenuse pakkujad töötlevad ühendusandmeid teenuse osutamiseks. Küsimuste korral kasuta menüü Tagasisidet.';
  el('statistics-deny').textContent=EN()?'Do not allow':'Ei luba';
  el('statistics-allow').textContent=EN()?'Allow page-view counts':'Luban vaatamisi loendada';
  settings.textContent=EN()?'Statistics preferences':'Statistika valikud';
  el('statistics-current').textContent=preference?(EN()?(preference.allowed?'Current choice: counting allowed.':'Current choice: counting declined.'):(preference.allowed?'Praegune valik: loendamine lubatud.':'Praegune valik: loendamine keelatud.')):'';
 }
 function show(focus=false){shown=true;box.hidden=false;settings.setAttribute('aria-expanded','true');translate();if(focus)el('statistics-heading').focus();}
 function hide(){shown=false;box.hidden=true;settings.setAttribute('aria-expanded','false');}
 function pageView(){
  if(document.hidden)return;
  if(preference&&preference.expires<=Date.now()){preference=null;lastPage=null;show();}
  if(preference?.allowed!==true)return;
  const page=location.hash.slice(1)||'live';if(!PAGES.includes(page)||page===lastPage)return;
  lastPage=page;
  // No queue, retries or referrer: withdrawal stops all subsequent events.
  fetch(ENDPOINT,{method:'POST',headers:{'Content-Type':'text/plain;charset=UTF-8'},body:JSON.stringify({page,consent:true}),credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',keepalive:true,signal:AbortSignal.timeout(5000)}).catch(()=>{});
 }
 function choose(allowed){const wasAllowed=preference?.allowed===true;preference={version:1,allowed,expires:Date.now()+MAX_AGE};try{localStorage.setItem(KEY,JSON.stringify(preference));}catch{}if(!allowed||!wasAllowed)lastPage=null;hide();settings.focus({preventScroll:true});if(allowed)pageView();}
 el('statistics-deny').addEventListener('click',()=>choose(false));el('statistics-allow').addEventListener('click',()=>choose(true));settings.addEventListener('click',()=>shown?hide():show(true));
 document.addEventListener('weather-section-changed',pageView);document.addEventListener('weather-language-changed',translate);
 window.addEventListener('hashchange',pageView);window.addEventListener('popstate',pageView);document.addEventListener('visibilitychange',pageView);
 window.addEventListener('storage',e=>{if(e.key!==KEY&&e.key!==null)return;preference=readPreference();lastPage=null;translate();if(!preference)show();else hide();pageView();});
 translate();if(!preference)show();else pageView();
})();