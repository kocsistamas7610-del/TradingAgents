"""Base building '1-2-[i]-[ii]' (PREREG_DIV.md addendum). Usage: python baz.py <data_dir> <out.md> [--tf=M15]"""
import numpy as np
import scalp as B
from scalp import atr, hours
from elliott_w2 import zigzag

def base12(df, k=1.0, mr=0.55, m=3.0, tpm=1.0):
    h, l, c = df.high.to_numpy(), df.low.to_numpy(), df.close.to_numpy(); a = atr(df).to_numpy(); hr = hours(df)
    piv = zigzag(h, l, a, k); sigs = []; n = len(df)
    for t in range(5, len(piv)):
        p4, typ, cb = piv[t][1], piv[t][2], piv[t][3]      # [ii] pivot, confirmed (= trend trigger) at cb
        p3, p2, p1, p0 = piv[t - 1][1], piv[t - 2][1], piv[t - 3][1], piv[t - 4][1]
        d = -typ                                             # [ii] is a low (typ -1) -> long
        if cb < 300 or cb >= n - 2 or not (10 <= hr[cb] < 20): continue
        if (p1 - p0) * d < m * a[cb] or (p2 - p0) * d <= 0: continue          # wave 1 real, wave 2 above origin
        Li = (p3 - p2) * d
        if Li < m * a[cb] or (p3 - p1) * d > 0: continue                       # [i] real, [i] below wave-1 top
        if (p4 - p2) * d <= 0 or (p3 - p4) * d > mr * Li: continue             # [ii] higher low, shallow (<= mr)
        sl = p4 - d * 0.1 * a[cb]; e = c[cb]; risk = (e - sl) * d
        tp = p4 + d * tpm * Li                                                       # minimum target: 100% of 2-[i] from [ii]
        if risk <= 0 or (tp - e) * d < 2.0 * risk: continue                    # R:R >= 2 or no trade
        sigs.append(dict(i=cb + 1, dir=d, kind="mkt", price=None, sl=sl, tp=tp, expiry=0, hold=10**6))
    return sigs

HYP = [
  ("B1 Bázisépítés 1-2-[i]-[ii] (2. magasabb alj, trend trigger)", lambda df, k=1.0, mr=0.55: base12(df, k, mr), dict(k=(0.75, 1.5), mr=(0.5, 0.618))),
  ("B1b B1, cél = [i] × 1,618 a [ii]-től (Célár bázisból videó)", lambda df, k=1.0, mr=0.55: base12(df, k, mr, tpm=1.618), dict(k=(0.75, 1.5), mr=(0.5, 0.618))),
  ("R0 véletlen alapvonal", lambda df, ho=1: B.rnd(df, 10**6), dict(ho=(1,))),
]

if __name__ == "__main__":
    B.main(HYP, f"Bázisépítés 1-2-i-ii backteszt (XAUUSD {B.TF})")
