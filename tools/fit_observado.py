"""Ajusta el modelo armonico a las mediciones del mareografo SHOA de Corral (red IOC, estacion corr, radar).

Uso (anos completos, para que Sa no se confunda con la diferencia entre un invierno y otro):
  python tools/fit_observado.py data/modelo_corral.json --desde 2023-12 --hasta 2026-11 --cache /tmp/ioc \
      --validar-desde 2023-06 --validar-hasta 2023-11 --comparar data/modelo_tabla_2026-12.json

Los meses de validacion no entran al ajuste: miden el error con datos que el modelo no vio. El nivel medio sobre
el nivel de reduccion (Z0) se conserva del modelo de salida existente, salvo que se de --z0.
"""
import argparse
import json
import math
import sys
import time
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import tide  # noqa: E402

URL = ("https://www.ioc-sealevelmonitoring.org/service.php?query=data&code=corr&format=json"
       "&timestart={a}T00:00&timestop={b}T00:00")
CONSTS = ["SA", "SSA", "MM", "MF", "Q1", "O1", "P1", "K1", "2N2", "MU2", "N2", "NU2", "M2", "L2",
          "T2", "S2", "K2", "M3", "MN4", "M4", "MS4", "M6", "2MS6"]
EPOCH_JD = 2440587.5
ERA5 = ("https://archive-api.open-meteo.com/v1/archive?latitude=-39.887&longitude=-73.427&start_date={a}&end_date={b}"
        "&hourly=pressure_msl&timezone=GMT&timeformat=unixtime")
TAU_H = 72  # decaimiento de la parte del residuo que la presion no explica (probado con 24, 48, 72 y 96 h)


def meteo(cache, desde, hasta, th, r, ok):
    """Residuo horario contra la presion de ERA5 (Open-Meteo): pendiente en cm/hPa y presion de referencia."""
    y1, m1 = map(int, hasta.split("-"))
    fin = datetime(y1 + (m1 == 12), m1 % 12 + 1, 1, tzinfo=timezone.utc).timestamp() - 86400
    f = Path(cache) / f"era5_corral_{desde}_{hasta}.json"
    if not f.exists():
        u = ERA5.format(a=f"{desde}-01", b=datetime.fromtimestamp(fin, timezone.utc).strftime("%Y-%m-%d"))
        with urllib.request.urlopen(urllib.request.Request(u, headers={"User-Agent": "mareas-pesca-ajuste"}), timeout=120) as resp:
            f.write_bytes(resp.read())
    h = json.loads(f.read_text())["hourly"]
    pt = {int(t // 60): p for t, p in zip(h["time"], h["pressure_msl"]) if p is not None}
    P = np.array([pt.get(int(t), np.nan) for t in th])
    m = ok & ~np.isnan(P)
    pref = float(P[m].mean())
    k = np.polyfit(P[m] - pref, r[m], 1)[0]
    r2 = float(np.corrcoef(P[m], r[m])[0, 1] ** 2)
    return {"cm_por_hPa": round(float(k) * 100, 2), "presion_ref_hPa": round(pref, 1), "tau_h": TAU_H, "r2": round(r2, 2),
            "nota": "nivel esperado - tabla = k*(P - P_ref) + (residuo medido ahora - k*(P_ahora - P_ref))*exp(-dt/tau)"}


def meses(desde, hasta):
    y, m = map(int, desde.split("-"))
    y1, m1 = map(int, hasta.split("-"))
    while (y, m) <= (y1, m1):
        yield y, m
        y, m = (y + 1, 1) if m == 12 else (y, m + 1)


def bajar(cache, y, m):
    f = Path(cache) / f"corr_{y}-{m:02d}.json"
    if not f.exists():
        y2, m2 = (y + 1, 1) if m == 12 else (y, m + 1)
        u = URL.format(a=f"{y}-{m:02d}-01", b=f"{y2}-{m2:02d}-01")
        req = urllib.request.Request(u, headers={"User-Agent": "mareas-pesca-ajuste"})
        with urllib.request.urlopen(req, timeout=300) as r:
            f.write_bytes(r.read())
        time.sleep(1)
    return json.loads(f.read_text())


def minutos(cache, desde, hasta):
    """Serie del radar por minuto: (minuto epoch, nivel en m), sin duplicados ni valores imposibles."""
    d = {}
    for y, m in meses(desde, hasta):
        d_mes = bajar(cache, y, m)
        if not isinstance(d_mes, list):
            continue
        for x in d_mes:
            if x.get("sensor") != "rad" or x.get("slevel") is None:
                continue
            t = datetime.strptime(x["stime"], "%Y-%m-%d %H:%M:%S").replace(tzinfo=timezone.utc)
            v = float(x["slevel"])
            if 2.0 < v < 8.0:
                d[int(t.timestamp() // 60)] = v
    k = np.array(sorted(d))
    return k, np.array([d[i] for i in k])


def horarias(tm, z):
    """Valor horario robusto: parabola ajustada a +-30 min, descartando lecturas a mas de 8 cm de ella."""
    out_t, out_z = [], []
    h0, h1 = int(tm[0] // 60) + 1, int(tm[-1] // 60)
    idx = np.searchsorted
    for h in range(h0, h1):
        c = h * 60
        a, b = idx(tm, c - 30), idx(tm, c + 30)
        if b - a < 30:
            continue
        x, y = (tm[a:b] - c) / 60.0, z[a:b]
        ok = np.ones(len(x), bool)
        for _ in range(2):
            p = np.polyfit(x[ok], y[ok], 2)
            ok = np.abs(np.polyval(p, x) - y) < 0.08
            if ok.sum() < 25:
                break
        if ok.sum() < 25:
            continue
        out_t.append(c)
        out_z.append(float(np.polyval(p, 0.0)))
    return np.array(out_t), np.array(out_z)


def jd_min(tmin):
    return tmin / 1440.0 + EPOCH_JD


def diseno(jds):
    cols = [np.ones(len(jds))]
    A = {n: ([], []) for n in CONSTS}
    for j in jds:
        a = tide.args(j)
        for n in CONSTS:
            f, vu = a[n]
            A[n][0].append(f * math.cos(math.radians(vu)))
            A[n][1].append(f * math.sin(math.radians(vu)))
    for n in CONSTS:
        cols += [np.array(A[n][0]), np.array(A[n][1])]
    return np.vstack(cols).T


def ajustar(th, zh):
    X = diseno(jd_min(th))
    ok = np.ones(len(zh), bool)
    for _ in range(3):
        p, *_ = np.linalg.lstsq(X[ok], zh[ok], rcond=None)
        r = zh - X @ p
        sd = r[ok].std()
        ok = np.abs(r) < 4 * sd
    const = {}
    for i, n in enumerate(CONSTS):
        A, B = p[1 + 2 * i], p[2 + 2 * i]
        const[n] = (float(math.hypot(A, B)), float(math.degrees(math.atan2(B, A)) % 360))
    return float(p[0]), const, r, ok


def suavizar(tm, z, ancho=21):
    """Media movil centrada sobre una grilla regular de minutos (NaN donde faltan datos)."""
    g = np.full(int(tm[-1] - tm[0]) + 1, np.nan)
    g[(tm - tm[0]).astype(int)] = z
    v = np.where(np.isnan(g), 0.0, g)
    n = (~np.isnan(g)).astype(float)
    k = np.ones(ancho)
    s, c = np.convolve(v, k, "same"), np.convolve(n, k, "same")
    out = np.where(c >= ancho * 0.6, s / np.maximum(c, 1), np.nan)
    return int(tm[0]), out


def extremo_observado(t0g, g, tpred, tipo, ventana=150, tol=0.03):
    i0 = int(tpred - t0g)
    a, b = max(0, i0 - ventana), min(len(g), i0 + ventana)
    if b - a < ventana or np.isnan(g[max(0, i0 - 60):min(len(g), i0 + 60)]).mean() > 0.2:
        return None
    seg = g[a:b]
    if np.isnan(seg).all():
        return None
    k = int(np.nanargmax(seg) if tipo == "H" else np.nanargmin(seg))
    if k < 5 or k > len(seg) - 6:
        return None
    ext = seg[k]
    lo = k
    while lo > 0 and not np.isnan(seg[lo - 1]) and abs(seg[lo - 1] - ext) < tol:
        lo -= 1
    hi = k
    while hi < len(seg) - 1 and not np.isnan(seg[hi + 1]) and abs(seg[hi + 1] - ext) < tol:
        hi += 1
    return t0g + a + (lo + hi) / 2.0, float(ext)


def comparar(model, shift_min, t0g, g, cero, jd0, jd1):
    """Errores de hora (min) y de rango (m) del modelo frente a los extremos observados."""
    ex = tide.extrema(model, jd0, jd1, step=1.0 / 144)
    dt, obs = [], []
    for j, h, k in ex:
        tp = (j - EPOCH_JD) * 1440 + shift_min
        o = extremo_observado(t0g, g, tp, k)
        if o is None:
            obs.append(None)
            continue
        dt.append(o[0] - tp)
        obs.append((o[1] - cero, h))
    dr = []
    for a, b in zip(obs[:-1], obs[1:]):
        if a and b:
            dr.append(abs(b[0] - a[0]) - abs(b[1] - a[1]))
    return np.array(dt), np.array(dr)


def resumen(nombre, dt, dr):
    adt = np.abs(dt)
    return (f"{nombre}: {len(dt)} extremos; hora sesgo {np.median(dt):+.1f} min, mediana |error| {np.median(adt):.1f}, "
            f"p90 {np.percentile(adt, 90):.1f}, dentro de 10 min {100 * (adt <= 10).mean():.0f}%; "
            f"rango sesgo {np.median(dr) * 100:+.1f} cm, mediana |error| {np.median(np.abs(dr)) * 100:.1f} cm"), {
        "extremos": int(len(dt)), "sesgo_hora_min": round(float(np.median(dt)), 1),
        "mediana_error_hora_min": round(float(np.median(adt)), 1), "p90_error_hora_min": round(float(np.percentile(adt, 90)), 1),
        "pct_dentro_10_min": round(float(100 * (adt <= 10).mean()), 1),
        "mediana_error_rango_cm": round(float(np.median(np.abs(dr)) * 100), 1)}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("out")
    ap.add_argument("--desde", required=True)
    ap.add_argument("--hasta", required=True)
    ap.add_argument("--cache", required=True)
    ap.add_argument("--validar-desde", help="primer mes que se usa solo para medir el error (no entra al ajuste)")
    ap.add_argument("--validar-hasta")
    ap.add_argument("--comparar", help="modelo anterior (JSON) para comparar en el periodo de validacion")
    ap.add_argument("--comparar-shift", type=float, default=4.0, help="correccion de hora del modelo anterior (min)")
    ap.add_argument("--z0", type=float, help="nivel medio sobre el nivel de reduccion; por defecto el del modelo de salida")
    ap.add_argument("--no-guardar", action="store_true")
    a = ap.parse_args()
    Path(a.cache).mkdir(parents=True, exist_ok=True)
    out = Path(a.out)
    z0 = a.z0 if a.z0 is not None else json.loads(out.read_text(encoding="utf-8"))["Z0"]

    tm, z = minutos(a.cache, a.desde, a.hasta)
    th, zh = horarias(tm, z)
    print(f"ajuste: {len(tm)} lecturas por minuto, {len(th)} horas validas, "
          f"{datetime.fromtimestamp(th[0] * 60, timezone.utc):%Y-%m-%d} a {datetime.fromtimestamp(th[-1] * 60, timezone.utc):%Y-%m-%d}")
    zraw, const, r, ok = ajustar(th, zh)
    print(f"residuo rms {r[ok].std() * 100:.1f} cm (sin {(~ok).sum()} horas atipicas)")
    mes = {}
    for t, x in zip(th, r):
        mes.setdefault(f"{datetime.fromtimestamp(t * 60, timezone.utc):%Y-%m}", []).append(x)
    print("residuo medio por mes (cm):", " ".join(f"{k}:{np.mean(v) * 100:+.0f}" for k, v in sorted(mes.items())))
    for n in sorted(const, key=lambda k: -const[k][0]):
        print(f"  {n:5s} H={const[n][0]:.4f} m  g={const[n][1]:6.1f}")

    cero = zraw - z0
    model = {"Z0": z0, "const": const}
    t0g, g = suavizar(tm, z)
    dt, dr = comparar(model, 0.0, t0g, g, cero, jd_min(th[0]) + 0.5, jd_min(th[-1]) - 0.5)
    txt, en_ajuste = resumen("en el periodo de ajuste", dt, dr)
    print(txt)

    val = None
    if a.validar_desde:
        vm, vz = minutos(a.cache, a.validar_desde, a.validar_hasta or a.validar_desde)
        v0, vg = suavizar(vm, vz)
        jd0, jd1 = jd_min(vm[0]) + 0.5, jd_min(vm[-1]) - 0.5
        dt, dr = comparar(model, 0.0, v0, vg, cero, jd0, jd1)
        txt, val = resumen(f"validacion {a.validar_desde} a {a.validar_hasta}, meses fuera del ajuste", dt, dr)
        val["meses"] = f"{a.validar_desde} a {a.validar_hasta}"
        print(txt)
        if a.comparar:
            mm = json.loads(Path(a.comparar).read_text(encoding="utf-8"))
            old = {"Z0": mm["Z0"], "const": {k: tuple(v) for k, v in mm["constituyentes"].items()}}
            dt2, dr2 = comparar(old, a.comparar_shift, v0, vg, cero, jd0, jd1)
            txt2, val["modelo_anterior"] = resumen(f"modelo anterior +{a.comparar_shift:g} min, mismos meses", dt2, dr2)
            print(txt2)

    met = meteo(a.cache, a.desde, a.hasta, th, r, ok)
    print(f"presion: {met['cm_por_hPa']} cm/hPa alrededor de {met['presion_ref_hPa']} hPa, explica {met['r2'] * 100:.0f}% del residuo")
    if a.no_guardar:
        return
    res = {
        "nombre": "Valdivia (Bahia de Corral)",
        "fuente_ajuste": (f"mareografo SHOA de Corral (IOC 'corr', radar), medias horarias {a.desde} a {a.hasta}; "
                          "Z0 = nivel medio sobre el nivel de reduccion de la tabla de Corral (tablademareas)"),
        "Z0": round(z0, 4),
        "constituyentes": {k: [round(H, 4), round(g_, 2)] for k, (H, g_) in const.items()},
        "mareografo": {"codigo": "corr", "sensor": "rad", "cero_m": round(cero, 3),
                       "nota": "nivel de la tabla = lectura del radar - cero_m"},
        "ajuste": {"horas": int(ok.sum()), "rms_m": round(float(r[ok].std()), 3), "extremos": en_ajuste},
        "meteo": met,
    }
    if val:
        res["validacion"] = val
    out.write_text(json.dumps(res, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print("guardado", out)


if __name__ == "__main__":
    main()
