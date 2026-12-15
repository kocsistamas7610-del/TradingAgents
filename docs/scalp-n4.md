# XAU_N4 arany skalp – csak papír („ALACSONY BIZALOM”)

**Állapot:** papír dry-run. Soha nem küld megbízást, és a Risk Gate-et sem futtatja. Csak a lazított mércén ment át
(OOS ≥60 kötés, pozitív, PF ≥1,15, DD ≤15R), az eredetin (PF ≥1,3) nem, 102 kipróbált változatból. Ugyanez a logika egy
idősíkkal feljebb (H1 trend + M15 RSI, 4 év) veszteséges volt. A papír-napló az igazi független teszt.

## Szabály (`src/compute/scalp-n4.ts`, a kutatás: `research/scalp/`)

|             |                                                                                                    |
| ----------- | -------------------------------------------------------------------------------------------------- |
| Trend       | utolsó lezárt M15 bar: EMA20 > EMA50 és close > EMA20 → csak long (fordítva csak short)            |
| Jel         | M5 RSI(7) 30 alól visszakeresztez (short: 70 fölül), 09:00–19:00 Zürich                            |
| Belépés     | piaci, a következő M5 nyitáson                                                                     |
| Stop loss   | az utolsó 6 M5 bar mélypontja alatt (short: csúcsa fölött) 0,2 ATR(14)-gyel                        |
| Take profit | fix 2R a jelbar záróárától                                                                         |
| Kilépés még | 24 bar (2 óra) után, vagy 21:00 Zürich kényszerzárás                                               |
| Korlátok    | egyszerre 1 pozíció, max 4 kötés/nap, 0,4% (5000 USD-on 20 USD), min. 0,01 lot (ha drágább → vétó) |

Backteszt (IC M5 2025-07 → 2026-12, költséggel, báron belül SL előbb): 277 kötés, 0,76/nap, PF 1,21, +0,12R/kötés,
DD 12,1R; OOS (2026-05-26 →) 123 kötés, PF 1,22. Magasabb költséggel PF 1,14. A TS kód kötésre pontosan ugyanazt adja,
mint a Python motor (293 kötés a vétó előtt, +30,92R).

## Futtatás (Windows, a bridge-dzsel)

```powershell
npm run build
npm run scalp -- XAUUSD                      # a mai jelek és papír-kötések; új jelnél exit 0
npm run scalp -- XAUUSD --since 2026-12-08   # visszatöltés a bárokból (kb. 10 nap fér a 3000 M5 barba)
npm run journal -- paper                     # papír-statisztika, külön "XAU_N4 (ALACSONY BIZALOM)" sorral
```

Javasolt ütemezés (Task Scheduler, zürichi idő): **5 percenként 09:00–21:10, H–P**, a perc 1. másodperce után
(pl. :00:30, :05:30, …), hogy a bar lezárult. Értesítés csak exit 0-nál, a címben: „XAU_N4 PAPÍR – ALACSONY BIZALOM”.
A BTC futásokhoz nem nyúl, külön feladat.

## Mérce a papír-teszt végén

60 lezárt papír-kötés után (~3 hónap): ha a papír-eredmény költség után pozitív és PF ≥ 1,15, akkor beszélünk a
demóról; ha nem, a szabályt töröljük. Közben nem hangoljuk.
