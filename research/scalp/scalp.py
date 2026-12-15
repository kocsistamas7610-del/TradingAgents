"""Gold scalping hypotheses (pre-registered in PREREG.md). M5 bars, server time.
Usage: python scalp.py <data_dir> <out.md> [--tf=M5]"""
import sys, os, itertools, json, numpy as np, pandas as pd
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "intraday"))
from engine import load, simulate, stats, atr, ema, htf_on_ltf
from strategies import resample

DATA, OUT = sys.argv[1], sys.argv[2]
TF = next((a.split("=", 1)[1] for a in sys.argv[3:] if a.startswith("--tf=")), "M5")
BARMIN = {"M5": 5, "M15": 15, "M1": 1}[TF]
COST = {"base": dict(point=0.01, spread_extra_price=0.15, commission_price=0.07, slip_price=0.05),
        "stress": dict(point=0.01, spread_extra_price=0.35, commission_price=0.07, slip_price=0.10)}
BAL, BUDGET, COMM_LOT, CONTRACT = 5000.0, 20.0, 7.0, 100.0
EOD, MAXDAY, RR, MINRANGE = 22, 4, 2.0, 1.0
nb = lambda minutes: max(1, int(round(minutes / BARMIN)))

def hours(df): return (df.index.hour + df.index.minute / 60).to_numpy()

def orb(df, rs, rlen_min, te, hold):
    sigs = []; hr = hours(df); days = df.index.normalize()
    re_ = rs + rlen_min / 60
    pos = np.arange(len(df))
    for day, idx in pd.Series(pos, index=df.index).groupby(days):
        ii = idx.to_numpy(); h_ = hr[ii]
        r = ii[(h_ >= rs) & (h_ < re_)]; w = ii[(h_ >= re_) & (h_ < te)]
        if len(r) < 1 or len(w) < 2: continue
        hi, lo = df.high.iat[r[0]], df.low.iat[r[0]]
        hi = df.high.to_numpy()[r].max(); lo = df.low.to_numpy()[r].min()
        if hi - lo < MINRANGE: continue
        up = np.nonzero(df.high.to_numpy()[w] >= hi)[0]; dn = np.nonzero(df.low.to_numpy()[w] <= lo)[0]
        fu = up[0] if len(up) else 10**9; fd = dn[0] if len(dn) else 10**9
        if fu == fd: continue
        d = 1 if fu < fd else -1
        e = hi if d > 0 else lo; sl = lo if d > 0 else hi
        sigs.append(dict(i=w[0], dir=d, kind="stop", price=e, sl=sl, tp=e + d * RR * abs(e - sl), expiry=len(w) - 1, hold=hold))
    return sigs

def sweep(df, rs, re_, ws, we, buf, hold):
    sigs = []; hr = hours(df); days = df.index.normalize()
    H, L, C = df.high.to_numpy(), df.low.to_numpy(), df.close.to_numpy()
    for day, idx in pd.Series(np.arange(len(df)), index=df.index).groupby(days):
        ii = idx.to_numpy(); h_ = hr[ii]
        r = ii[(h_ >= rs) & (h_ < re_)]; w = ii[(h_ >= ws) & (h_ < we)]
        if len(r) < 3 or len(w) < 2: continue
        hi, lo = H[r].max(), L[r].min(); done = set()
        for i in w[:-1]:
            if 1 not in done and L[i] < lo and C[i] > lo:   # swept the low, closed back inside -> buy
                sl = L[i] - buf; ref = C[i]
                sigs.append(dict(i=i + 1, dir=1, kind="mkt", price=None, sl=sl, tp=ref + RR * (ref - sl), expiry=0, hold=hold)); done.add(1)
            if -1 not in done and H[i] > hi and C[i] < hi:
                sl = H[i] + buf; ref = C[i]
                sigs.append(dict(i=i + 1, dir=-1, kind="mkt", price=None, sl=sl, tp=ref - RR * (sl - ref), expiry=0, hold=hold)); done.add(-1)
    return sigs

def h1_trend(df):
    h1 = resample(df, "1h"); e = ema(h1.close, 50)
    tr = pd.Series(np.where((h1.close > e) & (e > e.shift(3)), 1, np.where((h1.close < e) & (e < e.shift(3)), -1, 0)), index=h1.index)
    return htf_on_ltf(df, tr, 60).fillna(0).to_numpy()

def pullback(df, look, hold, h0=10, h1=19):
    hr = hours(df); a = atr(df).to_numpy(); tr = h1_trend(df)
    e20 = ema(df.close, 20).to_numpy()
    o, h, l, c = (df[k].to_numpy() for k in ("open", "high", "low", "close")); sigs = []
    for i in range(300, len(df) - 1):
        d = tr[i]
        if d == 0 or not (h0 <= hr[i] < h1): continue
        touched = (l[i-look:i] <= e20[i-look:i]).any() if d > 0 else (h[i-look:i] >= e20[i-look:i]).any()
        conf = (c[i] > h[i-1] and c[i] > o[i] and c[i] > e20[i]) if d > 0 else (c[i] < l[i-1] and c[i] < o[i] and c[i] < e20[i])
        if not (touched and conf): continue
        sl = (l[i-look:i+1].min() - 0.2 * a[i]) if d > 0 else (h[i-look:i+1].max() + 0.2 * a[i])
        risk = abs(c[i] - sl)
        if risk < 0.5 * a[i] or risk > 4 * a[i]: continue
        sigs.append(dict(i=i + 1, dir=d, kind="mkt", price=None, sl=sl, tp=c[i] + d * RR * risk, expiry=0, hold=hold))
    return sigs

def rnd(df, hold, seed=1, p=0.02):
    hr = hours(df); rng = np.random.default_rng(seed); a = atr(df).to_numpy(); c = df.close.to_numpy(); sigs = []
    for i in np.nonzero(rng.random(len(df)) < p)[0]:
        if i < 300 or i >= len(df) - 1 or not (10 <= hr[i] < 19): continue
        d = rng.choice([1, -1]); risk = 1.5 * a[i]
        sigs.append(dict(i=i + 1, dir=d, kind="mkt", price=None, sl=c[i] - d * risk, tp=c[i] + d * RR * risk, expiry=0, hold=hold))
    return sigs

def run(df, sigs, cost="base"):
    if not sigs: return pd.DataFrame()
    hold = sigs[0]["hold"]
    t = simulate(df, sigs, COST[cost], hold, eod_hour=EOD)
    if len(t) == 0: return t
    t = t[t.groupby(t.time.dt.normalize()).cumcount() < MAXDAY].copy()
    # min-lot sizing (live account): veto if 0.01 lot already > 20 USD
    risk = (t.entry - t.sl).abs(); lpl = risk * CONTRACT + COMM_LOT
    lot = np.floor(BUDGET / lpl / 0.01 + 1e-9) * 0.01
    t["lot"] = lot; t["usd"] = t.R * risk * CONTRACT * lot; t["usd_risk"] = lot * lpl
    # cost share of R: round-trip cost (spread at entry bar + extra + slippage + commission) / SL distance
    t["costR"] = (COST[cost]["spread_extra_price"] + COST[cost]["commission_price"] + 2 * COST[cost]["slip_price"]) / risk
    return t[lot >= 0.01 - 1e-12]

S = lambda d: [  # name, builder(df, **neighbour overrides), neighbour grid
  ("S1 London ORB skalp", lambda df, rl=15, ho=12: orb(df, 10, rl, 11, nb(ho * 5)), dict(rl=(10, 15, 20), ho=(6, 12, 24))),
  ("S2 NY ORB skalp", lambda df, rl=15, ho=12: orb(df, 16.5, rl, 17.5, nb(ho * 5)), dict(rl=(10, 15, 20), ho=(6, 12, 24))),
  ("S3 Ázsia-söprés fordulós (London)", lambda df, bu=0.3, ho=24: sweep(df, 1, 10, 10, 12, bu, nb(ho * 5)), dict(bu=(0.1, 0.3, 0.6), ho=(12, 24, 48))),
  ("S4 London-söprés fordulós (NY)", lambda df, bu=0.3, ho=24: sweep(df, 10, 16.5, 16.5, 18.5, bu, nb(ho * 5)), dict(bu=(0.1, 0.3, 0.6), ho=(12, 24, 48))),
  ("S5 Trend-pullback skalp", lambda df, lk=5, ho=24: pullback(df, lk, nb(ho * 5)), dict(lk=(3, 5, 8), ho=(12, 24, 48))),
  ("R0 véletlen alapvonal", lambda df, ho=24: rnd(df, nb(ho * 5)), dict(ho=(24,))),
]

def bar(s): return s.get("n", 0) >= 100 and s.get("avgR", -1) > 0 and s.get("PF", 0) >= 1.3 and s.get("maxDD_R", 99) <= 12
fmt = lambda s: f"{s.get('n',0)} köt, {s.get('win','–')}% nyerő, {s.get('avgR','–')}R/köt, PF {s.get('PF','–')}, DD {s.get('maxDD_R','–')}R, t {s.get('t','–')}"
def usd(t):
    if len(t) == 0: return "–"
    eq = t.usd.cumsum(); dd = (eq.cummax().clip(lower=0) - eq).max()
    return f"{t.usd.sum():+.0f} USD, max DD {dd:.0f} USD ({dd / BAL * 100:.1f}%), átl. kockázat {t.usd_risk.mean():.1f} USD"

def main(hyps, title='Arany skalp backteszt'):
    df = load(f"{DATA}/XAUUSD_{TF}.csv")
    df = df[df.index.dayofweek < 5]
    UNTIL = next((a.split("=", 1)[1] for a in sys.argv[3:] if a.startswith("--until=")), None)
    if UNTIL: df = df[df.index < UNTIL]
    split = df.index[int(len(df) * 0.6)]; days = max(1, df.index.normalize().nunique())
    out = [f"# {title} ({TF}, {df.index[0]:%Y-%m-%d} → {df.index[-1]:%Y-%m-%d}, {days} kereskedési nap, OOS {split:%Y-%m-%d}-tól)\n",
           "Költség: bár-spread + 0,15 extra spread + 0,07 jutalék + 2×0,05 csúszás; SL előbb, ha egy báron belül mindkettő. 0,01 lot min, 20 USD/kötés.\n"]
    variants = 0; summary = []
    for name, fn, grid in hyps:
        t = run(df, fn(df)); variants += 1
        oos = t[t.time >= split] if len(t) else t; ins = t[t.time < split] if len(t) else t
        ts = run(df, fn(df), "stress")
        so = stats(oos) if len(oos) else {}
        out.append(f"## {name}")
        out.append(f"- Teljes: {fmt(stats(t) if len(t) else {})}; {len(t) / days:.2f} köt/nap; {usd(t)}")
        if len(t): out.append(f"- Költség az R %-ában: medián {t.costR.median() * 100:.0f}% (+ bár-spread), átl. SL-táv {(t.entry - t.sl).abs().mean():.2f} USD; kilépések: {t.reason.value_counts().to_dict()}")
        out.append(f"- IS: {fmt(stats(ins) if len(ins) else {})}")
        out.append(f"- OOS: {fmt(so)}; {usd(oos)}")
        out.append(f"- Stressz költség (teljes): {fmt(stats(ts) if len(ts) else {})}")
        keys = list(grid); vals = []
        for combo in itertools.product(*grid.values()):
            kw = dict(zip(keys, combo)); tt = run(df, fn(df, **kw)); variants += 1
            vals.append(stats(tt).get("avgR", np.nan) if len(tt) else np.nan)
        vals = np.array(vals, float); pos = np.nanmean(vals > 0) if len(vals) else 0
        out.append(f"- Szomszédok ({len(vals)}): pozitív {pos * 100:.0f}%, medián {np.nanmedian(vals):+.3f}R, min {np.nanmin(vals):+.3f}R")
        ok = bar(so) and pos >= 0.7
        out.append(f"- **Mérce (OOS ≥100, +, PF≥1,3, DD≤12R, szomszédok ≥70%): {'✅ ÁTMENT' if ok else '❌ BUKOTT'}**")
        lo = so.get("n", 0) >= 60 and so.get("avgR", -1) > 0 and so.get("PF", 0) >= 1.15 and so.get("maxDD_R", 99) <= 15
        out.append(f"- Laza mérce (OOS ≥60, +, PF≥1,15, DD≤15R; csak papír): {'✅' if lo else '❌'}\n")
        summary.append((name, ok))
    out.append(f"Összesen kipróbált paraméter-változat: {variants}")
    open(OUT, "w", encoding="utf-8").write("\n".join(out) + "\n"); print("\n".join(out))

if __name__ == "__main__":
    main(S(None))
