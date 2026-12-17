# Szekció-kitörés (London / New York) – kutatás, szabályok, dry-run

**Állapot:** a BTC szabály **DRY-RUN JELÖLT**: a független ellenőrzésen határesetben átment, élesben nem validált.
Az arany szabály **MEGFIGYELÉS**: a független ellenőrzésen elbukott, nem kereskedünk vele. A kódban egyik sem küld
megbízást. A stop (kitörési) megbízást a `demo_order` még nem küldi, mert ehhez OCO-kezelés kell.

## A két szabály (`src/compute/session-breakout.ts`)

Az idők zürichi idők (a bárokon szerveridő = Zürich + 1 óra; IC Markets = New York + 7 óra).

|               | BTC_A4 (jelölt)                                         | XAU_A3T (megfigyelés)                                                           |
| ------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Range         | 09:00–15:30 (London délelőtt)                           | 15:30–16:30 (NY nyitás első órája)                                              |
| Belépés       | stop a range tetején / alján, az első kitörés 19:00-ig  | ugyanez, 20:00-ig, **csak a napi trend irányába** (előző napi záróár vs. EMA20) |
| Stop loss     | a range másik oldala                                    | a range másik oldala                                                            |
| Take profit   | fix 2R                                                  | fix 2R                                                                          |
| Kényszerzárás | 21:00                                                   | 21:00                                                                           |
| Kihagyás      | a range > 1 napi ATR14 (túl nagy stop), vagy < 0,05 ATR | ugyanez                                                                         |
| Kötés/nap     | max. 1; ha egy bar mindkét oldalt átszúrja, kimarad     | ugyanez                                                                         |

A Risk Gate ezen felül is szűr: nem enged az H4 EMA20/50/200 trend ellen, nem enged túlnyúlt gyertyát üldözni, és a
lotméretet a stopból számolja. A kockázat **0,4%** kötésenként (Mester döntése), a napi limit −2%, a DD limit −5%.

## Hogyan készült (és mi NEM bizonyíték)

1. **Előre rögzített hipotézisek** (13 db × 2 instrumentum): London ORB, ázsiai range → London, NY ORB, London range → NY,
   Donchian, EMA-pullback, véletlen alapvonalak. Mindegyik fix SL/TP, 2R, nap végi zárással.
2. **IC M15 bárok** (arany 2022-09 – 2026-12, BTC 2024-01 – 2026-12). Költség: bar spread + extra spread (arany 0,15),
   jutalék (arany 0,07/oz), csúszás (arany 0,05, BTC 5 USD). Pesszimista töltés: a töltő baron csak a stop számít,
   és ha egy bar a stopot és a célt is érinti, az veszteség. IS = első 60%, OOS = utolsó 40%.
3. **Paraméter-szomszédok:** arany 108/108 változat pozitív, BTC 157/162 pozitív.
4. **Független ellenőrzés:** IC H1 bárok az M15 időszak **előtt** (H1 közelítés: a range órás határokra kerekítve).
   **Előre rögzített mérce:** pozitív, legalább 100 kötés, PF ≥ 1,3, max. DD ≤ 12R (0,4%-nál ez belefér a −5%-ba),
   és a szomszédok is pozitívak.

|         | M15 OOS                             | H1 független (az M15 előtt)                                                                        | Ítélet        |
| ------- | ----------------------------------- | -------------------------------------------------------------------------------------------------- | ------------- |
| BTC_A4  | 347 kötés, +0,12R, PF 1,44, DD 6,7R | range 10–17h: 1229 kötés, +0,07R, PF 1,28–1,30, DD 10,7–12,6R; range 10–16h: PF 1,14–1,17, DD ~15R | **határeset** |
| XAU_A3T | 215 kötés, +0,10R, PF 1,40, DD 8,3R | 750 kötés, +0,075R, PF 1,22, DD 15R                                                                | **elbukott**  |

A Risk Gate szűrőivel együtt a BTC eredménye: H1 10–17h független szakasz 828 kötés, +0,08R, PF 1,31, DD 10,2R,
10–16h szakasz PF 1,21, DD 15,2R. A gate kb. 30%-kal kevesebb kötést enged át, és lényegében nem változtat az eredményen.

**Fenntartások, kertelés nélkül:**

- Sok változatot teszteltünk, ezért 1–2 jó eredmény a véletlen műve is lehet. Ez a többszörös tesztelés csapdája.
- Kicsi az edge: kb. +0,08R kötésenként. 0,4% kockázattal ez évi néhány százalék, _ha_ valódi.
- Az arany kötéseinek kb. 75%-a a nap végi zárással ér véget, nem TP-vel. A valódi szabály tehát a „kitörés, nap
  végéig tartva”.
- A csak long arany jobban néz ki, de ezt az eredmény megnézése után vettük észre, és az arany 10 éve emelkedik.
  Ezért nem fogadjuk el.
- Jelgyakoriság: BTC kb. 200–290/év a gate előtt/után (0,5–0,8 naponta). Napi 1 jelhez további instrumentumok
  tesztje kell, nem a mérce lazítása.

## Futtatás (Windows, a bridge-dzsel)

```powershell
npm run build
npm run session -- BTCUSD                 # 15:35 Zürich után: a mai range, a két stop megbízás, Risk Gate (dry-run)
npm run session -- XAUUSD                 # 16:35 Zürich után (megfigyelés)
npm run session -- BTCUSD                 # 21:05-kor újra: mi történt ma (melyik oldal, TP/SL/zárás, R)
npm run session-backtest -- BTCUSD        # a szabály backtestje az IC saját M15 bárjain (IS/OOS, évek, mérce)
npm run session-backtest -- XAUUSD --csv XAUUSD_M15.csv
```

Javasolt ütemezés (Task Scheduler, zürichi idő): **BTC 15:35 és 21:05 minden nap**, **arany 16:35 és 21:05 H–P**.
Az értesítés címe tartalmazza: „DRY-RUN JELÖLT” vagy „MEGFIGYELÉS”.

## Mi kell a demó-végrehajtáshoz (4 hét dry-run után, külön döntés)

- OCO: két függő stop, és ha az egyik betelik, a másikat törölni kell. A bridge-nek kell egy stop-megbízás végpont
  és egy figyelő.
- Kényszerzárás 21:00 Zürich: a bridge zárja a pozíciót, ha még nyitva van.
- A dry-run napló alapján összevetjük a valós töltéseket a backteszttel (spread, csúszás).

A kutató kód: `research/intraday/` (Python, nem éles kód). A TS backteszt ugyanazokat a számokat adja, mint a Python
motor: ezt szintetikus adaton ellenőriztük.

## Hiányzó adat: DATA_ERROR, nem NO TRADE

Egy frissen indult MT5 terminál lassan tölti be az előzményt, ezért a bridge első válasza üres vagy régi gyertyákat adhat.
Ilyenkor a `session` futás nem dönt:

- A bridge a `/bars`-ban legfeljebb 4-szer kéri le a gyertyákat (1,5 mp-enként), ha a legfrissebb gyertya 3 gyertyánál régebbi.
  A válaszba beírja a szerver óráját is (`server_now`).
- A `session` ellenőrzi az adatot: legalább 2000 M15 gyertya kell, a legfrissebb nem lehet 45 percnél régebbi, és a range sávban legfeljebb 1 gyertya hiányozhat (BTC 26-ból, arany 4-ből).
  Az ellenőrzés a range kezdetétől a kényszerzárás után 2 óráig fut. Arany esetén hétvégén nincs ellenőrzés.
- Ha az adat nem jó, 15 mp-enként újra lekéri, összesen 4-szer (`TRADINGAGENTS_DATA_RETRIES`). Ha akkor sem jó, **DATA_ERROR**:
  - kilépési kód 4;
  - a kimenetbe, a stderr-re és a `--json` fájlba is beíródik;
  - ntfy riasztás megy ki, ha `TRADINGAGENTS_NTFY_URL` be van állítva (pl. `https://ntfy.sh/<téma>`).
- Kilépési kódok: 0 = gate-en átment stop, 3 = NO TRADE, **4 = DATA_ERROR**, 1 = hiba, 2 = rossz paraméter.
- Az ütemezett futás a 4-es kódot ne NO TRADE-ként kezelje: ilyenkor futtasd újra kézzel, miután a chart betöltött.
