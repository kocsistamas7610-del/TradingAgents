// SPDX-License-Identifier: Apache-2.0
import { describe, expect, test } from "bun:test";
import { followN4, m15TrendOn, N4, n4Lot, n4Signals, pendingOf, rsiOf } from "../src/compute/scalp-n4.js";
import type { SessionBar } from "../src/compute/session-breakout.js";

const M5 = 5 * 60_000;
/** Day two 11:00 server: past the 300-bar warm-up. */
const DIP = 24 * 60 + 11 * 60;
const COSTS = { point: 0.01, extraSpread: 0, commission: 0, slippage: 0 };

/** A steady uptrend, a three-bar dip on day two at 11:00 server, then whatever `after` says. */
function uptrendWithDip(
  after: (k: number, base: number) => { high: number; low: number; close: number },
): SessionBar[] {
  const bars: SessionBar[] = [];
  const start = Date.UTC(2026, 0, 5); // a Monday
  let price = 2000;
  for (let k = 0; k < 700; k++) {
    const time = new Date(start + k * M5).toISOString();
    const minutes = k * 5;
    let open = price;
    let close = price + 0.5;
    let high = close + 0.2;
    let low = open - 0.2;
    if (minutes >= DIP && minutes < DIP + 15) {
      close = price - 3;
      low = close - 0.2;
      high = open + 0.2;
    } else if (minutes >= DIP + 15) {
      const s = after(k, price);
      open = price;
      ({ high, low, close } = s);
    }
    bars.push({ time, open, high, low, close });
    price = close;
  }
  return bars;
}

describe("XAU_N4 paper scalp", () => {
  test("RSI is 100 on gains only and low after a dip", () => {
    const up = rsiOf([1, 2, 3, 4, 5], 7);
    expect(up[4]).toBe(100);
    const dip = rsiOf([10, 10.5, 11, 9, 8, 7, 6, 5, 4], 7);
    expect(dip[8] as number).toBeLessThan(30);
  });

  test("M15 trend uses only closed M15 bars", () => {
    const bars = uptrendWithDip((_k, p) => ({ high: p + 0.7, low: p - 0.2, close: p + 0.5 }));
    const trend = m15TrendOn(bars);
    expect(trend[0]).toBe(0); // nothing closed yet
    expect(trend[200]).toBe(1);
  });

  test("a dip in an uptrend gives a buy at the next open with a 2R target, and it is followed to TP", () => {
    const bars = uptrendWithDip((_k, p) => ({ high: p + 0.7, low: p - 0.2, close: p + 0.5 }));
    const signals = n4Signals(bars);
    const buy = signals.find((s) => s.side === "buy");
    expect(buy).toBeDefined();
    const s = buy as NonNullable<typeof buy>;
    expect(s.take_profit - s.ref).toBeCloseTo(2 * (s.ref - s.stop_loss), 6);
    const trades = followN4(bars, signals, COSTS);
    expect(trades[0]?.reason).toBe("TP");
    expect(trades[0]?.r as number).toBeCloseTo(
      (s.take_profit - (bars[s.i] as SessionBar).open) / ((bars[s.i] as SessionBar).open - s.stop_loss),
      6,
    );
  });

  test("a bar touching stop and target is a loss; at most four trades a day", () => {
    const bars = uptrendWithDip((_k, p) => ({ high: p + 50, low: p - 50, close: p }));
    const trades = followN4(bars, n4Signals(bars), COSTS);
    for (const t of trades) expect(t.reason === "SL" || t.reason === "END").toBe(true);
    const perDay = new Map<string, number>();
    for (const t of trades) perDay.set(t.day, (perDay.get(t.day) ?? 0) + 1);
    for (const n of perDay.values()) expect(n).toBeLessThanOrEqual(N4.maxPerDay);
  });

  test("a signal on the last closed bar is pending", () => {
    const bars = uptrendWithDip((_k, p) => ({ high: p + 0.7, low: p - 0.2, close: p + 0.5 }));
    const signals = n4Signals(bars);
    const s = signals.find((x) => x.side === "buy") as NonNullable<(typeof signals)[number]>;
    const cut = bars.slice(0, s.i);
    const sig = n4Signals(cut);
    expect(pendingOf(cut, sig, followN4(cut, sig, COSTS))?.side).toBe("buy");
  });

  test("lot: 0.4% of 5000 USD, min 0.01 lot, vetoed above it", () => {
    expect(n4Lot(2000, 1997, 20)).toEqual({ lot: 0.06, risk: 18.42 });
    expect(n4Lot(2000, 1979, 20)).toBeNull();
  });
});
