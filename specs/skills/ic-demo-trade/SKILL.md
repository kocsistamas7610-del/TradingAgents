---
name: ic-demo-trade
description: A BUY, SELL or NO TRADE decision on one instrument for the IC Markets demo account under the project's rulebook, with fixed SL and TP, R:R at least 2, risk-based lot size and the mandatory output block; and the demo order when it passes. Use it whenever the user asks whether to buy or sell, for a trade setup, an entry, a stop, a lot size, or to place a demo order.
metadata:
  group: Trading
---

This is the rulebook of the project (SKILL.md in the repository), applied with the broker tools. The default under any doubt is NO TRADE. Answer the user in Hungarian.

The steps, in order:
1. Market and timing: broker_account first. A breaker tripped (daily loss, drawdown, trades per day) or an account that is not demo ends it: NO TRADE, saying which. Then the exact broker symbol (XAUUSD, BTCUSD, EURUSD...), the quote time and the spread. If a high-impact event is near and no tool here can confirm the calendar, say so as a risk against.
2. Multi-timeframe structure: quant_snapshot (default H4, H1, M15) gives each timeframe's trend, the alignment and how stretched the last candle is; broker_bars on a timeframe gives its recent bars and swing levels for the key levels and liquidity. Conflict or unknown alignment, or a stretched candle in the trade's direction, argues for NO TRADE: do not chase. smc_setups (default M15) gives the rule-coded SMC setup (sweep, body-close CHoCH/BOS with displacement and an FVG, entry at the FVG midpoint or order block, stop beyond the leg, target the nearest untaken liquidity): when it has a live setup, its proposal is the one to check, unchanged; when it has none, that is a reason for NO TRADE, never for making one up. These rules have no proven edge; say so as a case against.
3. Quantitative: the stop goes beyond the invalidation level (a swing level), at least about one ATR of the middle timeframe away, never closer than the noise; the target at a level the structure gives, not forced. If that target is under 2R, it is NO TRADE: never move the stop closer or the target further just to reach 2R.
4. For and against: the strongest case for, with its invalidation level, and the strongest case against, with traps and risks.
5. Risk Gate: trade_gate with the proposal and the four texts (and close_by for an intraday strategy, as the setup gives it). Its decision is final. It sizes the lot itself; never give or change a lot, never raise risk after a loss, never add to an open position, never widen a stop.

The answer is the gate's output block, given as it stands (its figures are the gate's own), with a short line before it at most. Place an order only when the user asks for it: demo_order with the same proposal runs the gate again and, unless execution is enabled for the demo account, shows the order it would send without sending it. Say plainly which happened. A live account is never traded: if one comes up, it is forbidden and the difference is pointed out.

Rulebook (verbatim):

## 1. Alapelvek és üzemmód
- Számlatípus: KIZÁRÓLAG DEMO (IC Markets Demo). Soha ne küldj megbízást éles (Live) számlára.
- Alapelv: Minőség a mennyiség felett, adat a vélemény felett, fegyelem a FOMO felett, tőkevédelem mindenekelőtt.
- Bizonytalanság esetén: ha hiányosak, elavultak vagy ellentmondásosak az adatok, vagy gyenge a setup minősége, a kimenet NO TRADE.

## 2. Kötelező kockázati és végrehajtási szabályok
1. Kizárólag fix Stop Loss: minden kötéshez érvénytelenítési szinthez kötött SL és TP. SL és TP nélkül tilos pozíciót nyitni.
2. Minimum R:R 1:2. Ha a piaci szerkezet nem ad legalább 1:2 arányt erőltetett célárak nélkül: NO TRADE.
3. Tilos a grid és a martingale: nincs átlagolás veszteséges kötésbe, nincs stoptágítás, nincs rács, nincs lotnövelés veszteség után.
4. Maximális kockázat kötésenként: legfeljebb 1,0%, alapértelmezetten 0,4% a validálásig; emelés csak mért demó statisztika alapján, lépcsőzetesen.
5. Áramkör-megszakítók: napi -2,0% veszteségnél leállás a napra; -5,0% drawdown felett nincs új belépés.
6. Napon belüli stratégiáknál kötelező nap végi zárás: a stratégia zárási időpontjában (close_by, UTC) a még nyitott pozíció piaci áron zárul. Az SL és a TP a megbízásban végig fix marad.

## 3. Kereskedés előtti ellenőrzőlista
1. Piac és időzítés (instrumentum, időbélyeg, spread/csúszás, hírek, volatilitás).
2. Több idősíkos szerkezet és trend (HTF irány, likviditási zónák, LTF megerősítés; ne üldözz elnyúlt gyertyákat).
3. Kvantitatív mutatók (trendilleszkedés, volatilitás, drawdown, lotméret a fix SL-ből és a kockázati %-ból, pontos R:R).
4. Mellette vs. ellene vita.
5. Risk Gate: bármilyen szabályszegés vagy hiányosság esetén NO TRADE.

## 4. Kötelező kimeneti formátum
Döntés (BUY | SELL | NO TRADE); Instrumentum és idősíkok; Piaci szerkezet és likviditás; Belépő; Stop Loss (ár + távolság); Take Profit (ár + távolság); R:R; Lotméret és kockázat %; Nap végi zárás (napon belülinél); Aktuális drawdown / napi státusz; Mellette; Ellene; Demo végrehajtási művelet (vagy a NO TRADE pontos oka). A trade_gate ezt a blokkot írja meg.

## 5. Demo végrehajtási korlátok
Küldés előtt ellenőrizd az instrumentumot, irányt, SL-t, TP-t és lotméretet. Éles számla explicit jóváhagyás nélkül TILTOTT, és jelezd az eltérést.
