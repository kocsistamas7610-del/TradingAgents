"""Elliott wave-2 retracement entries (PREREG_ELLIOTT.md). Usage: python elliott_w2.py <data_dir> <out.md> [--tf=M15|M5]"""
import numpy as np
import scalp as B
from scalp import atr, hours
from rsi_anat import rsi14

def zigzag(h, l, a, k):
    """Causal ATR zigzag. Returns pivots: (idx, price, +1 high / -1 low, confirm_bar)."""
    piv = []; st = 1; ei = 0; ev = h[0]
    for i in range(1, len(h)):
        if st > 0:
            if h[i] > ev: ev, ei = h[i], i
            elif l[i] <= ev - k * a[i]: piv.append((ei, ev, 1, i)); st = -1; ev, ei = l[i], i
        else:
            if l[i] < ev: ev, ei = l[i], i
            elif h[i] >= ev + k * a[i]: piv.append((ei, ev, -1, i)); st = 1; ev, ei = h[i], i
    return piv

def wave2(df, f=0.618, k=1.0, m=4.0, rsi_filter=False, maxbars=48):
    h, l, c = df.high.to_numpy(), df.low.to_numpy(), df.close.to_numpy(); a = atr(df).to_numpy(); hr = hours(df)
    day = df.index.normalize().to_numpy(); r = rsi14(df.close) if rsi_filter else None
    piv = zigzag(h, l, a, k); sigs = []; n = len(df)
    for t in range(3, len(piv)):
        pi, pv, typ, cb = piv[t]          # wave-1 end, confirmed at bar cb
        oi, ov, _, _ = piv[t - 1]         # wave-1 origin
        prev = piv[t - 2][1]              # previous same-type pivot (structure break)
        if cb < 300 or cb >= n - 2 or not (10 <= hr[cb] < 20): continue
        d = typ; W = (pv - ov) * d
        if W < m * a[cb] or (pv - prev) * d <= 0: continue
        if rsi_filter:
            seg = r[oi:pi + 1]
            if (d > 0 and seg.max() < 60) or (d < 0 and seg.min() > 40): continue
        lvl = pv - d * f * W
        if (d > 0 and l[cb] <= lvl) or (d < 0 and h[cb] >= lvl): continue   # already through: no chase
        sl = ov - d * 0.1 * a[cb]; tp = lvl + d * 1.618 * W
        if abs(tp - lvl) < 2.0 * abs(lvl - sl): continue                    # rulebook R:R >= 2
        i0 = cb + 1; exp = None
        for j in range(i0, min(n, i0 + maxbars)):
            if day[j] != day[cb] or hr[j] >= 20: exp = j - i0 - 1; break
            if (d > 0 and l[j] <= lvl) or (d < 0 and h[j] >= lvl): exp = j - i0; break
            if (d > 0 and h[j] > pv) or (d < 0 and l[j] < pv): exp = j - i0 - 1; break   # new extreme: wave 2 not forming
        if exp is None: exp = maxbars - 1
        if exp < 0: continue
        sigs.append(dict(i=i0, dir=d, kind="limit", price=lvl, sl=sl, tp=tp, expiry=exp, hold=10**6))
    return sigs

HYP = [
  ("E1 Elliott 2. hullám Fibonacci-limit", lambda df, f=0.618, k=1.0: wave2(df, f, k), dict(f=(0.5, 0.618, 0.786), k=(0.75, 1.0, 1.5))),
  ("E2 E1 + RSI 1. hullám-szűrő (videó)", lambda df, f=0.618, k=1.0: wave2(df, f, k, rsi_filter=True), dict(f=(0.5, 0.618, 0.786), k=(0.75, 1.0, 1.5))),
  ("R0 véletlen alapvonal", lambda df, ho=1: B.rnd(df, 10**6), dict(ho=(1,))),
]

if __name__ == "__main__":
    B.main(HYP, f"Elliott 2. hullám backteszt (XAUUSD {B.TF})")
