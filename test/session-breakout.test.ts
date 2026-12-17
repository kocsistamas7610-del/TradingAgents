// SPDX-License-Identifier: Apache-2.0
import { describe, expect, test } from "bun:test";
import {
  backtestSession,
  dailyContext,
  dataProblem,
  fetchUsable,
  followDay,
  planDay,
  ruleFor,
  SESSION_RULES,
  type SessionBar,
  serverHour,
} from "../src/compute/session-breakout.js";
import { DEFAULT_POLICY, evaluateGate, type SymbolSpec } from "../src/compute/trade-gate.js";

const M15 = 15 * 60_000;
const NO_COST = { point: 0.01, extraSpread: 0, commission: 0, slippage: 0 };

/** `days` flat days at 100 (range 99.5–100.5 inside every bar), then one test day shaped by `shape`. */
function series(
  days: number,
  shape: (hour: number) => { high: number; low: number; close: number },
): SessionBar[] {
  const bars: SessionBar[] = [];
  const start = Date.UTC(2026, 0, 1);
  for (let d = 0; d <= days; d++)
    for (let k = 0; k < 96; k++) {
      const time = new Date(start + (d * 96 + k) * M15).toISOString();
      const h = serverHour(time);
      if (d < days)
        bars.push({ time, open: 100, high: 100.5 + (k % 4) * 0.5, low: 99.5 - (k % 4) * 0.5, close: 100 });
      else {
        const s = shape(h);
        bars.push({ time, open: s.close, high: s.high, low: s.low, close: s.close });
      }
    }
  return bars;
}

const RULE = { ...(SESSION_RULES.BTC_A4 as NonNullable<(typeof SESSION_RULES)["BTC_A4"]>), symbol: "TEST" };

describe("session breakout", () => {
  test("rules: BTC candidate, gold observation, looked up by symbol", () => {
    expect(ruleFor("btcusd")?.status).toBe("candidate");
    expect(ruleFor("XAUUSD")?.status).toBe("observation");
    expect(ruleFor("EURUSD")).toBeNull();
  });

  test("range from the window only, previous day's ATR, stop orders at its edges with 2R targets", () => {
    const bars = series(30, (h) =>
      h >= 10 && h < 16.5 ? { high: 101, low: 99, close: 100 } : { high: 100.2, low: 99.8, close: 100 },
    );
    const ctx = dailyContext(bars);
    const day = (bars.at(-1) as SessionBar).time.slice(0, 10);
    const plan = planDay(bars, RULE, day, ctx);
    expect(plan.skip).toBeNull();
    expect(plan.range).toEqual({ high: 101, low: 99, bars: 26 });
    expect(plan.orders).toEqual([
      { side: "buy", entry: 101, stop_loss: 99, take_profit: 105, rr: 2 },
      { side: "sell", entry: 99, stop_loss: 101, take_profit: 95, rr: 2 },
    ]);
  });

  test("a range wider than the daily ATR is skipped", () => {
    const bars = series(30, (h) =>
      h >= 10 && h < 16.5 ? { high: 110, low: 90, close: 100 } : { high: 100.2, low: 99.8, close: 100 },
    );
    const day = (bars.at(-1) as SessionBar).time.slice(0, 10);
    expect(planDay(bars, RULE, day, dailyContext(bars)).skip).toContain("túl széles");
  });

  test("the range is still forming before its end: no orders", () => {
    const bars = series(30, () => ({ high: 100.5, low: 99.5, close: 100 }));
    const day = (bars.at(-1) as SessionBar).time.slice(0, 10);
    const upTo = bars.findIndex((b) => b.time.startsWith(day) && serverHour(b.time) === 15);
    expect(planDay(bars, RULE, day, dailyContext(bars), upTo).skip).toContain("alakul");
  });

  test("breakout up reaches the 2R target: +2R without costs; closed at the end of day otherwise", () => {
    const win = series(30, (h) =>
      h >= 10 && h < 16.5
        ? { high: 101, low: 99, close: 100 }
        : h === 17
          ? { high: 101.5, low: 100.5, close: 101 }
          : h >= 18 && h < 18.25
            ? { high: 105.5, low: 101, close: 105 }
            : { high: 100.6, low: 100.4, close: 100.5 },
    );
    const day = (win.at(-1) as SessionBar).time.slice(0, 10);
    const trade = followDay(win, RULE, planDay(win, RULE, day, dailyContext(win)), NO_COST);
    expect(trade?.side).toBe("buy");
    expect(trade?.reason).toBe("TP");
    expect(trade?.r).toBeCloseTo(2, 6);

    const flat = series(30, (h) =>
      h >= 10 && h < 16.5
        ? { high: 101, low: 99, close: 100 }
        : h === 17
          ? { high: 101.5, low: 100.5, close: 101 }
          : h >= 17.25
            ? { high: 101.6, low: 101.4, close: 101.5 }
            : { high: 100.6, low: 100.4, close: 100.5 },
    );
    const t2 = followDay(flat, RULE, planDay(flat, RULE, day, dailyContext(flat)), NO_COST);
    expect(t2?.reason).toBe("EOD");
    expect(t2?.exit_time.slice(11, 16)).toBe("22:00");
    expect(t2?.r).toBeCloseTo(0.25, 6);
  });

  test("a bar breaking both sides is skipped (order of touches unknown)", () => {
    const bars = series(30, (h) =>
      h >= 10 && h < 16.5
        ? { high: 101, low: 99, close: 100 }
        : h === 17
          ? { high: 102, low: 98, close: 100 }
          : { high: 100.2, low: 99.8, close: 100 },
    );
    const day = (bars.at(-1) as SessionBar).time.slice(0, 10);
    expect(followDay(bars, RULE, planDay(bars, RULE, day, dailyContext(bars)), NO_COST)).toBeNull();
  });

  test("backtest: one trade a day at most, split into IS/OOS", () => {
    const bars = series(30, (h) =>
      h >= 10 && h < 16.5 ? { high: 101, low: 99, close: 100 } : { high: 100.2, low: 99.8, close: 100 },
    );
    const result = backtestSession(bars, RULE, NO_COST);
    expect(result.all.trades).toBe(result.in_sample.trades + result.out_of_sample.trades);
    expect(new Set(result.trades.map((t) => t.day)).size).toBe(result.trades.length);
  });
});

const BTC: SymbolSpec = {
  name: "BTCUSD",
  digits: 2,
  point: 0.01,
  tick_size: 0.01,
  tick_value: 0.01,
  contract_size: 1,
  volume_min: 0.01,
  volume_max: 100,
  volume_step: 0.01,
  stops_level: 0,
  trade_allowed: true,
};

describe("Risk Gate: stop orders", () => {
  const base = {
    symbol: BTC,
    tick: { bid: 90_000, ask: 90_005, time: "2026-12-14T09:59:50Z" },
    account: {
      login: 1,
      server: "ICMarketsSC-Demo",
      trade_mode: "demo" as const,
      currency: "USD",
      balance: 5000,
      equity: 5000,
      day_start_balance: 5000,
      day_pnl: 0,
      peak_equity: 5000,
      trades_today: 0,
    },
    exposure: [],
    policy: DEFAULT_POLICY,
    now: new Date("2026-12-14T10:00:00Z"),
  };
  test("a buy stop above the ask passes, sized at 0.4% (20 USD: 0.01 lot once the commission is counted)", () => {
    const result = evaluateGate({
      ...base,
      proposal: {
        symbol: "BTCUSD",
        side: "buy",
        order_type: "stop",
        entry: 90_500,
        stop_loss: 89_500,
        take_profit: 92_500,
        risk_pct: 0.4,
      },
    });
    expect(result.decision).toBe("BUY");
    expect(result.lot).toBe(0.01);
  });
  test("a buy stop already below the ask is chasing: NO TRADE", () => {
    const result = evaluateGate({
      ...base,
      proposal: {
        symbol: "BTCUSD",
        side: "buy",
        order_type: "stop",
        entry: 89_900,
        stop_loss: 89_000,
        take_profit: 91_700,
      },
    });
    expect(result.decision).toBe("NO TRADE");
    expect(result.violations.join(" ")).toContain("buy stop az ask felett");
  });
  test("a sell stop must be below the bid", () => {
    const ok = evaluateGate({
      ...base,
      proposal: {
        symbol: "BTCUSD",
        side: "sell",
        order_type: "stop",
        entry: 89_500,
        stop_loss: 90_500,
        take_profit: 87_500,
      },
    });
    expect(ok.decision).toBe("SELL");
  });
});

describe("data checks: missing bars are DATA_ERROR, never NO TRADE", () => {
  /** `days` full days of M15 bars from 2026-01-05 (a Monday), through `until` (server clock). */
  function history(until: string): SessionBar[] {
    const bars: SessionBar[] = [];
    const end = Date.parse(until);
    for (let t = Date.UTC(2025, 10, 1); t <= end; t += M15) {
      const time = new Date(t).toISOString();
      bars.push({ time, open: 100, high: 101, low: 99, close: 100 });
    }
    return bars;
  }
  const BTC = SESSION_RULES.BTC_A4 as NonNullable<(typeof SESSION_RULES)["BTC_A4"]>;
  const XAU = SESSION_RULES.XAU_A3T as NonNullable<(typeof SESSION_RULES)["XAU_A3T"]>;

  test("complete, fresh bars pass", () => {
    expect(dataProblem(history("2026-01-07T16:30:00Z"), BTC, "2026-01-07T16:35:00Z")).toBeNull();
  });

  test("too few bars", () => {
    expect(dataProblem(history("2026-01-07T16:30:00Z").slice(-100), BTC, "2026-01-07T16:35:00Z")).toContain(
      "kevés bar",
    );
  });

  test("history that stops hours ago (terminal still loading) is stale", () => {
    expect(dataProblem(history("2026-01-07T09:00:00Z"), BTC, "2026-01-07T16:35:00Z")).toContain("elavult");
  });

  test("a range window with holes is incomplete", () => {
    const bars = history("2026-01-07T16:30:00Z").filter(
      (bar) => !(bar.time >= "2026-01-07T11:00:00Z" && bar.time < "2026-01-07T13:00:00Z"),
    );
    expect(dataProblem(bars, BTC, "2026-01-07T16:35:00Z")).toContain("hiányos range: 18/26");
  });

  test("the follow-up run after the forced close is checked too", () => {
    expect(dataProblem(history("2026-01-07T17:00:00Z"), BTC, "2026-01-07T22:05:00Z")).toContain("elavult");
  });

  test("gold at the weekend and any rule outside its session are not checked", () => {
    expect(dataProblem(history("2026-01-09T23:45:00Z"), XAU, "2026-01-10T17:35:00Z")).toBeNull();
    expect(dataProblem(history("2026-01-06T09:00:00Z"), BTC, "2026-01-07T08:00:00Z")).toBeNull();
  });

  test("fetchUsable retries until the data is fine, then gives up with the problem", async () => {
    let calls = 0;
    const waits: number[] = [];
    const sleep = async (ms: number) => {
      waits.push(ms);
    };
    const ok = await fetchUsable(
      async () => ++calls,
      (n) => (n < 3 ? "still loading" : null),
      { attempts: 4, waitMs: 10, sleep },
    );
    expect(ok).toEqual({ value: 3, problem: null, tries: 3 });
    expect(waits).toEqual([10, 10]);
    const bad = await fetchUsable(
      async () => {
        throw new Error("boom");
      },
      () => null,
      { attempts: 2, waitMs: 1, sleep },
    );
    expect(bad.problem).toContain("boom");
    expect(bad.tries).toBe(2);
  });
});
