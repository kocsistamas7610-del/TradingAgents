// SPDX-License-Identifier: Apache-2.0
/**
 * Today's session-breakout plan on a symbol, from the broker's bars, through the Risk Gate. Dry run:
 * it places nothing (demo_order does not send stop orders yet).
 *
 *   node dist/cli/session.js BTCUSD [--rule BTC_A4] [--risk 0.4] [--json out.json]
 *
 * Run it after the range closes (BTC: 15:35 Zürich, gold: 16:35 Zürich). Run it again later to see
 * what the day did (triggered side, open or closed, R so far).
 * Exit code: 0 when a stop order passed the gate, 3 for NO TRADE, 1 for a failure, 2 for usage.
 */
import { writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import {
  type Bracket,
  DEFAULT_SESSION_COSTS,
  dailyContext,
  dayOf,
  fmtHour,
  followDay,
  planDay,
  ruleFor,
  type SessionRule,
  serverHour,
  statusLine,
} from "../compute/session-breakout.js";
import { brokerFromEnv } from "../config/broker.js";
import { tradeGateTool } from "../tools/broker.js";

const USAGE = "usage: session <SYMBOL> [--rule BTC_A4|XAU_A3T] [--risk 0.4] [--json out.json]";

function payloadOf<P>(answer: { payload: P } | { text: string }): P {
  if ("text" in answer) throw new Error(answer.text);
  return answer.payload;
}

/** Zürich = server - 1 hour (IC Markets runs at New York + 7; Zürich is New York + 6 most of the year). */
const zh = (hour: number) => fmtHour(hour, -1);

async function main(): Promise<number> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      rule: { type: "string" },
      risk: { type: "string", default: "0.4" },
      json: { type: "string" },
    },
  });
  const [symbol] = positionals;
  const rule = symbol ? ruleFor(symbol, values.rule) : null;
  const risk = Number(values.risk);
  if (!symbol || !rule || !(risk > 0 && risk <= 1)) {
    console.error(USAGE);
    return 2;
  }
  const settings = brokerFromEnv(process.env);
  const signal = AbortSignal.timeout(60_000);
  const answer = await settings.bridge.bars(rule.symbol, "M15", 4000, signal);
  const bars = answer.bars;
  const last = bars.at(-1);
  if (!last || bars.length < 2000) {
    console.log(
      `### Döntés: NO TRADE\n- Ok: kevés bar (${bars.length}), a napi ATR-hez és trendhez min. ~20 nap kell`,
    );
    return 3;
  }
  const day = dayOf(last.time);
  const nowHour = serverHour(last.time);
  const ctx = dailyContext(bars, rule.trendEma);
  const plan = planDay(bars, rule, day, ctx);
  const costs = DEFAULT_SESSION_COSTS[rule.symbol] ?? {
    point: 0.01,
    extraSpread: 0,
    commission: 0,
    slippage: 0,
  };
  console.log(`## Szekció-kitörés: ${rule.label}`);
  console.log(`**${statusLine(rule)}**`);
  console.log(
    `- Idők (Zürich): range ${zh(rule.rangeStart)}–${zh(rule.rangeEnd)}, belépési ablak ${zh(rule.rangeEnd)}–${zh(rule.tradeEnd)}, kényszerzárás ${zh(rule.eod)}. Utolsó bar: ${last.time.slice(0, 16)} szerveridő (${zh(nowHour)} Zürich).`,
  );
  console.log(
    `- Napi ATR14: ${plan.atr?.toFixed(2) ?? "n/a"}; napi trend (EMA${rule.trendEma}): ${plan.trend > 0 ? "fel" : plan.trend < 0 ? "le" : "n/a"}${rule.trendFilter ? " – csak ebbe az irányba" : ""}`,
  );
  if (plan.range)
    console.log(
      `- Range: ${plan.range.low} – ${plan.range.high} (${(plan.range.high - plan.range.low).toFixed(2)}, ${plan.range.bars} bar)`,
    );
  const result: Record<string, unknown> = { rule: rule.id, status: rule.status, day, plan };
  if (plan.skip) {
    console.log(`\n### Döntés: NO TRADE\n- Ok: ${plan.skip}`);
    if (values.json)
      writeFileSync(values.json, `${JSON.stringify({ ...result, decision: "NO TRADE" }, null, 2)}\n`);
    return 3;
  }
  // Already broken out today? Then report it; never chase.
  const trade = followDay(bars, rule, plan, costs);
  if (trade) {
    const open = trade.reason === "END";
    console.log(
      `\n### Ma már ${open ? "NYITOTT" : "LEZÁRULT"} kitörés (dry-run követés)\n- ${trade.side.toUpperCase()} stop ${trade.entry.toFixed(2)} betelt ${trade.fill_time.slice(11, 16)} szerveridő; SL ${trade.stop_loss}, TP ${trade.take_profit.toFixed(2)}\n- ${open ? `Jelenleg ${trade.r.toFixed(2)}R (utolsó záróár). Kényszerzárás ${zh(rule.eod)} Zürich.` : `Kilépés: ${trade.reason} ${trade.exit_time.slice(11, 16)} → ${trade.r.toFixed(2)}R (költséggel)`}\n- Új belépő ma nincs (napi max. 1, nem üldözzük).`,
    );
    if (values.json) writeFileSync(values.json, `${JSON.stringify({ ...result, trade }, null, 2)}\n`);
    return 3;
  }
  if (nowHour >= rule.tradeEnd) {
    console.log(
      `\n### Döntés: NO TRADE\n- Ok: a belépési ablak (${zh(rule.tradeEnd)} Zürichig) lejárt kitörés nélkül`,
    );
    if (values.json)
      writeFileSync(values.json, `${JSON.stringify({ ...result, decision: "NO TRADE" }, null, 2)}\n`);
    return 3;
  }
  console.log(
    `\n### Javaslat: ${plan.orders.length === 2 ? "OCO stop-pár (ha az egyik betelik, a másikat törölni kell)" : "egy stop megbízás"}, érvényes ${zh(rule.tradeEnd)} Zürichig, kényszerzárás ${zh(rule.eod)}`,
  );
  // The forced close in real UTC for the gate and the bridge: the bars are in server time, so take the
  // server's offset from the latest bar (opened at most one bar ago).
  const offsetH = Math.round((Date.parse(last.time) - Date.now()) / 3_600_000);
  const eodUtc = new Date(Date.parse(`${day}T00:00:00Z`) + (rule.eod - offsetH) * 3_600_000).toISOString();
  console.log(
    `- Szerver eltolás: UTC${offsetH >= 0 ? "+" : ""}${offsetH}; kényszerzárás ${eodUtc.slice(11, 16)} UTC`,
  );
  const gate = tradeGateTool(settings);
  const gated: unknown[] = [];
  let passed = 0;
  for (const order of plan.orders) {
    const answerGate = payloadOf(
      await gate.run(proposalOf(rule, order, plan.range as { high: number; low: number }, risk, eodUtc), {
        signal: AbortSignal.timeout(60_000),
      }),
    );
    if (answerGate.decision !== "NO TRADE") passed += 1;
    gated.push({
      order,
      decision: answerGate.decision,
      lot: answerGate.lot,
      violations: answerGate.violations,
    });
    console.log("");
    console.log(answerGate.report);
  }
  if (values.json) writeFileSync(values.json, `${JSON.stringify({ ...result, gated }, null, 2)}\n`);
  return passed ? 0 : 3;
}

function proposalOf(
  rule: SessionRule,
  order: Bracket,
  range: { high: number; low: number },
  risk: number,
  closeBy: string,
) {
  return {
    close_by: closeBy,
    symbol: rule.symbol,
    side: order.side,
    order_type: "stop" as const,
    entry: order.entry,
    stop_loss: order.stop_loss,
    take_profit: Number(order.take_profit.toFixed(2)),
    risk_pct: risk,
    timeframes: `D1 ATR/trend / M15 szekció-range ${zh(rule.rangeStart)}–${zh(rule.rangeEnd)} Zürich / stop belépő a range szélén`,
    structure: `Range ${range.low}–${range.high}; ${order.side === "buy" ? "buy stop a range teteje" : "sell stop a range alja"}, SL a range másik oldala, TP ${rule.rr}R, kényszerzárás ${zh(rule.eod)} Zürich.`,
    case_for: `${rule.label}. IC M15 2022/2024–2026 és H1 2016–2022 backteszten költséggel pozitív várható érték (~+0,08–0,12R/kötés). Érvénytelenítés: a range másik oldala.`,
    case_against: `${statusLine(rule)}. Kicsi edge, sok tesztelt változatból választva; a kötések nagy része a nap végi zárással ér véget, nem TP-vel. Hírnaptárt nem ellenőriz.`,
  };
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  },
);
