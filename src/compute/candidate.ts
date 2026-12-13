// SPDX-License-Identifier: Apache-2.0
/**
 * A trade candidate: what the setup detector (or the trader by hand) hands to `analyze`. Only a candidate
 * ever reaches the model; the levels in it are the ones the Risk Gate checks, and nobody changes them.
 */
import { z } from "zod";

export const CANDIDATE = z
  .object({
    symbol: z.string().min(1).max(32),
    side: z.enum(["buy", "sell"]),
    order_type: z.enum(["market", "limit"]).default("market"),
    entry: z.number().positive().optional(),
    stop_loss: z.number().positive(),
    take_profit: z.number().positive(),
    /** The setup's name and what the detector saw, in a line. */
    setup: z.string().max(300).default("kézi setup"),
    detected_at: z.string().optional(),
    /** Intraday strategies: the end-of-day close (ISO, UTC). */
    close_by: z.string().datetime({ offset: true }).optional(),
  })
  .refine((c) => c.order_type === "market" || c.entry !== undefined, {
    message: "a limit megbízáshoz belépő ár (entry) kell",
    path: ["entry"],
  });
export type Candidate = z.output<typeof CANDIDATE>;

/**
 * The end-of-day close for an `HH:MM` (UTC) a strategy sets, on the day of `now`, as ISO. A time already
 * past is kept on today, so the Risk Gate refuses the entry rather than carry it to tomorrow.
 */
export function eodCloseAt(now: Date, hhmm: string): string {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(hhmm.trim());
  if (!match) throw new Error(`nap végi zárás: ÓÓ:PP (UTC) kell, nem "${hhmm}"`);
  const at = new Date(now);
  at.setUTCHours(Number(match[1]), Number(match[2]), 0, 0);
  return at.toISOString();
}
