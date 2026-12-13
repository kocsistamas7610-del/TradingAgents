// SPDX-License-Identifier: Apache-2.0
/**
 * smc_setups: the rule-coded SMC setup on a symbol, from the broker's own bars, ready to go through the
 * Risk Gate. It proposes; it never decides: the gate (trade_gate / demo_order) still checks every rule.
 */
import { z } from "zod";
import {
  DEFAULT_SMC,
  followSetup,
  htfTrendSeries,
  type SetupState,
  type SmcParams,
  type SmcSetup,
  scanSmc,
  TIMEFRAME_MINUTES,
} from "../compute/smc.js";
import type { BrokerSettings } from "./broker.js";
import { defineTool } from "./tool.js";

const SOURCE = "MT5 bridge (IC Markets demo)";
const HTF = "H4";

export type SmcProposal = {
  symbol: string;
  side: "buy" | "sell";
  order_type: "limit";
  entry: number;
  stop_loss: number;
  take_profit: number;
  timeframes: string;
  structure: string;
  case_for: string;
  case_against: string;
};

export type SmcCandidate = {
  symbol: string;
  side: "buy" | "sell";
  order_type: "limit";
  entry: number;
  stop_loss: number;
  take_profit: number;
  setup: string;
  detected_at: string;
};

export type SmcFinding = {
  symbol: string;
  timeframe: string;
  bars: number;
  last_time: string | null;
  htf_trend: string;
  /** The live setup, pending its entry, if there is one. */
  setup: (SmcSetup & { state: SetupState }) | null;
  proposal: SmcProposal | null;
  /** The proposal as a candidate for `analyze --candidate` (the levels are the gate's to check, nobody's to change). */
  candidate: SmcCandidate | null;
  /** The latest breaks the rules looked at, newest first, with what each failed. */
  recent: (Pick<
    SmcSetup,
    "time" | "side" | "kind" | "valid" | "rejected" | "entry" | "stop_loss" | "take_profit" | "rr"
  > & {
    state: SetupState | null;
  })[];
  no_trade_reason: string | null;
};

/** Read the bars and find the live setup. */
export async function findSmcSetup(
  { bridge }: Pick<BrokerSettings, "bridge">,
  symbol: string,
  timeframe: "M5" | "M15" | "M30" | "H1",
  signal: AbortSignal,
  params: SmcParams = DEFAULT_SMC,
): Promise<SmcFinding> {
  const [base, htf] = await Promise.all([
    bridge.bars(symbol, timeframe, 1000, signal),
    bridge.bars(symbol, HTF, 400, signal),
  ]);
  const bars = base.bars;
  const minutes = TIMEFRAME_MINUTES[timeframe] ?? 15;
  const trend = htfTrendSeries(bars, minutes, htf.bars, TIMEFRAME_MINUTES[HTF] ?? 240);
  const { setups } = scanSmc(bars, params, (i) => trend[i] ?? "unknown");
  // The latest bar may still be forming: a setup is read from closed bars only.
  const closed = bars.length - 2;
  const recentSetups = setups
    .filter((one) => one.index <= closed)
    .slice(-5)
    .reverse();
  const states = new Map<SmcSetup, SetupState>();
  for (const one of recentSetups)
    if (one.valid) states.set(one, followSetup(bars, one, params.expiryBars, bars.length - 1).state);
  const live = recentSetups.find((one) => one.valid && states.get(one) === "pending") ?? null;
  const htfNow = trend.at(-1) ?? "unknown";
  let reason: string | null = null;
  if (!live) {
    const latestValid = recentSetups.find((one) => one.valid);
    reason = latestValid
      ? `a legutóbbi érvényes setup (${latestValid.time}) már nem él: ${stateWord(states.get(latestValid))}`
      : recentSetups[0]
        ? `nincs érvényes setup; a legutóbbi törés (${recentSetups[0].time}, ${recentSetups[0].kind.toUpperCase()} ${recentSetups[0].side}) elbukott: ${recentSetups[0].rejected.join("; ")}`
        : "nincs struktúratörés az utolsó barokban";
  }
  return {
    symbol: base.symbol,
    timeframe,
    bars: bars.length,
    last_time: bars.at(-1)?.time ?? null,
    htf_trend: htfNow,
    setup: live ? { ...live, state: "pending" } : null,
    proposal: live ? proposalOf(base.symbol, timeframe, live) : null,
    candidate: live ? candidateOf(base.symbol, timeframe, live) : null,
    recent: recentSetups.map((one) => ({
      time: one.time,
      side: one.side,
      kind: one.kind,
      valid: one.valid,
      rejected: one.rejected,
      entry: one.entry,
      stop_loss: one.stop_loss,
      take_profit: one.take_profit,
      rr: one.rr,
      state: states.get(one) ?? null,
    })),
    no_trade_reason: reason,
  };
}

function stateWord(state: SetupState | undefined): string {
  switch (state) {
    case "missed":
      return "a cél a belépő előtt teljesült (lemaradt, nem üldözzük)";
    case "expired":
      return "lejárt, nem tért vissza a belépőhöz";
    case "filled":
      return "a belépő már betelt (nem üldözzük)";
    case "won":
    case "lost":
      return `már lezárult volna (${state})`;
    default:
      return state ?? "ismeretlen";
  }
}

const num = (value: number | null | undefined) =>
  value === null || value === undefined ? "n/a" : Number(value.toPrecision(8));

export function proposalOf(symbol: string, timeframe: string, setup: SmcSetup): SmcProposal {
  const side = setup.side;
  const word = side === "buy" ? "bullish" : "bearish";
  const structure =
    `${timeframe} ${word} ${setup.kind.toUpperCase()} testzárással (${setup.time}, törött szint ${num(setup.broken_level)}); ` +
    `láb ${num(setup.leg_low)}–${num(setup.leg_high)}, displacement ${setup.displacement_atr} ATR; ` +
    (setup.sweep
      ? `söprés: ${setup.sweep.source === "previous_day" ? "előző napi" : "swing"} szint ${num(setup.sweep.level)}; `
      : "") +
    (setup.fvg ? `FVG ${num(setup.fvg.bottom)}–${num(setup.fvg.top)}; ` : "") +
    (setup.order_block ? `OB ${num(setup.order_block.bottom)}–${num(setup.order_block.top)}; ` : "") +
    `cél: ${setup.target_source === "previous_day" ? "előző napi" : "swing"} likviditás ${num(setup.take_profit)}; ${HTF} trend ${setup.htf_trend}`;
  return {
    symbol,
    side,
    order_type: "limit",
    entry: setup.entry as number,
    stop_loss: setup.stop_loss as number,
    take_profit: setup.take_profit as number,
    timeframes: `${HTF} irány / ${timeframe} struktúra + belépő`,
    structure: structure.slice(0, 800),
    case_for:
      `Szabály-alapú SMC setup: ${setup.sweep ? "likviditás-söprés → " : ""}${setup.kind.toUpperCase()} displacementtel → limit visszatesztelés ` +
      `(${setup.entry_source === "fvg_ce" ? "FVG közepe" : "order block"}) a láb ${side === "buy" ? "discount" : "premium"} felében, ${HTF} trenddel egy irányban. ` +
      `Érvénytelenítés: ${num(setup.stop_loss)} (a láb szélső pontja mögött).`,
    case_against:
      "Az SMC/ICT szabályoknak nincs igazolt edge-e; a backtest (npm run backtest) dönt, nem a minta. A limit lehet, hogy nem telik, " +
      "vagy a cél előbb teljesül. Hírnaptárt ez az eszköz nem ellenőriz. A szabályok számküszöbei saját választások, nem a forrásanyagéi.",
  };
}

export function candidateOf(symbol: string, timeframe: string, setup: SmcSetup): SmcCandidate {
  const parts = [
    `SMC ${timeframe} ${setup.kind.toUpperCase()} ${setup.side}`,
    setup.sweep ? `söprés ${num(setup.sweep.level)}` : null,
    `${setup.entry_source === "fvg_ce" ? "FVG CE" : "OB"} retest`,
    `cél ${setup.target_source === "previous_day" ? "PDH/PDL" : "swing"} likviditás`,
    `H4 ${setup.htf_trend}`,
  ].filter(Boolean);
  return {
    symbol,
    side: setup.side,
    order_type: "limit",
    entry: setup.entry as number,
    stop_loss: setup.stop_loss as number,
    take_profit: setup.take_profit as number,
    setup: parts.join(", ").slice(0, 300),
    detected_at: new Date(setup.time).toISOString(),
  };
}

export function smcSetupsTool(settings: BrokerSettings) {
  return defineTool({
    name: "smc_setups",
    description:
      "The rule-coded smart-money (SMC/ICT) setup on a symbol, from the broker's own bars: a body-close CHoCH or BOS on the " +
      "setup timeframe after a liquidity sweep, with displacement and an open FVG, the H4 EMA trend agreeing; the entry a " +
      "limit at the FVG midpoint (or the order block) in the leg's discount/premium half, the stop beyond the leg's extreme, " +
      "the target the nearest untaken swing or previous-day liquidity, and no setup under 2R. It returns the live setup's " +
      "proposal (to pass unchanged to trade_gate) or why there is none, and the latest breaks with what each failed. " +
      "The rules have no proven edge: a missing setup is NO TRADE, never a reason to make one up.",
    kind: "data",
    parallelSafe: true,
    input: z.object({
      symbol: z
        .string()
        .min(1)
        .max(32)
        .regex(/^[A-Za-z0-9._#-]+$/),
      timeframe: z.enum(["M5", "M15", "M30", "H1"]).default("M15"),
    }),
    output: z.custom<SmcFinding>((value) => !!value && typeof value === "object" && "recent" in value),
    label: ({ symbol, timeframe }) => `${symbol} ${timeframe}`,
    async run({ symbol, timeframe }, { signal }) {
      const finding = await findSmcSetup(settings, symbol, timeframe, signal);
      return {
        payload: finding,
        provenance: {
          source: SOURCE,
          subject: `${finding.symbol} ${timeframe}`,
          as_of: finding.last_time?.slice(0, 10) ?? "",
        },
        summary: finding.proposal
          ? `${finding.symbol} ${timeframe}: ${finding.proposal.side.toUpperCase()} limit ${finding.proposal.entry}, SL ${finding.proposal.stop_loss}, TP ${finding.proposal.take_profit}`
          : `${finding.symbol} ${timeframe}: nincs setup`,
      };
    },
    render: (finding) => smcLines(finding),
  });
}

export function smcLines(finding: SmcFinding): string[] {
  const lines = [
    `${finding.symbol} ${finding.timeframe}: ${finding.bars} bar, utolsó ${finding.last_time}; ${HTF} trend ${finding.htf_trend}`,
  ];
  if (finding.setup && finding.proposal) {
    const s = finding.setup;
    lines.push(
      `ÉLŐ SETUP: ${s.side.toUpperCase()} ${s.kind.toUpperCase()} – limit ${num(s.entry)}, SL ${num(s.stop_loss)}, TP ${num(s.take_profit)}, R:R 1:${s.rr} (lejár ${s.time} után ${DEFAULT_SMC.expiryBars} barral)`,
      `szerkezet: ${finding.proposal.structure}`,
    );
  } else {
    lines.push(`NINCS SETUP: ${finding.no_trade_reason}`);
  }
  if (finding.recent.length) {
    lines.push("legutóbbi törések (legújabb elöl):");
    for (const one of finding.recent)
      lines.push(
        `- ${one.time} ${one.kind.toUpperCase()} ${one.side}: ${one.valid ? `érvényes (belépő ${num(one.entry)}, SL ${num(one.stop_loss)}, TP ${num(one.take_profit)}, 1:${one.rr}; állapot: ${one.state})` : `elbukott – ${one.rejected.join("; ")}`}`,
      );
  }
  return lines;
}
