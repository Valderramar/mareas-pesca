"""Buscar y bajar recortes de Sentinel-2 L2A sobre Curiñanco (solo la ventana, con lecturas por rango de los COG)."""
import json
import os
from datetime import date, timedelta

import numpy as np

from config import BBOX, CACHE, COLECCION, SCL_NUBES, STAC, TESELA

BANDAS = {'red': 'B04', 'green': 'B03', 'blue': 'B02', 'nir': 'B08', 'scl': 'SCL'}


def _gdal_env():
    """Opciones de GDAL para leer COG por HTTP. Respeta CURL_CA_BUNDLE si está definido (proxy con CA propia)."""
    opts = dict(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR', GDAL_HTTP_MAX_RETRY='3', GDAL_HTTP_RETRY_DELAY='2',
                CPL_VSIL_CURL_ALLOWED_EXTENSIONS='.tif')
    ca = os.environ.get('CURL_CA_BUNDLE')
    if ca:
        opts.update(CURL_CA_BUNDLE=ca, GDAL_CURL_CA_BUNDLE=ca)
    return opts


def buscar(desde=None, hasta=None, dias=70):
    """Pasadas de la tesela 18HXB entre dos fechas (por defecto los últimos `dias`), una por día, la más reciente primero."""
    from pystac_client import Client
    hasta = hasta or date.today().isoformat()
    desde = desde or (date.fromisoformat(hasta) - timedelta(days=dias)).isoformat()
    cat = Client.open(STAC)
    items = cat.search(collections=[COLECCION], bbox=list(BBOX), datetime=f'{desde}/{hasta}T23:59:59Z').items()
    por_dia = {}
    for it in items:
        if f'_{TESELA}_' not in it.id:
            continue
        dia = it.datetime.date().isoformat()
        # si hay reprocesos (_0, _1) se queda con el último
        if dia not in por_dia or it.id > por_dia[dia].id:
            por_dia[dia] = it
    return [por_dia[d] for d in sorted(por_dia, reverse=True)]


def ruta(item_id):
    return CACHE / f'{item_id}.npz', CACHE / f'{item_id}.json'


def bajar(item, forzar=False):
    """Recorta las bandas a BBOX y las guarda en cache/<id>.npz (+ .json con CRS y transformación)."""
    import rasterio
    from rasterio.warp import transform_bounds
    from rasterio.windows import from_bounds

    npz, meta_p = ruta(item.id)
    if npz.exists() and meta_p.exists() and not forzar:
        return npz
    CACHE.mkdir(parents=True, exist_ok=True)
    out, meta = {}, None
    with rasterio.Env(**_gdal_env()):
        for clave, nombre in BANDAS.items():
            asset = item.assets.get(clave) or item.assets.get(nombre)
            with rasterio.open(asset.href) as src:
                b = transform_bounds('EPSG:4326', src.crs, *BBOX, densify_pts=21)
                win = from_bounds(*b, transform=src.transform).round_offsets().round_lengths()
                arr = src.read(1, window=win, boundless=True, fill_value=0)
                if clave != 'scl':
                    meta = dict(crs=str(src.crs), transform=list(src.window_transform(win))[:6], shape=list(arr.shape))
                out[clave] = arr
    h, w = meta['shape']
    out['scl'] = np.kron(out['scl'], np.ones((2, 2), out['scl'].dtype))[:h, :w]   # SCL viene a 20 m
    np.savez_compressed(npz, **out)
    meta.update(id=item.id, fecha=item.datetime.date().isoformat(), datetime=item.datetime.isoformat(),
                nubes_escena=item.properties.get('eo:cloud_cover'),
                sin_datos=float((out['red'] == 0).mean()),
                nubes_ventana=float(np.isin(out['scl'], SCL_NUBES).mean()))
    meta_p.write_text(json.dumps(meta, indent=1), encoding='utf-8')
    return npz


def cargar(item_id):
    npz, meta_p = ruta(item_id)
    d = np.load(npz)
    bandas = {k: d[k].astype(np.float32) for k in ('red', 'green', 'blue', 'nir')}
    bandas['scl'] = d['scl']
    return bandas, json.loads(meta_p.read_text(encoding='utf-8'))


def podar(conservar=20):
    """Deja en la caché solo las `conservar` pasadas más recientes (el workflow la arrastra entre corridas)."""
    ids = en_cache()
    for viejo in ids[conservar:]:
        for p in ruta(viejo):
            p.unlink(missing_ok=True)
    return ids[conservar:]


def en_cache():
    """ids bajados, del más reciente al más antiguo."""
    metas = [json.loads(p.read_text(encoding='utf-8')) for p in CACHE.glob('*.json') if p.stem.startswith('S2')]
    return [m['id'] for m in sorted(metas, key=lambda m: m['datetime'], reverse=True)]
