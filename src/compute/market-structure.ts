// SPDX-License-Identifier: Apache-2.0
/**
 * A deterministic read of one timeframe's bars: trend from the EMA stack, volatility as ATR, the recent
 * swing high and low, and how far the last close is stretched from its mean (in ATRs), so a stretched
 * candle is named rather than chased.
 */

export type Bar = { time: string; open: number; high: number; low: number; close: number };

export type Structure = {
  bars: number;
  last_close: number | null;
  ema20: number | null;
  ema50: number | null;
  ema200: number | null;
  atr14: number | null;
  /** up: close > EMA20 > EMA50 > EMA200; down: the mirror; mixed otherwise; unknown with too few bars. */
  trend: "up" | "down" | "mixed" | "unknown";
  swing_high: number | null;
  swing_low: number | null;
  /** (close - EMA20) / ATR14: beyond ±2 the candle is stretched. */
  stretch_atr: number | null;
  stretched: boolean;
};

/** The exponential moving average of `values` over `period`, seeded with the first period's mean. */
export function ema(values: readonly number[], period: number): number | null {
  if (period <= 0 || values.length < period) return null;
  let mean = 0;
  for (let i = 0; i < period; i++) mean += values[i] ?? 0;
  let value = mean / period;
  const k = 2 / (period + 1);
  for (let i = period; i < values.length; i++) value = (values[i] ?? value) * k + value * (1 - k);
  return value;
}

/** Wilder's average true range over `period`. */
export function atr(bars: readonly Bar[], period = 14): number | null {
  if (bars.length < period + 1) return null;
  const ranges: number[] = [];
  for (let i = 1; i < bars.length; i++) {
    const bar = bars[i];
    const prev = bars[i - 1];
    if (!bar || !prev) continue;
    ranges.push(
      Math.max(bar.high - bar.low, Math.abs(bar.high - prev.close), Math.abs(bar.low - prev.close)),
    );
  }
  let value = ranges.slice(0, period).reduce((sum, range) => sum + range, 0) / period;
  for (let i = period; i < ranges.length; i++) value = (value * (period - 1) + (ranges[i] ?? value)) / period;
  return value;
}

export function structureOf(bars: readonly Bar[], swingLookback = 20): Structure {
  const closes = bars.map((bar) => bar.close);
  const last = closes.at(-1) ?? null;
  const e20 = ema(closes, 20);
  const e50 = ema(closes, 50);
  const e200 = ema(closes, 200);
  const range = atr(bars, 14);
  let trend: Structure["trend"] = "unknown";
  if (last !== null && e20 !== null && e50 !== null && e200 !== null) {
    if (last > e20 && e20 > e50 && e50 > e200) trend = "up";
    else if (last < e20 && e20 < e50 && e50 < e200) trend = "down";
    else trend = "mixed";
  }
  // The swing is read before the last bar, so the bar being judged does not define its own level.
  const window = bars.slice(Math.max(0, bars.length - 1 - swingLookback), -1);
  const swingHigh = window.length ? Math.max(...window.map((bar) => bar.high)) : null;
  const swingLow = window.length ? Math.min(...window.map((bar) => bar.low)) : null;
  const stretch = last !== null && e20 !== null && range ? (last - e20) / range : null;
  return {
    bars: bars.length,
    last_close: last,
    ema20: e20,
    ema50: e50,
    ema200: e200,
    atr14: range,
    trend,
    swing_high: swingHigh,
    swing_low: swingLow,
    stretch_atr: stretch === null ? null : Math.round(stretch * 100) / 100,
    stretched: stretch !== null && Math.abs(stretch) > 2,
  };
}

/**
 * Whether the timeframes, highest first, agree: aligned when every one trends the same way; with the
 * highest one trending and the lower ones mixed, a pullback in that trend; else conflict or unknown.
 */
export function alignmentOf(trends: readonly Structure["trend"][]): {
  alignment: "aligned_up" | "aligned_down" | "pullback_up" | "pullback_down" | "conflict" | "unknown";
  bias: "buy" | "sell" | "none";
} {
  if (!trends.length || trends.includes("unknown")) return { alignment: "unknown", bias: "none" };
  const [top, ...rest] = trends;
  if (top === "up" || top === "down") {
    if (rest.every((trend) => trend === top))
      return { alignment: `aligned_${top}`, bias: top === "up" ? "buy" : "sell" };
    const opposed = top === "up" ? "down" : "up";
    if (!rest.includes(opposed)) return { alignment: `pullback_${top}`, bias: top === "up" ? "buy" : "sell" };
  }
  return { alignment: "conflict", bias: "none" };
}
