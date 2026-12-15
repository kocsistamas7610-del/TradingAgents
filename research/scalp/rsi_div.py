"""RSI divergence / convergence + bull reversal signal candle (PREREG_DIV.md).
Usage: python rsi_div.py <data_dir> <out.md> [--tf=M15]"""
import numpy as np
import scalp as B
from scalp import atr, hours, h1_trend
from rsi_anat import rsi14

def cand(o, h, l, c, v, a, r, i, d, wick):
    """Author's 'bull reversal pivot' candle rules (mirrored for d<0)."""
    if d < 0: o, h, l, c, r = -o, -l, -h, -c, 100 - r
    rng = h[i] - l[i]
    if rng < 0.8 * a[i] or rng <= 0: return False
    if c[i] < l[i] + 0.5 * rng or c[i] <= c[i - 1]: return False          # close in upper half, above prior close
    if (l[i - 1] - l[i]) < wick * rng: return False                       # >= wick of range hangs below prior low
    if h[i] - max(o[i], c[i]) > 0.2 * rng: return False                   # little/no upper wick
    if r[i] < 38: return False                                            # RSI min 38
    if v is not None and not (v[i] > v[i - 1] or v[i - 1] > v[i - 2]): return False   # volume rising
    return True

def div(df, mode, w=2, wick=0.4, halfk=False):
    o, h, l, c = (df[k].to_numpy() for k in ("open", "high", "low", "close"))
    v = df.tick_volume.to_numpy() if "tick_volume" in df else None
    a = atr(df).to_numpy(); r = rsi14(df.close); hr = hours(df); tr = h1_trend(df) if mode == "conv" else None
    n = len(df); sigs = []
    for i in range(300, n - 1):
        if not (10 <= hr[i] < 20): continue
        for d in (1, -1):
            if not cand(o, h, l, c, v, a, r, i, d, wick): continue
            if mode == "conv" and tr[i] != d: continue                       # long only in bullish context
            x = l if d > 0 else -h; rr = r if d > 0 else 100 - r
            if x[i] > x[i - 3:i].min(): continue                             # signal bar is the local extreme
            p = None                                                          # previous confirmed fractal, 5-30 bars back
            for j in range(i - 5, max(i - 31, w), -1):
                if j + w >= i: continue
                if x[j] == x[j - w:j + w + 1].min(): p = j; break
            if p is None: continue
            rmin = min(rr[i], rr[i - 1])
            if mode == "div" and not (x[i] < x[p] and rmin > rr[p]): continue                       # price LL, RSI HL
            if mode == "conv" and not (x[i] > x[p] and rmin > rr[p] and rr[p] >= 38): continue      # price HL, RSI HL
            ext = l[i] - (0.5 * (h[i] - l[i]) if halfk else 0.1 * a[i]) if d > 0 else h[i] + (0.5 * (h[i] - l[i]) if halfk else 0.1 * a[i])
            risk = abs(c[i] - ext)
            if risk < 0.3 * a[i] or risk > 4 * a[i]: continue
            sigs.append(dict(i=i + 1, dir=d, kind="mkt", price=None, sl=ext, tp=c[i] + d * 2.0 * risk, expiry=0, hold=10**6))
    return sigs

HYP = [
  ("K1 RSI divergencia + fordulós szignálgyertya", lambda df, w=2, wk=0.4: div(df, "div", w, wk), dict(w=(2, 3), wk=(0.3, 0.5))),
  ("K2 RSI konvergencia (HL+HL) + szignálgyertya, H1 trend irányában", lambda df, w=2, wk=0.4: div(df, "conv", w, wk), dict(w=(2, 3), wk=(0.3, 0.5))),
  ("K1h K1, SL ½ k-val a gyertyán túl (Stop-helyszínek)", lambda df, x=0: div(df, "div", halfk=True), dict(x=(0,))),
  ("K2h K2, SL ½ k-val a gyertyán túl (Stop-helyszínek)", lambda df, x=0: div(df, "conv", halfk=True), dict(x=(0,))),
  ("R0 véletlen alapvonal", lambda df, ho=1: B.rnd(df, 10**6), dict(ho=(1,))),
]

if __name__ == "__main__":
    B.main(HYP, f"RSI divergencia/konvergencia backteszt (XAUUSD {B.TF})")
