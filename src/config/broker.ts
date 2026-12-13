// SPDX-License-Identifier: Apache-2.0
/** The IC Markets demo broker setup, from the environment. */
import { policyOf } from "../compute/trade-gate.js";
import { Mt5Bridge } from "../data/mt5/bridge.js";
import type { BrokerSettings, ExecutionMode } from "../tools/broker.js";
import { ENV } from "./env.js";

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
  };
}
