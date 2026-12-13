// SPDX-License-Identifier: Apache-2.0
import { describe, expect, test } from "bun:test";
import type { Bar } from "../src/compute/market-structure.js";
import { DEFAULT_SMC, followSetup, htfTrendSeries, resample, scanSmc } from "../src/compute/smc.js";
import { backtestSmc, statsOf } from "../src/compute/smc-backtest.js";
import { DEFAULT_POLICY } from "../src/compute/trade-gate.js";
import { parseBarsCsv } from "../src/data/bars-csv.js";
import { Mt5Bridge } from "../src/data/mt5/bridge.js";
import { tradeGateTool } from "../src/tools/broker.js";
import { findSmcSetup } from "../src/tools/smc.js";

const START = Date.UTC(2026, 0, 5);
const M15 = 15 * 60_000;
const at = (k: number) => new Date(START + k * M15).toISOString();

/** A zigzag through `points`, `step` per bar, each turn a lone extreme (so a fractal swing). */
function zigzag(points: number[], step = 0.5, wick = 0.6): Bar[] {
  const bars: Bar[] = [];
  let prev = points[0] as number;
  for (const target of points.slice(1)) {
    const dir = Math.sign(target - prev);
    while (Math.abs(target - prev) > 1e-9) {
      const close = Math.abs(target - prev) < step ? target : prev + dir * step;
      bars.push({
        time: at(bars.length),
        open: prev,
        high: Math.max(prev, close) + wick,
        low: Math.min(prev, close) - wick,
        close,
      });
      prev = close;
    }
    const last = bars.at(-1) as Bar;
    if (dir > 0) last.high += 0.3;
    else last.low -= 0.3;
  }
  return bars;
}

/**
 * A downtrend (two breaks down), a sweep of the last swing low (79.1), a displacement leg leaving an FVG
 * (81.3–83.0) and a body close above the last lower high (84.9): a bullish CHoCH. The lower high at 90.9
 * is the untaken liquidity above.
 */
function bullishChoch(): Bar[] {
  const bars = zigzag([100, 90, 95, 85, 90, 80, 84, 80.5]);
  const add = (open: number, high: number, low: number, close: number) =>
    bars.push({ time: at(bars.length), open, high, low, close });
  add(80.5, 80.8, 79.0, 80.6); // sweep: wick under 79.1, close back above
  add(80.6, 81.3, 80.4, 81.2);
  add(81.2, 84.5, 81.1, 84.3); // displacement
  add(84.3, 86.6, 83.0, 86.3); // closes above the lower high: CHoCH
  for (let k = 0; k < 4; k++) add(86.3, 86.5, 85.9, 86.2);
  return bars;
}

function mirror(bars: readonly Bar[]): Bar[] {
  return bars.map((bar) => ({
    time: bar.time,
    open: -bar.open,
    high: -bar.low,
    low: -bar.high,
    close: -bar.close,
  }));
}

/** A seeded random walk with real-looking candles. */
function randomWalk(count: number, seed = 7): Bar[] {
  let s = seed;
  const rnd = () => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return s / 2147483648;
  };
  const bars: Bar[] = [];
  let price = 2000;
  for (let i = 0; i < count; i++) {
    const open = price;
    const close = open + (rnd() - 0.5) * 6 + (rnd() < 0.03 ? (rnd() - 0.5) * 30 : 0);
    bars.push({
      time: at(i),
      open,
      high: Math.max(open, close) + rnd() * 2,
      low: Math.min(open, close) - rnd() * 2,
      close,
    });
    price = close;
  }
  return bars;
}

describe("scanSmc", () => {
  test("finds the bullish CHoCH with entry at the FVG midpoint, stop under the sweep, target the lower high", () => {
    const { setups } = scanSmc(bullishChoch(), DEFAULT_SMC, () => "up");
    const valid = setups.filter((one) => one.valid);
    expect(valid).toHaveLength(1);
    const setup = valid[0];
    expect(setup?.side).toBe("buy");
    expect(setup?.kind).toBe("choch");
    expect(setup?.sweep?.level).toBeCloseTo(79.1, 6);
    expect(setup?.fvg).toMatchObject({ bottom: 81.3, top: 83 });
    expect(setup?.entry).toBeCloseTo(82.15, 6);
    expect(setup?.stop_loss).toBeLessThan(79.0);
    expect(setup?.take_profit).toBeCloseTo(90.9, 6);
    expect(setup?.rr).toBeGreaterThanOrEqual(2);
  });

  test("the same bars against the higher timeframe are rejected, saying why", () => {
    const { setups } = scanSmc(bullishChoch(), DEFAULT_SMC, () => "down");
    const choch = setups.find((one) => one.kind === "choch");
    expect(choch?.valid).toBe(false);
    expect(choch?.rejected.join(" ")).toContain("HTF trend down");
  });

  test("without a sweep the strict rules refuse it", () => {
    const bars = bullishChoch();
    const sweep = bars.find((bar) => bar.low === 79.0) as Bar;
    sweep.low = 79.5; // no longer under the swing low
    const { setups } = scanSmc(bars, DEFAULT_SMC, () => "up");
    const choch = setups.find((one) => one.kind === "choch");
    expect(choch?.valid).toBe(false);
    expect(choch?.rejected.join(" ")).toContain("söprés");
  });

  test("a target under 2R is NO setup: it is never moved further", () => {
    const { setups } = scanSmc(bullishChoch(), { ...DEFAULT_SMC, minRr: 3 }, () => "up");
    const choch = setups.find((one) => one.kind === "choch");
    expect(choch?.valid).toBe(false);
    expect(choch?.rejected.join(" ")).toContain("a célt nem toljuk ki");
  });

  test("is the mirror image for shorts", () => {
    const up = scanSmc(bullishChoch(), DEFAULT_SMC, () => "up").setups.filter((one) => one.valid);
    const down = scanSmc(mirror(bullishChoch()), DEFAULT_SMC, () => "down").setups.filter((one) => one.valid);
    expect(down).toHaveLength(up.length);
    const [a, b] = [up[0], down[0]];
    expect(b?.side).toBe("sell");
    expect(b?.entry).toBeCloseTo(-(a?.entry as number), 9);
    expect(b?.stop_loss).toBeCloseTo(-(a?.stop_loss as number), 9);
    expect(b?.take_profit).toBeCloseTo(-(a?.take_profit as number), 9);
    expect(b?.fvg?.top).toBeCloseTo(-(a?.fvg?.bottom as number), 9);
  });

  test("never looks ahead: a setup reads the same from the bars up to it as from all of them", () => {
    const bars = randomWalk(3000);
    const params = { ...DEFAULT_SMC, requireSweep: false, htfFilter: "off" as const };
    const full = scanSmc(bars, params).setups;
    expect(full.length).toBeGreaterThan(20);
    for (const cut of [800, 1500, 2200]) {
      const prefix = scanSmc(bars.slice(0, cut), params).setups;
      const same = full.filter((one) => one.index < cut);
      expect(prefix.map((one) => JSON.stringify(one))).toEqual(same.map((one) => JSON.stringify(one)));
    }
  });
});

describe("followSetup", () => {
  const setup = { index: 0, side: "buy" as const, entry: 100, stop_loss: 98, take_profit: 104 };
  const bar = (low: number, high: number): Bar => ({ time: at(0), open: low, high, low, close: high });
  test("fills on a touch, then wins at the target", () => {
    expect(followSetup([bar(101, 102), bar(99.9, 101), bar(101, 104.1)], setup, 10).state).toBe("won");
  });
  test("a bar touching both stop and target is a loss", () => {
    expect(followSetup([bar(101, 102), bar(99.9, 101), bar(97, 105)], setup, 10).state).toBe("lost");
  });
  test("on the fill bar only the stop counts", () => {
    expect(followSetup([bar(101, 102), bar(97.5, 105)], setup, 10).state).toBe("lost");
  });
  test("the target before the fill is missed; no touch in time is expired", () => {
    expect(followSetup([bar(101, 102), bar(101, 104.5)], setup, 10).state).toBe("missed");
    expect(followSetup([bar(101, 102), bar(101, 102), bar(101, 102), bar(99, 102)], setup, 2).state).toBe(
      "expired",
    );
  });
});

describe("backtest", () => {
  test("trades the CHoCH once the price comes back, with costs in R", () => {
    const bars = bullishChoch();
    const add = (low: number, high: number) =>
      bars.push({ time: at(bars.length), open: (low + high) / 2, high, low, close: (low + high) / 2 });
    add(82.0, 84); // fills at 82.15
    add(84, 88);
    add(88, 91); // target 90.9
    const result = backtestSmc(
      bars,
      bars.map(() => "up"),
      { costs: { spread: 0.1, point: 0.01, commissionPerLot: 7, contractSize: 100 } },
    );
    expect(result.trades).toHaveLength(1);
    const trade = result.trades[0];
    expect(trade?.outcome).toBe("won");
    expect(trade?.cost_r).toBeCloseTo((0.1 + 0.07) / (82.15 - (trade?.stop_loss as number)), 3);
    expect(trade?.r).toBeCloseTo((trade?.rr as number) - (trade?.cost_r as number), 2);
    expect(result.stats.wins).toBe(1);
  });

  test("statistics: win rate, break-even, drawdown and losing streak", () => {
    const trade = (r: number, rr = 2) =>
      ({
        side: "buy",
        kind: "choch",
        setup_time: "",
        fill_time: "",
        exit_time: "2026-01-01",
        entry: 1,
        stop_loss: 0,
        take_profit: 3,
        rr,
        outcome: r > 0 ? "won" : "lost",
        cost_r: 0,
        r,
      }) as const;
    const stats = statsOf([trade(2), trade(-1), trade(-1), trade(-1), trade(2)]);
    expect(stats.trades).toBe(5);
    expect(stats.win_rate).toBe(0.4);
    expect(stats.total_r).toBe(1);
    expect(stats.max_drawdown_r).toBe(3);
    expect(stats.longest_losing_streak).toBe(3);
    expect(stats.breakeven_win_rate).toBeCloseTo(1 / 3, 3);
    expect(stats.profit_factor).toBeCloseTo(4 / 3, 2);
  });

  test("the higher timeframe counts only closed buckets", () => {
    const bars = randomWalk(16 * 260);
    const h4 = resample(bars, 240);
    expect(h4).toHaveLength(260);
    const trend = htfTrendSeries(bars, 15, h4, 240);
    // Before 200 closed H4 bars the EMA200 is unknown; the 200th closes at the end of base bar 16*200-1.
    expect(trend[16 * 200 - 2]).toBe("unknown");
    expect(trend[16 * 200 - 1]).not.toBe("unknown");
  });
});

describe("parseBarsCsv", () => {
  test("reads the MT5 export", () => {
    const text =
      "<DATE>\t<TIME>\t<OPEN>\t<HIGH>\t<LOW>\t<CLOSE>\t<TICKVOL>\t<VOL>\t<SPREAD>\n" +
      "2026.12.01\t13:45:00\t2650.10\t2652.00\t2649.50\t2651.20\t812\t0\t12\n" +
      "2026.12.01\t13:30:00\t2649.00\t2650.50\t2648.10\t2650.10\t700\t0\t10\n";
    const bars = parseBarsCsv(text);
    expect(bars).toHaveLength(2);
    expect(bars[0]).toEqual({
      time: "2026-12-01T13:30:00.000Z",
      open: 2649,
      high: 2650.5,
      low: 2648.1,
      close: 2650.1,
      spread: 10,
    });
  });
  test("reads time,open,high,low,close with epoch milliseconds", () => {
    const bars = parseBarsCsv("time,open,high,low,close\n1764597600000,1,2,0.5,1.5\n");
    expect(bars[0]?.time).toBe("2025-12-01T14:00:00.000Z");
    expect(bars[0]?.close).toBe(1.5);
  });
});

describe("smc_setups with the bridge", () => {
  function bridgeWith(m15: Bar[]) {
    // 400 rising H4 bars that all closed before the M15 bars start: an up trend.
    const h4 = Array.from({ length: 400 }, (_, i) => {
      const close = 50 + i * 0.1;
      return {
        time: new Date(START - (400 - i) * 4 * 3_600_000).toISOString(),
        open: close - 0.05,
        high: close + 0.1,
        low: close - 0.1,
        close,
      };
    });
    const last = m15.at(-1) as Bar;
    const fetch = (async (url: string | URL) => {
      const u = new URL(String(url));
      const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
      if (u.pathname === "/bars")
        return json({
          symbol: "XAUUSD",
          timeframe: u.searchParams.get("timeframe"),
          bars: u.searchParams.get("timeframe") === "H4" ? h4 : m15,
        });
      if (u.pathname === "/account")
        return json({
          login: 1,
          server: "ICMarketsSC-Demo",
          trade_mode: "demo",
          currency: "USD",
          balance: 5000,
          equity: 5000,
          day_start_balance: 5000,
          day_pnl: 0,
          peak_equity: 5000,
          trades_today: 0,
          exposure: [],
        });
      if (u.pathname === "/symbol")
        return json({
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
          tick: { bid: last.close - 0.05, ask: last.close, time: last.time },
        });
      return new Response("{}", { status: 404 });
    }) as typeof globalThis.fetch;
    return new Mt5Bridge({ url: "http://bridge", token: "t", fetch });
  }

  test("proposes the pending setup as a limit, and the gate checks it", async () => {
    const bars = bullishChoch();
    const bridge = bridgeWith(bars);
    const finding = await findSmcSetup({ bridge }, "XAUUSD", "M15", AbortSignal.timeout(5000));
    expect(finding.htf_trend).toBe("up");
    expect(finding.proposal).toMatchObject({ side: "buy", order_type: "limit" });
    expect(finding.proposal?.entry).toBeCloseTo(82.15, 6);
    expect(finding.candidate).toMatchObject({ symbol: "XAUUSD", side: "buy", order_type: "limit" });
    expect(finding.candidate?.setup.length).toBeLessThanOrEqual(300);
    const settings = {
      bridge,
      policy: DEFAULT_POLICY,
      execution: "dry-run" as const,
      now: () => new Date(Date.parse((bars.at(-1) as Bar).time) + 30_000),
    };
    const answer = await tradeGateTool(settings).run(
      finding.proposal as NonNullable<typeof finding.proposal>,
      { signal: AbortSignal.timeout(5000) },
    );
    if ("text" in answer) throw new Error(answer.text);
    expect(answer.payload.checks.find((one) => one.rule === "R:R")?.ok).toBe(true);
    expect(answer.payload.checks.find((one) => one.rule === "HTF irány")?.ok).toBe(true);
    expect(answer.payload.report).toContain("Döntés");
  });

  test("says NO TRADE, with the reason, when the latest break failed the rules", async () => {
    const bars = bullishChoch();
    const sweep = bars.find((bar) => bar.low === 79.0) as Bar;
    sweep.low = 79.5;
    const finding = await findSmcSetup(
      { bridge: bridgeWith(bars) },
      "XAUUSD",
      "M15",
      AbortSignal.timeout(5000),
    );
    expect(finding.proposal).toBeNull();
    expect(finding.no_trade_reason).toContain("söprés");
  });
});
