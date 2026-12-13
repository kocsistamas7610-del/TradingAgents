// SPDX-License-Identifier: Apache-2.0
/**
 * The end-of-day close for intraday strategies: closes at market the demo positions whose close time
 * (set when the order was sent) has passed. Run it on a schedule, e.g. every 5 minutes, next to the bridge.
 *
 *   node dist/cli/close-due.js
 *
 * In dry-run (the default) it only lists what it would close. It closes only with
 * TRADINGAGENTS_EXECUTION=demo and TA_BRIDGE_ALLOW_ORDERS=1 on the bridge. SL and TP are never touched.
 */
import { brokerFromEnv } from "../config/broker.js";

async function main(): Promise<number> {
  const settings = brokerFromEnv(process.env);
  const dry = settings.execution !== "demo";
  const answer = await settings.bridge.closeDue(dry, AbortSignal.timeout(60_000));
  const label = answer.dry ? "DRY-RUN, nem zártam" : "ZÁRVA";
  if (!answer.closed.length) {
    console.log(`Nincs lejárt napon belüli pozíció (${answer.pending} vár a zárására).`);
    return 0;
  }
  let failed = 0;
  for (const one of answer.closed) {
    if (!one.ok) failed++;
    console.log(
      `${one.ok ? label : "HIBA"}: #${one.ticket} ${one.symbol}, zárás ideje ${one.close_by}${one.error ? ` (${one.error})` : ""}`,
    );
  }
  return failed ? 1 : 0;
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  },
);
