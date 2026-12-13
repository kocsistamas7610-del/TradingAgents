// SPDX-License-Identifier: Apache-2.0
import { describe, expect, test } from "bun:test";
import { eodCloseAt } from "../src/compute/candidate.js";
import { alignmentOf, type Bar, structureOf } from "../src/compute/market-structure.js";
import {
  type AccountState,
  DEFAULT_POLICY,
  evaluateGate,
  floorToStep,
  type GateInput,
  policyOf,
  type SymbolSpec,
} from "../src/compute/trade-gate.js";
import { tradeReport } from "../src/compute/trade-report.js";
import { brokerFromEnv } from "../src/config/broker.js";

const NOW = new Date("2026-12-14T10:00:00Z");

// XAUUSD on IC Markets: 2 digits, 100 oz a lot, so 0.01 moves 1 USD a lot.
const GOLD: SymbolSpec = {
  name: "XAUUSD",
  digits: 2,
  point: 0.01,
  tick_size: 0.01,
  tick_value: 1,
  contract_size: 100,
  volume_min: 0.01,
  volume_max: 100,
  volume_step: 0.01,
  stops_level: 0,
  trade_allowed: true,
};

const ACCOUNT: AccountState = {
  login: 123,
  server: "ICMarketsSC-Demo",
  trade_mode: "demo",
  currency: "USD",
  balance: 10_000,
  equity: 10_000,
  day_start_balance: 10_000,
  day_pnl: 0,
  peak_equity: 10_000,
  trades_today: 0,
};

function input(over: Partial<GateInput> = {}, proposal: Partial<GateInput["proposal"]> = {}): GateInput {
  return {
    proposal: {
      symbol: "XAUUSD",
      side: "buy",
      order_type: "market",
      stop_loss: 2590,
      take_profit: 2625,
      ...proposal,
    },
    symbol: GOLD,
    tick: { bid: 2599.8, ask: 2600, time: "2026-12-14T09:59:50Z" },
    account: ACCOUNT,
    exposure: [],
    policy: DEFAULT_POLICY,
    now: NOW,
    ...over,
  };
}

const failed = (result: ReturnType<typeof evaluateGate>) =>
  result.checks.filter((c) => !c.ok).map((c) => c.rule);

describe("Risk Gate", () => {
  test("a clean buy passes and is sized from the stop and 0.4% risk", () => {
    const result = evaluateGate(input());
    expect(failed(result)).toEqual([]);
    expect(result.decision).toBe("BUY");
    expect(result.entry).toBe(2600);
    expect(result.rr).toBe(2.5);
    // 10 USD stop = 1000 ticks × 1 USD = 1000 USD/lot + 7 commission; 40 USD budget → 0.03 lot.
    expect(DEFAULT_POLICY.risk_pct).toBe(0.4);
    expect(result.loss_per_lot).toBe(1007);
    expect(result.lot).toBe(0.03);
    expect(result.risk_amount).toBeLessThanOrEqual(40);
    expect(result.close_by).toBeNull();
  });

  test("an intraday close time must be real and leave room for the trade", () => {
    const ok = evaluateGate(input({}, { close_by: "2026-12-14T20:00:00Z" }));
    expect(failed(ok)).toEqual([]);
    expect(ok.close_by).toBe("2026-12-14T20:00:00.000Z");
    expect(failed(evaluateGate(input({}, { close_by: "2026-12-14T10:10:00Z" })))).toEqual(["Nap végi zárás"]);
    expect(failed(evaluateGate(input({}, { close_by: "2026-12-14T09:00:00Z" })))).toEqual(["Nap végi zárás"]);
    expect(failed(evaluateGate(input({}, { close_by: "ma este" })))).toEqual(["Nap végi zárás"]);
    const report = tradeReport(
      ok,
      { timeframes: "H4", structure: "x", case_for: "x", case_against: "x" },
      DEFAULT_POLICY,
      "teszt",
    );
    expect(report).toContain("Nap végi zárás:** 2026-12-14 20:00 UTC");
  });

  test("eodCloseAt gives today's UTC time and refuses a bad one", () => {
    expect(eodCloseAt(NOW, "20:00")).toBe("2026-12-14T20:00:00.000Z");
    expect(() => eodCloseAt(NOW, "25:00")).toThrow();
  });

  test("R:R below 2 is NO TRADE", () => {
    const result = evaluateGate(input({}, { take_profit: 2615 }));
    expect(result.decision).toBe("NO TRADE");
    expect(failed(result)).toContain("R:R");
  });

  test("stop on the wrong side is NO TRADE", () => {
    const result = evaluateGate(input({}, { stop_loss: 2610 }));
    expect(result.decision).toBe("NO TRADE");
    expect(failed(result)).toContain("SL/TP oldala");
  });

  test("a live account is refused whatever else holds", () => {
    expect(evaluateGate(input({ account: { ...ACCOUNT, trade_mode: "real" } })).decision).toBe("NO TRADE");
    expect(evaluateGate(input({ account: { ...ACCOUNT, server: "ICMarketsSC-Live07" } })).decision).toBe(
      "NO TRADE",
    );
  });

  test("daily loss and drawdown breakers stop new entries", () => {
    const day = evaluateGate(input({ account: { ...ACCOUNT, day_pnl: -200, equity: 9_800 } }));
    expect(failed(day)).toContain("Napi veszteség limit");
    const dd = evaluateGate(
      input({ account: { ...ACCOUNT, equity: 9_490, peak_equity: 10_000, balance: 9_490 } }),
    );
    expect(failed(dd)).toContain("Drawdown limit");
  });

  test("no grid, no averaging: anything open on the symbol blocks", () => {
    const result = evaluateGate(
      input({ exposure: [{ symbol: "xauusd", side: "buy", volume: 0.02, kind: "position" }] }),
    );
    expect(failed(result)).toContain("Nincs grid/átlagolás");
  });

  test("more risk than the policy is NO TRADE, not silently reduced", () => {
    const result = evaluateGate(input({}, { risk_pct: 1 }));
    expect(failed(result)).toContain("Kockázat %");
  });

  test("a stale quote is NO TRADE", () => {
    const result = evaluateGate(input({ tick: { bid: 2599.8, ask: 2600, time: "2026-12-12T20:00:00Z" } }));
    expect(failed(result)).toContain("Friss árfolyam");
  });

  test("a spread too wide for the stop is NO TRADE", () => {
    const result = evaluateGate(input({ tick: { bid: 2598, ask: 2600, time: "2026-12-14T09:59:50Z" } }));
    expect(failed(result)).toContain("Spread");
  });

  test("when even the minimum lot risks too much it is NO TRADE", () => {
    const result = evaluateGate(
      input({ account: { ...ACCOUNT, balance: 500, equity: 500, day_start_balance: 500, peak_equity: 500 } }),
    );
    expect(result.decision).toBe("NO TRADE");
    expect(failed(result)).toContain("Lotméret");
    expect(result.lot).toBeNull();
  });

  test("a sell limit must sit above the bid, with TP < entry < SL", () => {
    const ok = evaluateGate(
      input({}, { side: "sell", order_type: "limit", entry: 2610, stop_loss: 2620, take_profit: 2585 }),
    );
    expect(ok.decision).toBe("SELL");
    const below = evaluateGate(
      input({}, { side: "sell", order_type: "limit", entry: 2590, stop_loss: 2600, take_profit: 2560 }),
    );
    expect(failed(below)).toContain("Belépő");
  });

  test("structure: not against the higher trend, not chasing a stretched candle", () => {
    const structure = { htf: "H4", htf_trend: "up" as const, ltf: "M15", ltf_stretch_atr: 0.8 };
    expect(evaluateGate(input({ structure })).decision).toBe("BUY");
    expect(failed(evaluateGate(input({ structure: { ...structure, htf_trend: "down" } })))).toContain(
      "HTF irány",
    );
    expect(failed(evaluateGate(input({ structure: { ...structure, htf_trend: "unknown" } })))).toContain(
      "HTF irány",
    );
    expect(failed(evaluateGate(input({ structure: { ...structure, ltf_stretch_atr: 2.6 } })))).toContain(
      "Nem üldözés",
    );
    // A sell is not chasing when the candle is stretched up.
    const sell = evaluateGate(
      input(
        { structure: { ...structure, htf_trend: "mixed", ltf_stretch_atr: 2.6 } },
        { side: "sell", stop_loss: 2610, take_profit: 2575 },
      ),
    );
    expect(failed(sell)).toEqual([]);
  });

  test("trades per day cap", () => {
    expect(failed(evaluateGate(input({ account: { ...ACCOUNT, trades_today: 3 } })))).toContain(
      "Napi kötésszám",
    );
  });
});

describe("policy", () => {
  test("can be tightened but never loosened past the rulebook", () => {
    const { policy, notes } = policyOf({
      risk_pct: 3,
      min_rr: 1.2,
      daily_loss_limit_pct: 10,
      max_drawdown_pct: 20,
    });
    expect(policy.risk_pct).toBe(1);
    expect(policy.min_rr).toBe(2);
    expect(policy.daily_loss_limit_pct).toBe(2);
    expect(policy.max_drawdown_pct).toBe(5);
    expect(notes.length).toBe(4);
    expect(policyOf({ risk_pct: 0.25, min_rr: 3 }).policy).toMatchObject({ risk_pct: 0.25, min_rr: 3 });
  });

  test("execution is a dry run unless exactly demo", () => {
    expect(brokerFromEnv({}).execution).toBe("dry-run");
    expect(brokerFromEnv({ TRADINGAGENTS_EXECUTION: "live" }).execution).toBe("dry-run");
    expect(brokerFromEnv({ TRADINGAGENTS_EXECUTION: "Demo" }).execution).toBe("demo");
    expect(brokerFromEnv({ TRADINGAGENTS_RISK_PCT: "5" }).policy.risk_pct).toBe(1);
  });

  test("lot rounding has no float noise", () => {
    expect(floorToStep(0.0499999, 0.01)).toBe(0.04);
    expect(floorToStep(0.3, 0.1)).toBe(0.3);
    expect(floorToStep(1.239, 0.01)).toBe(1.23);
  });
});

describe("report", () => {
  test("writes the rulebook's block with the gate's figures", () => {
    const result = evaluateGate(input());
    const text = tradeReport(
      result,
      { timeframes: "H4/H1/M15", structure: "s", case_for: "f", case_against: "a" },
      DEFAULT_POLICY,
      "dry-run",
    );
    expect(text).toContain("### Döntés: `BUY`");
    expect(text).toContain("**Kockázat / Hozam (R:R):** 1:2.50");
    expect(text).toContain("0.03 lot");
    const no = tradeReport(
      evaluateGate(input({}, { take_profit: 2601 })),
      { timeframes: "", structure: "", case_for: "", case_against: "" },
      DEFAULT_POLICY,
      "x",
    );
    expect(no).toContain("NO TRADE");
    expect(no).toContain("megbukott szabályok");
  });
});

describe("market structure", () => {
  const trending = (n: number, step: number): Bar[] =>
    Array.from({ length: n }, (_, i) => {
      const close = 100 + i * step;
      return {
        time: `t${i}`,
        open: close - step,
        high: close + 0.5,
        low: close - 0.5 - Math.abs(step),
        close,
      };
    });

  test("an uptrend reads up, a downtrend down", () => {
    expect(structureOf(trending(260, 0.2)).trend).toBe("up");
    expect(structureOf(trending(260, -0.2)).trend).toBe("down");
    expect(structureOf(trending(100, 0.2)).trend).toBe("unknown");
  });

  test("alignment across timeframes", () => {
    expect(alignmentOf(["up", "up", "up"])).toEqual({ alignment: "aligned_up", bias: "buy" });
    expect(alignmentOf(["down", "mixed", "mixed"])).toEqual({ alignment: "pullback_down", bias: "sell" });
    expect(alignmentOf(["up", "down", "up"]).bias).toBe("none");
    expect(alignmentOf(["up", "unknown"]).alignment).toBe("unknown");
  });
});
