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

Endpoints: GET /health, GET /account, GET /symbol?name=, GET /bars?symbol=&timeframe=&count=, POST /order.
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
    return errors, price


# ---------------------------------------------------------------------------------------------------------
# MT5 access.


class Broker:
    def __init__(self, cfg: Config):
        import MetaTrader5 as mt5  # Windows only

        self.mt5 = mt5
        self.cfg = cfg
        kwargs: dict[str, Any] = {}
        if os.environ.get("TA_MT5_PATH"):
            kwargs["path"] = os.environ["TA_MT5_PATH"]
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
        rates = mt5.copy_rates_from_pos(symbol, frames[timeframe], 0, count)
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
        return {"symbol": symbol, "timeframe": timeframe, "bars": bars}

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
