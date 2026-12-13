"""Does the repo's Risk Gate (H4 stack + no-chase) change the candidates? Usage: python gatecheck.py <data_dir> [out.md]"""
import sys, pandas as pd
from engine import load, simulate, stats
import strategies as S
from experiments import COSTS
DATA = sys.argv[1]; OUT = sys.argv[2] if len(sys.argv) > 2 else "gatecheck.md"
C = {"XAUUSD": (16.5, 17.5, 21, 22, True), "BTCUSD": (10, 16.5, 20, 22, False)}
H1 = {"XAUUSD": [(16, 17, 21)], "BTCUSD": [(10, 16, 20), (10, 17, 20)]}
f = lambda s: f"{s.get('n',0)} köt, {s.get('avgR','')} R/köt, PF {s.get('PF','')}, t {s.get('t','')}, DD {s.get('maxDD_R','')}R"
out = ["# Risk Gate hatása a jelöltekre\n"]
for sym, (rs, re_, te, eod, tr) in C.items():
    cost = COSTS[sym]["base"]; m = load(f"{DATA}/{sym}_M15.csv"); split = m.index[int(len(m) * 0.6)]
    h = load(f"{DATA}/{sym}_H1.csv"); h = h[h.index >= "2016-01-01"]
    for g in (False, True):
        t = simulate(m, S.session_breakout(m, rs, re_, te, "opposite", 2.0, tr, 1.0, 20, gate=g), cost, 96, eod_hour=eod)
        out.append(f"\n## {sym} {'GATE-tel' if g else 'gate nélkül'}\n- M15 teljes: {f(stats(t))}\n- M15 OOS: {f(stats(t[t.time >= split]))}")
        for (a, b, c) in H1[sym]:
            th = simulate(h, S.session_breakout(h, a, b, c, "opposite", 2.0, tr, 1.0, 20, gate=g), cost, 24, eod_hour=eod)
            out.append(f"- H1 {a}-{b}h teljes: {f(stats(th))}\n- H1 {a}-{b}h M15 előtti (független): {f(stats(th[th.time < m.index[0]]))}")
open(OUT, "w", encoding="utf-8").write("\n".join(out) + "\n"); print("\n".join(out))
