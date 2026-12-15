# Mester szint-fordulós modellje (XAUUSD) – előre rögzített teszt (2026-12-15, futtatás ELŐTT)

Mester saját szavai (2026-12-15): „ha egy adott szinten fordul, akkor M5 CHoCH, utána visszateszt M5 FVG és entry”;
„kitörések, letörések nagyon fontos szintek”; „minél nagyobb idősík, annál fontosabb”.

Adat, költség, kockázat, napi korlátok, 60/40 IS/OOS, végrehajtás M1-en: mint PREREG_BOS.md.

## Szabályok (long; short tükörkép)
1. **Szintek:** idősíkonként (TF_Structure_Origin, MinPullback=1, lezárt bárok) az utolsó 3 BOS áttört szintje
   (kitörés = felfelé BOS áttört záró, letörés = lefelé BOS áttört záró). Egy szint a TF-bár zárásakor válik ismertté.
2. **Érintés:** egy M5 bár eléri a szintet felülről (előző M5 záró > szint, low ≤ szint) → long-figyelés indul.
3. **Fordulás:** a figyelés 24 M5 báron (2 óra) belül M5 CHoCH felfelé (az indikátor logikája M5-ön). Ha közben egy M5
   záró a szint alá zár 3 × ATR14(M5)-nél mélyebben → törlés (a szint nem tartott).
4. **FVG:** a fordulópont (a figyelés legalacsonyabb low-ja) és a CHoCH-bár közötti utolsó bika-FVG
   (low[k] > high[k−2]); ha nincs → nincs kötés.
5. **Belépés:** buy limit az FVG felső szélén (low[k]) – változat: FVG közepe. 12 M5 bárig (1 óra) érvényes, 21:00-ig.
6. **SL:** a fordulópont low − 0,50 USD.
7. **TP:** a legközelebbi ellentétes (a belépés feletti) szint a használt szintkészletből; ha < 2R → nincs kötés.
   Változat: fix 2R.
8. **Irányszűrő (változat):** nincs / H4 iránya egyezik.

## Változatok (fő rács, 24)
szintkészlet {H1+H4+D1+W1, H4+D1+W1, D1+W1} × szűrő {nincs, H4} × belépés {FVG szél, FVG közép} × TP {következő szint, 2R}.
Szomszédok: puffer {0,3; 0,5; 1,0} × figyelési ablak {12, 24, 48} M5 bár.
**Alapvonal (a szintek számítanak-e?):** ugyanez a szabály VÉLETLENSZERŰEN eltolt szintekkel (minden szint ±5–20 USD
véletlen eltolással, 3 mag). Ha a valódi szintek nem jobbak az eltoltaknál, a szintnek nincs szerepe.
**Mester állítása („nagyobb idősík fontosabb”):** akkor igazolt, ha a D1+W1 készlet átlag R-je > H4+ > H1+.

## Mérce (változatlan)
Szigorú: OOS ≥100 kötés, költség után +, PF ≥1,3, DD ≤12R, szomszédok ≥70% +, ÉS jobb a véletlen-szint alapvonalnál.
Laza (csak papír): OOS ≥60, +, PF ≥1,15, DD ≤15R, szomszédok többsége +.
Eltérés a korábbi SMC teszttől (PR #3): ott ázsiai sáv / PDH/PDL söprés volt a szint; itt Mester indikátorának
nagy idősíkos BOS-szintjei, és a TP is szintalapú.
