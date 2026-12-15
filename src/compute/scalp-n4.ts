// SPDX-License-Identifier: Apache-2.0
/**
 * XAU_N4 gold scalp, PAPER ONLY ("ALACSONY BIZALOM"): M15 trend (EMA20 > EMA50 and close > EMA20 on the
 * last closed M15 bar, mirrored for shorts), an M5 RSI(7) that crosses back above 30 (shorts: below 70)
 * between 10:00 and 20:00 server time, a market entry at the next M5 open, the stop beyond the last six
 * bars' extreme plus 0.2 ATR(14), a fixed 2R target, at most 24 bars (2 hours) held, a forced close at
 * 22:00 server, one position at a time and at most four trades a day.
 *
 * It passed only a loosened bar, after 102 variants on 17 months of M5 (research/scalp/): it is watched on
 * paper as the real out-of-sample test and never sent to the demo account. This file mirrors the research
 * engine (research/intraday/engine.py with research/scalp/scalp2.py `m15_rsi`) bar for bar.
 *
 * Times are the MT5 server clock (the bridge labels it "Z"): Zürich = server - 1 hour.
 */
import { dayOf, type SessionBar, type SessionCosts, type Side, serverHour } from "./session-breakout.js";

export const N4 = {
  id: "XAU_N4",
  symbol: "XAUUSD",
  label: "XAU_N4 arany skalp: M15 trend + M5 RSI(7) visszafordulás",
  status: "low_confidence" as const,
  rsiPeriod: 7,
  threshold: 30,
  fromHour: 10,
  toHour: 20,
  lookback: 6,
  atrBuffer: 0.2,
  rr: 2,
  holdBars: 24,
  eod: 22,
  maxPerDay: 4,
  warmup: 300,
};

export type N4Signal = {
  /** Index of the bar whose open is the entry (the bar after the signal bar). */
  i: number;
  side: Side;
  /** The signal bar's close, the reference for the target. */
  ref: number;
  stop_loss: number;
  take_profit: number;
  signal_time: string;
};

export type N4Trade = {
  day: string;
  side: Side;
  signal_time: string;
  fill_time: string;
  exit_time: string;
  entry: number;
  stop_loss: number;
  take_profit: number;
  exit: number;
  /** TIME = the 24-bar holding limit; END = still open, marked to the last close. */
  reason: "SL" | "TP" | "EOD" | "TIME" | "END";
  r: number;
};

const M15_MS = 15 * 60_000;

/** pandas `ewm(alpha, adjust=False)`: seeded with the first value. */
function ewm(values: readonly number[], alpha: number): number[] {
  const out: number[] = [];
  let prev = Number.NaN;
  for (const v of values) {
    prev = Number.isNaN(prev) ? v : alpha * v + (1 - alpha) * prev;
    out.push(prev);
  }
  return out;
}

export function rsiOf(closes: readonly number[], period: number): number[] {
  const out: number[] = [Number.NaN];
  if (closes.length < 2) return closes.map(() => Number.NaN);
  const diffs = closes.slice(1).map((c, k) => c - (closes[k] as number));
  const up = ewm(
    diffs.map((d) => Math.max(d, 0)),
    1 / period,
  );
  const dn = ewm(
    diffs.map((d) => Math.max(-d, 0)),
    1 / period,
  );
  for (let k = 0; k < diffs.length; k++) {
    const u = up[k] as number;
    const d = dn[k] as number;
    out.push(d === 0 ? (u === 0 ? Number.NaN : 100) : 100 - 100 / (1 + u / d));
  }
  return out;
}

export function atrOf(bars: readonly SessionBar[], period = 14): number[] {
  const tr = bars.map((bar, k) => {
    const prev = k > 0 ? (bars[k - 1] as SessionBar).close : null;
    return prev === null
      ? bar.high - bar.low
      : Math.max(bar.high - bar.low, Math.abs(bar.high - prev), Math.abs(bar.low - prev));
  });
  return ewm(tr, 1 / period);
}

/**
 * The M15 trend each M5 bar may use: the last M15 bar that had CLOSED by the M5 bar's open
 * (start + 15 minutes <= the M5 bar's time), so nothing is read ahead.
 */
export function m15TrendOn(bars: readonly SessionBar[]): Array<1 | -1 | 0> {
  const groups: Array<{ start: number; close: number }> = [];
  for (const bar of bars) {
    const start = Math.floor(Date.parse(bar.time) / M15_MS) * M15_MS;
    const last = groups.at(-1);
    if (last && last.start === start) last.close = bar.close;
    else groups.push({ start, close: bar.close });
  }
  const closes = groups.map((g) => g.close);
  const e20 = ewm(closes, 2 / 21);
  const e50 = ewm(closes, 2 / 51);
  const trend = groups.map((_, k): 1 | -1 | 0 => {
    const c = closes[k] as number;
    const a = e20[k] as number;
    const b = e50[k] as number;
    return a > b && c > a ? 1 : a < b && c < a ? -1 : 0;
  });
  const out: Array<1 | -1 | 0> = [];
  let g = -1;
  for (const bar of bars) {
    const t = Date.parse(bar.time);
    while (g + 1 < groups.length && (groups[g + 1] as { start: number }).start + M15_MS <= t) g++;
    out.push(g >= 0 ? (trend[g] as 1 | -1 | 0) : 0);
  }
  return out;
}

/** Every N4 signal on the bars (closed bars only: leave the forming bar out before calling). */
export function n4Signals(bars: readonly SessionBar[], threshold = N4.threshold): N4Signal[] {
  const trend = m15TrendOn(bars);
  const rsi = rsiOf(
    bars.map((b) => b.close),
    N4.rsiPeriod,
  );
  const atr = atrOf(bars);
  const out: N4Signal[] = [];
  for (let i = N4.warmup; i < bars.length; i++) {
    const d = trend[i] as number;
    const bar = bars[i] as SessionBar;
    const hour = serverHour(bar.time);
    if (d === 0 || hour < N4.fromHour || hour >= N4.toHour) continue;
    const r0 = rsi[i - 1] as number;
    const r1 = rsi[i] as number;
    const window = bars.slice(i - N4.lookback + 1, i + 1);
    const a = atr[i] as number;
    if (d > 0 && r0 < threshold && threshold <= r1) {
      const sl = Math.min(...window.map((b) => b.low)) - N4.atrBuffer * a;
      out.push({
        i: i + 1,
        side: "buy",
        ref: bar.close,
        stop_loss: sl,
        take_profit: bar.close + N4.rr * (bar.close - sl),
        signal_time: bar.time,
      });
    }
    if (d < 0 && r0 > 100 - threshold && 100 - threshold >= r1) {
      const sl = Math.max(...window.map((b) => b.high)) + N4.atrBuffer * a;
      out.push({
        i: i + 1,
        side: "sell",
        ref: bar.close,
        stop_loss: sl,
        take_profit: bar.close - N4.rr * (sl - bar.close),
        signal_time: bar.time,
      });
    }
  }
  return out;
}

/**
 * Trade the signals one at a time, as the research engine does: bars are BID (a buy fills at the ask and
 * exits at the bid); on the fill bar only the stop counts; a bar touching stop and target is a loss; at
 * most `maxPerDay` fills a day. A signal whose entry bar has not come yet is left out (see `pendingOf`).
 */
export function followN4(
  bars: readonly SessionBar[],
  signals: readonly N4Signal[],
  costs: SessionCosts,
): N4Trade[] {
  const spr = (bar: SessionBar) => (bar.spread ?? 0) * costs.point + costs.extraSpread;
  const trades: N4Trade[] = [];
  const perDay = new Map<string, number>();
  let busyUntil = -1;
  const n = bars.length;
  for (const s of signals) {
    if (s.i >= n || s.i <= busyUntil) continue;
    const fillBar = bars[s.i] as SessionBar;
    const dir = s.side === "buy" ? 1 : -1;
    const entry = dir > 0 ? fillBar.open + spr(fillBar) : fillBar.open;
    const risk = (entry - s.stop_loss) * dir;
    if (risk <= 0 || (s.take_profit - entry) * dir <= 0) continue;
    const fillDay = dayOf(fillBar.time);
    const limit = s.i + N4.holdBars;
    const end = Math.min(n - 1, limit);
    let exit: number | null = null;
    let reason: N4Trade["reason"] = "TIME";
    let j = s.i;
    for (; j <= end; j++) {
      const bar = bars[j] as SessionBar;
      const sp = spr(bar);
      if (dir > 0) {
        if (bar.low <= s.stop_loss) {
          exit = (j > s.i ? Math.min(s.stop_loss, bar.open) : s.stop_loss) - costs.slippage;
          reason = "SL";
          break;
        }
        if (j > s.i && bar.high >= s.take_profit) {
          exit = s.take_profit;
          reason = "TP";
          break;
        }
      } else {
        if (bar.high + sp >= s.stop_loss) {
          exit = (j > s.i ? Math.max(s.stop_loss, bar.open + sp) : s.stop_loss) + costs.slippage;
          reason = "SL";
          break;
        }
        if (j > s.i && bar.low + sp <= s.take_profit) {
          exit = s.take_profit;
          reason = "TP";
          break;
        }
      }
      if (j > s.i && (serverHour(bar.time) >= N4.eod || dayOf(bar.time) !== fillDay)) {
        exit = dir > 0 ? bar.close : bar.close + sp;
        reason = "EOD";
        break;
      }
    }
    if (exit === null) {
      j = end;
      const bar = bars[end] as SessionBar;
      exit = dir > 0 ? bar.close : bar.close + spr(bar);
      reason = end < limit ? "END" : "TIME";
    }
    const count = perDay.get(fillDay) ?? 0;
    busyUntil = j;
    if (count >= N4.maxPerDay) continue;
    perDay.set(fillDay, count + 1);
    trades.push({
      day: fillDay,
      side: s.side,
      signal_time: s.signal_time,
      fill_time: fillBar.time,
      exit_time: (bars[j] as SessionBar).time,
      entry,
      stop_loss: s.stop_loss,
      take_profit: s.take_profit,
      exit,
      reason,
      r: ((exit - entry) * dir - costs.commission) / risk,
    });
  }
  return trades;
}

/** A signal on the last closed bar: the entry is the next bar's open, which has not come yet. */
export function pendingOf(
  bars: readonly SessionBar[],
  signals: readonly N4Signal[],
  trades: readonly N4Trade[],
) {
  const s = signals.at(-1);
  if (!s || s.i !== bars.length) return null;
  const last = trades.at(-1);
  if (last && last.reason === "END") return null; // a position is open: one at a time
  const day = dayOf((bars.at(-1) as SessionBar).time);
  if (trades.filter((t) => t.day === day).length >= N4.maxPerDay) return null;
  return s;
}

/**
 * The live account's lot (the research's min-lot rule): loss per lot = stop distance x contract + 7 USD
 * commission; floor to 0.01; below the 0.01 minimum the trade is vetoed (null).
 */
export function n4Lot(entry: number, stopLoss: number, budget: number, contract = 100, commissionPerLot = 7) {
  const perLot = Math.abs(entry - stopLoss) * contract + commissionPerLot;
  const lot = Math.floor(budget / perLot / 0.01 + 1e-9) * 0.01;
  return lot >= 0.01 - 1e-12
    ? { lot: Number(lot.toFixed(2)), risk: Number((lot * perLot).toFixed(2)) }
    : null;
}
