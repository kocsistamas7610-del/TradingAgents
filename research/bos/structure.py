"""Exact port of Mester's TF_Structure_Origin.mq5 (close-based BOS / CHoCH per timeframe).

Run once over the full closed-bar history of one timeframe. For every bar i (after processing it):
  dir[i]   1 = rising, -1 = falling
  prot[i]  current origin ("kiindulópont") line
  ev[i]    +1 BOS up, -1 BOS down, +2 CHoCH up, -2 CHoCH down, 0 none
  brk[i]   on a BOS: the broken level (previous highest/lowest close)
  pbx[i]   on a BOS: extreme WICK of the pullback incl. the BOS bar (lowest low for up, highest high for down)
Difference to the indicator: it recomputes the last InpLookback bars from a fixed start; we run continuously.
"""
import numpy as np
from numba import njit


@njit(cache=True)
def structure(cl, hi_, lo_, minpb):
    n = len(cl)
    d = np.zeros(n, np.int8); prot_a = np.full(n, np.nan); ev = np.zeros(n, np.int8)
    brk = np.full(n, np.nan); pbx = np.full(n, np.nan)
    w = 10
    if n < 20:
        return d, prot_a, ev, brk, pbx
    hiI = 0; loI = 0; hi = 0.0; lo = 0.0
    if cl[w - 1] >= cl[0]:
        dr = 1
        hiI = 0
        for j in range(1, w):
            if cl[j] > cl[hiI]: hiI = j
        hi = cl[hiI]
        protI = 0
        for j in range(1, hiI + 1):
            if cl[j] < cl[protI]: protI = j
        prot = cl[protI]
    else:
        dr = -1
        loI = 0
        for j in range(1, w):
            if cl[j] < cl[loI]: loI = j
        lo = cl[loI]
        protI = 0
        for j in range(1, loI + 1):
            if cl[j] > cl[protI]: protI = j
        prot = cl[protI]
    for i in range(w, n):
        c = cl[i]
        if dr == 1:
            if c > hi:
                if i - hiI - 1 >= minpb:
                    m = hiI + 1
                    for j in range(hiI + 2, i):
                        if cl[j] < cl[m]: m = j
                    x = lo_[i]
                    for j in range(hiI + 1, i):
                        if lo_[j] < x: x = lo_[j]
                    ev[i] = 1; brk[i] = hi; pbx[i] = x
                    prot = cl[m]; protI = m
                hi = c; hiI = i
            elif c < prot:
                ev[i] = -2
                dr = -1
                prot = hi; protI = hiI
                lo = c; loI = i
        else:
            if c < lo:
                if i - loI - 1 >= minpb:
                    m = loI + 1
                    for j in range(loI + 2, i):
                        if cl[j] > cl[m]: m = j
                    x = hi_[i]
                    for j in range(loI + 1, i):
                        if hi_[j] > x: x = hi_[j]
                    ev[i] = -1; brk[i] = lo; pbx[i] = x
                    prot = cl[m]; protI = m
                lo = c; loI = i
            elif c > prot:
                ev[i] = 2
                dr = 1
                prot = lo; protI = loI
                hi = c; hiI = i
        d[i] = dr; prot_a[i] = prot
    return d, prot_a, ev, brk, pbx
