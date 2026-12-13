// SPDX-License-Identifier: Apache-2.0
/**
 * The Risk Gate: a deterministic, model-free check of a trade proposal against the IC Markets demo
 * rulebook (SKILL.md). It sizes the position from the stop distance and the risk budget, and answers
 * BUY, SELL or NO TRADE with every rule it checked. Nothing here reads a model's opinion: every figure
 * comes from the broker's account, symbol and quote, or from the proposal's prices.
 *
 * The rulebook's limits are hard caps: a policy may only tighten them (less risk, a higher R:R floor,
 * a smaller daily loss or drawdown limit), never loosen them.
 */

export type Side = "buy" | "sell";
export type OrderType = "market" | "limit" | "stop";

/** What the analysis proposes. Prices are in the symbol's quote. */
export type Proposal = {
  symbol: string;
  side: Side;
  order_type: OrderType;
  /** The limit or stop price; for a market order the live ask (buy) or bid (sell) is used instead. */
  entry?: number | undefined;
  stop_loss: number;
  take_profit: number;
  /** Percent of the account risked; the policy's default when left out. */
  risk_pct?: number | undefined;
  /**
   * The strategy's end-of-day close (ISO, UTC): an intraday trade is closed at market at this time if
   * neither SL nor TP has been hit. The SL and TP stay fixed in the order all the while.
   */
  close_by?: string | undefined;
};

/** The broker's contract for a symbol, as MT5 states it. */
export type SymbolSpec = {
  name: string;
  digits: number;
  point: number;
  /** The smallest price change, and what it is worth for one lot in the account currency. */
  tick_size: number;
  tick_value: number;
  contract_size: number;
  volume_min: number;
  volume_max: number;
  volume_step: number;
  /** The broker's minimum stop distance from the price, in points. */
  stops_level: number;
  trade_allowed: boolean;
};

export type Tick = { bid: number; ask: number /** ISO time of the quote (UTC). */; time: string };

export type AccountState = {
  login: number;
  server: string;
  trade_mode: "demo" | "contest" | "real";
  currency: string;
  balance: number;
  equity: number;
  /** The balance the trading day started with, and the day's result so far (closed and open). */
  day_start_balance: number;
  day_pnl: number;
  /** The highest equity seen: the drawdown is measured from it. */
  peak_equity: number;
  /** Positions opened today. */
  trades_today: number;
};

/** An open position or a pending order. */
export type Exposure = { symbol: string; side: Side; volume: number; kind: "position" | "order" };

export type Policy = {
  risk_pct: number;
  min_rr: number;
  daily_loss_limit_pct: number;
  max_drawdown_pct: number;
  /** The spread as a share of the stop distance, at most. */
  max_spread_share: number;
  max_quote_age_seconds: number;
  max_open_positions: number;
  max_trades_per_day: number;
  /** Round-turn commission per lot in the account currency (IC Markets Raw: about 7 USD). */
  commission_per_lot: number;
};

/** The rulebook's limits. A policy can be stricter, never looser. */
export const HARD_LIMITS = {
  max_risk_pct: 1.0,
  min_rr: 2.0,
  max_daily_loss_limit_pct: 2.0,
  max_drawdown_pct: 5.0,
} as const;

/** Minutes an intraday trade must have before its end-of-day close, at least. */
export const MIN_MINUTES_TO_CLOSE = 30;

export const DEFAULT_POLICY: Policy = {
  // 0.4% until the strategy is validated on measured data: the backtested 11-12R drawdown stays
  // inside the -5% limit. Raised only step by step on demo statistics, never above 1%.
  risk_pct: 0.4,
  min_rr: 2.0,
  daily_loss_limit_pct: 2.0,
  max_drawdown_pct: 5.0,
  max_spread_share: 0.1,
  max_quote_age_seconds: 120,
  max_open_positions: 3,
  max_trades_per_day: 3,
  commission_per_lot: 7,
};

/** A policy from overrides, held inside the rulebook's limits; `notes` says what was held back. */
export function policyOf(overrides: { [K in keyof Policy]?: number | undefined } = {}): {
  policy: Policy;
  notes: string[];
} {
  const notes: string[] = [];
  const policy: Policy = { ...DEFAULT_POLICY };
  for (const [key, value] of Object.entries(overrides) as [keyof Policy, number | undefined][]) {
    if (value === undefined) continue;
    if (!Number.isFinite(value) || value < 0) {
      notes.push(`${key}=${value} érvénytelen, az alapérték marad (${policy[key]})`);
      continue;
    }
    policy[key] = value;
  }
  const hold = (key: keyof Policy, ok: boolean, to: number, why: string) => {
    if (ok) return;
    notes.push(`${key}=${policy[key]} ${why}, ${to}-ra korlátozva`);
    policy[key] = to;
  };
  hold("risk_pct", policy.risk_pct > 0, DEFAULT_POLICY.risk_pct, "nem pozitív");
  hold(
    "risk_pct",
    policy.risk_pct <= HARD_LIMITS.max_risk_pct,
    HARD_LIMITS.max_risk_pct,
    "a szabálykönyv felett",
  );
  hold("min_rr", policy.min_rr >= HARD_LIMITS.min_rr, HARD_LIMITS.min_rr, "a szabálykönyv alatt");
  hold(
    "daily_loss_limit_pct",
    policy.daily_loss_limit_pct > 0 && policy.daily_loss_limit_pct <= HARD_LIMITS.max_daily_loss_limit_pct,
    HARD_LIMITS.max_daily_loss_limit_pct,
    "a szabálykönyvön kívül",
  );
  hold(
    "max_drawdown_pct",
    policy.max_drawdown_pct > 0 && policy.max_drawdown_pct <= HARD_LIMITS.max_drawdown_pct,
    HARD_LIMITS.max_drawdown_pct,
    "a szabálykönyvön kívül",
  );
  return { policy, notes };
}

export type Check = { rule: string; ok: boolean; detail: string };

export type GateInput = {
  proposal: Proposal;
  symbol: SymbolSpec;
  tick: Tick;
  account: AccountState;
  exposure: readonly Exposure[];
  policy: Policy;
  now: Date;
  /**
   * The structure from the broker's bars: the higher timeframe's trend and how stretched the entry
   * timeframe's last close is (in ATRs). Left out, the structure rules are not checked.
   */
  structure?: {
    htf: string;
    htf_trend: "up" | "down" | "mixed" | "unknown";
    ltf: string;
    ltf_stretch_atr: number | null;
  };
};

export type GateResult = {
  decision: "BUY" | "SELL" | "NO TRADE";
  symbol: string;
  side: Side;
  order_type: OrderType;
  currency: string;
  digits: number;
  entry: number | null;
  stop_loss: number;
  take_profit: number;
  sl_distance: number | null;
  sl_points: number | null;
  tp_distance: number | null;
  tp_points: number | null;
  rr: number | null;
  spread: number;
  risk_pct_target: number;
  risk_amount_target: number | null;
  loss_per_lot: number | null;
  lot: number | null;
  risk_amount: number | null;
  risk_pct: number | null;
  /** The end-of-day close time (ISO, UTC), when the strategy has one. */
  close_by: string | null;
  day_pnl_pct: number | null;
  drawdown_pct: number | null;
  checks: Check[];
  /** The checks that failed, in words: any one of them is a NO TRADE. */
  violations: string[];
};

const EPS = 1e-9;

/** Run every rule. Never throws: a missing or broken figure is a failed check, so NO TRADE. */
export function evaluateGate(input: GateInput): GateResult {
  const { proposal, symbol, tick, account, exposure, policy, now } = input;
  const checks: Check[] = [];
  const check = (rule: string, ok: boolean, detail: string) => {
    checks.push({ rule, ok, detail });
    return ok;
  };
  const fmt = (value: number) => value.toFixed(symbol.digits);

  // 1. The account: a demo account only, whatever else holds.
  check(
    "Demo számla",
    account.trade_mode === "demo" && /demo/i.test(account.server),
    `trade_mode=${account.trade_mode}, szerver=${account.server}`,
  );
  check(
    "Instrumentum",
    proposal.symbol.toUpperCase() === symbol.name.toUpperCase(),
    `javaslat ${proposal.symbol}, bróker ${symbol.name}`,
  );
  check("Kereskedhető", symbol.trade_allowed, symbol.trade_allowed ? "igen" : "a bróker tiltja");
  const sane = [
    symbol.point,
    symbol.tick_size,
    symbol.tick_value,
    symbol.volume_min,
    symbol.volume_step,
    symbol.volume_max,
    tick.bid,
    tick.ask,
  ].every((value) => Number.isFinite(value) && value > 0);
  check("Bróker adatok", sane, sane ? "teljesek" : "hiányos vagy nulla érték a szimbólum/árfolyam adatban");

  // 2. The quote: fresh, with a spread.
  const quoteTime = Date.parse(tick.time);
  const age = Number.isFinite(quoteTime) ? (now.getTime() - quoteTime) / 1000 : Number.POSITIVE_INFINITY;
  check(
    "Friss árfolyam",
    age <= policy.max_quote_age_seconds,
    Number.isFinite(age)
      ? `${Math.round(age)} mp régi (max ${policy.max_quote_age_seconds})`
      : "ismeretlen időbélyeg",
  );
  const spread = tick.ask - tick.bid;

  // 3. The prices: entry, stop and target on the right sides, far enough from the price.
  let entry: number | null = null;
  if (proposal.order_type === "market") {
    entry = proposal.side === "buy" ? tick.ask : tick.bid;
    check("Belépő", true, `piaci, élő ${proposal.side === "buy" ? "ask" : "bid"} ${fmt(entry)}`);
  } else if (proposal.entry === undefined || !Number.isFinite(proposal.entry) || proposal.entry <= 0) {
    check("Belépő", false, `${proposal.order_type} megbízáshoz kötelező a belépő ár`);
  } else if (proposal.order_type === "stop") {
    entry = proposal.entry;
    const beyond = proposal.side === "buy" ? entry > tick.ask : entry < tick.bid;
    check(
      "Belépő",
      beyond,
      beyond
        ? `stop ${fmt(entry)}`
        : `${proposal.side === "buy" ? "buy stop az ask felett" : "sell stop a bid alatt"} kell legyen (ask ${fmt(tick.ask)}, bid ${fmt(tick.bid)}) – az ár már áttörte, nem üldözzük`,
    );
  } else {
    entry = proposal.entry;
    const below = proposal.side === "buy" ? entry < tick.ask : entry > tick.bid;
    check(
      "Belépő",
      below,
      below
        ? `limit ${fmt(entry)}`
        : `${proposal.side === "buy" ? "buy limit az ask alatt" : "sell limit a bid felett"} kell legyen (ask ${fmt(tick.ask)}, bid ${fmt(tick.bid)})`,
    );
  }
  const { stop_loss: sl, take_profit: tp } = proposal;
  const pricesOk = [sl, tp].every((value) => Number.isFinite(value) && value > 0);
  check("Fix SL és TP", pricesOk, pricesOk ? `SL ${fmt(sl)}, TP ${fmt(tp)}` : "SL és TP kötelező");

  let slDistance: number | null = null;
  let tpDistance: number | null = null;
  let rr: number | null = null;
  if (entry !== null && pricesOk) {
    const sided = proposal.side === "buy" ? sl < entry && entry < tp : tp < entry && entry < sl;
    check(
      "SL/TP oldala",
      sided,
      sided
        ? "helyes"
        : proposal.side === "buy"
          ? "BUY: SL < belépő < TP kell"
          : "SELL: TP < belépő < SL kell",
    );
    slDistance = Math.abs(entry - sl);
    tpDistance = Math.abs(tp - entry);
    const minDistance = symbol.stops_level * symbol.point;
    const farEnough = slDistance >= minDistance - EPS && tpDistance >= minDistance - EPS;
    check(
      "Bróker stop szint",
      farEnough,
      `min ${symbol.stops_level} pont; SL ${toPoints(slDistance, symbol)} pont, TP ${toPoints(tpDistance, symbol)} pont`,
    );
    rr = sided && slDistance > 0 ? tpDistance / slDistance : null;
    check(
      "R:R",
      rr !== null && rr >= policy.min_rr - EPS,
      rr === null ? "nem számolható" : `1:${rr.toFixed(2)} (min 1:${policy.min_rr.toFixed(1)})`,
    );
    const share = slDistance > 0 ? spread / slDistance : Number.POSITIVE_INFINITY;
    check(
      "Spread",
      share <= policy.max_spread_share + EPS,
      `${toPoints(spread, symbol)} pont = az SL-távolság ${(share * 100).toFixed(1)}%-a (max ${(policy.max_spread_share * 100).toFixed(0)}%)`,
    );
  }

  // 4. The account's circuit breakers.
  const dayPnlPct =
    account.day_start_balance > 0 ? (account.day_pnl / account.day_start_balance) * 100 : null;
  check(
    "Napi veszteség limit",
    dayPnlPct !== null && dayPnlPct > -policy.daily_loss_limit_pct,
    dayPnlPct === null
      ? "nem számolható"
      : `${dayPnlPct.toFixed(2)}% (limit -${policy.daily_loss_limit_pct.toFixed(1)}%)`,
  );
  const drawdownPct =
    account.peak_equity > 0
      ? (Math.max(0, account.peak_equity - account.equity) / account.peak_equity) * 100
      : null;
  check(
    "Drawdown limit",
    drawdownPct !== null && drawdownPct < policy.max_drawdown_pct,
    drawdownPct === null
      ? "nem számolható"
      : `${drawdownPct.toFixed(2)}% a csúcsról (limit ${policy.max_drawdown_pct.toFixed(1)}%)`,
  );
  check(
    "Napi kötésszám",
    account.trades_today < policy.max_trades_per_day,
    `${account.trades_today} ma (max ${policy.max_trades_per_day})`,
  );

  // 5. No grid, no averaging: nothing else open or pending on the symbol.
  const onSymbol = exposure.filter((one) => one.symbol.toUpperCase() === symbol.name.toUpperCase());
  check(
    "Nincs grid/átlagolás",
    onSymbol.length === 0,
    onSymbol.length === 0
      ? "nincs nyitott pozíció vagy függő megbízás a szimbólumon"
      : `${onSymbol.length} nyitott pozíció/megbízás már van ${symbol.name}-on`,
  );
  const positions = exposure.filter((one) => one.kind === "position").length;
  check(
    "Nyitott pozíciók",
    positions < policy.max_open_positions,
    `${positions} nyitva (max ${policy.max_open_positions})`,
  );

  // 6. Structure: never against the higher timeframe's trend, never chasing a stretched candle.
  if (input.structure) {
    const { htf, htf_trend, ltf, ltf_stretch_atr } = input.structure;
    const against = proposal.side === "buy" ? "down" : "up";
    check(
      "HTF irány",
      htf_trend !== "unknown" && htf_trend !== against,
      htf_trend === "unknown"
        ? `${htf} trend nem állapítható meg (kevés adat)`
        : `${htf} trend: ${htf_trend}`,
    );
    const stretch = ltf_stretch_atr ?? 0;
    const chasing = proposal.side === "buy" ? stretch > 2 : stretch < -2;
    check(
      "Nem üldözés",
      ltf_stretch_atr !== null && !chasing,
      ltf_stretch_atr === null
        ? `${ltf} elnyúltság nem számolható`
        : `${ltf} utolsó záró ${stretch.toFixed(2)} ATR-re az EMA20-tól (max ±2 a kötés irányában)`,
    );
  }

  // 7. The risk budget and the size it allows.
  const riskTarget = proposal.risk_pct ?? policy.risk_pct;
  check(
    "Kockázat %",
    Number.isFinite(riskTarget) && riskTarget > 0 && riskTarget <= policy.risk_pct + EPS,
    `${riskTarget}% kért (max ${policy.risk_pct}%)`,
  );
  const base = Math.min(account.balance, account.equity);
  const riskAmountTarget =
    base > 0 && riskTarget > 0 ? (base * Math.min(riskTarget, policy.risk_pct)) / 100 : null;
  let lossPerLot: number | null = null;
  let lot: number | null = null;
  let riskAmount: number | null = null;
  if (slDistance !== null && slDistance > 0 && sane && riskAmountTarget !== null) {
    lossPerLot = (slDistance / symbol.tick_size) * symbol.tick_value + policy.commission_per_lot;
    lot = Math.min(floorToStep(riskAmountTarget / lossPerLot, symbol.volume_step), symbol.volume_max);
    lot = floorToStep(lot, symbol.volume_step);
    const fits = lot >= symbol.volume_min - EPS;
    check(
      "Lotméret",
      fits,
      fits
        ? `${lot} lot (${lossPerLot.toFixed(2)} ${account.currency}/lot SL-ig, jutalékkal)`
        : `a minimális ${symbol.volume_min} lot is több kockázat lenne, mint ${riskAmountTarget.toFixed(2)} ${account.currency}`,
    );
    if (fits) riskAmount = lot * lossPerLot;
    else lot = null;
  } else {
    check("Lotméret", false, "nem számolható (hiányzik az SL-távolság vagy a számlaadat)");
  }

  // 6. An intraday strategy's end-of-day close: a real time, ahead of now with room for the trade.
  let closeBy: string | null = null;
  if (proposal.close_by !== undefined) {
    const at = Date.parse(proposal.close_by);
    const minutes = (at - now.getTime()) / 60_000;
    const valid = Number.isFinite(at);
    if (valid) closeBy = new Date(at).toISOString();
    check(
      "Nap végi zárás",
      valid && minutes >= MIN_MINUTES_TO_CLOSE,
      !valid
        ? `érvénytelen időpont: ${proposal.close_by}`
        : `${closeBy?.slice(11, 16)} UTC, ${Math.round(minutes)} perc múlva (min ${MIN_MINUTES_TO_CLOSE})`,
    );
  }

  const violations = checks.filter((one) => !one.ok).map((one) => `${one.rule}: ${one.detail}`);
  const passed = violations.length === 0;
  return {
    decision: passed ? (proposal.side === "buy" ? "BUY" : "SELL") : "NO TRADE",
    symbol: symbol.name,
    side: proposal.side,
    order_type: proposal.order_type,
    currency: account.currency,
    digits: symbol.digits,
    entry,
    stop_loss: sl,
    take_profit: tp,
    sl_distance: slDistance,
    sl_points: slDistance === null ? null : toPoints(slDistance, symbol),
    tp_distance: tpDistance,
    tp_points: tpDistance === null ? null : toPoints(tpDistance, symbol),
    rr: rr === null ? null : round(rr, 2),
    spread,
    risk_pct_target: riskTarget,
    risk_amount_target: riskAmountTarget === null ? null : round(riskAmountTarget, 2),
    loss_per_lot: lossPerLot === null ? null : round(lossPerLot, 2),
    lot,
    risk_amount: riskAmount === null ? null : round(riskAmount, 2),
    risk_pct: riskAmount === null || base <= 0 ? null : round((riskAmount / base) * 100, 3),
    close_by: closeBy,
    day_pnl_pct: dayPnlPct === null ? null : round(dayPnlPct, 2),
    drawdown_pct: drawdownPct === null ? null : round(drawdownPct, 2),
    checks,
    violations,
  };
}

/** `value` rounded down to a multiple of `step`, without float noise (0.1 + 0.2). */
export function floorToStep(value: number, step: number): number {
  if (!(step > 0) || !Number.isFinite(value) || value <= 0) return 0;
  const decimals = Math.max(0, Math.ceil(-Math.log10(step) - EPS));
  const units = Math.floor(value / step + EPS);
  return Number((units * step).toFixed(decimals));
}

function toPoints(distance: number, symbol: Pick<SymbolSpec, "point">): number {
  return symbol.point > 0 ? Math.round(distance / symbol.point) : Number.NaN;
}

function round(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}
