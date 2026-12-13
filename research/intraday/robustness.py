"""Robustness of the two candidates: parameter neighbours (M15) + long-history check on H1.
Usage: python robustness.py <data_dir> [out.md]"""
import sys, itertools, pandas as pd, numpy as np
from engine import load, simulate, stats
import strategies as S
from experiments import COSTS

DATA = sys.argv[1] if len(sys.argv) > 1 else "data"
OUT = sys.argv[2] if len(sys.argv) > 2 else "robustness.md"
H1_ONLY = "--h1-only" in sys.argv

CANDS = {
  "XAUUSD A3t NY ORB + D1 trend": dict(sym="XAUUSD", base=dict(rs=16.5, re=17.5, te=21, eod=22, rr=2.0, trend=True, tn=20),
        grid=dict(re=[17.0, 17.5, 18.0], te=[20, 21], eod=[21, 22, 23], rr=[2.0, 3.0], tn=[10, 20, 50])),
  "BTCUSD A4 London range -> NY": dict(sym="BTCUSD", base=dict(rs=10, re=16.5, te=20, eod=22, rr=2.0, trend=False, tn=20),
        grid=dict(rs=[9, 10, 11], re=[15.5, 16.5, 17.5], te=[19, 20, 21], eod=[21, 22, 23], rr=[2.0, 3.0])),
}

def run(df, p, cost, hold):
    sig = S.session_breakout(df, p["rs"], p["re"], p["te"], "opposite", p["rr"], p["trend"], 1.0, p["tn"])
    return simulate(df, sig, cost, hold, eod_hour=p["eod"])

def fmt(s):
    return f"{s.get('n',0)} köt, {s.get('avgR','')} R/köt, PF {s.get('PF','')}, t {s.get('t','')}, DD {s.get('maxDD_R','')}R"

def main():
    out = ["# Robusztusság + hosszú történet\n"]
    for name, c in CANDS.items():
        sym = c["sym"]; cost = COSTS[sym]["base"]
        df = load(f"{DATA}/{sym}_M15.csv"); split = df.index[int(len(df) * 0.6)]
        out.append(f"\n## {name} – paraméter-szomszédok (M15, base költség)\n")
        keys = list(c["grid"]); rows = []
        for combo in ([] if H1_ONLY else itertools.product(*c["grid"].values())):
            p = dict(c["base"]); p.update(dict(zip(keys, combo)))
            if p["te"] > p["eod"]: continue
            t = run(df, p, cost, 96)
            a, o = stats(t), stats(t[t.time >= split]) if len(t) else {"n": 0}
            rows.append((combo, a, o))
        if rows:
            av = np.array([r[1].get("avgR", np.nan) for r in rows], float); ov = np.array([r[2].get("avgR", np.nan) for r in rows], float)
            out.append(f"{len(rows)} változat. Teljes időszak pozitív: {np.mean(av > 0)*100:.0f}%, medián {np.nanmedian(av):+.3f} R/köt; "
                       f"OOS pozitív: {np.mean(ov > 0)*100:.0f}%, medián {np.nanmedian(ov):+.3f}; legrosszabb teljes {np.nanmin(av):+.3f}, legjobb {np.nanmax(av):+.3f}\n")
            out.append("| " + " | ".join(keys) + " | teljes | OOS |\n|" + "---|" * (len(keys) + 2))
            for combo, a, o in rows:
                out.append("| " + " | ".join(str(x) for x in combo) + f" | {fmt(a)} | {fmt(o)} |")
        # long history on H1 (independent, older data)
        try:
            h = load(f"{DATA}/{sym}_H1.csv")
        except FileNotFoundError:
            continue
        h = h[h.index >= ("2010-01-01" if sym == "XAUUSD" else "2018-01-01")]
        hv = [(int(c["base"]["rs"]), int(np.floor(c["base"]["re"]))), (int(np.ceil(c["base"]["rs"])), int(np.ceil(c["base"]["re"])))]
        for rs, re_ in dict.fromkeys(hv):
            p = dict(c["base"]); p["rs"], p["re"] = rs, re_
            t = run(h, p, cost, 24)
            pre = t[t.time < df.index[0]] if len(t) else t
            ovl = t[t.time >= df.index[0]] if len(t) else t
            out.append(f"\n### {name} – H1 hosszú történet ({h.index[0]:%Y}–{h.index[-1]:%Y}, H1 range {rs}–{re_}h)\n")
            out.append(f"- Teljes: {fmt(stats(t))}")
            out.append(f"- M15 adat ELŐTTI időszak (független): {fmt(stats(pre))}")
            out.append(f"- Átfedés az M15 időszakkal (H1-közelítés ellenőrzése): {fmt(stats(ovl))}")
            if len(t):
                y = t.groupby(t.time.dt.year).R.agg(["count", "sum"]).round(1)
                out.append("- Évenként: " + ", ".join(f"{yr}: {int(r['count'])}/{r['sum']:+.1f}R" for yr, r in y.iterrows()))
                out.append("- Long vs short: " + ", ".join(f"{'long' if d>0 else 'short'} {fmt(stats(t[t.dir==d]))}" for d in (1, -1)))
        # long/short split on M15 base too
        tb = run(df, c["base"], cost, 96)
        out.append("- M15 long vs short: " + ", ".join(f"{'long' if d>0 else 'short'} {fmt(stats(tb[tb.dir==d]))}" for d in (1, -1)))
    open(OUT, "w", encoding="utf-8").write("\n".join(out) + "\n")
    print("\n".join(out))

if __name__ == "__main__":
    main()
