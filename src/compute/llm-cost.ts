// SPDX-License-Identifier: Apache-2.0
/**
 * What a model call costs, from its usage and the model's list price (USD per million tokens). Prices are
 * Anthropic's first-party rates for the models this project uses; a model not listed costs what
 * TRADINGAGENTS_LLM_PRICE says, else it is counted at the most expensive listed rate, so the cap errs on
 * the safe side.
 */
import type { Usage } from "../contracts/index.js";

export type Price = {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  /** Above this many prompt tokens a call is billed at the `long` rates. */
  longAbove?: number;
  long?: { input: number; output: number };
};

/** USD per million tokens (cache write at 1.25x input, the 5-minute cache). */
export const PRICES: Record<string, Price> = {
  "claude-haiku-5-5": {
    input: 0.1,
    output: 0.5,
    cacheRead: 0.01,
    cacheWrite: 0.125,
    longAbove: 100_000,
    long: { input: 0.5, output: 2.5 },
  },
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
};

/** The price of a model: listed, given, or the dearest listed (an unknown model is never free). */
export function priceOf(model: string, given?: Price): { price: Price; known: boolean } {
  const id = model.replace(/^anthropic[/:]/, "");
  const listed = PRICES[id];
  if (listed) return { price: listed, known: true };
  if (given) return { price: given, known: true };
  return { price: PRICES["claude-opus-5-5"] as Price, known: false };
}

/** The USD cost of one call. Cache reads and writes are part of `inputTokens`. */
export function costOf(usage: Usage, price: Price): number {
  const cacheRead = usage.cacheReadTokens ?? 0;
  const cacheWrite = usage.cacheWriteTokens ?? 0;
  const plain = Math.max(0, usage.inputTokens - cacheRead - cacheWrite);
  const long = price.longAbove !== undefined && price.long && usage.inputTokens > price.longAbove;
  const input = long && price.long ? price.long.input : price.input;
  const output = long && price.long ? price.long.output : price.output;
  return (
    (plain * input +
      cacheRead * price.cacheRead +
      cacheWrite * price.cacheWrite +
      usage.outputTokens * output) /
    1_000_000
  );
}
