"""Motor de prediccion armonica de mareas (referencia en Python).

El mismo algoritmo esta implementado en js/tide.js; tools/check_js.py compara ambos.
Convenciones: argumentos de Doodson con tau = T + h - s (T = angulo horario del sol medio en
Greenwich), correcciones nodales f,u segun Pugh (1987, tabla 4.3). Angulos en grados.
"""
import math
from datetime import datetime, timezone

DEG = math.pi / 180.0

# nombre: (coeficientes sobre tau, s, h, p, N, p1), desfase en grados, tipo nodal
CONST = {
    "M2":  ((2, 0, 0, 0, 0, 0), 0, "M2"),
    "S2":  ((2, 2, -2, 0, 0, 0), 0, "1"),
    "N2":  ((2, -1, 0, 1, 0, 0), 0, "M2"),
    "K2":  ((2, 2, 0, 0, 0, 0), 0, "K2"),
    "NU2": ((2, -1, 2, -1, 0, 0), 0, "M2"),
    "2N2": ((2, -2, 0, 2, 0, 0), 0, "M2"),
    "K1":  ((1, 1, 0, 0, 0, 0), 90, "K1"),
    "O1":  ((1, -1, 0, 0, 0, 0), -90, "O1"),
    "P1":  ((1, 1, -2, 0, 0, 0), -90, "1"),
    "Q1":  ((1, -2, 0, 1, 0, 0), -90, "O1"),
    "M4":  ((4, 0, 0, 0, 0, 0), 0, "M4"),
    "MS4": ((4, 2, -2, 0, 0, 0), 0, "M2"),
    "MN4": ((4, -1, 0, 1, 0, 0), 0, "M4"),
    "M6":  ((6, 0, 0, 0, 0, 0), 0, "M6"),
    "SA":  ((0, 0, 1, 0, 0, -1), 0, "1"),
    "SSA": ((0, 0, 2, 0, 0, 0), 0, "1"),
    "MM":  ((0, 1, 0, -1, 0, 0), 0, "Mm"),
    "MF":  ((0, 2, 0, 0, 0, 0), 0, "Mf"),
    "MU2": ((2, -2, 2, 0, 0, 0), 0, "M2"),
    "L2":  ((2, 1, 0, -1, 0, 0), 180, "M2"),
    "T2":  ((2, 2, -3, 0, 0, 1), 0, "1"),
    "M3":  ((3, 0, 0, 0, 0, 0), 180, "M3"),
    "2MS6": ((6, 2, -2, 0, 0, 0), 0, "M4"),
}


def jd(dt):
    """Dia juliano de un datetime con zona horaria."""
    ts = dt.astimezone(timezone.utc).timestamp()
    return ts / 86400.0 + 2440587.5


def astro(jdays):
    """Longitudes medias (grados) para el dia juliano dado."""
    T = (jdays - 2451545.0) / 36525.0
    s = 218.3164477 + 481267.88123421 * T
    h = 280.4664567 + 36000.76982779 * T
    p = 83.3532465 + 4069.0137287 * T
    N = 125.04452 - 1934.136261 * T
    p1 = 282.93768 + 1.71946 * T
    Tsun = 360.0 * ((jdays - 2451545.0) % 1.0)  # 0 a mediodia UT
    tau = Tsun + h - s
    return tau, s, h, p, N, p1


def nodal(kind, N):
    n = N * DEG
    if kind == "1":
        return 1.0, 0.0
    if kind == "M2":
        return 1.0004 - 0.0373 * math.cos(n) + 0.0002 * math.cos(2 * n), -2.14 * math.sin(n)
    if kind == "K1":
        return (1.0060 + 0.1150 * math.cos(n) - 0.0088 * math.cos(2 * n) + 0.0006 * math.cos(3 * n),
                -8.86 * math.sin(n) + 0.68 * math.sin(2 * n) - 0.07 * math.sin(3 * n))
    if kind == "O1":
        return (1.0089 + 0.1871 * math.cos(n) - 0.0147 * math.cos(2 * n) + 0.0014 * math.cos(3 * n),
                10.80 * math.sin(n) - 1.34 * math.sin(2 * n) + 0.19 * math.sin(3 * n))
    if kind == "K2":
        return (1.0241 + 0.2863 * math.cos(n) + 0.0083 * math.cos(2 * n) - 0.0015 * math.cos(3 * n),
                -17.74 * math.sin(n) + 0.68 * math.sin(2 * n) - 0.04 * math.sin(3 * n))
    if kind == "M4":
        f, u = nodal("M2", N)
        return f * f, 2 * u
    if kind == "M6":
        f, u = nodal("M2", N)
        return f ** 3, 3 * u
    if kind == "M3":
        f, u = nodal("M2", N)
        return f ** 1.5, 1.5 * u
    if kind == "Mm":
        return 1.0 - 0.130 * math.cos(n), 0.0
    if kind == "Mf":
        return (1.043 + 0.414 * math.cos(n),
                -23.7 * math.sin(n) + 2.7 * math.sin(2 * n) - 0.4 * math.sin(3 * n))
    raise ValueError(kind)


def args(jdays):
    """Devuelve {nombre: (f, V+u en grados)} para el instante dado."""
    tau, s, h, p, N, p1 = astro(jdays)
    base = (tau, s, h, p, N, p1)
    out = {}
    for name, (d, off, kind) in CONST.items():
        V = sum(c * b for c, b in zip(d, base)) + off
        f, u = nodal(kind, N)
        out[name] = (f, V + u)
    return out


def height(model, jdays):
    """Altura sobre el nivel de referencia. model = {'Z0': z, 'const': {nombre: (H, g)}}"""
    a = args(jdays)
    z = model["Z0"]
    for name, (H, g) in model["const"].items():
        f, vu = a[name]
        z += f * H * math.cos((vu - g) * DEG)
    return z


def dheight(model, jdays, eps=1e-4):
    return (height(model, jdays + eps) - height(model, jdays - eps)) / (2 * eps)


def extrema(model, jd0, jd1, step=1.0 / 96):
    """Pleamares y bajamares entre jd0 y jd1: lista de (jd, altura, 'H'|'L')."""
    out = []
    t = jd0
    d_prev = dheight(model, t)
    while t < jd1:
        t2 = t + step
        d2 = dheight(model, t2)
        if d_prev > 0 >= d2 or d_prev < 0 <= d2:
            lo, hi = t, t2
            for _ in range(40):
                mid = 0.5 * (lo + hi)
                if (dheight(model, mid) > 0) == (d_prev > 0):
                    lo = mid
                else:
                    hi = mid
            tm = 0.5 * (lo + hi)
            out.append((tm, height(model, tm), "H" if d_prev > 0 else "L"))
        t, d_prev = t2, d2
    return out


def jd_to_dt(j):
    return datetime.fromtimestamp((j - 2440587.5) * 86400.0, tz=timezone.utc)
