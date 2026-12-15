"""Author's explicit slingshot configuration (Konfigurációk lassulásban video). PREREG_DIV.md addendum 4.
Usage: python sling.py <data_dir> <out.md> [--tf=M15]"""
import numpy as np
import scalp as B
from scalp import atr, hours
from rsi_anat import rsi14
from rsi_div import cand

def sling(df, wmax=13, floor=48, wmin=3, halfk=False):
    o, h, l, c = (df[k].to_numpy() for k in ("open", "high", "low", "close"))
    v = df.tick_volume.to_numpy() if "tick_volume" in df else None
    a = atr(df).to_numpy(); r = rsi14(df.close); hr = hours(df); n = len(df); sigs = []
    for i in range(300, n - 1):
        if not (10 <= hr[i] < 20): continue
        for d in (1, -1):
            if not cand(o, h, l, c, v, a, r, i, d, 0.4): continue          # entry candle = author's reversal signal
            rr = r if d > 0 else 100 - r                                    # bear: peak <=33 (author: <34), max <=52
            w = rr[i - wmax:i - wmin + 1]
            if w.max() <= 67: continue                                      # slingshot left leg: RSI peak above 67
            p = i - wmax + int(np.argmax(w)); seg = rr[p:i + 1]
            if seg.min() < floor or rr[p] - seg.min() < 15: continue        # right leg holds 48/50+, pullback >= 15 pts
            ext = (l[p:i + 1].min() - (0.5 * (h[i] - l[i]) if halfk else 0.1 * a[i])) if d > 0 else (h[p:i + 1].max() + (0.5 * (h[i] - l[i]) if halfk else 0.1 * a[i])); risk = abs(c[i] - ext)
            if risk < 0.3 * a[i] or risk > 4 * a[i]: continue
            sigs.append(dict(i=i + 1, dir=d, kind="mkt", price=None, sl=ext, tp=c[i] + d * 2.0 * risk, expiry=0, hold=10**6))
    return sigs

HYP = [
  ("S1 A szerző csúzli-konfigurációja (3-13 gyertya, RSI 67+ → 48+)", lambda df, wm=13, fl=48: sling(df, wm, fl), dict(wm=(8, 13), fl=(48, 50))),
  ("S1h S1, SL ½ k-val (Stop-helyszínek)", lambda df, x=0: sling(df, halfk=True), dict(x=(0,))),
  ("R0 véletlen alapvonal", lambda df, ho=1: B.rnd(df, 10**6), dict(ho=(1,))),
]

if __name__ == "__main__":
    B.main(HYP, f"Csúzli-konfiguráció backteszt (XAUUSD {B.TF})")
