# Arany skalp – 2. és 3. kör: új belépési szabályok (2026-12-15)

**Eredmény: egyik új szabály sem ment át. Három kör, összesen 102 paraméter-változat (1. kör 52, 2. kör 40, 3. kör 10), egyik sem éri el a mércét.**

| Hipotézis                                | OOS                        | Teljes                  | Szomszédok + |
| ---------------------------------------- | -------------------------- | ----------------------- | ------------ |
| N1 VWAP-visszatérés (M5)                 | 300 köt, PF 1.06           | PF 1.05, DD 31R         | 67%          |
| N2 Volatilitás-összehúzódás kitörés (M5) | 183 köt, PF 0.97           | PF 0.76                 | 0%           |
| N3 Impulzus-momentum (M5)                | 165 köt, PF 0.97           | PF 0.89                 | 0%           |
| N4 M15 trend + M5 RSI (M5)               | 123 köt, PF 1.22, DD 12.1R | PF 1.21, +537 USD/17 hó | 67%          |
| N5 = N4 egy idősíkkal feljebb, 4 év M15  | 133 köt, PF 0.89           | PF 0.90                 | 0%           |

N4 volt a legközelebb (OOS PF 1,22, DD 12,1R, szomszédok 67%), de nem éri el a PF 1,3-at, és amikor ugyanazt a logikát
a 4 éves M15 adaton (N5) teszteltük, veszteséges lett → az N4 jó szakasza valószínűleg a rövid (17 hónapos) minta szerencséje.
Az N4-et M15-ön nem lehet közvetlenül ellenőrizni (M5 trigger kell hozzá). Hipotézisek előre rögzítve: PREREG2.md, PREREG3.md.

---

# Arany skalp 2. kör (M5, 2025-07-18 → 2026-12-15, 365 kereskedési nap, OOS 2026-05-26-tól)

Költség: bár-spread + 0,15 extra spread + 0,07 jutalék + 2×0,05 csúszás; SL előbb, ha egy báron belül mindkettő. 0,01 lot min, 20 USD/kötés.

## N1 VWAP-visszatérés

- Teljes: 677 köt, 38.8% nyerő, 0.032R/köt, PF 1.05, DD 30.9R, t 0.64; 1.85 köt/nap; +280 USD, max DD 555 USD (11.1%), átl. kockázat 16.0 USD
- Költség az R %-ában: medián 4% (+ bár-spread), átl. SL-táv 8.77 USD; kilépések: {'SL': 376, 'TP': 182, 'TIME': 119}
- IS: 377 köt, 39.0% nyerő, 0.031R/köt, PF 1.05, DD 30.9R, t 0.46
- OOS: 300 köt, 38.7% nyerő, 0.033R/köt, PF 1.06, DD 18.0R, t 0.44; +83 USD, max DD 296 USD (5.9%), átl. kockázat 15.7 USD
- Stressz költség (teljes): 681 köt, 37.7% nyerő, -0.005R/köt, PF 0.99, DD 38.3R, t -0.09
- Szomszédok (9): pozitív 67%, medián +0.032R, min -0.018R
- **Mérce (OOS ≥100, +, PF≥1,3, DD≤12R, szomszédok ≥70%): ❌ BUKOTT**

## N2 Volatilitás-összehúzódás kitörés

- Teljes: 431 köt, 35.3% nyerő, -0.138R/köt, PF 0.76, DD 70.2R, t -2.52; 1.18 köt/nap; -861 USD, max DD 1118 USD (22.4%), átl. kockázat 15.3 USD
- Költség az R %-ában: medián 3% (+ bár-spread), átl. SL-táv 10.14 USD; kilépések: {'SL': 228, 'TIME': 126, 'TP': 69, 'EOD': 8}
- IS: 248 köt, 31.9% nyerő, -0.229R/köt, PF 0.62, DD 67.1R, t -3.31
- OOS: 183 köt, 39.9% nyerő, -0.013R/köt, PF 0.97, DD 30.6R, t -0.15; +6 USD, max DD 436 USD (8.7%), átl. kockázat 15.2 USD
- Stressz költség (teljes): 430 köt, 35.1% nyerő, -0.154R/köt, PF 0.74, DD 76.6R, t -2.83
- Szomszédok (9): pozitív 0%, medián -0.117R, min -0.165R
- **Mérce (OOS ≥100, +, PF≥1,3, DD≤12R, szomszédok ≥70%): ❌ BUKOTT**

## N3 Impulzus-momentum

- Teljes: 420 köt, 33.6% nyerő, -0.072R/köt, PF 0.89, DD 48.9R, t -1.1; 1.15 köt/nap; -403 USD, max DD 726 USD (14.5%), átl. kockázat 16.6 USD
- Költség az R %-ában: medián 5% (+ bár-spread), átl. SL-táv 6.98 USD; kilépések: {'SL': 273, 'TP': 125, 'TIME': 22}
- IS: 255 köt, 32.2% nyerő, -0.105R/köt, PF 0.85, DD 32.8R, t -1.24
- OOS: 165 köt, 35.8% nyerő, -0.021R/köt, PF 0.97, DD 36.2R, t -0.2; -48 USD, max DD 602 USD (12.0%), átl. kockázat 16.6 USD
- Stressz költség (teljes): 420 köt, 32.9% nyerő, -0.115R/köt, PF 0.83, DD 66.2R, t -1.79
- Szomszédok (9): pozitív 0%, medián -0.072R, min -0.096R
- **Mérce (OOS ≥100, +, PF≥1,3, DD≤12R, szomszédok ≥70%): ❌ BUKOTT**

## N4 M15 trend + M5 RSI trigger

- Teljes: 277 köt, 39.7% nyerő, 0.124R/köt, PF 1.21, DD 12.1R, t 1.47; 0.76 köt/nap; +537 USD, max DD 208 USD (4.2%), átl. kockázat 17.0 USD
- Költség az R %-ában: medián 6% (+ bár-spread), átl. SL-táv 6.19 USD; kilépések: {'SL': 157, 'TP': 98, 'TIME': 21, 'EOD': 1}
- IS: 154 köt, 39.6% nyerő, 0.113R/köt, PF 1.19, DD 7.1R, t 1.02
- OOS: 123 köt, 39.8% nyerő, 0.137R/köt, PF 1.22, DD 12.1R, t 1.06; +253 USD, max DD 208 USD (4.2%), átl. kockázat 17.4 USD
- Stressz költség (teljes): 277 köt, 39.7% nyerő, 0.087R/köt, PF 1.14, DD 14.8R, t 1.06
- Szomszédok (9): pozitív 67%, medián +0.110R, min -0.044R
- **Mérce (OOS ≥100, +, PF≥1,3, DD≤12R, szomszédok ≥70%): ❌ BUKOTT**

Összesen kipróbált paraméter-változat: 40

---

# Arany 3. kör (M15, 2022-09-20 → 2026-12-11, 1092 kereskedési nap, OOS 2025-04-04-tól)

Költség: bár-spread + 0,15 extra spread + 0,07 jutalék + 2×0,05 csúszás; SL előbb, ha egy báron belül mindkettő. 0,01 lot min, 20 USD/kötés.

## N5 H1 trend + M15 RSI trigger

- Teljes: 416 köt, 41.6% nyerő, -0.052R/köt, PF 0.9, DD 44.8R, t -0.93; 0.38 köt/nap; -373 USD, max DD 698 USD (14.0%), átl. kockázat 17.1 USD
- Költség az R %-ában: medián 6% (+ bár-spread), átl. SL-táv 6.31 USD; kilépések: {'SL': 200, 'TIME': 139, 'TP': 72, 'EOD': 5}
- IS: 283 köt, 42.0% nyerő, -0.048R/köt, PF 0.91, DD 27.1R, t -0.72
- OOS: 133 köt, 40.6% nyerő, -0.059R/köt, PF 0.89, DD 22.7R, t -0.58; -134 USD, max DD 322 USD (6.4%), átl. kockázat 15.5 USD
- Stressz költség (teljes): 417 köt, 40.8% nyerő, -0.089R/köt, PF 0.84, DD 55.7R, t -1.62
- Szomszédok (9): pozitív 0%, medián -0.046R, min -0.114R
- **Mérce (OOS ≥100, +, PF≥1,3, DD≤12R, szomszédok ≥70%): ❌ BUKOTT**

Összesen kipróbált paraméter-változat: 10
