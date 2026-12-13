// SPDX-License-Identifier: Apache-2.0
/**
 * A walk-forward backtest of the SMC rules on one symbol's bars, to judge the rules before weeks of demo.
 *
 * Every setup is found by `scanSmc` from the bars up to its own (no look-ahead) and followed by
 * `followSetup` (conservative fills: a bar touching stop and target is a loss). The account rules hold
 * as on the demo: one trade or pending order at a time on the symbol (no grid), at most
 * `maxTradesPerDay` fills a day, and the day stops after `dailyLossR` R lost. Costs (spread and
 * commission) are taken off every trade in R. Results are in R; at 0.5% risk a trade's R is 0.5% of
 * the account.
 */
import type { Bar } from "./market-structure.js";
import { DEFAULT_SMC, followSetup, type HtfTrend, type SmcParams, type SmcSetup, scanSmc } from "./smc.js";

export type BacktestCosts = {
  /** The spread in price, when the bars carry none. */
  spread: number;
  /** The size of one point, to read a bar's own spread (MT5 gives it in points). */
  point: number;
  /** Round-turn commission per lot in the account currency, and the units in a lot (XAUUSD: 100). */
  commissionPerLot: number;
  contractSize: number;
};

export type BacktestOptions = {
  params?: SmcParams;
  costs: BacktestCosts;
  maxTradesPerDay?: number;
  /** R lost in a day after which the day stops: 4 trades at 0.5% = the -2% daily limit. */
  dailyLossR?: number;
  riskPct?: number;
};

export type BacktestTrade = {
  side: SmcSetup["side"];
  kind: SmcSetup["kind"];
  setup_time: string;
  fill_time: string;
  exit_time: string;
  entry: number;
  stop_loss: number;
  take_profit: number;
  rr: number;
  outcome: "won" | "lost" | "open";
  cost_r: number;
  r: number;
};

export type BacktestStats = {
  trades: number;
  wins: number;
  losses: number;
  win_rate: number | null;
  avg_rr: number | null;
  /** The win rate at which the average R:R breaks even after costs. */
  breakeven_win_rate: number | null;
  total_r: number;
  expectancy_r: number | null;
  profit_factor: number | null;
  max_drawdown_r: number;
  longest_losing_streak: number;
  avg_cost_r: number | null;
};

export type BacktestResult = {
  from: string | null;
  to: string | null;
  bars: number;
  setups_found: number;
  setups_valid: number;
  rejected_by: Record<string, number>;
  not_filled: {
    missed: number;
    invalidated: number;
    expired: number;
    replaced: number;
    skipped_busy: number;
    skipped_day: number;
  };
  trades: BacktestTrade[];
  stats: BacktestStats;
  by_kind: Record<string, BacktestStats>;
  by_side: Record<string, BacktestStats>;
  by_month: { month: string; trades: number; total_r: number }[];
  /** Total R at the risk per trade, as a percent of the account (not compounded). */
  return_pct: number;
  risk_pct: number;
};

export function backtestSmc(
  bars: readonly Bar[],
  htfTrend: readonly HtfTrend[],
  options: BacktestOptions,
): BacktestResult {
  const params = options.params ?? DEFAULT_SMC;
  const maxPerDay = options.maxTradesPerDay ?? 3;
  const dailyLossR = options.dailyLossR ?? 4;
  const riskPct = options.riskPct ?? 0.5;
  const { setups } = scanSmc(bars, params, (i) => htfTrend[i] ?? "unknown");
  const rejectedBy: Record<string, number> = {};
  for (const setup of setups)
    for (const reason of setup.rejected) {
      const key = reason
        .replace(/[\d.:-]+/g, "#")
        .replace(/\s+/g, " ")
        .trim();
      rejectedBy[key] = (rejectedBy[key] ?? 0) + 1;
    }
  const valid = setups.filter((one) => one.valid);
  const notFilled = { missed: 0, invalidated: 0, expired: 0, replaced: 0, skipped_busy: 0, skipped_day: 0 };
  const trades: BacktestTrade[] = [];
  /** The bar until which the symbol is busy with an open trade. */
  let busyUntil = -1;
  const perDay = new Map<string, { fills: number; r: number }>();
  const dayOf = (index: number) => (bars[index] as Bar).time.slice(0, 10);

  for (let v = 0; v < valid.length; v++) {
    const setup = valid[v] as SmcSetup;
    if (setup.index <= busyUntil) {
      notFilled.skipped_busy += 1;
      continue;
    }
    const day = perDay.get(dayOf(setup.index)) ?? { fills: 0, r: 0 };
    if (day.fills >= maxPerDay || day.r <= -dailyLossR) {
      notFilled.skipped_day += 1;
      continue;
    }
    // A newer valid setup replaces this one if it comes before this one fills (one order at a time).
    const next = valid[v + 1];
    const until = next ? next.index : bars.length - 1;
    const followed = followSetup(bars, setup, params.expiryBars, until);
    if (followed.fill_index === null) {
      if (followed.state === "pending") notFilled.replaced += 1;
      else if (followed.state === "missed") notFilled.missed += 1;
      else if (followed.state === "expired") notFilled.expired += 1;
      else notFilled.invalidated += 1;
      continue;
    }
    // Filled: follow it to the end, whatever comes after.
    const full = followSetup(bars, setup, params.expiryBars);
    const entry = setup.entry as number;
    const sl = setup.stop_loss as number;
    const tp = setup.take_profit as number;
    const risk = Math.abs(entry - sl);
    const fill = full.fill_index as number;
    const spread = barSpread(bars[fill] as Bar & { spread?: number | undefined }, options.costs);
    const commission =
      options.costs.contractSize > 0 ? options.costs.commissionPerLot / options.costs.contractSize : 0;
    const costR = risk > 0 ? (spread + commission) / risk : 0;
    const rr = risk > 0 ? Math.abs(tp - entry) / risk : 0;
    const outcome = full.state === "won" ? "won" : full.state === "lost" ? "lost" : "open";
    if (outcome === "open") {
      busyUntil = bars.length;
      continue; // still open at the end: not counted
    }
    const r = (outcome === "won" ? rr : -1) - costR;
    trades.push({
      side: setup.side,
      kind: setup.kind,
      setup_time: setup.time,
      fill_time: (bars[fill] as Bar).time,
      exit_time: (bars[full.exit_index as number] as Bar).time,
      entry,
      stop_loss: sl,
      take_profit: tp,
      rr: round(rr, 2),
      outcome,
      cost_r: round(costR, 3),
      r: round(r, 3),
    });
    busyUntil = full.exit_index as number;
    const fillDay = perDay.get(dayOf(fill)) ?? { fills: 0, r: 0 };
    fillDay.fills += 1;
    fillDay.r += r;
    perDay.set(dayOf(fill), fillDay);
  }

  const group = (key: (t: BacktestTrade) => string) => {
    const out: Record<string, BacktestStats> = {};
    const keys = [...new Set(trades.map(key))];
    for (const k of keys) out[k] = statsOf(trades.filter((t) => key(t) === k));
    return out;
  };
  const months = new Map<string, { trades: number; total_r: number }>();
  for (const t of trades) {
    const m = t.exit_time.slice(0, 7);
    const one = months.get(m) ?? { trades: 0, total_r: 0 };
    one.trades += 1;
    one.total_r = round(one.total_r + t.r, 3);
    months.set(m, one);
  }
  const stats = statsOf(trades);
  return {
    from: bars[0]?.time ?? null,
    to: bars.at(-1)?.time ?? null,
    bars: bars.length,
    setups_found: setups.length,
    setups_valid: valid.length,
    rejected_by: Object.fromEntries(Object.entries(rejectedBy).sort((a, b) => b[1] - a[1])),
    not_filled: notFilled,
    trades,
    stats,
    by_kind: group((t) => t.kind),
    by_side: group((t) => t.side),
    by_month: [...months.entries()].sort().map(([month, one]) => ({ month, ...one })),
    return_pct: round(stats.total_r * riskPct, 2),
    risk_pct: riskPct,
  };
}

function barSpread(bar: Bar & { spread?: number | undefined }, costs: BacktestCosts): number {
  return bar.spread !== undefined && bar.spread > 0 && costs.point > 0
    ? bar.spread * costs.point
    : costs.spread;
}

export function statsOf(trades: readonly BacktestTrade[]): BacktestStats {
  const wins = trades.filter((t) => t.outcome === "won");
  const losses = trades.filter((t) => t.outcome === "lost");
  const total = trades.reduce((sum, t) => sum + t.r, 0);
  const grossWin = wins.reduce((sum, t) => sum + t.r, 0);
  const grossLoss = -trades.filter((t) => t.r < 0).reduce((sum, t) => sum + t.r, 0);
  let peak = 0;
  let equity = 0;
  let maxDd = 0;
  let streak = 0;
  let longest = 0;
  for (const t of trades) {
    equity += t.r;
    peak = Math.max(peak, equity);
    maxDd = Math.max(maxDd, peak - equity);
    streak = t.outcome === "lost" ? streak + 1 : 0;
    longest = Math.max(longest, streak);
  }
  const avgRr = trades.length ? trades.reduce((sum, t) => sum + t.rr, 0) / trades.length : null;
  const avgCost = trades.length ? trades.reduce((sum, t) => sum + t.cost_r, 0) / trades.length : null;
  // Break-even: p * (rr - c) = (1 - p) * (1 + c)  =>  p = (1 + c) / (rr + 1)
  const breakeven = avgRr !== null && avgCost !== null ? (1 + avgCost) / (avgRr + 1) : null;
  return {
    trades: trades.length,
    wins: wins.length,
    losses: losses.length,
    win_rate: trades.length ? round(wins.length / trades.length, 3) : null,
    avg_rr: avgRr === null ? null : round(avgRr, 2),
    breakeven_win_rate: breakeven === null ? null : round(breakeven, 3),
    total_r: round(total, 2),
    expectancy_r: trades.length ? round(total / trades.length, 3) : null,
    profit_factor: grossLoss > 0 ? round(grossWin / grossLoss, 2) : null,
    max_drawdown_r: round(maxDd, 2),
    longest_losing_streak: longest,
    avg_cost_r: avgCost === null ? null : round(avgCost, 3),
  };
}

function round(value: number, decimals: number): number {
  const f = 10 ** decimals;
  return Math.round(value * f) / f;
}
