# Intraday stratégia-kutatás (Python, kutatási eszköz, nem éles kód)

Előre rögzített, kevés paraméteres hipotézisek (szekció-kitörés London/NY, Donchian, EMA pullback, véletlen alapvonal)
M15 bárokon, fix SL/TP (2R), pesszimista töltéssel, spread + jutalék + csúszás levonásával, IS/OOS bontással.

```powershell
python -m venv $env:TEMP\ta-research; & $env:TEMP\ta-research\Scripts\pip install pandas numpy
& $env:TEMP\ta-research\Scripts\python research\intraday\experiments.py C:\Users\tamas\Downloads\ta-data report.md
```
Bemenet: `SYM_M15.csv` (time,open,high,low,close,tick_volume,spread) a bridge `/bars` végpontjáról.

További szkriptek: `robustness.py` (paraméter-szomszédok + H1 hosszú történet, `--h1-only`), `gatecheck.py` (a Risk Gate
H4/no-chase szűrőjének hatása). Az eredmények és az ítélet: `docs/session-breakout.md`.
