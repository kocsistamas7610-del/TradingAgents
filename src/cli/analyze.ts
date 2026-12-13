// SPDX-License-Identifier: Apache-2.0
/**
 * The one way the model is asked about a trade: for a candidate setup only, never on a schedule.
 *
 *   node dist/cli/analyze.js XAUUSD buy --sl 2590 --tp 2625 [--limit 2595] [--setup "OB retest"]
 *   node dist/cli/analyze.js --candidate candidate.json      (from the setup detector)
 *
 * 1. The deterministic path runs first: quant_snapshot and the Risk Gate, recorded in the journal.
 * 2. A NO TRADE from the gate ends it there: the model is not called, and it costs nothing.
 * 3. Only a setup the gate passes goes to the model (TRADINGAGENTS_MODEL for the decision, sub-agents on
 *    TRADINGAGENTS_AGENT_MODEL), under the spend caps, to argue for and against it. The model can turn a
 *    pass into NO TRADE; it cannot turn a NO TRADE into a trade, and the gate's figures stay final.
 *
 * Exit code: 0 BUY/SELL, 3 NO TRADE, 4 spend cap reached, 1 failure, 2 wrong usage.
 */
import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { CANDIDATE, type Candidate, eodCloseAt } from "../compute/candidate.js";
import { brokerFromEnv, ledgerPath, spendCapsFromEnv } from "../config/broker.js";
import { LlmLedger } from "../store/llm-ledger.js";
import { quantSnapshotTool, tradeGateTool } from "../tools/broker.js";

const USAGE =
  "usage: analyze <SYMBOL> buy|sell --sl <price> --tp <price> [--limit <price>] [--setup <text>] [--eod HH:MM] | analyze --candidate <file.json>";

function payloadOf<P>(answer: { payload: P } | { text: string }): P {
  if ("text" in answer) throw new Error(answer.text);
  return answer.payload;
}

async function candidateOf(): Promise<Candidate | undefined> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      sl: { type: "string" },
      tp: { type: "string" },
      limit: { type: "string" },
      setup: { type: "string" },
      eod: { type: "string" },
      candidate: { type: "string" },
    },
  });
  if (values.candidate) return CANDIDATE.parse(JSON.parse(await readFile(values.candidate, "utf8")));
  const [symbol, side] = positionals;
  const parsed = CANDIDATE.safeParse({
    symbol,
    side,
    order_type: values.limit ? "limit" : "market",
    ...(values.limit ? { entry: Number(values.limit) } : {}),
    stop_loss: Number(values.sl),
    take_profit: Number(values.tp),
    ...(values.setup ? { setup: values.setup } : {}),
    ...(values.eod ? { close_by: eodCloseAt(new Date(), values.eod) } : {}),
  });
  return parsed.success ? parsed.data : undefined;
}

async function main(): Promise<number> {
  const candidate = await candidateOf();
  if (!candidate) {
    console.error(USAGE);
    return 2;
  }
  const settings = brokerFromEnv(process.env);
  const context = { signal: AbortSignal.timeout(60_000) };
  const quant = payloadOf(
    await quantSnapshotTool(settings).run(
      { symbol: candidate.symbol, timeframes: ["H4", "H1", "M15"] },
      context,
    ),
  );
  const structure = `igazodás ${quant.alignment} (irány ${quant.bias}); ${quant.frames
    .map((f) => `${f.timeframe} ${f.structure.trend}`)
    .join(", ")}${quant.stretched_on.length ? `; elnyúlt: ${quant.stretched_on.join(", ")}` : ""}`;
  const proposal = {
    symbol: candidate.symbol,
    side: candidate.side,
    order_type: candidate.order_type,
    ...(candidate.entry !== undefined ? { entry: candidate.entry } : {}),
    stop_loss: candidate.stop_loss,
    take_profit: candidate.take_profit,
    ...(candidate.close_by ? { close_by: candidate.close_by } : {}),
    timeframes: "H4 / H1 / M15",
    structure: `${candidate.setup}; ${structure}`,
    case_for: "(a modell még nem értékelte)",
    case_against: "(a modell még nem értékelte)",
  };
  const gate = payloadOf(await tradeGateTool(settings).run(proposal, context));
  if (gate.decision === "NO TRADE") {
    console.log(gate.report);
    console.log("\nA Risk Gate NO TRADE-et adott: a modellt nem hívtam (0 USD).");
    return 3;
  }

  const ledger = new LlmLedger(ledgerPath(process.env));
  const caps = spendCapsFromEnv(process.env);
  const before = await ledger.spent(new Date());
  if (before.day >= caps.dailyUsd || before.month >= caps.monthlyUsd) {
    console.log(gate.report);
    console.log(
      `\nLLM költségkeret elérve (ma ${before.day.toFixed(2)}/${caps.dailyUsd} USD, hónap ${before.month.toFixed(2)}/${caps.monthlyUsd} USD): a modellt nem hívtam. A fenti blokk a Risk Gate saját döntése, érvelés nélkül.`,
    );
    return 4;
  }

  const prompt = [
    "Answer in Hungarian. Follow the ic-demo-trade skill.",
    `A candidate setup passed the deterministic Risk Gate: ${candidate.symbol} ${candidate.side.toUpperCase()} ${candidate.order_type}${candidate.entry !== undefined ? ` @ ${candidate.entry}` : ""}, SL ${candidate.stop_loss}, TP ${candidate.take_profit}${candidate.close_by ? `, close_by ${candidate.close_by} (pass it to trade_gate unchanged)` : ""}. Setup: ${candidate.setup}.`,
    `Quant snapshot: ${structure}. Gate: R:R 1:${gate.rr}, ${gate.lot} lot.`,
    "Ask the trade-desk agent once for the evidence (account breakers, structure, key levels and liquidity). Then weigh the strongest case for and the strongest case against.",
    "Then call trade_gate once with exactly these levels and your two texts. Never change the levels, the side or the order type to make it pass. If the case against is stronger, the decision is NO TRADE: say so above the block.",
    "Your answer is the trade_gate output block as it stands, with at most two lines before it. Do not place an order.",
  ].join("\n");
  const main = fileURLToPath(new URL("./main.js", import.meta.url));
  const code = await new Promise<number>((resolve) => {
    const child = spawn(process.execPath, [main, "-p", prompt], { stdio: "inherit", env: process.env });
    child.on("close", (exit) => resolve(exit ?? 1));
    child.on("error", () => resolve(1));
  });
  const after = await ledger.spent(new Date());
  console.error(
    `\nLLM költség ehhez az elemzéshez: ${(after.day - before.day).toFixed(4)} USD (ma ${after.day.toFixed(2)}/${caps.dailyUsd}, hónap ${after.month.toFixed(2)}/${caps.monthlyUsd} USD)`,
  );
  return code === 0 ? 0 : code;
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  },
);
