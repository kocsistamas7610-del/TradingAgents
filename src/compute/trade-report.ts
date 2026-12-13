// SPDX-License-Identifier: Apache-2.0
/**
 * The rulebook's mandatory output (SKILL.md section 4), written from the Risk Gate's result, so the
 * figures in it are the gate's own and never retyped by a model.
 */
import type { GateResult, Policy } from "./trade-gate.js";

/** The parts only the analysis can give: words, which the gate does not judge. */
export type Narrative = {
  timeframes: string;
  structure: string;
  case_for: string;
  case_against: string;
};

export function tradeReport(gate: GateResult, narrative: Narrative, policy: Policy, action: string): string {
  const price = (value: number | null) => (value === null ? "n/a" : value.toFixed(gate.digits));
  const money = (value: number | null) => (value === null ? "n/a" : `${value.toFixed(2)} ${gate.currency}`);
  const pct = (value: number | null, digits = 2) => (value === null ? "n/a" : `${value.toFixed(digits)}%`);
  const dayOk = gate.day_pnl_pct !== null && gate.day_pnl_pct > -policy.daily_loss_limit_pct;
  const ddOk = gate.drawdown_pct !== null && gate.drawdown_pct < policy.max_drawdown_pct;
  const lines = [
    `### Döntés: \`${gate.decision}\``,
    `- **Instrumentum és idősíkok:** ${gate.symbol} (${gate.side.toUpperCase()}, ${gate.order_type === "market" ? "piaci" : gate.order_type}); ${narrative.timeframes}`,
    `- **Piaci szerkezet és likviditás:** ${narrative.structure}`,
    "- **Kvantitatív és kockázati adatok:**",
    `  - **Belépő (Entry):** ${price(gate.entry)}`,
    `  - **Stop Loss (SL):** ${price(gate.stop_loss)} (${gate.sl_points ?? "n/a"} pont, ${price(gate.sl_distance)})`,
    `  - **Take Profit (TP):** ${price(gate.take_profit)} (${gate.tp_points ?? "n/a"} pont, ${price(gate.tp_distance)})`,
    `  - **Kockázat / Hozam (R:R):** ${gate.rr === null ? "n/a" : `1:${gate.rr.toFixed(2)}`} (min 1:${policy.min_rr.toFixed(1)})`,
    `  - **Lotméret és kockázat %:** ${gate.lot === null ? "n/a" : `${gate.lot} lot`}, ${money(gate.risk_amount)} = ${pct(gate.risk_pct, 3)} (cél ${gate.risk_pct_target}% = ${money(gate.risk_amount_target)}, jutalékkal)`,
    `  - **Nap végi zárás:** ${gate.close_by ? `${gate.close_by.slice(0, 16).replace("T", " ")} UTC, piaci zárás, ha addig sem az SL, sem a TP nem teljesült (az SL/TP fix marad)` : "nincs (nem napon belüli stratégia)"}`,
    `  - **Aktuális drawdown / napi státusz:** drawdown ${pct(gate.drawdown_pct)} (limit ${policy.max_drawdown_pct}%: ${ddOk ? "OK" : "LEÁLLÍTVA"}); napi P/L ${pct(gate.day_pnl_pct)} (limit -${policy.daily_loss_limit_pct}%: ${dayOk ? "OK" : "LEÁLLÍTVA"})`,
    "- **Mellette vs. ellene összefoglaló:**",
    `  - **Mellette:** ${narrative.case_for}`,
    `  - **Ellene:** ${narrative.case_against}`,
    `- **Demo végrehajtási művelet:** ${action}`,
  ];
  if (gate.violations.length) {
    lines.push("", "**Risk Gate – megbukott szabályok (NO TRADE oka):**");
    for (const violation of gate.violations) lines.push(`- ${violation}`);
  }
  return lines.join("\n");
}
