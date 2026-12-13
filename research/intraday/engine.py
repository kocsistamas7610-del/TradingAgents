"""Small, honest bar backtester: fixed SL/TP, pessimistic fills, costs in price, results in R."""
import numpy as np, pandas as pd

def load(path):
    df = pd.read_csv(path)
    df["time"] = pd.to_datetime(df["time"].str.replace("Z", "", regex=False))
    return df.set_index("time").sort_index()

def atr(df, n=14):
    pc = df.close.shift()
    tr = pd.concat([df.high - df.low, (df.high - pc).abs(), (df.low - pc).abs()], axis=1).max(axis=1)
    return tr.ewm(alpha=1 / n, adjust=False).mean()

def ema(s, n):
    return s.ewm(span=n, adjust=False).mean()

def htf_on_ltf(ltf, htf_series, htf_minutes):
    """Map a HTF series onto LTF bars using only CLOSED HTF bars (shift by one HTF bar)."""
    s = htf_series.copy()
    s.index = s.index + pd.Timedelta(minutes=htf_minutes)  # value known at HTF close
    return s.reindex(ltf.index, method="ffill")

def simulate(df, signals, cost, max_hold_bars, one_at_a_time=True, eod_hour=None):
    """signals: list of dict(i, dir, kind: 'mkt'|'stop', price, sl, tp, expiry)
    i = bar index where the order becomes active (mkt fills at open[i]).
    cost: dict(point, spread_extra_price, commission_price, slip_price)
    Bars are BID. Long fills at ask, exits at bid; short fills at bid, exits at ask.
    Pessimistic: SL before TP inside a bar; on the fill bar only the SL counts."""
    o, h, l, c = (df[k].to_numpy() for k in ("open", "high", "low", "close"))
    spr = df["spread"].to_numpy() * cost["point"] + cost.get("spread_extra_price", 0.0)
    hours = df.index.hour.to_numpy(); dates = df.index.normalize().to_numpy()
    n = len(df); trades = []; busy_until = -1
    for s in sorted(signals, key=lambda x: x["i"]):
        i0 = s["i"]
        if i0 >= n or (one_at_a_time and i0 <= busy_until):
            continue
        d = s["dir"]; sl, tp = s["sl"], s["tp"]
        # --- fill
        fill_i = None; entry = None
        last = min(n - 1, i0 + s.get("expiry", 0)) if s["kind"] == "stop" else i0
        for i in range(i0, last + 1):
            ask_h = h[i] + spr[i]; ask_l = l[i] + spr[i]
            if s["kind"] == "mkt":
                entry = o[i] + spr[i] if d > 0 else o[i]; fill_i = i; break
            p = s["price"]
            if s["kind"] == "limit":  # buy limit fills when the ask trades down to it; cancelled if the target trades first
                if d > 0 and ask_l <= p: entry = min(p, o[i] + spr[i]); fill_i = i; break
                if d < 0 and h[i] >= p: entry = max(p, o[i]); fill_i = i; break
                if (d > 0 and h[i] >= tp) or (d < 0 and ask_l <= tp): break
                continue
            if d > 0 and ask_h >= p:
                entry = max(p, o[i] + spr[i]) + cost["slip_price"]; fill_i = i; break
            if d < 0 and l[i] <= p:
                entry = min(p, o[i]) - cost["slip_price"]; fill_i = i; break
        if fill_i is None:
            continue
        risk = (entry - sl) * d
        if risk <= 0 or (tp - entry) * d <= 0:
            continue
        # --- manage
        exit_p = None; reason = None; j = fill_i
        end = min(n - 1, fill_i + max_hold_bars)
        for j in range(fill_i, end + 1):
            bid_h, bid_l = h[j], l[j]; ask_h, ask_l = h[j] + spr[j], l[j] + spr[j]
            if d > 0:
                if bid_l <= sl: exit_p = min(sl, o[j]) if j > fill_i else sl; exit_p -= cost["slip_price"]; reason = "SL"; break
                if j > fill_i and bid_h >= tp: exit_p = tp; reason = "TP"; break
            else:
                if ask_h >= sl: exit_p = max(sl, o[j] + spr[j]) if j > fill_i else sl; exit_p += cost["slip_price"]; reason = "SL"; break
                if j > fill_i and ask_l <= tp: exit_p = tp; reason = "TP"; break
            if eod_hour is not None and j > fill_i and (hours[j] >= eod_hour or dates[j] != dates[fill_i]):
                exit_p = c[j] if d > 0 else c[j] + spr[j]; reason = "EOD"; break
        if exit_p is None:
            exit_p = c[end] if d > 0 else c[end] + spr[end]; reason = "TIME"; j = end
        pnl = (exit_p - entry) * d - cost["commission_price"]
        trades.append(dict(time=df.index[fill_i], dir=d, entry=entry, sl=sl, tp=tp, exit=exit_p,
                           reason=reason, R=pnl / risk, risk=risk, bars=j - fill_i))
        busy_until = j
    return pd.DataFrame(trades)

def stats(t):
    if t is None or len(t) == 0:
        return dict(n=0)
    r = t.R.to_numpy(); eq = np.cumsum(r); dd = np.max(np.maximum.accumulate(np.concatenate([[0], eq]))[1:] - eq)
    gp, gl = r[r > 0].sum(), -r[r < 0].sum()
    return dict(n=len(r), win=round((r > 0).mean() * 100, 1), avgR=round(r.mean(), 3), totR=round(r.sum(), 1),
                PF=round(gp / gl, 2) if gl > 0 else np.inf, maxDD_R=round(dd, 1),
                t=round(r.mean() / (r.std(ddof=1) / np.sqrt(len(r))), 2) if len(r) > 2 else np.nan)

def split_stats(t, split_time):
    if len(t) == 0: return {"IS": dict(n=0), "OOS": dict(n=0)}
    return {"IS": stats(t[t.time < split_time]), "OOS": stats(t[t.time >= split_time])}
