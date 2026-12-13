# SMC setup-detektor és backtest

A CHoCH, FVG, order block, PTC checklist és Fractal/Inversion anyagok fogalmai, **számokhoz kötött szabályokként**.
A küszöbök ennek a kódnak a saját döntései (a forrásanyag nem ad számokat), és **nem igazolt edge-ek**: hipotézisek,
amelyeket a backtest dönt el. A detektor csak javasol; minden javaslat a Risk Gate-en megy át, azt semmi nem kerüli meg.

## Szabályok (long; a short a tükörképe) – `src/compute/smc.ts`

| Fogalom           | Kódolt szabály                                                                                                                                                                                             |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Swing / fraktál   | A bar high-ja nagyobb a 2-2 szomszédjánál. Csak 2 bar múlva ismert: a szkenner addig nem használja (nincs előretekintés).                                                                                  |
| BOS / CHoCH       | Az utolsó swing high feletti **testzárás** (kanóc nem számít). A bias a törésekkel vált: bias elleni törés = CHoCH, bias irányú = BOS. A CHoCH-hoz tiszta előző trend kell: min. 2 törés az előző irányba. |
| Láb               | A törött swing utáni legalacsonyabb low-tól a törő gyertyáig, max. 40 bar.                                                                                                                                 |
| Displacement      | A lábban van ≥ 1,0 ATR14 test, és nyitott FVG.                                                                                                                                                             |
| FVG               | `low[k] > high[k-2]`, min. 0,1 ATR, és azóta nem zárt át rajta test.                                                                                                                                       |
| Likviditás-söprés | A láb aljának ±3 baros környezetében egy gyertya kanóca egy még fel nem szedett swing low vagy előző napi low alá szúr, és fölötte zár.                                                                    |
| Order block       | Az utolsó bearish gyertya az első displacement gyertya előtt.                                                                                                                                              |
| Premium/discount  | A belépő a láb alsó (discount) felében.                                                                                                                                                                    |
| Belépő            | Limit a discountban lévő legfelső nyitott FVG közepén (CE); ha nincs, az OB tetején.                                                                                                                       |
| Stop loss         | A láb alja (OB belépőnél az OB alja) alatt + 0,1 ATR.                                                                                                                                                      |
| Take profit       | A legközelebbi, fel nem szedett swing high vagy előző napi high a belépő és a láb csúcsa felett. **2R alatt nincs setup**, a cél nem tolható ki.                                                           |
| HTF               | A H4 EMA20/50/200 trend egyezzen (csak lezárt H4 gyertyák).                                                                                                                                                |
| Lejárat           | Ha 16 baron belül nem tér vissza a belépőhöz, a setup elévül. Ha előbb a cél teljesül: lemaradt, nem üldözzük.                                                                                             |

## Amit szándékosan nem kódol

- **PTC TP-létra** (20/40/60/100 pip, 10%-os részzárások): ütközik a fix SL/TP szabállyal, egy TP van.
- **T-spot, inducement, "melyik HTF POI"**: szubjektív ítélet, nincs objektív definíciója.
- **Engulfing mint agresszív megerősítés**: zajos.
- **M1–M5 belépők**: a backtest szerint a költség itt megeszi az edge-et (lásd lent). Az alap M15, M5 opcionális.

## Futtatás (Windows, a bridge-dzsel)

```powershell
npm run build
npm run setups -- XAUUSD                 # élő setup + Risk Gate döntés (dry-run)
npm run setups -- XAUUSD --tf M5
npm run setups -- XAUUSD --candidate-out cand.json   # jelölt az analyze --candidate-hez
npm run backtest -- XAUUSD --tf M15 --bars 50000     # a bróker saját historikus bárjain
npm run backtest -- BTCUSD --tf M15 --bars 50000 --json btc.json
```

A backtesthez az MT5-ben: _Eszközök > Beállítások > Diagramok > Max. bar a diagramon_ = 100000, és a diagramot
görgesd vissza, hogy a terminál letöltse a történetet. CSV-ből is megy: `--csv XAUUSD_M15.csv --point 0.01 --contract 100 --spread 0.2`.

A backtest három szabálykészletet hasonlít össze: **strict** (alap), **first_rr** (az első 2R-t adó likviditás a cél),
**loose** (söprés nélkül, a HTF csak ne legyen ellene). Konzervatív: a limit érintésre tölt, a töltő baron csak a
stop számít, ha egy bar a stopot és a célt is érinti, az veszteség. A spread (a bar saját spreadje vagy `--spread`)
és a jutalék R-ben levonásra kerül. Egyszerre egy kötés vagy függő megbízás (nincs grid), max. 3 kötés/nap.

## Előzetes eredmény – proxy adaton, NEM IC Markets

Nyilvános Binance 15 és 5 perces adaton futtatva (PAXGUSDT mint arany-proxy, BTCUSDT), feltételezett 0,3 / 15 USD
spread + 7 USD/lot jutalék mellett. Ez nem a bróker ára, nem a bróker órája, és a PAXG hétvégén is forog: **csak
irányjelző**, a döntést az IC Markets bárokon futó backtest hozza.

| Adat           | Szabály | Kötés | Találat (nullszint) | Várható R/kötés | Össz R | Max DD R |
| -------------- | ------- | ----: | ------------------- | --------------: | -----: | -------: |
| PAXG M15, 2 év | strict  |     6 | 50% (23%)           |           +1,72 |  +10,3 |      2,2 |
| PAXG M15, 2 év | loose   |   212 | 29% (27%)           |           +0,03 |   +5,4 |     21,0 |
| BTC M15, 2 év  | strict  |     6 | 17% (28%)           |           −0,47 |   −2,8 |      3,2 |
| BTC M15, 2 év  | loose   |   203 | 26% (27%)           |           −0,08 |  −17,0 |     39,6 |
| PAXG M5, 1 év  | strict  |    16 | 31% (17%)           |           +0,16 |   +2,6 |      4,9 |
| PAXG M5, 1 év  | loose   |   392 | 23% (26%)           |           −0,22 |  −85,7 |    103,3 |
| BTC M5, 1 év   | strict  |    15 | 7% (23%)            |           −1,04 |  −15,6 |     15,6 |
| BTC M5, 1 év   | loose   |   392 | 20% (29%)           |           −0,43 | −166,5 |    189,3 |

Olvasat:

- A **szigorú** szabályok 2 év alatt **6 kötést** adnak instrumentumonként M15-ön (évi ~3). Ebből semmi nem
  következik, se jó, se rossz. Két hét demó alatt valószínűleg **egyetlen** setup sem lesz.
- A **laza** változat elég kötést ad a statisztikához, és **nincs edge**: M15-ön nullszint körül, M5-ön a költségek
  miatt erősen negatív. Az M1–M5 belépő, amit az anyagok ajánlanak, költség után pénzt éget.
- A szűrők (söprés, tiszta trend, HTF) a kötésszámot vágják, nem bizonyítottan a minőséget javítják.
