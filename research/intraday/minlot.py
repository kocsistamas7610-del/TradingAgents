"""The live account's lot granularity: 5000 USD at 0.4% = 20 USD risk, 0.01 lot minimum, 0.01 step, the Risk
Gate's sizing (loss per lot = SL distance x contract + 7 USD commission). A trade whose 0.01 lot already
risks more than 20 USD is vetoed; the others get floor(20 / loss_per_lot, 0.01) lots, so the USD risk varies.
Usage: python minlot.py <data_dir> <out.md> [--balance=5000] [--risk=0.4]"""
import sys, json, itertools, numpy as np, pandas as pd
from engine import load, simulate, stats
import strategies as S
from experiments import COSTS

DATA, OUT = sys.argv[1], sys.argv[2]
arg = lambda k, d: float(next((a.split("=", 1)[1] for a in sys.argv[3:] if a.startswith(f"--{k}=")), d))
BAL, RISK = arg("balance", 5000), arg("risk", 0.4)
BUDGET = BAL * RISK / 100
COMM_LOT, STEP, VMIN = 7.0, 0.01, 0.01
try:
    SPEC = json.load(open(f"{DATA}/symbols.json", encoding="utf-8"))
except OSError:
    SPEC = {}
CONTRACT = {s: float(SPEC.get(s, {}).get("contract_size", d)) for s, d in (("XAUUSD", 100.0), ("BTCUSD", 1.0))}
C = {"BTCUSD": dict(rs=10, re=16.5, te=20, tr=False), "XAUUSD": dict(rs=16.5, re=17.5, te=21, tr=True)}
EOD = 22

def sized(t, sym):
    if len(t) == 0: return t, 0
    t = t.copy(); risk = (t.entry - t.sl).abs()
    lpl = risk * CONTRACT[sym] + COMM_LOT
    lot = np.floor(BUDGET / lpl / STEP + 1e-9) * STEP
    ok = lot >= VMIN - 1e-12
    t["lot"] = lot; t["usd_risk"] = lot * lpl; t["usd"] = t.R * risk * CONTRACT[sym] * lot
    return t[ok], int((~ok).sum())

def usd_line(t):
    if len(t) == 0: return "–"
    eq = t.usd.cumsum(); dd = (eq.cummax().clip(lower=0) - eq).max()
    return f"össz {t.usd.sum():+.0f} USD, max DD {dd:.0f} USD ({dd / BAL * 100:.1f}%), átl. kockázat {t.usd_risk.mean():.1f} USD"

f = lambda s: f"{s.get('n',0)} köt, {s.get('avgR','')}R/köt, PF {s.get('PF','')}, t {s.get('t','')}, DD {s.get('maxDD_R','')}R"
def bar(s): return s.get("n", 0) >= 100 and s.get("avgR", -1) > 0 and s.get("PF", 0) >= 1.3 and s.get("maxDD_R", 99) <= 12

def run(df, p, sym, hold, gate, rs=None, re_=None, te=None):
    sig = S.session_breakout(df, p["rs"] if rs is None else rs, p["re"] if re_ is None else re_, p["te"] if te is None else te,
                             "opposite", 2.0, p["tr"], 1.0, 20, gate=gate)
    return simulate(df, sig, COSTS[sym]["base"], hold, eod_hour=EOD)

out = [f"# Min. lot korlát: {BAL:.0f} USD, {RISK}% = {BUDGET:.0f} USD/kötés, 0,01 lot min.\n"]
for sym, p in C.items():
    m = load(f"{DATA}/{sym}_M15.csv"); split = m.index[int(len(m) * 0.6)]
    h = load(f"{DATA}/{sym}_H1.csv"); h = h[(h.index >= "2016-01-01") & (h.index < m.index[0])]
    days = (m.index[-1] - m.index[0]).days
    out.append(f"\n## {sym} ({'jelölt' if sym == 'BTCUSD' else 'megfigyelés'}), max SL-távolság 0,01 lottal: {(BUDGET - COMM_LOT * VMIN) / (CONTRACT[sym] * VMIN):.2f}\n")
    for gate in (False, True):
        t0 = run(m, p, sym, 96, gate); t, veto = sized(t0, sym)
        out.append(f"### {'Risk Gate szűrővel (élő)' if gate else 'gate szűrő nélkül'}")
        out.append(f"- M15 korlát nélkül: {f(stats(t0))}")
        out.append(f"- M15 korláttal: {f(stats(t))} – kiesett {veto}/{len(t0)} ({veto / max(len(t0),1) * 100:.0f}%), {len(t) / days:.2f} jel/nap; {usd_line(t)}")
        out.append(f"- M15 OOS korláttal: {f(stats(t[t.time >= split]) if len(t) else {})}")
        for r0, r1 in dict.fromkeys([(int(p['rs']), int(np.floor(p['re']))), (int(np.ceil(p['rs'])), int(np.ceil(p['re'])))]):
            th, vh = sized(run(h, p, sym, 24, gate, r0, r1, p["te"]), sym)
            s = stats(th) if len(th) else {}
            out.append(f"- H1 független {r0}-{r1}h korláttal: {f(s)} – kiesett {vh}; {usd_line(th)} → mérce: {'✅' if bar(s) else '❌'}")
    if sym == "BTCUSD":
        rows = []
        for rs, re_, te in itertools.product((9, 10, 11), (15.5, 16.5, 17.5), (19, 20, 21)):
            t, _ = sized(run(m, p, sym, 96, True, rs, re_, te), sym)
            rows.append(stats(t).get("avgR", np.nan) if len(t) else np.nan)
        rows = np.array(rows, float)
        out.append(f"\nSzomszédok (gate + korlát, 27 db): pozitív {np.mean(rows > 0) * 100:.0f}%, medián {np.nanmedian(rows):+.3f}R, legrosszabb {np.nanmin(rows):+.3f}R")
open(OUT, "w", encoding="utf-8").write("\n".join(out) + "\n"); print("\n".join(out))
