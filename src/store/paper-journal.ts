// SPDX-License-Identifier: Apache-2.0
/**
 * The paper-trade journal (paper.jsonl, beside the signal journal): one JSON line each time a dry-run
 * trade is first seen or changes state. Appended, never rewritten; the latest line for a key is the trade.
 */
import { appendFile, mkdir, readFile } from "node:fs/promises";
import { dirname } from "node:path";
import { latestPaper, type PaperTrade, paperChanged } from "../compute/paper.js";

export class PaperJournal {
  constructor(readonly path: string) {}

  async lines(): Promise<PaperTrade[]> {
    let text: string;
    try {
      text = await readFile(this.path, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
    const out: PaperTrade[] = [];
    for (const line of text.split("\n")) {
      if (!line.trim()) continue;
      try {
        const value = JSON.parse(line) as PaperTrade;
        if (value && typeof value.key === "string" && typeof value.r === "number") out.push(value);
      } catch {
        // a broken line is skipped
      }
    }
    return out;
  }

  /** Every trade, as its latest line says. */
  async trades(): Promise<PaperTrade[]> {
    return latestPaper(await this.lines());
  }

  async get(key: string): Promise<PaperTrade | undefined> {
    return (await this.trades()).find((one) => one.key === key);
  }

  /** Append the trade when it is new or its state changed; says whether it wrote. */
  async save(trade: PaperTrade): Promise<boolean> {
    if (!paperChanged(await this.get(trade.key), trade)) return false;
    await mkdir(dirname(this.path), { recursive: true });
    await appendFile(this.path, `${JSON.stringify(trade)}\n`, "utf8");
    return true;
  }
}
