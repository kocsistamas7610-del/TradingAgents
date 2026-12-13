// SPDX-License-Identifier: Apache-2.0
import { describe, expect, test } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_POLICY } from "../src/compute/trade-gate.js";
import { Mt5Bridge } from "../src/data/mt5/bridge.js";
import { SignalJournal } from "../src/store/signal-journal.js";
import {
  type BrokerSettings,
  demoOrderTool,
  journalStatsTool,
  quantSnapshotTool,
  tradeGateTool,
} from "../src/tools/broker.js";

const NOW = new Date("2026-12-14T10:00:00Z");

/** A bridge answering from fixed data, recording what was posted. */
function fakeBridge(account: Record<string, unknown> = {}) {
  const posted: unknown[] = [];
  // An uptrend with swings, so the last candle is not stretched from its mean.
  const bars = Array.from({ length: 300 }, (_, i) => {
    const close = 2400 + i * 0.3 + 3 * Math.sin(i * 0.7);
    return { time: "2026-12-13T00:00:00Z", open: close, high: close + 2, low: close - 2, close };
  });
  const fetch = (async (url: string | URL, init?: RequestInit) => {
    const path = new URL(String(url)).pathname;
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
    if (path === "/account")
      return json({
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
        exposure: [],
        ...account,
      });
    if (path === "/symbol")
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
        tick: { bid: 2599.8, ask: 2600, time: "2026-12-14T09:59:50Z" },
      });
    if (path === "/bars") return json({ symbol: "XAUUSD", timeframe: "H1", bars });
    if (path === "/history")
      return json({
        login: 123,
        server: "ICMarketsSC-Demo",
        trade_mode: "demo",
        currency: "USD",
        balance: 5_030,
        from: "2026-11-14T10:00:00Z",
        through: "2026-12-14T10:00:00Z",
        trades: [
          {
            position_id: 9,
            symbol: "XAUUSD",
            side: "buy",
            volume: 0.04,
            open_time: "2026-12-14T10:01:00Z",
            close_time: "2026-12-14T12:00:00Z",
            entry_price: 2600,
            exit_price: 2625,
            sl: 2590,
            tp: 2625,
            profit: 30,
            risk_money: 40,
            magic: null,
            comment: null,
          },
        ],
      });
    if (path === "/order") {
      posted.push(JSON.parse(String(init?.body)));
      return json({ ok: true, retcode: 10009, order: 77 });
    }
    return new Response("{}", { status: 404 });
  }) as typeof globalThis.fetch;
  return { bridge: new Mt5Bridge({ url: "http://bridge", token: "t", fetch }), posted };
}

const PROPOSAL = {
  symbol: "XAUUSD",
  side: "buy" as const,
  order_type: "market" as const,
  stop_loss: 2590,
  take_profit: 2625,
  timeframes: "H4/H1/M15",
  structure: "s",
  case_for: "f",
  case_against: "a",
};
const context = { signal: new AbortController().signal };

function settings(bridge: Mt5Bridge, execution: BrokerSettings["execution"]): BrokerSettings {
  return { bridge, policy: DEFAULT_POLICY, execution, now: () => NOW };
}

describe("broker tools", () => {
  test("trade_gate reads the broker and writes the block", async () => {
    const { bridge } = fakeBridge();
    const answer = await tradeGateTool(settings(bridge, "dry-run")).run(PROPOSAL, context);
    expect(answer.payload.decision).toBe("BUY");
    expect(answer.payload.lot).toBe(0.03);
    expect(answer.payload.report).toContain("### Döntés: `BUY`");
  });

  test("demo_order in dry-run sends nothing", async () => {
    const { bridge, posted } = fakeBridge();
    const answer = await demoOrderTool(settings(bridge, "dry-run")).run(PROPOSAL, context);
    expect(posted).toEqual([]);
    expect(answer.payload.report).toContain("DRY-RUN");
  });

  test("demo_order in demo mode sends the gate's lot with SL and TP", async () => {
    const { bridge, posted } = fakeBridge();
    await demoOrderTool(settings(bridge, "demo")).run(PROPOSAL, context);
    expect(posted).toEqual([
      expect.objectContaining({
        symbol: "XAUUSD",
        side: "buy",
        volume: 0.03,
        sl: 2590,
        tp: 2625,
        expected_login: 123,
      }),
    ]);
  });

  test("an intraday close time goes to the bridge with the order", async () => {
    const { bridge, posted } = fakeBridge();
    const answer = await demoOrderTool(settings(bridge, "demo")).run(
      { ...PROPOSAL, close_by: "2026-12-14T20:00:00Z" },
      context,
    );
    expect(posted).toEqual([
      expect.objectContaining({ close_by: "2026-12-14T20:00:00.000Z", sl: 2590, tp: 2625 }),
    ]);
    expect(answer.payload.report).toContain("nap végi zárás 2026-12-14 20:00 UTC");
  });

  test("a sell against the H4 uptrend is NO TRADE", async () => {
    const { bridge, posted } = fakeBridge();
    const answer = await demoOrderTool(settings(bridge, "demo")).run(
      { ...PROPOSAL, side: "sell", stop_loss: 2610, take_profit: 2575 },
      context,
    );
    expect(posted).toEqual([]);
    expect(answer.payload.violations.join(" ")).toContain("HTF irány");
  });

  test("demo_order never sends to a live account", async () => {
    const { bridge, posted } = fakeBridge({ trade_mode: "real", server: "ICMarketsSC-Live" });
    const answer = await demoOrderTool(settings(bridge, "demo")).run(PROPOSAL, context);
    expect(posted).toEqual([]);
    expect(answer.payload.decision).toBe("NO TRADE");
  });

  test("quant_snapshot aligns timeframes from the broker's bars", async () => {
    const { bridge } = fakeBridge();
    const answer = await quantSnapshotTool(settings(bridge, "dry-run")).run(
      { symbol: "XAUUSD", timeframes: ["H4", "H1", "M15"] },
      context,
    );
    expect(answer.payload.alignment).toBe("aligned_up");
    expect(answer.payload.stop_distances.length).toBe(3);
  });

  test("without a bridge there is no broker data", async () => {
    const tool = tradeGateTool(settings(new Mt5Bridge({}), "demo"));
    await expect(tool.run(PROPOSAL, context)).rejects.toThrow(/not configured/);
  });

  test("every gate run is journalled, and closed trades are matched to it", async () => {
    const { bridge } = fakeBridge();
    const journal = new SignalJournal(join(await mkdtemp(join(tmpdir(), "j-")), "signals.jsonl"));
    const withJournal = { ...settings(bridge, "dry-run"), journal };
    await tradeGateTool(withJournal).run(PROPOSAL, context);
    await tradeGateTool(withJournal).run({ ...PROPOSAL, take_profit: 2605 }, context);
    const { signals } = await journal.read();
    expect(signals.map((one) => one.decision)).toEqual(["BUY", "NO TRADE"]);
    expect(signals[0]).toMatchObject({ login: 123, lot: 0.03, htf_trend: "up" });
    const answer = await journalStatsTool(withJournal).run({ days: 30 }, context);
    if ("text" in answer && !("payload" in answer)) throw new Error("no payload");
    expect(answer.payload.overall.trades).toBe(1);
    expect(answer.payload.discipline.followed_signal).toBe(1);
    expect(answer.payload.start_balance).toBe(5_000);
    expect(answer.payload.overall.avg_r).toBe(0.75);
  });
});
