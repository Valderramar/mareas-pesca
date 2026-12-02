"""Ajusta constantes armonicas a una lista de pleamares/bajamares.

Uso: python3 tools/fit_harmonics.py tools/extremos_corral_2026-12.csv data/modelo_corral.json --utc-offset -3
"""
import argparse
import json
import math
import sys
from datetime import datetime, timedelta, timezone

import numpy as np
from scipy.optimize import least_squares

sys.path.insert(0, __file__.rsplit("/", 1)[0])
import tide  # noqa: E402

FIT = ["M2", "S2", "N2", "K1", "O1", "Q1", "M4", "MS4", "MN4", "M6"]
# Constituyentes inferidas (relacion de equilibrio): nombre -> (referencia, razon de amplitud)
INFER = {"K2": ("S2", 0.272), "P1": ("K1", 0.331), "NU2": ("N2", 0.194), "2N2": ("N2", 0.133)}


def load(path, utc_offset):
    tz = timezone(timedelta(hours=utc_offset))
    rows = []
    for line in open(path, encoding="utf-8"):
        line = line.strip()
        if not line or line.startswith("#") or line.startswith("fecha"):
            continue
        f, h, z, k = line.split(",")
        dt = datetime.strptime(f + " " + h, "%Y-%m-%d %H:%M").replace(tzinfo=tz)
        rows.append((tide.jd(dt), float(z), k))
    return rows


def model_from_params(p):
    m = {"Z0": float(p[0]), "const": {}}
    for i, name in enumerate(FIT):
        A, B = p[1 + 2 * i], p[2 + 2 * i]
        m["const"][name] = (float(math.hypot(A, B)), float(math.degrees(math.atan2(B, A)) % 360))
    for name, (ref, r) in INFER.items():
        H, g = m["const"][ref]
        m["const"][name] = (H * r, g)
    return m


def cosine_series(rows, step_min=10):
    t, z = [], []
    for (t0, z0, _), (t1, z1, _) in zip(rows[:-1], rows[1:]):
        n = max(2, int(round((t1 - t0) * 1440 / step_min)))
        for k in range(n):
            x = k / n
            t.append(t0 + (t1 - t0) * x)
            z.append(z0 + (z1 - z0) * (1 - math.cos(math.pi * x)) / 2)
    return np.array(t), np.array(z)


def design(ts):
    cols = [np.ones_like(ts)]
    per = {name: [] for name in tide.CONST}
    for t in ts:
        a = tide.args(t)
        for name in tide.CONST:
            per[name].append(a[name])
    for name in FIT:
        fc = np.array([f * math.cos(math.radians(vu)) for f, vu in per[name]])
        fs = np.array([f * math.sin(math.radians(vu)) for f, vu in per[name]])
        for inf, (ref, r) in INFER.items():
            if ref == name:
                fc = fc + r * np.array([f * math.cos(math.radians(vu)) for f, vu in per[inf]])
                fs = fs + r * np.array([f * math.sin(math.radians(vu)) for f, vu in per[inf]])
        cols += [fc, fs]
    return np.vstack(cols).T


def near_extremum(model, t0, kind):
    """Extremo del modelo mas cercano a t0 del tipo dado (busqueda +-3 h)."""
    ex = tide.extrema(model, t0 - 0.125, t0 + 0.125, step=1.0 / 288)
    ex = [e for e in ex if e[2] == kind]
    if not ex:
        return None
    return min(ex, key=lambda e: abs(e[0] - t0))


def residuals(p, rows, sig_t, sig_h):
    m = model_from_params(p)
    res = []
    for t, z, k in rows:
        e = near_extremum(m, t, k)
        if e is None:
            res += [180.0 / sig_t, 1.0 / sig_h]
        else:
            res += [(e[0] - t) * 1440 / sig_t, (e[1] - z) / sig_h]
    return np.array(res)


def stats(m, rows):
    dt, dz = [], []
    for t, z, k in rows:
        e = near_extremum(m, t, k)
        dt.append((e[0] - t) * 1440)
        dz.append(e[1] - z)
    dt, dz = np.array(dt), np.array(dz)
    return dt, dz


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("csv")
    ap.add_argument("out")
    ap.add_argument("--utc-offset", type=float, default=-3)
    a = ap.parse_args()
    rows = load(a.csv, a.utc_offset)
    ts, zs = cosine_series(rows)
    X = design(ts)
    p0, *_ = np.linalg.lstsq(X, zs, rcond=None)
    m0 = model_from_params(p0)
    dt, dz = stats(m0, rows)
    print(f"Inicial (LS sobre curva coseno): tiempo media {dt.mean():+.1f} sd {dt.std():.1f} max {abs(dt).max():.1f} min; "
          f"altura media {dz.mean():+.3f} sd {dz.std():.3f} max {abs(dz).max():.3f} m")
    sol = least_squares(residuals, p0, args=(rows, 4.0, 0.04), method="lm", max_nfev=400)
    m = model_from_params(sol.x)
    dt, dz = stats(m, rows)
    print(f"Refinado: tiempo media {dt.mean():+.1f} sd {dt.std():.1f} max {abs(dt).max():.1f} min; "
          f"altura media {dz.mean():+.3f} sd {dz.std():.3f} max {abs(dz).max():.3f} m")
    for name, (H, g) in sorted(m["const"].items(), key=lambda kv: -kv[1][0]):
        print(f"  {name:4s} H={H:.4f} m  g={g:6.1f}")
    out = {
        "nombre": "Valdivia (Bahia de Corral)",
        "fuente_ajuste": "pleamares/bajamares diciembre 2026 (tides4fishing/tablademareas)",
        "Z0": round(m["Z0"], 4),
        "constituyentes": {k: [round(H, 4), round(g, 2)] for k, (H, g) in m["const"].items()},
        "ajuste": {"n_extremos": len(rows), "sd_tiempo_min": round(float(dt.std()), 1),
                   "max_tiempo_min": round(float(abs(dt).max()), 1),
                   "sd_altura_m": round(float(dz.std()), 3), "max_altura_m": round(float(abs(dz).max()), 3)},
    }
    with open(a.out, "w", encoding="utf-8") as fh:
        json.dump(out, fh, indent=2, ensure_ascii=False)
    print("guardado", a.out)


if __name__ == "__main__":
    main()
