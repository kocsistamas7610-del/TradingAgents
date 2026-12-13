// SPDX-License-Identifier: Apache-2.0
/**
 * Session range breakout: the range of a fixed window of the trading day, then the first break of it
 * in a later window, with a fixed stop at the other side of the range, a fixed 2R target and a forced
 * close at the end of the day. The rules were chosen before testing and checked on the broker's own
 * bars (see docs/session-breakout.md and research/intraday/); they are hypotheses under observation,
 * not proven edges.
 *
 * Times are the MT5 SERVER clock, which the bridge labels as UTC ("...Z"): IC Markets runs at New York
 * + 7 hours, so London 08:00 = 10:00 and the New York open 09:30 = 16:30 on the bars, Zürich = server - 1.
 *
 * No look-ahead: the daily ATR and trend come from closed days only; the range from closed bars only.
 */
import type { Bar } from "./market-structure.js";

export type Side = "buy" | "sell";
export type SessionBar = Bar & { spread?: number | undefined };

export type SessionRule = {
  id: string;
  symbol: string;
  label: string;
  /** candidate: passed the pre-registered checks (dry-run); observation: failed them, watched only. */
  status: "candidate" | "observation";
  /** Server hours, decimal (16.5 = 16:30). The range is [rangeStart, rangeEnd), the entry window [rangeEnd, tradeEnd). */
  rangeStart: number;
  rangeEnd: number;
  tradeEnd: number;
  /** Server hour of the forced close. */
  eod: number;
  /** Only the side of the daily trend: the last closed day's close against its EMA. */
  trendFilter: boolean;
  trendEma: number;
  rr: number;
  /** The range height in daily ATR14s: a wider range is skipped (the stop would be too wide), a narrower one is noise. */
  maxRangeAtr: number;
  minRangeAtr: number;
};

export const SESSION_RULES: Record<string, SessionRule> = {
  BTC_A4: {
    id: "BTC_A4",
    symbol: "BTCUSD",
    label: "BTC: London-range (09:00–15:30 Zürich) kitörése a NY-szekcióban",
    status: "candidate",
    rangeStart: 10,
    rangeEnd: 16.5,
    tradeEnd: 20,
    eod: 22,
    trendFilter: false,
    trendEma: 20,
    rr: 2,
    maxRangeAtr: 1,
    minRangeAtr: 0.05,
  },
  XAU_A3T: {
    id: "XAU_A3T",
    symbol: "XAUUSD",
    label: "Arany: NY nyitás első órájának (15:30–16:30 Zürich) kitörése a napi trend irányába",
    status: "observation",
    rangeStart: 16.5,
    rangeEnd: 17.5,
    tradeEnd: 21,
    eod: 22,
    trendFilter: true,
    trendEma: 20,
    rr: 2,
    maxRangeAtr: 1,
    minRangeAtr: 0.05,
  },
};

/** What a rule's status means, in one line. */
export function statusLine(rule: SessionRule): string {
  return rule.status === "candidate"
    ? "DRY-RUN JELÖLT – a független backteszten határesetben átment, élesben NEM VALIDÁLT"
    : "MEGFIGYELÉS – a független backteszten ELBUKOTT (PF 1,22, DD 15R): ne kereskedj vele, csak figyeljük";
}

export function ruleFor(symbol: string, id?: string): SessionRule | null {
  if (id) return SESSION_RULES[id.toUpperCase()] ?? null;
  return Object.values(SESSION_RULES).find((rule) => rule.symbol === symbol.toUpperCase()) ?? null;
}

/** The server hour of a bar, decimal. */
export function serverHour(time: string): number {
  const d = new Date(time);
  return d.getUTCHours() + d.getUTCMinutes() / 60;
}

export const dayOf = (time: string) => time.slice(0, 10);

export function fmtHour(hour: number, shift = 0): string {
  const h = (((Math.floor(hour) + shift) % 24) + 24) % 24;
  const m = Math.round((hour - Math.floor(hour)) * 60);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export type DayContext = { atr: number | null; trend: 1 | -1 | 0 };

/**
 * For every server day in the bars, the daily ATR14 (Wilder) and the trend (close vs EMA) as of the
 * PREVIOUS closed day.
 */
export function dailyContext(bars: readonly SessionBar[], emaPeriod = 20): Map<string, DayContext> {
  const days: { day: string; high: number; low: number; close: number }[] = [];
  for (const bar of bars) {
    const day = dayOf(bar.time);
    const last = days.at(-1);
    if (last && last.day === day) {
      last.high = Math.max(last.high, bar.high);
      last.low = Math.min(last.low, bar.low);
      last.close = bar.close;
    } else days.push({ day, high: bar.high, low: bar.low, close: bar.close });
  }
  const out = new Map<string, DayContext>();
  let atr: number | null = null;
  let ema: number | null = null;
  const k = 2 / (emaPeriod + 1);
  let prevClose: number | null = null;
  let prev: DayContext = { atr: null, trend: 0 };
  for (const d of days) {
    out.set(d.day, prev);
    const tr =
      prevClose === null
        ? d.high - d.low
        : Math.max(d.high - d.low, Math.abs(d.high - prevClose), Math.abs(d.low - prevClose));
    atr = atr === null ? tr : atr + (tr - atr) / 14;
    ema = ema === null ? d.close : ema + k * (d.close - ema);
    prevClose = d.close;
    prev = { atr, trend: d.close > ema ? 1 : -1 };
  }
  return out;
}

export type Bracket = { side: Side; entry: number; stop_loss: number; take_profit: number; rr: number };

export type DayPlan = {
  day: string;
  range: { high: number; low: number; bars: number } | null;
  atr: number | null;
  trend: 1 | -1 | 0;
  /** The stop orders the rule would place for the day (both sides, or the trend side). */
  orders: Bracket[];
  skip: string | null;
  /** Index of the first bar of the entry window. */
  windowStart: number | null;
  windowEnd: number | null;
};

/** The day's range and orders from the bars of that day. `upTo` limits to bars known so far (live use). */
export function planDay(
  bars: readonly SessionBar[],
  rule: SessionRule,
  day: string,
  ctx: Map<string, DayContext>,
  upTo = bars.length - 1,
): DayPlan {
  const { atr, trend } = ctx.get(day) ?? { atr: null, trend: 0 as const };
  const plan: DayPlan = {
    day,
    range: null,
    atr,
    trend,
    orders: [],
    skip: null,
    windowStart: null,
    windowEnd: null,
  };
  let high = Number.NEGATIVE_INFINITY;
  let low = Number.POSITIVE_INFINITY;
  let count = 0;
  let rangeDone = false;
  for (let i = 0; i <= upTo; i++) {
    const bar = bars[i] as SessionBar;
    if (dayOf(bar.time) !== day) continue;
    const h = serverHour(bar.time);
    if (h >= rule.rangeStart && h < rule.rangeEnd) {
      high = Math.max(high, bar.high);
      low = Math.min(low, bar.low);
      count += 1;
    } else if (h >= rule.rangeEnd && h < rule.tradeEnd) {
      rangeDone = true;
      if (plan.windowStart === null) plan.windowStart = i;
      plan.windowEnd = i;
    } else if (h >= rule.tradeEnd) rangeDone = true;
  }
  if (count < 1) {
    plan.skip = "nincs bar a range idősávjában";
    return plan;
  }
  plan.range = { high, low, bars: count };
  if (!rangeDone) {
    plan.skip = `a range még alakul (${fmtHour(rule.rangeEnd, -1)} Zürichig)`;
    return plan;
  }
  if (atr === null || !Number.isFinite(atr)) {
    plan.skip = "nincs napi ATR (kevés előzmény)";
    return plan;
  }
  const height = high - low;
  if (height > rule.maxRangeAtr * atr) {
    plan.skip = `a range túl széles: ${height.toFixed(2)} > ${rule.maxRangeAtr} × napi ATR (${atr.toFixed(2)}) – túl nagy stop`;
    return plan;
  }
  if (height < rule.minRangeAtr * atr) {
    plan.skip = `a range túl szűk: ${height.toFixed(2)} < ${rule.minRangeAtr} × napi ATR`;
    return plan;
  }
  for (const side of ["buy", "sell"] as const) {
    const dir = side === "buy" ? 1 : -1;
    if (rule.trendFilter && trend !== dir) continue;
    const entry = side === "buy" ? high : low;
    const stop = side === "buy" ? low : high;
    const risk = Math.abs(entry - stop);
    plan.orders.push({
      side,
      entry,
      stop_loss: stop,
      take_profit: entry + dir * rule.rr * risk,
      rr: rule.rr,
    });
  }
  if (!plan.orders.length) plan.skip = "a napi trend nem egyértelmű";
  return plan;
}

export type SessionCosts = {
  /** Size of one point, to read a bar's spread (MT5 gives it in points). */
  point: number;
  /** Extra spread in price on top of the bar's own (MT5 stores the bar's smallest spread). */
  extraSpread: number;
  /** Round-turn commission in price units per unit of the contract (IC Raw XAUUSD: 7 USD / 100 oz = 0.07). */
  commission: number;
  /** Slippage in price on a stop fill or a stop loss. */
  slippage: number;
};

export type SessionTrade = {
  day: string;
  side: Side;
  fill_time: string;
  exit_time: string;
  entry: number;
  stop_loss: number;
  take_profit: number;
  exit: number;
  reason: "SL" | "TP" | "EOD" | "END";
  r: number;
};

/**
 * Follow one day: the first side to break is the trade (a bar breaking both sides is skipped, the order
 * of the two touches is unknown). Bars are BID: a buy fills at the ask and exits at the bid, a sell the
 * other way. Conservative: on the fill bar only the stop counts; a bar touching stop and target is a loss.
 */
export function followDay(
  bars: readonly SessionBar[],
  rule: SessionRule,
  plan: DayPlan,
  costs: SessionCosts,
  upTo = bars.length - 1,
): SessionTrade | null {
  if (plan.skip || plan.windowStart === null || plan.windowEnd === null || !plan.range) return null;
  const { high, low } = plan.range;
  const end = Math.min(plan.windowEnd, upTo);
  let first: Side | null = null;
  for (let i = plan.windowStart; i <= end; i++) {
    const bar = bars[i] as SessionBar;
    const up = bar.high >= high;
    const down = bar.low <= low;
    if (up && down) return null;
    if (up || down) {
      first = up ? "buy" : "sell";
      break;
    }
  }
  if (!first) return null;
  const order = plan.orders.find((one) => one.side === first);
  if (!order) return null;
  const spr = (bar: SessionBar) => (bar.spread ?? 0) * costs.point + costs.extraSpread;
  const dir = first === "buy" ? 1 : -1;
  // The fill: the stop order rests from the window's start (a buy stop fills at the ask, which can touch it
  // a bar before the bid does).
  let fill = -1;
  let entry = 0;
  for (let i = plan.windowStart; i <= end; i++) {
    const bar = bars[i] as SessionBar;
    if (dir > 0 && bar.high + spr(bar) >= order.entry) {
      entry = Math.max(order.entry, bar.open + spr(bar)) + costs.slippage;
      fill = i;
      break;
    }
    if (dir < 0 && bar.low <= order.entry) {
      entry = Math.min(order.entry, bar.open) - costs.slippage;
      fill = i;
      break;
    }
  }
  if (fill < 0) return null;
  const risk = (entry - order.stop_loss) * dir;
  if (risk <= 0 || (order.take_profit - entry) * dir <= 0) return null;
  const fillDay = dayOf((bars[fill] as SessionBar).time);
  let exit: number | null = null;
  let reason: SessionTrade["reason"] = "END";
  let j = fill;
  for (; j <= upTo; j++) {
    const bar = bars[j] as SessionBar;
    const s = spr(bar);
    if (dir > 0) {
      if (bar.low <= order.stop_loss) {
        exit = (j > fill ? Math.min(order.stop_loss, bar.open) : order.stop_loss) - costs.slippage;
        reason = "SL";
        break;
      }
      if (j > fill && bar.high >= order.take_profit) {
        exit = order.take_profit;
        reason = "TP";
        break;
      }
    } else {
      if (bar.high + s >= order.stop_loss) {
        exit = (j > fill ? Math.max(order.stop_loss, bar.open + s) : order.stop_loss) + costs.slippage;
        reason = "SL";
        break;
      }
      if (j > fill && bar.low + s <= order.take_profit) {
        exit = order.take_profit;
        reason = "TP";
        break;
      }
    }
    if (j > fill && (serverHour(bar.time) >= rule.eod || dayOf(bar.time) !== fillDay)) {
      exit = dir > 0 ? bar.close : bar.close + s;
      reason = "EOD";
      break;
    }
  }
  if (exit === null) {
    // Still open at the last known bar: marked to the last close.
    j = Math.min(j, upTo);
    const bar = bars[j] as SessionBar;
    exit = dir > 0 ? bar.close : bar.close + spr(bar);
    reason = "END";
  }
  const pnl = (exit - entry) * dir - costs.commission;
  return {
    day: plan.day,
    side: first,
    fill_time: (bars[fill] as SessionBar).time,
    exit_time: (bars[j] as SessionBar).time,
    entry,
    stop_loss: order.stop_loss,
    take_profit: order.take_profit,
    exit,
    reason,
    r: pnl / risk,
  };
}

export type SessionStats = {
  trades: number;
  win_rate: number | null;
  expectancy_r: number | null;
  total_r: number;
  profit_factor: number | null;
  max_drawdown_r: number;
  t_stat: number | null;
};

export function sessionStats(trades: readonly SessionTrade[]): SessionStats {
  const r = trades.map((one) => one.r);
  const n = r.length;
  if (!n)
    return {
      trades: 0,
      win_rate: null,
      expectancy_r: null,
      total_r: 0,
      profit_factor: null,
      max_drawdown_r: 0,
      t_stat: null,
    };
  const total = r.reduce((a, b) => a + b, 0);
  const mean = total / n;
  const gp = r.filter((x) => x > 0).reduce((a, b) => a + b, 0);
  const gl = -r.filter((x) => x < 0).reduce((a, b) => a + b, 0);
  let eq = 0;
  let peak = 0;
  let dd = 0;
  for (const x of r) {
    eq += x;
    peak = Math.max(peak, eq);
    dd = Math.max(dd, peak - eq);
  }
  const sd = n > 2 ? Math.sqrt(r.reduce((a, x) => a + (x - mean) ** 2, 0) / (n - 1)) : 0;
  const round = (x: number, d = 3) => Number(x.toFixed(d));
  return {
    trades: n,
    win_rate: round(r.filter((x) => x > 0).length / n),
    expectancy_r: round(mean),
    total_r: round(total, 1),
    profit_factor: gl > 0 ? round(gp / gl, 2) : null,
    max_drawdown_r: round(dd, 1),
    t_stat: sd > 0 ? round(mean / (sd / Math.sqrt(n)), 2) : null,
  };
}

export type SessionBacktest = {
  rule: SessionRule;
  from: string | null;
  to: string | null;
  split: string | null;
  trades: SessionTrade[];
  all: SessionStats;
  in_sample: SessionStats;
  out_of_sample: SessionStats;
  by_year: { year: string; trades: number; total_r: number }[];
  by_side: Record<Side, SessionStats>;
  exits: Record<string, number>;
};

/** Every day of the bars, one trade at most a day. `split` is the share of bars before the out-of-sample part. */
export function backtestSession(
  bars: readonly SessionBar[],
  rule: SessionRule,
  costs: SessionCosts,
  split = 0.6,
): SessionBacktest {
  const ctx = dailyContext(bars, rule.trendEma);
  const trades: SessionTrade[] = [];
  for (const day of ctx.keys()) {
    const plan = planDay(bars, rule, day, ctx);
    const trade = followDay(bars, rule, plan, costs);
    if (trade) trades.push(trade);
  }
  const splitTime = bars.length ? (bars[Math.floor(bars.length * split)] as SessionBar).time : null;
  const years = new Map<string, { trades: number; total_r: number }>();
  const exits: Record<string, number> = {};
  for (const t of trades) {
    const y = years.get(t.day.slice(0, 4)) ?? { trades: 0, total_r: 0 };
    y.trades += 1;
    y.total_r += t.r;
    years.set(t.day.slice(0, 4), y);
    exits[t.reason] = (exits[t.reason] ?? 0) + 1;
  }
  return {
    rule,
    from: bars[0]?.time ?? null,
    to: bars.at(-1)?.time ?? null,
    split: splitTime,
    trades,
    all: sessionStats(trades),
    in_sample: sessionStats(trades.filter((t) => splitTime === null || t.fill_time < splitTime)),
    out_of_sample: sessionStats(trades.filter((t) => splitTime !== null && t.fill_time >= splitTime)),
    by_year: [...years].map(([year, v]) => ({
      year,
      trades: v.trades,
      total_r: Number(v.total_r.toFixed(1)),
    })),
    by_side: {
      buy: sessionStats(trades.filter((t) => t.side === "buy")),
      sell: sessionStats(trades.filter((t) => t.side === "sell")),
    },
    exits,
  };
}

export const DEFAULT_SESSION_COSTS: Record<string, SessionCosts> = {
  XAUUSD: { point: 0.01, extraSpread: 0.15, commission: 0.07, slippage: 0.05 },
  BTCUSD: { point: 0.01, extraSpread: 0, commission: 0, slippage: 5 },
};
