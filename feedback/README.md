# Kontota tagasiside

1. Ava [Google Apps Script](https://script.google.com/home/projects/create) kontoga, millele tagasiside peab kuuluma. Kopeeri faili **Code.gs** sisu redaktorisse ja salvesta. Käivita funktsioon **setup** ja kinnita ligipääs. See loob sinu Google Drive’i privaatse tabeli.
2. Vali **Deploy → New deployment → Web app**. Vali käivitajaks **Me** ning ligipääsuks **Anyone** (ka sisselogimata külalised). Kopeeri avalik veebiaadress, mille lõpus on **/exec**.
3. Avaliku vormi ühendamiseks lisa faili **docs/feedback-config.json** sisu kujul `{"endpoint":"SINU_EXEC_AADRESS"}`. Avaliku lehe ja seadistuse võib nüüd koos avaldada. Ainult /exec aadressi võid saata ka vestluses.
4. Adminimenüü jaoks laadi arvutisse kaust **feedback**. Ava seal terminal ja käivita `py install.py`. Sisesta töötava adminiserveri kaust ja sama /exec aadress. Kolmas sisend on privaatne lugemisvõti, mille leiad Apps Scriptis **Project Settings → Script properties → reader**. Sisesta võti ainult oma arvutis. Seejärel taaskäivita adminiserver ja värskenda lehte.
5. Ava avalik vorm privaatses brauseriaknas, saada üks proovisõnum ja kontrolli adminimenüüs selle lehe- ja teemafiltrit. Tabeli jagamisõigused võivad jääda **Restricted**.

## Kuritarvitamise piirangud

- Avalik POST võtab vastu ainult kolme olemasoleva vormivälja URL-kodeeritud keha (kuni 48 KiB, sõnum kuni 4000 JavaScripti märgiühikut). Väärtused talletatakse endiselt privaatsesse tabelisse; valemina alustavale sõnumile lisatakse kaitsev ülakoma.
- Üks skriptilukk katab piirangute kontrolli, rea lisamise ja tabelisse kinnitamise. Üle kogu vormi lubatakse kuni 12 uut rida viimase 10 minuti ja 60 uut rida viimase 24 tunni jooksul. Täpselt sama lehe, teema ja sõnumi kordus 10 minuti jooksul ei lisa uut rida. Piirang ei kogu kliendi IP-aadressi ega tuvasta kasutajaid.
- Piiratud, vigast või kinnitamata salvestust eristab tulemuseleht edukast salvestusest. Apps Scripti tulemuseleht ei taga HTTP-taseme 429 vastust. Ühine kirjutuslimiit võib suure koormuse ajal ka päris tagasisidet ajutiselt takistada ega kaitse kõigi teenusemahu rünnete eest; seda ei tohi käsitleda täieliku ründetõkkena.
- Administraatori lugemisprotokoll (mode=read, privaatne võti ja nelja väljaga JSON-reada) ei muutu.

**Koodi testimine:** `node feedback/test.cjs` käivitab kohaliku Apps Scripti asendustega kontrolli; see ei kirjuta päris Google’i tabelisse.

**Olemasoleva teenuse uuendamine:** pärast testi tuleb samas Google Apps Scripti projektis asendada Code.gs, salvestada, valida **Deploy → Manage deployments → olemasoleva deployment’i Edit → New version → Deploy**. Säilita olemasolev /exec-aadress, tabel, lugemisvõti ja ligipääsuseaded; setup-funktsiooni pole vaja uuesti käivitada. GitHubi muudatus üksi ei uuenda töötavat Google’i veebirakendust. Pärast uuendamist tuleb eraldi kinnitada vaikimisi vormi ja autentitud lugemise toimimine (eelistatult testprojektis, ilma päris tagasisidet risustamata).
