# SKILL.md — IC Markets Demo Többügynökös Kereskedési és Kockázati Szabálykönyv

> Ez a projekt szabálykönyve. A kódban futó Risk Gate (`src/compute/trade-gate.ts`) ugyanezeket a
> határokat kényszeríti ki, az ügynökök pedig az `ic-demo-trade` skillen keresztül ezt a szöveget kapják
> meg a promptjukban (`specs/skills/ic-demo-trade/SKILL.md`). Ha itt változtatsz, ott is kell.

## 1. Alapelvek és üzemmód

- **Számlatípus:** KIZÁRÓLAG DEMO (`IC Markets Demo`). Ezzel a szabálykönyvvel soha ne küldj megbízást éles (`Live`) számlára.
- **Alapelv:** Minőség a mennyiség felett, adat a vélemény felett, fegyelem a FOMO felett, tőkevédelem mindenekelőtt.
- **Alapértelmezett döntés bizonytalanság esetén:** Ha hiányosak, elavultak vagy ellentmondásosak az adatok, vagy gyenge a setup minősége, a kimenet **NO TRADE**.

---

## 2. Kötelező kockázati és végrehajtási szabályok (nem alkuképesek)

1. **Kizárólag fix Stop Loss:** Minden javasolt vagy végrehajtott kötéshez tartozzon egyértelmű, érvénytelenítési szinthez kötött **Stop Loss (SL)** és **Take Profit (TP)**. SL és TP nélkül tilos pozíciót nyitni.
2. **Minimum kockázat/hozam arány (R:R):** Legalább **1:2** (`R:R >= 2.0`). Ha a piaci szerkezet nem ad legalább 1:2 arányt erőltetett célárak nélkül, a döntés **NO TRADE**.
3. **Tilos a Grid és a Martingale:** Szigorúan tilos veszteséges kötésbe átlagolni, veszteségnél tágítani a stopot, rácsot (grid) építeni vagy veszteség után növelni a lotméretet.
4. **Maximális kockázat kötésenként:** Egyetlen kötés kockázata maradjon szigorú korlát alatt: a demo egyenleg legfeljebb **1,0%**-a, alapértelmezetten **0,4%** a validálásig. Emelés csak mért demó statisztika alapján, lépcsőzetesen (pl. 0,4% → 0,75% → 1,0%).
5. **Napi és drawdown áramkör-megszakítók:**
   - Állítsd le a kereskedést a napra, ha a napi veszteség eléri a beállított limitet (pl. **-2,0%**).
   - Tiltsd meg az új belépéseket, ha a számla visszaesése (drawdown) meghaladja a beállított korlátot (pl. **-5,0%** a demo számlán).
6. **Kötelező nap végi zárás (napon belüli stratégiák):** A napon belüli stratégia minden kötéséhez tartozik egy zárási időpont. Ha addig sem az SL, sem a TP nem teljesült, a pozíció ekkor piaci áron zárul. Az SL és a TP a megbízásban végig fix marad, nem mozdítható.

---

## 3. Kereskedés előtti ellenőrzőlista (sorrendben végrehajtandó)

Minden `BUY`, `SELL` vagy `NO TRADE` döntés előtt futtasd végig az alábbi pontokat:

1. **Piac és időzítés ellenőrzése:** Ellenőrizd a pontos instrumentumot (pl. `XAU/USD`, `BTC/USD` vagy más engedélyezett demo eszköz), az aktuális időbélyeget, a spreadet/csúszást, valamint azt, hogy nincs-e kiemelt hír vagy kezelhetetlen volatilitás.
2. **Több idősíkos szerkezet és trend:** Határozd meg a magasabb idősíkos irányt/szerkezetet, a kulcsfontosságú likviditási zónákat/szinteket és az alacsonyabb idősíkos belépési megerősítést (ne üldözz elnyúlt gyertyákat).
3. **Kvantitatív mutatók:** Számold ki vagy ellenőrizd a trendilleszkedést, a volatilitást, az aktuális drawdown-t, a fix SL-távolság és a kockázati % alapján számolt lotméretet, valamint a pontos `R:R` arányt.
4. **Mellette vs. ellene vita (`TradingAgents` logika):**
   - **Érvek mellette (`BUY` / `SELL` irány):** A legerősebb támogató érvek és az érvénytelenítési szint.
   - **Érvek ellene / kockázatok:** A legerősebb ellenérvek, csapdák és kockázatok.
5. **Kockázati kapu (`Risk Gate`):** Függetlenül ellenőrizd a setupot a 2. és 3. pont szabályai alapján. Bármilyen szabályszegés vagy hiányosság esetén: **NO TRADE**.

---

## 4. Kötelező kimeneti formátum

### Döntés: `BUY` | `SELL` | `NO TRADE`

- **Instrumentum és idősíkok:** [Eszköz, HTF/MTF/LTF]
- **Piaci szerkezet és likviditás:** [Trend, kulcsszintek/likviditás, megerősítés]
- **Kvantitatív és kockázati adatok:**
  - **Belépő (Entry):** [Ár vagy zóna]
  - **Stop Loss (SL):** [Ár + távolság]
  - **Take Profit (TP):** [Ár + távolság]
  - **Kockázat / Hozam (R:R):** [1:X.X]
  - **Lotméret és kockázat %:** [Lot + % / demo pénznemben számolt kockázat]
  - **Nap végi zárás:** [Időpont UTC, napon belüli stratégiánál; egyébként „nincs”]
  - **Aktuális drawdown / napi státusz:** [Érték + limit státusz]
- **Mellette vs. ellene összefoglaló:**
  - **Mellette:** [Fő érvek]
  - **Ellene:** [Fő kockázatok / ellenérvek]
- **Demo végrehajtási művelet:** [Pontos teendő az IC Markets demo számlán vagy a `NO TRADE` pontos oka]

---

## 5. Demo végrehajtási korlátok

- A demo megbízások küldése előtt mindig ellenőrizd az instrumentumot, irányt, SL-t, TP-t és lotméretet.
- Ha éles (`Live`) számla kerül szóba külön, explicit jóváhagyás nélkül, **TILTOTT**, és jelezd az eltérést.

---

## Függelék: a szabálykönyv a kódban

| Szabály             | Érték                                                                                                             | Hol                                                   |
| ------------------- | ----------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Csak demo           | MT5 `trade_mode=DEMO` **és** a szerver neve tartalmazza: `demo`                                                   | Risk Gate + bridge (kétszer, egymástól függetlenül)   |
| Fix SL + TP         | kötelező, helyes oldalon, bróker stop-szint felett                                                                | Risk Gate + bridge                                    |
| R:R                 | ≥ 2.0 (csak emelhető)                                                                                             | `HARD_LIMITS.min_rr`                                  |
| Kockázat / kötés    | alap 0,4% a validálásig, plafon 1,0% (`TRADINGAGENTS_RISK_PCT`)                                                   | `DEFAULT_POLICY`, `HARD_LIMITS`                       |
| Nap végi zárás      | napon belüli stratégiánál `close_by` (UTC); ≥ 30 perc kell a belépéstől; a bridge piaci áron zár, a limit lejár   | Risk Gate + bridge `/close_due` (`npm run close-due`) |
| Napi veszteség      | -2,0% (csak szigorítható)                                                                                         | Risk Gate                                             |
| Drawdown a csúcsról | 5,0% (csak szigorítható)                                                                                          | Risk Gate                                             |
| Grid / átlagolás    | tilos: nincs új kötés, ha bármi nyitva vagy függőben van a szimbólumon                                            | Risk Gate + bridge                                    |
| Martingale          | a lot mindig a kockázatból és az SL-ből számolódik, a modell nem adhat lotot                                      | Risk Gate                                             |
| Napi kötésszám      | max 3                                                                                                             | `DEFAULT_POLICY`                                      |
| Spread              | max az SL-távolság 10%-a                                                                                          | `DEFAULT_POLICY`                                      |
| Friss ár            | max 120 mp                                                                                                        | `DEFAULT_POLICY`                                      |
| Végrehajtás         | alapból dry-run; demó küldés csak `TRADINGAGENTS_EXECUTION=demo` **és** bridge `TA_BRIDGE_ALLOW_ORDERS=1` mellett | `demo_order`, bridge                                  |
