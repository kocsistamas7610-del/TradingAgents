"""Resample an M1 CSV to <out_dir>/XAUUSD_M15.csv in the engine's format.
Usage: python m1_to_m15.py <m1.csv> <out_dir>"""
import sys, os, pandas as pd
src, out = sys.argv[1], sys.argv[2]
first = open(src, encoding="utf-8-sig").readline()
df = pd.read_csv(src, sep="\t" if "\t" in first else ",")   # MT5 export is TAB-separated
df.columns = [x.strip().strip("<>").lower() for x in df.columns]
print("columns:", list(df.columns), "rows:", len(df))
if "date" in df:
    df["time"] = df["date"].astype(str).str.replace(".", "-", regex=False) + (" " + df["time"].astype(str) if "time" in df else "")
df["time"] = pd.to_datetime(df["time"].astype(str).str.replace("Z", "", regex=False))
for k in ("open", "high", "low", "close"): assert k in df, f"missing {k}"
if "tick_volume" not in df: df["tick_volume"] = df["tickvol"] if "tickvol" in df else (df["volume"] if "volume" in df else 1)
if "spread" not in df: sys.exit("no spread column: refusing to guess spread")
m = df.set_index("time").sort_index().resample("15min").agg(dict(open="first", high="max", low="min", close="last", tick_volume="sum", spread="median")).dropna()
os.makedirs(out, exist_ok=True)
m.reset_index().assign(time=lambda x: x.time.dt.strftime("%Y-%m-%dT%H:%M:%SZ")).to_csv(f"{out}/XAUUSD_M15.csv", index=False)
print("written", len(m), "M15 bars", m.index[0], "->", m.index[-1])
