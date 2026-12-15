"""Round 2 gold scalp hypotheses (PREREG2.md). Usage: python scalp2.py <data_dir> <out.md> [--tf=M5] [--until=YYYY-MM-DD]"""
import sys, os, itertools, numpy as np, pandas as pd
import scalp as B
from scalp import load, stats, atr, ema, htf_on_ltf, resample, hours, run, fmt, usd, bar, nb

def vwap_rev(df, k, hold):
    hr = hours(df); a = atr(df).to_numpy(); o, h, l, c = (df[x].to_numpy() for x in ("open", "high", "low", "close"))
    v = df.tick_volume.to_numpy() if "tick_volume" in df else np.ones(len(df)); tp = (h + l + c) / 3
    day = df.index.normalize().to_numpy(); vw = np.full(len(df), np.nan); pv = vv = 0.0; cur = None
    for i in range(len(df)):
        if day[i] != cur: cur = day[i]; pv = vv = 0.0
        if hr[i] >= 10: pv += tp[i] * v[i]; vv += v[i]
        if vv > 0: vw[i] = pv / vv
    sigs = []
    for i in range(300, len(df) - 1):
        if not (11 <= hr[i] < 19) or not np.isfinite(vw[i - 1]): continue
        dev = (c[i - 1] - vw[i - 1]) / a[i - 1]
        if dev >= k and c[i] < o[i] and c[i] < c[i - 1] and c[i] < l[i - 1]:      # stretched up, bearish reversal
            sl = h[i - 2:i + 1].max() + 0.3; sigs.append(dict(i=i + 1, dir=-1, kind="mkt", price=None, sl=sl, tp=c[i] - 2 * (sl - c[i]), expiry=0, hold=hold))
        elif dev <= -k and c[i] > o[i] and c[i] > c[i - 1] and c[i] > h[i - 1]:
            sl = l[i - 2:i + 1].min() - 0.3; sigs.append(dict(i=i + 1, dir=1, kind="mkt", price=None, sl=sl, tp=c[i] + 2 * (c[i] - sl), expiry=0, hold=hold))
    return sigs

def squeeze(df, pct, box, hold):
    hr = hours(df); c = df.close
    w = (4 * c.rolling(20).std() / c.rolling(20).mean())
    thr = w.rolling(288).quantile(pct / 100).shift(1)
    sq = (w <= thr).to_numpy(); hh = df.high.rolling(box).max().to_numpy(); ll = df.low.rolling(box).min().to_numpy()
    H, L = df.high.to_numpy(), df.low.to_numpy(); sigs = []; i = 300; n = len(df)
    while i < n - 7:
        if sq[i] and 10 <= hr[i] < 20:
            hi, lo = hh[i], ll[i]; seg_h, seg_l = H[i + 1:i + 7], L[i + 1:i + 7]
            up = np.nonzero(seg_h >= hi)[0]; dn = np.nonzero(seg_l <= lo)[0]
            fu = up[0] if len(up) else 99; fd = dn[0] if len(dn) else 99
            if fu != fd:
                d = 1 if fu < fd else -1; e = hi if d > 0 else lo; sl = lo if d > 0 else hi
                sigs.append(dict(i=i + 1, dir=d, kind="stop", price=e, sl=sl, tp=e + d * 2 * abs(e - sl), expiry=5, hold=hold))
                i += 7; continue
        i += 1
    return sigs

def impulse(df, m, hold):
    hr = hours(df); a = atr(df).shift(1).to_numpy(); o, h, l, c = (df[x].to_numpy() for x in ("open", "high", "low", "close")); sigs = []
    for i in range(300, len(df) - 1):
        rg = h[i] - l[i]
        if not (10 <= hr[i] < 20) or rg < m * a[i]: continue
        pos = (c[i] - l[i]) / rg; mid = (h[i] + l[i]) / 2
        if pos >= 0.8: sigs.append(dict(i=i + 1, dir=1, kind="mkt", price=None, sl=mid, tp=c[i] + 2 * (c[i] - mid), expiry=0, hold=hold))
        elif pos <= 0.2: sigs.append(dict(i=i + 1, dir=-1, kind="mkt", price=None, sl=mid, tp=c[i] - 2 * (mid - c[i]), expiry=0, hold=hold))
    return sigs

def rsi(s, n=7):
    d = s.diff(); up = d.clip(lower=0).ewm(alpha=1 / n, adjust=False).mean(); dn = (-d.clip(upper=0)).ewm(alpha=1 / n, adjust=False).mean()
    return 100 - 100 / (1 + up / dn)

def m15_rsi(df, th, hold):
    m = resample(df, "15min"); e20, e50 = ema(m.close, 20), ema(m.close, 50)
    tr = pd.Series(np.where((e20 > e50) & (m.close > e20), 1, np.where((e20 < e50) & (m.close < e20), -1, 0)), index=m.index)
    tr = htf_on_ltf(df, tr, 15).fillna(0).to_numpy(); r = rsi(df.close).to_numpy(); hr = hours(df); a = atr(df).to_numpy()
    h, l, c = df.high.to_numpy(), df.low.to_numpy(), df.close.to_numpy(); sigs = []
    for i in range(300, len(df) - 1):
        d = tr[i]
        if d == 0 or not (10 <= hr[i] < 20): continue
        if d > 0 and r[i - 1] < th <= r[i]:
            sl = l[i - 5:i + 1].min() - 0.2 * a[i]; sigs.append(dict(i=i + 1, dir=1, kind="mkt", price=None, sl=sl, tp=c[i] + 2 * (c[i] - sl), expiry=0, hold=hold))
        if d < 0 and r[i - 1] > 100 - th >= r[i]:
            sl = h[i - 5:i + 1].max() + 0.2 * a[i]; sigs.append(dict(i=i + 1, dir=-1, kind="mkt", price=None, sl=sl, tp=c[i] - 2 * (sl - c[i]), expiry=0, hold=hold))
    return sigs

HYP = [
  ("N1 VWAP-visszatérés", lambda df, k=3, ho=24: vwap_rev(df, k, nb(ho * 5)), dict(k=(2, 3, 4), ho=(12, 24, 48))),
  ("N2 Volatilitás-összehúzódás kitörés", lambda df, p=10, bx=12: squeeze(df, p, bx, nb(24 * 5)), dict(p=(5, 10, 20), bx=(8, 12, 18))),
  ("N3 Impulzus-momentum", lambda df, m=2.5, ho=12: impulse(df, m, nb(ho * 5)), dict(m=(2, 2.5, 3), ho=(6, 12, 24))),
  ("N4 M15 trend + M5 RSI trigger", lambda df, th=30, ho=24: m15_rsi(df, th, nb(ho * 5)), dict(th=(20, 30, 40), ho=(12, 24, 48))),
]

if __name__ == "__main__":
    B.main(HYP, "Arany skalp 2. kör")

def h1_rsi(df, th, hold):
    h = resample(df, "1h"); e20, e50 = ema(h.close, 20), ema(h.close, 50)
    tr = pd.Series(np.where((e20 > e50) & (h.close > e20), 1, np.where((e20 < e50) & (h.close < e20), -1, 0)), index=h.index)
    tr = htf_on_ltf(df, tr, 60).fillna(0).to_numpy(); r = rsi(df.close).to_numpy(); hr = hours(df); a = atr(df).to_numpy()
    hh, l, c = df.high.to_numpy(), df.low.to_numpy(), df.close.to_numpy(); sigs = []
    for i in range(300, len(df) - 1):
        d = tr[i]
        if d == 0 or not (10 <= hr[i] < 20): continue
        if d > 0 and r[i - 1] < th <= r[i]:
            sl = l[i - 5:i + 1].min() - 0.2 * a[i]; sigs.append(dict(i=i + 1, dir=1, kind="mkt", price=None, sl=sl, tp=c[i] + 2 * (c[i] - sl), expiry=0, hold=hold))
        if d < 0 and r[i - 1] > 100 - th >= r[i]:
            sl = hh[i - 5:i + 1].max() + 0.2 * a[i]; sigs.append(dict(i=i + 1, dir=-1, kind="mkt", price=None, sl=sl, tp=c[i] - 2 * (sl - c[i]), expiry=0, hold=hold))
    return sigs

HYP3 = [("N5 H1 trend + M15 RSI trigger", lambda df, th=30, ho=8: h1_rsi(df, th, ho), dict(th=(20, 30, 40), ho=(4, 8, 16)))]
