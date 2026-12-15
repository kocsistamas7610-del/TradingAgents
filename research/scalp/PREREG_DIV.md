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

## Kiegészítés 2 (2026-12-15, futtatás ELŐTT) – Konvergencia videó (2:52 óra)
A videó zöme a diák és élő chart-példák. Új, kifejezetten leírt szabálylista a szerző Slack-posztjában („K setup”):
K szélesség 5–22 gyertya (1. hullám kiindulópont → 2. hullám alja); bika: RSI a kiindulópontnál ≤37, az 1. hullámban 50 fölé,
de max 67; a 2. hullám RSI-alja 37–50; a K visszaesés ≤66%; az RSI legfeljebb 1 periódusig az RSI EMA(39) alatt
(a csúcstól); belépés a „kis k” fordulós gyertyára. Bear: tükör.
- K3: a fenti, belépés a szignálgyertya utáni nyitáson, SL a gyertya szélsőértékén túl 0,1 ATR, TP 2R.
  Szomszédok: max szélesség 16/22 × visszaesés 0,5/0,66. 5 változat/adatsor (külön fájl: kset.py).
Diszkrecionális, nem kódolt: „gyorsulás vezérlőelvek”, idősík-„kalibrálás”, komplex 2-es hullám.

## Kiegészítés 3 (2026-12-15, futtatás ELŐTT) – „Célár bázisból” videó (2:59 óra)
Konkrét célár-szabály a „Bázis K-k praktikák” dián: nagy grid 62/100/max 162%, kis k grid 262/423/685%, és az ábrán
a [v] cél = [i] × 161,8% Fib-kivetítés. A kis k grid kiindulópontja a diáról nem egyértelmű → nem kódolom.
- B1b: B1 változatlan belépéssel/SL-lel, TP = [ii] + 1,618 × [i] hossza (ha < 2R → nincs kötés). Ugyanaz a 4 szomszéd.
  +5 változat/adatsor. A videó többi része élő chart-elemzés és diszkrecionális példák.

## Kiegészítés 4 (2026-12-15, futtatás ELŐTT) – „Konfigurációk lassulásban” videó (2:59 óra)
Új, kifejezett szabályok (dia „A csúzli ereje” + Slack-poszt): csúzli szélesség 3–13 gyertya (3–8 erős, 9–13 közepes,
14–22 gyenge), bika: RSI-csúcs 67 fölött, a jobb láb RSI-minimuma 50+ (48–49 még elmegy), RSI-visszaesés a csúcsról
15–20 pont (72 → 57–52); medve tükör (min < 34, max legfeljebb 50).
Az R1 (L = 30–120 bár, 38-as padló) ennél jóval tágabb volt, ezért ez új, szűkebb hipotézis.
- S1: RSI-csúcs > 67 a jel előtt 3–13 bárral, azóta RSI ≥ 48, és legalább 15 pontot esett; belépés a szerző fordulós
  szignálgyertyáján, SL a csúcs óta mért mélypont alatt 0,1 ATR, TP 2R. Szomszédok: max szélesség 8/13 × padló 48/50.
  5 változat/adatsor (sling.py). Nem kódolt: „magasabb idősík ne divergáljon (3× TF)”, idősík-optimalizálás.

## Kiegészítés 5 (2026-12-15, futtatás ELŐTT) – 6–8. videó egyben
- „Célárazás késői helyzetben”: zigzag C = 0,618/1/1,618 × A, „reverse Fib B-ből” 138–162% → már lefedve (C, E1, B1b). Nincs új változat.
- „Stop-helyszínek”: kezdeti strukturális stop: „ii-es pozícióban a k-n túl ½ k magassággal”. → SL-változat a gyertyás
  setupokra: SL = gyertya szélsőértéke ∓ 0,5 × gyertyasáv (0,1 ATR helyett): K1h, K2h, K3h, S1h, szomszéd nélkül (+4).
  Követő stop (momentum-pont, supertrend) a szabálykönyv fix SL/TP-je miatt NEM tesztelhető.
- „D8 Gyakorlás/Üzlet”: csődkockázat-táblák, várható érték, gyakorló chartok → nincs belépési szabály.
