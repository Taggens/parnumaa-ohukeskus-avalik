/* V5.1 situation overview. Official warning and outage renderers remain in the main page. */
(() => {
'use strict';
const host = document.getElementById('situation');
if (!host || host.shadowRoot) return;
const root = host.attachShadow({mode:'open'});
const oldView = document.createElement('slot');
const panel = document.createElement('div');
panel.className = 'v51';
panel.hidden = true;
panel.innerHTML = '<style>' + "\n*{box-sizing:border-box}.v51{color:#f1f7ef;font:15px/1.5 'Segoe UI',sans-serif;--m:#94e6d3;--l:#294549;--s:#aec6c6;--y:#ffd089}header,nav,.bar,.line{display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap}header{padding:18px 0;border-bottom:1px solid var(--l)}nav{gap:22px}a{color:var(--m);text-decoration:none}a:hover{text-decoration:underline}small,.sub,footer{color:var(--s);font-size:13px}label,.tag{font:600 11px/1.6 monospace;letter-spacing:1.6px;color:var(--m);text-transform:uppercase}button,select{cursor:pointer;background:#10292b;color:inherit;border:1px solid #37585a;border-radius:9px;padding:10px 14px;font:inherit;font-size:14px}button:hover,select:hover,button.on{border-color:var(--m)}button.on{color:#092225;background:var(--m)}h1,h2,h3,p{margin:0}h1{font-size:clamp(29px,4vw,46px);letter-spacing:-.045em;line-height:1.15;margin:7px 0 16px}h2{font-size:21px;letter-spacing:-.03em;margin-bottom:10px}h3{font:var(--lv-heading,700 16px/1.35 sans-serif);letter-spacing:-.015em}section,.tile{border:1px solid var(--l);border-radius:16px;background:#0e2427;padding:22px;min-width:0}section,.grid{margin-top:16px}.hero{position:relative;overflow:hidden;padding:28px;background:linear-gradient(110deg,#133637,#0d252b)}.hero svg{position:absolute;height:135%;right:3%;top:-19%;opacity:.38}.hero article{position:relative;max-width:75%}.grid{display:grid;grid-template-columns:repeat(2,1fr);gap:14px}.grid section{margin:0}.tiles{grid-template-columns:repeat(3,1fr);gap:10px}.tile{text-align:left;padding:15px 19px;position:relative}.tile:after{content:'↗';position:absolute;top:13px;right:15px;color:var(--s)}.tile b{display:block;font:normal 30px Georgia;color:var(--m);margin:7px 0 3px}.amber,.amber b{color:var(--y)}.line{border-top:1px solid var(--l);padding:11px 0;gap:6px;font-size:14px}.line span:last-child{text-align:right;margin-left:auto}p{margin:7px 0}.mapgrid{display:grid;grid-template-columns:1.45fr 1fr;gap:20px;margin-top:16px}.chart{background:radial-gradient(ellipse at 60% 30%,#16383d,#082129);border-radius:12px;align-self:start;position:relative}.chart svg{width:100%;display:block}.pin{position:absolute;transform:translate(-50%,-50%);border-radius:50%;width:26px;height:26px;padding:0;background:#113336;color:var(--m);border:2px solid currentColor;font:bold 12px monospace}.pin.on{z-index:2;box-shadow:0 0 0 5px #87eed433}.pin.amber{color:var(--y);background:#49381e}.pin.dim{color:#b4c0bf;background:#283a3c}.pin.on{background:#a2ead8;color:#052527}#layers{display:flex;flex-wrap:wrap;gap:6px}#layers button{padding:7px 11px}.row{display:flex;width:100%;align-items:center;justify-content:space-between;border:0;border-bottom:1px solid var(--l);border-radius:0;background:transparent;padding:10px 3px;text-align:left;gap:8px}.row[aria-pressed=true]{color:var(--m);background:#173639}.row strong{text-align:right}.scroll{max-height:380px;overflow:auto}summary{cursor:pointer;color:var(--m);padding:10px 0}footer{margin-top:24px}section:target{border-color:var(--m)}.big{font:32px Georgia;color:var(--m)}.notice{border-left:3px solid var(--y);padding-left:12px;margin:12px 0}#status{font-size:12px;color:var(--s);margin-top:10px}button:focus-visible,a:focus-visible{outline:3px solid #ffdc96}\n@media(max-width:800px){nav{display:none}.mapgrid,.grid:not(.tiles){grid-template-columns:1fr}.tiles{grid-template-columns:repeat(2,1fr)}section,.hero{padding:16px}.hero article{max-width:100%}.hero svg{opacity:.13}.tile{padding:12px}.tile b{font-size:24px}.tile:after{display:none}.pin{width:21px;height:21px;font-size:11px}.scroll{max-height:280px}.line{font-size:13px}}\n\n.v51 {min-width:0; overflow-wrap:anywhere}\n.v51 [hidden], slot[hidden] {display:none!important}\n.v51 > .hero {margin-top:0}\n.v51 h2 {scroll-margin-top:96px}\n.v51 #sources,.v51 #official {align-self:start}\n.v51 #official {padding:14px 16px;scroll-margin-top:94px}\n.v51 #v51-official-title {margin:0 0 8px}\n.v51 #v51-official-title:focus-visible {outline:2px solid var(--m);outline-offset:3px}\n.v51 .hero h2 {font-size:var(--lv-title,clamp(28px,3.8vw,46px));line-height:1.15;letter-spacing:-1.6px;margin:7px 0 16px}\n.v51 .grid > * {min-width:0}\n.v51 .chart svg {pointer-events:none}\n.v51 .pin {min-width:24px;min-height:24px}\n.v51 #layers button {min-height:40px}\n@media (max-width:390px){.v51 .tile{padding:10px}.v51 .tile b{font-size:22px}}\n" + '</style>' + "<svg aria-hidden=\"true\" focusable=\"false\" width=\"0\" height=\"0\" style=\"position:absolute\"><defs><path id=\"county\" d=\"M152,378L151,379L151,378L149,379L148,381L148,380L146,380L147,380L146,381L146,380L145,381L143,380L143,381L142,380L142,381L140,382L140,384L139,386L140,387L139,389L138,390L139,391L137,398L136,401L139,409L140,410L140,412L141,412L142,414L144,411L146,411L148,412L150,409L149,408L150,405L151,405L152,404L152,403L153,403L153,402L154,403L155,402L153,399L155,396L156,394L154,391L155,388L158,387L156,387L156,386L156,387L157,387L156,383L158,380L156,381L155,379L152,378ZM196,332L194,333L193,335L192,339L190,340L189,339L189,340L187,342L188,343L187,345L185,346L184,344L183,345L182,351L188,348L190,348L190,345L193,342L193,339L194,339L194,336L196,333L196,332ZM81,264L81,266L81,267L80,266L80,266L80,269L83,271L82,271L83,272L84,272L85,275L87,276L86,272L84,271L84,267L81,264ZM524,43L522,42L512,44L510,46L501,44L494,44L494,43L485,43L485,41L481,40L481,42L482,42L480,44L480,45L478,45L478,48L477,48L476,51L473,52L472,52L471,53L468,51L468,49L467,48L464,50L462,52L458,52L458,54L456,57L452,58L450,61L450,66L447,67L444,79L442,78L440,80L437,80L437,78L435,75L435,71L434,70L435,68L434,68L433,65L432,56L436,38L431,32L425,30L425,28L423,27L418,24L412,28L409,30L409,32L406,33L405,37L400,39L398,38L399,36L397,35L390,38L383,34L381,33L380,34L376,29L372,31L367,30L367,29L364,28L361,30L356,41L355,43L348,46L347,48L340,50L335,54L327,55L327,52L325,51L325,51L331,45L327,39L323,35L320,34L318,34L315,36L313,41L301,47L299,50L299,55L298,60L296,62L297,63L292,69L291,68L290,70L282,72L282,73L279,74L273,79L271,80L270,84L268,83L268,82L266,81L261,80L260,79L238,74L234,71L229,69L227,69L224,67L222,68L209,72L192,58L192,58L187,64L179,69L178,68L163,72L165,74L153,72L153,69L150,66L150,66L149,66L145,68L142,71L143,71L143,71L143,78L145,79L147,88L147,98L137,101L137,105L134,111L127,109L116,101L117,98L115,98L110,92L107,94L112,98L115,108L114,110L110,111L116,127L122,136L125,138L125,146L120,142L116,143L115,143L114,143L110,141L107,144L102,142L101,143L95,140L94,145L92,145L91,147L89,146L88,147L84,148L81,153L75,151L72,155L67,153L61,146L57,146L56,146L55,146L47,148L47,149L43,152L40,151L39,151L35,147L33,149L30,153L30,153L30,154L30,154L32,154L34,157L35,157L36,158L35,159L36,160L35,160L36,161L38,162L40,163L39,165L40,164L41,165L41,164L41,163L41,164L41,163L42,164L43,164L44,165L43,166L43,167L44,167L44,168L47,165L46,163L46,163L47,160L48,159L48,161L49,158L50,157L51,158L50,162L53,161L53,160L52,163L53,163L53,164L55,163L54,164L55,165L54,165L55,165L54,166L54,165L53,166L52,166L53,168L52,169L52,171L54,171L55,172L56,171L55,174L56,176L54,176L55,176L53,175L54,177L52,181L54,180L55,181L55,184L56,186L55,186L55,187L53,190L53,197L52,197L53,199L53,198L54,198L53,200L54,202L53,204L51,204L53,207L52,208L51,207L51,208L51,210L53,211L53,213L51,216L52,216L54,215L53,215L54,215L52,216L55,218L56,223L60,228L61,230L60,231L61,231L63,236L63,243L66,246L67,247L69,251L69,254L68,254L68,254L68,255L70,254L72,257L72,263L69,263L71,265L71,266L73,269L72,269L73,269L74,271L77,274L77,273L78,274L78,268L79,267L80,266L77,266L77,267L76,267L76,269L74,264L75,263L77,265L78,265L78,262L79,263L79,261L79,260L83,265L84,265L84,264L85,265L86,266L85,267L86,268L87,268L88,267L89,266L87,265L88,264L94,271L94,270L97,270L95,266L96,264L97,264L97,259L100,258L102,259L102,261L105,264L106,267L109,271L109,274L113,280L116,280L118,283L120,284L121,285L122,285L124,275L130,279L132,281L133,278L135,277L135,278L135,277L139,280L141,285L143,284L143,286L144,287L143,288L144,288L144,289L145,289L145,287L145,286L143,286L143,285L143,284L144,285L144,283L145,284L147,287L147,287L147,288L148,288L149,291L149,292L152,296L151,293L152,291L151,287L151,284L152,284L151,282L151,281L153,282L154,281L154,283L157,289L158,291L158,291L157,291L158,291L159,293L160,292L162,293L163,294L164,298L165,298L164,298L163,300L164,300L164,302L165,302L164,303L166,303L166,303L167,303L166,304L167,304L167,306L168,305L166,306L167,308L169,308L169,311L170,313L170,316L174,320L174,322L175,322L175,323L177,323L176,323L177,324L177,324L179,324L178,325L181,325L184,328L186,329L186,333L187,334L186,335L188,336L187,334L190,332L188,331L188,328L190,328L191,326L194,326L192,324L194,326L193,324L194,322L197,322L199,319L200,319L201,319L201,317L200,316L201,317L202,316L204,314L203,313L204,311L207,313L206,314L208,314L207,315L210,312L210,312L211,312L211,313L211,312L211,311L211,311L211,312L212,311L212,313L213,312L213,313L214,312L214,314L215,311L217,311L218,310L219,310L219,313L223,309L229,309L231,307L233,308L234,305L235,307L234,310L235,307L234,305L233,303L237,294L236,293L237,292L237,291L238,291L237,289L239,282L241,277L240,272L241,270L241,268L242,266L241,263L240,263L242,262L242,259L241,258L242,258L242,258L242,257L241,257L242,257L241,256L242,256L241,256L242,256L241,255L242,254L242,254L242,254L243,253L245,247L248,245L260,243L273,243L279,242L287,243L289,244L291,243L292,245L293,245L294,246L295,247L297,249L294,253L296,251L298,248L299,248L295,254L299,248L313,254L317,257L318,257L317,257L322,262L324,265L323,264L323,265L324,267L325,267L325,268L329,273L332,279L333,287L333,293L331,295L329,295L331,296L330,297L327,300L325,300L324,302L323,305L321,305L320,307L321,307L318,308L318,309L316,308L317,310L313,312L311,310L312,312L310,312L312,312L312,314L310,314L309,316L306,317L305,318L303,318L302,320L301,321L300,324L299,325L297,324L296,325L296,326L299,328L299,328L300,328L300,332L298,338L299,340L299,340L299,341L297,343L295,343L296,343L296,344L295,343L296,344L295,345L296,345L294,346L295,347L294,348L293,349L294,349L292,351L294,352L295,352L296,354L295,354L296,356L294,359L294,359L293,360L293,360L293,361L294,361L294,361L293,361L294,362L292,366L291,369L294,366L294,368L296,368L295,368L296,369L295,369L296,369L296,371L296,375L298,376L296,376L299,379L300,381L299,384L298,386L298,388L300,391L298,391L300,391L299,392L301,393L299,393L299,393L299,394L298,394L300,397L299,397L299,398L298,398L297,398L298,398L300,398L298,398L299,398L299,398L299,398L300,400L298,405L298,407L298,408L295,407L294,408L293,408L294,408L295,410L297,408L297,409L295,411L296,411L295,413L298,415L296,415L297,416L299,417L298,419L300,420L300,421L300,421L298,422L300,423L299,424L301,423L300,424L300,426L299,427L300,428L298,436L296,439L296,443L294,444L294,447L293,448L292,448L293,449L291,449L293,449L291,450L292,450L291,450L292,451L292,452L291,451L291,453L289,465L287,468L285,469L283,472L281,471L276,484L276,490L274,497L272,499L271,509L270,517L269,518L268,517L269,518L270,519L269,518L268,517L269,518L268,522L267,524L266,523L267,524L266,523L267,524L266,526L264,532L263,532L262,533L262,539L261,542L262,542L260,543L261,544L264,544L278,546L278,550L293,541L291,530L293,526L289,525L294,515L310,511L309,509L312,508L312,504L316,502L319,503L321,500L329,497L332,493L340,499L342,504L346,505L351,498L350,497L351,495L360,494L365,502L373,493L378,493L381,491L381,481L401,476L409,487L411,485L413,485L419,482L445,465L459,464L467,460L475,447L473,445L473,441L471,442L470,437L471,432L470,429L465,427L466,423L469,416L481,410L478,405L479,402L479,399L480,400L491,399L492,401L495,403L496,400L500,400L499,403L501,403L503,394L500,391L499,393L497,392L498,391L496,390L496,389L493,386L494,381L498,382L500,377L498,378L497,374L498,371L497,370L500,367L502,372L504,378L502,383L504,383L504,382L506,383L506,380L508,380L508,377L508,376L508,375L506,376L505,373L505,372L505,372L505,371L507,367L511,367L512,361L508,362L508,359L510,358L510,356L514,354L523,356L526,354L526,351L530,349L533,350L533,352L532,352L533,355L534,355L534,356L535,357L536,356L535,353L536,352L539,352L540,350L538,343L538,340L540,339L539,334L537,331L537,329L536,329L535,327L536,324L540,323L541,322L541,321L545,320L543,319L543,309L542,308L542,307L526,304L513,296L508,285L504,282L503,282L496,283L492,286L491,286L492,283L491,283L491,281L491,279L490,279L490,281L488,281L480,279L473,276L455,280L452,268L457,235L456,222L455,221L456,219L460,222L465,215L466,214L464,211L466,208L465,207L466,207L465,207L466,206L465,206L464,206L465,204L464,205L463,204L463,203L465,202L464,185L470,182L471,174L472,173L480,171L483,172L486,165L490,164L491,165L491,166L498,163L498,162L499,163L501,160L502,161L503,157L505,155L506,155L509,154L509,158L510,158L513,154L515,154L516,151L513,151L515,149L515,144L517,143L520,140L517,138L519,137L521,135L536,134L537,133L537,131L532,129L533,126L533,123L531,122L532,120L531,110L529,110L528,113L527,112L529,106L527,105L530,103L537,100L541,97L556,54L546,47L545,49L544,48L543,49L543,47L542,46L540,45L540,46L539,45L538,44L524,43Z\"/></defs></svg><section class=hero><svg viewBox=\"0 0 590 575\"><use href=\"#county\" fill=\"#225155\" stroke=\"#90dccc\" stroke-width=\"2\"/></svg><article><div class=tag>Pärnumaa</div><h2 id=\"v51-title\" tabindex=\"-1\">Olukord ja hoiatused</h2><div id=brief></div><div id=status role=status></div></article></section>\n<div class=\"grid tiles\" id=tiles></div>\n<section id=map><div class=tag data-numbered>01　/　Piirkonnad</div><h2>Pärnumaa olukorrakaart</h2><div id=layers></div><div class=mapgrid><div><div class=chart id=chart></div><small id=map-legend>Numbrid vastavad loendile. Kollane tähistab tähelepanekut, hall puuduvat või vana näitu. Asukohad on ligikaudsed.</small></div><div><div id=detail></div><div class=scroll id=list></div></div></div></section>\n<section id=\"seas\"><div class=tag>Mereseire　/　EH2000</div><div class=bar><h2>Meretase viimase 24 tunni jooksul</h2><a href=\"#marine\">Ava Mereseire ↗</a></div>\n<p class=sub>Kõik neli jaama samal skaalal. Üle 45 minuti pikkused andmelüngad on joonel katkestused. Tunnimuutuse kõrval on tegelik ajavahe. Kohalikud tähelepanupiirid +100, +150 ja +180 cm kehtivad ainult Pärnu kinnitatud näidule.</p>\n<div class=grid id=seaCards></div><p class=sub>Kihnu sadama aeg on tõlgendatud Eesti ajana. TalTechi HTTP-allika näidud on informatiivsed. Graafik täieneb mõõtmiste lisandudes.</p></section>\n<div class=grid><section><div id=\"power\"></div><slot name=\"power-details\"></slot></section><section id=history></section><section id=sources></section><section id=\"official\" aria-labelledby=\"v51-official-title\"><h2 id=\"v51-official-title\" tabindex=\"-1\">Ametlikud hoiatused</h2><slot name=\"priority\"></slot><slot name=\"warning-meta\"></slot></section></div><p><a href=\"#roads\">Teeolud ↗</a> · <a href=\"#rivers\">Jõeseire ↗</a></p><footer>Puuduv näit või hoiatuse puudumine ei kinnita ohutuid olusid.<p>Maakonnapiir: <a href=\"https://www.geoboundaries.org/\">geoBoundaries gbOpen</a> · <a href=\"https://creativecommons.org/licenses/by/4.0/\">CC BY 4.0</a></p></footer>";
const style = document.createElement('style');
style.textContent = "slot[hidden],.v51[hidden]{display:none!important}"+
 ".v51 .tag[data-numbered]{display:flex;align-items:center;gap:10px}"+
 ".v51 .tag[data-numbered]::before{content:'';flex:0 0 21px;border-top:2px solid #74bfae}";
root.append(style,oldView,panel);
const stationsSlot=document.createElement('slot');
stationsSlot.name='station-measurements';
panel.querySelector('#map').after(stationsSlot);
style.textContent+=' .pin.temp-pin{width:auto;min-width:36px;height:24px;padding:0 4px;border-radius:8px;white-space:nowrap}'+
 '@media(max-width:600px){.pin.temp-pin{min-width:30px;font-size:10px;height:23px}}';
const slots = [
 [document.getElementById('situation-priority'),'priority'],
 [document.getElementById('official-warning-meta'),'warning-meta'],
 [document.getElementById('power-heading')?.parentElement,'power-details'],
 [document.getElementById('situation-station-panel'),'station-measurements']
];
function display(ready){
 host.toggleAttribute('data-v51-situation',ready);
 for(const [el,name] of slots) if(el) el.slot=ready?name:'';
 oldView.hidden=ready;
 panel.hidden=!ready;
 host.setAttribute('aria-labelledby',ready?'v51-title':'situation-heading');
 if(ready){
  host.removeAttribute('aria-labelledby');
  host.setAttribute('aria-label',english()?'Situation and warnings':'Olukord ja hoiatused');
 }else host.removeAttribute('aria-label');
}
const english=()=>globalThis.WeatherI18n?.language==='en'||document.documentElement.lang==='en';
const warn={view:(feed)=>globalThis.SituationWarningView(feed)};
let D={}, pending=false, updated=0, coords={};
const en = {
 'Olukord ja hoiatused':'Situation and warnings',
 'Ametlikud hoiatused':'Official warnings',
 'Pärnumaa olukorrakaart':'Pärnu County situation map',
 'Pärnumaa':'Pärnu County',
 'Piirkonnad':'Areas',
 'Numbrid vastavad loendile. Kollane tähistab tähelepanekut, hall puuduvat või vana näitu. Asukohad on ligikaudsed.':'Numbers match the list. Yellow means a local observation to note; grey means missing or stale data. Locations are approximate.',
 'Ava Mereseire':'Open marine monitoring',
 'Meretase viimase 24 tunni jooksul':'Sea level over the last 24 hours',
 'Kõik neli jaama samal skaalal. Üle 45 minuti pikkused andmelüngad on joonel katkestused. Tunnimuutuse kõrval on tegelik ajavahe. Kohalikud tähelepanupiirid +100, +150 ja +180 cm kehtivad ainult Pärnu kinnitatud näidule.':'All four stations share a scale. Gaps longer than 45 minutes break the line. The comparison shows its actual time interval. Local thresholds +100, +150 and +180 cm apply only to verified Pärnu readings.',
 'Kihnu sadama aeg on tõlgendatud Eesti ajana. TalTechi HTTP-allika näidud on informatiivsed. Graafik täieneb mõõtmiste lisandudes.':'Kihnu Harbour times are interpreted as Estonian local time. TalTech HTTP readings are informational. The graph fills in as measurements arrive.',
 'Puuduv näit või hoiatuse puudumine ei kinnita ohutuid olusid.':'Missing data or the absence of a warning does not mean conditions are safe.',
 'Maakonnapiir:':'County boundary:',
 'Pärnumaa ja Liivi lahe põhjaosa kohta pole voos kehtivaid ega eelseisvaid hoiatusi.':'There are no active or upcoming warnings in the feed for Pärnu County or the northern Gulf of Riga.',
 'Pärnumaa ja Liivi lahe hoiatusi kokku':'Warnings for Pärnu County and the northern Gulf of Riga:',
 'Ametlike hoiatuste seis on kinnitamata.':'Official warning status is unverified.',
 'Kohalikke tähelepanekuid':'Local observations:',
 'Andmed on osalised.':'Coverage is partial.',
 'Mõned andmed puuduvad':'Some data are unavailable',
 'Põhiandmete eksport':'Main data export',
 'Kontrollitud':'Checked',
 'Nähtavus on värske':'Recent visibility:',
 'jaamas':'stations',
 '-st.':' total.',
 'Ilmahoiatused':'Weather warnings',
 'Kehtivad ja tulevased':'Active and upcoming',
 'Tuulepuhang':'Wind gust',
 'Vähim nähtavus':'Lowest visibility',
 '4 jaama kaardil':'4 stations on the map',
 'Jõgede veetase':'River levels',
 'Jaama 24 h muutusega':'Stations with a 24 h comparison',
 'Elektrikatkestused':'Power outages',
 'Mõjutatud kliendid':'Affected customers',
 'Hoiatused':'Warnings',
 'Puhangud':'Gusts',
 'Nähtavus':'Visibility',
 'Libedus':'Slipperiness',
 'Meretase':'Sea level',
 'Mereseire':'Marine monitoring',
 'Jõed':'Rivers','Jõeseire':'River monitoring','Teeolud':'Road conditions',
 'Katkestused':'Outages',
 'Vanad ja puuduvad':'Stale and missing',
 'Õhutemperatuur':'Air temperature',
 'Kaardil on jaamade õhutemperatuurid. Hall tähis tähendab, et värsket näitu pole.':'Markers show station air temperatures. A grey marker means no recent reading.',
 'Mõõdetud õhutemperatuur, mitte teekatte temperatuur.':'Measured air temperature, not road-surface temperature.',
 'Keskkonnaagentuur':'Estonian Environment Agency',
 'Transpordiamet · teeilmajaam':'Transport Administration · road station',
 'XML avaldatud':'XML published',
 'Mõõtmisaeg teadmata':'Measurement time unknown',
 'Värske näit puudub':'No recent reading', 
 'Hoiatuspiirkonna tähis, mitte täpne piir.':'Approximate warning marker, not the exact boundary.',
 'Sadama- ja teejaamad · puhangud':'Harbour and road stations · gusts',
 'Teeilmajaamad · nähtavuskaugus':'Road-weather stations · visibility',
 'Teekatte seisund ja temperatuur':'Road surface condition and temperature',
 'Nelja jaama graafikud':'Four station graphs',
 'Veetase ja muutus eilse sama tunniga võrreldes. Kõrgveepiire pole voos.':'Water level and change since the same hour yesterday. The feed does not include flood thresholds.',
 'Omavalitsuste tähised, mitte rikkekohad.':'Municipality markers, not exact outage locations.',
 'Teeilma ja jõgede puuduvad või aegunud näidud.':'Missing or stale readings from monitoring stations.',
 'Algab hiljem':'Starts later',
 'Kehtib':'Active',
 'Aeg teadmata':'Time unknown',
 'Libeduse tunnus':'Sign of slippery conditions',
 'Võrdlus puudub':'No comparison',
 'Tunnivõrdlus puudub':'No hourly comparison',
 'Jõetase':'River level',
 'Kuiv':'Dry','Niiske':'Damp','Märg':'Wet','Lumi':'Snow','Lörts':'Slush',
 'nähtavus':'visibility','puhang':'gust','teekate':'road surface',
 'Viimase 24 tunni meretase sentimeetrites':'Sea level in centimetres over the last 24 hours',
 'Viimase ööpäeva mõõtmised puuduvad.':'No readings in the last 24 hours.',
 'Mõõtmine puudub':'No reading','Mõõdetud':'Measured','Aegunud':'Stale','Mõõtmised':'Readings','nüüd':'now',
 'Laine':'Wave','suurim':'maximum','periood':'period','vesi':'water',
 'Rikked':'Faults','Plaanilised tööd':'Planned work','klienti':'customers','kliente':'customers',
 'Üheski omavalitsuses pole katkestusi registreeritud.':'No recorded outages in any municipality.',
 'ainult Elektrilevi võrk':'Elektrilevi network only','Seis kinnitamata.':'Status unverified.',
 'Elektrilevi kaart':'Elektrilevi map','Lünki ei leitud.':'No gaps found.','Näidud puuduvad.':'No readings available.',
 'Ajajoon':'Timeline','Viimased 24 tundi':'Last 24 hours',
 'Viimane kinnitatud meretaseme muutus, sajuga täistunnid Pärnus ja jõetaseme muutused vähemalt 2 cm tunnis. Hoiatuste ja katkestuste muutused kajastuvad kontrolli ajal või hoiatuse kehtivusaja järgi. Kontrollide vahele jäävad sündmused võivad puududa.':'Latest verified sea-level change, hours with precipitation in Pärnu, and river level changes of at least 2 cm per hour. Warnings and outages use the time checked or the warning validity time. Events between checks may not appear.',
 'Valitud sündmusi ei leitud.':'No matching events.','Veel ':'More: ',' sündmust':' events',
 'tunnisadu':'hourly precipitation','jõetase tunniga':'river level in one hour','meretase':'sea level','alates':'since',
 'uus või muudetud hoiatus':'warning added or changed','hoiatus jõustus':'warning came into effect',
 'hoiatuse kehtivusaja lõpp':'warning expired','teade kadus voost':'warning removed from feed',
 'märgitud lõpuaeg':'reported end time','Pärast andmelünka':'After a data gap',
 'rikked':'faults','plaanilised tööd':'planned work','osaline ajalugu':'partial history',
 'kontrolli ·':'checks ·','kontroll ·':'check ·','muutust':'changes','muutus':'change',
 'Andmekvaliteet':'Data quality','Andmete värskus':'Data freshness','Hoiatusvoog':'Warning feed',
 'Sadama tuul':'Harbour wind','Ranniku XML':'Coastal XML feed','Lennujaam':'Airport',
 'Jõgede fail':'River dataset','värske':'recent','kontrolli':'check','Andmeallikad':'Data sources',
 'Voogude ajad näitavad kontrolli või faili koostamist. Üksikute jaamade ajad leiad kaardilt.':'Feed times show when the source was checked or the file built. See the map for individual station timestamps.'
};
const keys=Object.keys(en).sort((a,b)=>b.length-a.length);
const phrases=new RegExp(keys.map(key=>key.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('|'),'gu');
const localize=s=>s.replace(phrases,k=>en[k]);
function translate(){
 if(!english())return;
 // Never translate independently rendered official warning text.
 const walker=document.createTreeWalker(panel,NodeFilter.SHOW_TEXT,{
  acceptNode: n => n.parentElement?.closest('style, [data-source-text]') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT
 });
 while(walker.nextNode()){
  const n=walker.currentNode;
  if(!Object.hasOwn(n,'v51Original'))n.v51Original=n.nodeValue;
  n.nodeValue=localize(n.v51Original);
 }
 panel.querySelectorAll('svg[aria-label]').forEach(n=>n.setAttribute('aria-label',localize(n.getAttribute('aria-label'))));
}

function seaPanel(now,rows,add){
 const m=D.marine,h=m.harbours||{},day=m.coastal_day_history,primary=D.state.weather.sea||{}
 const harbour=h.datum==='EH2000'?h.kihnu:null
 let info=[]
 for(const [name,code,xy] of [['Pärnu sadam','parnu',[24.465,58.378]],['Häädemeeste','86031',[24.49,58.08]],['Virtsu','26128',[23.51,58.57]],['Kihnu sadam','kihnu',[24.1185,58.228]]]){
  const coast=code[0]<='9',parnu=code==='parnu',source=coast?'Ilmateenistus':parnu?'TalTech':'TalTech · HTTP'
  const points=new Map()
  function push(t,v){
   let ms=Date.parse(t)
   if(Number.isFinite(v)&&v>=-500&&v<=600&&ms<=now&&ms>=now-25*3600000)points.set(ms,v)
  }
  if(coast){
   if(day?.vertical_datum==='EH2000')for(const q of day.stations?.[code]?.samples||[])push(q.observed_at_utc,q.sea_level_eh2000_cm)
   let q=m.timed_coastal?.[code]?.level
   push(q?.observed_at_utc,q?.sea_level_eh2000_cm)
  }else{
   if(h.datum==='EH2000')for(const pair of h[code+'_history']||[])push(...pair)
   if(parnu){
    for(const q of [...(D['observation-history'].stations?.sea||[])])push(q.time,q.level)
    if(primary.vertical_datum==='EH2000')push(primary.observed_at_utc,primary.level_cm)
   }else push(harbour?.observed_at_utc,harbour?.level_cm)
  }
  const all=[...points].sort((a,b)=>a[0]-b[0]),[t,v]=all.at(-1)||[],usable=now-t<=(parnu?40:45)*60000
  const past=all.filter(([x])=>Math.abs(t-x-3600000)<=600000).sort((a,b)=>Math.abs(t-a[0]-3600000)-Math.abs(t-b[0]-3600000))[0]
  const delta=usable&&past?v-past[1]:null
  const trend=delta==null?'Tunnivõrdlus puudub':(delta>0?'↑ ':delta<0?'↓ ':'→ ')+sign(delta)+' cm · '+Math.round((t-past[0])/60000)+' min'
  const value=usable?sign(v)+' cm':'—'
  add(4,name,value,t,parnu&&usable&&v>=100,!usable,xy)
  if(!usable)add(7,name,'Meretase',t,false,true,xy)
  const series=all.filter(([x])=>now-x<=86400000)
  info.push({name,source,t,usable,trend,value,series,code})
 }
 const values=info.flatMap(x=>x.series.map(p=>p[1])),lo=Math.min(...values,0)-2,hi=Math.max(...values,0)+2
 const X=t=>40+320*(1-(now-t)/86400000),Y=v=>14+85*(hi-v)/(hi-lo)
 function graph(series){
  if(!series.length)return '<p>Viimase ööpäeva mõõtmised puuduvad.</p>'
  let svg='<svg role="img" aria-label="Viimase 24 tunni meretase sentimeetrites" viewBox="0 0 372 122" style="width:100%;display:block;font:11px system-ui;fill:#bdd4d2">'
  for(const n of [hi,0,lo])svg+='<path stroke="#37585a" d="M40 '+Y(n)+'H360"/><text x="34" y="'+(Y(n)+4)+'" text-anchor="end">'+sign(n)+'</text>'
  for(const n of [24,18,12,6,0])svg+='<text x="'+(X(now-n*3600000)-(n===0?8:0))+'" y="118" text-anchor="middle">'+(n?'−'+n+' h':'nüüd')+'</text>'
  let path='',dots=''
  for(let i=0;i<series.length;i++){
   let [t,v]=series[i],x=X(t),y=Y(v)
   path+=(i&&t-series[i-1][0]<=45*60000?'L':'M')+x+' '+y
   dots+='<circle cx="'+x+'" cy="'+y+'" r="2.4" fill="#94e6d3"><title>'+dt(t)+' · '+sign(v)+' cm</title></circle>'
  }
  return svg+'<path d="'+path+'" stroke="#94e6d3" stroke-width="2" fill="none"/>'+dots+'</svg>'
 }
 $('seaCards').innerHTML=info.map(({name,source,t,usable,trend,value,series,code})=>'<section><div class=bar><h3>'+name+'</h3><small>'+source+'</small></div><div class=bar><b class=big>'+value+'</b><span>'+trend+'</span></div><small class="'+(usable?'':'amber')+'">'+(usable?'Mõõdetud ':t?'Aegunud · ':'Mõõtmine puudub ')+dt(t)+'</small>'+graph(series)+(code==='kihnu'&&usable&&Date.parse(harbour?.observed_at_utc)===t?'<p class=sub>Laine '+num(harbour.wave_m)+' m · suurim '+num(harbour.maximum_m)+' m · periood '+num(harbour.period_s)+' s · vesi '+num(harbour.water_c)+' °C</p>':'')+'<details><summary>Mõõtmised ('+series.length+')</summary><div class=scroll>'+series.slice().reverse().map(([t,v])=>line(dt(t),sign(v)+' cm')).join('')+'</div></details></section>').join('')
}


function timeline(data,now,events){
 const day=86400000,from=now-day,report=[]
 for(const key of ['warnings','power']){
  const warning=key==='warnings',title=warning?'Hoiatused':'Elektrilevi'
  let rows=(data[key].history_v1||[]).filter(([t])=>t*1000<=now).sort((a,b)=>a[0]-b[0])
  let last=null,gap=false,count=0,changes=0
  function note(t,message){
   if(t>from&&t<=now){events.push([new Date(t).toISOString(),message]);changes++}
  }
  for(const [stamp,state] of rows){
   const t=stamp*1000
   if(!Array.isArray(state)){if(t>from)gap=true;continue}
   if(t>from)count++
   if(last&&t>from){
    const long=t-last.t>30*60000
    if(long)gap=true
    const prefix=long?'Pärast andmelünka · ':''
    if(warning){
     const keyOf=x=>JSON.stringify(x)
     const before=new Set(last.state.map(keyOf)),after=new Set(state.map(keyOf))
     for(const a of last.state){
      const [area,msg,start,end]=a,b=Date.parse(start),e=Date.parse(end)
      if(last.t<b&&b<=t&&b<e&&after.has(keyOf(a)))note(b,area+' · hoiatus jõustus · '+msg)
      if(last.t<e&&e<=t&&b<e)note(e,area+' · hoiatuse kehtivusaja lõpp · '+msg)
      else if(!after.has(keyOf(a))&&!(e<=last.t))note(t,prefix+area+' · teade kadus voost'+(e>t?' (märgitud lõpuaeg '+dt(end)+')':'')+' · '+msg)
     }
     for(const a of state)if(!before.has(keyOf(a)))note(t,prefix+a[0]+' · uus või muudetud hoiatus · '+a[1])
    }else{
     let a=new Map(last.state.map(([name,...nums])=>[name,nums])),b=new Map(state.map(([name,...nums])=>[name,nums]))
     for(const name of new Set([...a.keys(),...b.keys()])){
      let old=a.get(name)||[0,0,0,0],cur=b.get(name)||[0,0,0,0]
      for(const i of [0,2])if(old[i]!==cur[i]||old[i+1]!==cur[i+1])
       note(t,prefix+name+' · '+(i?'plaanilised tööd':'rikked')+' '+old[i]+' → '+cur[i]+', kliente '+old[i+1]+' → '+cur[i+1])
     }
    }
   }
   last={t,state}
  }
  let partial=gap||!last||last.t<now-1800000||!rows.some(([t,a])=>Array.isArray(a)&&t*1000<=from&&t*1000>=from-1800000)
  report.push(title+' · '+count+(count===1?' kontroll · ':' kontrolli · ')+changes+(changes===1?' muutus':' muutust')+(partial?' · osaline ajalugu':''))
 }
 return report
}

const $=id=>root.getElementById(id),base='',esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;'),num=n=>Number.isFinite(n)?n.toLocaleString('et-EE'):'—',sign=n=>(n>0?'+':'')+num(n),dt=t=>Number.isFinite(+new Date(t))&&t?new Date(t).toLocaleString('et-EE',{timeZone:'Europe/Tallinn',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}):'—',line=(a,b)=>`<div class=line><span>${a}</span><span>${b}</span></div>`,link=(id,t)=>`<a href="${base}#${id}">${t} ↗</a>`
let layer=2,pick=0,mode='Salvestatud andmed',fallback=[]
const places={'Pärnu sadam':[24.465,58.378],Oore:[24.768,58.463],Kaansoo:[25.222,58.577],Riisa:[24.99,58.49],Aesoo:[24.91,58.57],Tahkuse:[24.86,58.52],Laadi:[24.61,58.28],Audru:[24.34,58.41],Nurme:[24.5,58.45],'Pärnu linn':[24.46,58.38],'Häädemeeste vald':[24.51,58.08],'Kihnu vald':[23.98,58.13],'Lääneranna vald':[23.82,58.65],'Põhja-Pärnumaa vald':[24.83,58.66],'Saarde vald':[24.96,58.15],'Tori vald':[24.8,58.48]}
const labels=['Hoiatused','Puhangud','Nähtavus','Libedus','Meretase','Jõed','Katkestused','Vanad ja puuduvad','Õhutemperatuur']
const tempLayer=labels.length-1, tempHashes=['#region','#situation/temperature'];
let temperatureFocusPending=false;
globalThis.openSituationTemperature=()=>{
 if(!active())return false;
 layer=tempLayer;pick=0;temperatureFocusPending=true;
 if(D.state)update();
 return host.hasAttribute('data-v51-situation');
};
function focusTemperature(){
 if(!temperatureFocusPending||!tempHashes.includes(location.hash))return;
 const button=root.querySelector('[data-layer="'+tempLayer+'"]');
 if(!button||panel.hidden)return;
 temperatureFocusPending=false;
 $('map').scrollIntoView({block:'start',inline:'nearest',behavior:'instant'});
 button.focus({preventScroll:true});
}
function render(){
let now=Date.now(),fresh=(t,m)=>now-Date.parse(t)<=m*60000&&now-Date.parse(t)>=-60000,s=D.state,air=s.weather.live||{},sea=s.weather.sea||{},w=warn.view(D.warnings),ok=w.status!=='stale',pw=powerSummary(D.power),c=pw?.county,r=D.rivers,roads=RoadObservations.merge({...s.roads,available:s.roads?.available===true},D['roads-fallback'],Object.keys(coords)),names=RoadObservations.publicNames(roads,Object.keys(coords)),stations=names.map(name=>roads?.stations.find(x=>x.name===name)||{name,values:{}}),coast=officialCoastWind(D.marine),airport=D.marine.airport,
sig=situationSignals({air,sea,coast,airport,stations,expectedRoadNames:names}),vis=stations.filter(x=>!sig.missingRoads.includes(x.name)).sort((a,b)=>a.values.visibility_m-b.values.visibility_m),lowest=vis[0],gust=fresh(air.observed_at_utc,30)&&Number.isFinite(air.gust_ms)?air.gust_ms:null,level=sig.missing.includes('sea')?null:sea.level_cm,
rivers=(r?.observations?.stations||[]).map(x=>{let h=r.operational?.stations?.find(a=>a.code===x.code)?.hours||[],last=h.at(-1),prev=h.find(a=>Date.parse(last?.t)-Date.parse(a.t)===86400000);return {...x,h,last,delta:fresh(last?.t,120)&&Number.isFinite(last?.cm)&&Number.isFinite(prev?.cm)?last.cm-prev.cm:null}}),valid=rivers.filter(x=>Number.isFinite(x.delta)),issues=[],events=[]
let W=ok?w.local.length?'Pärnumaa ja Liivi lahe hoiatusi kokku '+w.local.length:'Pärnumaa ja Liivi lahe põhjaosa kohta pole voos kehtivaid ega eelseisvaid hoiatusi.':'Ametlike hoiatuste seis on kinnitamata.'
let rows=labels.map(()=>[]),add=(i,name,val,t,alert=false,miss=false,xy=places[name])=>rows[i].push({name,val,t,alert,miss,xy})
for(const x of globalThis.v5SituationTemperatureRows?.(D.marine)||[]){
 const current=Number.isFinite(x.value)&&fresh(x.time,60);
 const value=current?(x.value>0?'+':'')+x.value.toFixed(1).replace('.',english()?'.':','):'—';
 add(tempLayer,x.name,current?value+' °C':'—',current?x.time:null,false,!current,x.xy);
 Object.assign(rows[tempLayer].at(-1),{station:x.station,provider:x.provider,feed:x.feed,pin:current?value+'°':'—'});
}
rows[tempLayer].sort((a,b)=>a.miss-b.miss);
for(let a of w.local)add(0,a.area,a.status==='future'?'Algab hiljem':a.status==='active'?'Kehtib':'Aeg teadmata',a.starts_at_utc,true,false,/laht|lahe/i.test(a.area)?[24.18,58.13]:[24.6,58.55])
add(1,'Pärnu sadam',(gust==null?'—':num(gust)+' m/s'),air.observed_at_utc,false,!Number.isFinite(gust))
seaPanel(now,rows,add)
for(let x of stations){
 let v=x.status==='varske'?(x.values||{}):{},g=v.wind_gust_ms,b=v.visibility_m,ice=x.status==='varske'&&(/ice|slipperyRoad/.test(v.road_status)||RoadObservations.possibleIcing(x)),put=(i,k,value,alert,miss)=>add(i,x.name,value,x.readings?.[k]?.measured_at_utc,alert,miss,coords[x.name])
 put(1,'wind_gust_ms',(g==null?'—':num(g)+' m/s'),false,g==null)
 put(2,'visibility_m',(b==null?'—':num(b)+' m'),b!=null&&b<1000,b==null)
 put(3,'road_status',ice?'Libeduse tunnus':({dry:'Kuiv',moist:'Niiske',wet:'Märg',snowOnTheRoad:'Lumi',slushOnRoad:'Lörts'}[v.road_status]||v.road_status||'—')+' · '+num(v.road_temp_c)+' °C',ice,!v.road_status)
 if(ice)issues.push(x.name+' · võimalik libedus')
 
 let missing=[b==null?'nähtavus':'',g==null?'puhang':'',!v.road_status?'teekate':''].filter(Boolean)
 if(missing.length)add(7,x.name,missing.join(', '),null,false,true,coords[x.name])
}
for(let x of rivers){
 add(5,x.name,(fresh(x.last?.t,120)?num(x.last.cm)+' cm · ':'')+(x.delta==null?'Võrdlus puudub':sign(x.delta)+' cm / 24 h'),x.last?.t,false,x.delta==null)
 if(!fresh(x.last?.t,120))add(7,x.name,'Jõetase',x.last?.t,false,true)
 for(let [i,a] of x.h.entries()){let b=x.h[i-1];if(b&&fresh(a.t,1440)&&Date.parse(a.t)-Date.parse(b.t)===3600000&&Number.isFinite(a.cm)&&Number.isFinite(b.cm)&&Math.abs(a.cm-b.cm)>=2)events.push([a.t,x.name+' · jõetase tunniga '+sign(a.cm-b.cm)+' cm'])}
}
if(pw)for(let x of pw.municipalities)add(6,x.name,(x.fault_customers+x.planned_customers)+' klienti',pw.checked_at_utc,x.faults+x.planned>0)

if(gust==null)add(7,'Pärnu sadam','Tuulepuhang',air.observed_at_utc,false,true)
if(level!=null&&sea.trend_verified&&Number.isFinite(sea.change_last_hour_cm)&&fresh(sea.comparison_time_utc,120))events.push([sea.observed_at_utc,'Pärnu · meretase '+sign(sea.change_last_hour_cm)+' cm alates '+dt(sea.comparison_time_utc)])
for(let x of sig.signals)issues.push(({wind:'Sadam · tuul',coast:'Rannik · tuul',fog:'Lennujaam · udu',visibility:x.station+' · nähtavus',sea:'Meretase'})[x.kind]+' '+(x.code||num(x.value)+({visibility:' m',sea:' cm'}[x.kind]||' m/s')))

let coverage=vis.length+' / '+names.length,partial=sig.missing.length||!pw||valid.length<rivers.length||fallback.length||!ok
$('brief').innerHTML=`<h3 class="${!ok||w.local.length?'amber':''}">${W}</h3><p class="${partial||issues.length?'amber':''}">${issues.length?'Kohalikke tähelepanekuid '+issues.length+' · ':''}${partial?'Andmed on osalised. ':''}Nähtavus on värske ${vis.length} jaamas ${names.length}-st.</p>`
$('status').textContent=mode+' · Põhiandmete eksport '+dt(s.published_at_utc)+(fallback.length?' · Mõned andmed puuduvad':'')
$('tiles').innerHTML=[['Ilmahoiatused',ok?w.local.length:'—','Kehtivad ja tulevased',0,!ok||w.local.length],['Tuulepuhang',(gust==null?'—':num(gust)+' m/s'),'Pärnu sadam',1,gust==null],['Vähim nähtavus',(lowest?num(lowest.values.visibility_m)+' m':'—'),(lowest?.name||'—')+' · '+coverage+' jaama',2,vis.length<names.length||lowest?.values.visibility_m<1000],['Meretase',(level==null?'—':sign(level)+' cm'),'Pärnu · 4 jaama kaardil',4,level==null||level>=100],['Jõgede veetase',valid.length+' / '+rivers.length,'Jaama 24 h muutusega',5,valid.length<rivers.length],['Elektrikatkestused',pw?c.fault_customers+c.planned_customers:'—','Mõjutatud kliendid',6,!pw||c?.faults+c?.planned]].map(([title,v,n,i,b])=>`<button class="tile ${b?'amber':''}" data-go="${i}">${title}<b>${v}</b><small>${n}</small></button>`).join('')
$('power').innerHTML=`<div class=tag data-numbered>03　/　Elektrilevi</div><h2>Elektrikatkestused</h2>${pw?`<p class=big>${c.fault_customers+c.planned_customers} klienti</p>${line('Rikked',c.faults+' · '+c.fault_customers+' klienti')}${line('Plaanilised tööd',c.planned+' · '+c.planned_customers+' klienti')}<p>${pw.municipalities.filter(x=>x.faults+x.planned).map(x=>esc(x.name)).join(', ')||'Üheski omavalitsuses pole katkestusi registreeritud.'}</p><small>${dt(pw.checked_at_utc)} · ainult Elektrilevi võrk</small>`:'Seis kinnitamata.'}<p><a href="https://elektrilevi.ee/et/katkestused/katkestuste-kaart">Elektrilevi kaart ↗</a></p>`
for(let a of D['observation-history'].hourly_rain_history?.hours||[])if(a.timestamp_verified&&fresh(a.observed_at_utc,1440)&&a.value_mm>0)events.push([a.observed_at_utc,'Pärnu · tunnisadu '+num(a.value_mm)+' mm'])
let coverageLog=timeline(D,now,events);events.sort((a,b)=>Date.parse(b[0])-Date.parse(a[0]))
let ev=events.map(([t,v])=>line(dt(t),esc(v)))
$('history').innerHTML=`<div class=tag data-numbered>04　/　Ajajoon</div><h2>Viimased 24 tundi</h2><p class=sub>Viimane kinnitatud meretaseme muutus, sajuga täistunnid Pärnus ja jõetaseme muutused vähemalt 2 cm tunnis. Hoiatuste ja katkestuste muutused kajastuvad kontrolli ajal või hoiatuse kehtivusaja järgi. Kontrollide vahele jäävad sündmused võivad puududa.</p><p class=sub>${coverageLog.join("<br>")}</p>${ev.slice(0,5).join('')||'Valitud sündmusi ei leitud.'}${ev.length>5?'<details><summary>Veel '+(ev.length-5)+' sündmust</summary>'+ev.slice(5).join('')+'</details>':''}`
$('sources').innerHTML='<div class=tag data-numbered>05　/　Andmekvaliteet</div><h2>Andmete värskus</h2>'+[['Hoiatusvoog',D.warnings.checked_at_utc,ok],['Sadama tuul',air.observed_at_utc,!sig.missing.includes('wind')],['Meretase',sea.observed_at_utc,level!=null],['Nähtavus '+coverage,roads?.checked_at_utc,vis.length===names.length],['Ranniku XML',coast?.feed_time,!!coast],['Lennujaam',airport?.observed_at_utc,!sig.missing.includes('airport')],['Jõgede fail',r.generated_at_utc,fresh(r.generated_at_utc,90)&&valid.length===rivers.length],['Elektrilevi',D.power.checked_at_utc,!!pw]].map(([n,t,b])=>line(n,`<small class="${b?'':'amber'}">${dt(t)} · ${b?'värske':'kontrolli'}</small>`)).join('')+'<small>Voogude ajad näitavad kontrolli või faili koostamist. Üksikute jaamade ajad leiad kaardilt.</small><p>'+link('sources','Andmeallikad')+'</p>'
rows[2].sort((a,b)=>namesort(a)-namesort(b))
function namesort(a){return stations.find(x=>x.name===a.name)?.values.visibility_m??Infinity}
function draw(){
let a=rows[layer];if(!a[pick])pick=0;let v=a[pick],seen=[]
 const legend=$('map-legend');if(legend){
  const caption=layer===tempLayer?'Kaardil on jaamade õhutemperatuurid. Hall tähis tähendab, et värsket näitu pole.':'Numbrid vastavad loendile. Kollane tähistab tähelepanekut, hall puuduvat või vana näitu. Asukohad on ligikaudsed.';
  if(legend.textContent!==(english()?localize(caption):caption))legend.textContent=caption;
 }
$('layers').innerHTML=labels.map((n,i)=>`<button data-layer="${i}" aria-pressed="${i===layer}" class="${i===layer?'on':''}">${n}</button>`).join('')
let points=a.map((o,i)=>{
if(!o.xy||!o.xy.every(Number.isFinite))return ['','']
let x=30+(o.xy[0]-23.61)*310,y=22+(58.76-o.xy[1])*590,X=x,Y=y
for(let j=0;j<90&&seen.some(([u,v])=>Math.hypot(X-u,Y-v)<(layer===tempLayer?76:47));j++){X=x+Math.cos(j*2.4)*Math.sqrt(j+1)*20;Y=y+Math.sin(j*2.4)*Math.sqrt(j+1)*20}
X=Math.max(-20,Math.min(574,X));Y=Math.max(26,Math.min(549,Y));seen.push([X,Y])
return [`<path d="M${x} ${y}L${X} ${Y}" stroke="#c1dfdb" stroke-width="2"/><circle cx="${x}" cy="${y}" r="3" fill="white"/>`,`<button class="pin ${layer===tempLayer?'temp-pin':''} ${o.alert?'amber':o.miss?'dim':''} ${pick===i?'on':''}" data-pick="${i}" aria-label="${esc(o.name+(layer===tempLayer?' · '+o.val:''))}" aria-pressed="${pick===i}" style="left:${(X+36)/6.26}%;top:${Y/5.75}%">${layer===tempLayer?esc(o.pin):i+1}</button>`]
})
$('chart').innerHTML=`<svg viewBox="-36 0 626 575"><defs><pattern id="grid" width="56" height="56" patternUnits="userSpaceOnUse"><path d="M56 0H0V56" stroke="#285258" fill="none"/></pattern></defs><rect x="-36" width="100%" height="100%" fill="url(#grid)"/><use href="#county" fill="${layer===0&&w.local.some(x=>!/laht|lahe/i.test(x.area))?'#795333':'#215054'}" stroke="#70bbae" stroke-width="2"/><text x="64" y="458" fill="#91bcc4" font-size="18" letter-spacing="3">LIIVI LAHT</text><text x="530" y="510" fill="#9ddbcc">↑ N</text>${points.map(p=>p[0]).join('')}</svg>${points.map(p=>p[1]).join('')}`
$('detail').innerHTML=`<h3>${labels[layer]}</h3><p class=sub>${['Hoiatuspiirkonna tähis, mitte täpne piir.','Sadama- ja teejaamad · puhangud','Teeilmajaamad · nähtavuskaugus','Teekatte seisund ja temperatuur','EH2000 · <a href=#seas>Nelja jaama graafikud ↓</a>','Veetase ja muutus eilse sama tunniga võrreldes. Kõrgveepiire pole voos.','Omavalitsuste tähised, mitte rikkekohad.','Teeilma ja jõgede puuduvad või aegunud näidud.','Mõõdetud õhutemperatuur, mitte teekatte temperatuur.'][layer]}</p>${v?layer===tempLayer?`<p style="color:var(--m)">${esc(v.name)} · ${esc(v.val)}</p>${v.miss?'<p class=sub>Värske näit puudub</p>':`<p class=sub>${esc(v.station)} · ${v.provider==='agency'?'Keskkonnaagentuur':'Transpordiamet · teeilmajaam'}</p><p class=sub>${v.feed?'XML avaldatud':'Mõõdetud'} <span>${dt(v.t)}</span>${v.feed?' · Mõõtmisaeg teadmata':''}</p>`}`:`<p style="color:var(--m)">${esc(v.name)} · ${esc(v.val)} <small>${dt(v.t)}</small></p>`:layer===0?W:layer===6?'Seis kinnitamata':layer===7?'Lünki ei leitud.':'Näidud puuduvad.'}`
let scroll=$('list').scrollTop
$('list').innerHTML=a.map((o,i)=>`<button class="row ${o.alert?'amber':''}" aria-pressed="${i===pick}" data-pick="${i}"><span>${i+1}. ${esc(o.name)}</span><strong>${esc(o.val)}</strong></button>`).join('')
$('list').scrollTop=scroll;translate()
}
draw()
$('map').onclick=e=>{let d=e.target.dataset;if(d.layer!=null){layer=+d.layer;pick=0;$('list').scrollTop=0;if(layer!==tempLayer&&tempHashes.includes(location.hash))history.replaceState(null,'','#situation')}else if(d.pick!=null)pick=+d.pick;else return
let q=e.target.classList.contains('pin')?'.pin':d.layer!=null?'#layers button':'.row';draw();root.querySelectorAll(q)[d.layer!=null?layer:pick]?.focus({preventScroll:true})}
$('tiles').onclick=e=>{let t=e.target.closest('button');if(!t)return;layer=+t.dataset.go;pick=0;$('list').scrollTop=0;draw();if(layer===0)$('v51-official-title').focus({preventScroll:true});$(layer===0?'official':layer===6?'power':'map').scrollIntoView({block:'start'})}
}

function update(){
 try{
  // Preserve the open measurement/timeline disclosures and the focused map control.
  const opened=[...panel.querySelectorAll('details')].map(e=>e.open);
  const old= root.activeElement;
  const group=old?.parentElement?.id;
  const key= old?.dataset?.layer!==undefined?'layer':old?.dataset?.pick!==undefined?'pick':old?.dataset?.go!==undefined?'go':null;
  const value=key?old.dataset[key]:null;
  render();
  panel.querySelectorAll('details').forEach((el,i)=>el.open=!!opened[i]);
  if(!english()){
   const walk=document.createTreeWalker(panel,NodeFilter.SHOW_TEXT);
   while(walk.nextNode())if(Object.hasOwn(walk.currentNode,'v51Original'))walk.currentNode.nodeValue=walk.currentNode.v51Original;
  }
  translate();
  const newlyReady=!host.hasAttribute('data-v51-situation');
  display(true);
  if(newlyReady)requestAnimationFrame(()=>document.dispatchEvent(new Event('weather-station-panel-ready')));
  const openingTemperature=temperatureFocusPending;
  focusTemperature();
  if(key&&group&&!openingTemperature)root.getElementById(group)?.querySelector('[data-'+key+'="'+value+'"]')?.focus({preventScroll:true});
 }catch(error){
  display(false);
  console.warn('Situation overview could not render; using the existing warning view.',error);
 }
}
const active=()=>host.classList.contains('active')&&!document.hidden;
async function refresh(){
 if(pending||!active())return;
 pending=true;
 try{
  const names=['state','marine','roads-fallback','rivers','warnings','power','observation-history'];
  const values=await Promise.allSettled(names.map(async name=>{
   if(name!=='observation-history')return globalThis.PublicData.read(name);
   const response=await fetch('./data/observation-history.json',{cache:'no-store',signal:AbortSignal.timeout(8500)});
   if(!response.ok)throw new Error('Observation history unavailable');
   return response.json();
  }));
  const next=Object.fromEntries(names.map((name,i)=>[name,values[i].status==='fulfilled'?values[i].value:null]));
  if(!next.state?.weather||!next.marine||!next.rivers||!next.warnings||!next.power){
   updated=Date.now();D={};display(false);return;
  }
  next['observation-history']??={};
  coords=Object.fromEntries((next.state.roads?.stations||[]).filter(s=>s?.name&&Number.isFinite(s.lon)&&Number.isFinite(s.lat)).map(s=>[s.name,[s.lon,s.lat]]));
  fallback=names.filter(name=>values[names.indexOf(name)].status==='rejected');
  updated=Date.now();
  mode='Kontrollitud '+dt(updated);
  D=next;
  update();
 }finally{pending=false}
}
function show(){
 if(!active())return;
 if(D.state)update();
 if(Date.now()-updated>120000)void refresh();
}
document.addEventListener('weather-section-changed',show);
document.addEventListener('visibilitychange',show);
document.addEventListener('weather-language-changed',()=>{if(active()&&D.state)update()});
document.addEventListener('public-data-refresh',refresh);
document.addEventListener('v5-day-stations',()=>{if(active()&&D.state&&layer===tempLayer)update()});
root.addEventListener('click',event=>{
 const anchor=event.target.closest('a');
 if(anchor?.hash==='#seas'){
  event.preventDefault();
  $('seas').scrollIntoView();
 }
});
setInterval(show,60000);
if(active()&&tempHashes.includes(location.hash))globalThis.openSituationTemperature();
show();
})();
