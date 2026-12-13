// SPDX-License-Identifier: Apache-2.0
/**
 * The trade journal's arithmetic: every Risk Gate run recorded as a signal, closed demo trades from the
 * broker's history matched to the signal they followed, and the performance and discipline figures that
 * say whether there is an edge. No model is involved; the same inputs give the same figures.
 */

/** One Risk Gate run, as it was decided. */
export type SignalRecord = {
  id: string;
  /** ISO time (UTC) the gate ran. */
  time: string;
  tool: "trade_gate" | "demo_order";
  login: number | null;
  server: string | null;
  symbol: string;
  side: "buy" | "sell";
  order_type: "market" | "limit" | "stop";
  decision: "BUY" | "SELL" | "NO TRADE";
  violations: string[];
  entry: number | null;
  stop_loss: number;
  take_profit: number;
  rr: number | null;
  lot: number | null;
  risk_amount: number | null;
  risk_pct: number | null;
  htf_trend: string | null;
  ltf_stretch_atr: number | null;
  /** The end-of-day close the trade had (ISO, UTC), for an intraday strategy. Older lines lack it. */
  close_by?: string | null;
  execution: "dry-run" | "demo" | null;
  /** The broker's answer when an order was sent. */
  ticket: number | null;
};

/** A position opened and fully closed on the demo account, as the broker's history shows it. */
export type ClosedTrade = {
  position_id: number;
  symbol: string;
  side: "buy" | "sell";
  volume: number;
  open_time: string;
  close_time: string;
  entry_price: number;
  exit_price: number;
  /** The stop and target the opening order carried; null when it had none. */
  sl: number | null;
  tp: number | null;
  /** Net result in the account currency: profit, commission, swap and fees. */
  profit: number;
  /** What the stop put at risk when the position opened (price risk, no commission); null without a stop. */
  risk_money: number | null;
  magic: number | null;
  comment: string | null;
};

export type MatchKind =
  /** It followed a BUY or SELL signal on the same symbol and side. */
  | "signal"
  /** The latest signal before it on the symbol was NO TRADE: taken against the gate. */
  | "against_no_trade"
  /** No signal on the symbol in the window before it. */
  | "unmatched";

export type MatchedTrade = ClosedTrade & {
  match: MatchKind;
  signal_id: string | null;
  /** The result in R: net profit over the money the stop risked; null without a stop. */
  r: number | null;
  /** The trade's stop and target are the signal's, within the tolerance. */
  levels_match: boolean | null;
};

export type MatchOptions = {
  /** How long before the open a signal may be, in hours. */
  windowHours: number;
  /** How far the levels may be from the signal's, as a share of the signal's stop distance. */
  levelTolerance: number;
};

export const DEFAULT_MATCH: MatchOptions = { windowHours: 24, levelTolerance: 0.25 };

/**
 * Each trade with the signal it followed: the latest signal on its symbol within the window before it
 * opened. A BUY or SELL of the trade's side is a match; a NO TRADE (or the other side) is a trade taken
 * against the gate.
 */
export function matchTrades(
  trades: readonly ClosedTrade[],
  signals: readonly SignalRecord[],
  options: MatchOptions = DEFAULT_MATCH,
): MatchedTrade[] {
  const sorted = [...signals].sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
  return trades.map((trade) => {
    const opened = Date.parse(trade.open_time);
    const from = opened - options.windowHours * 3_600_000;
    const before = sorted.filter(
      (signal) =>
        signal.symbol.toUpperCase() === trade.symbol.toUpperCase() &&
        Date.parse(signal.time) <= opened &&
        Date.parse(signal.time) >= from,
    );
    const r =
      trade.risk_money !== null && trade.risk_money > 0 ? round(trade.profit / trade.risk_money, 2) : null;
    // A passing signal of the trade's side wins over a later NO TRADE re-check of the same setup.
    const passing = [...before]
      .reverse()
      .find((signal) => signal.decision !== "NO TRADE" && signal.side === trade.side);
    const latest = before.at(-1);
    if (passing) {
      return {
        ...trade,
        match: "signal" as const,
        signal_id: passing.id,
        r,
        levels_match: levelsMatch(trade, passing, options.levelTolerance),
      };
    }
    if (latest) {
      return { ...trade, match: "against_no_trade" as const, signal_id: latest.id, r, levels_match: null };
    }
    return { ...trade, match: "unmatched" as const, signal_id: null, r, levels_match: null };
  });
}

function levelsMatch(trade: ClosedTrade, signal: SignalRecord, tolerance: number): boolean {
  if (trade.sl === null || trade.tp === null || signal.entry === null) return false;
  const distance = Math.abs(signal.entry - signal.stop_loss);
  const room = distance * tolerance;
  return Math.abs(trade.sl - signal.stop_loss) <= room && Math.abs(trade.tp - signal.take_profit) <= room;
}

export type Performance = {
  trades: number;
  wins: number;
  losses: number;
  win_rate_pct: number | null;
  net: number;
  gross_profit: number;
  gross_loss: number;
  /** Gross profit over gross loss; null with no losing trade. */
  profit_factor: number | null;
  /** Trades with a stop, whose R is known. */
  trades_with_r: number;
  avg_r: number | null;
  avg_win_r: number | null;
  avg_loss_r: number | null;
  /** Expected result per trade: in R (the average R) and in money. */
  expectancy_r: number | null;
  expectancy_money: number | null;
  /** The deepest fall of the closed-trade equity curve from its peak. */
  max_drawdown: number;
  max_drawdown_pct: number | null;
};

export type Discipline = {
  /** Trades that followed a passing signal, and those whose stop and target were the signal's. */
  followed_signal: number;
  levels_as_signal: number;
  against_no_trade: number;
  unmatched: number;
  without_stop: number;
};

export type SignalSummary = {
  total: number;
  buy: number;
  sell: number;
  no_trade: number;
  /** The rules that failed most, with how often. */
  top_violations: { rule: string; count: number }[];
};

export type JournalStats = {
  from: string | null;
  through: string | null;
  start_balance: number;
  overall: Performance;
  by_symbol: Record<string, Performance>;
  /** The performance of the trades that followed a passing signal only: the system's own record. */
  signal_trades: Performance;
  discipline: Discipline;
  signals: SignalSummary;
  /** What the sample can and cannot say. */
  notes: string[];
};

/** The performance of trades in close order, from a starting balance. */
export function performanceOf(trades: readonly MatchedTrade[], startBalance: number): Performance {
  const ordered = [...trades].sort((a, b) => Date.parse(a.close_time) - Date.parse(b.close_time));
  const wins = ordered.filter((trade) => trade.profit > 0);
  const losses = ordered.filter((trade) => trade.profit < 0);
  const grossProfit = sum(wins.map((trade) => trade.profit));
  const grossLoss = -sum(losses.map((trade) => trade.profit));
  const withR = ordered.filter((trade) => trade.r !== null);
  const rs = withR.map((trade) => trade.r as number);
  let equity = startBalance;
  let peak = startBalance;
  let maxDd = 0;
  let maxDdPct = 0;
  for (const trade of ordered) {
    equity += trade.profit;
    peak = Math.max(peak, equity);
    const dd = peak - equity;
    if (dd > maxDd) maxDd = dd;
    if (peak > 0) maxDdPct = Math.max(maxDdPct, (dd / peak) * 100);
  }
  const net = grossProfit - grossLoss;
  return {
    trades: ordered.length,
    wins: wins.length,
    losses: losses.length,
    win_rate_pct: ordered.length ? round((wins.length / ordered.length) * 100, 1) : null,
    net: round(net, 2),
    gross_profit: round(grossProfit, 2),
    gross_loss: round(grossLoss, 2),
    profit_factor: grossLoss > 0 ? round(grossProfit / grossLoss, 2) : null,
    trades_with_r: withR.length,
    avg_r: mean(rs),
    avg_win_r: mean(rs.filter((r) => r > 0)),
    avg_loss_r: mean(rs.filter((r) => r < 0)),
    expectancy_r: mean(rs),
    expectancy_money: ordered.length ? round(net / ordered.length, 2) : null,
    max_drawdown: round(maxDd, 2),
    max_drawdown_pct: startBalance > 0 ? round(maxDdPct, 2) : null,
  };
}

/** Every figure the journal gives, for trades and the signals around them. */
export function journalStats(
  matched: readonly MatchedTrade[],
  signals: readonly SignalRecord[],
  startBalance: number,
): JournalStats {
  const symbols = [...new Set(matched.map((trade) => trade.symbol.toUpperCase()))].sort();
  const bySymbol: Record<string, Performance> = {};
  for (const symbol of symbols) {
    bySymbol[symbol] = performanceOf(
      matched.filter((trade) => trade.symbol.toUpperCase() === symbol),
      startBalance,
    );
  }
  const followed = matched.filter((trade) => trade.match === "signal");
  const counts = new Map<string, number>();
  for (const signal of signals) {
    for (const violation of signal.violations) {
      const rule = violation.split(": ")[0] ?? violation;
      counts.set(rule, (counts.get(rule) ?? 0) + 1);
    }
  }
  const times = matched.map((trade) => trade.close_time).sort();
  const notes: string[] = [];
  if (matched.length < 30) {
    notes.push(
      `${matched.length} lezárt kötés: ez statisztikailag zaj. 30 alatt semmilyen következtetés nem vonható le, 50–100 kötés kell az edge megítéléséhez.`,
    );
  }
  const withoutR = matched.filter((trade) => trade.r === null).length;
  if (withoutR)
    notes.push(`${withoutR} kötésnek nem volt SL-je: ezeknek nincs R értéke, és szabályszegések.`);
  return {
    from: times[0] ?? null,
    through: times.at(-1) ?? null,
    start_balance: round(startBalance, 2),
    overall: performanceOf(matched, startBalance),
    by_symbol: bySymbol,
    signal_trades: performanceOf(followed, startBalance),
    discipline: {
      followed_signal: followed.length,
      levels_as_signal: followed.filter((trade) => trade.levels_match).length,
      against_no_trade: matched.filter((trade) => trade.match === "against_no_trade").length,
      unmatched: matched.filter((trade) => trade.match === "unmatched").length,
      without_stop: matched.filter((trade) => trade.sl === null).length,
    },
    signals: {
      total: signals.length,
      buy: signals.filter((signal) => signal.decision === "BUY").length,
      sell: signals.filter((signal) => signal.decision === "SELL").length,
      no_trade: signals.filter((signal) => signal.decision === "NO TRADE").length,
      top_violations: [...counts.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([rule, count]) => ({ rule, count })),
    },
    notes,
  };
}

/** The stats as text for a person, in Hungarian. */
export function statsText(stats: JournalStats, currency: string): string {
  const line = (label: string, perf: Performance) => {
    const value = (v: number | null, suffix = "") => (v === null ? "n/a" : `${v}${suffix}`);
    return [
      `**${label}:** ${perf.trades} kötés (${perf.wins} nyerő / ${perf.losses} vesztes), win rate ${value(perf.win_rate_pct, "%")}`,
      `  átlag R ${value(perf.avg_r)} (nyerők ${value(perf.avg_win_r)}, vesztesek ${value(perf.avg_loss_r)}; ${perf.trades_with_r} kötésnél ismert), expectancy ${value(perf.expectancy_r, " R")} = ${value(perf.expectancy_money, ` ${currency}`)}/kötés`,
      `  profit factor ${value(perf.profit_factor)}, nettó ${perf.net} ${currency}, max DD ${perf.max_drawdown} ${currency} (${value(perf.max_drawdown_pct, "%")})`,
    ].join("\n");
  };
  const d = stats.discipline;
  const s = stats.signals;
  return [
    `### Kereskedési napló ${stats.from?.slice(0, 10) ?? "–"} – ${stats.through?.slice(0, 10) ?? "–"} (kezdő egyenleg ${stats.start_balance} ${currency})`,
    line("Összes", stats.overall),
    line("Csak a jelzést követő kötések", stats.signal_trades),
    ...Object.entries(stats.by_symbol).map(([symbol, perf]) => line(symbol, perf)),
    `**Fegyelem:** ${d.followed_signal} kötés követett átment jelzést (${d.levels_as_signal}-nál a jelzés SL/TP-jével), ${d.against_no_trade} NO TRADE ellenére, ${d.unmatched} jelzés nélkül, ${d.without_stop} SL nélkül`,
    `**Jelzések:** ${s.total} gate futás: ${s.buy} BUY, ${s.sell} SELL, ${s.no_trade} NO TRADE${s.top_violations.length ? `; leggyakoribb NO TRADE okok: ${s.top_violations.map((v) => `${v.rule} (${v.count})`).join(", ")}` : ""}`,
    ...stats.notes.map((note) => `> ${note}`),
  ].join("\n");
}

/** The matched trades as CSV, one row a trade. */
export function tradesCsv(trades: readonly MatchedTrade[]): string {
  const columns = [
    "position_id",
    "symbol",
    "side",
    "volume",
    "open_time",
    "close_time",
    "entry_price",
    "exit_price",
    "sl",
    "tp",
    "profit",
    "risk_money",
    "r",
    "match",
    "signal_id",
    "levels_match",
  ] as const;
  const cell = (value: unknown) => {
    const text = value === null || value === undefined ? "" : String(value);
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return [
    columns.join(","),
    ...trades.map((trade) => columns.map((column) => cell(trade[column])).join(",")),
  ].join("\n");
}

function sum(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

function mean(values: readonly number[]): number | null {
  return values.length ? round(sum(values) / values.length, 2) : null;
}

function round(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}
