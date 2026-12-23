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
