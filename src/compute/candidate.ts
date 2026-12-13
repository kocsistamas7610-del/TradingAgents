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
  })
  .refine((c) => c.order_type === "market" || c.entry !== undefined, {
    message: "a limit megbízáshoz belépő ár (entry) kell",
    path: ["entry"],
  });
export type Candidate = z.output<typeof CANDIDATE>;
