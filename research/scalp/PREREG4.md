# Arany skalp – 4. kör: N4 + több idősíkos trendszűrő (2026-12-15, futtatás előtt)

Mester kérése: a belépés tudja, hol tartunk a nagyobb trendben (W1, D1, H4, H1).
Trend-definíció minden idősíkon (egyetlen, előre rögzített): az utolsó LEZÁRT bar close > EMA20 és EMA20 > EMA50 → fel;
close < EMA20 és EMA20 < EMA50 → le; egyébként semleges. Forrás: az IC saját H1/H4/D1 exportja (hosszú történet, így az
EMA-k bemelegednek), W1 a D1-ből újramintázva. A szűrő: minden felsorolt idősík a kötés irányába mutat.

Változatok (mind az N4-re, a szomszédrács ugyanaz: RSI-küszöb 20/30/40 × tartás 12/24/48):

- F1: N4 + H1
- F2: N4 + H4 + H1
- F3: N4 + D1 + H4 + H1
- F4: N4 + W1 + D1 + H4 + H1
  Mérce: szigorú (OOS ≥100, +, PF ≥1,3, DD ≤12R, szomszédok ≥70%) és lazított (OOS ≥60, +, PF ≥1,15, DD ≤15R,
  szomszédok >50%). Ellenőrzés: ugyanaz a szűrő az N5-ön (H1 trend + M15 RSI, 4 év M15). Csak akkor cseréljük az N4-et, ha
  egy szűrős változat a lazított mércén átmegy ÉS az M15 ellenőrzésen nem negatív.
