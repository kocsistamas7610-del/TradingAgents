// SPDX-License-Identifier: Apache-2.0
/**
 * The SMC rules' walk-forward backtest, with no model: on the broker's own history through the bridge,
 * or on a CSV export.
 *
 *   node dist/cli/backtest.js XAUUSD [--tf M15] [--bars 50000]                 bars from the MT5 bridge
 *   node dist/cli/backtest.js XAUUSD --csv XAUUSD_M15.csv --point 0.01 --contract 100 --spread 0.2
 *   ... [--variant strict|first_rr|loose|all] [--json out.json]
 *
 * The H4 trend is built from the same bars (closed H4 buckets only). Costs: the bar's own spread when
 * the bars carry one, else --spread (price), plus --commission per lot (default the policy's 7).
 * Exit code: 0 done, 1 failure, 2 usage.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { DEFAULT_SMC, htfTrendSeries, resample, type SmcParams, TIMEFRAME_MINUTES } from "../compute/smc.js";
import { type BacktestResult, type BacktestStats, backtestSmc } from "../compute/smc-backtest.js";
import { ENV } from "../config/env.js";
import { type CsvBar, parseBarsCsv } from "../data/bars-csv.js";
import { Mt5Bridge } from "../data/mt5/bridge.js";

const USAGE =
  "usage: backtest <SYMBOL> [--tf M5|M15|M30|H1] [--bars N] [--csv file] [--point p] [--contract n] [--spread price] [--commission usd] [--variant strict|first_rr|loose|all] [--json out.json]";

/** The rule sets compared: the strict default, its target variant, and a loose one to see what the filters buy. */
const VARIANTS: Record<string, { label: string; params: SmcParams }> = {
  strict: { label: "szigorú (alap)", params: DEFAULT_SMC },
  first_rr: { label: "szigorú, első 2R-es cél", params: { ...DEFAULT_SMC, target: "first_rr" } },
  loose: {
    label: "laza (söprés nélkül, nem-ellen HTF)",
    params: {
      ...DEFAULT_SMC,
      requireSweep: false,
      minTrendBreaks: 1,
      htfFilter: "not_against",
      target: "first_rr",
    },
  },
};

async function main(): Promise<number> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      tf: { type: "string", default: "M15" },
      bars: { type: "string", default: "50000" },
      csv: { type: "string" },
      point: { type: "string" },
      contract: { type: "string" },
      spread: { type: "string" },
      commission: { type: "string", default: "7" },
      variant: { type: "string", default: "all" },
      json: { type: "string" },
    },
  });
  const [symbol] = positionals;
  const tf = (values.tf ?? "M15").toUpperCase();
  const minutes = TIMEFRAME_MINUTES[tf];
  const chosen = values.variant === "all" ? Object.keys(VARIANTS) : [values.variant ?? "strict"];
  if (!symbol || !minutes || !["M5", "M15", "M30", "H1"].includes(tf) || chosen.some((v) => !VARIANTS[v])) {
    console.error(USAGE);
    return 2;
  }
  let bars: CsvBar[];
  let point = Number(values.point ?? Number.NaN);
  let contract = Number(values.contract ?? Number.NaN);
  let spread = Number(values.spread ?? Number.NaN);
  if (values.csv) {
    bars = parseBarsCsv(readFileSync(values.csv, "utf8"));
  } else {
    const bridge = new Mt5Bridge({
      url: process.env[ENV.mt5BridgeUrl]?.trim(),
      token: process.env[ENV.mt5BridgeToken]?.trim(),
      timeoutMs: 180_000,
    });
    const signal = AbortSignal.timeout(240_000);
    const [spec, answer] = await Promise.all([
      bridge.symbol(symbol, signal),
      bridge.bars(symbol, tf, Number(values.bars) || 50_000, signal),
    ]);
    bars = answer.bars;
    if (!Number.isFinite(point)) point = spec.point;
    if (!Number.isFinite(contract)) contract = spec.contract_size;
    if (!Number.isFinite(spread)) spread = spec.tick.ask - spec.tick.bid;
  }
  if (bars.length < 3000) {
    console.error(
      `Csak ${bars.length} bar: kevés a megbízható backtesthez (min. ~3000; a H4 EMA200-hoz is kell). ` +
        "MT5-ben: Eszközök > Beállítások > Diagramok > Max. bar a diagramon = 100000, majd görgesd vissza a diagramot.",
    );
    if (bars.length < 500) return 1;
  }
  if (!Number.isFinite(point)) point = 0.01;
  if (!Number.isFinite(contract)) contract = 100;
  if (!Number.isFinite(spread)) spread = 0;
  const htf = htfTrendSeries(bars, minutes, resample(bars, 240), 240);
  const costs = { spread, point, commissionPerLot: Number(values.commission) || 0, contractSize: contract };
  const results: { name: string; label: string; result: BacktestResult }[] = [];
  for (const name of chosen) {
    const variant = VARIANTS[name] as (typeof VARIANTS)[string];
    results.push({
      name,
      label: variant.label,
      result: backtestSmc(bars, htf, { params: variant.params, costs }),
    });
  }
  const first = results[0]?.result;
  console.log(
    `${symbol} ${tf}: ${bars.length} bar, ${first?.from?.slice(0, 10)} – ${first?.to?.slice(0, 10)}; költség: spread ${spread || "a bar saját spreadje"}${bars.some((b) => b.spread) ? " (bar spread)" : ""}, jutalék ${costs.commissionPerLot}/lot, kontraktus ${contract}`,
  );
  console.log("");
  for (const { name, label, result } of results) {
    console.log(`== ${name}: ${label}`);
    console.log(
      `   setup: ${result.setups_found} törés, ${result.setups_valid} érvényes; nem telt: ${result.not_filled.missed} lemaradt, ${result.not_filled.expired} lejárt, ${result.not_filled.replaced} lecserélt; kihagyva (foglalt/napi limit): ${result.not_filled.skipped_busy}/${result.not_filled.skipped_day}`,
    );
    console.log(
      `   ÖSSZES  ${statLine(result.stats)}  → ${result.return_pct}% ${result.risk_pct}%-os kockázattal`,
    );
    for (const [kind, stats] of Object.entries(result.by_kind))
      console.log(`   ${kind.padEnd(7)} ${statLine(stats)}`);
    for (const [side, stats] of Object.entries(result.by_side))
      console.log(`   ${side.padEnd(7)} ${statLine(stats)}`);
    console.log("");
  }
  console.log(verdict(results));
  if (values.json) {
    writeFileSync(values.json, `${JSON.stringify({ symbol, timeframe: tf, costs, results }, null, 2)}\n`);
    console.log(`részletek: ${values.json}`);
  }
  return 0;
}

function statLine(s: BacktestStats): string {
  if (!s.trades) return "0 kötés";
  return (
    `${String(s.trades).padStart(4)} kötés, találat ${pct(s.win_rate)} (nullszint ${pct(s.breakeven_win_rate)}), ` +
    `átl. R:R ${s.avg_rr}, várható ${s.expectancy_r}R/kötés, össz ${s.total_r}R, PF ${s.profit_factor ?? "n/a"}, ` +
    `max DD ${s.max_drawdown_r}R, leghosszabb vesztes sorozat ${s.longest_losing_streak}, költség ${s.avg_cost_r}R/kötés`
  );
}

function pct(value: number | null): string {
  return value === null ? "n/a" : `${(value * 100).toFixed(1)}%`;
}

/** The plain reading: too few trades say nothing; a negative or flat expectancy is no edge. */
function verdict(results: readonly { name: string; result: BacktestResult }[]): string {
  const lines = ["ÉRTÉKELÉS:"];
  for (const { name, result } of results) {
    const s = result.stats;
    if (s.trades < 30)
      lines.push(
        `- ${name}: ${s.trades} kötés: statisztikailag semmit nem bizonyít (min. 30, inkább 100+ kell). Nem bizonyíték sem mellette, sem ellene.`,
      );
    else if ((s.expectancy_r ?? 0) <= 0.05)
      lines.push(
        `- ${name}: ${s.trades} kötés, ${s.expectancy_r}R/kötés: nincs edge költségek után. Ezt nem érdemes demózni.`,
      );
    else
      lines.push(
        `- ${name}: ${s.trades} kötés, ${s.expectancy_r}R/kötés, max DD ${s.max_drawdown_r}R: pozitív, de egy időszak; másik időszakon/instrumentumon is ellenőrizni kell, mielőtt demó.`,
      );
  }
  return lines.join("\n");
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  },
);
