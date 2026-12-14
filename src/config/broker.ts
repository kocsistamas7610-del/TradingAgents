// SPDX-License-Identifier: Apache-2.0
/** The IC Markets demo broker setup, from the environment. */

import { dirname, join } from "node:path";
import { policyOf } from "../compute/trade-gate.js";
import { Mt5Bridge } from "../data/mt5/bridge.js";
import { PaperJournal } from "../store/paper-journal.js";
import { SignalJournal } from "../store/signal-journal.js";
import type { BrokerSettings, ExecutionMode } from "../tools/broker.js";
import { ENV } from "./env.js";
import { homeDir } from "./paths.js";

/**
 * The bridge, the policy and the execution mode. Execution is a dry run unless the variable says exactly
 * `demo`: any other value, a typo included, stays a dry run.
 */
export function brokerFromEnv(
  env: Record<string, string | undefined>,
  fetchImpl?: typeof globalThis.fetch,
): BrokerSettings {
  const number = (name: string) => {
    const raw = env[name]?.trim();
    if (!raw) return undefined;
    const value = Number(raw);
    return Number.isFinite(value) ? value : Number.NaN;
  };
  const { policy, notes } = policyOf({
    risk_pct: number(ENV.riskPct),
    commission_per_lot: number(ENV.commissionPerLot),
  });
  const execution: ExecutionMode = env[ENV.execution]?.trim().toLowerCase() === "demo" ? "demo" : "dry-run";
  return {
    bridge: new Mt5Bridge({
      url: env[ENV.mt5BridgeUrl]?.trim(),
      token: env[ENV.mt5BridgeToken]?.trim(),
      ...(fetchImpl ? { fetch: fetchImpl } : {}),
    }),
    policy,
    policyNotes: notes,
    execution,
    journal: new SignalJournal(journalPath(env)),
    paper: new PaperJournal(paperPath(env)),
  };
}

/** The signal journal: TRADINGAGENTS_JOURNAL, else journal/signals.jsonl in the app's home. */
export function journalPath(env: Record<string, string | undefined>): string {
  const given = env[ENV.journal]?.trim();
  return given || join(homeDir(env as NodeJS.ProcessEnv), "journal", "signals.jsonl");
}

/** The paper-trade journal (dry-run trades), beside the signal journal. */
export function paperPath(env: Record<string, string | undefined>): string {
  return join(dirname(journalPath(env)), "paper.jsonl");
}

/** The LLM spend ledger, beside the signal journal. */
export function ledgerPath(env: Record<string, string | undefined>): string {
  return join(dirname(journalPath(env)), "llm-usage.jsonl");
}

/** The spend caps: TRADINGAGENTS_LLM_DAILY_USD (2) and TRADINGAGENTS_LLM_MONTHLY_USD (50). */
export function spendCapsFromEnv(env: Record<string, string | undefined>): {
  dailyUsd: number;
  monthlyUsd: number;
} {
  const read = (name: string, fallback: number) => {
    const value = Number(env[name]?.trim() || fallback);
    return Number.isFinite(value) && value >= 0 ? value : fallback;
  };
  return { dailyUsd: read(ENV.llmDailyUsd, 2), monthlyUsd: read(ENV.llmMonthlyUsd, 50) };
}
