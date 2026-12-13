// Copyright 2026 Tauric Research
// SPDX-License-Identifier: Apache-2.0
/**
 * Every environment variable the app reads at runtime, by setting. The terminal's own conventions
 * (colour, locale) are read where the theme is chosen.
 */
import { APP_NAME, type HostedProvider } from "../contracts/index.js";

/** `TRADINGAGENTS_<NAME>`: the environment variable for one setting. */
export function envName(name: string): string {
  return `${APP_NAME.toUpperCase().replace(/[^A-Z0-9]/g, "_")}_${name}`;
}

/** The environment variables, by setting. */
export const ENV = {
  home: envName("HOME"),
  baseURL: envName("BASE_URL"),
  model: envName("MODEL"),
  modelKey: envName("MODEL_API_KEY"),
  tauricKey: "TAURIC_API_KEY",
  sync: envName("SYNC"),
  /** Set to anything: no check for a newer release. */
  noUpdateCheck: envName("NO_UPDATE_CHECK"),
  /** The MT5 bridge next to the IC Markets demo terminal (bridge/mt5_bridge.py), and its token. */
  mt5BridgeUrl: envName("MT5_BRIDGE_URL"),
  mt5BridgeToken: envName("MT5_BRIDGE_TOKEN"),
  /** dry-run (default) or demo: whether demo_order sends orders to the demo account. */
  execution: envName("EXECUTION"),
  /** Risk per trade in percent (0.5 by default, at most 1.0) and round-turn commission per lot. */
  riskPct: envName("RISK_PCT"),
  commissionPerLot: envName("COMMISSION_PER_LOT"),
  /** The signal journal file (JSON lines); journal/signals.jsonl in the app's home by default. */
  journal: envName("JOURNAL"),
  /** The model sub-agents run on (same provider as the main model), e.g. claude-haiku-5-5. */
  agentModel: envName("AGENT_MODEL"),
  /** Hard LLM spend caps in USD (UTC day and month); 2 and 50 by default. */
  llmDailyUsd: envName("LLM_DAILY_USD"),
  llmMonthlyUsd: envName("LLM_MONTHLY_USD"),
} as const;

/** Where each hosted provider's key is looked for in the environment, in order: the first set is used. */
export const KEY_VARS: { readonly [P in HostedProvider]: readonly string[] } = {
  tauric: [ENV.tauricKey],
  openai: ["OPENAI_API_KEY"],
  anthropic: ["ANTHROPIC_API_KEY"],
  google: ["GEMINI_API_KEY", "GOOGLE_GENERATIVE_AI_API_KEY", "GOOGLE_API_KEY"],
  deepseek: ["DEEPSEEK_API_KEY"],
  openrouter: ["OPENROUTER_API_KEY"],
};
