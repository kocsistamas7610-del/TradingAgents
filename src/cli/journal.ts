// SPDX-License-Identifier: Apache-2.0
/**
 * The trade journal from the terminal, with no model:
 *
 *   node dist/cli/journal.js stats [--days 30] [--csv trades.csv]   performance and discipline
 *   node dist/cli/journal.js signals [--last 20]                     the latest gate runs
 */
import { writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { statsText, tradesCsv } from "../compute/journal.js";
import { brokerFromEnv } from "../config/broker.js";
import { readJournal } from "../tools/broker.js";

const USAGE = "usage: journal stats [--days 30] [--csv <file>] | journal signals [--last 20]";

async function main(): Promise<number> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      days: { type: "string", default: "30" },
      csv: { type: "string" },
      last: { type: "string", default: "20" },
    },
  });
  const settings = brokerFromEnv(process.env);
  const [command] = positionals;
  if (command === "signals") {
    const { signals } = settings.journal ? await settings.journal.read() : { signals: [] };
    for (const one of signals.slice(-Number(values.last))) {
      const levels = `SL ${one.stop_loss} TP ${one.take_profit}${one.rr !== null ? ` R:R 1:${one.rr}` : ""}${one.lot !== null ? ` ${one.lot} lot` : ""}`;
      const why =
        one.decision === "NO TRADE" ? ` – ${one.violations.map((v) => v.split(": ")[0]).join(", ")}` : "";
      console.log(
        `${one.time.slice(0, 16).replace("T", " ")} UTC ${one.symbol} ${one.side.toUpperCase()} → ${one.decision} ${levels}${why}`,
      );
    }
    if (!signals.length)
      console.log(`nincs még jelzés a naplóban (${settings.journal?.path ?? "nincs napló"})`);
    return 0;
  }
  if (command !== "stats") {
    console.error(USAGE);
    return 2;
  }
  const days = Number(values.days);
  if (!Number.isInteger(days) || days < 1 || days > 365) {
    console.error(USAGE);
    return 2;
  }
  const { history, matched, stats } = await readJournal(settings, days, AbortSignal.timeout(60_000));
  console.log(statsText(stats, history.currency));
  if (values.csv) {
    await writeFile(values.csv, `${tradesCsv(matched)}\n`, "utf8");
    console.log(`\n${matched.length} kötés kiírva: ${values.csv}`);
  }
  return 0;
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  },
);
