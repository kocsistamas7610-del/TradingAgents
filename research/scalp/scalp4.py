"""Round 4: N4 + multi-timeframe trend filter (PREREG4.md). Usage: python scalp4.py <data_dir> <out.md> --tf=M5|M15"""
import sys, itertools, numpy as np, pandas as pd
import scalp as B, scalp2 as S2
from scalp import load, stats, ema, htf_on_ltf, run, fmt, usd

DATA = sys.argv[1]
def trend_of(bars):
    e20, e50 = ema(bars.close, 20), ema(bars.close, 50)
    return pd.Series(np.where((bars.close > e20) & (e20 > e50), 1, np.where((bars.close < e20) & (e20 < e50), -1, 0)), index=bars.index)
D1 = load(f"{DATA}/XAUUSD_D1.csv")
W1 = D1.resample("W", label="left", closed="left").agg(dict(open="first", high="max", low="min", close="last")).dropna()
HTF = {"H1": (load(f"{DATA}/XAUUSD_H1.csv"), 60), "H4": (load(f"{DATA}/XAUUSD_H4.csv"), 240), "D1": (D1, 1440), "W1": (W1, 7 * 1440)}

def filtered(builder, tfs):
    def fn(df, **kw):
        sigs = builder(df, **kw)
        if not tfs: return sigs
        tr = {tf: htf_on_ltf(df, trend_of(HTF[tf][0]), HTF[tf][1]).fillna(0).to_numpy() for tf in tfs}
        return [s for s in sigs if all(tr[tf][s["i"] - 1] == s["dir"] for tf in tfs)]
    return fn

VARS = [("alap", []), ("F1 +H1", ["H1"]), ("F2 +H4+H1", ["H4", "H1"]), ("F3 +D1+H4+H1", ["D1", "H4", "H1"]), ("F4 +W1+D1+H4+H1", ["W1", "D1", "H4", "H1"])]
def loose(s): return s.get("n", 0) >= 60 and s.get("avgR", -1) > 0 and s.get("PF", 0) >= 1.15 and s.get("maxDD_R", 99) <= 15
def strict(s): return s.get("n", 0) >= 100 and s.get("avgR", -1) > 0 and s.get("PF", 0) >= 1.3 and s.get("maxDD_R", 99) <= 12

if __name__ == "__main__":
    tf = B.TF; until = next((a.split("=", 1)[1] for a in sys.argv[3:] if a.startswith("--until=")), None)
    df = load(f"{DATA}/XAUUSD_{tf}.csv"); df = df[df.index.dayofweek < 5]
    if until: df = df[df.index < until]
    split = df.index[int(len(df) * 0.6)]; days = df.index.normalize().nunique()
    if tf == "M5":
        base = lambda df, th=30, ho=24: S2.m15_rsi(df, th, B.nb(ho * 5)); grid = dict(th=(20, 30, 40), ho=(12, 24, 48)); name = "N4 (M15 trend + M5 RSI)"
    else:
        base = lambda df, th=30, ho=8: S2.h1_rsi(df, th, ho); grid = dict(th=(20, 30, 40), ho=(4, 8, 16)); name = "N5 (H1 trend + M15 RSI), 4 év M15"
    out = [f"# 4. kör: {name} + idősík-szűrők ({df.index[0]:%Y-%m-%d} → {df.index[-1]:%Y-%m-%d}, OOS {split:%Y-%m-%d}-tól)\n"]; nvar = 0
    for label, tfs in VARS:
        fn = filtered(base, tfs); t = run(df, fn(df)); nvar += 1
        oos = t[t.time >= split] if len(t) else t; so = stats(oos) if len(oos) else {}
        ts = run(df, fn(df), "stress")
        vals = []
        for combo in itertools.product(*grid.values()):
            tt = run(df, fn(df, **dict(zip(grid, combo)))); nvar += 1
            vals.append(stats(tt).get("avgR", np.nan) if len(tt) else np.nan)
        vals = np.array(vals, float); pos = np.nanmean(vals > 0)
        out.append(f"## {label}")
        out.append(f"- Teljes: {fmt(stats(t) if len(t) else {})}; {len(t) / days:.2f} köt/nap; {usd(t)}")
        out.append(f"- OOS: {fmt(so)}; {usd(oos)}")
        out.append(f"- Stressz költség: {fmt(stats(ts) if len(ts) else {})}")
        out.append(f"- Szomszédok (9): pozitív {pos * 100:.0f}%, medián {np.nanmedian(vals):+.3f}R")
        out.append(f"- Szigorú mérce: {'✅' if strict(so) and pos >= 0.7 else '❌'} · Lazított mérce: {'✅' if loose(so) and pos > 0.5 else '❌'}\n")
    out.append(f"Változatok ebben a futásban: {nvar}")
    open(sys.argv[2], "w", encoding="utf-8").write("\n".join(out) + "\n"); print("\n".join(out))
