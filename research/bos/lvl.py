"""Mester's level-reversal model (PREREG_LEVEL.md): HTF break levels (TF_Structure_Origin) -> touch ->
M5 CHoCH -> retest of the M5 FVG -> limit entry. Executed on M1.
Usage: python lvl.py <XAUUSD_M1.csv> <out.md>"""
import sys, os, itertools, numpy as np, pandas as pd
from numba import njit
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from structure import structure
import bos as B

NLEV = 3
TIERS = {"H1+H4+D1+W1": ("H1", "H4", "D1", "W1"), "H4+D1+W1": ("H4", "D1", "W1"), "D1+W1": ("D1", "W1")}
RULE = {"M5": ("5min", 5), "H1": ("1h", 60), "H4": ("4h", 240), "D1": ("1D", 1440), "W1": ("W-SUN", 10080)}


def bars(m1, tf):
    rule, mins = RULE[tf]
    if tf == "W1":
        b = m1.resample("W-SUN", label="left", closed="left").agg(dict(open="first", high="max", low="min", close="last")).dropna()
        return b, b.index + pd.Timedelta(days=7)
    b = m1.resample(rule, label="left", closed="left").agg(dict(open="first", high="max", low="min", close="last")).dropna()
    return b, b.index + pd.Timedelta(minutes=mins)


def level_matrix(m1, m5_open, tfs, shift_seed=None):
    """For each M5 bar (by open time): the last NLEV BOS break levels of every TF known before the bar opens."""
    cols = []
    rng = np.random.default_rng(shift_seed) if shift_seed is not None else None
    for tf in tfs:
        b, ct = bars(m1, tf)
        d, prot, ev, brk, pbx = structure(b.close.to_numpy(), b.high.to_numpy(), b.low.to_numpy(), 1)
        k = np.nonzero(np.abs(ev) == 1)[0]
        lv = brk[k].copy(); t = ct[k]
        if rng is not None:
            lv = lv + rng.choice([-1, 1], len(lv)) * rng.uniform(5, 20, len(lv))
        pos = t.searchsorted(m5_open, side="right")  # events with close time <= bar open
        M = np.full((len(m5_open), NLEV), np.nan)
        for j in range(NLEV):
            p = pos - 1 - j
            M[:, j] = np.where(p >= 0, lv[np.clip(p, 0, None)], np.nan)
        cols.append(M)
    return np.hstack(cols)


@njit(cache=True)
def detect(o, h, l, c, atr, ev5, hour, LM, window, buf, pen_atr, mid, tpmode, filt, TPM):
    """Returns setups: (m5 index of CHoCH bar, dir, entry, sl, tp, level)."""
    n = len(c); out = np.full((n, 6), np.nan); ns = 0
    wl = -1; wl_lvl = 0.0; wl_ext = 0.0; wl_exti = 0   # long watch
    ws = -1; ws_lvl = 0.0; ws_ext = 0.0; ws_exti = 0   # short watch
    nl = LM.shape[1]
    for i in range(1, n):
        # --- new touches
        for q in range(nl):
            v = LM[i, q]
            if v != v: continue
            if c[i - 1] > v and l[i] <= v:
                wl = i; wl_lvl = v; wl_ext = l[i]; wl_exti = i
            if c[i - 1] < v and h[i] >= v:
                ws = i; ws_lvl = v; ws_ext = h[i]; ws_exti = i
        # --- long watch
        if wl >= 0:
            if i - wl > window or c[i] < wl_lvl - pen_atr * atr[i]:
                wl = -1
            else:
                if l[i] < wl_ext: wl_ext = l[i]; wl_exti = i
                if ev5[i] == 2 and (filt[i] >= 0):
                    k = -1
                    for kk in range(i, wl_exti + 1, -1):
                        if l[kk] > h[kk - 2]:
                            k = kk; break
                    if k > 0 and hour[i] >= 3 and hour[i] < 20:
                        e = l[k] if mid == 0 else 0.5 * (l[k] + h[k - 2])
                        sl = wl_ext - buf; r = e - sl
                        tp = np.nan
                        if tpmode == 1:
                            tp = e + 2.0 * r
                        else:
                            best = 1e18
                            for q in range(TPM.shape[1]):
                                v = TPM[i, q]
                                if v == v and v > e + 0.5 and abs(v - wl_lvl) > 0.5 and v < best: best = v
                            if best < 1e17: tp = best
                        if tp == tp and r > 0:
                            out[ns, 0] = i; out[ns, 1] = 1; out[ns, 2] = e; out[ns, 3] = sl; out[ns, 4] = tp; out[ns, 5] = wl_lvl; ns += 1
                    wl = -1
        # --- short watch
        if ws >= 0:
            if i - ws > window or c[i] > ws_lvl + pen_atr * atr[i]:
                ws = -1
            else:
                if h[i] > ws_ext: ws_ext = h[i]; ws_exti = i
                if ev5[i] == -2 and (filt[i] <= 0):
                    k = -1
                    for kk in range(i, ws_exti + 1, -1):
                        if h[kk] < l[kk - 2]:
                            k = kk; break
                    if k > 0 and hour[i] >= 3 and hour[i] < 20:
                        e = h[k] if mid == 0 else 0.5 * (h[k] + l[k - 2])
                        sl = ws_ext + buf; r = sl - e
                        tp = np.nan
                        if tpmode == 1:
                            tp = e - 2.0 * r
                        else:
                            best = -1e18
                            for q in range(TPM.shape[1]):
                                v = TPM[i, q]
                                if v == v and v < e - 0.5 and abs(v - ws_lvl) > 0.5 and v > best: best = v
                            if best > -1e17: tp = best
                        if tp == tp and r > 0:
                            out[ns, 0] = i; out[ns, 1] = -1; out[ns, 2] = e; out[ns, 3] = sl; out[ns, 4] = tp; out[ns, 5] = ws_lvl; ns += 1
                    ws = -1
    return out[:ns]


@njit(cache=True)
def sim(o, h, l, c, spr, hour, day, s_i, s_end, s_dir, s_e, s_sl, s_tp, comm, slip, xspr, budget):
    ns = len(s_i); n = len(o); res = np.full((ns, 9), np.nan); busy = -1
    for s in range(ns):
        i0 = s_i[s]
        if i0 <= busy or i0 >= n: continue
        d = s_dir[s]; lim = s_e[s]; sl = s_sl[s]; tp = s_tp[s]; fill = -1; entry = 0.0; veto = 0
        for j in range(i0, min(s_end[s], n)):
            sp = spr[j] + xspr
            if d > 0:
                if l[j] + sp <= lim: entry = min(lim, o[j] + sp); fill = j
                elif c[j] < sl: break
            else:
                if h[j] >= lim: entry = max(lim, o[j]); fill = j
                elif c[j] + sp > sl: break
            if fill >= 0:
                risk = (entry - sl) * d
                if risk <= 0 or (tp - entry) * d < 2.0 * risk: fill = -1; veto = 2
                elif risk * 100.0 + 7.0 > budget * 100.0: fill = -1; veto = 1
                break
        if fill < 0:
            res[s, 8] = veto; continue
        ex = np.nan; reason = 0; j = fill
        for j in range(fill, n):
            sp = spr[j] + xspr
            if d > 0:
                if l[j] <= sl: ex = (min(sl, o[j]) if j > fill else sl) - slip; reason = 1; break
                if j > fill and h[j] >= tp: ex = tp; reason = 2; break
            else:
                if h[j] + sp >= sl: ex = (max(sl, o[j] + sp) if j > fill else sl) + slip; reason = 1; break
                if j > fill and l[j] + sp <= tp: ex = tp; reason = 2; break
            if j > fill and (hour[j] >= 22 or day[j] != day[fill]):
                ex = c[j] if d > 0 else c[j] + sp; reason = 3; break
        if reason == 0: continue
        res[s, 0] = 1; res[s, 1] = entry; res[s, 2] = sl; res[s, 3] = tp; res[s, 4] = ex
        res[s, 5] = reason; res[s, 6] = fill; res[s, 7] = j; res[s, 8] = 0; busy = j
    return res


class L5:
    def __init__(self, D):
        self.D = D
        m5, ct = bars(D.m1, "M5")
        self.m5 = m5; self.m5_close = ct
        self.o, self.h, self.l, self.c = (m5[k].to_numpy() for k in ("open", "high", "low", "close"))
        pc = np.concatenate([[self.c[0]], self.c[:-1]])
        tr = np.maximum(self.h - self.l, np.maximum(abs(self.h - pc), abs(self.l - pc)))
        self.atr = pd.Series(tr).ewm(alpha=1 / 14, adjust=False).mean().to_numpy()
        self.hour = m5.index.hour.to_numpy().astype(np.int64)
        self.ev = {}
        self.lm = {}
        h4 = B.tf_state(D.m1, "H4", 1)
        self.h4dir = B.dir_at(h4, m5.index).astype(np.int64)  # known at bar open

    def ev5(self, minpb=1):
        if minpb not in self.ev:
            self.ev[minpb] = structure(self.c, self.h, self.l, minpb)[2].astype(np.int64)
        return self.ev[minpb]

    def levels(self, tier, seed=None):
        key = (tier, seed)
        if key not in self.lm:
            self.lm[key] = level_matrix(self.D.m1, self.m5.index, TIERS[tier], seed)
        return self.lm[key]


def run(X, tier, filt, mid, tpmode, buf=0.5, window=24, seed=None, cost="base", LM=None, TPM=None, farr=None):
    D = X.D
    f = farr if farr is not None else (X.h4dir if filt else np.zeros(len(X.c), np.int64))
    LM = X.levels(tier, seed) if LM is None else LM
    TPM = LM if TPM is None else TPM
    S = detect(X.o, X.h, X.l, X.c, X.atr, X.ev5(), X.hour, LM, window, buf, 3.0, mid, tpmode, f, TPM)
    if len(S) == 0: return pd.DataFrame()
    ci = S[:, 0].astype(int)
    start = X.m5_close[ci]                                     # CHoCH bar closed
    end = np.minimum((start + pd.Timedelta(minutes=60)).values.astype("datetime64[ns]"),
                     (start.normalize() + pd.Timedelta(hours=21)).values.astype("datetime64[ns]"))
    s_i = D.t.searchsorted(start).astype(np.int64); s_end = D.t.searchsorted(pd.DatetimeIndex(end)).astype(np.int64)
    xs, comm, slip = B.COST[cost]
    r = sim(D.o, D.h, D.l, D.c, D.spr, D.hour, D.day, s_i, s_end, S[:, 1].astype(np.int64), S[:, 2], S[:, 3], S[:, 4],
            comm, slip, xs, B.BUDGET)
    fl = r[:, 0] == 1
    t = pd.DataFrame(dict(time=D.t[r[fl, 6].astype(int)], dir=S[fl, 1].astype(int), entry=r[fl, 1], sl=r[fl, 2], tp=r[fl, 3],
                          exit=r[fl, 4], reason=pd.Series(r[fl, 5]).map({1: "SL", 2: "TP", 3: "EOD"}).to_numpy()))
    t["risk"] = (t.entry - t.sl) * t.dir
    t["R"] = ((t.exit - t.entry) * t.dir - comm) / t.risk
    keep = []; cur = None; cnt = 0; cum = 0.0
    for tm, R in zip(t.time, t.R):
        dd = tm.normalize()
        if dd != cur: cur, cnt, cum = dd, 0, 0.0
        ok = cnt < B.MAXDAY and cum > B.DAYSTOP_R; keep.append(ok)
        if ok: cnt += 1; cum += R
    t = t[np.array(keep, bool)].reset_index(drop=True)
    lpl = t.risk * B.CONTRACT + B.COMM_LOT
    t["lot"] = np.floor(B.BUDGET / lpl / 0.01 + 1e-9) * 0.01
    t["usd"] = t.R * t.risk * B.CONTRACT * t.lot
    t.attrs.update(setups=len(S), veto_lot=int((r[:, 8] == 1).sum()), veto_rr=int((r[:, 8] == 2).sum()))
    return t


def main():
    D = B.Data(B.load_m1(sys.argv[1])); X = L5(D)
    split = D.t[int(len(D.t) * 0.6)]; days = D.t.normalize().nunique()
    st = B.stats; fmt = B.fmt
    out = [f"# Mester szint-fordulós modellje – backteszt (XAUUSD M1 IC, {D.t[0]:%Y-%m-%d} → {D.t[-1]:%Y-%m-%d}, OOS {split:%Y-%m-%d}-tól)\n",
           "Előre rögzítve: PREREG_LEVEL.md. Szint = Mester indikátorának kitörés/letörés (BOS) szintjei, utolsó 3 / idősík. "
           "Érintés → M5 CHoCH → M5 FVG retest limit. Költség, 0,4% / min. lot, 22:00 zárás mint eddig.\n"]
    variants = 0; rows = []
    for tier, filt, mid, tpm in itertools.product(TIERS, (0, 1), (0, 1), (0, 1)):
        name = f"{tier} | szűrő {'H4' if filt else 'nincs'} | belépés {'FVG közép' if mid else 'FVG szél'} | TP {'2R' if tpm else 'köv. szint'}"
        t = run(X, tier, filt, mid, tpm); variants += 1
        ts = run(X, tier, filt, mid, tpm, cost="stress")
        oos, ins = (t[t.time >= split], t[t.time < split]) if len(t) else (t, t)
        nb = []
        for buf, win in itertools.product((0.3, 0.5, 1.0), (12, 24, 48)):
            if (buf, win) == (0.5, 24): continue
            tt = run(X, tier, filt, mid, tpm, buf, win); variants += 1
            nb.append(st(tt).get("avgR", np.nan))
        rnd = []
        for sd in (1, 2, 3):
            tr = run(X, tier, filt, mid, tpm, seed=sd); variants += 1
            rnd.append(st(tr).get("avgR", np.nan))
        nb = np.array(nb, float); pos = np.nanmean(nb > 0) if np.isfinite(nb).any() else 0.0
        so, sa = st(oos), st(t)
        beats = sa.get("avgR", -9) > np.nanmax(rnd) if np.isfinite(rnd).any() else True
        ok_s = B.strict(so) and pos >= 0.7 and beats; ok_l = B.loose(so) and pos > 0.5
        rows.append((name, sa, so, pos, np.nanmean(rnd), ok_s, ok_l, len(t) / days))
        out += [f"## {name}",
                f"- Teljes: {fmt(sa)}; {len(t) / days:.2f} köt/nap; {B.usd(t)}",
                f"- Jelöltek {t.attrs.get('setups', 0)}; vétó: SL > 20 USD {t.attrs.get('veto_lot', 0)}, R:R<2 {t.attrs.get('veto_rr', 0)}; "
                f"átl. SL-táv {t.risk.mean() if len(t) else float('nan'):.2f} USD; kilépések {t.reason.value_counts().to_dict() if len(t) else {}}",
                f"- IS: {fmt(st(ins))}", f"- OOS: {fmt(so)}; {B.usd(oos)}",
                f"- Stressz költség: {fmt(st(ts))}",
                f"- Szomszédok ({len(nb)}): pozitív {pos * 100:.0f}%; véletlen-szint alapvonal átl. R: {np.round(rnd, 3).tolist()}",
                f"- **Szigorú: {'✅' if ok_s else '❌'} | laza: {'✅' if ok_l else '❌'}**\n"]
    out.append(f"Ebben a riportban kipróbált változat: {variants}.")
    out.append("\n## Összefoglaló\n| Változat | Köt/nap | Teljes | OOS | Szomsz. + | Véletlen szint R | Szigorú | Laza |\n|---|---|---|---|---|---|---|---|")
    for name, sa, so, pos, rr, a, b, pd_ in rows:
        out.append(f"| {name} | {pd_:.2f} | {sa.get('n',0)} köt, {sa.get('avgR','–')}R, PF {sa.get('PF','–')} | {so.get('n',0)} köt, "
                   f"{so.get('avgR','–')}R, PF {so.get('PF','–')}, DD {so.get('maxDD_R','–')}R | {pos * 100:.0f}% | {rr:+.3f} | {'✅' if a else '❌'} | {'✅' if b else '❌'} |")
    open(sys.argv[2], "w", encoding="utf-8").write("\n".join(out) + "\n"); print("\n".join(out))


if __name__ == "__main__":
    main()
