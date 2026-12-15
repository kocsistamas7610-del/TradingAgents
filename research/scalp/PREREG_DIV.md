# RSI divergencia/konvergencia – előre rögzítve (2026-12-15, futtatás ELŐTT)

Forrás: a szerző diái: „RSI-konvergencia” (új), „RSI-anatómia” (= a videó diái, már tesztelve: R1/R2),
„Bázisépítés” („1-2-i-ii megnyúlás” lista: zömmel diszkrecionális, hullámszámozást igényel; a kódolható része,
a 2. hullám-visszateszt, az E1-gyel már bukott) → NEM tesztelem újra.

Új, kódolható elemek:
- Bika fordulós szignálgyertya (tükör a medvére): sávja ≥ 0,8 ATR; záró a saját felső felében ÉS az előző záró felett;
  a sáv ≥ wick része az előző gyertya low-ja alá lóg; felső kanóc ≤ 20%; RSI(14) ≥ 38; tick-forgalom nő (a gyertyában
  vagy előtte). A gyertya low-ja az utolsó 3 bár legalacsonyabbja.
- Ár/RSI aljak összevetése az előző megerősített w-fraktál-aljjal (5–30 bárral korábban):
  K1 divergencia: ár alacsonyabb alj, RSI magasabb alj → bika fordulás (trendszűrő nélkül).
  K2 konvergencia: ár magasabb alj, RSI magasabb alj, előző RSI-alj ≥ 38 → trendfolytatás, csak H1 trend irányában
  („long szignált akkor keresünk, ha megvan a bullish kontextus”).
Belépés a következő nyitáson, SL a szignálgyertya szélsőértékén túl 0,1 ATR, TP 2R, 10–20 szerveridő, 22:00 EOD,
max 4/nap, min-lot vétó, költség mint eddig. Szomszédok: w 2/3 × wick 0,3/0,5.
Adat: XAU M15 4 év (IC export), és ha elérhető, az M1 → M15 6 év (m1_to_m15.py). 12 változat/adatsor, 24 összesen.
Mérce: szigorú / laza, változatlan. Ítélet a hosszabb adatsoron.

## Kiegészítés (2026-12-15, futtatás ELŐTT) – Bázisépítés teljes videó
A videó (3:26 óra) zöme koncepció és diszkrecionális példák; egyetlen konkrét, rajzolt szabály: „Megnyúlás praktikák” ábra:
1-2 után [i]-[ii], ahol [ii] magasabb alj, kevesebbet korrigál [i]-ből (~50–55%), „kritikus támasz” = [ii] alja,
„trend trigger” = elrugaszkodás [ii]-ről, „minimum célár” = a 2–[i] szakasz 100%-a [ii]-től.
- B1: ATR-zigzag p0..p4 (k=1,0): 1. hullám és [i] ≥ 3 ATR, 2 > p0, [i] az 1-es csúcs alatt, [ii] > 2 és [ii] ≤ 55%-ot
  korrigál [i]-ből. Belépés a [ii]-pivot megerősítése (k ATR fordulás = trend trigger) utáni nyitáson, SL [ii] alatt 0,1 ATR,
  TP = [ii] + (2–[i] hossza); ha ez < 2R → nincs kötés. Szomszédok: k 0,75/1,5 × korrekció 0,5/0,618. 6 változat/adatsor.
