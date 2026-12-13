import numpy as np, pandas as pd
from engine import atr, ema, htf_on_ltf

def resample(df, rule):
    return df.resample(rule, label="left", closed="left").agg(
        dict(open="first", high="max", low="min", close="last", spread="mean")).dropna()

def h4_trend(df):
    h4 = resample(df, "4h"); e50, e200 = ema(h4.close, 50), ema(h4.close, 200)
    tr = pd.Series(np.where((e50 > e200) & (h4.close > e50), 1, np.where((e50 < e200) & (h4.close < e50), -1, 0)), index=h4.index)
    return htf_on_ltf(df, tr, 240).fillna(0).to_numpy()

def d1_trend(df, n=20):
    d1 = resample(df, "1D"); e = ema(d1.close, n)
    tr = pd.Series(np.where(d1.close > e, 1, -1), index=d1.index)
    return htf_on_ltf(df, tr, 1440).fillna(0).to_numpy()

def d1_atr(df):
    d1 = resample(df, "1D")
    return htf_on_ltf(df, atr(d1, 14), 1440).to_numpy()

# ---------- A: session range breakout (M15) ----------
def session_breakout(df, range_start=0.0, range_end=10.0, trade_end=18.0, sl_mode="opposite", rr=2.0, trend=False, max_range_atr=1.0, trend_n=20, gate=False):
    """Range = server-day 00:00 .. range_end (server time). Stop orders at range high/low after range_end until trade_end.
    First trigger of the day only (one_at_a_time + per-day bookkeeping)."""
    sigs = []; da = d1_atr(df); tr = d1_trend(df, trend_n) if trend else None
    idx = df.index; days = idx.normalize()
    if gate:  # mirror the repo's Risk Gate: never against a full H4 EMA20/50/200 stack, no buy/sell when stretched > 2 ATR
        h4 = resample(df, "4h"); e20, e200 = ema(h4.close, 20), ema(h4.close, 200)
        e50 = ema(h4.close, 50)
        st = pd.Series(np.where((h4.close > e20) & (e20 > e50) & (e50 > e200), 1, np.where((h4.close < e20) & (e20 < e50) & (e50 < e200), -1, 0)), index=h4.index)
        stack = htf_on_ltf(df, st, 240).fillna(0).to_numpy()
        stretch = ((df.close - ema(df.close, 20)) / atr(df)).to_numpy()
    for day, g in df.groupby(days):
        hr = g.index.hour + g.index.minute / 60
        rng = g[(hr >= range_start) & (hr < range_end)]; win = g[(hr >= range_end) & (hr < trade_end)]
        if len(rng) < 1 or len(win) < 2: continue
        hi, lo = rng.high.max(), rng.low.min(); i0 = df.index.get_loc(win.index[0])
        a = da[i0]
        if not np.isfinite(a) or (hi - lo) > max_range_atr * a or (hi - lo) < 0.05 * a: continue
        mid = (hi + lo) / 2; exp = len(win) - 1
        up = np.nonzero(win.high.to_numpy() >= hi)[0]; dn = np.nonzero(win.low.to_numpy() <= lo)[0]
        fu = up[0] if len(up) else 10**9; fd = dn[0] if len(dn) else 10**9
        if fu == fd: continue  # none, or both in the same bar: ambiguous -> skip day
        first = 1 if fu < fd else -1
        for d in (first,):
            if trend and tr[i0] != d: continue
            if gate and (stack[i0] == -d or d * stretch[max(i0 - 1, 0)] > 2): continue
            entry = hi if d > 0 else lo
            sl = (lo if d > 0 else hi) if sl_mode == "opposite" else mid
            risk = abs(entry - sl); tp = entry + d * rr * risk
            sigs.append(dict(i=i0, dir=d, kind="stop", price=entry, sl=sl, tp=tp, expiry=exp, day=day))
    return sigs

# ---------- B: Donchian breakout with H4 trend (H1 or M15) ----------
def donchian(df, n=20, atr_mult=1.5, rr=2.0, hours=None):
    hr = (df.index.hour + df.index.minute / 60).to_numpy()
    a = atr(df).to_numpy(); tr = h4_trend(df)
    hh = df.high.rolling(n).max().to_numpy(); ll = df.low.rolling(n).min().to_numpy()
    sigs = []
    for i in range(250, len(df) - 1):
        d = tr[i]
        if d == 0 or not np.isfinite(a[i]): continue
        if hours and not (hours[0] <= hr[i] < hours[1]): continue
        p = hh[i] if d > 0 else ll[i]
        risk = atr_mult * a[i]; sl = p - d * risk; tp = p + d * rr * risk
        sigs.append(dict(i=i + 1, dir=d, kind="stop", price=p, sl=sl, tp=tp, expiry=0))
    return sigs

# ---------- C: pullback to EMA20 in H4 trend, confirmation candle ----------
def pullback(df, rr=2.0, look=5, hours=None):
    hr = (df.index.hour + df.index.minute / 60).to_numpy()
    a = atr(df).to_numpy(); tr = h4_trend(df)
    e20, e50 = ema(df.close, 20).to_numpy(), ema(df.close, 50).to_numpy()
    o, h, l, c = (df[k].to_numpy() for k in ("open", "high", "low", "close"))
    sigs = []
    for i in range(250, len(df) - 1):
        d = tr[i]
        if d == 0: continue
        if hours and not (hours[0] <= hr[i] < hours[1]): continue
        touched = (l[i-look:i] <= e20[i-look:i]).any() if d > 0 else (h[i-look:i] >= e20[i-look:i]).any()
        held = (c[i] > e50[i]) if d > 0 else (c[i] < e50[i])
        conf = (c[i] > h[i-1] and c[i] > o[i]) if d > 0 else (c[i] < l[i-1] and c[i] < o[i])
        if not (touched and held and conf): continue
        sl = (l[i-look:i+1].min() - 0.2 * a[i]) if d > 0 else (h[i-look:i+1].max() + 0.2 * a[i])
        ref = c[i]; risk = abs(ref - sl)
        if risk < 0.5 * a[i] or risk > 3 * a[i]: continue
        sigs.append(dict(i=i + 1, dir=d, kind="mkt", price=None, sl=sl, tp=ref + d * rr * risk, expiry=0, ref=ref))
    return sigs

# ---------- E: random baseline (cost drag) ----------
def random_entries(df, p=0.02, atr_mult=1.5, rr=2.0, trend_aligned=False, seed=1, hours=None):
    hr = (df.index.hour + df.index.minute / 60).to_numpy()
    rng = np.random.default_rng(seed); a = atr(df).to_numpy(); c = df.close.to_numpy(); tr = h4_trend(df)
    sigs = []
    for i in np.nonzero(rng.random(len(df)) < p)[0]:
        if i < 250 or i >= len(df) - 1: continue
        if hours and not (hours[0] <= hr[i] < hours[1]): continue
        d = tr[i] if trend_aligned else rng.choice([1, -1])
        if d == 0: continue
        risk = atr_mult * a[i]
        sigs.append(dict(i=i + 1, dir=d, kind="mkt", price=None, sl=c[i] - d * risk, tp=c[i] + d * rr * risk, expiry=0))
    return sigs
