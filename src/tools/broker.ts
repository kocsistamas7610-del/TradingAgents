// SPDX-License-Identifier: Apache-2.0
/**
 * The IC Markets demo tools, served by the MT5 bridge: the account and its circuit breakers, a symbol's
 * bars read into structure, the deterministic Risk Gate, and controlled demo execution.
 *
 * The gate and the order tool read the account, the symbol and the quote themselves, at the time of the
 * call: a model's figures for balance, price or size are never taken. Execution is a dry run unless
 * TRADINGAGENTS_EXECUTION=demo, and even then an order goes only to an account the broker reports as
 * demo, only with its stop loss and take profit, and only after the gate passes.
 */
import { z } from "zod";
import { journalStats, matchTrades, type SignalRecord, statsText } from "../compute/journal.js";
import { alignmentOf, type Bar, type Structure, structureOf } from "../compute/market-structure.js";
import { paperPerformance, paperText } from "../compute/paper.js";
import {
  type AccountState,
  type Exposure,
  evaluateGate,
  type GateResult,
  type Policy,
  type Proposal,
} from "../compute/trade-gate.js";
import { tradeReport } from "../compute/trade-report.js";
import type { BridgeAccount, BridgeSymbol, Mt5Bridge } from "../data/mt5/bridge.js";
import type { PaperJournal } from "../store/paper-journal.js";
import type { SignalJournal } from "../store/signal-journal.js";
import { smcSetupsTool } from "./smc.js";
import { defineTool, type Tool } from "./tool.js";

export type ExecutionMode = "dry-run" | "demo";

export type BrokerSettings = {
  bridge: Mt5Bridge;
  policy: Policy;
  /** What was held back when the policy was read, said with each gate result. */
  policyNotes?: readonly string[];
  execution: ExecutionMode;
  now?: () => Date;
  /** Where every gate run is recorded; nothing is recorded when unset. */
  journal?: SignalJournal;
  /** The dry-run's paper trades, shown beside the real ones and never mixed in. */
  paper?: PaperJournal;
};

const SOURCE = "MT5 bridge (IC Markets demo)";

const SYMBOL_NAME = z
  .string()
  .min(1)
  .max(32)
  .regex(/^[A-Za-z0-9._#-]+$/)
  .describe("The broker's symbol as MT5 names it, such as XAUUSD, EURUSD or BTCUSD");

const PROPOSAL = z.object({
  symbol: SYMBOL_NAME,
  side: z.enum(["buy", "sell"]),
  order_type: z
    .enum(["market", "limit", "stop"])
    .default("market")
    .describe(
      "market enters at the live ask (buy) or bid (sell); limit at `entry` (better than the price); stop at `entry` (beyond the price, a breakout). demo_order does not send stop orders yet.",
    ),
  entry: z.number().positive().optional().describe("The limit or stop price; ignored for a market order"),
  stop_loss: z.number().positive().describe("The fixed stop loss at the invalidation level"),
  take_profit: z.number().positive().describe("The take profit at a level the structure gives"),
  risk_pct: z
    .number()
    .positive()
    .max(1)
    .optional()
    .describe("Percent of the account to risk; the policy's default (0.4) when left out"),
  close_by: z
    .string()
    .datetime({ offset: true })
    .optional()
    .describe(
      "Intraday strategies only: the end-of-day close (ISO time, UTC). The trade is closed at market then if SL/TP were not hit; SL and TP stay fixed in the order",
    ),
  timeframes: z
    .string()
    .min(1)
    .max(300)
    .describe("HTF / MTF / LTF read, e.g. 'H4 up / H1 pullback / M15 BOS'"),
  structure: z
    .string()
    .min(1)
    .max(800)
    .describe("Trend, key levels and liquidity, and the lower-timeframe confirmation"),
  case_for: z.string().min(1).max(800).describe("The strongest reasons for the trade, with its invalidation"),
  case_against: z.string().min(1).max(800).describe("The strongest reasons against: traps, events, risks"),
});

type ProposalInput = z.output<typeof PROPOSAL>;

type GatePayload = GateResult & { report: string; policy_notes: string[] };
const GATE_OUT = z.custom<GatePayload>(
  (value) => !!value && typeof value === "object" && "decision" in value && "report" in value,
);
const ORDER_OUT = z.custom<
  GatePayload & { execution: ExecutionMode; order: unknown; broker_answer: unknown }
>((value) => !!value && typeof value === "object" && "decision" in value && "execution" in value);

/** The broker tools, each reading the bridge at the time of its call. */
export function brokerTools(settings: BrokerSettings): Tool[] {
  return [
    brokerAccountTool(settings),
    brokerBarsTool(settings),
    quantSnapshotTool(settings),
    smcSetupsTool(settings),
    tradeGateTool(settings),
    demoOrderTool(settings),
    journalStatsTool(settings),
  ];
}

function accountState(account: BridgeAccount): AccountState {
  const { exposure: _, margin_free: __, leverage: ___, server_time: ____, ...state } = account;
  return state;
}

function exposureOf(account: BridgeAccount): Exposure[] {
  return account.exposure.map(({ symbol, side, volume, kind }) => ({ symbol, side, volume, kind }));
}

export function brokerAccountTool({ bridge, policy, now = () => new Date() }: BrokerSettings) {
  return defineTool({
    name: "broker_account",
    description:
      "The IC Markets demo account as MT5 reports it now: whether it is a demo account, balance, equity, the day's P/L " +
      "against the daily loss limit, the drawdown from peak equity against its limit, trades today, and every open " +
      "position and pending order. Read it first: a tripped breaker means NO TRADE for the day.",
    kind: "data",
    parallelSafe: true,
    input: z.object({}),
    async run(_input, { signal }) {
      const account = await bridge.account(signal);
      const dayPct =
        account.day_start_balance > 0 ? (account.day_pnl / account.day_start_balance) * 100 : null;
      const ddPct =
        account.peak_equity > 0
          ? (Math.max(0, account.peak_equity - account.equity) / account.peak_equity) * 100
          : null;
      const demo = account.trade_mode === "demo" && /demo/i.test(account.server);
      const payload = {
        ...account,
        is_demo: demo,
        day_pnl_pct: dayPct === null ? null : Math.round(dayPct * 100) / 100,
        drawdown_pct: ddPct === null ? null : Math.round(ddPct * 100) / 100,
        daily_breaker_tripped: dayPct === null || dayPct <= -policy.daily_loss_limit_pct,
        drawdown_breaker_tripped: ddPct === null || ddPct >= policy.max_drawdown_pct,
        trades_left_today: Math.max(0, policy.max_trades_per_day - account.trades_today),
        policy,
      };
      return {
        payload,
        provenance: { source: SOURCE, subject: `${account.login}@${account.server}`, as_of: isoDay(now()) },
        summary: `${demo ? "DEMO" : "NEM DEMO"} ${account.login}: equity ${account.equity} ${account.currency}, napi ${payload.day_pnl_pct}%, DD ${payload.drawdown_pct}%`,
      };
    },
  });
}

const TIMEFRAMES = ["M5", "M15", "M30", "H1", "H4", "D1"] as const;

export function brokerBarsTool({ bridge, now = () => new Date() }: BrokerSettings) {
  return defineTool({
    name: "broker_bars",
    description:
      "A symbol's bars from the IC Markets demo feed (the broker's own CFD prices, which the order is executed at), " +
      "read into structure: EMA20/50/200 trend, ATR14, the swing high and low of the last 20 bars, and how stretched " +
      "the last close is from EMA20 in ATRs (beyond 2 is stretched: do not chase). Call it once per timeframe " +
      "(e.g. H4 for direction, H1 for structure, M15 for the entry).",
    kind: "data",
    parallelSafe: true,
    input: z.object({
      symbol: SYMBOL_NAME,
      timeframe: z.enum(TIMEFRAMES),
      count: z.number().int().min(50).max(500).default(300),
    }),
    label: ({ symbol, timeframe }) => `${symbol} ${timeframe}`,
    async run({ symbol, timeframe, count }, { signal }) {
      const answer = await bridge.bars(symbol, timeframe, count, signal);
      const bars: Bar[] = answer.bars;
      const structure = structureOf(bars);
      return {
        payload: { symbol: answer.symbol, timeframe, structure, last_bars: bars.slice(-12) },
        provenance: {
          source: SOURCE,
          subject: `${answer.symbol} ${timeframe}`,
          as_of: bars.at(-1)?.time.slice(0, 10) ?? isoDay(now()),
        },
        summary: `${answer.symbol} ${timeframe}: trend ${structure.trend}, ATR ${fmt(structure.atr14)}, stretch ${structure.stretch_atr ?? "n/a"} ATR`,
      };
    },
    render: ({ symbol, timeframe, structure, last_bars }) =>
      structureLines(symbol, timeframe, structure, last_bars),
  });
}

export function quantSnapshotTool({ bridge, now = () => new Date() }: BrokerSettings) {
  return defineTool({
    name: "quant_snapshot",
    description:
      "The rulebook's quantitative step (checklist 3), computed in code from the broker's own bars: for 2 to 4 " +
      "timeframes, highest first (default H4, H1, M15), each one's EMA20/50/200 trend, ATR14 and stretch; whether " +
      "they align (aligned_up/down, pullback_up/down in the higher trend, conflict); the live spread against the " +
      "lowest timeframe's ATR; and ATR-based stop distances (1x, 1.5x, 2x ATR of the middle timeframe) to set the " +
      "stop beyond the invalidation level, never closer than the noise. Conflict or unknown alignment favours NO TRADE.",
    kind: "data",
    parallelSafe: true,
    input: z.object({
      symbol: SYMBOL_NAME,
      timeframes: z.array(z.enum(TIMEFRAMES)).min(2).max(4).default(["H4", "H1", "M15"]),
    }),
    output: QUANT_OUT,
    label: ({ symbol, timeframes }) => `${symbol} ${timeframes.join("/")}`,
    async run({ symbol, timeframes }, { signal }) {
      const [spec, ...answers] = await Promise.all([
        bridge.symbol(symbol, signal),
        ...timeframes.map((timeframe) => bridge.bars(symbol, timeframe, 300, signal)),
      ]);
      const frames = answers.map((answer, i) => ({
        timeframe: timeframes[i] ?? answer.timeframe,
        structure: structureOf(answer.bars),
      }));
      const payload = quantPayload(spec, frames);
      return {
        payload,
        provenance: {
          source: SOURCE,
          subject: spec.name,
          as_of: spec.tick.time.slice(0, 10) || isoDay(now()),
        },
        summary: `${spec.name}: ${payload.alignment}, bias ${payload.bias}, spread ${payload.spread_to_ltf_atr ?? "n/a"} × LTF ATR`,
      };
    },
    render: (payload) => [
      `${payload.symbol} bid ${payload.bid} ask ${payload.ask} (quote ${payload.quote_time}), spread ${payload.spread_points} points = ${payload.spread_to_ltf_atr ?? "n/a"} × lowest-timeframe ATR`,
      `alignment: ${payload.alignment}; bias: ${payload.bias}`,
      ...(payload.stretched_on.length
        ? [`stretched (|close − EMA20| > 2 ATR) on: ${payload.stretched_on.join(", ")}: do not chase`]
        : []),
      `ATR stop distances (middle timeframe): ${payload.stop_distances.map((one) => `${one.atr_multiple}× = ${one.distance} (${one.points} pt)`).join(", ") || "n/a"}`,
      ...payload.frames.flatMap((frame) => [
        "",
        ...structureLines(payload.symbol, frame.timeframe, frame.structure, []).slice(0, 5),
      ]),
    ],
  });
}

function quantPayload(spec: BridgeSymbol, frames: { timeframe: string; structure: Structure }[]) {
  const { alignment, bias } = alignmentOf(frames.map((frame) => frame.structure.trend));
  const spread = spec.tick.ask - spec.tick.bid;
  const lowAtr = frames.at(-1)?.structure.atr14 ?? null;
  const midAtr = frames[Math.floor(frames.length / 2)]?.structure.atr14 ?? null;
  const points = (value: number | null) =>
    value === null || !(spec.point > 0) ? null : Math.round(value / spec.point);
  return {
    symbol: spec.name,
    bid: spec.tick.bid,
    ask: spec.tick.ask,
    quote_time: spec.tick.time,
    spread_points: points(spread),
    spread_to_ltf_atr: lowAtr ? Math.round((spread / lowAtr) * 1000) / 1000 : null,
    alignment,
    bias,
    stretched_on: frames.filter((frame) => frame.structure.stretched).map((frame) => frame.timeframe),
    stop_distances: midAtr
      ? [1, 1.5, 2].map((multiple) => ({
          atr_multiple: multiple,
          distance: Number((midAtr * multiple).toFixed(spec.digits)),
          points: points(midAtr * multiple),
        }))
      : [],
    frames,
  };
}

type QuantPayload = ReturnType<typeof quantPayload>;
const QUANT_OUT = z.custom<QuantPayload>(
  (value) => !!value && typeof value === "object" && "alignment" in value,
);

/** The timeframes the gate reads the structure on: direction, and the entry candle. */
const GATE_HTF = "H4";
const GATE_LTF = "M15";

/** Read the broker, run the gate. */
async function gate(
  { bridge, policy }: BrokerSettings,
  input: ProposalInput,
  now: Date,
  signal: AbortSignal,
): Promise<{
  result: GateResult;
  account: BridgeAccount;
  symbol: BridgeSymbol;
  structure: { htf_trend: Structure["trend"]; ltf_stretch_atr: number | null };
}> {
  const [account, symbol, htf, ltf] = await Promise.all([
    bridge.account(signal),
    bridge.symbol(input.symbol, signal),
    bridge.bars(input.symbol, GATE_HTF, 300, signal),
    bridge.bars(input.symbol, GATE_LTF, 300, signal),
  ]);
  const htfStructure = structureOf(htf.bars);
  const ltfStructure = structureOf(ltf.bars);
  const proposal: Proposal = {
    symbol: input.symbol,
    side: input.side,
    order_type: input.order_type,
    entry: input.entry,
    stop_loss: input.stop_loss,
    take_profit: input.take_profit,
    risk_pct: input.risk_pct,
    close_by: input.close_by,
  };
  const result = evaluateGate({
    proposal,
    symbol,
    tick: symbol.tick,
    account: accountState(account),
    exposure: exposureOf(account),
    policy,
    now,
    structure: {
      htf: GATE_HTF,
      htf_trend: htfStructure.trend,
      ltf: GATE_LTF,
      ltf_stretch_atr: ltfStructure.stretch_atr,
    },
  });
  return {
    result,
    account,
    symbol,
    structure: { htf_trend: htfStructure.trend, ltf_stretch_atr: ltfStructure.stretch_atr },
  };
}

/**
 * Write the run to the signal journal. A journal that cannot be written never stops the decision; the
 * run says so instead.
 */
async function journalRun(
  settings: BrokerSettings,
  run: Awaited<ReturnType<typeof gate>>,
  tool: SignalRecord["tool"],
  at: Date,
  ticket: number | null,
): Promise<string[]> {
  if (!settings.journal) return [];
  const { result, account, structure } = run;
  try {
    await settings.journal.record({
      time: at.toISOString(),
      tool,
      login: account.login,
      server: account.server,
      symbol: result.symbol,
      side: result.side,
      order_type: result.order_type,
      decision: result.decision,
      violations: result.violations,
      entry: result.entry,
      stop_loss: result.stop_loss,
      take_profit: result.take_profit,
      rr: result.rr,
      lot: result.lot,
      risk_amount: result.risk_amount,
      risk_pct: result.risk_pct,
      htf_trend: structure.htf_trend,
      ltf_stretch_atr: structure.ltf_stretch_atr,
      close_by: result.close_by,
      execution: tool === "demo_order" ? settings.execution : null,
      ticket,
    });
    return [];
  } catch (error) {
    return [
      `a jelzésnapló nem írható (${settings.journal.path}): ${error instanceof Error ? error.message : String(error)}`,
    ];
  }
}

const GATE_DESCRIPTION =
  "The Risk Gate: checks a trade proposal against the IC Markets demo rulebook in code, not by judgement. It reads " +
  "the account, symbol and live quote itself and checks: demo account, fresh quote, fixed SL and TP on the right " +
  "sides, R:R >= 2.0, not against the H4 trend, no chasing a candle stretched over 2 ATR on M15, spread against the stop, daily loss limit (-2%), drawdown limit (-5%), trades per day, no " +
  "other position or order on the symbol (no grid, no averaging), the risk budget (0.4% default until validated, 1% cap), and an intraday strategy's end-of-day close time. It " +
  "sizes the lot from the stop distance and the risk, and writes the rulebook's mandatory output block. Its decision " +
  "is final: BUY or SELL only when every rule holds, otherwise NO TRADE.";

export function tradeGateTool(settings: BrokerSettings) {
  const now = settings.now ?? (() => new Date());
  return defineTool({
    name: "trade_gate",
    description: `${GATE_DESCRIPTION} It places nothing; demo_order does, after running the same gate.`,
    kind: "data",
    parallelSafe: true,
    input: PROPOSAL,
    output: GATE_OUT,
    label: ({ symbol, side, stop_loss, take_profit }) =>
      `${symbol} ${side.toUpperCase()} SL ${stop_loss} TP ${take_profit}`,
    async run(input, { signal }) {
      const at = now();
      const run = await gate(settings, input, at, signal);
      const { result } = run;
      const journalNotes = await journalRun(settings, run, "trade_gate", at, null);
      const action =
        result.decision === "NO TRADE"
          ? `NO TRADE – ${result.violations.join("; ")}`
          : `Ellenőrzésen átment. Megbízás: ${input.order_type === "market" ? "piaci" : input.order_type} ${result.side.toUpperCase()} ${result.lot} lot ${result.symbol}, SL ${result.stop_loss}, TP ${result.take_profit}${eodText(result.close_by)} – a demo_order küldi (${settings.execution === "demo" ? "demo végrehajtás engedélyezve" : "dry-run mód: nem küld megbízást"}).`;
      const report = tradeReport(result, input, settings.policy, action);
      return {
        payload: { ...result, policy_notes: [...(settings.policyNotes ?? []), ...journalNotes], report },
        provenance: { source: SOURCE, subject: result.symbol, as_of: isoDay(at) },
        summary: `${result.decision} ${result.symbol}${result.rr !== null ? ` R:R 1:${result.rr}` : ""}${result.lot !== null ? `, ${result.lot} lot` : ""}`,
      };
    },
    render: (payload) => gateLines(payload),
  });
}

export function demoOrderTool(settings: BrokerSettings) {
  const now = settings.now ?? (() => new Date());
  return defineTool({
    name: "demo_order",
    description:
      "Places one order on the IC Markets DEMO account, only when the user asks: it runs trade_gate's checks again on " +
      "the same proposal and sends only if they all pass, with the gate's lot, SL and TP. In dry-run (the default) it " +
      "shows the order it would send and sends nothing. Never to an account that is not demo.",
    kind: "data",
    parallelSafe: false,
    input: PROPOSAL,
    output: ORDER_OUT,
    label: ({ symbol, side }) => `${symbol} ${side.toUpperCase()}`,
    async run(input, { signal }) {
      const at = now();
      const run = await gate(settings, input, at, signal);
      const { result, account } = run;
      const stopOrder = result.order_type === "stop";
      const order =
        result.decision !== "NO TRADE" &&
        result.lot !== null &&
        result.entry !== null &&
        result.order_type !== "stop"
          ? {
              symbol: result.symbol,
              side: result.side,
              order_type: result.order_type,
              volume: result.lot,
              price: result.entry,
              sl: result.stop_loss,
              tp: result.take_profit,
              expected_login: account.login,
              comment: "TradingAgents RiskGate",
              ...(result.close_by ? { close_by: result.close_by } : {}),
            }
          : null;
      let action: string;
      let sent: unknown = null;
      let ticket: number | null = null;
      if (stopOrder && result.decision !== "NO TRADE") {
        action =
          "NEM KÜLDTEM – stop (kitörési) megbízást a demo_order még nem küld: ehhez OCO-kezelés kell (ha az egyik oldal betelik, a másikat törölni kell). A szekció-kitörés stratégia egyelőre csak dry-run megfigyelés.";
      } else if (!order) {
        action = `NO TRADE – nem küldtem megbízást. Ok: ${result.violations.join("; ")}`;
      } else if (settings.execution !== "demo") {
        action = `DRY-RUN – nem küldtem megbízást. Ezt küldeném: ${describeOrder(order)}. Éles demó végrehajtáshoz: TRADINGAGENTS_EXECUTION=demo és a bridge-en TA_BRIDGE_ALLOW_ORDERS=1.`;
      } else {
        const answer = await settings.bridge.order(order, signal);
        sent = answer;
        ticket = answer.ok ? (answer.order ?? answer.deal ?? null) : null;
        action = answer.ok
          ? `ELKÜLDVE a demó számlára (${account.login}@${account.server}): ${describeOrder(order)}; ticket ${answer.order ?? answer.deal ?? "n/a"}, retcode ${answer.retcode ?? "n/a"}.`
          : `A bróker/bridge ELUTASÍTOTTA: ${answer.error ?? answer.comment ?? "ismeretlen ok"} (retcode ${answer.retcode ?? "n/a"}). Nincs nyitott pozíció ebből.`;
      }
      const journalNotes = await journalRun(settings, run, "demo_order", at, ticket);
      const report = tradeReport(result, input, settings.policy, action);
      return {
        payload: {
          ...result,
          execution: settings.execution,
          order,
          broker_answer: sent,
          policy_notes: [...(settings.policyNotes ?? []), ...journalNotes],
          report,
        },
        provenance: { source: SOURCE, subject: result.symbol, as_of: isoDay(at) },
        summary: action.split(" – ")[0]?.split(":")[0] ?? action,
      };
    },
    render: (payload) => gateLines(payload),
  });
}

function describeOrder(order: {
  side: string;
  order_type: string;
  volume: number;
  symbol: string;
  price: number;
  sl: number;
  tp: number;
  close_by?: string;
}) {
  return `${order.order_type} ${order.side.toUpperCase()} ${order.volume} lot ${order.symbol} @ ${order.price}, SL ${order.sl}, TP ${order.tp}${eodText(order.close_by ?? null)}`;
}

/** The end-of-day close, in words, when there is one. */
function eodText(closeBy: string | null): string {
  return closeBy ? `, nap végi zárás ${closeBy.slice(0, 16).replace("T", " ")} UTC (SL/TP fix marad)` : "";
}

function gateLines(payload: GatePayload): string[] {
  return [
    `decision: ${payload.decision}`,
    ...(payload.policy_notes.length
      ? ["policy notes:", ...payload.policy_notes.map((note) => `- ${note}`)]
      : []),
    "checks:",
    ...payload.checks.map((check) => `- [${check.ok ? "OK" : "FAIL"}] ${check.rule}: ${check.detail}`),
    "",
    "The rulebook's output block, to be given to the user as it stands (the figures are the gate's):",
    payload.report,
  ];
}

function structureLines(
  symbol: string,
  timeframe: string,
  structure: Structure,
  bars: readonly Bar[],
): string[] {
  return [
    `${symbol} ${timeframe}, ${structure.bars} bars`,
    `trend (EMA stack): ${structure.trend}`,
    `last close ${fmt(structure.last_close)}; EMA20 ${fmt(structure.ema20)}, EMA50 ${fmt(structure.ema50)}, EMA200 ${fmt(structure.ema200)}`,
    `ATR14 ${fmt(structure.atr14)}; stretch from EMA20 ${structure.stretch_atr ?? "n/a"} ATR${structure.stretched ? " (STRETCHED: do not chase)" : ""}`,
    `swing high ${fmt(structure.swing_high)}, swing low ${fmt(structure.swing_low)} (last 20 bars before the last)`,
    "last bars (time UTC, open, high, low, close):",
    ...bars.map((bar) => `${bar.time} ${bar.open} ${bar.high} ${bar.low} ${bar.close}`),
  ];
}

function fmt(value: number | null): string {
  return value === null ? "n/a" : Number(value.toPrecision(8)).toString();
}

function isoDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** The journal's figures: closed demo trades from the broker matched to the recorded gate runs. */
export async function readJournal(settings: BrokerSettings, days: number, signal?: AbortSignal) {
  const history = await settings.bridge.history(days, signal);
  const read = settings.journal ? await settings.journal.read() : { signals: [], skipped: 0 };
  const since = Date.parse(history.from);
  // Only the runs on the account the bridge is locked to, in the window (a day earlier, for the match).
  const signals = read.signals.filter(
    (one) =>
      (one.login === null || one.login === history.login) && Date.parse(one.time) >= since - 86_400_000,
  );
  const matched = matchTrades(history.trades, signals);
  const net = matched.reduce((total, trade) => total + trade.profit, 0);
  const stats = journalStats(
    matched,
    signals.filter((one) => Date.parse(one.time) >= since),
    history.balance - net,
  );
  if (!settings.journal)
    stats.notes.push("nincs jelzésnapló beállítva: a kötések nem párosíthatók jelzésekhez");
  if (read.skipped) stats.notes.push(`${read.skipped} olvashatatlan sor a jelzésnaplóban kihagyva`);
  return { history, matched, stats };
}

export function journalStatsTool(settings: BrokerSettings) {
  return defineTool({
    name: "journal_stats",
    description:
      "The trade journal: the demo account's closed trades in the last N days from MT5 history, each matched to the " +
      "Risk Gate run it followed (or flagged as taken against NO TRADE or with no signal), with win rate, average R, " +
      "expectancy, profit factor and max drawdown, overall, for signal-following trades only, and per symbol, plus " +
      "discipline counts; and, apart and labelled as paper, the dry-run's paper trades in R. Under 30 trades the figures are noise: say so.",
    kind: "data",
    parallelSafe: true,
    input: z.object({ days: z.number().int().min(1).max(365).default(30) }),
    label: ({ days }) => `${days} nap`,
    async run({ days }, { signal }) {
      const { history, stats } = await readJournal(settings, days, signal);
      const paper = settings.paper ? await settings.paper.trades() : [];
      return {
        payload: {
          login: history.login,
          currency: history.currency,
          ...stats,
          paper: paperPerformance(paper),
          text: `${statsText(stats, history.currency)}\n\n${paperText(paper)}`,
        },
        provenance: {
          source: SOURCE,
          subject: `${history.login}@${history.server}`,
          as_of: history.through.slice(0, 10),
        },
        summary: `${stats.overall.trades} kötés, win rate ${stats.overall.win_rate_pct ?? "n/a"}%, expectancy ${stats.overall.expectancy_r ?? "n/a"} R`,
      };
    },
  });
}
