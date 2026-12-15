"""RSI anatomy (video) hypotheses, PREREG_RSI.md. Usage: python rsi_anat.py <data_dir> <out.md> [--tf=M15|M5]"""
import sys, numpy as np, pandas as pd
import scalp as B
from scalp import atr, hours, nb

def rsi14(s, n=14):
    d = s.diff(); up = d.clip(lower=0).ewm(alpha=1 / n, adjust=False).mean(); dn = (-d.clip(upper=0)).ewm(alpha=1 / n, adjust=False).mean()
    return (100 - 100 / (1 + up / dn)).to_numpy()

def _sig(c, sl, d, i, a, hold):
    risk = abs(c[i] - sl)
    if risk < 0.5 * a[i] or risk > 4 * a[i]: return None
    return dict(i=i + 1, dir=d, kind="mkt", price=None, sl=sl, tp=c[i] + d * 2.0 * risk, expiry=0, hold=hold)

def slingshot(df, floor=38, L=60, hold=10**6):
    r = rsi14(df.close); a = atr(df).to_numpy(); hr = hours(df)
    h, l, c = df.high.to_numpy(), df.low.to_numpy(), df.close.to_numpy(); sigs = []
    for i in range(max(L, 300), len(df) - 1):
        if not (10 <= hr[i] < 20): continue
        w = r[i - L:i + 1]
        if r[i - 1] < 50 <= r[i]:  # long
            pk = np.nonzero(w >= 67)[0]
            if len(pk):
                j = i - L + pk[-1]; seg = r[j:i + 1]
                if seg.min() >= floor and seg.min() <= 50:
                    s = _sig(c, l[j:i + 1].min() - 0.2 * a[i], 1, i, a, hold)
                    if s: sigs.append(s)
        if r[i - 1] > 50 >= r[i]:  # short
            pk = np.nonzero(w <= 33)[0]
            if len(pk):
                j = i - L + pk[-1]; seg = r[j:i + 1]
                if seg.max() <= 100 - floor and seg.max() >= 50:
                    s = _sig(c, h[j:i + 1].max() + 0.2 * a[i], -1, i, a, hold)
                    if s: sigs.append(s)
    return sigs

def wave2(df, floor=38, L=60, hold=10**6):
    r = rsi14(df.close); a = atr(df).to_numpy(); hr = hours(df)
    h, l, c = df.high.to_numpy(), df.low.to_numpy(), df.close.to_numpy(); sigs = []
    for i in range(max(L, 300), len(df) - 1):
        if not (10 <= hr[i] < 20): continue
        for d in (1, -1):
            x = r if d > 0 else 100 - r          # mirror short into long logic
            if not (x[i - 1] < 50 <= x[i]): continue
            w = x[i - L:i + 1]; lo = np.nonzero(w <= 33)[0]
            if not len(lo): continue
            j0 = i - L + lo[-1]; seg = x[j0:i + 1]
            # first push after the bear extreme: from j0 to the last cross below 50 before i
            below = np.nonzero(seg[:-1] < 50)[0]
            if not len(below): continue
            k = j0 + below[-1]                   # last bar of the wave-2 pullback zone
            prev_dn = np.nonzero(x[j0:k] >= 50)[0]
            if not len(prev_dn): continue        # needs a wave-1 push above 50 first
            p1 = x[j0:k + 1]; peak = p1.max()
            if not (60 <= peak < 67): continue
            ipk = j0 + int(np.argmax(p1)); w2 = x[ipk:i + 1]
            if w2.min() <= floor: continue
            ext = (l[ipk:i + 1].min() - 0.2 * a[i]) if d > 0 else (h[ipk:i + 1].max() + 0.2 * a[i])
            s = _sig(c, ext, d, i, a, hold)
            if s: sigs.append(s)
    return sigs

def rnd(df, hold): return B.rnd(df, hold)

HYP = [
  ("R1 Bika/medve csúzli (RSI-sáv trendfolytatás)", lambda df, fl=38, L=60: slingshot(df, fl, L), dict(fl=(34, 38, 42), L=(30, 60, 120))),
  ("R2 Sávváltás – 2. hullám start", lambda df, fl=38, L=60: wave2(df, fl, L), dict(fl=(34, 38, 42), L=(30, 60, 120))),
  ("R0 véletlen alapvonal", lambda df, ho=10**6: B.rnd(df, nb(24 * 60)), dict(ho=(1,))),
]



if __name__ == "__main__":
    B.main(HYP, f"RSI-anatómia videó backteszt (XAUUSD {B.TF})")
