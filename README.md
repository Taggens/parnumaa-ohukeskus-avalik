# Pärnu Ilmakeskus · avalik prooviversioon

Pärnu ja Pärnumaa ilmaandmete veeb. Jaotised: **Live-ilm**, **Ilmaprognoos**, **Sajuradar**, **Teeolud**, **Jõeseire**, **Mereseire**, **Andmeallikad** ja **Tagasiside**.

## Veebilehe avaldamine

GitHubis vali **Settings → Pages → Build and deployment → Deploy from a branch → main → /docs → Save**.

Veebiaadress: https://taggens.github.io/parnumaa-ohukeskus-avalik/

## Andmete värskus

Failis `docs/data/state.json` avaldatakse puhastatud päris ilma- ja prognoosiandmed: neli prognoosikohta, kuni kuus mudelit koha kohta ning 11 Pärnumaa teeilmajaama. Näidud võivad puududa või aeguda. Windowsi privaatse Ohukeskuse ekspordi peatumisel aegub see andmevoog.

GitHub Actionsi eraldi tööd uuendavad KAIA radarit (`radar.json`), jõeseiret (`rivers.json`) ja rannikujaamu (`marine.json`). Igal allikal ja mõõtmisel on oma ajatempel. XML-voo avaldamisaega ei esitata kinnitatud jaamamõõtmise ajana. Jõgede ajalugu on eraldi operatiivsetest näitudest; päringutõrkel säilivad vanade andmete algsed ajad koos viimase katse olekuga.

Brauser kontrollib andmete vanust ja katkestab liiga kaua kestvad päringud. 24/48 tunni summasid ja äärmusi arvutatakse ainult täieliku järjestikuse tunnikatvuse korral. Puuduv või aegunud näit asendub selgituse või kriipsuga, mitte nulli ega ohutu olukorra kinnitusega.

Avalike andmete eksportimiseks on eraldi Windowsi paigalduspakk `PARNUMAA_OHUKESKUS_AVALIK_PROOVIVERSIOON_V1_20261122.zip`. Selle andmesild vajab kohalikku kontrolli enne automaatse üleslaadimise kasutuselevõttu.

Avalikku hoidlasse **ei tohi** laadida privaatset `server.py`, SQLite'i, sisselogimisi, API-võtmeid, salajasi tokeneid, konfiguratsiooni ega kogu Windowsi Ohukeskuse kausta. Lubatud on ainult avaliku veebilehe failid ja puhastatud JSON-eksport.

## Piirangud

- Teeilmajaamade andmed on üksikute jaamade mõõtmised, mitte tee sõiduohutuse hinnang.
- Ametlikke hoiatusi vaata Ilmateenistusest, teeinfot Tark Teest.
- Kui Windowsi server ei tööta või eksport ei uuene, muutuvad selle ekspordi näidud aegunuks; eraldi pilvetööd jätkavad oma andmevoogude uuendamist.
- Avalik leht ei anna ligipääsu administraatori osale ega saada telefoniteavitusi. Tagasisidevorm salvestab sõnumi Google'i kaudu administraatorile.

## Regresioonikontroll

Käivita hoidla juurikas:

```sh
python scripts/update_marine.py --selftest
python scripts/update_rivers.py --selftest
python scripts/test_marine_public.py
python scripts/test_audit_backend.py
node scripts/test_public_frontend.mjs
```

Radari testid vajavad NumPy, h5py, Pillow ja pyproj pakette. Brauseri paigutust kontrollitakse eraldi ka kitsal ekraanil.

Kohalikud veebi- ja andmeekspordi testid ei asenda päris Windowsi andmevoo ning GitHub Pagesi HTTPS-testimist.


### Avalehe brauseri turvapoliitika (CSP)

GitHub Pagesi HTTP-päiseid ei saa selle staatilise projekti kaudu seadistada.
Avalehel kehtib HTML-i meta-CSP, mis lubab ainult oma skripte ja täpselt kinnitatud
siseste skriptide SHA-256 räsisid. Välised andmeallikad on piiratud lubatud
päritoludega. See ei asenda HSTS-, raamimiskaitse ega muid serveri HTTP-päiseid.

Kui muudad `docs/index.html` sisest JavaScripti, käivita
`python scripts/update_csp.py` ja testi avalehe vaateid uuesti.
`python scripts/update_csp.py --check` kontrollib vastavust; regressiooni- ja
avaldamisvoog ei lase aegunud poliitikat läbi. Ära luba skriptidele
`unsafe-inline`. Andmefailide tavauuendus ei nõua räside muutmist.

### Pikema ilmaprognoosi kandidaat (testiharu)

Ilmaprognoosilehel saab valida 6, 12, 24, 48 või 72 tundi; lühema
andmekatte korral näidatakse olemasolevat tundide arvu. Varasemad 24/48 tunni
kokkuvõtted ja hoiatusloogika on eraldi ning jäävad muutmata.

Uus 7-päeva vaade (homsest alates, seitse täis Eesti kalenderpäeva) kasutab
valikulist `state.json.weather.weekly` välja. See ei tee brauserist uusi
allikapäringuid. ECMWF IFS ja NOAA GFS esitatakse eraldi allikatena, nende
täispäevade hinnangute vahemikuna. Vahemik ei ole tõenäosus ega ametlik
hoiatus. Puuduvad või aegunud hinnangud on kriipsud, mitte nullid. Sademete
ja puhangute väärtused kuuluvad eelnevasse tunnivahemikku; järgmise päeva
kesköö lõpetab eelmise päeva summa/maksimumi. Päeva temperatuur on
tunniandmete min/max. 23/25 tunnised Eesti päevad ja aastavahetus on testitud.

**Windowsi andmetootja tuleb enne avaldamist eraldi testkeskkonnas kontrollida.**
`scripts/prepare_weekly_windows_candidate.py` loob ainult uude kausta kaks
kohaliku lähtekoodi kandidaatkoopiat ning `weekly_forecast.py` abimooduli;
ei muuda sisendfaile ega ekspordi reaalset andmebaasi. Näiteks:

```sh
python scripts/prepare_weekly_windows_candidate.py --server /safe-copy/server.py --exporter /safe-copy/export_snapshot.py --output /new-weekly-staging
```

Kandidaat pikendab juba olemasolevat ECMWF/GFS päringut kümne kalendripäevani (ka südaööd ületava ekspordi korral)
(seitse järgmist päeva ja sulgev kesköötund), jättes lühemate mudelite
päringud samaks. Põhiprognoos saab endiselt esimese viie päeva sisendi ja avalik
`places[].models[].hours` jääb 72-tunni piiriga. Ainult selgesõnalise
`forecast_days` ulatuse tagasilükkamise korral on üks viiepäevane tagasikäik;
429/403 või üldine võrgutõrge ei käivita uusi lisapäringuid. Nädala
andmetootja ja eksportija peavad abimooduli puudumisel toimima vanaviisi.
Abimooduli IANA 2026c Europe/Tallinn varu-TZif (esmalt eelistatakse
paigaldatud ajavööndiandmeid) väldib uue Windowsi sõltuvuse paigaldamist.
Allikas on [Open-Meteo](https://open-meteo.com/en/docs); pikemad mudelid
[ECMWF](https://open-meteo.com/en/docs/ecmwf-api) ja [GFS](https://open-meteo.com/en/docs/gfs-api).
Enne kasutuselevõttu tuleb kontrollida tegelikku andmekatet ja teenuse
kasutustingimusi; uut ajastatud päringut või tasulist teenust ei looda.

```sh
python -B scripts/test_weekly_forecast.py
node scripts/test_weekly_forecast_ui.cjs
python scripts/update_csp.py --check
```

Ära lae avalikku hoidlasse Windowsi privaatset lähtekoodi ega kandidaatkoopiaid.
