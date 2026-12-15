"""Backtest of Mester's multi-TF BOS method on IC XAUUSD M1 (pre-registered in PREREG_BOS.md).
Usage: python bos.py <XAUUSD_M1.csv (MT5 tab export)> <out.md> [--validate]"""
import sys, os, itertools, pickle, numpy as np, pandas as pd
from numba import njit
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from structure import structure

SRC, OUT = sys.argv[1], sys.argv[2]
TFMIN = {"M15": 15, "H1": 60, "H4": 240, "D1": 1440}
COST = {"base": (0.15, 0.07, 0.05), "stress": (0.35, 0.07, 0.10)}  # extra spread, commission, slippage (price)
BUDGET, CONTRACT, COMM_LOT, BAL = 20.0, 100.0, 7.0, 5000.0
EV_FROM, EV_TO, EXPIRE_H, EOD_H, MAXDAY, DAYSTOP_R = 3, 20, 21, 22, 4, -5.0


def load_m1(path):
    pk = path + ".pkl"
    if os.path.exists(pk):
        return pickle.load(open(pk, "rb"))
    df = pd.read_csv(path, sep="\t")
    df.columns = [c.strip("<>").lower() for c in df.columns]
    df["time"] = pd.to_datetime(df.date + " " + df.time, format="%Y.%m.%d %H:%M:%S")
    df = df.set_index("time")[["open", "high", "low", "close", "spread"]]
    df = df[df.index.dayofweek < 5]
    pickle.dump(df, open(pk, "wb"))
    return df


def resample(m1, minutes):
    rule = {15: "15min", 60: "1h", 240: "4h", 1440: "1D"}[minutes]
    return m1.resample(rule, label="left", closed="left").agg(
        dict(open="first", high="max", low="min", close="last")).dropna()


def tf_state(m1, tf, minpb):
    b = resample(m1, TFMIN[tf])
    d, prot, ev, brk, pbx = structure(b.close.to_numpy(), b.high.to_numpy(), b.low.to_numpy(), minpb)
    close_t = b.index + pd.Timedelta(minutes=TFMIN[tf])   # known at bar close
    if tf == "D1":  # last D1 bar of the data may be partial; fine for history
        pass
    return pd.DataFrame(dict(dir=d, prot=prot, ev=ev, brk=brk, pbx=pbx, high=b.high.to_numpy(),
                             low=b.low.to_numpy()), index=close_t)


def dir_at(state, times):
    """Direction of the last CLOSED bar at each time (state index = bar close time)."""
    pos = state.index.searchsorted(times, side="right") - 1
    out = np.where(pos >= 0, state.dir.to_numpy()[np.clip(pos, 0, None)], 0)
    return out


@njit(cache=True)
def sim(o, h, l, c, spr, hour, day, s_i, s_end, s_dir, s_L, s_H0, s_sl, s_mode, k, comm, slip, xspr, budget):
    """Sequential setups (one position at a time). mode 0 = retest limit at L, 1 = Fib 61.8 limit.
    Returns per setup: filled flag, entry, sl, tp, exit, reason(1 SL,2 TP,3 EOD), fill index, exit index, vetoed."""
    ns = len(s_i); n = len(o)
    res = np.full((ns, 9), np.nan)
    busy = -1
    for s in range(ns):
        i0 = s_i[s]
        if i0 <= busy or i0 >= n:
            continue
        d = s_dir[s]; L = s_L[s]; H = s_H0[s]; sl = s_sl[s]
        fill = -1; entry = 0.0; tp = 0.0; veto = 0
        for j in range(i0, min(s_end[s], n)):
            sp = spr[j] + xspr
            lim = L if s_mode[s] == 0 else L + 0.618 * (H - L)
            if d > 0:
                if l[j] + sp <= lim:
                    entry = min(lim, o[j] + sp); fill = j
                else:
                    if c[j] < sl: break
                    if h[j] > H: H = h[j]
            else:
                if h[j] >= lim:
                    entry = max(lim, o[j]); fill = j
                else:
                    if c[j] + sp > sl: break
                    if l[j] < H: H = l[j]
            if fill >= 0:
                tp = L + k * (H - L)
                risk = (entry - sl) * d
                if risk <= 0 or (tp - entry) * d < 2.0 * risk:
                    fill = -1; veto = 2
                elif risk * 100.0 + 7.0 > budget * 100.0:   # 0.01 lot costs more than budget
                    fill = -1; veto = 1
                break
        if fill < 0:
            res[s, 8] = veto
            continue
        ex = np.nan; reason = 0; j = fill
        for j in range(fill, n):
            sp = spr[j] + xspr
            if d > 0:
                if l[j] <= sl:
                    ex = (min(sl, o[j]) if j > fill else sl) - slip; reason = 1; break
                if j > fill and h[j] >= tp:
                    ex = tp; reason = 2; break
            else:
                if h[j] + sp >= sl:
                    ex = (max(sl, o[j] + sp) if j > fill else sl) + slip; reason = 1; break
                if j > fill and l[j] + sp <= tp:
                    ex = tp; reason = 2; break
            if j > fill and (hour[j] >= 22 or day[j] != day[fill]):
                ex = c[j] if d > 0 else c[j] + sp; reason = 3; break
        if reason == 0:
            continue
        res[s, 0] = 1; res[s, 1] = entry; res[s, 2] = sl; res[s, 3] = tp; res[s, 4] = ex
        res[s, 5] = reason; res[s, 6] = fill; res[s, 7] = j; res[s, 8] = 0
        busy = j
    return res


class Data:
    def __init__(self, m1):
        self.m1 = m1; self.t = m1.index
        self.o, self.h, self.l, self.c = (m1[k].to_numpy() for k in ("open", "high", "low", "close"))
        self.spr = m1.spread.to_numpy() * 0.01
        self.hour = m1.index.hour.to_numpy().astype(np.int64)
        self.day = (m1.index.normalize().values.astype("datetime64[D]").astype(np.int64))
        self.cache = {}

    def state(self, tf, minpb):
        key = (tf, minpb)
        if key not in self.cache:
            self.cache[key] = tf_state(self.m1, tf, minpb)
        return self.cache[key]


def setups(D, E, filt, minpb, buf, mode, filt_mode="align", seed=0):
    st = D.state(E, minpb)
    evm = st.ev.to_numpy()
    idx = np.nonzero(np.abs(evm) == 1)[0]
    times = st.index[idx]
    hrs = times.hour + times.minute / 60
    ok = (hrs > EV_FROM) & (hrs <= EV_TO)
    idx, times = idx[ok], times[ok]
    dirs = np.sign(evm[idx]).astype(np.int64)
    if filt_mode == "align":
        keep = np.ones(len(idx), bool)
        for f in filt:
            keep &= dir_at(D.state(f, 1), times) == dirs
    elif filt_mode == "none":
        keep = np.ones(len(idx), bool)
    elif filt_mode == "random":
        keep = np.random.default_rng(seed).random(len(idx)) < 0.5
    idx, times, dirs = idx[keep], times[keep], dirs[keep]
    # validity end: next structure event on E (any), or EXPIRE_H same day
    allev = st.index[np.nonzero(evm != 0)[0]]
    nxt_pos = allev.searchsorted(times, side="right")
    exp = times.normalize() + pd.Timedelta(hours=EXPIRE_H)
    far = pd.Timestamp("2100-01-01")
    nxt = pd.DatetimeIndex([allev[p] if p < len(allev) else far for p in nxt_pos])
    end_t = pd.DatetimeIndex(np.minimum(nxt.values.astype("datetime64[ns]"), exp.values.astype("datetime64[ns]")))
    s_i = D.t.searchsorted(times)              # first M1 bar at/after the E-bar close
    s_end = D.t.searchsorted(end_t)
    L = st.brk.to_numpy()[idx]; H0 = np.where(dirs > 0, st.high.to_numpy()[idx], st.low.to_numpy()[idx])
    sl = st.pbx.to_numpy()[idx] - dirs * buf
    return dict(i=s_i.astype(np.int64), end=s_end.astype(np.int64), dir=dirs, L=L, H0=H0, sl=sl,
                mode=np.full(len(idx), mode, np.int64))


def run(D, S, k, cost="base"):
    xs, comm, slip = COST[cost]
    if len(S["i"]) == 0:
        return pd.DataFrame()
    r = sim(D.o, D.h, D.l, D.c, D.spr, D.hour, D.day, S["i"], S["end"], S["dir"], S["L"], S["H0"], S["sl"],
            S["mode"], k, comm, slip, xs, BUDGET)
    vet = r[:, 8]
    f = r[:, 0] == 1
    t = pd.DataFrame(dict(time=D.t[r[f, 6].astype(int)], dir=S["dir"][f], entry=r[f, 1], sl=r[f, 2], tp=r[f, 3],
                          exit=r[f, 4], reason=pd.Series(r[f, 5]).map({1: "SL", 2: "TP", 3: "EOD"}).to_numpy()))
    risk = (t.entry - t.sl) * t.dir
    t["R"] = ((t.exit - t.entry) * t.dir - comm) / risk
    t["risk"] = risk
    # daily limits: max trades/day, stop after -5R
    keep = []; cur = None; cnt = 0; cum = 0.0
    for tm, R in zip(t.time, t.R):
        dday = tm.normalize()
        if dday != cur: cur, cnt, cum = dday, 0, 0.0
        ok = cnt < MAXDAY and cum > DAYSTOP_R
        keep.append(ok)
        if ok: cnt += 1; cum += R
    t = t[np.array(keep, bool)].reset_index(drop=True)
    lpl = t.risk * CONTRACT + COMM_LOT
    t["lot"] = np.floor(BUDGET / lpl / 0.01 + 1e-9) * 0.01
    t["usd"] = t.R * t.risk * CONTRACT * t.lot
    t.attrs["veto_lot"] = int((vet == 1).sum()); t.attrs["veto_rr"] = int((vet == 2).sum())
    return t


def stats(t):
    if t is None or len(t) == 0:
        return dict(n=0)
    r = t.R.to_numpy(); eq = np.cumsum(r); dd = np.max(np.maximum.accumulate(np.concatenate([[0], eq]))[1:] - eq)
    gp, gl = r[r > 0].sum(), -r[r < 0].sum()
    return dict(n=len(r), win=round((r > 0).mean() * 100, 1), avgR=round(r.mean(), 3), totR=round(r.sum(), 1),
                PF=round(gp / gl, 2) if gl > 0 else np.inf, maxDD_R=round(dd, 1),
                t=round(r.mean() / (r.std(ddof=1) / np.sqrt(len(r))), 2) if len(r) > 2 else np.nan)


fmt = lambda s: (f"{s.get('n',0)} köt, {s.get('win','–')}% nyerő, {s.get('avgR','–')}R/köt, PF {s.get('PF','–')}, "
                 f"DD {s.get('maxDD_R','–')}R, t {s.get('t','–')}")


def usd(t):
    if len(t) == 0: return "–"
    eq = t.usd.cumsum(); dd = (eq.cummax().clip(lower=0) - eq).max()
    return f"{t.usd.sum():+.0f} USD, max DD {dd:.0f} USD ({dd / BAL * 100:.1f}%)"


def strict(s): return s.get("n", 0) >= 100 and s.get("avgR", -1) > 0 and s.get("PF", 0) >= 1.3 and s.get("maxDD_R", 99) <= 12
def loose(s): return s.get("n", 0) >= 60 and s.get("avgR", -1) > 0 and s.get("PF", 0) >= 1.15 and s.get("maxDD_R", 99) <= 15


def validate(D):
    """Indicator check: state at the end of data with the indicator's own 500-bar window vs continuous."""
    print("Indikátor-állapot az adat végén (folyamatos | 500 bár ablak, mint az MT5-ben):")
    for tf in ("M15", "H1", "H4", "D1"):
        b = resample(D.m1, TFMIN[tf]).iloc[:-1]
        a = structure(b.close.to_numpy(), b.high.to_numpy(), b.low.to_numpy(), 1)
        w = b.iloc[-500:]
        bw = structure(w.close.to_numpy(), w.high.to_numpy(), w.low.to_numpy(), 1)
        print(f"  {tf}: {'▲' if a[0][-1] > 0 else '▼'} {a[1][-1]:.2f} | {'▲' if bw[0][-1] > 0 else '▼'} {bw[1][-1]:.2f}")


def main():
    D = Data(load_m1(SRC))
    if "--validate" in sys.argv:
        validate(D); return
    split = D.t[int(len(D.t) * 0.6)]
    days = D.t.normalize().nunique()
    out = [f"# Mester BOS-módszere – backteszt (XAUUSD M1 IC, {D.t[0]:%Y-%m-%d} → {D.t[-1]:%Y-%m-%d}, OOS {split:%Y-%m-%d}-tól)\n",
           "Előre rögzítve: PREREG_BOS.md. Költség: bár-spread + 0,15 extra + 0,07 jutalék, SL-csúszás 0,05. "
           "5000 USD, 0,4% = 20 USD, min. 0,01 lot (SL-táv > ~19,9 USD = vétó), TP < 2R = nincs kötés, 22:00 zárás.\n"]
    variants = 0; rows = []
    grid = list(itertools.product((0, 1), ("M15", "H1"), (("H4",), ("H4", "D1")), (1.618, 2.0)))
    for mode, E, filt, k in grid:
        name = f"{'R retest' if mode == 0 else 'F Fib61.8'} | E={E} | szűrő {'+'.join(filt)} | TP {k}"
        t = run(D, setups(D, E, filt, 1, 0.5, mode), k); variants += 1
        ts = run(D, setups(D, E, filt, 1, 0.5, mode), k, "stress")
        oos, ins = t[t.time >= split], t[t.time < split]
        nb = []
        for buf, mp in itertools.product((0.3, 0.5, 1.0), (1, 2, 3)):
            if (buf, mp) == (0.5, 1): continue
            tt = run(D, setups(D, E, filt, mp, buf, mode), k); variants += 1
            nb.append(stats(tt).get("avgR", np.nan))
        nb = np.array(nb, float); pos = np.nanmean(nb > 0)
        so = stats(oos)
        ok_s = strict(so) and pos >= 0.7; ok_l = loose(so) and pos > 0.5
        rows.append((name, stats(t), so, pos, ok_s, ok_l))
        out += [f"## {name}",
                f"- Teljes: {fmt(stats(t))}; {len(t) / days:.2f} köt/nap; {usd(t)}",
                f"- Vétó: min. lot (SL túl nagy) {t.attrs.get('veto_lot', 0)}, R:R<2 {t.attrs.get('veto_rr', 0)}; "
                f"átl. SL-táv {t.risk.mean() if len(t) else float('nan'):.2f} USD; kilépések {t.reason.value_counts().to_dict() if len(t) else {}}",
                f"- IS: {fmt(stats(ins))}",
                f"- OOS: {fmt(so)}; {usd(oos)}",
                f"- Stressz költség (teljes): {fmt(stats(ts))}",
                f"- Szomszédok ({len(nb)}): pozitív {pos * 100:.0f}%, medián {np.nanmedian(nb):+.3f}R",
                f"- **Szigorú mérce: {'✅' if ok_s else '❌'} | laza mérce: {'✅' if ok_l else '❌'}**\n"]
    out.append("## Alapvonalak (E=M15 és H1, R retest, TP 1,618)")
    for E in ("M15", "H1"):
        for lab, fm in (("szűrő nélkül (N0)", "none"), ("véletlen szűrő (R0)", "random")):
            t = run(D, setups(D, E, ("H4",), 1, 0.5, 0, fm), 1.618); variants += 1
            out.append(f"- {E} {lab}: teljes {fmt(stats(t))}; OOS {fmt(stats(t[t.time >= split]))}")
    out.append(f"\nEbben a riportban kipróbált változat: {variants} (aranyon összesen eddig 202 + {variants}).")
    out.append("\n## Összefoglaló\n| Változat | Teljes | OOS | Szomszédok + | Szigorú | Laza |\n|---|---|---|---|---|---|")
    for name, sa, so, pos, a, b in rows:
        out.append(f"| {name} | {sa.get('n',0)} köt, {sa.get('avgR','–')}R, PF {sa.get('PF','–')} | {so.get('n',0)} köt, "
                   f"{so.get('avgR','–')}R, PF {so.get('PF','–')}, DD {so.get('maxDD_R','–')}R | {pos * 100:.0f}% | {'✅' if a else '❌'} | {'✅' if b else '❌'} |")
    open(OUT, "w", encoding="utf-8").write("\n".join(out) + "\n"); print("\n".join(out))


if __name__ == "__main__":
    main()
