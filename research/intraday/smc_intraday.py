"""Mester's intraday SMC model, codified deterministically (gold). Pre-registered, few variants.

Long (short = mirror), all times MT5 server (London 08:00 = 10:00, NY 09:30 = 16:30, Zürich = server - 1):
 1. Levels of the day: Asian range (01:00-10:00) low and the previous day's low (PDL).
 2. Sweep: inside a session window (London 10:00-13:00, NY 16:30-19:00) a bar trades below a level (wick).
 3. CHoCH: within `choch_bars` bars after the sweep, a bar CLOSES above the last confirmed fractal swing
    high (2-2) that formed before the sweep.
 4. POI: the newest bullish FVG (low[k] > high[k-2]) between sweep and CHoCH; entry = its middle (CE).
    No FVG -> the last bearish candle before the CHoCH (order block), entry = its high.
 5. SL = sweep extreme - sl_buf * ATR14. TP = the first liquidity above entry giving >= 2R among the Asian
    high, PDH and fractal swing highs of the last 2 days; none -> no trade. (Single fixed TP: partial TP1 excluded.)
 6. Limit valid until the window ends; cancelled if the target trades first. Forced close 22:00 server.
    One trade at a time; after 2 losses in a day, the day stops.
Variant "bias": only in the H4 direction (H4 EMA20 > EMA50 and close > EMA50 for longs).
Not codified (judgement): "A+", DOL, news. Usage: python smc_intraday.py <data_dir> <out.md> [--symbol=XAUUSD]"""
import sys, numpy as np, pandas as pd
from engine import load, simulate, stats, atr, ema, htf_on_ltf
from strategies import resample
from experiments import COSTS

WINDOWS = ((10.0, 13.0), (16.5, 19.0))
EOD = 22

def h4_bias(df):
    h4 = resample(df, "4h"); e20, e50 = ema(h4.close, 20), ema(h4.close, 50)
    b = pd.Series(np.where((e20 > e50) & (h4.close > e50), 1, np.where((e20 < e50) & (h4.close < e50), -1, 0)), index=h4.index)
    return htf_on_ltf(df, b, 240).fillna(0).to_numpy()

def signals(df, choch_bars=8, sl_buf=0.1, rr_min=2.0, bias=False, windows=WINDOWS):
    o, h, l, c = (df[k].to_numpy() for k in ("open", "high", "low", "close"))
    a = atr(df).to_numpy(); n = len(df)
    hr = (df.index.hour + df.index.minute / 60).to_numpy(); day = df.index.normalize()
    dkey = day.to_numpy()
    bias_arr = h4_bias(df) if bias else None
    # confirmed fractal swings: known 2 bars after the pivot
    sh = np.full(n, np.nan); sl_ = np.full(n, np.nan)
    for i in range(2, n - 2):
        if h[i] > max(h[i-1], h[i-2], h[i+1], h[i+2]): sh[i + 2] = h[i]
        if l[i] < min(l[i-1], l[i-2], l[i+1], l[i+2]): sl_[i + 2] = l[i]
    last_sh = pd.Series(sh).ffill().to_numpy(); last_sl = pd.Series(sl_).ffill().to_numpy()
    sh_idx = np.nonzero(~np.isnan(sh))[0]; sl_idx = np.nonzero(~np.isnan(sl_))[0]
    # per-day levels
    days = pd.Series(np.arange(n), index=df.index).groupby(day)
    info = {}
    prev = None
    for dd, idx in days:
        idx = idx.to_numpy(); hh = hr[idx]
        asia = idx[(hh >= 1) & (hh < 10)]
        info[dd] = dict(ahi=h[asia].max() if len(asia) else np.nan, alo=l[asia].min() if len(asia) else np.nan,
                        pdh=prev[0] if prev else np.nan, pdl=prev[1] if prev else np.nan)
        prev = (h[idx].max(), l[idx].min())
    sigs = []
    for i in range(300, n - 2):
        w = next((wd for wd in windows if wd[0] <= hr[i] < wd[1]), None)
        if w is None: continue
        lv = info[day[i]]
        for d in (1, -1):
            if bias and bias_arr[i] != d: continue
            levels = [lv["alo"], lv["pdl"]] if d > 0 else [lv["ahi"], lv["pdh"]]
            levels = [x for x in levels if np.isfinite(x)]
            if not levels: continue
            swept = any(l[i] < x for x in levels) if d > 0 else any(h[i] > x for x in levels)
            if not swept: continue
            # only the first bar of a sweep: the previous bar did not already sweep the same side
            if (d > 0 and any(l[i-1] < x for x in levels)) or (d < 0 and any(h[i-1] > x for x in levels)): continue
            ref = last_sh[i] if d > 0 else last_sl[i]
            if not np.isfinite(ref): continue
            # CHoCH within choch_bars bars, inside the window
            cidx = None; ext = l[i] if d > 0 else h[i]
            for j in range(i + 1, min(n - 1, i + 1 + choch_bars)):
                if dkey[j] != dkey[i] or hr[j] >= w[1]: break
                ext = min(ext, l[j]) if d > 0 else max(ext, h[j])
                if (d > 0 and c[j] > ref) or (d < 0 and c[j] < ref): cidx = j; break
            if cidx is None: continue
            # POI: newest FVG between sweep and CHoCH, else the last opposite candle (OB)
            entry = None
            for k in range(cidx, i + 1, -1):
                if d > 0 and l[k] > h[k-2]: entry = (l[k] + h[k-2]) / 2; break
                if d < 0 and h[k] < l[k-2]: entry = (h[k] + l[k-2]) / 2; break
            if entry is None:
                for k in range(cidx - 1, i - 1, -1):
                    if d > 0 and c[k] < o[k]: entry = h[k]; break
                    if d < 0 and c[k] > o[k]: entry = l[k]; break
            if entry is None: continue
            stop = ext - d * sl_buf * a[cidx]
            risk = (entry - stop) * d
            if risk <= 0: continue
            # TP: first liquidity beyond entry giving >= rr_min
            recent = sh_idx if d > 0 else sl_idx
            recent = recent[(recent <= cidx) & (recent > cidx - 192)]
            pool = [lv["ahi"], lv["pdh"]] if d > 0 else [lv["alo"], lv["pdl"]]
            pool += list((sh if d > 0 else sl_)[recent])
            pool = sorted(x for x in pool if np.isfinite(x) and (x - entry) * d >= rr_min * risk)
            if not pool: continue
            tp = pool[0] if d > 0 else pool[-1]
            # valid until the window closes
            end = cidx
            while end + 1 < n and dkey[end + 1] == dkey[cidx] and hr[end + 1] < w[1]: end += 1
            if end <= cidx: continue
            sigs.append(dict(i=cidx + 1, dir=d, kind="limit", price=entry, sl=stop, tp=tp, expiry=end - cidx - 1))
    return sigs

def run(df, cost, hold, **kw):
    t = simulate(df, signals(df, **kw), cost, hold, eod_hour=EOD)
    if len(t) == 0: return t
    keep, losses = [], {}
    for _, r in t.iterrows():  # after 2 losses in a day, the day stops
        k = r.time.normalize()
        if losses.get(k, 0) >= 2: continue
        keep.append(r)
        if r.R < 0: losses[k] = losses.get(k, 0) + 1
    return pd.DataFrame(keep)

f = lambda s: f"{s.get('n',0)} köt, win {s.get('win','')}%, {s.get('avgR','')}R/köt, PF {s.get('PF','')}, t {s.get('t','')}, DD {s.get('maxDD_R','')}R"

def main():
    data, out_p = sys.argv[1], sys.argv[2]
    sym = next((a.split("=", 1)[1] for a in sys.argv[3:] if a.startswith("--symbol=")), "XAUUSD")
    out = [f"# Intraday SMC (Mester modellje) – {sym}\n", __doc__.split("Usage")[0]]
    m = load(f"{data}/{sym}_M15.csv"); split = m.index[int(len(m) * 0.6)]
    for prof in ("base", "stress"):
        cost = COSTS[sym][prof]
        out.append(f"\n## M15 {m.index[0]:%Y-%m-%d} – {m.index[-1]:%Y-%m-%d}, költség {prof}, OOS {split:%Y-%m-%d}-tól\n")
        for name, kw in (("alap", {}), ("H4 bias", {"bias": True})):
            t = run(m, cost, 96, **kw)
            if len(t) == 0: out.append(f"- {name}: 0 kötés"); continue
            out.append(f"- **{name}**: teljes {f(stats(t))} | IS {f(stats(t[t.time < split]))} | OOS {f(stats(t[t.time >= split]))}")
            if prof == "base":
                y = t.groupby(t.time.dt.year).R.agg(["count", "sum"]).round(1)
                out.append("  - évenként: " + ", ".join(f"{yr}: {int(r['count'])}/{r['sum']:+.1f}R" for yr, r in y.iterrows()))
                out.append("  - kilépés: " + ", ".join(f"{k} {v}" for k, v in t.reason.value_counts().items())
                           + f"; long {stats(t[t.dir>0]).get('avgR')}R ({(t.dir>0).sum()}), short {stats(t[t.dir<0]).get('avgR')}R ({(t.dir<0).sum()})")
    cost = COSTS[sym]["base"]
    out.append("\n## Szomszédok (M15, base, alap): choch_bars × sl_buf × London-ablak vége\n")
    rows = []
    for cb in (6, 8, 12):
        for sb in (0.0, 0.1, 0.25):
            for lw in (12.0, 13.0, 14.0):
                t = run(m, cost, 96, choch_bars=cb, sl_buf=sb, windows=((10.0, lw), (16.5, 19.0)))
                s = stats(t) if len(t) else {"n": 0}; rows.append(s.get("avgR", np.nan))
                out.append(f"- cb {cb}, sl_buf {sb}, London {lw:.0f}h: {f(s)}")
    rows = np.array(rows, float)
    out.append(f"\nSzomszédok pozitív: {np.mean(rows > 0)*100:.0f}%, medián {np.nanmedian(rows):+.3f}R")
    try:
        h = load(f"{data}/{sym}_H1.csv"); h = h[(h.index >= "2016-01-01") & (h.index < m.index[0])]
        if len(h) < 1000: raise FileNotFoundError("kevés H1 bar az M15 előtt")
        out.append(f"\n## Független H1 közelítés ({h.index[0]:%Y}–{m.index[0]:%Y-%m}), H1 sweep + H1 CHoCH (durvább!)\n")
        for name, kw in (("alap", {}), ("H4 bias", {"bias": True})):
            t = run(h, cost, 24, choch_bars=4, windows=((10.0, 13.0), (16.0, 19.0)), **kw)
            out.append(f"- **{name}**: {f(stats(t)) if len(t) else '0 kötés'}")
    except FileNotFoundError:
        pass
    open(out_p, "w", encoding="utf-8").write("\n".join(out) + "\n"); print("\n".join(out))

if __name__ == "__main__":
    main()
