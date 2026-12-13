"""Independent long-history check of EVERY session hypothesis on H1 bars BEFORE the M15 period, next to its
M15 IS/OOS result, against the pre-registered bar. Usage:
  python h1check.py <data_dir> <out.md> --symbols=EURUSD,USTEC,DE40
A hypothesis passes only if: M15 IS > 0 and OOS > 0, and on the independent H1 segment >= 100 trades,
expectancy > 0, PF >= 1.3, max DD <= 12R (both H1 roundings of the range are shown; the weaker one counts)."""
import sys, numpy as np
from engine import load, simulate, stats
import strategies as S
from experiments import COSTS, SYMBOLS, EOD

DATA, OUT = sys.argv[1], sys.argv[2]
# (name, range start, range end, trade end, SL mode, trend) - the same pre-registered session hypotheses
HYP = [("A1 London ORB", 10, 11, 16, "opposite", False), ("A1t London ORB + D1", 10, 11, 16, "opposite", True),
       ("A2 Asia->London", 1, 10, 16, "opposite", False), ("A2t Asia->London + D1", 1, 10, 16, "opposite", True),
       ("A3 NY ORB", 16.5, 17.5, 21, "opposite", False), ("A3t NY ORB + D1", 16.5, 17.5, 21, "opposite", True),
       ("A4 London->NY", 10, 16.5, 20, "opposite", False)]
f = lambda s: f"{s.get('n',0)} köt, {s.get('avgR','')}R, PF {s.get('PF','')}, DD {s.get('maxDD_R','')}R"
def ok(s): return s.get("n", 0) >= 100 and s.get("avgR", -1) > 0 and s.get("PF", 0) >= 1.3 and s.get("maxDD_R", 99) <= 12
out = ["# Független H1 ellenőrzés minden szekció-hipotézisre\n", "Mérce: M15 IS és OOS > 0; H1 (az M15 előtt): ≥100 köt, >0, PF ≥ 1,3, DD ≤ 12R – a gyengébb kerekítés számít.\n"]
for sym in SYMBOLS:
    try:
        m = load(f"{DATA}/{sym}_M15.csv"); h = load(f"{DATA}/{sym}_H1.csv")
    except FileNotFoundError as e:
        out.append(f"\n## {sym}: hiányzó fájl ({e})"); continue
    cost = COSTS[sym]["base"]; split = m.index[int(len(m) * 0.6)]
    h = h[(h.index >= "2012-01-01") & (h.index < m.index[0])]
    out.append(f"\n## {sym}: M15 {m.index[0]:%Y-%m-%d}–{m.index[-1]:%Y-%m-%d}, független H1 {h.index[0] if len(h) else '-'}–{m.index[0]:%Y-%m-%d}\n")
    for name, rs, re_, te, slm, tr in HYP:
        t = simulate(m, S.session_breakout(m, rs, re_, te, slm, 2.0, tr), cost, 96, eod_hour=EOD)
        a, b = (stats(t[t.time < split]), stats(t[t.time >= split])) if len(t) else ({}, {})
        res = []
        for r0, r1 in dict.fromkeys([(int(rs), int(np.floor(re_))), (int(np.ceil(rs)), int(np.ceil(re_)))]):
            th = simulate(h, S.session_breakout(h, r0, r1, te, slm, 2.0, tr), cost, 24, eod_hour=EOD) if len(h) else []
            res.append((f"{r0}-{r1}h", stats(th) if len(th) else {"n": 0}))
        verdict = a.get("avgR", -1) > 0 and b.get("avgR", -1) > 0 and all(ok(s) for _, s in res)
        out.append(f"- **{name}** {'✅ ÁTMEGY' if verdict else '❌'} | M15 IS {f(a)} | OOS {f(b)} | " + " | ".join(f"H1 {k}: {f(s)}" for k, s in res))
open(OUT, "w", encoding="utf-8").write("\n".join(out) + "\n"); print("\n".join(out))
