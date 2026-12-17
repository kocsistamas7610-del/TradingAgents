// SPDX-License-Identifier: Apache-2.0
/**
 * The client of the MT5 bridge (bridge/mt5_bridge.py): a small HTTP server on the Windows machine that
 * runs the MetaTrader 5 terminal logged in to the IC Markets demo account. The MetaTrader5 Python package
 * runs only on Windows, so this app talks to it over localhost (or a private link) instead of importing it.
 *
 * Every answer is checked against its schema; one that does not fit is a failure, never a guess.
 */
import { z } from "zod";
import { DataError } from "../errors.js";

const SOURCE = "MT5 bridge";

export const SYMBOL = z.object({
  name: z.string(),
  description: z.string().optional(),
  digits: z.number().int(),
  point: z.number(),
  tick_size: z.number(),
  tick_value: z.number(),
  contract_size: z.number(),
  volume_min: z.number(),
  volume_max: z.number(),
  volume_step: z.number(),
  stops_level: z.number(),
  trade_allowed: z.boolean(),
  currency_profit: z.string().optional(),
  tick: z.object({ bid: z.number(), ask: z.number(), time: z.string() }),
});

const EXPOSURE = z.object({
  symbol: z.string(),
  side: z.enum(["buy", "sell"]),
  volume: z.number(),
  kind: z.enum(["position", "order"]),
  ticket: z.number().optional(),
  price_open: z.number().optional(),
  sl: z.number().optional(),
  tp: z.number().optional(),
  profit: z.number().optional(),
});

export const ACCOUNT = z.object({
  login: z.number().int(),
  server: z.string(),
  trade_mode: z.enum(["demo", "contest", "real"]),
  currency: z.string(),
  balance: z.number(),
  equity: z.number(),
  margin_free: z.number().optional(),
  leverage: z.number().optional(),
  day_start_balance: z.number(),
  day_pnl: z.number(),
  peak_equity: z.number(),
  trades_today: z.number().int(),
  server_time: z.string().optional(),
  exposure: z.array(EXPOSURE),
});

export const BARS_OUT = z.object({
  symbol: z.string(),
  timeframe: z.string(),
  /** The server's clock now, written as UTC like the bars (newer bridges only). */
  server_now: z.string().optional(),
  bars: z.array(
    z.object({
      time: z.string(),
      open: z.number(),
      high: z.number(),
      low: z.number(),
      close: z.number(),
      tick_volume: z.number().optional(),
      spread: z.number().optional(),
    }),
  ),
});

export const ORDER_RESULT = z.object({
  ok: z.boolean(),
  retcode: z.number().optional(),
  comment: z.string().optional(),
  order: z.number().optional(),
  deal: z.number().optional(),
  volume: z.number().optional(),
  price: z.number().optional(),
  error: z.string().optional(),
});

export const CLOSE_DUE = z.object({
  dry: z.boolean(),
  closed: z.array(
    z.object({
      ticket: z.number(),
      symbol: z.string(),
      close_by: z.string(),
      ok: z.boolean(),
      error: z.string().optional(),
    }),
  ),
  pending: z.number().int(),
});
export type BridgeCloseDue = z.output<typeof CLOSE_DUE>;

export const HISTORY = z.object({
  login: z.number().int(),
  server: z.string(),
  trade_mode: z.enum(["demo", "contest", "real"]),
  currency: z.string(),
  balance: z.number(),
  from: z.string(),
  through: z.string(),
  trades: z.array(
    z.object({
      position_id: z.number(),
      symbol: z.string(),
      side: z.enum(["buy", "sell"]),
      volume: z.number(),
      open_time: z.string(),
      close_time: z.string(),
      entry_price: z.number(),
      exit_price: z.number(),
      sl: z.number().nullable(),
      tp: z.number().nullable(),
      profit: z.number(),
      risk_money: z.number().nullable(),
      magic: z.number().nullable(),
      comment: z.string().nullable(),
    }),
  ),
});

export type BridgeHistory = z.output<typeof HISTORY>;
export type BridgeSymbol = z.output<typeof SYMBOL>;
export type BridgeAccount = z.output<typeof ACCOUNT>;
export type BridgeBars = z.output<typeof BARS_OUT>;
export type BridgeOrderResult = z.output<typeof ORDER_RESULT>;

export type OrderRequest = {
  symbol: string;
  side: "buy" | "sell";
  order_type: "market" | "limit";
  volume: number;
  price: number;
  sl: number;
  tp: number;
  /** The live account login checked just before, which the bridge must still be logged in to. */
  expected_login: number;
  comment: string;
  /** The end-of-day close (ISO, UTC): the bridge closes the position at market then if still open. */
  close_by?: string;
};

export type BridgeOptions = {
  url?: string | undefined;
  token?: string | undefined;
  fetch?: typeof globalThis.fetch;
  timeoutMs?: number;
};

export class Mt5Bridge {
  readonly url: string | undefined;
  private readonly token: string | undefined;
  private readonly fetchImpl: typeof globalThis.fetch;
  private readonly timeoutMs: number;

  constructor(options: BridgeOptions = {}) {
    this.url = options.url?.replace(/\/+$/, "") || undefined;
    this.token = options.token || undefined;
    this.fetchImpl = options.fetch ?? globalThis.fetch;
    this.timeoutMs = options.timeoutMs ?? 15_000;
  }

  get configured(): boolean {
    return Boolean(this.url);
  }

  account(signal?: AbortSignal): Promise<BridgeAccount> {
    return this.call("GET", "/account", ACCOUNT, undefined, signal);
  }

  symbol(name: string, signal?: AbortSignal): Promise<BridgeSymbol> {
    return this.call("GET", `/symbol?name=${encodeURIComponent(name)}`, SYMBOL, undefined, signal);
  }

  bars(symbol: string, timeframe: string, count: number, signal?: AbortSignal): Promise<BridgeBars> {
    const query = new URLSearchParams({ symbol, timeframe, count: String(count) });
    return this.call("GET", `/bars?${query}`, BARS_OUT, undefined, signal);
  }

  /** Positions opened and fully closed in the last `days` days, on the account the bridge is locked to. */
  history(days: number, signal?: AbortSignal): Promise<BridgeHistory> {
    return this.call("GET", `/history?days=${encodeURIComponent(String(days))}`, HISTORY, undefined, signal);
  }

  order(request: OrderRequest, signal?: AbortSignal): Promise<BridgeOrderResult> {
    return this.call("POST", "/order", ORDER_RESULT, request, signal);
  }

  /**
   * Close at market the positions whose end-of-day time has passed (pending orders expire on their own).
   * With `dry` the bridge only lists them; it closes only with orders enabled on the bridge.
   */
  closeDue(dry: boolean, signal?: AbortSignal): Promise<BridgeCloseDue> {
    return this.call("POST", "/close_due", CLOSE_DUE, { dry }, signal);
  }

  private async call<T extends z.ZodType>(
    method: "GET" | "POST",
    path: string,
    schema: T,
    body: unknown,
    signal?: AbortSignal,
  ): Promise<z.output<T>> {
    if (!this.url) {
      throw new DataError(
        "not_configured",
        "The MT5 bridge is not configured: set TRADINGAGENTS_MT5_BRIDGE_URL (and TRADINGAGENTS_MT5_BRIDGE_TOKEN) to the bridge running next to the IC Markets demo terminal. Without broker data the decision is NO TRADE.",
        { source: SOURCE, code: "bridge_not_configured", retry: "never" },
      );
    }
    const timeout = AbortSignal.timeout(this.timeoutMs);
    let response: Response;
    try {
      response = await this.fetchImpl(`${this.url}${path}`, {
        method,
        headers: {
          accept: "application/json",
          ...(body === undefined ? {} : { "content-type": "application/json" }),
          ...(this.token ? { authorization: `Bearer ${this.token}` } : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      });
    } catch (error) {
      throw new DataError(
        "unavailable",
        `The MT5 bridge at ${this.url} did not answer (${error instanceof Error ? error.message : String(error)}). Without broker data the decision is NO TRADE.`,
        { source: SOURCE, retry: "later" },
      );
    }
    const text = await response.text();
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      throw new DataError("unavailable", `The MT5 bridge answered ${response.status} with no JSON.`, {
        source: SOURCE,
        status: response.status,
      });
    }
    if (!response.ok) {
      const reason = (json as { error?: unknown } | null)?.error;
      throw new DataError(
        response.status === 401 || response.status === 403 ? "rejected" : "invalid",
        `The MT5 bridge refused: ${typeof reason === "string" ? reason : `HTTP ${response.status}`}`,
        { source: SOURCE, status: response.status, retry: "never" },
      );
    }
    const parsed = schema.safeParse(json);
    if (!parsed.success) {
      throw new DataError(
        "unavailable",
        `The MT5 bridge answered in a form not read: ${parsed.error.message}`,
        {
          source: SOURCE,
        },
      );
    }
    return parsed.data;
  }
}
