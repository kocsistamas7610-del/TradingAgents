# SPDX-License-Identifier: Apache-2.0
"""The bridge's own order checks, without MetaTrader5: python -m unittest bridge/test_mt5_bridge.py"""

import sys
import time
import unittest
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).parent))
from mt5_bridge import Config, bars_need_sync, closed_positions, due_closes, parse_close_by, server_offset, validate_order  # noqa: E402

CFG = Config(token="x" * 16, allow_orders=True, expected_login=123)
ACCOUNT = {"login": 123, "server": "ICMarketsSC-Demo", "trade_mode": "demo", "balance": 10_000.0, "equity": 10_000.0}
GOLD = {
    "name": "XAUUSD",
    "tick_size": 0.01,
    "tick_value": 1.0,
    "volume_min": 0.01,
    "volume_max": 100.0,
    "volume_step": 0.01,
    "tick": {"bid": 2599.8, "ask": 2600.0},
}
REQ = {
    "symbol": "XAUUSD",
    "side": "buy",
    "order_type": "market",
    "volume": 0.04,
    "price": 2600.0,
    "sl": 2590.0,
    "tp": 2625.0,
    "expected_login": 123,
}


def check(req=None, account=None, exposure=None, cfg=CFG):
    return validate_order({**REQ, **(req or {})}, {**ACCOUNT, **(account or {})}, GOLD, exposure or [], cfg)[0]


class OrderChecks(unittest.TestCase):
    def test_clean_order_passes(self):
        self.assertEqual(check(), [])

    def test_orders_disabled_by_default(self):
        self.assertTrue(check(cfg=Config(token="x" * 16)))

    def test_live_account_refused(self):
        self.assertTrue(check(account={"trade_mode": "real"}))
        self.assertTrue(check(account={"server": "ICMarketsSC-Live07"}))

    def test_other_login_refused(self):
        self.assertTrue(check(account={"login": 999}))

    def test_sl_tp_mandatory_and_sided(self):
        self.assertTrue(check(req={"sl": 0}))
        self.assertTrue(check(req={"tp": None}))
        self.assertTrue(check(req={"sl": 2610}))

    def test_rr_below_two_refused(self):
        self.assertTrue(check(req={"tp": 2615}))

    def test_risk_cap(self):
        self.assertTrue(check(req={"volume": 0.2}))  # 2000 USD at the stop on 10k

    def test_no_grid(self):
        self.assertTrue(check(exposure=[{"symbol": "XAUUSD"}]))

    def test_volume_step(self):
        self.assertTrue(check(req={"volume": 0.045}))


def deal(position, entry, kind, price, volume=0.04, profit=0.0, order=0, t=1_800_000_000, symbol="XAUUSD"):
    return SimpleNamespace(
        position_id=position, entry=entry, type=kind, price=price, volume=volume, profit=profit,
        commission=-0.14, swap=0.0, fee=0.0, order=order, time=t, symbol=symbol, magic=0, comment="",
    )


class History(unittest.TestCase):
    def test_closed_position_with_stop(self):
        deals = [deal(1, 0, 0, 2600.0, order=11), deal(1, 1, 1, 2625.0, profit=100.0, t=1_800_003_600)]
        [trade] = closed_positions(deals, {11: (2590.0, 2625.0)}, {"XAUUSD": (0.01, 1.0)})
        self.assertEqual(trade["side"], "buy")
        self.assertEqual(trade["profit"], 99.72)
        self.assertEqual(trade["risk_money"], 40.0)
        self.assertEqual(trade["sl"], 2590.0)

    def test_open_or_partial_positions_are_left_out(self):
        open_only = [deal(2, 0, 1, 2600.0)]
        partial = [deal(3, 0, 0, 2600.0, volume=0.04), deal(3, 1, 1, 2605.0, volume=0.02)]
        self.assertEqual(closed_positions(open_only + partial, {}, {}), [])

    def test_no_stop_means_no_risk(self):
        deals = [deal(4, 0, 1, 2600.0, order=12), deal(4, 1, 0, 2610.0, profit=-40.0)]
        [trade] = closed_positions(deals, {12: (0.0, 0.0)}, {"XAUUSD": (0.01, 1.0)})
        self.assertIsNone(trade["sl"])
        self.assertIsNone(trade["risk_money"])
        self.assertEqual(trade["side"], "sell")


class ServerOffset(unittest.TestCase):
    def test_fresh_tick_gives_offset(self):
        now = 1_800_000_000.0
        self.assertEqual(server_offset(SimpleNamespace(time=now + 7200 + 5), now, 3), 7200.0)

    def test_weekend_tick_falls_back(self):
        now = 1_800_000_000.0
        old = SimpleNamespace(time=now - 2 * 86400 + 7200)
        self.assertEqual(server_offset(old, now, 2), 7200.0)


class BarSync(unittest.TestCase):
    def test_nothing_or_old_bars_need_sync(self):
        now = 1_800_000_000.0
        self.assertTrue(bars_need_sync(None, now, "M15"))
        self.assertTrue(bars_need_sync([], now, "M15"))
        self.assertTrue(bars_need_sync([{"time": now - 6 * 3600}], now, "M15"))

    def test_fresh_bars_do_not(self):
        now = 1_800_000_000.0
        self.assertFalse(bars_need_sync([{"time": now - 600}], now, "M15"))
        self.assertFalse(bars_need_sync([{"time": now - 3 * 3600}], now, "H1"))


if __name__ == "__main__":
    unittest.main()


class EndOfDayClose(unittest.TestCase):
    def test_close_by_must_be_valid_and_ahead(self):
        ahead = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(time.time() + 3600))
        past = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(time.time() - 60))
        self.assertEqual(check({"close_by": ahead}), [])
        self.assertTrue(any("future" in e for e in check({"close_by": past})))
        self.assertTrue(any("ISO" in e for e in check({"close_by": "ma este"})))
        self.assertIsNone(parse_close_by("2026-12-15T20:00:00"))  # no zone: refused

    def test_due_positions_close_others_stay(self):
        positions = [
            {"ticket": 1, "symbol": "XAUUSD", "side": "buy", "volume": 0.04},
            {"ticket": 2, "symbol": "BTCUSD", "side": "sell", "volume": 0.01},
            {"ticket": 9, "symbol": "EURUSD", "side": "buy", "volume": 0.1},  # not ours: never in the schedule
        ]
        schedule = {"1": 1000.0, "2": 5000.0, "3": 1000.0, "4": 900.0}
        due, keep = due_closes(schedule, positions, open_orders={4}, now=2000.0)
        self.assertEqual([d["ticket"] for d in due], [1])
        self.assertEqual(keep, {"2": 5000.0, "4": 900.0})  # 3 is gone (hit SL/TP); 4 still a pending limit
