// SPDX-License-Identifier: Apache-2.0
/**
 * The deterministic path with no model at all: the quantitative snapshot and the Risk Gate's verdict
 * with the rulebook's output block, straight from the MT5 bridge.
 *
 *   node dist/cli/gate.js XAUUSD                       quant snapshot (H4/H1/M15)
 *   node dist/cli/gate.js XAUUSD buy --sl 2590 --tp 2625 [--limit 2595] [--risk 0.4] [--eod 20:00] [--order]
 *
 * --order runs demo_order instead of trade_gate: still a dry run unless TRADINGAGENTS_EXECUTION=demo.
 * Exit code: 0 for BUY or SELL, 3 for NO TRADE, 1 for a failure, 2 for wrong usage.
 */
import { parseArgs } from "node:util";
import { eodCloseAt } from "../compute/candidate.js";
import { brokerFromEnv } from "../config/broker.js";
import { demoOrderTool, quantSnapshotTool, tradeGateTool } from "../tools/broker.js";

/** A data tool's payload (they never reply in words). */
function payloadOf<P>(answer: { payload: P } | { text: string }): P {
  if ("text" in answer) throw new Error(answer.text);
  return answer.payload;
}

const USAGE =
  "usage: gate <SYMBOL> [buy|sell --sl <price> --tp <price> [--limit <price>] [--risk <pct>] [--eod HH:MM] [--order]]";

async function main(): Promise<number> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      sl: { type: "string" },
      tp: { type: "string" },
      limit: { type: "string" },
      risk: { type: "string" },
      eod: { type: "string" },
      order: { type: "boolean", default: false },
      for: { type: "string", default: "(nincs megadva: modell nélküli futás)" },
      against: { type: "string", default: "(nincs megadva: modell nélküli futás)" },
    },
  });
  const [symbol, side] = positionals;
  if (!symbol) {
    console.error(USAGE);
    return 2;
  }
  const settings = brokerFromEnv(process.env);
  const context = { signal: AbortSignal.timeout(60_000) };
  const q = payloadOf(
    await quantSnapshotTool(settings).run({ symbol, timeframes: ["H4", "H1", "M15"] }, context),
  );
  const structure =
    `igazodás ${q.alignment} (irány: ${q.bias}); ` +
    q.frames
      .map((f) => `${f.timeframe} ${f.structure.trend}, ATR ${f.structure.atr14?.toPrecision(5) ?? "n/a"}`)
      .join("; ") +
    (q.stretched_on.length ? `; elnyúlt: ${q.stretched_on.join(", ")}` : "");
  if (!side) {
    console.log(`${q.symbol} bid ${q.bid} ask ${q.ask}, spread ${q.spread_points} pont`);
    console.log(structure);
    console.log(
      `ATR stop-távolságok: ${q.stop_distances.map((d) => `${d.atr_multiple}× = ${d.distance} (${d.points} pt)`).join(", ")}`,
    );
    return 0;
  }
  const sl = Number(values.sl);
  const tp = Number(values.tp);
  if ((side !== "buy" && side !== "sell") || !(sl > 0) || !(tp > 0)) {
    console.error(USAGE);
    return 2;
  }
  const proposal = {
    symbol,
    side: side as "buy" | "sell",
    order_type: values.limit ? ("limit" as const) : ("market" as const),
    ...(values.limit ? { entry: Number(values.limit) } : {}),
    stop_loss: sl,
    take_profit: tp,
    ...(values.risk ? { risk_pct: Number(values.risk) } : {}),
    ...(values.eod ? { close_by: eodCloseAt(new Date(), values.eod) } : {}),
    timeframes: "H4 / H1 / M15",
    structure,
    case_for: values.for ?? "",
    case_against: values.against ?? "",
  };
  const result = payloadOf(
    values.order
      ? await demoOrderTool(settings).run(proposal, context)
      : await tradeGateTool(settings).run(proposal, context),
  );
  console.log(result.report);
  return result.decision === "NO TRADE" ? 3 : 0;
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  },
);
