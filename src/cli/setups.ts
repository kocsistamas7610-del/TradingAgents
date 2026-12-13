// SPDX-License-Identifier: Apache-2.0
/**
 * The rule-coded SMC setup on a symbol, with no model: find it on the broker's bars and put it through
 * the Risk Gate.
 *
 *   node dist/cli/setups.js XAUUSD [--tf M15] [--order] [--candidate-out cand.json]
 *
 * --candidate-out writes the live setup as a candidate for `analyze --candidate` (nothing when there is none).
 *
 * --order runs demo_order instead of trade_gate: still a dry run unless TRADINGAGENTS_EXECUTION=demo.
 * Exit code: 0 for BUY or SELL, 3 for NO TRADE (no setup, or the gate refused), 1 for a failure, 2 for usage.
 */
import { writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { brokerFromEnv } from "../config/broker.js";
import { demoOrderTool, tradeGateTool } from "../tools/broker.js";
import { findSmcSetup, smcLines } from "../tools/smc.js";

const USAGE = "usage: setups <SYMBOL> [--tf M5|M15|M30|H1] [--order] [--candidate-out <file.json>]";
const FRAMES = ["M5", "M15", "M30", "H1"] as const;

function payloadOf<P>(answer: { payload: P } | { text: string }): P {
  if ("text" in answer) throw new Error(answer.text);
  return answer.payload;
}

async function main(): Promise<number> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      tf: { type: "string", default: "M15" },
      order: { type: "boolean", default: false },
      "candidate-out": { type: "string" },
    },
  });
  const [symbol] = positionals;
  const tf = (values.tf ?? "M15").toUpperCase() as (typeof FRAMES)[number];
  if (!symbol || !FRAMES.includes(tf)) {
    console.error(USAGE);
    return 2;
  }
  const settings = brokerFromEnv(process.env);
  const context = { signal: AbortSignal.timeout(60_000) };
  const finding = await findSmcSetup(settings, symbol, tf, context.signal);
  for (const line of smcLines(finding)) console.log(line);
  if (!finding.proposal) {
    console.log("");
    console.log(`### Döntés: NO TRADE\n- Ok: ${finding.no_trade_reason}`);
    return 3;
  }
  if (values["candidate-out"] && finding.candidate) {
    writeFileSync(values["candidate-out"], `${JSON.stringify(finding.candidate, null, 2)}\n`);
    console.log(`jelölt kiírva: ${values["candidate-out"]}`);
  }
  console.log("");
  const result = payloadOf(
    values.order
      ? await demoOrderTool(settings).run(finding.proposal, context)
      : await tradeGateTool(settings).run(finding.proposal, context),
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
