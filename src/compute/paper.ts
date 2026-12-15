// SPDX-License-Identifier: Apache-2.0
/**
 * Paper trades: what the dry-run would have traded, as the session follow-up saw it on the broker's bars.
 * They are never mixed with the demo account's real trades: their statistics are kept apart and labelled.
 * One trade is one key (rule and day); the journal appends a line each time its state changes, and the
 * latest line for a key is the trade.
 */
import type { SessionTrade } from "./session-breakout.js";

export type PaperTrade = {
  /** `${rule}:${day}`: one trade a rule a day. */
  key: string;
  rule: string;
  /** The rule's standing when it traded: candidate (dry-run), observation (watched only), or
   * low_confidence (passed only a loosened bar: paper only, never the demo account). */
  rule_status: "candidate" | "observation" | "low_confidence";
  symbol: string;
  day: string;
  side: "buy" | "sell";
  entry: number;
  stop_loss: number;
  take_profit: number;
  /** Server time, as the bars give it. */
  fill_time: string;
  state: "open" | "closed";
  exit: number | null;
  exit_time: string | null;
  /** SL, TP, EOD (forced close), TIME (holding limit) once closed; END while open (marked to the last close). */
  reason: SessionTrade["reason"] | "TIME";
  /** In R, with costs; for an open trade, marked to the last close. */
  r: number;
  risk_pct: number;
  lot: number | null;
  risk_amount: number | null;
  /** The Risk Gate on the triggered order; null when not run (backfill). */
  gate_decision: "BUY" | "SELL" | "NO TRADE" | null;
  gate_violations: string[];
  /** The gate ran after the fill, on a later quote: its decision is for the record only. */
  gate_late: boolean;
  source: "live" | "backfill";
  /** ISO time (UTC) this line was written. */
  recorded_at: string;
};

/** A paper trade from the session follow-up's result. */
export function paperOf(
  trade: SessionTrade,
  rule: { id: string; symbol: string; status: "candidate" | "observation" },
  extra: Pick<
    PaperTrade,
    "risk_pct" | "lot" | "risk_amount" | "gate_decision" | "gate_violations" | "gate_late" | "source"
  >,
  now: Date,
): PaperTrade {
  const open = trade.reason === "END";
  return {
    key: `${rule.id}:${trade.day}`,
    rule: rule.id,
    rule_status: rule.status,
    symbol: rule.symbol,
    day: trade.day,
    side: trade.side,
    entry: round(trade.entry, 5),
    stop_loss: round(trade.stop_loss, 5),
    take_profit: round(trade.take_profit, 5),
    fill_time: trade.fill_time,
    state: open ? "open" : "closed",
    exit: open ? null : round(trade.exit, 5),
    exit_time: open ? null : trade.exit_time,
    reason: trade.reason,
    r: round(trade.r, 3),
    ...extra,
    recorded_at: now.toISOString(),
  };
}

/** The latest line for each key, in fill order. */
export function latestPaper(lines: readonly PaperTrade[]): PaperTrade[] {
  const byKey = new Map<string, PaperTrade>();
  for (const line of lines) byKey.set(line.key, line);
  return [...byKey.values()].sort((a, b) => a.fill_time.localeCompare(b.fill_time));
}

/** Whether a new line says something the last one did not. */
export function paperChanged(before: PaperTrade | undefined, after: PaperTrade): boolean {
  if (!before) return true;
  if (before.state !== after.state) return true;
  return after.state === "closed" && (before.r !== after.r || before.reason !== after.reason);
}

export type PaperPerformance = {
  trades: number;
  open: number;
  wins: number;
  losses: number;
  win_rate_pct: number | null;
  total_r: number;
  avg_r: number | null;
  /** Sum of winning R over the sum of losing R. */
  profit_factor: number | null;
  /** The deepest fall of the cumulative R from its peak. */
  max_drawdown_r: number;
  /** total R at each trade's own risk %, as a share of the account. */
  total_pct: number;
  exits: Record<string, number>;
};

/** The closed paper trades' figures (open ones are counted, not scored). */
export function paperPerformance(trades: readonly PaperTrade[]): PaperPerformance {
  const closed = trades.filter((one) => one.state === "closed");
  const rs = closed.map((one) => one.r);
  const wins = rs.filter((r) => r > 0);
  const losses = rs.filter((r) => r < 0);
  let cum = 0;
  let peak = 0;
  let dd = 0;
  for (const r of rs) {
    cum += r;
    peak = Math.max(peak, cum);
    dd = Math.max(dd, peak - cum);
  }
  const lossSum = -losses.reduce((a, b) => a + b, 0);
  const exits: Record<string, number> = {};
  for (const one of closed) exits[one.reason] = (exits[one.reason] ?? 0) + 1;
  return {
    trades: closed.length,
    open: trades.length - closed.length,
    wins: wins.length,
    losses: losses.length,
    win_rate_pct: closed.length ? round((wins.length / closed.length) * 100, 1) : null,
    total_r: round(cum, 2),
    avg_r: closed.length ? round(cum / closed.length, 3) : null,
    profit_factor: lossSum > 0 ? round(wins.reduce((a, b) => a + b, 0) / lossSum, 2) : null,
    max_drawdown_r: round(dd, 2),
    total_pct: round(
      closed.reduce((total, one) => total + one.r * one.risk_pct, 0),
      2,
    ),
    exits,
  };
}

/** The paper trades for a person, in Hungarian, always labelled as paper. */
export function paperText(trades: readonly PaperTrade[], last = 10): string {
  if (!trades.length) return "### Papír-kötések (dry-run)\nMég nincs papír-kötés a naplóban.";
  const lines = ["### Papír-kötések (dry-run, NEM valódi demó kötés)"];
  const rules = [...new Set(trades.map((one) => one.rule))].sort();
  for (const rule of [...rules, null]) {
    const subset = rule === null ? trades : trades.filter((one) => one.rule === rule);
    if (rule !== null && rules.length < 2) continue;
    const p = paperPerformance(subset);
    const exits = Object.entries(p.exits)
      .map(([reason, count]) => `${reason} ${count}`)
      .join(", ");
    lines.push(
      `**${rule ?? "Összes"}${rule !== null && subset[0]?.rule_status === "observation" ? " (megfigyelés)" : subset[0]?.rule_status === "low_confidence" ? " (ALACSONY BIZALOM)" : ""}:** ${p.trades} lezárt${p.open ? ` + ${p.open} nyitott` : ""}, ${p.wins} nyerő / ${p.losses} vesztes, win rate ${p.win_rate_pct ?? "n/a"}%, összesen ${p.total_r} R (${p.total_pct}% a számlán), átlag ${p.avg_r ?? "n/a"} R, PF ${p.profit_factor ?? "n/a"}, max DD ${p.max_drawdown_r} R${exits ? `; kilépések: ${exits}` : ""}`,
    );
  }
  lines.push("", "Utolsó papír-kötések:");
  for (const one of trades.slice(-last)) {
    const gate =
      one.rule_status === "low_confidence"
        ? "csak papír, gate nélkül"
        : one.gate_decision === null
          ? "gate: nem futott (visszatöltés)"
          : `gate: ${one.gate_decision}${one.gate_late ? " (késői futás, tájékoztató)" : ""}`;
    lines.push(
      `- ${one.day} ${one.symbol} ${one.side.toUpperCase()} @ ${one.entry}, SL ${one.stop_loss}, TP ${one.take_profit}, kitöltés ${one.fill_time.slice(11, 16)} szerveridő → ${one.state === "open" ? `NYITOTT (${one.r} R most)` : `${one.reason} ${one.r} R`}; ${gate}${one.lot !== null ? `, ${one.lot} lot` : ""}`,
    );
  }
  const closed = trades.filter((one) => one.state === "closed").length;
  if (closed < 30)
    lines.push(
      `> ${closed} lezárt papír-kötés: ez még zaj. 30 alatt semmi nem állapítható meg, 100 körül lehet dönteni.`,
    );
  return lines.join("\n");
}

function round(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}
