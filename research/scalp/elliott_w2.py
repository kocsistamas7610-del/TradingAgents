"""Elliott wave-2 retracement entries (PREREG_ELLIOTT.md). Usage: python elliott_w2.py <data_dir> <out.md> [--tf=M15|M5]"""
import numpy as np
import scalp as B
from scalp import atr, hours, h1_trend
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

def wave2(df, f=0.618, k=1.0, m=4.0, rsi_filter=False, maxbars=48, tpm=1.618, bos=True, counter=False):
    h, l, c = df.high.to_numpy(), df.low.to_numpy(), df.close.to_numpy(); a = atr(df).to_numpy(); hr = hours(df)
    day = df.index.normalize().to_numpy(); r = rsi14(df.close) if rsi_filter else None
    piv = zigzag(h, l, a, k); sigs = []; n = len(df)
    tr = h1_trend(df) if counter else None
    for t in range(3, len(piv)):
        pi, pv, typ, cb = piv[t]          # wave-1 end, confirmed at bar cb
        oi, ov, _, _ = piv[t - 1]         # wave-1 origin
        prev = piv[t - 2][1]              # previous same-type pivot (structure break)
        if cb < 300 or cb >= n - 2 or not (10 <= hr[cb] < 20): continue
        d = typ; W = (pv - ov) * d
        if W < m * a[cb] or (bos and (pv - prev) * d <= 0): continue
        if counter and tr[cb] != -d: continue        # wave A must run against the H1 trend
        if rsi_filter:
            seg = r[oi:pi + 1]
            if (d > 0 and seg.max() < 60) or (d < 0 and seg.min() > 40): continue
        lvl = pv - d * f * W
        if (d > 0 and l[cb] <= lvl) or (d < 0 and h[cb] >= lvl): continue   # already through: no chase
        sl = ov - d * 0.1 * a[cb]; tp = lvl + d * tpm * W
        if abs(tp - lvl) < 2.0 * abs(lvl - sl): continue                    # rulebook R:R >= 2
        o = _order(h, l, hr, day, n, cb, d, lvl, pv, sl, tp, maxbars)
        if o: sigs.append(o)
    return sigs

def _order(h, l, hr, day, n, cb, d, lvl, pv, sl, tp, maxbars):
        i0 = cb + 1; exp = None
        for j in range(i0, min(n, i0 + maxbars)):
            if day[j] != day[cb] or hr[j] >= 20: exp = j - i0 - 1; break
            if (d > 0 and l[j] <= lvl) or (d < 0 and h[j] >= lvl): exp = j - i0; break
            if (d > 0 and h[j] > pv) or (d < 0 and l[j] < pv): exp = j - i0 - 1; break   # new extreme: wave 2 not forming
        if exp is None: exp = maxbars - 1
        if exp < 0: return None
        return dict(i=i0, dir=d, kind="limit", price=lvl, sl=sl, tp=tp, expiry=exp, hold=10**6)

def wave5(df, f=0.382, k=1.0, m=4.0, maxbars=48):
    h, l = df.high.to_numpy(), df.low.to_numpy(); a = atr(df).to_numpy(); hr = hours(df)
    day = df.index.normalize().to_numpy(); piv = zigzag(h, l, a, k); sigs = []; n = len(df)
    for t in range(4, len(piv)):
        p3, typ, cb = piv[t][1], piv[t][2], piv[t][3]; p2, p1, p0 = piv[t - 1][1], piv[t - 2][1], piv[t - 3][1]
        if cb < 300 or cb >= n - 2 or not (10 <= hr[cb] < 20): continue
        d = typ; L1 = (p1 - p0) * d; L3 = (p3 - p2) * d
        if L1 <= 0 or (p2 - p0) * d <= 0 or (p3 - p1) * d <= 0: continue   # wave 2 within origin, 3 beyond 1
        if L3 < L1 or L3 < m * a[cb]: continue                              # wave 3 not the shortest (vs 1)
        lvl = p3 - d * f * L3
        if (lvl - p1) * d <= 0: continue                                    # wave 4 must not overlap wave 1
        if (d > 0 and l[cb] <= lvl) or (d < 0 and h[cb] >= lvl): continue
        sl = p1 - d * 0.1 * a[cb]; tp = lvl + d * L1                         # wave 5 = wave 1 (Fib 100%)
        if abs(tp - lvl) < 2.0 * abs(lvl - sl): continue
        o = _order(h, l, hr, day, n, cb, d, lvl, p3, sl, tp, maxbars)
        if o: sigs.append(o)
    return sigs

HYP = [
  ("E1 Elliott 2. hullám Fibonacci-limit", lambda df, f=0.618, k=1.0: wave2(df, f, k), dict(f=(0.5, 0.618, 0.786), k=(0.75, 1.0, 1.5))),
  ("E2 E1 + RSI 1. hullám-szűrő (videó)", lambda df, f=0.618, k=1.0: wave2(df, f, k, rsi_filter=True), dict(f=(0.5, 0.618, 0.786), k=(0.75, 1.0, 1.5))),
  ("W5 Elliott 5. hullám (4-es visszatesztből)", lambda df, f=0.382, k=1.0: wave5(df, f, k), dict(f=(0.236, 0.382, 0.5), k=(0.75, 1.0, 1.5))),
  ("C Elliott C hullám (B visszatesztből, H1 trend ellen)", lambda df, f=0.618, k=1.0: wave2(df, f, k, tpm=1.0, bos=False, counter=True), dict(f=(0.5, 0.618, 0.786), k=(0.75, 1.0, 1.5))),
  ("R0 véletlen alapvonal", lambda df, ho=1: B.rnd(df, 10**6), dict(ho=(1,))),
]

if __name__ == "__main__":
    B.main(HYP, f"Elliott 2. hullám backteszt (XAUUSD {B.TF})")
