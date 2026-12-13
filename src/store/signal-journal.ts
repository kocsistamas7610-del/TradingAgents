// SPDX-License-Identifier: Apache-2.0
/**
 * The signal journal: one JSON line per Risk Gate run, appended, never rewritten. It is the record the
 * closed demo trades are matched against, so a line is written whatever the decision.
 */
import { randomUUID } from "node:crypto";
import { appendFile, mkdir, readFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { SignalRecord } from "../compute/journal.js";

export class SignalJournal {
  constructor(readonly path: string) {}

  /** Append one run; the id is given here. */
  async record(entry: Omit<SignalRecord, "id">): Promise<SignalRecord> {
    const record: SignalRecord = { id: randomUUID(), ...entry };
    await mkdir(dirname(this.path), { recursive: true });
    await appendFile(this.path, `${JSON.stringify(record)}\n`, "utf8");
    return record;
  }

  /** Every run recorded, oldest first; a line that does not parse is skipped and counted. */
  async read(): Promise<{ signals: SignalRecord[]; skipped: number }> {
    let text: string;
    try {
      text = await readFile(this.path, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return { signals: [], skipped: 0 };
      throw error;
    }
    const signals: SignalRecord[] = [];
    let skipped = 0;
    for (const line of text.split("\n")) {
      if (!line.trim()) continue;
      try {
        const value = JSON.parse(line) as SignalRecord;
        if (value && typeof value.id === "string" && typeof value.symbol === "string") signals.push(value);
        else skipped++;
      } catch {
        skipped++;
      }
    }
    return { signals, skipped };
  }
}
