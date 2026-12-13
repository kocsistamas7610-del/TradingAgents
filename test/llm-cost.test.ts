// SPDX-License-Identifier: Apache-2.0
import { describe, expect, test } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CANDIDATE } from "../src/compute/candidate.js";
import { costOf, PRICES, type Price, priceOf } from "../src/compute/llm-cost.js";
import type { ModelChunk, ModelClient } from "../src/contracts/index.js";
import { budgeted } from "../src/models/budgeted.js";
import { LlmLedger } from "../src/store/llm-ledger.js";

describe("llm cost", () => {
  test("Sonnet 5.5 at list price", () => {
    const { price, known } = priceOf("anthropic/claude-sonnet-5-5");
    expect(known).toBe(true);
    // 100k in, 5k out: 0.2 + 0.05
    expect(costOf({ inputTokens: 100_000, outputTokens: 5_000 }, price)).toBeCloseTo(0.25, 6);
  });

  test("cache reads are cheaper and part of the input", () => {
    const price = PRICES["claude-sonnet-5-5"] as Price;
    const cost = costOf({ inputTokens: 100_000, outputTokens: 0, cacheReadTokens: 80_000 }, price);
    // 20k plain at $2 + 80k read at $0.10
    expect(cost).toBeCloseTo(0.04 + 0.008, 6);
  });

  test("Haiku 5.5 long prompts bill at the long rate", () => {
    const price = PRICES["claude-haiku-5-5"] as Price;
    expect(costOf({ inputTokens: 50_000, outputTokens: 1_000 }, price)).toBeCloseTo(0.0055, 6);
    expect(costOf({ inputTokens: 200_000, outputTokens: 1_000 }, price)).toBeCloseTo(0.1025, 6);
  });

  test("an unknown model is never free", () => {
    const { price, known } = priceOf("some-other-model");
    expect(known).toBe(false);
    expect(price.input).toBe(PRICES["claude-opus-5-5"]?.input);
  });
});

function fakeClient(model: string, usage = { inputTokens: 100_000, outputTokens: 5_000 }) {
  let calls = 0;
  const client: ModelClient = {
    model,
    async *stream(): AsyncIterable<ModelChunk> {
      calls++;
      yield { type: "text", text: "ok" };
      yield { type: "finish", reason: "stop", usage } as ModelChunk;
    },
  } as ModelClient;
  return { client, calls: () => calls };
}

async function drain(client: ModelClient): Promise<ModelChunk[]> {
  const out: ModelChunk[] = [];
  for await (const chunk of client.stream({} as never)) out.push(chunk);
  return out;
}

describe("spend guard", () => {
  test("records each call and refuses once the daily cap is reached", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ledger-"));
    const ledger = new LlmLedger(join(dir, "llm-usage.jsonl"));
    const now = () => new Date("2026-12-14T10:00:00Z");
    const fake = fakeClient("claude-sonnet-5-5");
    const guarded = budgeted(fake.client, "main", { ledger, caps: { dailyUsd: 0.4, monthlyUsd: 50 }, now });

    await drain(guarded); // 0.25
    await drain(guarded); // 0.50, over the cap after this one
    const refused = await drain(guarded);
    expect(fake.calls()).toBe(2);
    expect(refused).toHaveLength(1);
    expect(refused[0]?.type).toBe("error");

    const spent = await ledger.spent(now());
    expect(spent.day).toBeCloseTo(0.5, 6);
    expect(spent.month).toBeCloseTo(0.5, 6);
    const entries = await ledger.entries();
    expect(entries[0]?.role).toBe("main");
    expect(entries[0]?.model).toBe("claude-sonnet-5-5");
  });

  test("the day resets, the month does not", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ledger-"));
    const ledger = new LlmLedger(join(dir, "llm-usage.jsonl"));
    await ledger.record({
      time: "2026-12-13T23:00:00Z",
      model: "claude-sonnet-5-5",
      role: "main",
      input_tokens: 0,
      output_tokens: 0,
      cache_read_tokens: 0,
      cache_write_tokens: 0,
      usd: 1,
    });
    await ledger.record({
      time: "2026-11-30T12:00:00Z",
      model: "claude-haiku-5-5",
      role: "agent:trade-desk",
      input_tokens: 0,
      output_tokens: 0,
      cache_read_tokens: 0,
      cache_write_tokens: 0,
      usd: 5,
    });
    const spent = await ledger.spent(new Date("2026-12-14T08:00:00Z"));
    expect(spent.day).toBe(0);
    expect(spent.month).toBe(1);
  });

  test("the monthly cap refuses too", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ledger-"));
    const ledger = new LlmLedger(join(dir, "llm-usage.jsonl"));
    const fake = fakeClient("claude-haiku-5-5");
    const now = () => new Date("2026-12-14T10:00:00Z");
    await ledger.record({
      time: "2026-12-01T10:00:00Z",
      model: "x",
      role: "main",
      input_tokens: 0,
      output_tokens: 0,
      cache_read_tokens: 0,
      cache_write_tokens: 0,
      usd: 50,
    });
    const out = await drain(
      budgeted(fake.client, "agent:x", { ledger, caps: { dailyUsd: 2, monthlyUsd: 50 }, now }),
    );
    expect(fake.calls()).toBe(0);
    expect(out[0]?.type).toBe("error");
  });
});

describe("candidate", () => {
  test("a detector candidate parses with defaults", () => {
    const c = CANDIDATE.parse({ symbol: "XAUUSD", side: "buy", stop_loss: 2590, take_profit: 2625 });
    expect(c.order_type).toBe("market");
    expect(c.setup).toBe("kézi setup");
  });

  test("a limit candidate needs an entry, and SL/TP are required", () => {
    expect(
      CANDIDATE.safeParse({
        symbol: "XAUUSD",
        side: "buy",
        order_type: "limit",
        stop_loss: 1,
        take_profit: 2,
      }).success,
    ).toBe(false);
    expect(CANDIDATE.safeParse({ symbol: "XAUUSD", side: "sell", take_profit: 2 }).success).toBe(false);
  });
});
