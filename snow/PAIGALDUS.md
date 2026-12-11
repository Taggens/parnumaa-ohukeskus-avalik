# Lumekaardi andmevorm

Paigalda uude, eraldi Google Apps Scripti projekti faili Code.gs. Käivita ainult üks kord funktsioon setup: see loob sinu Drive'i privaatse mõõtmiste tabeli. Ava Apps Scriptis Deploy → New deployment → Web app → Execute as me → Who has access: Anyone. Avalikuks muutub ainult rakenduse URL, mitte tabel.

Enne veebilehe aktiveerimist kontrolli konto alt välja logides, et /exec tagastab JSON-vastuse `{"schema":"community-snow-v1","ok":true,"rows":[]}`. Lisa kontrollitud /exec URL faili docs/snow-config.json. Testi sisestamist brauseris ja kahtlasest näidust teatamist, seejärel peida proovikanne privaatlehel (veerus „Peida (JAH)“ kirjuta JAH). Aegunud näitu ei kuvata kaardil, privaatne tabel jääb haldamiseks alles. Täpset GPS-i, aadressi, nime ega IP-aadressi rakendus tabelisse ei lisa. Geograafiline punkt tähistab piirkonda, mitte mõõtja kodu.
