// SPDX-License-Identifier: Apache-2.0
/**
 * Backtest a session-breakout rule on the broker's own M15 bars (or a CSV), with costs, split into an
 * in-sample and an out-of-sample part. The rules are fixed in code: this checks them, it does not tune them.
 *
 *   node dist/cli/session-backtest.js BTCUSD [--rule BTC_A4] [--bars 99999] [--json out.json]
 *   node dist/cli/session-backtest.js XAUUSD --csv XAUUSD_M15.csv
 *
 * The bars must be in the MT5 server clock (the bridge gives it that way; so does an MT5 export).
 */
import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import {
  backtestSession,
  DEFAULT_SESSION_COSTS,
  ruleFor,
  type SessionBar,
  type SessionStats,
  statusLine,
} from "../compute/session-breakout.js";
import { brokerFromEnv } from "../config/broker.js";
import { parseBarsCsv } from "../data/bars-csv.js";

const USAGE =
  "usage: session-backtest <SYMBOL> [--rule BTC_A4|XAU_A3T] [--bars N] [--csv file] [--extra-spread price] [--commission price] [--slippage price] [--json out.json]";

async function main(): Promise<number> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      rule: { type: "string" },
      bars: { type: "string", default: "99999" },
      csv: { type: "string" },
      "extra-spread": { type: "string" },
      commission: { type: "string" },
      slippage: { type: "string" },
      json: { type: "string" },
    },
  });
  const [symbol] = positionals;
  const rule = symbol ? ruleFor(symbol, values.rule) : null;
  if (!symbol || !rule) {
    console.error(USAGE);
    return 2;
  }
  let bars: SessionBar[];
  if (values.csv) bars = parseBarsCsv(readFileSync(values.csv, "utf8"));
  else {
    const settings = brokerFromEnv(process.env);
    const count = Math.min(99_999, Number(values.bars) || 99_999);
    bars = (await settings.bridge.bars(rule.symbol, "M15", count, AbortSignal.timeout(180_000))).bars;
  }
  if (bars.length < 3000) {
    console.error(`Csak ${bars.length} bar: kevés (min. ~3000 M15 bar kell).`);
    return 1;
  }
  const base = DEFAULT_SESSION_COSTS[rule.symbol] ?? {
    point: 0.01,
    extraSpread: 0,
    commission: 0,
    slippage: 0,
  };
  const pick = (raw: string | undefined, fallback: number) =>
    raw !== undefined && Number.isFinite(Number(raw)) ? Number(raw) : fallback;
  const costs = {
    point: base.point,
    extraSpread: pick(values["extra-spread"], base.extraSpread),
    commission: pick(values.commission, base.commission),
    slippage: pick(values.slippage, base.slippage),
  };
  const result = backtestSession(bars, rule, costs);
  console.log(`## ${rule.id}: ${rule.label}`);
  console.log(statusLine(rule));
  console.log(
    `${bars.length} M15 bar, ${result.from?.slice(0, 10)} – ${result.to?.slice(0, 10)}; OOS kezdete ${result.split?.slice(0, 10)}; költség: bar spread + ${costs.extraSpread}, jutalék ${costs.commission}, csúszás ${costs.slippage} (árban)`,
  );
  console.log(`- ÖSSZES  ${line(result.all)}`);
  console.log(`- IS      ${line(result.in_sample)}`);
  console.log(`- OOS     ${line(result.out_of_sample)}`);
  console.log(`- long    ${line(result.by_side.buy)}`);
  console.log(`- short   ${line(result.by_side.sell)}`);
  console.log(
    `- Évenként: ${result.by_year.map((y) => `${y.year}: ${y.trades}/${y.total_r >= 0 ? "+" : ""}${y.total_r}R`).join(", ")}`,
  );
  console.log(
    `- Kilépések: ${Object.entries(result.exits)
      .map(([k, v]) => `${k} ${v}`)
      .join(", ")}`,
  );
  console.log("");
  console.log(verdict(result.out_of_sample));
  if (values.json) {
    writeFileSync(values.json, `${JSON.stringify(result, null, 2)}\n`);
    console.log(`részletek: ${values.json}`);
  }
  return 0;
}

function line(s: SessionStats): string {
  if (!s.trades) return "0 kötés";
  return `${String(s.trades).padStart(4)} kötés, találat ${((s.win_rate ?? 0) * 100).toFixed(1)}%, ${s.expectancy_r}R/kötés, össz ${s.total_r}R, PF ${s.profit_factor ?? "n/a"}, max DD ${s.max_drawdown_r}R, t ${s.t_stat ?? "n/a"}`;
}

/** The pre-registered bar: >= 100 trades, positive, PF >= 1.3, DD <= 12R (fits -5% at 0.4% risk). */
function verdict(s: SessionStats): string {
  if (s.trades < 100) return `ÉRTÉKELÉS (OOS): ${s.trades} kötés – kevés, nem dönt (min. 100).`;
  const ok = (s.expectancy_r ?? 0) > 0 && (s.profit_factor ?? 0) >= 1.3 && s.max_drawdown_r <= 12;
  return ok
    ? `ÉRTÉKELÉS (OOS): átmegy az előre rögzített mércén (pozitív, PF ≥ 1,3, DD ≤ 12R). Ez egy időszak: a dry-run dönt.`
    : `ÉRTÉKELÉS (OOS): NEM megy át (kell: pozitív, PF ≥ 1,3, DD ≤ 12R; itt ${s.expectancy_r}R, PF ${s.profit_factor}, DD ${s.max_drawdown_r}R).`;
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  },
);
