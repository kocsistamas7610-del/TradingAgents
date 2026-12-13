// SPDX-License-Identifier: Apache-2.0
/**
 * Bars from a CSV file, for a backtest without the bridge: the MT5 export (File > Export bars, or the
 * History Center: <DATE> <TIME> <OPEN> <HIGH> <LOW> <CLOSE> <TICKVOL> <VOL> <SPREAD>, tab or comma
 * separated) or a plain `time,open,high,low,close[,spread]` with an ISO or epoch time.
 */
import type { Bar } from "../compute/market-structure.js";

export type CsvBar = Bar & { spread?: number | undefined };

export function parseBarsCsv(text: string): CsvBar[] {
  const lines = text.split(/\r?\n/).filter((line) => line.trim());
  if (!lines.length) return [];
  const sep = (lines[0] as string).includes("\t") ? "\t" : (lines[0] as string).includes(";") ? ";" : ",";
  const head = (lines[0] as string).split(sep).map((one) => one.trim().replace(/[<>]/g, "").toLowerCase());
  const hasHeader = head.some((one) => /^[a-z_]+$/.test(one));
  const col = (name: string) => head.indexOf(name);
  const bars: CsvBar[] = [];
  const dateCol = hasHeader ? col("date") : -1;
  const timeCol = hasHeader ? col("time") : 0;
  const o = hasHeader ? col("open") : 1;
  const h = hasHeader ? col("high") : 2;
  const l = hasHeader ? col("low") : 3;
  const c = hasHeader ? col("close") : 4;
  const s = hasHeader ? col("spread") : -1;
  if ([o, h, l, c].some((index) => index < 0)) throw new Error("CSV: open/high/low/close oszlop hiányzik");
  for (const line of lines.slice(hasHeader ? 1 : 0)) {
    const cells = line.split(sep).map((one) => one.trim());
    const time = toIso(dateCol >= 0 ? `${cells[dateCol]} ${cells[timeCol] ?? ""}` : (cells[timeCol] ?? ""));
    const bar: CsvBar = {
      time,
      open: Number(cells[o]),
      high: Number(cells[h]),
      low: Number(cells[l]),
      close: Number(cells[c]),
    };
    if (s >= 0 && cells[s] !== undefined && cells[s] !== "") bar.spread = Number(cells[s]);
    if (!time || ![bar.open, bar.high, bar.low, bar.close].every(Number.isFinite)) continue;
    bars.push(bar);
  }
  bars.sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
  return bars;
}

/** An ISO time (UTC) from an ISO string, MT5's "2026.12.01 13:45[:00]", or epoch seconds/milliseconds. */
function toIso(raw: string): string {
  const value = raw.trim();
  if (/^\d{9,16}$/.test(value)) {
    let ms = Number(value);
    if (ms < 1e11) ms *= 1000;
    else if (ms > 1e14) ms = Math.floor(ms / 1000);
    return new Date(ms).toISOString();
  }
  const mt5 = value.match(/^(\d{4})[.-](\d{2})[.-](\d{2})[ T]+(\d{2}):(\d{2})(?::(\d{2}))?/);
  if (mt5) {
    const [, y, mo, d, hh, mm, ss] = mt5;
    return `${y}-${mo}-${d}T${hh}:${mm}:${ss ?? "00"}.000Z`;
  }
  const t = Date.parse(value);
  return Number.isFinite(t) ? new Date(t).toISOString() : "";
}
