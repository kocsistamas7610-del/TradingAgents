// SPDX-License-Identifier: Apache-2.0
/** What the model has cost: today, this month, against the caps, and by model and role. */
import { ledgerPath, spendCapsFromEnv } from "../config/broker.js";
import { LlmLedger } from "../store/llm-ledger.js";

async function main(): Promise<number> {
  const ledger = new LlmLedger(ledgerPath(process.env));
  const caps = spendCapsFromEnv(process.env);
  const now = new Date();
  const spent = await ledger.spent(now);
  const month = now.toISOString().slice(0, 7);
  const byKey = new Map<string, { usd: number; calls: number }>();
  for (const entry of await ledger.entries()) {
    if (!entry.time.startsWith(month)) continue;
    const key = `${entry.model} (${entry.role})${entry.price_assumed ? " [becsült ár]" : ""}`;
    const one = byKey.get(key) ?? { usd: 0, calls: 0 };
    one.usd += entry.usd;
    one.calls++;
    byKey.set(key, one);
  }
  console.log(
    `Ma: ${spent.day.toFixed(4)} / ${caps.dailyUsd} USD; ${month}: ${spent.month.toFixed(4)} / ${caps.monthlyUsd} USD`,
  );
  for (const [key, one] of [...byKey.entries()].sort((a, b) => b[1].usd - a[1].usd)) {
    console.log(`  ${key}: ${one.calls} hívás, ${one.usd.toFixed(4)} USD`);
  }
  console.log(`Napló: ${ledger.path}`);
  return 0;
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  },
);
