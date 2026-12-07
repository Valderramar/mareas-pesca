"""Detección de canales de retorno en Playa Curiñanco con varias pasadas de Sentinel-2.

Idea: con olas, la rompiente es una franja de espuma blanca. Donde hay un canal (más hondo) las olas no rompen y el agua
oscura llega cerca de la orilla. Se mide, fila por fila del raster (cada fila = 10 m de playa en sentido norte-sur),
cuánta espuma hay en los primeros 250 m desde la orilla de cada fecha. Poca espuma = canal. El puntaje se normaliza
dentro de cada fecha (z) porque el tamaño del mar cambia; los canales que se repiten en varias fechas son los confiables.
"""
import json
import math

import numpy as np
from rasterio.transform import Affine
from rasterio.warp import transform as rtransform
from scipy.ndimage import median_filter, uniform_filter1d
from scipy.signal import find_peaks

import config as C
from s2 import cargar

R_TIERRA = 6371008.8


# ---------------------------------------------------------------- geometría
def ll2px(meta, lat, lon):
    xs, ys = rtransform('EPSG:4326', meta['crs'], [lon], [lat])
    col, fila = ~Affine(*meta['transform']) * (xs[0], ys[0])
    return col, fila


def px2ll(meta, col, fila):
    x, y = Affine(*meta['transform']) * (col, fila)
    lons, lats = rtransform(meta['crs'], 'EPSG:4326', [x], [y])
    return lats[0], lons[0]


def dist_m(a, b):
    """Distancia (m) entre dos (lat, lon)."""
    la1, lo1, la2, lo2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    h = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 2 * R_TIERRA * math.asin(math.sqrt(h))


def km_desde_norte(ll):
    return dist_m(C.NORTE, ll) / 1000


# ---------------------------------------------------------------- imagen
def color_verdadero(b, alto=0.14, gamma=0.7):
    """RGB 8 bits. Earth Search v1 entrega reflectancia × 10000 ya armonizada (sin el offset de −1000)."""
    rgb = np.dstack([b['red'], b['green'], b['blue']]) / 10000.0
    return (np.clip(rgb / alto, 0, 1) ** gamma * 255).astype(np.uint8)


def _arena(b):
    return (b['red'] > 700) & (b['red'] > 1.02 * b['blue']) & (b['nir'] > 900)


# ---------------------------------------------------------------- línea de costa de referencia
def linea_referencia(b, meta):
    """Línea suave cerca de la orilla, una columna (float) por fila entre los extremos de la arena."""
    cn, fn = ll2px(meta, *C.NORTE)
    cs, fs = ll2px(meta, *C.SUR)
    filas = np.arange(int(fn) - 2, int(fs) + 3)
    guia = lambda f: cn + (cs - cn) * (f - fn) / (fs - fn) + 5
    arena = _arena(b)
    fx, cx = [], []
    for f in filas:
        g = int(guia(f))
        lo, hi = max(g - 45, 0), min(g + 25, arena.shape[1] - 3)
        for c in range(lo, hi):
            if arena[f, c] and arena[f, c:c + 3].sum() >= 2:
                fx.append(f); cx.append(c); break
    x, y = np.array(fx, float), np.array(cx, float)
    ok = np.ones_like(x, bool)
    for _ in range(5):          # polinomio robusto: descarta saltos (estero, bancos con sedimento)
        p = np.polyfit(x[ok], y[ok], 6)
        res = y - np.polyval(p, x)
        ok = np.abs(res) < max(3, 2.5 * np.std(res[ok]))
    return {int(f): float(np.polyval(p, f)) for f in filas}


def enderezar(arr3, ref, filas, mar=C.MAR_PX, tierra=C.TIERRA_PX):
    """Franja alineada a la referencia: columna `mar` = línea de referencia, izquierda = mar."""
    out = np.zeros((len(filas), mar + tierra) + arr3.shape[2:], arr3.dtype)
    for i, f in enumerate(filas):
        c0 = int(round(ref[f])) - mar
        a, z = max(c0, 0), min(c0 + mar + tierra, arr3.shape[1])
        out[i, a - c0:z - c0] = arr3[f, a:z]
    return out


# ---------------------------------------------------------------- métricas por fecha
def medir_fecha(item_id, ref, filas):
    b, meta = cargar(item_id)
    st = enderezar(np.dstack([b['red'], b['green'], b['blue']]), ref, filas)
    R, B = st[..., 0], st[..., 2]
    arena = (R > 700) & (R > 1.02 * B)
    espuma = np.clip((st.min(axis=2) - 400) / 2100, 0, 1)
    orilla = np.full(len(filas), np.nan)
    e250 = np.full(len(filas), np.nan)
    for i in range(len(filas)):
        for j in range(30, st.shape[1] - 2):
            if arena[i, j] and arena[i, j + 1]:
                orilla[i] = j
                o = int(j)
                e250[i] = espuma[i, max(o - C.BANDA_PX, 0):o].mean()
                break
    # Nubes: el SCL marca la espuma como nube, así que se miden al lado de la rompiente:
    # una franja de tierra (30–400 m) y mar afuera (600–1200 m). Manda la peor de las dos.
    nub = np.isin(b['scl'], C.SCL_NUBES)
    tierra = [nub[f, int(round(ref[f])) + 3:int(round(ref[f])) + 40].mean() for f in filas]
    afuera = [nub[f, max(int(round(ref[f])) - 120, 0):int(round(ref[f])) - 60].mean() for f in filas]
    nubes = float(max(np.mean(tierra), np.mean(afuera)))
    relleno = np.where(np.isnan(e250), np.nanmean(e250), e250)
    puntaje = 1 - uniform_filter1d(relleno, 3)
    z = (puntaje - puntaje.mean()) / puntaje.std()
    return dict(id=item_id, fecha=meta['fecha'], nubes=nubes, espuma=float(np.nanmean(e250)),
                z=z, orilla=orilla, franja=st, mapa_espuma=espuma)


def usable(m):
    if m['nubes'] > C.NUBES_MAX:
        return False, f"nubes {m['nubes']:.0%}"
    if m['espuma'] > C.ESPUMA_SATURADA:
        return False, f"mar muy grande (espuma {m['espuma']:.0%})"
    return True, ''


# ---------------------------------------------------------------- candidatos
def analizar(ids):
    """ids: pasadas en caché, la más reciente primero. Devuelve dict con fechas, candidatos y datos para la revisión."""
    b0, meta0 = cargar(ids[0])
    ref = linea_referencia(b0, meta0)
    filas = sorted(ref)
    medidas = [medir_fecha(i, ref, filas) for i in ids]
    for m in medidas:
        m['usada'], m['motivo'] = usable(m)
    usadas = [m for m in medidas if m['usada']]
    if not usadas:
        raise SystemExit('Ninguna fecha sirve (nubes o mar saturado).')
    ultima = usadas[0]
    Z = np.array([m['z'] for m in usadas])
    P = Z.mean(axis=0)
    sP, sU = uniform_filter1d(P, 3), uniform_filter1d(ultima['z'], 3)
    ancho_rompiente = rompiente(ultima)
    picos = set(find_peaks(sP, distance=12, prominence=0.3)[0])
    picos |= set(p for p in find_peaks(sU, distance=12, prominence=0.8)[0] if sU[p] >= C.Z_ACTIVO)
    picos = sorted(picos)
    fusion = []
    for p in picos:                      # fusiona picos a menos de 80 m
        if fusion and p - fusion[-1] < 8:
            if sP[p] > sP[fusion[-1]]:
                fusion[-1] = p
        else:
            fusion.append(p)
    cands = []
    for p in fusion:
        f = filas[p]
        zs = [float(Z[k, max(p - 1, 0):p + 2].max()) for k in range(len(usadas))]
        n = sum(z > C.Z_PRESENTE for z in zs)
        activo = zs[0] >= C.Z_ACTIVO
        constante = n >= math.ceil(C.FRAC_CONSTANTE * len(usadas))
        if activo and constante and P[p] >= C.P_MEJOR:
            clase = 'mejor'
        elif constante:
            clase = 'constante'
        elif zs[0] >= C.Z_SOLO_ACTIVO:
            clase = 'activo'
        else:
            clase = None
        if clase is None:
            continue
        ll = px2ll(meta0, ref[f], f + 0.5)
        area = area_pozon(p, sU, sP, ultima, ref, filas, meta0, ancho_rompiente)
        cands.append(dict(fila=f, km=round(km_desde_norte(ll), 2), lat=round(ll[0], 6), lon=round(ll[1], 6), **area,
                          clase=clase, activo=bool(activo), constante=bool(constante),
                          estado=estado(activo, constante),
                          calidad=calidad(zs[0], n, len(usadas), float(P[p])),
                          persistencia=round(float(P[p]), 2), fechas_con_canal=n,
                          fechas_usadas=len(usadas), z_ultima=round(zs[0], 1),
                          z_por_fecha=dict(zip([m['fecha'] for m in usadas], [round(z, 1) for z in zs]))))
    # siempre de mayor a menor calidad; a igual calidad, el más persistente primero
    cands.sort(key=lambda c: (-c['calidad'], -c['persistencia']))
    for i, c in enumerate(cands, 1):
        c['rango'] = i
    return dict(ref=ref, filas=filas, meta=meta0, ultima=ultima['id'], medidas=medidas, candidatos=cands)


def rompiente(m, umbral=0.5):
    """Ancho de la zona de rompiente (px desde la línea de referencia hasta la última espuma mar adentro) por fila.
    Se suaviza con una mediana de ±100 m: en el canal mismo no rompe, así que toma el ancho de los vecinos."""
    esp = m['mapa_espuma']
    n = esp.shape[0]
    w = np.full(n, np.nan)
    for i in range(n):
        cols = np.where(esp[i, :C.MAR_PX] > umbral)[0]       # desde mar afuera hasta la línea de referencia
        if len(cols):
            w[i] = C.MAR_PX - cols[0]
    out = np.full(n, np.nan)
    for i in range(n):
        v = w[max(0, i - 10):i + 11]
        v = v[~np.isnan(v)]
        if len(v):
            out[i] = np.median(v)
    med = np.nanmedian(out) if np.any(~np.isnan(out)) else 15
    return np.clip(np.where(np.isnan(out), med, out), C.LARGO_MIN_PX, C.LARGO_MAX_PX)


def orilla_suave(orilla, medio=5):
    """Orilla de una fecha sin saltos (mediana de ±50 m); los huecos se rellenan con la mediana general."""
    n, out = len(orilla), np.full(len(orilla), np.nan)
    for i in range(n):
        v = orilla[max(0, i - medio):i + medio + 1]
        v = v[~np.isnan(v)]
        if len(v):
            out[i] = np.median(v)
    return np.where(np.isnan(out), np.nanmedian(orilla) if np.any(~np.isnan(orilla)) else C.MAR_PX, out)


def area_pozon(p, sU, sP, ultima, ref, filas, meta, ancho_rompiente):
    """Área estimada del pozón alrededor del pico p (índice de fila):
    - a lo largo de la playa: filas vecinas donde el puntaje combinado (½ última pasada + ½ persistencia) sigue sobre
      la mitad del pico (mín. 30 m, máx. ±150 m);
    - mar adentro: desde la orilla (línea de referencia) hasta la línea de rompiente de la última pasada en ese tramo.
    Devuelve polígono (lat, lon), km de inicio y fin, ancho y largo en metros."""
    S = 0.5 * sU + 0.5 * sP
    pico = S[p]
    lim = max(C.ANCHO_FRAC_PICO * pico, 0.3)
    a = b = p
    while a - 1 >= 0 and p - (a - 1) <= C.ANCHO_MAX_PX and S[a - 1] >= lim:
        a -= 1
    while b + 1 < len(S) and (b + 1) - p <= C.ANCHO_MAX_PX and S[b + 1] >= lim:
        b += 1
    while b - a + 1 < C.ANCHO_MIN_PX:          # al menos 30 m
        if a > 0:
            a -= 1
        if b - a + 1 < C.ANCHO_MIN_PX and b < len(S) - 1:
            b += 1
    tierra, mar = [], []
    for i in range(a, b + 1):
        f = filas[i]
        tierra.append(px2ll(meta, ref[f], f + 0.5))
        mar.append(px2ll(meta, ref[f] - ancho_rompiente[i], f + 0.5))
    # bordes completos de las filas extremas (cada fila mide 10 m)
    f0, f1 = filas[a], filas[b]
    def borde(i, f_edge):
        c = ref[filas[i]]
        return px2ll(meta, c, f_edge), px2ll(meta, c - ancho_rompiente[i], f_edge)
    t0, m0 = borde(a, f0)
    t1, m1 = borde(b, f1 + 1)
    poly = [t0] + tierra + [t1, m1] + mar[::-1] + [m0, t0]
    largo = float(np.mean(ancho_rompiente[a:b + 1])) * C.PX_M
    r0, r1 = px2ll(meta, ref[f0], f0), px2ll(meta, ref[f1], f1 + 1)    # sobre la línea de referencia
    ancho = dist_m(r0, r1)
    return dict(poligono=[[round(la, 6), round(lo, 6)] for la, lo in poly],
                km_desde=round(km_desde_norte(r0), 2), km_hasta=round(km_desde_norte(r1), 2),
                ancho_m=int(round(ancho / 10) * 10), largo_m=int(round(largo / 10) * 10),
                fila_desde=filas[a], fila_hasta=filas[b])


def calidad(z_ultima, n_con_canal, n_fechas, persistencia):
    """Calidad 0–100 de un pozón: marcado en la última pasada, en cuántas fechas aparece y persistencia (config.py)."""
    hoy = min(max(z_ultima / C.Z_HOY_MAX, 0), 1)
    presencia = n_con_canal / n_fechas
    pers = min(max(persistencia / C.P_MAX, 0), 1)
    return int(round(100 * (C.PESO_HOY * hoy + C.PESO_PRESENCIA * presencia + C.PESO_PERSISTENCIA * pers)))


def estado(activo, constante):
    if activo and constante:
        return 'marcado en la última pasada y se repite'
    if constante:
        return 'se repite, pero en la última pasada se veía poco'
    return 'marcado en la última pasada, aparece y desaparece'


def zonas_desde_candidatos(res):
    """JSON de zonas (mismo formato que zonas/*.json) con todos los pozones numerados de mayor a menor calidad.
    Los 3 primeros con calidad >= CALIDAD_ESTRELLA van como ★; el resto como "otros", con su número."""
    u = next(m for m in res['medidas'] if m['usada'])
    n_us = sum(m['usada'] for m in res['medidas'])
    fecha_txt = _fecha_corta(u['fecha'])
    mejores, otros = [], []
    for c in res['candidatos']:                      # ya vienen ordenados por calidad
        km = f"{c['km']:.1f}".replace('.', ',')
        txt = (f"Calidad {c['calidad']}/100 (puesto {c['rango']}). Canal en {c['fechas_con_canal']} de {n_us} fechas; "
               f"{c['estado']} ({fecha_txt}).")
        txt += f" Área estimada: ~{c['ancho_m']} m a lo largo de la playa y ~{c['largo_m']} m mar adentro."
        z = dict(orden=c['rango'], nombre=f'Canal km {km}', lat=c['lat'], lon=c['lon'], km=c['km'],
                 calidad=c['calidad'], por_que=txt, leyenda=f"Calidad {c['calidad']} · {c['fechas_con_canal']} de {n_us} fechas",
                 poligono=c['poligono'], ancho_m=c['ancho_m'], largo_m=c['largo_m'])
        if len(mejores) < 3 and c['calidad'] >= C.CALIDAD_ESTRELLA and not otros:
            mejores.append(z)
        else:
            otros.append(z)
    return dict(fuente='automático (revisar con la hoja de revisión antes de usar)', item=u['id'], fecha_imagen=u['fecha'],
                fechas_comparadas=[m['fecha'] for m in res['medidas'] if m['usada']],
                mejores=mejores, otros=otros, estero=None)


def resumen_app(res, generado):
    """ultimo.json para la tarjeta de la app: pozones de mayor a menor calidad."""
    u = next(m for m in res['medidas'] if m['usada'])
    meta = json.loads((C.CACHE / f"{u['id']}.json").read_text(encoding='utf-8'))
    return dict(version=1, generado=generado, playa='Curiñanco',
                pasada=dict(fecha=u['fecha'], hora_utc=meta['datetime'], id=u['id']),
                fechas_usadas=[m['fecha'] for m in res['medidas'] if m['usada']],
                fechas_descartadas=[dict(fecha=m['fecha'], motivo=m['motivo']) for m in res['medidas'] if not m['usada']],
                calidad='0–100: 40 % marcado en la última pasada, 40 % fechas en que aparece, 20 % persistencia',
                pozones=[dict(rango=c['rango'], km=c['km'], lat=c['lat'], lon=c['lon'], calidad=c['calidad'],
                              clase=c['clase'], estado=c['estado'], fechas_con_canal=c['fechas_con_canal'],
                              fechas_usadas=c['fechas_usadas'], z_ultima=c['z_ultima'],
                              km_desde=c['km_desde'], km_hasta=c['km_hasta'], ancho_m=c['ancho_m'], largo_m=c['largo_m'],
                              poligono=c['poligono']) for c in res['candidatos']],
                archivos=dict(kmz='ultimo.kmz', imagen='ultimo.png', revision='revision.png'))


MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']


def _fecha_corta(iso):
    y, mo, d = iso.split('-')
    return f'{int(d)} {MESES[int(mo) - 1]}'


def guardar_candidatos(res, ruta):
    datos = dict(ultima=res['ultima'],
                 fechas=[dict(id=m['id'], fecha=m['fecha'], usada=bool(m['usada']), motivo=m['motivo'],
                              nubes=round(m['nubes'], 3), espuma=round(m['espuma'], 3)) for m in res['medidas']],
                 candidatos=res['candidatos'])
    ruta.write_text(json.dumps(datos, indent=1, ensure_ascii=False), encoding='utf-8')
