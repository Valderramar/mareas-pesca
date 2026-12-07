"""Imagen anotada (PNG) y KMZ para Google Earth a partir de un JSON de zonas (zonas/*.json)."""
import json
import math
import zipfile
import xml.etree.ElementTree as ET
from io import BytesIO
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont
from rasterio.transform import Affine
from rasterio.warp import transform as rtransform

import config as C
from analisis import MESES, color_verdadero, km_desde_norte, linea_referencia, ll2px, px2ll, dist_m
from s2 import cargar

ORO, NARANJA, VERDE, CELESTE = (255, 196, 0), (255, 140, 40), (80, 225, 120), (90, 210, 255)
ESCALA = 3


def fuente(negrita, tam):
    nombres = ['DejaVuSans-Bold.ttf', 'arialbd.ttf', 'Arial Bold.ttf'] if negrita else ['DejaVuSans.ttf', 'arial.ttf', 'Arial.ttf']
    carpetas = ['/usr/share/fonts/truetype/dejavu', 'C:/Windows/Fonts', '/Library/Fonts', '/System/Library/Fonts/Supplemental']
    for c in carpetas:
        for n in nombres:
            p = Path(c) / n
            if p.exists():
                return ImageFont.truetype(str(p), tam)
    try:
        return ImageFont.truetype(nombres[0], tam)
    except OSError:
        return ImageFont.load_default(size=tam)


def fecha_larga(iso):
    y, m, d = iso.split('-')
    return f'{int(d)} {MESES[int(m) - 1]} {y}'


def km_txt(km):
    return f'{km:.1f}'.replace('.', ',')


# ---------------------------------------------------------------- dibujo
class Lienzo:
    def __init__(self, img, c0, f0):
        self.img = img.convert('RGBA')
        self.ov = Image.new('RGBA', self.img.size, (0, 0, 0, 0))
        self.d = ImageDraw.Draw(self.ov)
        self.c0, self.f0 = c0, f0

    def P(self, col, fila):
        return ((col - self.c0) * ESCALA, (fila - self.f0) * ESCALA)

    def anillo(self, xy, r, col, w=5):
        x, y = xy
        self.d.ellipse([x - r - 3, y - r - 3, x + r + 3, y + r + 3], outline=(0, 0, 0, 220), width=3)
        self.d.ellipse([x - r, y - r, x + r, y + r], outline=col + (255,), width=w)

    def poligono(self, pts_px, col, w=4):
        """Área estimada: relleno translúcido y borde. Devuelve el punto (borde mar adentro, centro) para la etiqueta."""
        pts = [self.P(c, f) for c, f in pts_px]
        self.d.polygon(pts, fill=col + (70,))
        self.d.line(pts + [pts[0]], fill=(0, 0, 0, 200), width=w + 3, joint='curve')
        self.d.line(pts + [pts[0]], fill=col + (255,), width=w, joint='curve')
        xs, ys = [p[0] for p in pts], [p[1] for p in pts]
        return min(xs) - 6, (min(ys) + max(ys)) / 2

    def estrella(self, cx, cy, r, col=(0, 0, 0)):
        pts = [(cx + (r if i % 2 == 0 else r * 0.45) * math.cos(-math.pi / 2 + i * math.pi / 5),
                cy + (r if i % 2 == 0 else r * 0.45) * math.sin(-math.pi / 2 + i * math.pi / 5)) for i in range(10)]
        self.d.polygon(pts, fill=col + (255,))

    def etiqueta(self, xy, texto, col, tam=24, ancla='rm', estrella=False):
        f = fuente(True, tam)
        x, y = xy
        bb = self.d.textbbox(xy, texto, font=f, anchor=ancla)
        extra = int(tam * 0.95) if estrella else 0
        if estrella and ancla[0] == 'r':
            bb = (bb[0] - extra, bb[1], bb[2], bb[3])
        elif estrella:
            bb = (bb[0], bb[1], bb[2] + extra, bb[3])
            x += extra
            xy = (x, y)
            bb = self.d.textbbox(xy, texto, font=f, anchor=ancla)
            bb = (bb[0] - extra, bb[1], bb[2], bb[3])
        self.d.rounded_rectangle([bb[0] - 8, bb[1] - 5, bb[2] + 8, bb[3] + 5], 9, fill=col + (255,),
                                 outline=(0, 0, 0, 255), width=2)
        if estrella:
            self.estrella(bb[0] + extra / 2 - 1, (bb[1] + bb[3]) / 2, tam * 0.42)
        self.d.text(xy, texto, font=f, fill=(0, 0, 0, 255), anchor=ancla)
        return bb

    def final(self):
        return Image.alpha_composite(self.img, self.ov).convert('RGB')


def imagen(zonas, ruta_png):
    b, meta = cargar(zonas['item'])
    ref = linea_referencia(b, meta)
    filas = sorted(ref)
    c0 = max(0, int(min(ref.values())) - 160)   # margen de mar a la izquierda para la leyenda
    c1 = int(max(ref.values())) + 40
    f0, f1 = filas[0] - 15, filas[-1] + 18
    tc = Image.fromarray(color_verdadero(b)[f0:f1, c0:c1])
    tc = tc.resize((tc.width * ESCALA, tc.height * ESCALA), Image.LANCZOS)
    L = Lienzo(tc, c0, f0)
    W, H = tc.size
    px = lambda ll: ll2px(meta, ll[0], ll[1])

    for z in zonas['mejores']:
        if z.get('desde'):
            ca, fa = px((z['desde']['lat'], z['desde']['lon']))
            cb, fb = px((z['hasta']['lat'], z['hasta']['lon']))
            (xa, ya), (xb, yb) = L.P(ca - 6, fa), L.P(cb - 6, fb)
            caja = [min(xa, xb) - 34, min(ya, yb) - 12, max(xa, xb) + 24, max(ya, yb) + 12]
            L.d.rounded_rectangle(caja, 26, outline=(0, 0, 0, 220), width=9)
            L.d.rounded_rectangle(caja, 26, outline=ORO + (255,), width=5)
            x, y = caja[0], (ya + yb) / 2
            txt = f"{z['orden']}  km {z['etiqueta']}"
        elif z.get('poligono'):
            x, y = L.poligono([px(ll) for ll in z['poligono']], ORO)
            txt = f"{z['orden']}  km {km_txt(z['km'])}"
        else:
            c, f = px((z['lat'], z['lon']))
            x, y = L.P(c - 5.5, f)
            L.anillo((x, y), 30, ORO)
            x -= 30
            txt = f"{z['orden']}  km {km_txt(z['km'])}"
        L.etiqueta((x - 10, y), txt, ORO, 26, estrella=True)
    for z in zonas['otros']:
        txt = (f"{z['orden']}  " if z.get('orden') else '') + f"km {km_txt(z['km'])}"
        if z.get('poligono'):
            x, y = L.poligono([px(ll) for ll in z['poligono']], NARANJA, w=3)
            L.etiqueta((x - 8, y), txt, NARANJA, 21)
            continue
        c, f = px((z['lat'], z['lon']))
        x, y = L.P(c - 4.5, f)
        L.anillo((x, y), 20, NARANJA, 4)
        L.etiqueta((x - 28, y), txt, NARANJA, 21)
    for ll, nom, dy in [(C.NORTE, 'Rincón N', 8), (C.SUR, 'Rincón S', 14)]:
        x, y = L.P(*px(ll))
        L.anillo((x, y), 22, VERDE, 4)
        L.etiqueta((x - 30, y + dy), nom, VERDE, 21)
    if zonas.get('estero'):
        e = zonas['estero']
        x, y = L.P(*px((e['lat'], e['lon'])))
        L.anillo((x, y), 16, CELESTE, 4)
        L.etiqueta((x - 24, y + 6), e.get('etiqueta', 'Estero'), CELESTE, 19)
    for k, f, ll in marcas_km(meta, ref):
        x, y = L.P(ref[f] + 9, f)
        L.d.line([(x - 12, y), (x + 4, y)], fill=(255, 255, 255, 230), width=3)
        if abs(k - round(k)) < 1e-6:
            L.d.text((x + 8, y), f'{int(k)} km', font=fuente(True, 20), fill=(255, 255, 255, 255), anchor='lm',
                     stroke_width=3, stroke_fill=(0, 0, 0, 255))
    # título
    d = L.d
    d.rectangle([W - 400, 0, W - 1, 142], fill=(255, 255, 255, 240), outline=(0, 0, 0, 255), width=3)
    d.text((W - 385, 12), 'Playa Curiñanco', font=fuente(True, 32), fill=(10, 10, 10, 255))
    d.text((W - 385, 56), f"Sentinel-2 · {fecha_larga(zonas['fecha_imagen'])} (10 m)", font=fuente(False, 22), fill=(40, 40, 40, 255))
    n = len(zonas.get('fechas_comparadas', []))
    d.text((W - 385, 88), f'Canales comparados en {n} fechas', font=fuente(False, 20), fill=(70, 70, 70, 255))
    d.text((W - 385, 110), 'para ver cuáles se repiten', font=fuente(False, 20), fill=(70, 70, 70, 255))
    # leyenda (mar abierto, a media altura)
    filas_ley = [(ORO, f"{z['orden']}  km {z.get('etiqueta') or km_txt(z['km'])}", z.get('leyenda', ''), True)
                 for z in zonas['mejores']]
    por_calidad = any(z.get('calidad') is not None for z in zonas['otros'])
    hay_areas = any(z.get('poligono') for z in zonas['mejores'] + zonas['otros'])
    filas_ley += [(NARANJA, 'Otros', ('Numerados por calidad' if por_calidad else 'Canales intermitentes'), False),
                  (VERDE, 'Rincones', 'Arena + roca', False)]
    alto = 16 + 46 + 60 * len(filas_ley) + 56
    lx0, ly0, lx1 = 12, int(H * 0.47), 412
    d.rounded_rectangle([lx0, ly0, lx1, ly0 + alto], 22, fill=(255, 255, 255, 242), outline=(0, 0, 0, 255), width=3)
    y = ly0 + 16
    d.text((lx0 + 18, y), 'Mejores sectores', font=fuente(True, 28), fill=(10, 10, 10, 255))
    y += 46
    for col, t, desc, est in filas_ley:
        f = fuente(True, 21)
        xt = lx0 + 18 + (22 if est else 0)
        bb = d.textbbox((xt, y), t, font=f)
        d.rounded_rectangle([bb[0] - 6 - (22 if est else 0), bb[1] - 4, bb[2] + 6, bb[3] + 4], 8, fill=col + (255,),
                            outline=(0, 0, 0, 255), width=2)
        if est:
            L.estrella(bb[0] - 12, (bb[1] + bb[3]) / 2, 9)
        d.text((xt, y), t, font=f, fill=(0, 0, 0, 255))
        d.text((lx0 + 18, y + 30), desc, font=fuente(False, 20), fill=(30, 30, 30, 255))
        y += 60
    nota = ('Área = tramo del canal, desde la orilla\nhasta la rompiente (estimada, 10 m).' if hay_areas
            else 'Canal = agua oscura sin rompiente\nentre la espuma, pegada a la orilla.')
    d.multiline_text((lx0 + 18, y + 2), nota,
                     font=fuente(False, 18), fill=(100, 100, 100, 255), spacing=3)
    out = L.final()
    out.save(ruta_png)
    return out


def marcas_km(meta, ref, cada=0.5):
    """(km, fila, (lat, lon)) cada `cada` km a lo largo de la línea de referencia desde el extremo norte."""
    marcas, acum, ant, sig = [], 0.0, None, cada
    fn = ll2px(meta, *C.NORTE)[1]
    for f in sorted(ref):
        if f < fn:
            continue
        ll = px2ll(meta, ref[f], f + 0.5)
        if ant is not None:
            acum += dist_m(ant, ll)
        ant = ll
        if acum / 1000 >= sig:
            marcas.append((round(sig, 1), f, ll))
            sig += cada
    return marcas


# ---------------------------------------------------------------- KMZ
def _icono(col, tipo='punto'):
    im = Image.new('RGBA', (64, 64), (0, 0, 0, 0))
    q = ImageDraw.Draw(im)
    q.ellipse([4, 4, 60, 60], fill=(0, 0, 0, 255))
    q.ellipse([9, 9, 55, 55], fill=col + (255,))
    if tipo == 'estrella':
        pts = [(32 + (18 if i % 2 == 0 else 8) * math.cos(-math.pi / 2 + i * math.pi / 5),
                32 + (18 if i % 2 == 0 else 8) * math.sin(-math.pi / 2 + i * math.pi / 5)) for i in range(10)]
        q.polygon(pts, fill=(255, 255, 255, 255))
    else:
        q.ellipse([24, 24, 40, 40], fill=(255, 255, 255, 255))
    buf = BytesIO()
    im.save(buf, 'PNG')
    return buf.getvalue()


def kmz(zonas, ruta_kmz):
    b, meta = cargar(zonas['item'])
    ref = linea_referencia(b, meta)
    fecha = fecha_larga(zonas['fecha_imagen'])
    comp = ', '.join(fecha_larga(f) for f in zonas.get('fechas_comparadas', []))
    tc = Image.fromarray(color_verdadero(b))
    tc = tc.resize((tc.width * ESCALA, tc.height * ESCALA), Image.LANCZOS)
    buf = BytesIO()
    tc.save(buf, 'JPEG', quality=90)
    h, w = b['red'].shape
    T = Affine(*meta['transform'])
    xs, ys = zip(*[T * c for c in [(0, h), (w, h), (w, 0), (0, 0)]])     # inf-izq, inf-der, sup-der, sup-izq
    lons, lats = rtransform(meta['crs'], 'EPSG:4326', list(xs), list(ys))
    quad = ' '.join(f'{lo:.6f},{la:.6f},0' for lo, la in zip(lons, lats))

    fmt = lambda la, lo: f'{lo:.6f},{la:.6f},0'
    consejo = ('Lanza al borde entre la espuma y el agua oscura del canal; la corvina recorre esos bordes. '
               'Mejor con marea llenante y al atardecer o de noche. No entres al agua en el canal: es corriente de retorno.')
    nota = (f'Detectado en Sentinel-2 (10 m) del {fecha}, comparado con {comp}. Ubicación ±30–50 m. '
            'Los canales se mueven con cada temporal: confírmalo en terreno.')

    def pm(nombre, estilo, la, lo, desc, poligono=None):
        geo = f'<Point><coordinates>{fmt(la, lo)}</coordinates></Point>'
        if poligono:
            anillo = ' '.join(fmt(a, b) for a, b in poligono)
            geo = (f'<MultiGeometry>{geo}<Polygon><tessellate>1</tessellate><outerBoundaryIs><LinearRing>'
                   f'<coordinates>{anillo}</coordinates></LinearRing></outerBoundaryIs></Polygon></MultiGeometry>')
        return (f'<Placemark><name>{nombre}</name><styleUrl>#{estilo}</styleUrl>'
                f'<description><![CDATA[{desc}]]></description>{geo}</Placemark>')

    cal = lambda z: f" · calidad {z['calidad']}" if z.get('calidad') is not None else ''
    mejores = ''.join(pm(f"★{z['orden']} {z['nombre']}{cal(z)}", 'top', z['lat'], z['lon'],
                         f"<b>{z['nombre']}</b><br/>{z['por_que']}<br/>A ~{km_txt(z['km'])} km del extremo norte."
                         f"<br/><br/>{consejo}<br/><br/><i>{nota}</i>", z.get('poligono')) for z in zonas['mejores'])
    otros = ''.join(pm((f"{z['orden']} · " if z.get('orden') else '') + z['nombre'] + cal(z), 'canal', z['lat'], z['lon'],
                       f"<b>{z['nombre']}</b><br/>{z['por_que']}<br/>A ~{km_txt(z['km'])} km del extremo norte."
                       f"<br/><br/><i>{nota}</i>", z.get('poligono')) for z in zonas['otros'])
    est = (pm('Rincón Norte', 'rincon', *C.NORTE, 'Inicio de la arena junto a Punta Curiñanco. '
              'Arena + roca con roqueríos al frente. Usa líder grueso.')
           + pm('Rincón Sur', 'rincon', *C.SUR, 'Fin de la arena al sur. Arena + roca, por explorar.'))
    if zonas.get('estero'):
        e = zonas['estero']
        est += pm(e['nombre'], 'estero', e['lat'], e['lon'], e['nota'])
    kms = ''.join(f'<Placemark><name>{km_txt(k)} km</name><styleUrl>#km</styleUrl>'
                  f'<Point><coordinates>{fmt(*ll)}</coordinates></Point></Placemark>' for k, f, ll in marcas_km(meta, ref))
    kml = f'''<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2" xmlns:gx="http://www.google.com/kml/ext/2.2">
<Document>
  <name>Curiñanco – mejores sectores (Sentinel-2 {fecha})</name>
  <open>1</open>
  <description><![CDATA[Canales de retorno en toda la playa con la pasada Sentinel-2 del {fecha},
  comparada con {comp} para ver cuáles se repiten. ★ = mejores (activos y constantes).]]></description>
  <Style id="top"><IconStyle><scale>1.3</scale><Icon><href>files/top.png</href></Icon></IconStyle><LabelStyle><color>ff00c4ff</color></LabelStyle>
    <LineStyle><color>ff00c4ff</color><width>3</width></LineStyle><PolyStyle><color>5500c4ff</color></PolyStyle></Style>
  <Style id="canal"><IconStyle><scale>1.0</scale><Icon><href>files/canal.png</href></Icon></IconStyle><LabelStyle><color>ff288cff</color><scale>0.9</scale></LabelStyle>
    <LineStyle><color>ff288cff</color><width>2</width></LineStyle><PolyStyle><color>45288cff</color></PolyStyle></Style>
  <Style id="rincon"><IconStyle><scale>1.0</scale><Icon><href>files/rincon.png</href></Icon></IconStyle><LabelStyle><color>ff78e150</color><scale>0.9</scale></LabelStyle></Style>
  <Style id="estero"><IconStyle><scale>0.9</scale><Icon><href>files/estero.png</href></Icon></IconStyle><LabelStyle><color>ffffd25a</color><scale>0.8</scale></LabelStyle></Style>
  <Style id="km"><IconStyle><scale>0.6</scale><Icon><href>files/km.png</href></Icon></IconStyle><LabelStyle><scale>0.7</scale></LabelStyle></Style>
  <Folder><name>★ Mejores sectores</name><open>1</open>{mejores}</Folder>
  <Folder><name>Otros canales</name><open>1</open>{otros}</Folder>
  <Folder><name>Rincones y estero</name><open>1</open>{est}</Folder>
  <Folder><name>Kilómetros desde el norte</name><open>0</open>{kms}</Folder>
  <GroundOverlay>
    <name>Imagen Sentinel-2 {fecha}</name>
    <visibility>0</visibility>
    <description><![CDATA[Pasada del {fecha}. Actívala para ver la espuma y los canales.]]></description>
    <Icon><href>files/sentinel2.jpg</href></Icon>
    <gx:LatLonQuad><coordinates>{quad}</coordinates></gx:LatLonQuad>
  </GroundOverlay>
</Document>
</kml>'''
    ET.fromstring(kml.encode('utf-8'))          # tiene que ser XML válido
    km_icono = Image.new('RGBA', (32, 32), (0, 0, 0, 0))
    ImageDraw.Draw(km_icono).ellipse([10, 10, 22, 22], fill=(255, 255, 255, 255), outline=(0, 0, 0, 255), width=2)
    kb = BytesIO()
    km_icono.save(kb, 'PNG')
    with zipfile.ZipFile(ruta_kmz, 'w', zipfile.ZIP_DEFLATED) as z:
        z.writestr('doc.kml', kml.encode('utf-8'))   # doc.kml primero, en la raíz
        z.writestr('files/top.png', _icono(ORO, 'estrella'))
        z.writestr('files/canal.png', _icono(NARANJA))
        z.writestr('files/rincon.png', _icono(VERDE))
        z.writestr('files/estero.png', _icono(CELESTE))
        z.writestr('files/km.png', kb.getvalue())
        z.writestr('files/sentinel2.jpg', buf.getvalue())
    return ruta_kmz


# ---------------------------------------------------------------- hoja de revisión
def hoja_revision(res, ruta_png):
    """Franjas enderezadas de todas las fechas lado a lado, con los candidatos marcados (para revisar a ojo)."""
    from analisis import enderezar
    filas, ref = res['filas'], res['ref']
    tiles = []
    for m in res['medidas']:
        x = color_verdadero({'red': m['franja'][..., 0], 'green': m['franja'][..., 1], 'blue': m['franja'][..., 2]})
        tiles.append((Image.fromarray(x).resize((x.shape[1] * ESCALA, x.shape[0] * ESCALA), Image.NEAREST), m))
    w, h = tiles[0][0].size
    hoja = Image.new('RGB', ((w + 8) * len(tiles) + 70, h + 64), (20, 20, 20))
    d = ImageDraw.Draw(hoja)
    for i, (t, m) in enumerate(tiles):
        x0 = 70 + i * (w + 8)
        hoja.paste(t, (x0, 60))
        d.text((x0 + 4, 6), fecha_larga(m['fecha'])[:-5], font=fuente(True, 17), fill=(255, 255, 255))
        d.text((x0 + 4, 30), 'usada' if m['usada'] else m['motivo'][:22], font=fuente(False, 13),
               fill=(140, 230, 140) if m['usada'] else (255, 140, 140))
    meta = res['meta']
    for k, f, ll in marcas_km(meta, ref):
        y = 60 + (f - filas[0]) * ESCALA
        d.line([(0, y), (62, y)], fill=(255, 255, 0))
        d.text((2, y + 2), f'{km_txt(k)} km', font=fuente(False, 13), fill=(255, 255, 0))
    colores = {'mejor': ORO, 'constante': (255, 120, 255), 'activo': NARANJA}
    i_ult = next(i for i, m in enumerate(res['medidas']) if m['usada'])
    for c in res['candidatos']:
        if c.get('fila_desde') is not None:
            x0 = 70 + i_ult * (w + 8)
            ya = 60 + (c['fila_desde'] - filas[0]) * ESCALA
            yb = 60 + (c['fila_hasta'] + 1 - filas[0]) * ESCALA
            xa = x0 + (C.MAR_PX - c['largo_m'] / C.PX_M) * ESCALA
            d.rectangle([xa, ya, x0 + C.MAR_PX * ESCALA, yb], outline=colores[c['clase']], width=2)
        y = 60 + (c['fila'] - filas[0]) * ESCALA + 1
        d.line([(66, y), (hoja.width, y)], fill=colores[c['clase']], width=1)
        d.text((hoja.width - 4, y - 14), f"{km_txt(c['km'])} {c['clase']}", font=fuente(True, 12),
               fill=colores[c['clase']], anchor='ra')
    hoja.save(ruta_png)
    return ruta_png
