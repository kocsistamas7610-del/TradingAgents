"""MA200 test (PREREG_MA200.md). Usage: python ma200.py <XAUUSD_M1.csv> <out.md>"""
import sys, os, itertools, numpy as np, pandas as pd
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bos as B, lvl as Lv

MINS = {"M15": 15, "H1": 60, "H4": 240}


def ma_on_m5(X, tf, kind):
    b = B.resample(X.D.m1, MINS[tf])
    ma = b.close.rolling(200).mean() if kind == "SMA" else b.close.ewm(span=200, adjust=False).mean()
    ma[: 199] = np.nan
    ct = b.index + pd.Timedelta(minutes=MINS[tf])
    pos = ct.searchsorted(X.m5.index, side="right") - 1
    v = ma.to_numpy(); cl = b.close.to_numpy()
    p = np.clip(pos, 0, None)
    m = np.where(pos >= 0, v[p], np.nan)
    slope = np.where(pos >= 10, np.sign(v[p] - v[np.clip(pos - 10, 0, None)]), 0)
    side = np.where(pos >= 0, np.sign(cl[p] - v[p]), 0)
    return m, np.nan_to_num(slope).astype(np.int64), np.nan_to_num(side).astype(np.int64)


def main():
    D = B.Data(B.load_m1(sys.argv[1])); X = Lv.L5(D)
    split = D.t[int(len(D.t) * 0.6)]; days = D.t.normalize().nunique()
    st, fmt = B.stats, B.fmt
    LEV = X.levels("H4+D1+W1")
    wk = (X.m5.index.values.astype("datetime64[W]").astype(np.int64))
    out = [f"# MA200 teszt – XAUUSD M1 IC {D.t[0]:%Y-%m-%d} → {D.t[-1]:%Y-%m-%d}, OOS {split:%Y-%m-%d}-tól\n",
           "Előre rögzítve: PREREG_MA200.md. Belépés mindig: M5 CHoCH → M5 FVG szél limit, SL fordulópont ± 0,50, 0,4%/min. lot, 22:00 zárás.\n"]
    rows = []; variants = 0

    def evaluate(name, fn, base):
        nonlocal variants
        t = fn(0.5, 24); variants += 1
        oos, ins = (t[t.time >= split], t[t.time < split]) if len(t) else (t, t)
        nb = []
        for buf, win in itertools.product((0.3, 0.5, 1.0), (12, 24, 48)):
            if (buf, win) == (0.5, 24): continue
            nb.append(st(fn(buf, win)).get("avgR", np.nan)); variants += 1
        rnd = [st(b()).get("avgR", np.nan) for b in base]; variants += len(base)
        nb = np.array(nb, float); pos = np.nanmean(nb > 0) if np.isfinite(nb).any() else 0.0
        sa, so = st(t), st(oos)
        beats = sa.get("avgR", -9) > np.nanmax(rnd)
        ok_s = B.strict(so) and pos >= 0.7 and beats; ok_l = B.loose(so) and pos > 0.5
        rows.append((name, sa, so, pos, np.nanmean(rnd), ok_s, ok_l, len(t) / days))
        out.extend([f"## {name}", f"- Teljes: {fmt(sa)}; {len(t) / days:.2f} köt/nap; {B.usd(t)}",
                    f"- IS: {fmt(st(ins))}", f"- OOS: {fmt(so)}",
                    f"- Szomszédok pozitív {pos * 100:.0f}%; véletlen alapvonal átl. R {np.round(rnd, 3).tolist()}",
                    f"- **Szigorú: {'✅' if ok_s else '❌'} | laza: {'✅' if ok_l else '❌'}**\n"])

    for tf, kind, tpm in itertools.product(("M15", "H1", "H4"), ("SMA", "EMA"), (0, 1)):
        m, slope, side = ma_on_m5(X, tf, kind)
        # A) filter on the level model
        fa = side
        base = []
        for sd in (1, 2, 3):
            rd = np.random.default_rng(sd).choice([-1, 1], 4000)
            dayidx = (X.m5.index.normalize().values.astype("datetime64[D]").astype(np.int64))
            dayidx = dayidx - dayidx.min()
            base.append(lambda rf=rd[dayidx].astype(np.int64), tpm=tpm: Lv.run(X, "H4+D1+W1", 0, 0, tpm, farr=rf))
        evaluate(f"A szűrő | {kind}200 {tf} | TP {'2R' if tpm else 'köv. szint'}",
                 lambda buf, win, fa=fa, tpm=tpm: Lv.run(X, "H4+D1+W1", 0, 0, tpm, buf, win, farr=fa), base)
        # B) MA as the level, trade only with the slope
        LM = m.reshape(-1, 1)
        tpm_b = 1 - tpm  # B grid: TP 2R / next H4+D1+W1 level
        base = []
        for sd in (1, 2, 3):
            rng = np.random.default_rng(sd); off = rng.choice([-1, 1], wk.max() - wk.min() + 1) * rng.uniform(5, 20, wk.max() - wk.min() + 1)
            LMr = (m + off[wk - wk.min()]).reshape(-1, 1)
            base.append(lambda LMr=LMr, tpm_b=tpm_b: Lv.run(X, None, 0, 0, tpm_b, LM=LMr, TPM=LEV, farr=slope))
        evaluate(f"B szint | {kind}200 {tf} | TP {'2R' if tpm_b else 'köv. HTF szint'}",
                 lambda buf, win, LM=LM, tpm_b=tpm_b, slope=slope: Lv.run(X, None, 0, 0, tpm_b, buf, win, LM=LM, TPM=LEV, farr=slope), base)
    out.append(f"Kipróbált változat ebben a riportban: {variants} (aranyon összesen kb. {640 + variants}).")
    out.append("\n## Összefoglaló\n| Változat | Köt/nap | Teljes | OOS | Szomsz. + | Véletlen R | Szigorú | Laza |\n|---|---|---|---|---|---|---|---|")
    for name, sa, so, pos, rr, a, b, pd_ in rows:
        out.append(f"| {name} | {pd_:.2f} | {sa.get('n',0)} köt, {sa.get('avgR','–')}R, PF {sa.get('PF','–')} | {so.get('n',0)} köt, "
                   f"{so.get('avgR','–')}R, PF {so.get('PF','–')}, DD {so.get('maxDD_R','–')}R | {pos * 100:.0f}% | {rr:+.3f} | {'✅' if a else '❌'} | {'✅' if b else '❌'} |")
    open(sys.argv[2], "w", encoding="utf-8").write("\n".join(out) + "\n"); print("\n".join(out))


if __name__ == "__main__":
    main()
