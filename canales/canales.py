"""Canales de retorno en Playa Curiñanco con Sentinel-2.

Uso (desde la raíz del repo; en Windows `python`, en Linux/Mac `python3`):
  python canales/canales.py buscar                 # pasadas recientes de la tesela 18HXB
  python canales/canales.py bajar --n 6            # baja las 6 más recientes (solo la ventana de la playa)
  python canales/canales.py analizar               # candidatos + hoja de revisión + zonas automáticas
  python canales/canales.py salidas zonas/2026-12-03.json   # PNG y KMZ desde un JSON de zonas revisado
  python canales/canales.py todo --n 7             # bajar + analizar + salidas automáticas
"""
import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import config as C  # noqa: E402

if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8')


def cmd_buscar(a):
    from s2 import buscar
    for it in buscar(a.desde, a.hasta, a.dias):
        print(f"{it.datetime.date()}  nubes escena {it.properties.get('eo:cloud_cover', 0):5.1f} %  {it.id}")


def cmd_bajar(a):
    from s2 import bajar, buscar
    items = buscar(a.desde, a.hasta, a.dias)
    items = [it for it in items if it.properties.get('eo:cloud_cover', 100) <= a.nubes_escena][:a.n]
    for it in items:
        bajar(it)
        m = json.loads((C.CACHE / f'{it.id}.json').read_text(encoding='utf-8'))
        print(f"{m['fecha']}  nubes en la ventana {m['nubes_ventana']:.1%}  sin datos {m['sin_datos']:.1%}  {it.id}")


def cmd_analizar(a):
    from analisis import analizar, guardar_candidatos, zonas_desde_candidatos
    from s2 import en_cache
    from salidas import hoja_revision
    ids = en_cache()[:a.n] if a.n else en_cache()
    if not ids:
        sys.exit('No hay pasadas en canales/cache. Corre primero: canales.py bajar')
    res = analizar(ids)
    C.SALIDAS.mkdir(exist_ok=True)
    fecha = next(m['fecha'] for m in res['medidas'] if m['usada'])
    guardar_candidatos(res, C.SALIDAS / f'candidatos_{fecha}.json')
    hoja_revision(res, C.SALIDAS / f'revision_{fecha}.png')
    zonas = zonas_desde_candidatos(res)
    C.ZONAS.mkdir(exist_ok=True)
    ruta = C.ZONAS / f'auto_{fecha}.json'
    ruta.write_text(json.dumps(zonas, indent=1, ensure_ascii=False), encoding='utf-8')
    for m in res['medidas']:
        print(f"{m['fecha']}  {'usada' if m['usada'] else 'fuera: ' + m['motivo']}")
    print(f"\nCandidatos (km desde el inicio de la arena al norte):")
    for c in res['candidatos']:
        print(f"  km {c['km']:4.2f}  {c['clase']:9s}  persistencia {c['persistencia']:+.2f}  "
              f"en {c['fechas_con_canal']}/{c['fechas_usadas']} fechas  {c['lat']:.6f},{c['lon']:.6f}")
    print(f"\nRevisión: {C.SALIDAS / f'revision_{fecha}.png'}\nZonas automáticas: {ruta}")
    return ruta


def cmd_salidas(a):
    from salidas import imagen, kmz
    ruta = Path(a.zonas)
    if not ruta.is_absolute() and not ruta.exists():
        ruta = C.AQUI / a.zonas
    zonas = json.loads(ruta.read_text(encoding='utf-8'))
    C.SALIDAS.mkdir(exist_ok=True)
    base = C.SALIDAS / f"Curinanco_mejores_sectores_{zonas['fecha_imagen']}{a.sufijo}"
    imagen(zonas, base.with_suffix('.png'))
    kmz(zonas, base.with_suffix('.kmz'))
    print(f'{base}.png\n{base}.kmz')


def cmd_todo(a):
    cmd_bajar(a)
    ruta = cmd_analizar(a)
    a.zonas, a.sufijo = str(ruta), '_auto'
    cmd_salidas(a)


def main():
    p = argparse.ArgumentParser(description='Canales de retorno en Playa Curiñanco (Sentinel-2)')
    sub = p.add_subparsers(dest='cmd', required=True)
    for nombre in ('buscar', 'bajar', 'todo'):
        s = sub.add_parser(nombre)
        s.add_argument('--desde'), s.add_argument('--hasta')
        s.add_argument('--dias', type=int, default=70, help='ventana hacia atrás si no das --desde (default 70)')
        if nombre != 'buscar':
            s.add_argument('--n', type=int, default=7, help='cuántas pasadas bajar (default 7)')
            s.add_argument('--nubes-escena', type=float, default=60, help='descarta escenas con más %% de nubes')
    s = sub.add_parser('analizar')
    s.add_argument('--n', type=int, default=0, help='usar solo las n pasadas más recientes de la caché')
    s = sub.add_parser('salidas')
    s.add_argument('zonas', help='JSON de zonas (p. ej. zonas/2026-12-03.json)')
    s.add_argument('--sufijo', default='')
    a = p.parse_args()
    {'buscar': cmd_buscar, 'bajar': cmd_bajar, 'analizar': cmd_analizar, 'salidas': cmd_salidas, 'todo': cmd_todo}[a.cmd](a)


if __name__ == '__main__':
    main()
