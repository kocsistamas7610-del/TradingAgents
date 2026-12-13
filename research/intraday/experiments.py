"""Pre-registered intraday hypotheses (server time = IC MT5, ~NY+7h: London 08:00 = 10:00, NY 09:30 = 16:30).
Usage: python experiments.py <data_dir> [out.md]"""
import sys, pandas as pd, numpy as np
from engine import load, simulate, stats
import strategies as S

DATA = sys.argv[1] if len(sys.argv) > 1 else "data"
OUT = sys.argv[2] if len(sys.argv) > 2 else "report.md"
COSTS = {
  "XAUUSD": {"base": dict(point=0.01, spread_extra_price=0.15, commission_price=0.07, slip_price=0.05),
             "stress": dict(point=0.01, spread_extra_price=0.35, commission_price=0.07, slip_price=0.10)},
  "BTCUSD": {"base": dict(point=0.01, spread_extra_price=0.0, commission_price=0.0, slip_price=5.0),
             "stress": dict(point=0.01, spread_extra_price=10.0, commission_price=0.0, slip_price=10.0)},
  # EURUSD on IC Raw: ~0.1-0.3 pip spread + 7 USD/lot round turn (0.7 pip); bars carry the minimum spread.
  "EURUSD": {"base": dict(point=0.00001, spread_extra_price=0.00002, commission_price=0.00007, slip_price=0.00002),
             "stress": dict(point=0.00001, spread_extra_price=0.00005, commission_price=0.00007, slip_price=0.00005)},
}
# Index CFDs (IC names differ: USTEC / US100 / NAS100, DE40 / GER40): no commission, ~1 point spread.
for _ix in ("USTEC", "US100", "NAS100", "DE40", "GER40", "DE30", "US500", "US30"):
    COSTS[_ix] = {"base": dict(point=0.01, spread_extra_price=0.5, commission_price=0.0, slip_price=0.5),
                  "stress": dict(point=0.01, spread_extra_price=1.5, commission_price=0.0, slip_price=1.0)}
# The broker's own point size, when the export wrote symbols.json next to the bars (bar spreads are in points).
try:
    import json as _json
    _spec = _json.load(open(f"{DATA}/symbols.json", encoding="utf-8"))
    _items = _spec.items() if isinstance(_spec, dict) else ((x.get("name"), x) for x in _spec)
    for _name, _v in _items:
        if _name and isinstance(_v, dict) and _v.get("point") and str(_name).upper() in COSTS:
            for _prof in COSTS[str(_name).upper()].values():
                _prof["point"] = float(_v["point"])
except (OSError, ValueError):
    pass
SYMBOLS = ("XAUUSD", "BTCUSD")
for _a in sys.argv[3:]:
    if _a.startswith("--symbols="):
        SYMBOLS = tuple(x.strip().upper() for x in _a.split("=", 1)[1].split(",") if x.strip())
EOD = 22          # forced flat at 22:00 server (15:00 NY), before the daily rollover spread spike
M15_DAY = 4 * 24

def H(sym):  # pre-registered intraday hypotheses on M15
    sb = S.session_breakout
    return [
      ("A1 London ORB (10-11, opp SL)",       lambda d: sb(d, 10, 11, 16, "opposite")),
      ("A1t London ORB + D1 trend",           lambda d: sb(d, 10, 11, 16, "opposite", trend=True)),
      ("A2 Asia range -> London (opp SL)",    lambda d: sb(d, 1, 10, 16, "opposite")),
      ("A2m Asia range -> London (mid SL)",   lambda d: sb(d, 1, 10, 16, "mid")),
      ("A2t Asia range + D1 trend",           lambda d: sb(d, 1, 10, 16, "opposite", trend=True)),
      ("A3 NY ORB (16:30-17:30, opp SL)",     lambda d: sb(d, 16.5, 17.5, 21, "opposite")),
      ("A3t NY ORB + D1 trend",               lambda d: sb(d, 16.5, 17.5, 21, "opposite", trend=True)),
      ("A4 London range -> NY (10-16:30)",    lambda d: sb(d, 10, 16.5, 20, "opposite")),
      ("A4m London range -> NY (mid SL)",     lambda d: sb(d, 10, 16.5, 20, "mid")),
      ("B Donchian20 M15 + H4 trend (10-20)", lambda d: S.donchian(d, 20, 1.5, 2.0, hours=(10, 20))),
      ("C EMA pullback M15 + H4 trend (10-20)", lambda d: S.pullback(d, 2.0, 5, hours=(10, 20))),
      ("R0 random dir (10-20)",               lambda d: S.random_entries(d, 0.01, 1.5, 2.0, False, 1, hours=(10, 20))),
      ("R1 random, H4 trend dir (10-20)",     lambda d: S.random_entries(d, 0.01, 1.5, 2.0, True, 1, hours=(10, 20))),
    ]

def row(name, t, split):
    a, b, c = stats(t[t.time < split]) if len(t) else {"n": 0}, stats(t[t.time >= split]) if len(t) else {"n": 0}, stats(t)
    f = lambda s, k: s.get(k, "")
    return (f"| {name} | {f(a,'n')} | {f(a,'avgR')} | {f(a,'PF')} | {f(b,'n')} | {f(b,'win')} | {f(b,'avgR')} | "
            f"{f(b,'PF')} | {f(b,'t')} | {f(c,'totR')} | {f(c,'maxDD_R')} |")

HDR = "| Hipotézis | IS n | IS R/köt | IS PF | OOS n | OOS win% | OOS R/köt | OOS PF | OOS t | Össz R | Max DD R |\n|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|"

def main():
    out = ["# Intraday stratégia-kutatás – IC Markets demo adatok\n",
           "Költség R-ben levonva. IS = első 60%, OOS = utolsó 40% (nem látott). Pesszimista töltés: egy baron belül SL előbb.",
           f"Nap végi kényszerzárás {EOD}:00 szerveridő. TP = 2R, fix SL. Egyszerre egy pozíció.\n"]
    all_trades = {}
    for sym in SYMBOLS:
        try:
            df = load(f"{DATA}/{sym}_M15.csv")
        except FileNotFoundError:
            continue
        split = df.index[int(len(df) * 0.6)]
        sp = df.spread.median() * 0.01
        hc = df.groupby(df.index.hour).size()
        out.append(f"\n{sym} bárok óránként (időzóna-ellenőrzés): " + ", ".join(f"{h}:{n}" for h, n in hc.items()))
        out.append(f"\n## {sym} M15: {df.index[0]:%Y-%m-%d} – {df.index[-1]:%Y-%m-%d}, {len(df)} bar, OOS kezdete {split:%Y-%m-%d}, bar-spread medián {sp:.2f}\n")
        for prof in ("base", "stress"):
            c = COSTS[sym][prof]
            out.append(f"\n### Költség: {prof} (extra spread {c['spread_extra_price']}, jutalék {c['commission_price']}, csúszás {c['slip_price']})\n")
            out.append(HDR)
            for name, fn in H(sym):
                t = simulate(df, fn(df), c, max_hold_bars=M15_DAY, eod_hour=EOD)
                all_trades[(sym, prof, name)] = t
                out.append(row(name, t, split))
    # yearly breakdown (base costs) for every non-random hypothesis
    out.append("\n## Évenkénti össz-R (base költség)\n")
    for (sym, prof, name), t in all_trades.items():
        if prof != "base" or name.startswith("R") or len(t) == 0: continue
        y = t.groupby(t.time.dt.year).R.agg(["count", "sum"]).round(1)
        out.append(f"- {sym} {name}: " + ", ".join(f"{yr}: {int(r['count'])} köt / {r['sum']:+.1f}R" for yr, r in y.iterrows()))
    # exit mix for the record
    out.append("\n## Kilépési okok (base)\n")
    for (sym, prof, name), t in all_trades.items():
        if prof != "base" or len(t) == 0: continue
        out.append(f"- {sym} {name}: " + ", ".join(f"{k} {v}" for k, v in t.reason.value_counts().items()))
    open(OUT, "w", encoding="utf-8").write("\n".join(out) + "\n")
    print("\n".join(out))

if __name__ == "__main__":
    main()
