"""Canales de retorno en Playa Curiñanco con Sentinel-2.

Uso (desde la raíz del repo; en Windows `python`, en Linux/Mac `python3`):
  python canales/canales.py buscar                 # pasadas recientes de la tesela 18HXB
  python canales/canales.py bajar --n 6            # baja las 6 más recientes (solo la ventana de la playa)
  python canales/canales.py analizar               # candidatos + hoja de revisión + zonas automáticas
  python canales/canales.py salidas zonas/2026-12-03.json   # PNG y KMZ desde un JSON de zonas revisado
  python canales/canales.py todo --n 7             # bajar + analizar + salidas automáticas
  python canales/canales.py todo --n 8 --publicar publicar   # lo que corre el workflow (archivos para la app)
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
    from s2 import bajar, buscar, podar
    items = buscar(a.desde, a.hasta, a.dias)
    items = [it for it in items if it.properties.get('eo:cloud_cover', 100) <= a.nubes_escena][:a.n]
    for it in items:
        bajar(it)
        m = json.loads((C.CACHE / f'{it.id}.json').read_text(encoding='utf-8'))
        print(f"{m['fecha']}  nubes en la ventana {m['nubes_ventana']:.1%}  sin datos {m['sin_datos']:.1%}  {it.id}")
    podar()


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
    print(f"\nPozones de mayor a menor calidad (km desde el inicio de la arena al norte):")
    for c in res['candidatos']:
        print(f"  {c['rango']:2d}. km {c['km']:4.2f}  calidad {c['calidad']:3d}  {c['clase']:9s}  "
              f"en {c['fechas_con_canal']}/{c['fechas_usadas']} fechas  z última {c['z_ultima']:+.1f}  {c['lat']:.6f},{c['lon']:.6f}")
    print(f"\nRevisión: {C.SALIDAS / f'revision_{fecha}.png'}\nZonas automáticas: {ruta}")
    if getattr(a, 'publicar', None):
        publicar(res, zonas, Path(a.publicar))
    return ruta


def publicar(res, zonas, carpeta):
    """Archivos para la app (rama canales-datos): ultimo.json, ultimo.kmz, ultimo.png y revision.png."""
    import shutil
    from datetime import datetime, timezone
    from analisis import resumen_app
    from salidas import imagen, kmz
    carpeta.mkdir(parents=True, exist_ok=True)
    generado = datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace('+00:00', 'Z')
    datos = resumen_app(res, generado)
    (carpeta / 'ultimo.json').write_text(json.dumps(datos, indent=1, ensure_ascii=False), encoding='utf-8')
    imagen(zonas, carpeta / 'ultimo.png')
    kmz(zonas, carpeta / 'ultimo.kmz')
    shutil.copyfile(C.SALIDAS / f"revision_{datos['pasada']['fecha']}.png", carpeta / 'revision.png')
    (carpeta / 'README.md').write_text(
        '# Canales de Curiñanco · datos\n\nRama generada por el workflow `canales.yml` (se reescribe en cada corrida).\n'
        f"Pasada del {datos['pasada']['fecha']}, generado {generado}.\n", encoding='utf-8')
    print(f'Publicado en {carpeta}')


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
    if not a.publicar:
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
        if nombre == 'todo':
            s.add_argument('--publicar', help='carpeta donde dejar ultimo.json/kmz/png para la app (workflow)')
    s = sub.add_parser('analizar')
    s.add_argument('--n', type=int, default=0, help='usar solo las n pasadas más recientes de la caché')
    s.add_argument('--publicar', help='carpeta donde dejar ultimo.json/kmz/png para la app (workflow)')
    s = sub.add_parser('salidas')
    s.add_argument('zonas', help='JSON de zonas (p. ej. zonas/2026-12-03.json)')
    s.add_argument('--sufijo', default='')
    a = p.parse_args()
    {'buscar': cmd_buscar, 'bajar': cmd_bajar, 'analizar': cmd_analizar, 'salidas': cmd_salidas, 'todo': cmd_todo}[a.cmd](a)


if __name__ == '__main__':
    main()
