# Arany skalp – ítélet (2026-12-15)

**Eredmény: egyik előre rögzített skalp-hipotézis sem ment át a mércén. Nincs mérhető előny költség után.**

| Hipotézis                | M5 OOS (2026-05-26 →)    | M5 teljes                     | Szomszédok + | M15 független (2022-09 → 2025-07) |
| ------------------------ | ------------------------ | ----------------------------- | ------------ | --------------------------------- |
| S1 London ORB            | 142 köt, PF 0.75, −0.13R | PF 0.85, DD 41R               | 0%           | PF 0.87                           |
| S2 NY ORB                | 111 köt, PF 1.11, +0.05R | PF 0.90, DD 30R               | 33%          | PF 1.03                           |
| S3 Ázsia-söprés (London) | 66 köt, PF 0.53          | PF 0.69                       | 0%           | PF 0.64                           |
| S4 London-söprés (NY)    | 95 köt, PF 0.84          | PF 0.85                       | 0%           | PF 0.85                           |
| S5 Trend-pullback        | 494 köt, PF 1.09, +0.05R | PF 1.02, DD 56R (3,2 köt/nap) | 67%          | PF 0.89                           |
| R0 véletlen              | PF 0.96                  | PF 0.94                       | –            | PF 0.78                           |

Mérce: OOS ≥100 kötés, költség után pozitív, PF ≥1,3, DD ≤12R, szomszédok ≥70% pozitív, M15 proxy nem negatív.
Legjobb (S5): PF 1,02 a teljes M5-ön – ez a véletlen alapvonal szintje. DD 56R × 20 USD ≈ 890 USD (17,7%) → a −5%-os DD-stop
már az első hónapokban leállítaná.

Költség az R-ben: 3–9% (az átl. SL 4–13 USD, mert az arany ma ~3700-on 5 perc alatt is nagyot mozog). **Tehát nem a költség öli
meg: a belépési szabályoknak nincs előnyük.** Igazi 1–3 USD-s stopos skalpnál a költség (≈0,37 USD + valós spread) már 15–35% R
lenne, és azt csak tick-adattal lehetne becsületesen tesztelni (M1-et a bridge nem ad, M5-ön a báron belüli sorrend ismeretlen).

Korlátok: M5 csak ~17 hónap (99 999 bár), OOS ~6,5 hónap; báron belül SL-előbb (pesszimista); szerveridő. Kipróbált változatok:
52 (6 hipotézis + 46 szomszéd) M5-ön, ugyanennyi az M15 proxyn. Hipotézisek az M5 adat előtt rögzítve: research/scalp/PREREG.md.

---

# Arany skalp backteszt (M5, 2025-07-18 → 2026-12-15, 365 kereskedési nap, OOS 2026-05-26-tól)

Költség: bár-spread + 0,15 extra spread + 0,07 jutalék + 2×0,05 csúszás; SL előbb, ha egy báron belül mindkettő. 0,01 lot min, 20 USD/kötés.

## S1 London ORB skalp

- Teljes: 336 köt, 41.7% nyerő, -0.075R/köt, PF 0.85, DD 40.9R, t -1.28; 0.92 köt/nap; -407 USD, max DD 636 USD (12.7%), átl. kockázat 15.9 USD
- Költség az R %-ában: medián 4% (+ bár-spread), átl. SL-táv 8.42 USD; kilépések: {'SL': 150, 'TIME': 142, 'TP': 44}
- IS: 194 köt, 43.8% nyerő, -0.035R/köt, PF 0.93, DD 21.9R, t -0.44
- OOS: 142 köt, 38.7% nyerő, -0.129R/köt, PF 0.75, DD 19.6R, t -1.51; -295 USD, max DD 305 USD (6.1%), átl. kockázat 15.9 USD
- Stressz költség (teljes): 336 köt, 40.2% nyerő, -0.11R/köt, PF 0.79, DD 43.4R, t -1.92
- Szomszédok (9): pozitív 0%, medián -0.090R, min -0.125R
- **Mérce (OOS ≥100, +, PF≥1,3, DD≤12R, szomszédok ≥70%): ❌ BUKOTT**

## S2 NY ORB skalp

- Teljes: 253 köt, 44.3% nyerő, -0.048R/köt, PF 0.9, DD 30.1R, t -0.74; 0.69 köt/nap; -223 USD, max DD 460 USD (9.2%), átl. kockázat 15.3 USD
- Költség az R %-ában: medián 3% (+ bár-spread), átl. SL-táv 12.57 USD; kilépések: {'TIME': 118, 'SL': 104, 'TP': 31}
- IS: 142 köt, 40.1% nyerő, -0.122R/köt, PF 0.77, DD 26.7R, t -1.39
- OOS: 111 köt, 49.5% nyerő, 0.046R/köt, PF 1.11, DD 17.4R, t 0.47; +65 USD, max DD 240 USD (4.8%), átl. kockázat 14.9 USD
- Stressz költség (teljes): 253 köt, 43.5% nyerő, -0.072R/köt, PF 0.85, DD 31.9R, t -1.1
- Szomszédok (9): pozitív 33%, medián -0.008R, min -0.082R
- **Mérce (OOS ≥100, +, PF≥1,3, DD≤12R, szomszédok ≥70%): ❌ BUKOTT**

## S3 Ázsia-söprés fordulós (London)

- Teljes: 145 köt, 29.0% nyerő, -0.223R/köt, PF 0.69, DD 34.3R, t -2.09; 0.40 köt/nap; -572 USD, max DD 612 USD (12.2%), átl. kockázat 17.7 USD
- Költség az R %-ában: medián 9% (+ bár-spread), átl. SL-táv 4.45 USD; kilépések: {'SL': 100, 'TP': 38, 'TIME': 7}
- IS: 79 köt, 34.2% nyerő, -0.102R/köt, PF 0.85, DD 13.2R, t -0.68
- OOS: 66 köt, 22.7% nyerő, -0.367R/köt, PF 0.53, DD 25.5R, t -2.47; -403 USD, max DD 443 USD (8.9%), átl. kockázat 17.8 USD
- Stressz költség (teljes): 145 köt, 28.3% nyerő, -0.286R/köt, PF 0.62, DD 41.5R, t -2.75
- Szomszédok (9): pozitív 0%, medián -0.245R, min -0.342R
- **Mérce (OOS ≥100, +, PF≥1,3, DD≤12R, szomszédok ≥70%): ❌ BUKOTT**

## S4 London-söprés fordulós (NY)

- Teljes: 262 köt, 32.4% nyerő, -0.104R/köt, PF 0.85, DD 31.7R, t -1.26; 0.72 köt/nap; -460 USD, max DD 557 USD (11.1%), átl. kockázat 16.8 USD
- Költség az R %-ában: medián 5% (+ bár-spread), átl. SL-táv 6.77 USD; kilépések: {'SL': 170, 'TP': 73, 'TIME': 19}
- IS: 167 köt, 31.7% nyerő, -0.103R/köt, PF 0.85, DD 31.7R, t -0.99
- OOS: 95 köt, 33.7% nyerő, -0.104R/köt, PF 0.84, DD 13.9R, t -0.78; -129 USD, max DD 221 USD (4.4%), átl. kockázat 16.6 USD
- Stressz költség (teljes): 262 köt, 32.1% nyerő, -0.139R/köt, PF 0.8, DD 36.4R, t -1.71
- Szomszédok (9): pozitív 0%, medián -0.096R, min -0.140R
- **Mérce (OOS ≥100, +, PF≥1,3, DD≤12R, szomszédok ≥70%): ❌ BUKOTT**

## S5 Trend-pullback skalp

- Teljes: 1174 köt, 40.8% nyerő, 0.012R/köt, PF 1.02, DD 56.1R, t 0.33; 3.22 köt/nap; +134 USD, max DD 886 USD (17.7%), átl. kockázat 15.7 USD
- Költség az R %-ában: medián 4% (+ bár-spread), átl. SL-táv 9.66 USD; kilépések: {'SL': 600, 'TIME': 303, 'TP': 271}
- IS: 680 köt, 40.6% nyerő, -0.017R/köt, PF 0.97, DD 45.2R, t -0.36
- OOS: 494 köt, 41.1% nyerő, 0.051R/köt, PF 1.09, DD 20.3R, t 0.89; +293 USD, max DD 339 USD (6.8%), átl. kockázat 15.5 USD
- Stressz költség (teljes): 1173 köt, 40.0% nyerő, -0.012R/köt, PF 0.98, DD 67.0R, t -0.34
- Szomszédok (9): pozitív 67%, medián +0.008R, min -0.010R
- **Mérce (OOS ≥100, +, PF≥1,3, DD≤12R, szomszédok ≥70%): ❌ BUKOTT**

## R0 véletlen alapvonal

- Teljes: 635 köt, 36.2% nyerő, -0.036R/köt, PF 0.94, DD 35.8R, t -0.68; 1.74 köt/nap; -425 USD, max DD 653 USD (13.1%), átl. kockázat 16.2 USD
- Költség az R %-ában: medián 5% (+ bár-spread), átl. SL-táv 7.78 USD; kilépések: {'SL': 384, 'TP': 169, 'TIME': 82}
- IS: 369 köt, 36.3% nyerő, -0.041R/köt, PF 0.93, DD 24.9R, t -0.61
- OOS: 266 köt, 36.1% nyerő, -0.028R/köt, PF 0.96, DD 25.5R, t -0.34; -124 USD, max DD 418 USD (8.4%), átl. kockázat 16.1 USD
- Stressz költség (teljes): 636 köt, 35.4% nyerő, -0.078R/köt, PF 0.88, DD 58.8R, t -1.54
- Szomszédok (1): pozitív 0%, medián -0.036R, min -0.036R
- **Mérce (OOS ≥100, +, PF≥1,3, DD≤12R, szomszédok ≥70%): ❌ BUKOTT**

Összesen kipróbált paraméter-változat: 52

---

# M15 független proxy (2022-09 → 2025-07-18)

Költség: bár-spread + 0,15 extra spread + 0,07 jutalék + 2×0,05 csúszás; SL előbb, ha egy báron belül mindkettő. 0,01 lot min, 20 USD/kötés.

## S1 London ORB skalp

- Teljes: 643 köt, 43.4% nyerő, -0.066R/köt, PF 0.87, DD 52.9R, t -1.59; 0.88 köt/nap; -802 USD, max DD 979 USD (19.6%), átl. kockázat 18.3 USD
- Költség az R %-ában: medián 11% (+ bár-spread), átl. SL-táv 3.40 USD; kilépések: {'TIME': 305, 'SL': 260, 'TP': 78}
- IS: 389 köt, 42.7% nyerő, -0.08R/köt, PF 0.83, DD 39.3R, t -1.59
- OOS: 254 köt, 44.5% nyerő, -0.043R/köt, PF 0.92, DD 16.4R, t -0.62; -221 USD, max DD 301 USD (6.0%), átl. kockázat 17.9 USD
- Stressz költség (teljes): 643 köt, 41.1% nyerő, -0.141R/köt, PF 0.73, DD 97.0R, t -3.53
- Szomszédok (9): pozitív 0%, medián -0.035R, min -0.088R
- **Mérce (OOS ≥100, +, PF≥1,3, DD≤12R, szomszédok ≥70%): ❌ BUKOTT**

## S2 NY ORB skalp

- Teljes: 644 köt, 45.2% nyerő, 0.014R/köt, PF 1.03, DD 37.8R, t 0.33; 0.88 köt/nap; +233 USD, max DD 616 USD (12.3%), átl. kockázat 16.9 USD
- Költség az R %-ában: medián 6% (+ bár-spread), átl. SL-táv 6.18 USD; kilépések: {'TIME': 308, 'SL': 239, 'TP': 97}
- IS: 389 köt, 43.7% nyerő, -0.006R/köt, PF 0.99, DD 23.7R, t -0.11
- OOS: 255 köt, 47.5% nyerő, 0.044R/köt, PF 1.1, DD 18.5R, t 0.66; +231 USD, max DD 281 USD (5.6%), átl. kockázat 16.2 USD
- Stressz költség (teljes): 644 köt, 44.7% nyerő, -0.025R/köt, PF 0.95, DD 47.6R, t -0.61
- Szomszédok (9): pozitív 100%, medián +0.034R, min +0.014R
- **Mérce (OOS ≥100, +, PF≥1,3, DD≤12R, szomszédok ≥70%): ❌ BUKOTT**

## S3 Ázsia-söprés fordulós (London)

- Teljes: 336 köt, 32.1% nyerő, -0.243R/köt, PF 0.64, DD 84.3R, t -3.82; 0.46 köt/nap; -1500 USD, max DD 1546 USD (30.9%), átl. kockázat 18.8 USD
- Költség az R %-ában: medián 15% (+ bár-spread), átl. SL-táv 2.49 USD; kilépések: {'SL': 203, 'TP': 68, 'TIME': 65}
- IS: 211 köt, 34.1% nyerő, -0.185R/köt, PF 0.72, DD 45.6R, t -2.26
- OOS: 125 köt, 28.8% nyerő, -0.341R/köt, PF 0.53, DD 43.5R, t -3.39; -783 USD, max DD 796 USD (15.9%), átl. kockázat 18.5 USD
- Stressz költség (teljes): 336 köt, 30.4% nyerő, -0.352R/köt, PF 0.51, DD 120.8R, t -5.88
- Szomszédok (9): pozitív 0%, medián -0.268R, min -0.335R
- **Mérce (OOS ≥100, +, PF≥1,3, DD≤12R, szomszédok ≥70%): ❌ BUKOTT**

## S4 London-söprés fordulós (NY)

- Teljes: 438 köt, 39.3% nyerő, -0.09R/köt, PF 0.85, DD 56.4R, t -1.54; 0.60 köt/nap; -724 USD, max DD 1007 USD (20.1%), átl. kockázat 17.7 USD
- Költség az R %-ában: medián 8% (+ bár-spread), átl. SL-táv 4.46 USD; kilépések: {'SL': 239, 'TIME': 108, 'TP': 91}
- IS: 260 köt, 40.0% nyerő, -0.081R/köt, PF 0.86, DD 29.5R, t -1.06
- OOS: 178 köt, 38.2% nyerő, -0.102R/köt, PF 0.83, DD 28.9R, t -1.12; -321 USD, max DD 496 USD (9.9%), átl. kockázat 17.2 USD
- Stressz költség (teljes): 438 köt, 37.2% nyerő, -0.161R/köt, PF 0.74, DD 86.1R, t -2.86
- Szomszédok (9): pozitív 0%, medián -0.109R, min -0.161R
- **Mérce (OOS ≥100, +, PF≥1,3, DD≤12R, szomszédok ≥70%): ❌ BUKOTT**

## S5 Trend-pullback skalp

- Teljes: 1425 köt, 40.8% nyerő, -0.051R/köt, PF 0.89, DD 95.5R, t -1.93; 1.95 köt/nap; -1376 USD, max DD 1690 USD (33.8%), átl. kockázat 16.7 USD
- Költség az R %-ában: medián 6% (+ bár-spread), átl. SL-táv 6.63 USD; kilépések: {'TIME': 757, 'SL': 503, 'TP': 165}
- IS: 863 köt, 39.4% nyerő, -0.07R/köt, PF 0.84, DD 72.4R, t -2.08
- OOS: 562 köt, 42.9% nyerő, -0.022R/köt, PF 0.95, DD 28.8R, t -0.51; -262 USD, max DD 487 USD (9.7%), átl. kockázat 16.1 USD
- Stressz költség (teljes): 1427 köt, 39.0% nyerő, -0.094R/köt, PF 0.8, DD 147.8R, t -3.65
- Szomszédok (9): pozitív 0%, medián -0.047R, min -0.056R
- **Mérce (OOS ≥100, +, PF≥1,3, DD≤12R, szomszédok ≥70%): ❌ BUKOTT**

## R0 véletlen alapvonal

- Teljes: 500 köt, 36.8% nyerő, -0.125R/köt, PF 0.78, DD 75.3R, t -2.5; 0.69 köt/nap; -1110 USD, max DD 1349 USD (27.0%), átl. kockázat 17.4 USD
- Költség az R %-ában: medián 7% (+ bár-spread), átl. SL-táv 5.07 USD; kilépések: {'SL': 248, 'TIME': 175, 'TP': 77}
- IS: 288 köt, 36.5% nyerő, -0.185R/köt, PF 0.68, DD 60.8R, t -2.9
- OOS: 212 köt, 37.3% nyerő, -0.043R/köt, PF 0.92, DD 22.1R, t -0.55; -151 USD, max DD 390 USD (7.8%), átl. kockázat 16.5 USD
- Stressz költség (teljes): 501 köt, 35.3% nyerő, -0.178R/köt, PF 0.69, DD 99.0R, t -3.66
- Szomszédok (1): pozitív 0%, medián -0.125R, min -0.125R
- **Mérce (OOS ≥100, +, PF≥1,3, DD≤12R, szomszédok ≥70%): ❌ BUKOTT**

Összesen kipróbált paraméter-változat: 52
