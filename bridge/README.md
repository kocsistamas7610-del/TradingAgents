# IC Markets demo: MT5 bridge és Risk Gate

A TradingAgents (Node) nem tudja közvetlenül használni a MetaTrader5 Python csomagot, mert az **csak Windowson** fut.
Ezért egy kis HTTP bridge fut a Windows gépen az MT5 terminál mellett, és a TradingAgents ezen keresztül olvas
számlát, árfolyamot, gyertyákat, és ezen keresztül küld (demó) megbízást.

```
TradingAgents (bármilyen OS)  --HTTP + token-->  mt5_bridge.py (Windows)  -->  MT5 terminál  -->  IC Markets DEMO
   ├─ quant_snapshot / broker_bars / broker_account
   ├─ trade_gate   (Risk Gate, kódban: BUY / SELL / NO TRADE + lot)
   └─ demo_order   (alapból dry-run)
```

## Telepítés (Windows gép vagy VPS)

1. Telepítsd az IC Markets MetaTrader 5 terminált, és lépj be a **demó** számládra. A jelszó a terminálban marad, ide nem kell.
2. Python 3.10+ és `pip install -r bridge/requirements.txt`.
3. Környezeti változók (PowerShell példa):

   ```powershell
   $env:TA_BRIDGE_TOKEN = "<legalább 16 karakteres véletlen titok>"
   $env:TA_EXPECTED_LOGIN = "<a demó számlaszámod>"
   # $env:TA_BRIDGE_ALLOW_ORDERS = "1"   # csak ha demó megbízást is engedsz
   python bridge\mt5_bridge.py
   ```

   A bridge nem indul el, ha a terminál nem demó számlára van belépve.
4. A TradingAgents oldalán:

   ```sh
   export TRADINGAGENTS_MT5_BRIDGE_URL=http://127.0.0.1:8765
   export TRADINGAGENTS_MT5_BRIDGE_TOKEN=<ugyanaz a titok>
   # export TRADINGAGENTS_EXECUTION=demo    # különben dry-run
   tradingagents
   ```

   Ha a TradingAgents másik gépen fut, a bridge-et ne tedd ki nyílt internetre: SSH tunnel vagy VPN (pl. Tailscale).

## Modell nélkül (ingyenes, determinisztikus út)

A kvantitatív elemzés és a Risk Gate nem igényel LLM-et. A modell csak a mellette/ellene szöveget adja hozzá:

```sh
npm run build
npm run gate -- XAUUSD                                  # H4/H1/M15 trend, igazodás, ATR, spread, ATR-stopok
npm run gate -- XAUUSD buy --sl 2590 --tp 2625          # Risk Gate + SKILL.md blokk (exit 0 = BUY/SELL, 3 = NO TRADE)
npm run gate -- XAUUSD buy --sl 2590 --tp 2625 --order  # demo_order (alapból dry-run)
npm run setups -- XAUUSD                                # szabály-alapú SMC setup + Risk Gate (docs/smc-setups.md)
npm run backtest -- XAUUSD --tf M15 --bars 50000        # az SMC szabályok backtestje a bróker bárjain
```

## Kereskedési napló és statisztika

Minden `trade_gate` / `demo_order` / `npm run gate` futás (BUY, SELL és NO TRADE is, az okokkal, H4 trenddel, M15
elnyúltsággal, entry/SL/TP/lot/R:R értékkel) egy sorként bekerül a jelzésnaplóba:
`%USERPROFILE%\.tauric\tradingagents\journal\signals.jsonl` (vagy `TRADINGAGENTS_JOURNAL`).

```sh
npm run journal -- signals --last 20            # a legutóbbi gate futások
npm run journal -- paper --last 20              # a dry-run papír-kötései (R-ben, külön a valódiaktól)
npm run journal -- stats --days 30              # win rate, átlag R, expectancy, profit factor, max DD
npm run journal -- stats --days 30 --csv k.csv  # a párosított kötések CSV-ben
```

A `stats` a lezárt demó kötéseket az MT5 historyból veszi (bridge `/history`). Ez **csak** a `TA_EXPECTED_LOGIN`
számlán működik, így egy másik (pl. EA-t futtató) demó számla eredményei nem keveredhetnek bele. Minden kötést
a szimbólumon előtte 24 órán belül futott legutolsó gate-hez párosít, így a jelzések alapján **kézzel** nyitott
kötéseket is:

- **jelzést követett:** volt átment BUY/SELL a kötés irányában (azt is jelzi, hogy az SL/TP a jelzésé maradt-e);
- **NO TRADE ellenére:** az utolsó jelzés NO TRADE volt;
- **jelzés nélkül:** nem volt gate futás.

**Papír-kötések (dry-run):** a `npm run session` minden kitöltött stop belépőt rögzít a `paper.jsonl`-be (a
jelzésnapló mellett), és egy későbbi futás (pl. 21:05) beírja az eredményt is: TP, SL vagy nap végi zárás, R-ben,
költséggel. Ha a futás már a kitöltés után indul, a tervet és a gate döntését akkor is naplózza (későiként
jelölve). Visszatöltés a brókeres gyertyákból, ugyanazzal a számítással: `npm run session -- BTCUSD --since
2026-12-14`. A `journal stats` ezeket külön, „papír” címkével mutatja, a valódi demó kötésekkel soha nem keveri.

Az R a nettó eredmény (jutalékkal, swappal) osztva azzal, amit a nyitáskori SL kockáztatott. Ha a kötésen nem
volt SL, nincs R értéke, és szabályszegésként jelenik meg. 30 kötés alatt a statisztika zaj, és ezt ki is írja.

## Vegyes Claude modellek költségkerettel (Haiku 5.5 adat, Sonnet 5.5 döntés)

A modell **csak jelöltre** fut: a setup detektor (vagy te kézzel) ad egy jelöltet, előbb lefut a quant és a Risk Gate,
és csak az átment jelöltet kapja meg a modell a mellette/ellene vitára. A gate NO TRADE-je 0 USD, a modell nem fut.
A modell egy átment jelöltet NO TRADE-dé tehet, fordítva nem, és a szinteket (entry/SL/TP/lot) nem módosíthatja.

```powershell
ant auth login          # vagy: $env:ANTHROPIC_API_KEY = "..." (csak a saját gépeden, soha ne commitold)
$env:TRADINGAGENTS_MODEL = "anthropic/claude-sonnet-5-5"   # vita + döntés
$env:TRADINGAGENTS_AGENT_MODEL = "claude-haiku-5-5"          # al-ügynökök (adatgyűjtés, trade-desk)
$env:TRADINGAGENTS_LLM_DAILY_USD = "2"                       # kemény napi plafon
$env:TRADINGAGENTS_LLM_MONTHLY_USD = "50"                    # kemény havi plafon
npm run build
npm run analyze -- XAUUSD buy --sl 2590 --tp 2625 --setup "H1 OB retest + M15 CHoCH"
npm run analyze -- --candidate jelolt.json    # a setup detektor kimenete
npm run spend                                 # mai / havi költés modell és szerep szerint
```

A jelölt JSON:

```json
{
  "symbol": "XAUUSD",
  "side": "buy",
  "order_type": "limit",
  "entry": 2595,
  "stop_loss": 2590,
  "take_profit": 2625,
  "setup": "H1 OB retest + M15 CHoCH",
  "detected_at": "2026-12-15T09:30:00Z"
}
```

Kilépési kód: 0 = BUY/SELL, 3 = NO TRADE (modell nélkül vagy a modell döntése), 4 = költségkeret elérve, 1 = hiba.

**Költségvédelem:** minden modellhívás költsége (listaár alapján, cache-sel) egy sorként bekerül a
`llm-usage.jsonl` naplóba a jelzésnapló mellett. Ha a napi vagy a havi összeg eléri a plafont, a következő hívás
el sem indul (hibát ad), a gate és a quant modell nélkül fut tovább. Ismeretlen modellt a legdrágább listaáron
számol, hogy a plafon ne csússzon el. **Ettől függetlenül állíts be költési limitet a Claude Console-ban
(Settings → Limits)**: az a végső fék, ha a helyi napló sérül vagy valaki más is használja a kulcsot.

Becslés: egy Sonnet 5.5 által vezetett elemzés kb. 0,2–0,4 USD (Haiku al-ügynök ~0,01 USD), így 30–60 USD/hó kb.
100–200 elemzés. A tényleges költést az `npm run spend` mutatja; az első héten nézd meg, mielőtt a plafont emeled.

## Nap végi zárás (napon belüli stratégiák)

A napon belüli stratégia minden jelöltjéhez zárási időpont tartozik (`close_by`, UTC). A Risk Gate NO TRADE-et ad,
ha az időpont hibás, már elmúlt, vagy 30 percnél kevesebb van hátra. A megbízás SL-je és TP-je végig fix marad.

```sh
npm run gate -- XAUUSD buy --sl 2590 --tp 2625 --eod 20:00       # zárás ma 20:00 UTC-kor
npm run analyze -- --candidate jelolt.json                       # a jelöltben: "close_by": "2026-12-15T20:00:00Z"
npm run close-due                                                # lejárt pozíciók zárása (dry-runban csak listáz)
```

A bridge a küldött megbízás ticketjét a zárási idővel együtt elmenti (`mt5_bridge_state_eod.json`). A limit
megbízás a zárási időpontban a szerveren magától lejár. A nyitott pozíciót a `npm run close-due` zárja piaci áron:
ezt a Feladatütemezőben 5 percenként kell futtatni. Csak `TRADINGAGENTS_EXECUTION=demo` és
`TA_BRIDGE_ALLOW_ORDERS=1` mellett zár; egyébként csak kiírja, mit zárna. Ha a gép ki van kapcsolva, a zárás
elmarad, de az SL és a TP a szerveren akkor is véd.

## Ingyenes modellek

Az upstream CLI már most is tud OpenAI-kompatibilis szervert (Ollama, vLLM, LM Studio: `docs/models.md`), valamint
OpenRouter, Google (Gemini) és DeepSeek kulcsot. Ingyenes lehetőségek: helyi Ollama, a Gemini ingyenes kerete, és az OpenRouter
`:free` modelljei. A broker eszközökkel együtt legalább 64k kontextus kell. Helyi modellnél ez komoly hardvert
jelent, és a kisebb modellek gyengébben követik az eszközhívásokat. A szabályokat ettől függetlenül a Risk Gate kényszeríti ki.

## Változók

| Változó                                   | Hol    | Alap                  | Mit csinál                                                                          |
| ----------------------------------------- | ------ | --------------------- | ----------------------------------------------------------------------------------- |
| `TA_BRIDGE_TOKEN`                         | bridge | (kötelező)            | Bearer token; nélküle nem indul                                                     |
| `TA_EXPECTED_LOGIN`                       | bridge | –                     | Csak erre a számlára enged megbízást                                                |
| `TA_BRIDGE_ALLOW_ORDERS`                  | bridge | ki                    | `1`: megbízás küldése engedélyezve (csak demó)                                      |
| `TA_MAX_RISK_PCT`                         | bridge | 1.0                   | A bridge saját kockázati plafonja (max 1.0)                                         |
| `TA_MAX_VOLUME`                           | bridge | 5                     | Lot plafon                                                                          |
| `TA_SERVER_UTC_OFFSET_HOURS`              | bridge | 2                     | IC Markets szerveridő (nyári időben 3); zárt piacnál ebből látszik, hogy régi az ár |
| `TA_BRIDGE_HOST` / `TA_BRIDGE_PORT`       | bridge | 127.0.0.1 / 8765      |                                                                                     |
| `TA_BRIDGE_STATE`                         | bridge | mt5_bridge_state.json | A csúcs-equity (drawdown alapja); törlése nullázza                                  |
| `TRADINGAGENTS_MT5_BRIDGE_URL` / `_TOKEN` | app    | –                     | A bridge címe és tokenje                                                            |
| `TRADINGAGENTS_EXECUTION`                 | app    | dry-run               | Csak a pontosan `demo` érték küld megbízást                                         |
| `TRADINGAGENTS_RISK_PCT`                  | app    | 0.4                   | Kockázat / kötés a validálásig, max 1.0                                             |
| `TRADINGAGENTS_COMMISSION_PER_LOT`        | app    | 7                     | Oda-vissza jutalék / lot (Raw Spread számla)                                        |
| `TRADINGAGENTS_AGENT_MODEL`               | app    | (a fő modell)         | Al-ügynökök modellje ugyanazon a szolgáltatón, pl. `claude-haiku-5-5`               |
| `TRADINGAGENTS_LLM_DAILY_USD`             | app    | 2                     | Kemény napi LLM költési plafon (USD)                                                |
| `TRADINGAGENTS_LLM_MONTHLY_USD`           | app    | 50                    | Kemény havi LLM költési plafon (USD)                                                |

## Biztonsági rétegek

1. **Risk Gate (app):** maga olvassa a számlát, a szimbólumot, az élő árat és a H4/M15 gyertyákat, és a szabálykönyv
   minden pontját kódban ellenőrzi (`src/compute/trade-gate.ts`), a H4 trend elleni kötést és az elnyúlt (>2 ATR) M15
   gyertya üldözését is. A modell nem adhat lotot.
2. **Két kapcsoló:** a megbízáshoz `TRADINGAGENTS_EXECUTION=demo` **és** `TA_BRIDGE_ALLOW_ORDERS=1` is kell.
3. **Bridge:** a Risk Gate-től függetlenül újra ellenőrzi a demó számlát, a számlaszámot, az SL/TP-t, az R:R-t, a
   kockázatot és a gridet, majd `order_check`, és csak utána `order_send`.

## Ismert korlátok

- Napi P/L: a szerver szerinti nap éjfélétől számol (IC Markets: GMT+2/+3), a lezárt kötések és a nyitott pozíciók eredményével.
- A broker eszközökkel együtt a kérés nagyobb: legalább 64k kontextusú modell kell (a 32k-s helyi modellek nem férnek bele).
- Gazdasági naptár nincs bekötve: hírkockázatot a modell csak ellenérvként jelezhet.
- Tesztek: `npm test` (Risk Gate) és `python -m unittest bridge/test_mt5_bridge.py` (bridge-ellenőrzések). Az élő MT5 hívásokat csak Windowson lehet kipróbálni.
