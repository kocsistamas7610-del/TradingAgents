// SPDX-License-Identifier: Apache-2.0
/**
 * A model client under a hard spend cap: before each call it checks what today and this month have
 * spent against the caps, and refuses the call once either is reached; after each call it records the
 * call's cost in the ledger. The refusal is an error the run reports, never a silent skip, and the
 * deterministic path (quant_snapshot, the Risk Gate) needs no model, so it keeps working.
 */
import { costOf, type Price, priceOf } from "../compute/llm-cost.js";
import type { ModelChunk, ModelClient, ModelRequest } from "../contracts/index.js";
import type { LlmLedger } from "../store/llm-ledger.js";

export type SpendCaps = { dailyUsd: number; monthlyUsd: number };

export type SpendGuard = {
  ledger: LlmLedger;
  caps: SpendCaps;
  /** A price for a model the list does not have. */
  price?: Price;
  now?: () => Date;
};

export function budgeted(client: ModelClient, role: string, guard: SpendGuard): ModelClient {
  const now = guard.now ?? (() => new Date());
  const { price, known } = priceOf(client.model, guard.price);
  return {
    get model() {
      return client.model;
    },
    get replayKey() {
      return client.replayKey;
    },
    ...(client.keepsReasoning ? { keepsReasoning: client.keepsReasoning } : {}),
    ...(client.settleReplay ? { settleReplay: client.settleReplay } : {}),
    async *stream(request: ModelRequest, signal?: AbortSignal): AsyncIterable<ModelChunk> {
      const spent = await guard.ledger.spent(now());
      const over =
        spent.day >= guard.caps.dailyUsd
          ? `napi keret: ${spent.day.toFixed(2)} / ${guard.caps.dailyUsd} USD`
          : spent.month >= guard.caps.monthlyUsd
            ? `havi keret: ${spent.month.toFixed(2)} / ${guard.caps.monthlyUsd} USD`
            : undefined;
      if (over) {
        yield {
          type: "error",
          error: {
            kind: "provider",
            message: `LLM költségkeret elérve (${over}); nincs több modellhívás. A Risk Gate és a quant modell nélkül fut tovább (npm run gate).`,
            retryable: false,
          },
        };
        return;
      }
      for await (const chunk of client.stream(request, signal)) {
        if (chunk.type === "finish") {
          const usage = chunk.usage;
          await guard.ledger.record({
            time: now().toISOString(),
            model: client.model,
            role,
            input_tokens: usage.inputTokens,
            output_tokens: usage.outputTokens,
            cache_read_tokens: usage.cacheReadTokens ?? 0,
            cache_write_tokens: usage.cacheWriteTokens ?? 0,
            usd: Math.round(costOf(usage, price) * 1e6) / 1e6,
            ...(known ? {} : { price_assumed: true as const }),
          });
        }
        yield chunk;
      }
    },
  };
}
