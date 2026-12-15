"""Author's explicit 'K setup' (Konvergencia video, Slack #3-konvergencia post). PREREG_DIV.md addendum 2.
Usage: python kset.py <data_dir> <out.md> [--tf=M15]"""
import numpy as np, pandas as pd
import scalp as B
from scalp import atr, hours
from rsi_anat import rsi14
from rsi_div import cand

def kset(df, wmax=22, mr=0.66, wmin=5, halfk=False):
    o, h, l, c = (df[k].to_numpy() for k in ("open", "high", "low", "close"))
    v = df.tick_volume.to_numpy() if "tick_volume" in df else None
    a = atr(df).to_numpy(); r = rsi14(df.close); re = pd.Series(r).ewm(span=39, adjust=False).mean().to_numpy(); hr = hours(df)
    n = len(df); sigs = []
    for i in range(300, n - 1):
        if not (10 <= hr[i] < 20): continue
        for d in (1, -1):
            if not cand(o, h, l, c, v, a, r, i, d, 0.4): continue           # small k = reversal signal candle
            x = l if d > 0 else -h; y = h if d > 0 else -l; rr = r if d > 0 else 100 - r; ee = re if d > 0 else 100 - re
            if x[i] > x[i - 3:i].min(): continue
            seg = x[i - wmax:i - wmin + 1]; j = i - wmax + int(np.argmin(seg))   # wave-1 origin, 5..wmax bars back
            if x[i] <= x[j] or rr[j] > 37: continue                         # higher low; origin RSI in no-man's land / bear zone
            p = j + int(np.argmax(y[j:i + 1])); top = y[p]
            if not (50 <= rr[j:i + 1].max() <= 67): continue                # wave-1 RSI above 50 but max 67
            if (top - x[i]) > mr * (top - x[j]): continue                   # K pullback <= 66%
            rmin = min(rr[i], rr[i - 1])
            if not (37 <= rmin <= 50): continue                             # wave-2 RSI convergence ends 50-37
            if (rr[p:i + 1] < ee[p:i + 1]).sum() > 1: continue              # RSI below its EMA(39) at most one bar
            ext = l[i] - (0.5 * (h[i] - l[i]) if halfk else 0.1 * a[i]) if d > 0 else h[i] + (0.5 * (h[i] - l[i]) if halfk else 0.1 * a[i]); risk = abs(c[i] - ext)
            if risk < 0.3 * a[i] or risk > 4 * a[i]: continue
            sigs.append(dict(i=i + 1, dir=d, kind="mkt", price=None, sl=ext, tp=c[i] + d * 2.0 * risk, expiry=0, hold=10**6))
    return sigs

HYP = [
  ("K3 A szerző K setupja (konvergencia + kis k gyertya)", lambda df, wm=22, mr=0.66: kset(df, wm, mr), dict(wm=(16, 22), mr=(0.5, 0.66))),
  ("K3h K3, SL ½ k-val a gyertyán túl (Stop-helyszínek)", lambda df, x=0: kset(df, halfk=True), dict(x=(0,))),
  ("R0 véletlen alapvonal", lambda df, ho=1: B.rnd(df, 10**6), dict(ho=(1,))),
]

if __name__ == "__main__":
    B.main(HYP, f"K setup backteszt (XAUUSD {B.TF})")
