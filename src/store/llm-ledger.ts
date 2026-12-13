// SPDX-License-Identifier: Apache-2.0
/**
 * The LLM spend ledger: one JSON line per model call (model, role, tokens, USD), beside the signal
 * journal. The cost guard reads it to know what today and this month have spent.
 */
import { appendFile, mkdir, readFile } from "node:fs/promises";
import { dirname } from "node:path";

export type LedgerEntry = {
  time: string;
  model: string;
  role: string;
  input_tokens: number;
  output_tokens: number;
  cache_read_tokens: number;
  cache_write_tokens: number;
  usd: number;
  /** The model had no listed price: counted at the dearest listed rate. */
  price_assumed?: true;
};

export class LlmLedger {
  constructor(readonly path: string) {}

  async record(entry: LedgerEntry): Promise<void> {
    await mkdir(dirname(this.path), { recursive: true });
    await appendFile(this.path, `${JSON.stringify(entry)}\n`, "utf8");
  }

  async entries(): Promise<LedgerEntry[]> {
    let text: string;
    try {
      text = await readFile(this.path, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
    const out: LedgerEntry[] = [];
    for (const line of text.split("\n")) {
      if (!line.trim()) continue;
      try {
        const entry = JSON.parse(line) as LedgerEntry;
        if (typeof entry.usd === "number" && typeof entry.time === "string") out.push(entry);
      } catch {
        // a broken line is skipped; the guard errs on the safe side through its caps
      }
    }
    return out;
  }

  /** USD spent today and this month (UTC calendar), as of `now`. */
  async spent(now: Date): Promise<{ day: number; month: number }> {
    const day = now.toISOString().slice(0, 10);
    const month = day.slice(0, 7);
    let daySum = 0;
    let monthSum = 0;
    for (const entry of await this.entries()) {
      if (entry.time.startsWith(month)) monthSum += entry.usd;
      if (entry.time.startsWith(day)) daySum += entry.usd;
    }
    return { day: daySum, month: monthSum };
  }
}
