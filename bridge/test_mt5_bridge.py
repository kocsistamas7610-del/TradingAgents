# SPDX-License-Identifier: Apache-2.0
"""The bridge's own order checks, without MetaTrader5: python -m unittest bridge/test_mt5_bridge.py"""

import sys
import unittest
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).parent))
from mt5_bridge import Config, server_offset, validate_order  # noqa: E402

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


class ServerOffset(unittest.TestCase):
    def test_fresh_tick_gives_offset(self):
        now = 1_800_000_000.0
        self.assertEqual(server_offset(SimpleNamespace(time=now + 7200 + 5), now, 3), 7200.0)

    def test_weekend_tick_falls_back(self):
        now = 1_800_000_000.0
        old = SimpleNamespace(time=now - 2 * 86400 + 7200)
        self.assertEqual(server_offset(old, now, 2), 7200.0)


if __name__ == "__main__":
    unittest.main()
