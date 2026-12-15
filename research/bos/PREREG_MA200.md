# MA200 teszt (XAUUSD) – előre rögzítve (2026-12-15, futtatás ELŐTT)

Mester kérése: „200 moving average teszteljétek”. Két olvasat, összesen 24 fő változat. Adat, költség, 0,4%/min. lot,
22:00 zárás, 60/40 IS/OOS, szomszédok (puffer × ablak), mérce: mint PREREG_LEVEL.md.
MA = a TF utolsó LEZÁRT bárjának MA200 értéke (záróárból), SMA és EMA.

**A) MA200 mint irányszűrő** a szint-fordulós modellen (H4+D1+W1 kitörés/letörés szintek → M5 CHoCH → FVG szél):
long csak ha a TF záró > MA200, short csak ha <. MA-TF {M15, H1, H4} × {SMA, EMA} × TP {következő szint, 2R} = 12.
Alapvonal: véletlen irányszűrő (pénzfeldobás naponta, 3 mag).

**B) MA200 mint szint:** M5 bár felülről eléri az MA200-at, miközben az MA emelkedik (MA most > MA 10 TF-bárral
korábban) → long-figyelés; utána ugyanaz: M5 CHoCH → FVG szél limit, SL a fordulópont mögött 0,50-nel.
MA-TF {M15, H1, H4} × {SMA, EMA} × TP {2R, következő H4+D1+W1 szint} = 12.
Alapvonal: az MA200 eltolva hetente változó véletlen ±5–20 USD-vel (3 mag).

Aranyon eddig kb. 640 változat; ez hozzáad ~24 × (1 + 8 szomszéd + 3 alapvonal).
