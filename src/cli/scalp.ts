// SPDX-License-Identifier: Apache-2.0
/**
 * XAU_N4 gold scalp, PAPER ONLY ("ALACSONY BIZALOM"): reads the broker's M5 bars, finds today's N4
 * signals, follows them as the research engine does, and writes each filled trade to the paper journal
 * (paper.jsonl). It never sends an order and never runs the Risk Gate: the rule passed only a loosened bar,
 * so this is its out-of-sample test on paper.
 *
 *   node dist/cli/scalp.js XAUUSD                         every 5 minutes, 09:00–21:10 Zürich, Mon–Fri
 *   node dist/cli/scalp.js XAUUSD --since 2026-12-10      backfill the paper journal from the bars
 *
 * Exit code: 0 when the last closed bar gave a NEW signal (worth a notification), 3 otherwise, 1 for a
 * failure, 2 for usage.
 */
import { parseArgs } from "node:util";
import type { PaperTrade } from "../compute/paper.js";
import { followN4, N4, type N4Trade, n4Lot, n4Signals, pendingOf } from "../compute/scalp-n4.js";
import { DEFAULT_SESSION_COSTS, dayOf, fmtHour, type SessionBar } from "../compute/session-breakout.js";
import { brokerFromEnv, paperPath } from "../config/broker.js";
import { PaperJournal } from "../store/paper-journal.js";

const USAGE = "usage: scalp XAUUSD [--since YYYY-MM-DD] [--risk 0.4] [--balance 5000]";
const zh = (time: string) => `${fmtHour(Number(time.slice(11, 13)) + Number(time.slice(14, 16)) / 60, -1)}`;

async function main(): Promise<number> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      since: { type: "string" },
      risk: { type: "string", default: "0.4" },
      balance: { type: "string", default: "5000" },
    },
  });
  const risk = Number(values.risk);
  const balance = Number(values.balance);
  if (
    positionals[0]?.toUpperCase() !== N4.symbol ||
    !(risk > 0 && risk <= 1) ||
    !(balance > 0) ||
    (values.since !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(values.since))
  ) {
    console.error(USAGE);
    return 2;
  }
  const budget = (balance * risk) / 100;
  const settings = brokerFromEnv(process.env);
  const paper = settings.paper ?? new PaperJournal(paperPath(process.env));
  const answer = await settings.bridge.bars(N4.symbol, "M5", 3000, AbortSignal.timeout(60_000));
  // The broker's last bar is still forming: only closed bars count.
  const bars = answer.bars.slice(0, -1) as SessionBar[];
  const last = bars.at(-1);
  if (!last || bars.length < 1000) {
    console.log(`### XAU_N4: kevés M5 bar (${bars.length}), min. 1000 kell az M15 trendhez`);
    return 3;
  }
  const today = dayOf(last.time);
  const from = values.since ?? today;
  const signals = n4Signals(bars);
  const trades = followN4(
    bars,
    signals,
    DEFAULT_SESSION_COSTS.XAUUSD as NonNullable<(typeof DEFAULT_SESSION_COSTS)["XAUUSD"]>,
  );
  console.log(`## ${N4.label}`);
  console.log(
    "**ALACSONY BIZALOM – csak papír, demó megbízás nincs.** Lazított mércén ment át 102 változatból; ez az élő OOS teszt.",
  );
  console.log(
    `- Utolsó lezárt M5 bar: ${last.time.slice(0, 16)} szerveridő (${zh(last.time)} Zürich). Ablak 09:00–19:00 Zürich, kényszerzárás 21:00, max ${N4.maxPerDay}/nap.`,
  );
  let written = 0;
  for (const trade of trades.filter((t) => t.day >= from)) {
    const sized = n4Lot(trade.entry, trade.stop_loss, budget);
    if (!sized) {
      console.log(`- ${line(trade)} – min. lot vétó (0,01 lot > ${budget} USD), nem kerül a naplóba`);
      continue;
    }
    const wrote = await paper.save(recordOf(trade, risk, sized, values.since ? "backfill" : "live"));
    if (wrote) written += 1;
    console.log(`- ${line(trade)}, ${sized.lot} lot (${sized.risk} USD)${wrote ? " – rögzítve" : ""}`);
  }
  if (!trades.some((t) => t.day >= from))
    console.log(`- ${from === today ? "Ma" : `${from} óta`} még nem volt N4 kötés.`);
  const pending = pendingOf(bars, signals, trades);
  if (!pending) {
    console.log(`\nÚj jel nincs. (${written} napló-sor írva)`);
    return 3;
  }
  const sized = n4Lot(pending.ref, pending.stop_loss, budget);
  console.log(
    `\n### ÚJ PAPÍR-JEL (ALACSONY BIZALOM): ${pending.side.toUpperCase()} XAUUSD a következő M5 nyitáson (~${pending.ref.toFixed(2)})\n- SL ${pending.stop_loss.toFixed(2)} (${Math.abs(pending.ref - pending.stop_loss).toFixed(2)} USD), TP ${pending.take_profit.toFixed(2)} (2R), max. 2 óra, kényszerzárás 21:00 Zürich\n- Méret: ${sized ? `${sized.lot} lot ≈ ${sized.risk} USD kockázat` : "min. lot vétó – kimarad"}\n- Csak papír: a következő futás rögzíti a naplóban. Demón NEM kötünk.`,
  );
  return sized ? 0 : 3;
}

function line(t: N4Trade): string {
  const state = t.reason === "END" ? `NYITOTT (${t.r.toFixed(2)} R most)` : `${t.reason} ${t.r.toFixed(2)} R`;
  return `${t.day} ${t.side.toUpperCase()} @ ${t.entry.toFixed(2)}, SL ${t.stop_loss.toFixed(2)}, TP ${t.take_profit.toFixed(2)}, kitöltés ${zh(t.fill_time)} Zürich → ${state}`;
}

function recordOf(
  t: N4Trade,
  risk: number,
  sized: { lot: number; risk: number },
  source: "live" | "backfill",
): PaperTrade {
  const open = t.reason === "END";
  const r = (x: number) => Number(x.toFixed(5));
  return {
    key: `${N4.id}:${t.fill_time.slice(0, 16)}`,
    rule: N4.id,
    rule_status: N4.status,
    symbol: N4.symbol,
    day: t.day,
    side: t.side,
    entry: r(t.entry),
    stop_loss: r(t.stop_loss),
    take_profit: r(t.take_profit),
    fill_time: t.fill_time,
    state: open ? "open" : "closed",
    exit: open ? null : r(t.exit),
    exit_time: open ? null : t.exit_time,
    reason: t.reason,
    r: Number(t.r.toFixed(3)),
    risk_pct: risk,
    lot: sized.lot,
    risk_amount: sized.risk,
    gate_decision: null,
    gate_violations: [],
    gate_late: false,
    source,
    recorded_at: new Date().toISOString(),
  };
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  },
);
