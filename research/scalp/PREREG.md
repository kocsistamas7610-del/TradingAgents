# Arany (XAUUSD) skalp – előre rögzített hipotézisek (2026-12-15, az M5 adat megérkezése ELŐTT)

Adat: IC Markets XAUUSD M5 (bridge /bars, max 100000 bár ≈ 1,4 év), szerveridő (London 08:00 = 10:00, NY 09:30 = 16:30).
Felosztás: időrendben az első 60% IS, az utolsó 40% OOS. Kiegészítő független ellenőrzés: ugyanazok a szabályok
M15-ön a 2022-09 → M5-kezdet szakaszon (durvább, csak „proxy”).

Végrehajtási modell (research/intraday/engine.py): bid bárok, long ask-on be, bid-en ki; SL előbb, ha egy báron belül
SL és TP is talál (pesszimista); a kitöltő báron csak SL számít; költség = bár-spread + 0,15 USD extra spread + 0,07 USD
jutalék (7 USD/lot) + 0,05 USD csúszás stop-belépőn és SL-en; stressz: +0,35 extra spread, 0,10 csúszás.
Kockázat: 5000 USD × 0,4% = 20 USD; lot = floor(20 / (SL-táv × 100 + 7) , 0,01); ha 0,01 lot is >20 USD → vétó.
Minden ORB: sáv ≥ 1,0 USD (különben kihagyva). Minden kötés: fix SL + TP = 2R, nincs utánhúzás, max 1 nyitott pozíció, max 4 kötés/nap, 22:00 (szerver) EOD zárás.

Hipotézisek (fő paraméterek, a szomszédrács előre rögzítve):

- S1 London ORB skalp: sáv 10:00–10:15, stop-belépő a kitörésre 11:00-ig, SL a sáv túloldalán, max tartás 12 bár (1 óra).
  Szomszédok: sáv 10/15/20 perc × tartás 6/12/24 bár.
- S2 NY ORB skalp: sáv 16:30–16:45, belépés 17:30-ig, max tartás 12 bár. Szomszédok ugyanúgy.
- S3 Ázsia-söprés fordulós (London): ázsiai sáv 01:00–10:00; 10:00–12:00 között ha egy M5 bár átszúrja a sáv
  szélét és visszazár a sávba → ellenirányú piaci belépés a köv. bár nyitásán, SL a söprés szélsőértéke + 0,3 USD,
  TP 2R, max tartás 24 bár. Szomszédok: puffer 0,1/0,3/0,6 × tartás 12/24/48.
- S4 NY-söprés fordulós: ugyanez a London-sávval (10:00–16:30), ablak 16:30–18:30.
- S5 Trend-pullback skalp: H1 trend (H1 close > EMA50 és EMA50 emelkedik / fordítva), M5 visszahúzás az EMA20-ig az
  utolsó 5 bárban + megerősítő gyertya, SL a swing alatt 0,2 ATR-rel, 10:00–19:00, max tartás 24 bár.
  Szomszédok: visszatekintés 3/5/8 × tartás 12/24/48.
- R0 véletlen alapvonal (költségteher mérése): véletlen irány, SL 1,5 ATR(M5), TP 2R, 10:00–19:00, tartás 24 bár.

Elfogadási mérce (nem lazítjuk): OOS ≥100 kötés, költség után pozitív, PF ≥ 1,3, max DD ≤ 12R, a szomszédok ≥70%-a
pozitív a teljes M5-ön, az M15 proxy szakasz nem negatív. Kipróbált változatok száma a riportban.
