# Arany skalp – 2. kör, előre rögzített ÚJ belépési szabályok (2026-12-15, futtatás előtt)

Mester kérésére. Ugyanaz az adat (M5, 2025-07-18 →), ugyanaz a 60/40 IS/OOS felosztás, költségmodell, min-lot méretezés,
max 4 kötés/nap, 22:00 EOD, fix SL, TP = 2R, ugyanaz a mérce. Az 1. kör 52 változata után ez további próbálkozás:
egy esetleges „átment” gyengébb bizonyíték (többszörös tesztelés). Átmenő jelöltet M15-ön (2022-09 → 2025-07-18) is ellenőrizni kell.

- N1 VWAP-visszatérés: napi VWAP 10:00-tól (tick volume súly). 11:00–19:00 között ha az előző bár záróár a VWAP-tól
  ≥ k × ATR(M5,14) távolságra volt, és a jelenlegi bár fordító gyertya (VWAP felé zár, és az előző bár zárásán túl) →
  belépés a VWAP felé a köv. nyitáson; SL az utolsó 3 bár szélsőértékén túl + 0,3 USD; TP 2R; tartás max 24 bár.
  Fő: k = 3. Szomszédok: k 2/3/4 × tartás 12/24/48.
- N2 Volatilitás-összehúzódás kitörés: Bollinger(20,2) szélesség az előző 288 bár legalsó 10%-ában → stop-megbízás
  a 12 báros doboz tetejére és aljára (az elsőként érintett), lejárat 6 bár, SL a doboz túloldala, TP 2R, 10:00–20:00,
  tartás 24 bár. Szomszédok: percentilis 5/10/20 × doboz 8/12/18 bár.
- N3 Impulzus-momentum: 10:00–20:00 közt egy M5 bár terjedelme ≥ m × ATR(M5,14) és a záróár a bár felső/alsó 20%-ában →
  belépés a köv. nyitáson az irányába, SL a bár felénél, TP 2R, tartás 12 bár. (Hírnaptár nincs, nem szűrünk hírre.)
  Fő: m = 2,5. Szomszédok: m 2/2,5/3 × tartás 6/12/24.
- N4 M15 trend + M5 RSI trigger: M15 EMA20 > EMA50 és M15 close > EMA20 (lezárt M15 bár) = long trend (fordítva short);
  M5 RSI(7) 30 alá megy, majd visszakeresztezi a 30-at (short: 70) → belépés a köv. nyitáson, SL az utolsó 6 bár
  szélsőértékén túl 0,2 ATR-rel, TP 2R, 10:00–20:00, tartás 24 bár. Szomszédok: RSI-küszöb 20/30/40 (short: 80/70/60)
  × tartás 12/24/48.
