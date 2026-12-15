# Mester BOS-módszere – backteszt (XAUUSD M1 IC, 2020-12-01 → 2026-12-11, OOS 2024-07-16-tól)

Előre rögzítve: PREREG_BOS.md. Költség: bár-spread + 0,15 extra + 0,07 jutalék, SL-csúszás 0,05. 5000 USD, 0,4% = 20 USD, min. 0,01 lot (SL-táv > ~19,9 USD = vétó), TP < 2R = nincs kötés, 22:00 zárás.

## R retest | E=M15 | szűrő H4 | TP 1.618
- Teljes: 823 köt, 21.6% nyerő, -0.193R/köt, PF 0.76, DD 173.8R, t -3.09; 0.53 köt/nap; -2766 USD, max DD 3033 USD (60.7%)
- Vétó: min. lot (SL túl nagy) 7, R:R<2 2885; átl. SL-táv 3.53 USD; kilépések {'SL': 633, 'TP': 142, 'EOD': 48}
- IS: 436 köt, 23.2% nyerő, -0.153R/köt, PF 0.81, DD 87.5R, t -1.74
- OOS: 387 köt, 19.9% nyerő, -0.238R/köt, PF 0.71, DD 104.6R, t -2.69; -1587 USD, max DD 1791 USD (35.8%)
- Stressz költség (teljes): 816 köt, 19.2% nyerő, -0.307R/köt, PF 0.64, DD 262.9R, t -5.04
- Szomszédok (8): pozitív 0%, medián -0.178R
- **Szigorú mérce: ❌ | laza mérce: ❌**

## R retest | E=M15 | szűrő H4 | TP 2.0
- Teljes: 1095 köt, 22.0% nyerő, -0.176R/köt, PF 0.78, DD 209.8R, t -3.19; 0.70 köt/nap; -3408 USD, max DD 3649 USD (73.0%)
- Vétó: min. lot (SL túl nagy) 9, R:R<2 2477; átl. SL-táv 3.68 USD; kilépések {'SL': 837, 'TP': 185, 'EOD': 73}
- IS: 591 köt, 22.8% nyerő, -0.163R/köt, PF 0.8, DD 112.3R, t -2.15
- OOS: 504 köt, 21.0% nyerő, -0.192R/köt, PF 0.76, DD 115.4R, t -2.36; -1694 USD, max DD 1973 USD (39.5%)
- Stressz költség (teljes): 1100 köt, 19.7% nyerő, -0.298R/köt, PF 0.65, DD 341.6R, t -5.69
- Szomszédok (8): pozitív 0%, medián -0.090R
- **Szigorú mérce: ❌ | laza mérce: ❌**

## R retest | E=M15 | szűrő H4+D1 | TP 1.618
- Teljes: 477 köt, 20.5% nyerő, -0.28R/köt, PF 0.66, DD 151.8R, t -3.66; 0.31 köt/nap; -2315 USD, max DD 2639 USD (52.8%)
- Vétó: min. lot (SL túl nagy) 1, R:R<2 1724; átl. SL-táv 3.51 USD; kilépések {'SL': 376, 'TP': 74, 'EOD': 27}
- IS: 256 köt, 21.5% nyerő, -0.246R/köt, PF 0.71, DD 75.1R, t -2.2
- OOS: 221 köt, 19.5% nyerő, -0.32R/köt, PF 0.61, DD 76.7R, t -3.12; -1207 USD, max DD 1297 USD (25.9%)
- Stressz költség (teljes): 472 köt, 17.4% nyerő, -0.417R/köt, PF 0.53, DD 207.1R, t -5.59
- Szomszédok (8): pozitív 0%, medián -0.183R
- **Szigorú mérce: ❌ | laza mérce: ❌**

## R retest | E=M15 | szűrő H4+D1 | TP 2.0
- Teljes: 657 köt, 22.2% nyerő, -0.215R/köt, PF 0.74, DD 156.7R, t -3.21; 0.42 köt/nap; -2457 USD, max DD 2714 USD (54.3%)
- Vétó: min. lot (SL túl nagy) 2, R:R<2 1463; átl. SL-táv 3.68 USD; kilépések {'SL': 506, 'TP': 113, 'EOD': 38}
- IS: 362 köt, 22.7% nyerő, -0.199R/köt, PF 0.76, DD 81.0R, t -2.11
- OOS: 295 köt, 21.7% nyerő, -0.235R/köt, PF 0.71, DD 75.6R, t -2.49; -1191 USD, max DD 1281 USD (25.6%)
- Stressz költség (teljes): 659 köt, 19.3% nyerő, -0.363R/köt, PF 0.58, DD 244.6R, t -5.85
- Szomszédok (8): pozitív 12%, medián -0.050R
- **Szigorú mérce: ❌ | laza mérce: ❌**

## R retest | E=H1 | szűrő H4 | TP 1.618
- Teljes: 260 köt, 28.1% nyerő, -0.024R/köt, PF 0.97, DD 48.2R, t -0.21; 0.17 köt/nap; -246 USD, max DD 855 USD (17.1%)
- Vétó: min. lot (SL túl nagy) 10, R:R<2 846; átl. SL-táv 5.41 USD; kilépések {'SL': 181, 'TP': 41, 'EOD': 38}
- IS: 144 köt, 22.9% nyerő, -0.245R/köt, PF 0.69, DD 38.5R, t -1.77
- OOS: 116 köt, 34.5% nyerő, 0.251R/köt, PF 1.38, DD 15.1R, t 1.37; +379 USD, max DD 276 USD (5.5%)
- Stressz költség (teljes): 258 köt, 26.4% nyerő, -0.097R/köt, PF 0.87, DD 62.9R, t -0.87
- Szomszédok (8): pozitív 50%, medián +0.034R
- **Szigorú mérce: ❌ | laza mérce: ❌**

## R retest | E=H1 | szűrő H4 | TP 2.0
- Teljes: 322 köt, 27.6% nyerő, -0.053R/köt, PF 0.93, DD 61.9R, t -0.53; 0.21 köt/nap; -413 USD, max DD 1080 USD (21.6%)
- Vétó: min. lot (SL túl nagy) 15, R:R<2 758; átl. SL-táv 5.57 USD; kilépések {'SL': 223, 'EOD': 57, 'TP': 42}
- IS: 184 köt, 23.4% nyerő, -0.252R/köt, PF 0.67, DD 51.1R, t -2.13
- OOS: 138 köt, 33.3% nyerő, 0.213R/köt, PF 1.32, DD 18.3R, t 1.26; +398 USD, max DD 317 USD (6.3%)
- Stressz költség (teljes): 322 köt, 26.1% nyerő, -0.123R/köt, PF 0.84, DD 77.5R, t -1.25
- Szomszédok (8): pozitív 50%, medián -0.019R
- **Szigorú mérce: ❌ | laza mérce: ❌**

## R retest | E=H1 | szűrő H4+D1 | TP 1.618
- Teljes: 162 köt, 25.3% nyerő, -0.148R/köt, PF 0.81, DD 52.7R, t -1.13; 0.10 köt/nap; -499 USD, max DD 930 USD (18.6%)
- Vétó: min. lot (SL túl nagy) 8, R:R<2 501; átl. SL-táv 5.61 USD; kilépések {'SL': 118, 'TP': 24, 'EOD': 20}
- IS: 88 köt, 19.3% nyerő, -0.491R/köt, PF 0.41, DD 43.2R, t -3.92
- OOS: 74 köt, 32.4% nyerő, 0.261R/köt, PF 1.38, DD 15.2R, t 1.1; +264 USD, max DD 236 USD (4.7%)
- Stressz költség (teljes): 161 köt, 23.6% nyerő, -0.229R/köt, PF 0.71, DD 62.5R, t -1.78
- Szomszédok (8): pozitív 62%, medián +0.026R
- **Szigorú mérce: ❌ | laza mérce: ❌**

## R retest | E=H1 | szűrő H4+D1 | TP 2.0
- Teljes: 196 köt, 25.0% nyerő, -0.124R/köt, PF 0.84, DD 61.0R, t -1.0; 0.13 köt/nap; -503 USD, max DD 1075 USD (21.5%)
- Vétó: min. lot (SL túl nagy) 10, R:R<2 451; átl. SL-táv 5.59 USD; kilépések {'SL': 142, 'EOD': 27, 'TP': 27}
- IS: 114 köt, 19.3% nyerő, -0.445R/köt, PF 0.46, DD 50.8R, t -3.8
- OOS: 82 köt, 32.9% nyerő, 0.323R/köt, PF 1.48, DD 18.8R, t 1.35; +395 USD, max DD 294 USD (5.9%)
- Stressz költség (teljes): 196 köt, 23.5% nyerő, -0.198R/köt, PF 0.75, DD 69.8R, t -1.63
- Szomszédok (8): pozitív 25%, medián -0.074R
- **Szigorú mérce: ❌ | laza mérce: ❌**

## F Fib61.8 | E=M15 | szűrő H4 | TP 1.618
- Teljes: 17 köt, 29.4% nyerő, -0.126R/köt, PF 0.83, DD 9.5R, t -0.35; 0.01 köt/nap; -51 USD, max DD 171 USD (3.4%)
- Vétó: min. lot (SL túl nagy) 1, R:R<2 4865; átl. SL-táv 3.59 USD; kilépések {'SL': 12, 'TP': 5}
- IS: 7 köt, 42.9% nyerő, 0.304R/köt, PF 1.5, DD 3.2R, t 0.47
- OOS: 10 köt, 20.0% nyerő, -0.426R/köt, PF 0.49, DD 6.3R, t -1.03; -93 USD, max DD 114 USD (2.3%)
- Stressz költség (teljes): 14 köt, 28.6% nyerő, -0.176R/köt, PF 0.77, DD 8.6R, t -0.45
- Szomszédok (8): pozitív 12%, medián -0.065R
- **Szigorú mérce: ❌ | laza mérce: ❌**

## F Fib61.8 | E=M15 | szűrő H4 | TP 2.0
- Teljes: 62 köt, 30.6% nyerő, -0.028R/köt, PF 0.96, DD 17.2R, t -0.14; 0.04 köt/nap; -52 USD, max DD 315 USD (6.3%)
- Vétó: min. lot (SL túl nagy) 5, R:R<2 4793; átl. SL-táv 3.86 USD; kilépések {'SL': 42, 'TP': 17, 'EOD': 3}
- IS: 29 köt, 34.5% nyerő, 0.064R/köt, PF 1.1, DD 8.7R, t 0.22
- OOS: 33 köt, 27.3% nyerő, -0.109R/köt, PF 0.86, DD 12.9R, t -0.41; -91 USD, max DD 235 USD (4.7%)
- Stressz költség (teljes): 54 köt, 31.5% nyerő, -0.016R/köt, PF 0.98, DD 15.3R, t -0.08
- Szomszédok (8): pozitív 12%, medián -0.595R
- **Szigorú mérce: ❌ | laza mérce: ❌**

## F Fib61.8 | E=M15 | szűrő H4+D1 | TP 1.618
- Teljes: 9 köt, 33.3% nyerő, 0.017R/köt, PF 1.02, DD 6.2R, t 0.03; 0.01 köt/nap; -13 USD, max DD 114 USD (2.3%)
- Vétó: min. lot (SL túl nagy) 0, R:R<2 2849; átl. SL-táv 4.06 USD; kilépések {'SL': 6, 'TP': 3}
- IS: 4 köt, 50.0% nyerő, 0.581R/köt, PF 2.13, DD 2.1R, t 0.62
- OOS: 5 köt, 20.0% nyerő, -0.434R/köt, PF 0.48, DD 4.2R, t -0.71; -56 USD, max DD 78 USD (1.6%)
- Stressz költség (teljes): 8 köt, 25.0% nyerő, -0.27R/köt, PF 0.66, DD 6.3R, t -0.53
- Szomszédok (8): pozitív 25%, medián -0.020R
- **Szigorú mérce: ❌ | laza mérce: ❌**

## F Fib61.8 | E=M15 | szűrő H4+D1 | TP 2.0
- Teljes: 37 köt, 24.3% nyerő, -0.25R/köt, PF 0.68, DD 22.0R, t -1.06; 0.02 köt/nap; -186 USD, max DD 402 USD (8.0%)
- Vétó: min. lot (SL túl nagy) 2, R:R<2 2806; átl. SL-táv 3.71 USD; kilépések {'SL': 27, 'TP': 7, 'EOD': 3}
- IS: 19 köt, 31.6% nyerő, -0.049R/köt, PF 0.93, DD 11.1R, t -0.14
- OOS: 18 köt, 16.7% nyerő, -0.463R/köt, PF 0.46, DD 11.0R, t -1.48; -173 USD, max DD 204 USD (4.1%)
- Stressz költség (teljes): 32 köt, 25.0% nyerő, -0.245R/köt, PF 0.69, DD 19.7R, t -0.95
- Szomszédok (8): pozitív 25%, medián -0.441R
- **Szigorú mérce: ❌ | laza mérce: ❌**

## F Fib61.8 | E=H1 | szűrő H4 | TP 1.618
- Teljes: 12 köt, 33.3% nyerő, -0.049R/köt, PF 0.93, DD 6.0R, t -0.11; 0.01 köt/nap; -26 USD, max DD 100 USD (2.0%)
- Vétó: min. lot (SL túl nagy) 0, R:R<2 1523; átl. SL-táv 4.37 USD; kilépések {'SL': 8, 'TP': 3, 'EOD': 1}
- IS: 7 köt, 28.6% nyerő, -0.303R/köt, PF 0.59, DD 4.2R, t -0.55
- OOS: 5 köt, 40.0% nyerő, 0.308R/köt, PF 1.5, DD 2.1R, t 0.37; +7 USD, max DD 32 USD (0.6%)
- Stressz költség (teljes): 12 köt, 33.3% nyerő, -0.072R/köt, PF 0.9, DD 6.1R, t -0.16
- Szomszédok (8): pozitív 75%, medián +0.241R
- **Szigorú mérce: ❌ | laza mérce: ❌**

## F Fib61.8 | E=H1 | szűrő H4 | TP 2.0
- Teljes: 25 köt, 40.0% nyerő, 0.097R/köt, PF 1.16, DD 5.6R, t 0.3; 0.02 köt/nap; +20 USD, max DD 92 USD (1.8%)
- Vétó: min. lot (SL túl nagy) 6, R:R<2 1501; átl. SL-táv 5.71 USD; kilépések {'SL': 15, 'TP': 6, 'EOD': 4}
- IS: 17 köt, 35.3% nyerő, -0.213R/köt, PF 0.68, DD 5.2R, t -0.64
- OOS: 8 köt, 50.0% nyerő, 0.755R/köt, PF 2.47, DD 3.1R, t 1.11; +79 USD, max DD 43 USD (0.9%)
- Stressz költség (teljes): 22 köt, 36.4% nyerő, 0.017R/köt, PF 1.03, DD 8.2R, t 0.05
- Szomszédok (8): pozitív 62%, medián +0.070R
- **Szigorú mérce: ❌ | laza mérce: ❌**

## F Fib61.8 | E=H1 | szűrő H4+D1 | TP 1.618
- Teljes: 8 köt, 25.0% nyerő, -0.466R/köt, PF 0.4, DD 6.0R, t -1.11; 0.01 köt/nap; -79 USD, max DD 102 USD (2.0%)
- Vétó: min. lot (SL túl nagy) 0, R:R<2 908; átl. SL-táv 4.79 USD; kilépések {'SL': 6, 'EOD': 1, 'TP': 1}
- IS: 5 köt, 20.0% nyerő, -0.784R/köt, PF 0.06, DD 4.2R, t -3.04
- OOS: 3 köt, 33.3% nyerő, 0.064R/köt, PF 1.09, DD 2.1R, t 0.06; -9 USD, max DD 32 USD (0.6%)
- Stressz költség (teljes): 8 köt, 25.0% nyerő, -0.481R/köt, PF 0.39, DD 6.1R, t -1.14
- Szomszédok (8): pozitív 75%, medián +0.241R
- **Szigorú mérce: ❌ | laza mérce: ❌**

## F Fib61.8 | E=H1 | szűrő H4+D1 | TP 2.0
- Teljes: 15 köt, 40.0% nyerő, -0.056R/köt, PF 0.91, DD 6.5R, t -0.15; 0.01 köt/nap; -41 USD, max DD 114 USD (2.3%)
- Vétó: min. lot (SL túl nagy) 3, R:R<2 897; átl. SL-táv 5.91 USD; kilépések {'SL': 9, 'EOD': 3, 'TP': 3}
- IS: 10 köt, 30.0% nyerő, -0.595R/köt, PF 0.18, DD 6.5R, t -2.56
- OOS: 5 köt, 60.0% nyerő, 1.022R/köt, PF 3.47, DD 2.1R, t 1.2; +64 USD, max DD 32 USD (0.6%)
- Stressz költség (teljes): 13 köt, 30.8% nyerő, -0.269R/köt, PF 0.63, DD 8.5R, t -0.7
- Szomszédok (8): pozitív 50%, medián +0.070R
- **Szigorú mérce: ❌ | laza mérce: ❌**

## Alapvonalak (E=M15 és H1, R retest, TP 1,618)
- M15 szűrő nélkül (N0): teljes 1553 köt, 21.4% nyerő, -0.211R/köt, PF 0.74, DD 342.3R, t -4.75; OOS 707 köt, 20.2% nyerő, -0.23R/köt, PF 0.72, DD 174.1R, t -3.47
- M15 véletlen szűrő (R0): teljes 804 köt, 22.1% nyerő, -0.185R/köt, PF 0.77, DD 156.4R, t -2.95; OOS 352 köt, 21.9% nyerő, -0.147R/köt, PF 0.82, DD 66.0R, t -1.45
- H1 szűrő nélkül (N0): teljes 384 köt, 25.3% nyerő, -0.135R/köt, PF 0.82, DD 84.1R, t -1.53; OOS 156 köt, 30.1% nyerő, 0.094R/köt, PF 1.13, DD 23.9R, t 0.62
- H1 véletlen szűrő (R0): teljes 211 köt, 24.6% nyerő, -0.096R/köt, PF 0.87, DD 46.5R, t -0.77; OOS 94 köt, 31.9% nyerő, 0.213R/köt, PF 1.32, DD 9.4R, t 1.04

Ebben a riportban kipróbált változat: 148 (aranyon összesen eddig 202 + 148).

## Összefoglaló
| Változat | Teljes | OOS | Szomszédok + | Szigorú | Laza |
|---|---|---|---|---|---|
| R retest | E=M15 | szűrő H4 | TP 1.618 | 823 köt, -0.193R, PF 0.76 | 387 köt, -0.238R, PF 0.71, DD 104.6R | 0% | ❌ | ❌ |
| R retest | E=M15 | szűrő H4 | TP 2.0 | 1095 köt, -0.176R, PF 0.78 | 504 köt, -0.192R, PF 0.76, DD 115.4R | 0% | ❌ | ❌ |
| R retest | E=M15 | szűrő H4+D1 | TP 1.618 | 477 köt, -0.28R, PF 0.66 | 221 köt, -0.32R, PF 0.61, DD 76.7R | 0% | ❌ | ❌ |
| R retest | E=M15 | szűrő H4+D1 | TP 2.0 | 657 köt, -0.215R, PF 0.74 | 295 köt, -0.235R, PF 0.71, DD 75.6R | 12% | ❌ | ❌ |
| R retest | E=H1 | szűrő H4 | TP 1.618 | 260 köt, -0.024R, PF 0.97 | 116 köt, 0.251R, PF 1.38, DD 15.1R | 50% | ❌ | ❌ |
| R retest | E=H1 | szűrő H4 | TP 2.0 | 322 köt, -0.053R, PF 0.93 | 138 köt, 0.213R, PF 1.32, DD 18.3R | 50% | ❌ | ❌ |
| R retest | E=H1 | szűrő H4+D1 | TP 1.618 | 162 köt, -0.148R, PF 0.81 | 74 köt, 0.261R, PF 1.38, DD 15.2R | 62% | ❌ | ❌ |
| R retest | E=H1 | szűrő H4+D1 | TP 2.0 | 196 köt, -0.124R, PF 0.84 | 82 köt, 0.323R, PF 1.48, DD 18.8R | 25% | ❌ | ❌ |
| F Fib61.8 | E=M15 | szűrő H4 | TP 1.618 | 17 köt, -0.126R, PF 0.83 | 10 köt, -0.426R, PF 0.49, DD 6.3R | 12% | ❌ | ❌ |
| F Fib61.8 | E=M15 | szűrő H4 | TP 2.0 | 62 köt, -0.028R, PF 0.96 | 33 köt, -0.109R, PF 0.86, DD 12.9R | 12% | ❌ | ❌ |
| F Fib61.8 | E=M15 | szűrő H4+D1 | TP 1.618 | 9 köt, 0.017R, PF 1.02 | 5 köt, -0.434R, PF 0.48, DD 4.2R | 25% | ❌ | ❌ |
| F Fib61.8 | E=M15 | szűrő H4+D1 | TP 2.0 | 37 köt, -0.25R, PF 0.68 | 18 köt, -0.463R, PF 0.46, DD 11.0R | 25% | ❌ | ❌ |
| F Fib61.8 | E=H1 | szűrő H4 | TP 1.618 | 12 köt, -0.049R, PF 0.93 | 5 köt, 0.308R, PF 1.5, DD 2.1R | 75% | ❌ | ❌ |
| F Fib61.8 | E=H1 | szűrő H4 | TP 2.0 | 25 köt, 0.097R, PF 1.16 | 8 köt, 0.755R, PF 2.47, DD 3.1R | 62% | ❌ | ❌ |
| F Fib61.8 | E=H1 | szűrő H4+D1 | TP 1.618 | 8 köt, -0.466R, PF 0.4 | 3 köt, 0.064R, PF 1.09, DD 2.1R | 75% | ❌ | ❌ |
| F Fib61.8 | E=H1 | szűrő H4+D1 | TP 2.0 | 15 köt, -0.056R, PF 0.91 | 5 köt, 1.022R, PF 3.47, DD 2.1R | 50% | ❌ | ❌ |
