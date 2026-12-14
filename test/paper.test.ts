// SPDX-License-Identifier: Apache-2.0
import { describe, expect, test } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { latestPaper, paperOf, paperPerformance, paperText } from "../src/compute/paper.js";
import type { SessionTrade } from "../src/compute/session-breakout.js";
import { PaperJournal } from "../src/store/paper-journal.js";

const RULE = { id: "BTC_A4", symbol: "BTCUSD", status: "candidate" as const };
const EXTRA = {
  risk_pct: 0.4,
  lot: null,
  risk_amount: null,
  gate_decision: null,
  gate_violations: [],
  gate_late: false,
  source: "backfill" as const,
};
const NOW = new Date("2026-12-14T20:10:00Z");

function trade(over: Partial<SessionTrade> = {}): SessionTrade {
  return {
    day: "2026-12-14",
    side: "sell",
    fill_time: "2026-12-14T16:45:00Z",
    exit_time: "2026-12-14T19:30:00Z",
    entry: 46586.09,
    stop_loss: 47384.19,
    take_profit: 45004.89,
    exit: 45004.89,
    reason: "TP",
    r: 1.97,
    ...over,
  };
}

describe("paper trades", () => {
  test("an open trade has no exit, a closed one does", () => {
    const open = paperOf(trade({ reason: "END", r: -0.2 }), RULE, EXTRA, NOW);
    expect(open.state).toBe("open");
    expect(open.exit).toBeNull();
    expect(open.key).toBe("BTC_A4:2026-12-14");
    const closed = paperOf(trade(), RULE, EXTRA, NOW);
    expect(closed.state).toBe("closed");
    expect(closed.exit).toBe(45004.89);
  });

  test("the journal keeps one trade a key and writes only changes", async () => {
    const dir = await mkdtemp(join(tmpdir(), "paper-"));
    const journal = new PaperJournal(join(dir, "paper.jsonl"));
    expect(await journal.save(paperOf(trade({ reason: "END", r: 0.3 }), RULE, EXTRA, NOW))).toBe(true);
    // the same open trade again (another run, R moved): nothing new
    expect(await journal.save(paperOf(trade({ reason: "END", r: 0.5 }), RULE, EXTRA, NOW))).toBe(false);
    expect(await journal.save(paperOf(trade(), RULE, EXTRA, NOW))).toBe(true);
    expect(await journal.save(paperOf(trade(), RULE, EXTRA, NOW))).toBe(false);
    expect((await journal.lines()).length).toBe(2);
    const trades = await journal.trades();
    expect(trades).toHaveLength(1);
    expect(trades[0]?.state).toBe("closed");
  });

  test("figures in R, open trades counted but not scored, labelled as paper", () => {
    const trades = latestPaper([
      paperOf(trade({ day: "2026-12-10", fill_time: "2026-12-10T16:00:00Z", r: 2 }), RULE, EXTRA, NOW),
      paperOf(
        trade({ day: "2026-12-11", fill_time: "2026-12-11T16:00:00Z", reason: "SL", r: -1 }),
        RULE,
        EXTRA,
        NOW,
      ),
      paperOf(
        trade({ day: "2026-12-12", fill_time: "2026-12-12T16:00:00Z", reason: "EOD", r: -0.5 }),
        RULE,
        EXTRA,
        NOW,
      ),
      paperOf(trade({ reason: "END", r: 0.4 }), RULE, EXTRA, NOW),
    ]);
    const p = paperPerformance(trades);
    expect(p.trades).toBe(3);
    expect(p.open).toBe(1);
    expect(p.total_r).toBe(0.5);
    expect(p.profit_factor).toBeCloseTo(1.33, 2);
    expect(p.max_drawdown_r).toBe(1.5);
    expect(p.total_pct).toBe(0.2);
    expect(p.exits).toEqual({ TP: 1, SL: 1, EOD: 1 });
    const text = paperText(trades);
    expect(text).toContain("NEM valódi demó kötés");
    expect(text).toContain("NYITOTT");
    expect(text).toContain("zaj");
  });
});
