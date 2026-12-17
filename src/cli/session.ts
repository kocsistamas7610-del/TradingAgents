// SPDX-License-Identifier: Apache-2.0
/**
 * Today's session-breakout plan on a symbol, from the broker's bars, through the Risk Gate. Dry run:
 * it places nothing (demo_order does not send stop orders yet).
 *
 *   node dist/cli/session.js BTCUSD [--rule BTC_A4] [--risk 0.4] [--json out.json]
 *   node dist/cli/session.js BTCUSD --since 2026-12-01     backfill the paper journal from the bars
 *   node dist/cli/session.js BTCUSD --day 2026-12-14       one day only
 *
 * Run it after the range closes (BTC: 15:35 Zürich, gold: 16:35 Zürich). Run it again later to see
 * what the day did (triggered side, open or closed, R so far). Every triggered trade goes to the paper
 * journal (paper.jsonl), and its result when a later run sees it close: `journal paper` shows them.
 * Exit code: 0 when a stop order passed the gate, 3 for NO TRADE, 4 for DATA_ERROR (the bars are missing,
 * incomplete or stale even after retries: never read as NO TRADE), 1 for a failure, 2 for usage.
 * With TRADINGAGENTS_NTFY_URL set (e.g. https://ntfy.sh/<topic>), a DATA_ERROR is also pushed there.
 */
import { writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { type PaperTrade, paperOf } from "../compute/paper.js";
import {
  type Bracket,
  type DayPlan,
  DEFAULT_SESSION_COSTS,
  dailyContext,
  dataProblem,
  dayOf,
  fetchUsable,
  fmtHour,
  followDay,
  MIN_SESSION_BARS,
  planDay,
  ruleFor,
  type SessionRule,
  type SessionTrade,
  serverHour,
  statusLine,
} from "../compute/session-breakout.js";
import { brokerFromEnv, paperPath } from "../config/broker.js";
import type { BridgeBars } from "../data/mt5/bridge.js";
import { PaperJournal } from "../store/paper-journal.js";
import { type BrokerSettings, tradeGateTool } from "../tools/broker.js";

const USAGE =
  "usage: session <SYMBOL> [--rule BTC_A4|XAU_A3T] [--risk 0.4] [--json out.json] [--since YYYY-MM-DD | --day YYYY-MM-DD]";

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
      since: { type: "string" },
      day: { type: "string" },
    },
  });
  const [symbol] = positionals;
  const rule = symbol ? ruleFor(symbol, values.rule) : null;
  const risk = Number(values.risk);
  const dateOk = (value: string | undefined) => value === undefined || /^\d{4}-\d{2}-\d{2}$/.test(value);
  if (!symbol || !rule || !(risk > 0 && risk <= 1) || !dateOk(values.since) || !dateOk(values.day)) {
    console.error(USAGE);
    return 2;
  }
  const settings = brokerFromEnv(process.env);
  const paper = settings.paper ?? new PaperJournal(paperPath(process.env));
  const backfill = Boolean(values.since || values.day);
  // The server's clock: from the bridge, or (older bridges) UTC + the configured offset.
  const offsetGuess = Number(process.env.TRADINGAGENTS_SERVER_UTC_OFFSET_HOURS ?? "2");
  const serverNowOf = (answer: BridgeBars) =>
    answer.server_now ?? new Date(Date.now() + offsetGuess * 3_600_000).toISOString();
  const fetched = await fetchUsable(
    () => settings.bridge.bars(rule.symbol, "M15", 4000, AbortSignal.timeout(60_000)),
    (answer) =>
      backfill
        ? answer.bars.length < MIN_SESSION_BARS
          ? `kevés bar (${answer.bars.length}); min. ${MIN_SESSION_BARS} M15 bar kell`
          : null
        : dataProblem(answer.bars, rule, serverNowOf(answer)),
    { attempts: Number(process.env.TRADINGAGENTS_DATA_RETRIES ?? "4"), waitMs: 15_000 },
  );
  if (fetched.problem || !fetched.value) {
    await dataError(rule, fetched.problem ?? "nincs adat", fetched.tries, values.json);
    return 4;
  }
  const answer = fetched.value;
  const bars = answer.bars;
  const last = bars.at(-1) as (typeof bars)[number];
  const serverNow = answer.server_now ?? last.time;
  const day = dayOf(serverNow);
  const nowHour = serverHour(serverNow);
  const ctx = dailyContext(bars, rule.trendEma);
  const plan = planDay(bars, rule, day, ctx);
  const costs = DEFAULT_SESSION_COSTS[rule.symbol] ?? {
    point: 0.01,
    extraSpread: 0,
    commission: 0,
    slippage: 0,
  };
  if (values.since || values.day) {
    const from = (values.day ?? values.since) as string;
    const through = values.day ?? day;
    const days = [...new Set(bars.map((bar) => dayOf(bar.time)))].filter((d) => d >= from && d <= through);
    console.log(`## Papír-napló visszatöltése: ${rule.label}, ${from} – ${through} (${days.length} nap)`);
    for (const one of days) {
      const dayPlan = planDay(bars, rule, one, ctx);
      if (dayPlan.skip) {
        console.log(`- ${one}: NO TRADE – ${dayPlan.skip}`);
        continue;
      }
      const dayTrade = followDay(bars, rule, dayPlan, costs);
      if (!dayTrade) {
        console.log(`- ${one}: nem volt kitörés`);
        continue;
      }
      const existing = await paper.get(`${rule.id}:${one}`);
      const record = paperOf(
        dayTrade,
        rule,
        existing ? gateFields(existing) : { ...NO_GATE, risk_pct: risk, source: "backfill" },
        new Date(),
      );
      const wrote = await paper.save(record);
      console.log(`- ${one}: ${tradeLine(record)}${wrote ? " – rögzítve" : " – már a naplóban"}`);
    }
    return 0;
  }
  console.log(`## Szekció-kitörés: ${rule.label}`);
  console.log(`**${statusLine(rule)}**`);
  console.log(
    `- Idők (Zürich): range ${zh(rule.rangeStart)}–${zh(rule.rangeEnd)}, belépési ablak ${zh(rule.rangeEnd)}–${zh(rule.tradeEnd)}, kényszerzárás ${zh(rule.eod)}. Utolsó bar: ${last.time.slice(0, 16)} szerveridő; most ${zh(nowHour)} Zürich.`,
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
    const note = await recordPaper(settings, paper, rule, plan, trade, risk, eodUtcOf(serverNow, day, rule));
    console.log(
      `\n### Ma már ${open ? "NYITOTT" : "LEZÁRULT"} kitörés (dry-run követés)\n- ${trade.side.toUpperCase()} stop ${trade.entry.toFixed(2)} betelt ${trade.fill_time.slice(11, 16)} szerveridő; SL ${trade.stop_loss}, TP ${trade.take_profit.toFixed(2)}\n- ${open ? `Jelenleg ${trade.r.toFixed(2)}R (utolsó záróár). Kényszerzárás ${zh(rule.eod)} Zürich.` : `Kilépés: ${trade.reason} ${trade.exit_time.slice(11, 16)} → ${trade.r.toFixed(2)}R (költséggel)`}\n- Új belépő ma nincs (napi max. 1, nem üldözzük).\n- Papír-napló: ${note}`,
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
  const offsetH = Math.round((Date.parse(serverNow) - Date.now()) / 3_600_000);
  const eodUtc = eodUtcOf(serverNow, day, rule);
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

/** The forced close in real UTC: the bars are in server time, offset from the server's clock now. */
function eodUtcOf(serverNow: string, day: string, rule: SessionRule): string {
  const offsetH = Math.round((Date.parse(serverNow) - Date.now()) / 3_600_000);
  return new Date(Date.parse(`${day}T00:00:00Z`) + (rule.eod - offsetH) * 3_600_000).toISOString();
}

/**
 * Missing or stale bars: say so loudly (stdout, stderr, the --json file and ntfy when configured), never
 * as a NO TRADE. The caller exits with 4.
 */
async function dataError(rule: SessionRule, problem: string, tries: number, json?: string): Promise<void> {
  const text = `${rule.symbol} ${rule.id}: ${problem} (${tries} próbálkozás után). Ez ADATHIBA, nem NO TRADE: nézd meg az MT5 terminált (Eszközök > Előzmények / a chart betöltése), majd futtasd újra.`;
  console.log(`## Szekció-kitörés: ${rule.label}\n\n### Döntés: DATA_ERROR\n- ${text}`);
  console.error(`DATA_ERROR ${text}`);
  if (json)
    writeFileSync(
      json,
      `${JSON.stringify({ rule: rule.id, decision: "DATA_ERROR", problem, tries, time: new Date().toISOString() }, null, 2)}\n`,
    );
  const url = process.env.TRADINGAGENTS_NTFY_URL;
  if (!url) return;
  try {
    await fetch(url, {
      method: "POST",
      body: text,
      headers: { Title: `${rule.symbol} DATA_ERROR`, Priority: "high", Tags: "warning" },
      signal: AbortSignal.timeout(15_000),
    });
  } catch (error) {
    console.error(`ntfy nem ment ki: ${error instanceof Error ? error.message : String(error)}`);
  }
}

const NO_GATE: Pick<PaperTrade, "lot" | "risk_amount" | "gate_decision" | "gate_violations" | "gate_late"> = {
  lot: null,
  risk_amount: null,
  gate_decision: null,
  gate_violations: [],
  gate_late: false,
};

function gateFields(
  one: PaperTrade,
): Pick<
  PaperTrade,
  "risk_pct" | "lot" | "risk_amount" | "gate_decision" | "gate_violations" | "gate_late" | "source"
> {
  return {
    risk_pct: one.risk_pct,
    lot: one.lot,
    risk_amount: one.risk_amount,
    gate_decision: one.gate_decision,
    gate_violations: one.gate_violations,
    gate_late: one.gate_late,
    source: one.source,
  };
}

function tradeLine(one: PaperTrade): string {
  return `${one.side.toUpperCase()} @ ${one.entry}, SL ${one.stop_loss}, TP ${one.take_profit}, kitöltés ${one.fill_time.slice(11, 16)} → ${one.state === "open" ? `nyitott (${one.r} R)` : `${one.reason} ${one.r} R`}`;
}

/**
 * Put a triggered trade in the paper journal. The first time, the gate decision comes from the run that
 * placed the plan (the signal journal), or, when that run never happened (a late run after the fill), from
 * the gate now, marked late. Later runs only add the result once it closes.
 */
async function recordPaper(
  settings: BrokerSettings,
  paper: PaperJournal,
  rule: SessionRule,
  plan: DayPlan,
  trade: SessionTrade,
  risk: number,
  eodUtc: string,
): Promise<string> {
  try {
    const existing = await paper.get(`${rule.id}:${trade.day}`);
    let fields: ReturnType<typeof gateFields>;
    if (existing) {
      fields = gateFields(existing);
    } else {
      const order = plan.orders.find((one) => one.side === trade.side);
      const { signals } = settings.journal ? await settings.journal.read() : { signals: [] };
      const since = Date.now() - 20 * 3_600_000;
      const earlier = order
        ? [...signals]
            .reverse()
            .find(
              (one) =>
                one.symbol.toUpperCase() === rule.symbol.toUpperCase() &&
                one.side === trade.side &&
                one.order_type === "stop" &&
                Date.parse(one.time) >= since &&
                one.entry !== null &&
                Math.abs(one.entry - order.entry) <= Math.abs(order.entry - order.stop_loss) * 0.05,
            )
        : undefined;
      if (earlier) {
        fields = {
          risk_pct: risk,
          lot: earlier.lot,
          risk_amount: earlier.risk_amount,
          gate_decision: earlier.decision,
          gate_violations: earlier.violations,
          gate_late: false,
          source: "live",
        };
      } else if (order && plan.range) {
        // A late run: the plan and the gate were never recorded. Run the gate now so both are in the
        // signal journal; its live checks see a later quote, so its decision is for the record only.
        const gate = payloadOf(
          await tradeGateTool(settings).run(proposalOf(rule, order, plan.range, risk, eodUtc), {
            signal: AbortSignal.timeout(60_000),
          }),
        );
        fields = {
          risk_pct: risk,
          lot: gate.lot,
          risk_amount: gate.risk_amount_target,
          gate_decision: gate.decision,
          gate_violations: gate.violations,
          gate_late: true,
          source: "live",
        };
      } else {
        fields = { ...NO_GATE, risk_pct: risk, source: "live" };
      }
    }
    const record = paperOf(trade, rule, fields, new Date());
    const wrote = await paper.save(record);
    return `${wrote ? "rögzítve" : "változatlan"} (${record.state === "open" ? "nyitott" : `lezárt, ${record.reason} ${record.r} R`}; gate ${record.gate_decision ?? "n/a"}${record.gate_late ? ", késői" : ""})`;
  } catch (error) {
    return `NEM írható (${paper.path}): ${error instanceof Error ? error.message : String(error)}`;
  }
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
