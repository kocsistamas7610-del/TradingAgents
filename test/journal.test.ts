// SPDX-License-Identifier: Apache-2.0
import { describe, expect, test } from "bun:test";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type ClosedTrade,
  journalStats,
  matchTrades,
  performanceOf,
  type SignalRecord,
  statsText,
  tradesCsv,
} from "../src/compute/journal.js";
import { SignalJournal } from "../src/store/signal-journal.js";

function signal(over: Partial<SignalRecord> = {}): SignalRecord {
  return {
    id: "s1",
    time: "2026-12-14T09:00:00Z",
    tool: "trade_gate",
    login: 53193932,
    server: "ICMarketsSC-Demo",
    symbol: "XAUUSD",
    side: "buy",
    order_type: "market",
    decision: "BUY",
    violations: [],
    entry: 2600,
    stop_loss: 2590,
    take_profit: 2625,
    rr: 2.5,
    lot: 0.02,
    risk_amount: 20,
    risk_pct: 0.4,
    htf_trend: "up",
    ltf_stretch_atr: 0.5,
    execution: null,
    ticket: null,
    ...over,
  };
}

function trade(over: Partial<ClosedTrade> = {}): ClosedTrade {
  return {
    position_id: 1,
    symbol: "XAUUSD",
    side: "buy",
    volume: 0.02,
    open_time: "2026-12-14T09:05:00Z",
    close_time: "2026-12-14T12:00:00Z",
    entry_price: 2600.2,
    exit_price: 2625,
    sl: 2590,
    tp: 2625,
    profit: 49.5,
    risk_money: 20,
    magic: null,
    comment: null,
    ...over,
  };
}

describe("matching", () => {
  test("a trade after a passing signal follows it, with its levels", () => {
    const [m] = matchTrades([trade()], [signal()]);
    expect(m?.match).toBe("signal");
    expect(m?.levels_match).toBe(true);
    expect(m?.r).toBe(2.48);
  });

  test("a trade after only NO TRADE is taken against the gate", () => {
    const [m] = matchTrades([trade()], [signal({ decision: "NO TRADE", violations: ["R:R: 1:1.5"] })]);
    expect(m?.match).toBe("against_no_trade");
  });

  test("no signal in the window, or another symbol, is unmatched", () => {
    expect(matchTrades([trade()], [signal({ time: "2026-12-12T09:00:00Z" })])[0]?.match).toBe("unmatched");
    expect(matchTrades([trade()], [signal({ symbol: "BTCUSD" })])[0]?.match).toBe("unmatched");
    expect(matchTrades([trade()], [signal({ time: "2026-12-14T10:00:00Z" })])[0]?.match).toBe("unmatched");
  });

  test("moved levels are noted, a trade without a stop has no R", () => {
    const [moved] = matchTrades([trade({ sl: 2580 })], [signal()]);
    expect(moved?.levels_match).toBe(false);
    const [naked] = matchTrades([trade({ sl: null, risk_money: null })], [signal()]);
    expect(naked?.r).toBeNull();
  });
});

describe("performance", () => {
  const trades = matchTrades(
    [
      trade({ position_id: 1, profit: 50, risk_money: 20, close_time: "2026-12-14T10:00:00Z" }),
      trade({ position_id: 2, profit: -20, risk_money: 20, close_time: "2026-12-14T11:00:00Z" }),
      trade({ position_id: 3, profit: -20, risk_money: 20, close_time: "2026-12-14T12:00:00Z" }),
      trade({
        position_id: 4,
        symbol: "BTCUSD",
        profit: 40,
        risk_money: 20,
        close_time: "2026-12-14T13:00:00Z",
      }),
    ],
    [signal()],
  );

  test("win rate, R, expectancy, profit factor, drawdown", () => {
    const perf = performanceOf(trades, 5000);
    expect(perf.trades).toBe(4);
    expect(perf.win_rate_pct).toBe(50);
    expect(perf.avg_r).toBe(0.63); // (2.5 - 1 - 1 + 2) / 4
    expect(perf.profit_factor).toBe(2.25);
    expect(perf.net).toBe(50);
    expect(perf.expectancy_money).toBe(12.5);
    expect(perf.max_drawdown).toBe(40);
    expect(perf.max_drawdown_pct).toBe(0.79);
  });

  test("stats per symbol, discipline and the small-sample warning", () => {
    const stats = journalStats(
      trades,
      [signal(), signal({ id: "s2", decision: "NO TRADE", violations: ["R:R: x"] })],
      5000,
    );
    expect(Object.keys(stats.by_symbol)).toEqual(["BTCUSD", "XAUUSD"]);
    expect(stats.discipline.followed_signal).toBe(3);
    expect(stats.discipline.unmatched).toBe(1);
    expect(stats.signals.top_violations).toEqual([{ rule: "R:R", count: 1 }]);
    expect(stats.notes[0]).toContain("zaj");
    const text = statsText(stats, "USD");
    expect(text).toContain("profit factor 2.25");
    expect(tradesCsv(trades).split("\n").length).toBe(5);
  });

  test("no losses: profit factor is not a number", () => {
    expect(performanceOf(matchTrades([trade()], []), 5000).profit_factor).toBeNull();
  });
});

describe("signal journal file", () => {
  test("appends and reads back, skipping broken lines", async () => {
    const dir = await mkdtemp(join(tmpdir(), "journal-"));
    const journal = new SignalJournal(join(dir, "sub", "signals.jsonl"));
    expect((await journal.read()).signals).toEqual([]);
    const { id: _, ...entry } = signal();
    await journal.record(entry);
    await journal.record({ ...entry, decision: "NO TRADE" });
    const text = await readFile(journal.path, "utf8");
    await Bun.write(journal.path, `${text}not json\n`);
    const read = await journal.read();
    expect(read.signals.map((one) => one.decision)).toEqual(["BUY", "NO TRADE"]);
    expect(read.skipped).toBe(1);
  });
});
