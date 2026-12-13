// SPDX-License-Identifier: Apache-2.0
/**
 * Smart-money (SMC / ICT) setups read from bars by fixed rules, so that a setup is a fact about the
 * bars and not a judgement. The concepts come from the CHoCH, FVG, order-block and pre-trade checklist
 * material the user supplied; every threshold below is this module's own choice (the material gives
 * none), stated in `SmcParams` and tested by the backtest, not taken as proven.
 *
 * The rules, for a long (a short is the mirror image):
 * - Swing (fractal): a bar whose high is above the `fractal` bars on each side. It is known only
 *   `fractal` bars later, and the scan never uses it before then (no look-ahead).
 * - Structure: a candle BODY closing above the latest swing high breaks it (a wick does not). The bias
 *   flips with the breaks: a break against the bias is a CHoCH, one with it a BOS, the first one only
 *   sets the bias. A CHoCH needs a clear prior trend: at least `minTrendBreaks` breaks the other way.
 * - Leg: from the lowest low since the broken swing high to the breaking candle, at most `maxLegBars`.
 * - Displacement: a candle body in the leg of at least `displacementAtr` ATR, and an FVG in the leg.
 * - FVG: low[k] > high[k-2], at least `minFvgAtr` ATR tall, not closed through since.
 * - Liquidity sweep: near the leg's low a candle wicked under a swing low or the previous day's low
 *   that was still untaken, and closed back above it.
 * - Order block: the last down candle before the first displacement candle of the leg.
 * - Entry: a limit at the midpoint (CE) of the leg's highest FVG lying in the discount half of the leg;
 *   failing that the order block's high, if it lies in the discount half.
 * - Stop loss: under the leg's low (and the order block's low), plus `slBufferAtr` ATR.
 * - Take profit: the nearest untaken swing high above the entry, or the previous day's high: the
 *   liquidity the structure gives. Under `minRr` there is no setup: the target is never moved further.
 * - Higher timeframe: the EMA stack trend of the higher timeframe must agree (`htfFilter`).
 * A setup is pending until the price comes back to the entry, and lapses after `expiryBars` bars.
 */
import type { Bar } from "./market-structure.js";

export type Side = "buy" | "sell";
export type HtfTrend = "up" | "down" | "mixed" | "unknown";
export type BreakKind = "choch" | "bos" | "initial";

export type SmcParams = {
  /** Bars on each side of a fractal swing. */
  fractal: number;
  atrPeriod: number;
  /** The leg's largest candle body, in ATRs, at least. */
  displacementAtr: number;
  /** The smallest FVG counted, in ATRs. */
  minFvgAtr: number;
  /** The longest leg, in bars, from its low to the breaking candle. */
  maxLegBars: number;
  /** How many bars around the leg's low a sweep may be found in. */
  sweepWindow: number;
  /** How far back a swing low still counts as liquidity to sweep, in bars. */
  liquidityLookback: number;
  /** Breaks in the prior direction a CHoCH needs (1: any prior bias, 2: a BOS too). */
  minTrendBreaks: number;
  slBufferAtr: number;
  /** Bars after the break in which the entry may fill. */
  expiryBars: number;
  minRr: number;
  /** nearest: the nearest liquidity, NO setup under minRr; first_rr: the nearest that reaches minRr. */
  target: "nearest" | "first_rr";
  /** first_rr only: a target further than this many R is not taken. */
  maxRr: number;
  kinds: readonly ("choch" | "bos")[];
  requireSweep: boolean;
  requireDiscount: boolean;
  /** strict: the higher timeframe trends the same way; not_against: it does not trend the other way. */
  htfFilter: "strict" | "not_against" | "off";
};

export const DEFAULT_SMC: SmcParams = {
  fractal: 2,
  atrPeriod: 14,
  displacementAtr: 1.0,
  minFvgAtr: 0.1,
  maxLegBars: 40,
  sweepWindow: 3,
  liquidityLookback: 150,
  minTrendBreaks: 2,
  slBufferAtr: 0.1,
  expiryBars: 16,
  minRr: 2,
  target: "nearest",
  maxRr: 6,
  kinds: ["choch", "bos"],
  requireSweep: true,
  requireDiscount: true,
  htfFilter: "strict",
};

export type Swing = { index: number; time: string; price: number; type: "high" | "low" };

export type Zone = { index: number; top: number; bottom: number };

export type SmcSetup = {
  side: Side;
  kind: BreakKind;
  /** The bar whose close broke the structure: the setup is known at its close. */
  index: number;
  time: string;
  broken_level: number;
  broken_swing_time: string;
  leg_low: number;
  leg_high: number;
  /** The leg's largest body against the ATR before the leg. */
  displacement_atr: number;
  atr: number;
  fvg: Zone | null;
  order_block: Zone | null;
  sweep: { index: number; time: string; level: number; source: "swing" | "previous_day" } | null;
  entry_source: "fvg_ce" | "order_block" | null;
  entry: number | null;
  stop_loss: number | null;
  take_profit: number | null;
  target_source: "swing" | "previous_day" | null;
  rr: number | null;
  htf_trend: HtfTrend;
  /** Every rule that failed; empty when the setup is valid. */
  rejected: string[];
  valid: boolean;
};

export type ScanResult = { setups: SmcSetup[]; swings: Swing[]; bias: "up" | "down" | "range" };

/** Wilder's ATR at every bar (null until there are `period` true ranges). */
export function atrSeries(bars: readonly Bar[], period: number): (number | null)[] {
  const out: (number | null)[] = new Array(bars.length).fill(null);
  let value: number | null = null;
  let sum = 0;
  for (let i = 1; i < bars.length; i++) {
    const bar = bars[i] as Bar;
    const prev = bars[i - 1] as Bar;
    const tr = Math.max(bar.high - bar.low, Math.abs(bar.high - prev.close), Math.abs(bar.low - prev.close));
    if (i <= period) {
      sum += tr;
      if (i === period) value = sum / period;
    } else if (value !== null) {
      value = (value * (period - 1) + tr) / period;
    }
    out[i] = value;
  }
  return out;
}

/** The previous calendar day's (UTC date of the bar time) high and low at every bar. */
function previousDayLevels(bars: readonly Bar[]): { high: number | null; low: number | null }[] {
  const out: { high: number | null; low: number | null }[] = [];
  let day = "";
  let curHigh = Number.NEGATIVE_INFINITY;
  let curLow = Number.POSITIVE_INFINITY;
  let prevHigh: number | null = null;
  let prevLow: number | null = null;
  for (const bar of bars) {
    const d = bar.time.slice(0, 10);
    if (d !== day) {
      if (day) {
        prevHigh = curHigh;
        prevLow = curLow;
      }
      day = d;
      curHigh = Number.NEGATIVE_INFINITY;
      curLow = Number.POSITIVE_INFINITY;
    }
    out.push({ high: prevHigh, low: prevLow });
    curHigh = Math.max(curHigh, bar.high);
    curLow = Math.min(curLow, bar.low);
  }
  return out;
}

/**
 * Scan the bars once, oldest first, and return every structure break the rules trade (CHoCH and BOS),
 * each read only from the bars up to its own: valid setups and rejected ones with the rules they failed.
 * `htfTrendAt(i)` gives the higher timeframe's trend known at bar i's close.
 */
export function scanSmc(
  bars: readonly Bar[],
  params: SmcParams = DEFAULT_SMC,
  htfTrendAt: (index: number) => HtfTrend = () => "unknown",
): ScanResult {
  const n = params.fractal;
  const atr = atrSeries(bars, params.atrPeriod);
  const pdl = previousDayLevels(bars);
  const swings: Swing[] = [];
  const highs: Swing[] = [];
  const lows: Swing[] = [];
  const broken = new Set<Swing>();
  const setups: SmcSetup[] = [];
  let bias: "up" | "down" | "range" = "range";
  let streak = 0;

  for (let i = 0; i < bars.length; i++) {
    // 1. The swing `n` bars back is now known.
    const j = i - n;
    if (j >= n) {
      const mid = bars[j] as Bar;
      let isHigh = true;
      let isLow = true;
      for (let k = j - n; k <= j + n; k++) {
        if (k === j) continue;
        const other = bars[k] as Bar;
        if (other.high >= mid.high) isHigh = false;
        if (other.low <= mid.low) isLow = false;
      }
      if (isHigh) {
        const swing: Swing = { index: j, time: mid.time, price: mid.high, type: "high" };
        highs.push(swing);
        swings.push(swing);
      }
      if (isLow) {
        const swing: Swing = { index: j, time: mid.time, price: mid.low, type: "low" };
        lows.push(swing);
        swings.push(swing);
      }
    }
    // 2. A body close through the latest swing, either way.
    const bar = bars[i] as Bar;
    for (const dir of [1, -1] as const) {
      const level = dir > 0 ? highs.at(-1) : lows.at(-1);
      if (!level || broken.has(level)) continue;
      if (dir * bar.close <= dir * level.price) continue;
      broken.add(level);
      const want = dir > 0 ? "up" : "down";
      let kind: BreakKind;
      let priorStreak = 0;
      if (bias === want) {
        kind = "bos";
        streak += 1;
      } else if (bias === "range") {
        kind = "initial";
        streak = 1;
      } else {
        kind = "choch";
        priorStreak = streak;
        streak = 1;
      }
      bias = want;
      if (kind === "initial") continue;
      const setup = evaluate(bars, i, dir, kind, level, priorStreak, {
        params,
        atr,
        pdl,
        highs,
        lows,
        htf: htfTrendAt(i),
      });
      if (params.kinds.includes(kind)) setups.push(setup);
    }
  }
  return { setups, swings, bias };
}

type Context = {
  params: SmcParams;
  atr: readonly (number | null)[];
  pdl: readonly { high: number | null; low: number | null }[];
  highs: readonly Swing[];
  lows: readonly Swing[];
  htf: HtfTrend;
};

/**
 * One break read into a setup. The long case is written once: for a short every price is negated
 * (dir = -1), so "above" is "below", a high is a low, and the result is negated back.
 */
function evaluate(
  bars: readonly Bar[],
  i: number,
  dir: 1 | -1,
  kind: BreakKind,
  level: Swing,
  priorStreak: number,
  { params, atr, pdl, highs, lows, htf }: Context,
): SmcSetup {
  const rejected: string[] = [];
  const hi = (k: number) => (dir > 0 ? (bars[k] as Bar).high : -(bars[k] as Bar).low);
  const lo = (k: number) => (dir > 0 ? (bars[k] as Bar).low : -(bars[k] as Bar).high);
  const op = (k: number) => dir * (bars[k] as Bar).open;
  const cl = (k: number) => dir * (bars[k] as Bar).close;
  const px = (value: number) => dir * value;
  /** Swing levels to break and targets (same side), and liquidity to sweep (other side), as transformed. */
  const sameSide = dir > 0 ? highs : lows;
  const otherSide = dir > 0 ? lows : highs;
  const tv = (swing: Swing) => dir * swing.price;

  // The leg: from its low since the broken swing to the breaking candle.
  // The swing's own bar is not part of the leg after it.
  const legFrom = Math.min(level.index + 1, i);
  let legLowIdx = legFrom;
  for (let k = legFrom; k <= i; k++) if (lo(k) < lo(legLowIdx)) legLowIdx = k;
  const legLow = lo(legLowIdx);
  let legHigh = hi(legLowIdx);
  for (let k = legLowIdx; k <= i; k++) legHigh = Math.max(legHigh, hi(k));
  const atrRef = atr[Math.max(0, legLowIdx - 1)] ?? atr[i] ?? null;

  if (kind === "choch" && priorStreak < params.minTrendBreaks)
    rejected.push(`nincs tiszta előző trend (${priorStreak} törés, min ${params.minTrendBreaks})`);
  if (i - legLowIdx > params.maxLegBars)
    rejected.push(`a láb ${i - legLowIdx} bar (max ${params.maxLegBars}): nem displacement`);

  // Displacement: the largest body in the leg, and the FVGs it left.
  let maxBody = 0;
  let firstDisplacement = -1;
  const fvgs: Zone[] = [];
  if (atrRef) {
    for (let k = legLowIdx; k <= i; k++) {
      const body = cl(k) - op(k);
      if (body > maxBody) maxBody = body;
      if (firstDisplacement < 0 && body >= params.displacementAtr * atrRef) firstDisplacement = k;
      if (k >= legLowIdx + 2) {
        const bottom = hi(k - 2);
        const top = lo(k);
        if (top - bottom >= params.minFvgAtr * atrRef) {
          // Still open: no candle since has closed through its far side.
          let open = true;
          for (let m = k + 1; m <= i; m++) if (cl(m) < bottom) open = false;
          if (open) fvgs.push({ index: k - 1, top, bottom });
        }
      }
    }
  } else {
    rejected.push("ATR nem számolható (kevés bar)");
  }
  const displacementAtr = atrRef ? maxBody / atrRef : 0;
  if (atrRef && firstDisplacement < 0)
    rejected.push(
      `nincs displacement (legnagyobb test ${displacementAtr.toFixed(2)} ATR, min ${params.displacementAtr})`,
    );
  if (atrRef && fvgs.length === 0) rejected.push("nincs nyitott FVG a lábban");

  // The order block: the last down candle before the first displacement candle.
  let orderBlock: Zone | null = null;
  if (firstDisplacement >= 0) {
    for (let k = firstDisplacement - 1; k >= Math.max(0, legLowIdx - 3); k--) {
      if (cl(k) < op(k)) {
        orderBlock = { index: k, top: hi(k), bottom: lo(k) };
        break;
      }
    }
  }

  // The liquidity sweep near the leg's low.
  let sweep: SmcSetup["sweep"] = null;
  const from = Math.max(0, legLowIdx - params.sweepWindow);
  const to = Math.min(i, legLowIdx + params.sweepWindow);
  for (let b = from; b <= to && !sweep; b++) {
    const levels: { value: number; source: "swing" | "previous_day" }[] = [];
    for (let s = otherSide.length - 1; s >= 0; s--) {
      const swing = otherSide[s] as Swing;
      if (swing.index + params.fractal >= b) continue; // not known yet at bar b
      if (b - swing.index > params.liquidityLookback) break;
      // Untaken until b: no low under it since.
      let taken = false;
      for (let m = swing.index + 1; m < b; m++) if (lo(m) < tv(swing)) taken = true;
      if (!taken) levels.push({ value: tv(swing), source: "swing" });
    }
    const day = pdl[b];
    const dayLevel = dir > 0 ? day?.low : day?.high;
    if (dayLevel !== null && dayLevel !== undefined) {
      // Untaken earlier the same day.
      const value = px(dayLevel);
      const today = (bars[b] as Bar).time.slice(0, 10);
      let taken = false;
      for (let m = b - 1; m >= 0 && (bars[m] as Bar).time.slice(0, 10) === today; m--)
        if (lo(m) < value) taken = true;
      if (!taken) levels.push({ value, source: "previous_day" });
    }
    for (const one of levels) {
      if (lo(b) < one.value && cl(b) > one.value) {
        sweep = {
          index: b,
          time: (bars[b] as Bar).time,
          level: px(one.value),
          source: one.source,
        };
        break;
      }
    }
  }
  if (params.requireSweep && !sweep) rejected.push("nincs likviditás-söprés a láb alján");

  // The entry: the highest open FVG's midpoint in the discount half, else the order block's high.
  const midpoint = (legLow + legHigh) / 2;
  const inDiscount = (value: number) => !params.requireDiscount || value <= midpoint;
  let entry: number | null = null;
  let entrySource: SmcSetup["entry_source"] = null;
  let fvg: Zone | null = null;
  const candidates = fvgs
    .map((zone) => ({ zone, ce: (zone.top + zone.bottom) / 2 }))
    .filter(({ ce }) => inDiscount(ce))
    .sort((a, b) => b.ce - a.ce);
  if (candidates[0]) {
    fvg = candidates[0].zone;
    entry = candidates[0].ce;
    entrySource = "fvg_ce";
  } else if (orderBlock && inDiscount(orderBlock.top)) {
    entry = orderBlock.top;
    entrySource = "order_block";
  } else if (fvgs.length || orderBlock) {
    rejected.push("sem az FVG közepe, sem az OB nincs a láb discount felében");
  }
  if (!fvg && fvgs.length) fvg = fvgs.at(-1) ?? null;

  // The stop beyond the invalidation: the leg's low (and the order block's), plus a buffer.
  let stop: number | null = null;
  if (atrRef !== null) {
    const floor = Math.min(legLow, orderBlock && entrySource === "order_block" ? orderBlock.bottom : legLow);
    stop = floor - params.slBufferAtr * atrRef;
  }

  // The target: the nearest untaken liquidity above the entry.
  let target: number | null = null;
  let targetSource: SmcSetup["target_source"] = null;
  let rr: number | null = null;
  if (entry !== null && stop !== null && entry > stop) {
    const risk = entry - stop;
    const pool: { value: number; source: "swing" | "previous_day" }[] = [];
    for (let s = sameSide.length - 1; s >= 0; s--) {
      const swing = sameSide[s] as Swing;
      if (swing.index + params.fractal > i) continue;
      if (i - swing.index > params.liquidityLookback) break;
      const value = tv(swing);
      if (value <= entry || value <= legHigh) continue; // under the entry, or already taken by the leg
      let taken = false;
      for (let m = swing.index + 1; m <= i; m++) if (hi(m) >= value) taken = true;
      if (!taken) pool.push({ value, source: "swing" });
    }
    const day = pdl[i];
    const dayLevel = dir > 0 ? day?.high : day?.low;
    if (dayLevel !== null && dayLevel !== undefined) {
      const value = px(dayLevel);
      let taken = false;
      for (
        let m = i;
        m >= 0 && (bars[m] as Bar).time.slice(0, 10) === (bars[i] as Bar).time.slice(0, 10);
        m--
      )
        if (hi(m) >= value) taken = true;
      if (!taken && value > legHigh) pool.push({ value, source: "previous_day" });
    }
    pool.sort((a, b) => a.value - b.value);
    const pick =
      params.target === "nearest"
        ? pool[0]
        : pool.find(
            (one) =>
              (one.value - entry) / risk >= params.minRr - 1e-9 && (one.value - entry) / risk <= params.maxRr,
          );
    if (!pick) {
      rejected.push(
        pool.length
          ? `nincs ${params.minRr}R-t adó likviditási cél ${params.maxRr}R-en belül`
          : "nincs fel nem szedett likviditási cél a belépő felett",
      );
    } else {
      target = pick.value;
      targetSource = pick.source;
      rr = (target - entry) / risk;
      if (rr < params.minRr - 1e-9)
        rejected.push(
          `a legközelebbi likviditás csak 1:${rr.toFixed(2)} (min 1:${params.minRr}); a célt nem toljuk ki`,
        );
    }
  } else if (entry === null && !rejected.some((r) => r.includes("discount"))) {
    rejected.push("nincs belépési zóna (FVG/OB)");
  }

  // The higher timeframe.
  const want = dir > 0 ? "up" : "down";
  const against = dir > 0 ? "down" : "up";
  if (params.htfFilter === "strict" && htf !== want) rejected.push(`HTF trend ${htf} (kell: ${want})`);
  if (params.htfFilter === "not_against" && (htf === against || htf === "unknown"))
    rejected.push(`HTF trend ${htf} a kötés ellen`);

  const zone = (z: Zone | null): Zone | null =>
    z === null
      ? null
      : { index: z.index, top: px(dir > 0 ? z.top : z.bottom), bottom: px(dir > 0 ? z.bottom : z.top) };
  return {
    side: dir > 0 ? "buy" : "sell",
    kind,
    index: i,
    time: (bars[i] as Bar).time,
    broken_level: level.price,
    broken_swing_time: level.time,
    leg_low: dir > 0 ? px(legLow) : px(legHigh),
    leg_high: dir > 0 ? px(legHigh) : px(legLow),
    displacement_atr: Math.round(displacementAtr * 100) / 100,
    atr: atrRef ?? 0,
    fvg: zone(fvg),
    order_block: zone(orderBlock),
    sweep,
    entry_source: entrySource,
    entry: entry === null ? null : px(entry),
    stop_loss: stop === null ? null : px(stop),
    take_profit: target === null ? null : px(target),
    target_source: targetSource,
    rr: rr === null ? null : Math.round(rr * 100) / 100,
    htf_trend: htf,
    rejected,
    valid: rejected.length === 0 && entry !== null && stop !== null && target !== null,
  };
}

/** Where a setup stands after the bars that follow it. */
export type SetupState = "pending" | "filled" | "won" | "lost" | "missed" | "invalidated" | "expired";

/**
 * Follow a setup through the bars after it, conservatively: a limit fills when the price touches the
 * entry; on the bar it fills only the stop counts; a bar that touches both stop and target is a loss;
 * the target reached before the fill is a missed trade; the stop reached before it, an invalidated one.
 */
export function followSetup(
  bars: readonly Bar[],
  setup: Pick<SmcSetup, "index" | "side" | "entry" | "stop_loss" | "take_profit">,
  expiryBars: number,
  until = bars.length - 1,
): { state: SetupState; fill_index: number | null; exit_index: number | null } {
  const { entry, stop_loss: sl, take_profit: tp } = setup;
  if (entry === null || sl === null || tp === null)
    return { state: "invalidated", fill_index: null, exit_index: null };
  const dir = setup.side === "buy" ? 1 : -1;
  const hi = (k: number) => (dir > 0 ? (bars[k] as Bar).high : -(bars[k] as Bar).low);
  const lo = (k: number) => (dir > 0 ? (bars[k] as Bar).low : -(bars[k] as Bar).high);
  const [e, s, t] = [dir * entry, dir * sl, dir * tp];
  let fill: number | null = null;
  for (let k = setup.index + 1; k <= Math.min(until, bars.length - 1); k++) {
    if (fill === null) {
      if (k - setup.index > expiryBars) return { state: "expired", fill_index: null, exit_index: k };
      if (lo(k) <= e) {
        fill = k;
        if (lo(k) <= s) return { state: "lost", fill_index: k, exit_index: k };
        continue;
      }
      if (hi(k) >= t) return { state: "missed", fill_index: null, exit_index: k };
      continue;
    }
    if (lo(k) <= s) return { state: "lost", fill_index: fill, exit_index: k };
    if (hi(k) >= t) return { state: "won", fill_index: fill, exit_index: k };
  }
  return { state: fill === null ? "pending" : "filled", fill_index: fill, exit_index: null };
}

/** Bars grouped into a higher timeframe of `minutes` (UTC buckets), each with the time of its start. */
export function resample(bars: readonly Bar[], minutes: number): Bar[] {
  const out: Bar[] = [];
  const size = minutes * 60_000;
  let bucket = Number.NaN;
  for (const bar of bars) {
    const t = Date.parse(bar.time);
    const b = Math.floor(t / size) * size;
    const last = out.at(-1);
    if (b !== bucket || !last) {
      bucket = b;
      out.push({
        time: new Date(b).toISOString(),
        open: bar.open,
        high: bar.high,
        low: bar.low,
        close: bar.close,
      });
    } else {
      last.high = Math.max(last.high, bar.high);
      last.low = Math.min(last.low, bar.low);
      last.close = bar.close;
    }
  }
  return out;
}

/**
 * The higher timeframe's EMA20/50/200 stack trend known at each base bar's close: only higher-timeframe
 * bars that had closed by then count (a bar starting at T with `htfMinutes` closes at T + htfMinutes).
 */
export function htfTrendSeries(
  base: readonly Bar[],
  baseMinutes: number,
  htf: readonly Bar[],
  htfMinutes: number,
): HtfTrend[] {
  const trends: HtfTrend[] = [];
  const k = (p: number) => 2 / (p + 1);
  const emas: { p: number; v: number | null; sum: number; count: number }[] = [20, 50, 200].map((p) => ({
    p,
    v: null,
    sum: 0,
    count: 0,
  }));
  const htfTrend: HtfTrend[] = [];
  for (const bar of htf) {
    for (const e of emas) {
      e.count += 1;
      if (e.v === null) {
        e.sum += bar.close;
        if (e.count === e.p) e.v = e.sum / e.p;
      } else e.v = bar.close * k(e.p) + e.v * (1 - k(e.p));
    }
    const [a, b, c] = emas.map((e) => e.v);
    if (a == null || b == null || c == null) htfTrend.push("unknown");
    else if (bar.close > a && a > b && b > c) htfTrend.push("up");
    else if (bar.close < a && a < b && b < c) htfTrend.push("down");
    else htfTrend.push("mixed");
  }
  let h = -1;
  for (const bar of base) {
    const closeAt = Date.parse(bar.time) + baseMinutes * 60_000;
    while (h + 1 < htf.length && Date.parse((htf[h + 1] as Bar).time) + htfMinutes * 60_000 <= closeAt) h++;
    trends.push(h >= 0 ? (htfTrend[h] as HtfTrend) : "unknown");
  }
  return trends;
}

export const TIMEFRAME_MINUTES: Record<string, number> = {
  M1: 1,
  M5: 5,
  M15: 15,
  M30: 30,
  H1: 60,
  H4: 240,
  D1: 1440,
};
