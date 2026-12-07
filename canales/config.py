"""Constantes del análisis de canales de Playa Curiñanco."""
from pathlib import Path

AQUI = Path(__file__).resolve().parent
CACHE = AQUI / 'cache'          # rasters bajados (no se suben al repo)
SALIDAS = AQUI / 'salidas'      # KMZ, imágenes y hojas de revisión
ZONAS = AQUI / 'zonas'          # zonas revisadas a mano (JSON) → fuente del KMZ

# Catálogo STAC de Earth Search (Element 84): Sentinel-2 L2A en COG público en AWS, sin cuenta.
STAC = 'https://earth-search.aws.element84.com/v1'
COLECCION = 'sentinel-2-l2a'
TESELA = '18HXB'                # cubre toda la playa (la 18GXA la deja a medias)

# Ventana de trabajo (lon/lat) y extremos de la arena, marcados por Rodrigo en Google Maps (6 dic 2026).
BBOX = (-73.418, -39.772, -73.376, -39.710)
NORTE = (-39.720789, -73.403824)   # inicio de la arena junto a Punta Curiñanco
SUR = (-39.761705, -73.390050)     # fin de la arena al sur (rocas, sube la T-350)

PX_M = 10                          # tamaño de píxel de las bandas B02, B03, B04 y B08
MAR_PX = 50                        # franja enderezada: 500 m mar adentro desde la línea de referencia
TIERRA_PX = 15                     # y 150 m hacia tierra
BANDA_PX = 25                      # zona de rompiente medida: 0–250 m desde la orilla de cada fecha

# Selección de fechas
NUBES_MAX = 0.05                   # fracción de nubes (SCL 3, 8, 9, 10) permitida en la franja de análisis
ESPUMA_SATURADA = 0.75             # espuma media en 0–250 m: sobre esto el mar rompe en todo y no se ven canales

# Clasificación de candidatos (z = puntaje de canal normalizado dentro de cada fecha)
Z_PRESENTE = 0.5                   # cuenta como "hay canal" en esa fecha
Z_ACTIVO = 1.0                     # "activo" en la fecha más reciente
FRAC_CONSTANTE = 0.75              # presente en al menos este porcentaje de las fechas usadas
Z_SOLO_ACTIVO = 1.5                # un canal que no se repite entra solo si hoy está muy marcado
P_MEJOR = 0.5                      # persistencia mínima (z medio entre fechas) para ser de los mejores

# Calidad 0–100 de cada pozón (para ordenarlos de mejor a peor):
#   40 % qué tan marcado está en la última pasada (z / Z_HOY_MAX, tope 1)
#   40 % en cuántas de las fechas usadas aparece (fracción con z > Z_PRESENTE)
#   20 % persistencia (z medio entre fechas / P_MAX, tope 1)
PESO_HOY, PESO_PRESENCIA, PESO_PERSISTENCIA = 0.4, 0.4, 0.2
Z_HOY_MAX = 2.5
P_MAX = 1.2
CALIDAD_ESTRELLA = 60              # los 3 primeros con al menos esta calidad van como ★ en el KMZ

# Área estimada de cada pozón (px de 10 m)
ANCHO_MIN_PX, ANCHO_MAX_PX = 3, 10  # a lo largo de la playa: mín. 30 m, hasta ±100 m del centro
ANCHO_FRAC_PICO = 0.6              # el pozón llega hasta donde el puntaje cae al 60 % del pico
LARGO_MIN_PX, LARGO_MAX_PX = 6, 40  # mar adentro (hasta la línea de rompiente): 60–400 m

SCL_NUBES = (3, 8, 9, 10)          # sombra de nube, nube media, nube alta, cirro
