# SPDX-License-Identifier: Apache-2.0
"""
MT5 bridge for TradingAgents: a small local HTTP server next to the MetaTrader 5 terminal logged in to the
IC Markets DEMO account. The MetaTrader5 Python package runs only on Windows, so TradingAgents (Node) talks
to it over HTTP instead of importing it.

Safety, independent of the TradingAgents side:
  * Orders are refused unless TA_BRIDGE_ALLOW_ORDERS=1.
  * Orders are refused unless MT5 reports a DEMO account (trade_mode) whose server name contains "demo",
    and, when TA_EXPECTED_LOGIN is set, the logged-in account is that login.
  * Every order must carry a stop loss and a take profit on the right sides, R:R >= 2, risk at the stop
    within TA_MAX_RISK_PCT (1.0 by default) of equity, and no other position or order on the symbol.
  * A bearer token (TA_BRIDGE_TOKEN) is required; the server listens on 127.0.0.1 unless told otherwise.

Endpoints: GET /health, GET /account, GET /symbol?name=, GET /bars?symbol=&timeframe=&count=,
GET /history?days= (closed positions, only on TA_EXPECTED_LOGIN), POST /order.
Standard library only, plus MetaTrader5 (pip install MetaTrader5) on the Windows machine.
"""

from __future__ import annotations

import hmac
import json
import math
import os
import sys
import time
from dataclasses import dataclass, field
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlparse

MIN_RR = 2.0
HARD_MAX_RISK_PCT = 1.0
EPS = 1e-9


@dataclass
class Config:
    token: str
    host: str = "127.0.0.1"
    port: int = 8765
    allow_orders: bool = False
    expected_login: int | None = None
    max_risk_pct: float = HARD_MAX_RISK_PCT
    max_volume: float = 5.0
    deviation_points: int = 20
    magic: int = 26121300
    state_file: Path = field(default_factory=lambda: Path("mt5_bridge_state.json"))
    time_symbol: str = "EURUSD"
    utc_offset_hours: float = 2.0

    @staticmethod
    def from_env(env: dict[str, str]) -> "Config":
        token = env.get("TA_BRIDGE_TOKEN", "").strip()
        if len(token) < 16:
            raise SystemExit("TA_BRIDGE_TOKEN must be set to a secret of at least 16 characters")
        login = env.get("TA_EXPECTED_LOGIN", "").strip()
        risk = float(env.get("TA_MAX_RISK_PCT", HARD_MAX_RISK_PCT))
        return Config(
            token=token,
            host=env.get("TA_BRIDGE_HOST", "127.0.0.1"),
            port=int(env.get("TA_BRIDGE_PORT", "8765")),
            allow_orders=env.get("TA_BRIDGE_ALLOW_ORDERS", "") == "1",
            expected_login=int(login) if login else None,
            # The rulebook's cap holds whatever the environment says.
            max_risk_pct=min(max(risk, 0.0), HARD_MAX_RISK_PCT),
            max_volume=float(env.get("TA_MAX_VOLUME", "5")),
            state_file=Path(env.get("TA_BRIDGE_STATE", "mt5_bridge_state.json")),
            time_symbol=env.get("TA_TIME_SYMBOL", "EURUSD"),
            utc_offset_hours=float(env.get("TA_SERVER_UTC_OFFSET_HOURS", "2")),
        )


# ---------------------------------------------------------------------------------------------------------
# Pure checks: no MT5 here, so they are tested anywhere.


def server_offset(tick: Any, now: float, fallback_hours: float) -> float:
    """The server's lead over UTC: from a tick under a minute old, if it rounds to a whole-quarter-hour
    offset within ±14 h; else the configured offset."""
    if tick is not None:
        lead = round((tick.time - now) / 900) * 900
        fresh = abs((tick.time - lead) - now) < 60
        if fresh and abs(lead) <= 14 * 3600:
            return float(lead)
    return fallback_hours * 3600


BAR_SYNC_ATTEMPTS = 4
BAR_SYNC_WAIT_S = 1.5
TIMEFRAME_SECONDS = {"M5": 300, "M15": 900, "M30": 1800, "H1": 3600, "H4": 14400, "D1": 86400}


def bars_need_sync(rates: Any, server_now: float, timeframe: str) -> bool:
    """True when a copy looks like history still loading: nothing, or a newest bar more than three bars
    old by the server's clock. (A closed market looks the same; the wait is then only a few seconds.)"""
    if rates is None or len(rates) == 0:
        return True
    step = TIMEFRAME_SECONDS.get(timeframe, 900)
    return server_now - float(rates[-1]["time"]) > 3 * step + 60


def is_demo(account: dict[str, Any]) -> bool:
    return account.get("trade_mode") == "demo" and "demo" in str(account.get("server", "")).lower()


def validate_order(
    req: dict[str, Any],
    account: dict[str, Any],
    symbol: dict[str, Any],
    exposure: list[dict[str, Any]],
    cfg: Config,
) -> tuple[list[str], float | None]:
    """Every reason to refuse the order, and the price it would be sent at. Empty list: it may go."""
    errors: list[str] = []
    if not cfg.allow_orders:
        errors.append("orders are disabled on the bridge (TA_BRIDGE_ALLOW_ORDERS is not 1)")
    if not is_demo(account):
        errors.append(f"not a demo account: trade_mode={account.get('trade_mode')}, server={account.get('server')}")
    if cfg.expected_login is not None and account.get("login") != cfg.expected_login:
        errors.append(f"logged in to {account.get('login')}, expected {cfg.expected_login}")
    if req.get("expected_login") != account.get("login"):
        errors.append("the account changed since the gate ran")
    side = req.get("side")
    order_type = req.get("order_type")
    if side not in ("buy", "sell"):
        errors.append("side must be buy or sell")
    if order_type not in ("market", "limit"):
        errors.append("order_type must be market or limit")
    if str(req.get("symbol", "")).upper() != str(symbol.get("name", "")).upper():
        errors.append("symbol mismatch")

    def num(key: str) -> float:
        try:
            value = float(req.get(key))  # type: ignore[arg-type]
        except (TypeError, ValueError):
            return math.nan
        return value

    volume, sl, tp = num("volume"), num("sl"), num("tp")
    if not (sl > 0 and tp > 0):
        errors.append("a stop loss and a take profit are mandatory")
        return errors, None
    tick = symbol["tick"]
    price = (tick["ask"] if side == "buy" else tick["bid"]) if order_type == "market" else num("price")
    if not (price > 0):
        errors.append("no entry price")
        return errors, None
    if order_type == "limit":
        if side == "buy" and not price < tick["ask"]:
            errors.append("a buy limit must be below the ask")
        if side == "sell" and not price > tick["bid"]:
            errors.append("a sell limit must be above the bid")
    if side == "buy" and not (sl < price < tp):
        errors.append("BUY needs SL < entry < TP")
    if side == "sell" and not (tp < price < sl):
        errors.append("SELL needs TP < entry < SL")
    risk_dist, reward_dist = abs(price - sl), abs(tp - price)
    if risk_dist <= 0 or reward_dist / risk_dist < MIN_RR - EPS:
        errors.append(f"R:R below 1:{MIN_RR}")
    step, vmin, vmax = symbol["volume_step"], symbol["volume_min"], symbol["volume_max"]
    if not (volume > 0) or volume < vmin - EPS or volume > min(vmax, cfg.max_volume) + EPS:
        errors.append(f"volume {volume} outside {vmin}..{min(vmax, cfg.max_volume)}")
    elif abs(volume / step - round(volume / step)) > 1e-6:
        errors.append(f"volume {volume} is not a multiple of {step}")
    if symbol["tick_size"] > 0 and volume > 0:
        loss = risk_dist / symbol["tick_size"] * symbol["tick_value"] * volume
        budget = min(account["equity"], account["balance"]) * cfg.max_risk_pct / 100
        if loss > budget * 1.05:
            errors.append(f"risk at the stop {loss:.2f} exceeds {cfg.max_risk_pct}% ({budget:.2f})")
    if any(str(one["symbol"]).upper() == str(symbol["name"]).upper() for one in exposure):
        errors.append("a position or order is already open on the symbol (no grid, no averaging)")
    if req.get("close_by") is not None:
        at = parse_close_by(req.get("close_by"))
        if at is None:
            errors.append(f"close_by is not an ISO time: {req.get('close_by')}")
        elif at <= time.time() + 60:
            errors.append("close_by is not in the future")
    return errors, price


def parse_close_by(value: Any) -> float | None:
    """An ISO time (with Z or an offset) as UTC epoch seconds, or None."""
    if not isinstance(value, str) or not value:
        return None
    try:
        at = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None
    if at.tzinfo is None:
        return None
    return at.timestamp()


def due_closes(
    schedule: dict[str, float], positions: list[dict[str, Any]], open_orders: set[int], now: float
) -> tuple[list[dict[str, Any]], dict[str, float]]:
    """The positions whose end-of-day close has passed, and the schedule kept: an entry stays while its
    ticket is an open position or a pending order (a filled limit's position keeps the order's ticket)."""
    by_ticket = {int(p["ticket"]): p for p in positions}
    due: list[dict[str, Any]] = []
    keep: dict[str, float] = {}
    for key, at in schedule.items():
        ticket = int(key)
        if ticket in by_ticket:
            if at <= now:
                due.append({**by_ticket[ticket], "close_by": _utc(at)})
            else:
                keep[key] = at
        elif ticket in open_orders:
            keep[key] = at
    return due, keep


@dataclass(frozen=True)
class DealCodes:
    """The MT5 deal constants the history reads (mt5.DEAL_*)."""

    buy: int = 0
    sell: int = 1
    entry_in: int = 0
    entry_out: int = 1
    entry_inout: int = 2
    entry_out_by: int = 3


def closed_positions(
    deals: list[Any],
    order_levels: dict[int, tuple[float, float]],
    specs: dict[str, tuple[float, float]],
    codes: DealCodes = DealCodes(),
) -> list[dict[str, Any]]:
    """Positions opened and fully closed within the deals, one record each, oldest close first.

    order_levels: the opening order's (sl, tp) by order ticket (0 means none).
    specs: (tick_size, tick_value) by symbol, to price what the stop put at risk.
    """
    by_position: dict[int, list[Any]] = {}
    for deal in deals:
        if deal.type in (codes.buy, codes.sell) and deal.position_id:
            by_position.setdefault(deal.position_id, []).append(deal)
    out: list[dict[str, Any]] = []
    for position_id, group in by_position.items():
        group.sort(key=lambda d: d.time_msc if hasattr(d, "time_msc") else d.time)
        ins = [d for d in group if d.entry == codes.entry_in]
        outs = [d for d in group if d.entry in (codes.entry_out, codes.entry_out_by)]
        if not ins or not outs or any(d.entry == codes.entry_inout for d in group):
            continue  # opened before the window, still open, or reversed: not a clean closed trade
        vin = sum(d.volume for d in ins)
        vout = sum(d.volume for d in outs)
        if vout + 1e-9 < vin:
            continue  # partly closed
        first = ins[0]
        entry = sum(d.price * d.volume for d in ins) / vin
        exit_ = sum(d.price * d.volume for d in outs) / vout
        sl, tp = order_levels.get(first.order, (0.0, 0.0))
        tick_size, tick_value = specs.get(first.symbol, (0.0, 0.0))
        risk = abs(entry - sl) / tick_size * tick_value * vin if sl and tick_size > 0 else None
        net = sum(d.profit + d.commission + d.swap + getattr(d, "fee", 0.0) for d in group)
        out.append(
            {
                "position_id": int(position_id),
                "symbol": first.symbol,
                "side": "buy" if first.type == codes.buy else "sell",
                "volume": round(vin, 8),
                "open_time": _utc(first.time),
                "close_time": _utc(outs[-1].time),
                "entry_price": entry,
                "exit_price": exit_,
                "sl": sl or None,
                "tp": tp or None,
                "profit": round(net, 2),
                "risk_money": round(risk, 2) if risk is not None else None,
                "magic": int(first.magic) if first.magic else None,
                "comment": first.comment or None,
            }
        )
    out.sort(key=lambda t: t["close_time"])
    return out


def _utc(epoch: float) -> str:
    return datetime.fromtimestamp(epoch, tz=timezone.utc).isoformat().replace("+00:00", "Z")


# ---------------------------------------------------------------------------------------------------------
# MT5 access.


class Broker:
    def __init__(self, cfg: Config):
        import MetaTrader5 as mt5  # Windows only

        self.mt5 = mt5
        self.cfg = cfg
        kwargs: dict[str, Any] = {}
        if os.environ.get("TA_MT5_PATH"):
            # The terminal to attach to, e.g. C:\\...\\MT5-TradingAgents\\terminal64.exe, so a second terminal
            # (one an EA runs on) is never the one this bridge reads or trades.
            kwargs["path"] = os.environ["TA_MT5_PATH"]
        if os.environ.get("TA_MT5_PORTABLE") == "1":
            kwargs["portable"] = True
        if not mt5.initialize(**kwargs):
            raise SystemExit(f"MetaTrader5 initialize failed: {mt5.last_error()}")

    # -- helpers
    def _iso(self, epoch: float) -> str:
        # MT5 times are the server's clock written as if UTC; kept as MT5 states them.
        return datetime.fromtimestamp(epoch, tz=timezone.utc).isoformat().replace("+00:00", "Z")

    def _trade_mode(self, mode: int) -> str:
        mt5 = self.mt5
        return {mt5.ACCOUNT_TRADE_MODE_DEMO: "demo", mt5.ACCOUNT_TRADE_MODE_CONTEST: "contest"}.get(mode, "real")

    def _peak(self, equity: float, balance: float) -> float:
        path = self.cfg.state_file
        state: dict[str, Any] = {}
        if path.exists():
            try:
                state = json.loads(path.read_text())
            except ValueError:
                state = {}
        peak = max(float(state.get("peak_equity", 0)), equity, balance)
        if peak != state.get("peak_equity"):
            path.write_text(json.dumps({"peak_equity": peak, "updated": time.time()}))
        return peak

    def exposure(self) -> list[dict[str, Any]]:
        mt5 = self.mt5
        out: list[dict[str, Any]] = []
        for p in mt5.positions_get() or ():
            out.append(
                {
                    "symbol": p.symbol,
                    "side": "buy" if p.type == mt5.POSITION_TYPE_BUY else "sell",
                    "volume": p.volume,
                    "kind": "position",
                    "ticket": p.ticket,
                    "price_open": p.price_open,
                    "sl": p.sl,
                    "tp": p.tp,
                    "profit": p.profit,
                }
            )
        buys = {mt5.ORDER_TYPE_BUY, mt5.ORDER_TYPE_BUY_LIMIT, mt5.ORDER_TYPE_BUY_STOP, mt5.ORDER_TYPE_BUY_STOP_LIMIT}
        for o in mt5.orders_get() or ():
            out.append(
                {
                    "symbol": o.symbol,
                    "side": "buy" if o.type in buys else "sell",
                    "volume": o.volume_current,
                    "kind": "order",
                    "ticket": o.ticket,
                    "price_open": o.price_open,
                    "sl": o.sl,
                    "tp": o.tp,
                }
            )
        return out

    # -- endpoints
    def account(self) -> dict[str, Any]:
        mt5 = self.mt5
        info = mt5.account_info()
        if info is None:
            raise RuntimeError(f"account_info failed: {mt5.last_error()}")
        mt5.symbol_select(self.cfg.time_symbol, True)
        tick = mt5.symbol_info_tick(self.cfg.time_symbol)
        server_now = int(tick.time) if tick else int(time.time())
        day_start = server_now - server_now % 86400
        deals = mt5.history_deals_get(
            datetime.fromtimestamp(day_start, tz=timezone.utc),
            datetime.fromtimestamp(server_now + 86400, tz=timezone.utc),
        ) or ()
        trading = {mt5.DEAL_TYPE_BUY, mt5.DEAL_TYPE_SELL}
        realized = sum(d.profit + d.commission + d.swap + getattr(d, "fee", 0.0) for d in deals if d.type in trading)
        trades_today = sum(1 for d in deals if d.type in trading and d.entry == mt5.DEAL_ENTRY_IN)
        positions = mt5.positions_get() or ()
        floating = sum(p.profit + p.swap for p in positions)
        return {
            "login": info.login,
            "server": info.server,
            "trade_mode": self._trade_mode(info.trade_mode),
            "currency": info.currency,
            "balance": info.balance,
            "equity": info.equity,
            "margin_free": info.margin_free,
            "leverage": info.leverage,
            "day_start_balance": info.balance - realized,
            "day_pnl": realized + floating,
            "peak_equity": self._peak(info.equity, info.balance),
            "trades_today": trades_today,
            "server_time": self._iso(server_now),
            "exposure": self.exposure(),
        }

    def symbol(self, name: str) -> dict[str, Any]:
        mt5 = self.mt5
        if not mt5.symbol_select(name, True):
            raise LookupError(f"unknown symbol {name}")
        info = mt5.symbol_info(name)
        tick = mt5.symbol_info_tick(name)
        if info is None or tick is None:
            raise LookupError(f"no data for {name}: {mt5.last_error()}")
        return {
            "name": info.name,
            "description": info.description,
            "digits": info.digits,
            "point": info.point,
            "tick_size": info.trade_tick_size,
            "tick_value": info.trade_tick_value,
            "contract_size": info.trade_contract_size,
            "volume_min": info.volume_min,
            "volume_max": info.volume_max,
            "volume_step": info.volume_step,
            "stops_level": info.trade_stops_level,
            "trade_allowed": info.trade_mode == mt5.SYMBOL_TRADE_MODE_FULL,
            "currency_profit": info.currency_profit,
            "tick": {"bid": tick.bid, "ask": tick.ask, "time": self._tick_time(name, tick)},
        }

    def _tick_time(self, name: str, tick: Any) -> str:
        """The tick's time in real UTC (server time minus the server's offset), so a closed market's last
        tick reads as old and the gate's freshness check refuses it."""
        offset = self._server_offset()
        return self._iso(tick.time_msc / 1000 - offset)

    def _server_offset(self) -> float:
        """The server clock's lead over UTC in seconds. Read from a fresh tick (rounded to the quarter hour)
        only when that gives a real time-zone offset; with the market closed the last tick is old, and the
        configured offset is used instead (TA_SERVER_UTC_OFFSET_HOURS, IC Markets: 2, or 3 in US summer
        time), so an old tick still reads as old."""
        return server_offset(self.mt5.symbol_info_tick(self.cfg.time_symbol), time.time(), self.cfg.utc_offset_hours)

    def history(self, days: int) -> dict[str, Any]:
        """Closed positions of the last `days` days, only on the account the bridge is locked to, so the
        record of another demo account (one an EA trades, say) is never mixed in."""
        mt5 = self.mt5
        info = mt5.account_info()
        if info is None:
            raise RuntimeError(f"account_info failed: {mt5.last_error()}")
        if self.cfg.expected_login is None:
            raise ValueError("set TA_EXPECTED_LOGIN to the demo login: history is read only from that account")
        if info.login != self.cfg.expected_login:
            raise ValueError(f"logged in to {info.login}, not {self.cfg.expected_login}: no history given")
        days = max(1, min(int(days), 365))
        offset = self._server_offset()
        now = time.time() + offset  # MT5 history is filtered on server time
        start = now - days * 86400
        deals = list(
            mt5.history_deals_get(
                datetime.fromtimestamp(start, tz=timezone.utc), datetime.fromtimestamp(now + 3600, tz=timezone.utc)
            )
            or ()
        )
        levels: dict[int, tuple[float, float]] = {}
        specs: dict[str, tuple[float, float]] = {}
        for deal in deals:
            if deal.entry == mt5.DEAL_ENTRY_IN and deal.order and deal.order not in levels:
                orders = mt5.history_orders_get(ticket=deal.order) or ()
                levels[deal.order] = (orders[0].sl, orders[0].tp) if orders else (0.0, 0.0)
            if deal.symbol and deal.symbol not in specs:
                spec = mt5.symbol_info(deal.symbol)
                specs[deal.symbol] = (spec.trade_tick_size, spec.trade_tick_value) if spec else (0.0, 0.0)
        codes = DealCodes(
            buy=mt5.DEAL_TYPE_BUY,
            sell=mt5.DEAL_TYPE_SELL,
            entry_in=mt5.DEAL_ENTRY_IN,
            entry_out=mt5.DEAL_ENTRY_OUT,
            entry_inout=mt5.DEAL_ENTRY_INOUT,
            entry_out_by=mt5.DEAL_ENTRY_OUT_BY,
        )
        trades = closed_positions(deals, levels, specs, codes)
        # Deal times are server time: shifted back to real UTC like the quotes.
        for trade in trades:
            for key in ("open_time", "close_time"):
                moment = datetime.fromisoformat(trade[key].replace("Z", "+00:00")).timestamp() - offset
                trade[key] = _utc(moment)
        return {
            "login": info.login,
            "server": info.server,
            "trade_mode": self._trade_mode(info.trade_mode),
            "currency": info.currency,
            "balance": info.balance,
            "from": _utc(start - offset),
            "through": _utc(now - offset),
            "trades": trades,
        }

    def bars(self, symbol: str, timeframe: str, count: int) -> dict[str, Any]:
        mt5 = self.mt5
        frames = {
            "M5": mt5.TIMEFRAME_M5,
            "M15": mt5.TIMEFRAME_M15,
            "M30": mt5.TIMEFRAME_M30,
            "H1": mt5.TIMEFRAME_H1,
            "H4": mt5.TIMEFRAME_H4,
            "D1": mt5.TIMEFRAME_D1,
        }
        if timeframe not in frames:
            raise ValueError(f"timeframe must be one of {', '.join(frames)}")
        count = max(1, min(int(count), 100000))  # up to 100k for a backtest (MT5's 'Max bars in chart' also caps it)
        mt5.symbol_select(symbol, True)
        server_now = time.time() + self._server_offset()
        # A terminal that has just started loads history lazily: the first copy starts the download and may
        # return nothing or only old bars. Ask again a few times before answering.
        rates = None
        for attempt in range(BAR_SYNC_ATTEMPTS):
            rates = mt5.copy_rates_from_pos(symbol, frames[timeframe], 0, count)
            if not bars_need_sync(rates, server_now, timeframe):
                break
            if attempt < BAR_SYNC_ATTEMPTS - 1:
                time.sleep(BAR_SYNC_WAIT_S)
        if rates is None:
            raise LookupError(f"no bars for {symbol}: {mt5.last_error()}")
        bars = [
            {
                "time": self._iso(int(r["time"])),
                "open": float(r["open"]),
                "high": float(r["high"]),
                "low": float(r["low"]),
                "close": float(r["close"]),
                "tick_volume": float(r["tick_volume"]),
                "spread": float(r["spread"]),
            }
            for r in rates
        ]
        return {"symbol": symbol, "timeframe": timeframe, "server_now": self._iso(server_now), "bars": bars}

    def order(self, req: dict[str, Any]) -> dict[str, Any]:
        mt5 = self.mt5
        account = self.account()
        symbol = self.symbol(str(req.get("symbol", "")))
        errors, price = validate_order(req, account, symbol, account["exposure"], self.cfg)
        if errors:
            return {"ok": False, "error": "; ".join(errors)}
        info = mt5.symbol_info(symbol["name"])
        filling = mt5.ORDER_FILLING_IOC if info.filling_mode & 2 else (
            mt5.ORDER_FILLING_FOK if info.filling_mode & 1 else mt5.ORDER_FILLING_RETURN
        )
        market = req["order_type"] == "market"
        buy = req["side"] == "buy"
        request = {
            "action": mt5.TRADE_ACTION_DEAL if market else mt5.TRADE_ACTION_PENDING,
            "symbol": symbol["name"],
            "volume": float(req["volume"]),
            "type": (mt5.ORDER_TYPE_BUY if buy else mt5.ORDER_TYPE_SELL)
            if market
            else (mt5.ORDER_TYPE_BUY_LIMIT if buy else mt5.ORDER_TYPE_SELL_LIMIT),
            "price": price,
            "sl": float(req["sl"]),
            "tp": float(req["tp"]),
            "deviation": self.cfg.deviation_points,
            "magic": self.cfg.magic,
            "comment": str(req.get("comment", "TradingAgents"))[:31],
            "type_time": mt5.ORDER_TIME_GTC,
            "type_filling": filling,
        }
        close_by = parse_close_by(req.get("close_by"))
        if close_by is not None and not market:
            # A limit not filled by the close time expires on the server, in its own clock.
            request["type_time"] = mt5.ORDER_TIME_SPECIFIED
            request["expiration"] = int(close_by + self._server_offset())
        check = mt5.order_check(request)
        if check is None or check.retcode != 0:
            return {
                "ok": False,
                "retcode": getattr(check, "retcode", None),
                "error": f"order_check refused: {getattr(check, 'comment', mt5.last_error())}",
            }
        result = mt5.order_send(request)
        if result is None:
            return {"ok": False, "error": f"order_send failed: {mt5.last_error()}"}
        done = result.retcode in (mt5.TRADE_RETCODE_DONE, mt5.TRADE_RETCODE_PLACED)
        if done and close_by is not None and result.order:
            schedule = self._eod_load()
            schedule[str(result.order)] = close_by
            self._eod_save(schedule)
        return {
            "ok": done,
            "retcode": result.retcode,
            "comment": result.comment,
            "order": result.order,
            "deal": result.deal,
            "volume": result.volume,
            "price": result.price,
            **({} if done else {"error": result.comment}),
        }


    # -- end-of-day close
    def _eod_path(self) -> Path:
        path = self.cfg.state_file
        return path.with_name(f"{path.stem}_eod.json")

    def _eod_load(self) -> dict[str, float]:
        path = self._eod_path()
        if not path.exists():
            return {}
        try:
            data = json.loads(path.read_text())
        except ValueError:
            return {}
        return {str(k): float(v) for k, v in data.items()} if isinstance(data, dict) else {}

    def _eod_save(self, schedule: dict[str, float]) -> None:
        self._eod_path().write_text(json.dumps(schedule))

    def close_due(self, dry: bool) -> dict[str, Any]:
        """Close at market the positions past their end-of-day time. SL and TP are not touched; with `dry`
        or orders disabled, it only lists them."""
        mt5 = self.mt5
        account = self.account()
        positions = [one for one in account["exposure"] if one["kind"] == "position"]
        orders = {int(one["ticket"]) for one in account["exposure"] if one["kind"] == "order"}
        due, keep = due_closes(self._eod_load(), positions, orders, time.time())
        refuse = None
        if not self.cfg.allow_orders:
            refuse = "orders are disabled on the bridge"
        elif not is_demo(account):
            refuse = "not a demo account"
        elif self.cfg.expected_login is not None and account.get("login") != self.cfg.expected_login:
            refuse = f"logged in to {account.get('login')}, expected {self.cfg.expected_login}"
        dry = dry or refuse is not None
        closed: list[dict[str, Any]] = []
        for one in due:
            entry = {"ticket": int(one["ticket"]), "symbol": one["symbol"], "close_by": one["close_by"], "ok": True}
            if dry:
                if refuse:
                    entry["error"] = refuse
                closed.append(entry)
                keep[str(one["ticket"])] = parse_close_by(one["close_by"]) or 0.0
                continue
            tick = mt5.symbol_info_tick(one["symbol"])
            sell = one["side"] == "buy"
            info = mt5.symbol_info(one["symbol"])
            filling = mt5.ORDER_FILLING_IOC if info.filling_mode & 2 else (
                mt5.ORDER_FILLING_FOK if info.filling_mode & 1 else mt5.ORDER_FILLING_RETURN
            )
            result = mt5.order_send(
                {
                    "action": mt5.TRADE_ACTION_DEAL,
                    "symbol": one["symbol"],
                    "volume": float(one["volume"]),
                    "type": mt5.ORDER_TYPE_SELL if sell else mt5.ORDER_TYPE_BUY,
                    "position": int(one["ticket"]),
                    "price": tick.bid if sell else tick.ask,
                    "deviation": self.cfg.deviation_points,
                    "magic": self.cfg.magic,
                    "comment": "TradingAgents EOD close",
                    "type_time": mt5.ORDER_TIME_GTC,
                    "type_filling": filling,
                }
            )
            if result is None or result.retcode != mt5.TRADE_RETCODE_DONE:
                entry["ok"] = False
                entry["error"] = getattr(result, "comment", None) or str(mt5.last_error())
                keep[str(one["ticket"])] = parse_close_by(one["close_by"]) or 0.0
            closed.append(entry)
        self._eod_save(keep)
        listed = {c["ticket"] for c in closed}
        return {"dry": dry, "closed": closed, "pending": sum(1 for k in keep if int(k) not in listed)}


# ---------------------------------------------------------------------------------------------------------
# HTTP.


def make_handler(broker: Any, cfg: Config) -> type[BaseHTTPRequestHandler]:
    class Handler(BaseHTTPRequestHandler):
        def _send(self, status: int, body: dict[str, Any]) -> None:
            data = json.dumps(body).encode()
            self.send_response(status)
            self.send_header("content-type", "application/json")
            self.send_header("content-length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def _authorized(self) -> bool:
            given = self.headers.get("authorization", "")
            return hmac.compare_digest(given.encode(), f"Bearer {cfg.token}".encode())

        def _route(self, method: str) -> None:
            if not self._authorized():
                self._send(401, {"error": "unauthorized"})
                return
            url = urlparse(self.path)
            query = {k: v[0] for k, v in parse_qs(url.query).items()}
            try:
                if method == "GET" and url.path == "/health":
                    self._send(200, {"ok": True, "orders_enabled": cfg.allow_orders})
                elif method == "GET" and url.path == "/account":
                    self._send(200, broker.account())
                elif method == "GET" and url.path == "/symbol":
                    self._send(200, broker.symbol(query.get("name", "")))
                elif method == "GET" and url.path == "/bars":
                    self._send(
                        200, broker.bars(query.get("symbol", ""), query.get("timeframe", ""), int(query.get("count", "300")))
                    )
                elif method == "GET" and url.path == "/history":
                    self._send(200, broker.history(int(query.get("days", "30"))))
                elif method == "POST" and url.path == "/close_due":
                    length = int(self.headers.get("content-length", "0"))
                    body = json.loads(self.rfile.read(length)) if 0 < length <= 10_000 else {}
                    result = broker.close_due(bool(body.get("dry", True)))
                    if result["closed"]:
                        print(f"[close_due] {json.dumps(result)}", flush=True)
                    self._send(200, result)
                elif method == "POST" and url.path == "/order":
                    length = int(self.headers.get("content-length", "0"))
                    if length <= 0 or length > 10_000:
                        self._send(400, {"error": "bad body"})
                        return
                    req = json.loads(self.rfile.read(length))
                    result = broker.order(req)
                    print(f"[order] {json.dumps(req)} -> {json.dumps(result)}", flush=True)
                    self._send(200, result)
                else:
                    self._send(404, {"error": "not found"})
            except (LookupError, ValueError) as error:
                self._send(400, {"error": str(error)})
            except Exception as error:  # noqa: BLE001 - every failure answers, none crashes the bridge
                self._send(500, {"error": f"{type(error).__name__}: {error}"})

        def do_GET(self) -> None:  # noqa: N802
            self._route("GET")

        def do_POST(self) -> None:  # noqa: N802
            self._route("POST")

        def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
            sys.stderr.write(f"[bridge] {self.address_string()} {format % args}\n")

    return Handler


def main() -> None:
    cfg = Config.from_env(dict(os.environ))
    broker = Broker(cfg)
    account = broker.account()
    if not is_demo(account):
        # Reading a live account is not the harm, but this bridge is for the demo account only.
        raise SystemExit(f"Refusing to start: {account['login']}@{account['server']} is not a demo account")
    print(
        f"MT5 bridge on http://{cfg.host}:{cfg.port} for demo {account['login']}@{account['server']}, "
        f"orders {'ENABLED' if cfg.allow_orders else 'disabled'}",
        flush=True,
    )
    # Single-threaded on purpose: the MetaTrader5 package is not thread safe.
    HTTPServer((cfg.host, cfg.port), make_handler(broker, cfg)).serve_forever()


if __name__ == "__main__":
    main()
