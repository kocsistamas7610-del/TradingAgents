# Mester BOS-módszere (XAUUSD) – előre rögzített teszt (2026-12-15, a futtatás ELŐTT)

Forrás: Mester TF_Structure_Origin.mq5 indikátora (egy az egyben portolva: `structure.py`) + a fotókon látható
EA-beállítások (InpFilterRequireBOS=true, InpAlign H4=true, InpSLFromRetest, SLBuffer 50 pont, Fib 161,8–200% cél).
Az EA forrása NINCS meg → a belépés két olvasatát teszteljük, mindkettőt előre rögzítve.

## Adat és végrehajtás
- IC Markets XAUUSD M1, 2020-12-01 → 2026-12-11 (2,13 M bár, szerveridő). Minden idősík (M15, H1, H4, D1) M1-ből
  resample-elve. A szerkezet csak LEZÁRT bárokon (mint az indikátorban), az esemény a bár zárásakor ismert.
- Eltérés az indikátortól: a teljes történeten folyamatosan számolunk (az indikátor az utolsó 500 bárt számolja
  újra fix kezdőállapotból; néhány tucat bár után ugyanaz az állapot).
- Teljesítés M1-en: limit-belépő (nincs csúszás), SL M1 bid/ask szerint + 0,05 csúszás, TP limit. Ha egy M1 báron
  belül SL és TP is → SL (pesszimista); a kitöltő báron csak SL számít.
- Költség: bár-spread + 0,15 USD extra spread + 0,07 USD jutalék (7 USD/lot); stressz: +0,35 extra, 0,10 csúszás.
- Kockázat: 5000 USD × 0,4% = 20 USD; lot = floor(20 / (SL-táv×100 + 7), 0,01); ha 0,01 lot is > 20 USD → vétó
  (SL-táv > ~19,9 USD = NO TRADE). R:R < 2,0 a TP-hez → NO TRADE.
- Napon belül: BOS-esemény 03:00–20:00 szerveridő között számít; a megbízás 21:00-kor lejár; nyitott pozíció
  22:00-kor kötelezően zár. Egyszerre 1 pozíció, max 4 kötés/nap, napi −2% (−5R) után aznap nincs több.
- Felosztás: időrendben első 60% IS, utolsó 40% OOS.

## Szabályok (long; short tükörkép)
1. Belépési idősík (E) iránya és BOS: indikátor-logika (záró > eddigi legmagasabb záró, ≥ MinPullback visszahúzó bár után).
2. Szűrő: az F idősík(ok) iránya (lezárt bárral) = BOS iránya.
3. Áttört szint L = a BOS által áttört korábbi legmagasabb záró. Kiindulópont O = a visszahúzás legalacsonyabb
   záróára (az indikátor új vonala); SL = a visszahúzás legalacsonyabb low-ja − 0,50 USD (50 pont puffer).
4. H = a BOS óta elért legmagasabb high (a belépésig folyamatosan frissül, csak múltbeli bárokból).
5. Belépés (két olvasat):
   - **R (retest)**: buy limit az áttört szinten L.
   - **F (Fib-zóna)**: buy limit L + 0,618 × (H − L)-nél (a fotó: 0 = áttört szint, 100 = csúcs, zöld doboz 61,8–66).
6. TP (rögzítve a kitöltéskor): L + k × (H − L), k = 1,618 (fő) vagy 2,0. Ha TP < 2R → nincs kötés (a megbízás törlődik).
7. Törlés: E-n CHoCH vagy új BOS (az új setup lép a helyére), ár a SL alá zár, 21:00.

## Változatok (fő rács, 16)
belépés {R, F} × E {M15, H1} × szűrő {H4, H4+D1} × k {1,618, 2,0}; MinPullback = 1 (az indikátor alapja).
Szomszédok (minden fő változatra): puffer {0,3; 0,5; 1,0} × MinPullback {1, 2, 3}.
Alapvonal: R0 = ugyanaz a belépés-mechanika, de VÉLETLEN irány (a szűrő helyett pénzfeldobás), és N0 = szűrő nélkül.
Összehasonlítás (nem döntési alap, szabálykönyvvel ütközik): T = SL utánhúzása az E kiindulópontjára (TrailOrigin), TP nélkül.

## Mérce (nem lazítjuk)
Szigorú (demó-kötésre jogosít): OOS ≥100 kötés, költség után pozitív, PF ≥ 1,3, max DD ≤ 12R, szomszédok ≥70% pozitív.
Laza (csak papír, ALACSONY BIZALOM): OOS ≥60, pozitív, PF ≥ 1,15, DD ≤ 15R, szomszédok többsége pozitív.
Többszörös tesztelés: eddig 202 változat aranyon; ez a riport hozzáadja a sajátját. 16 fő változatból 1 „átmenő”
véletlenül is várható → egy átmenő csak akkor hihető, ha a szomszédai és a másik olvasat is hasonló irányt mutat.
