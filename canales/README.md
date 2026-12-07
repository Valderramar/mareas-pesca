# Canales de retorno · Playa Curiñanco

Dónde están los **canales de retorno** (pozones) de Playa Curiñanco según las pasadas recientes de **Sentinel-2**,
para buscar corvina de orilla. Genera un **KMZ** para Google Earth y una imagen anotada de toda la playa.

- **KMZ vigente:** [`salidas/Curinanco_mejores_sectores_2026-12-03.kmz`](salidas/Curinanco_mejores_sectores_2026-12-03.kmz)
  (en el teléfono, desde Pages: `https://valderramar.github.io/mareas-pesca/canales/salidas/Curinanco_mejores_sectores_2026-12-03.kmz`).
- **Imagen:** [`salidas/Curinanco_mejores_sectores_2026-12-03.png`](salidas/Curinanco_mejores_sectores_2026-12-03.png)

## En la app: tarjeta "Pozones de Curiñanco" y botón "Nueva pasada"

Con Curiñanco elegido, la app muestra los pozones **de mayor a menor calidad** (0–100), con su km, si estaba marcado en la
última pasada, en cuántas fechas aparece, un enlace al mapa y los archivos (KMZ, imagen y hoja de revisión).

- **Nueva pasada** lanza el workflow `.github/workflows/canales.yml` en GitHub (gratis, 2–4 min). Corre
  `canales.py todo --n 8 --dias 90 --publicar publicar` y deja `ultimo.json`, `ultimo.kmz`, `ultimo.png` y `revision.png`
  en la rama **`canales-datos`**, que se reescribe entera en cada corrida (no engorda `main`). La tarjeta sigue la corrida
  y recarga el ranking al terminar; si cierras la app, retoma al abrirla.
- El botón necesita un **token fine-grained** de GitHub: *Only select repositories → mareas-pesca*, permiso
  *Actions: Read and write*, nada más. Se pega una vez en la tarjeta ("Token de GitHub para el botón") y queda solo en el
  navegador (`localStorage`, clave `mareas.canales.v1`). Solo puede lanzar y leer corridas de este repo.
- También se puede lanzar desde GitHub: *Actions → Canales Curiñanco → Run workflow*. El resumen de la corrida muestra la tabla.
- La app lee el ranking con la API de contenidos de GitHub (sin token) y, si falla, desde `raw.githubusercontent.com`.

**Área estimada de cada pozón** (`area_pozon()` en `analisis.py`): un polígono que va desde la orilla hasta la línea de
rompiente de la última pasada, a lo largo del tramo de playa donde el canal sigue claro (el puntaje combinado, mitad
última pasada y mitad persistencia, se mantiene sobre el 60 % del pico; mínimo 30 m, máximo ±100 m del centro). El ancho
de la rompiente se toma de los vecinos (mediana de ±100 m), porque en el canal mismo no rompe. Sale en `ultimo.json`
(`poligono`, `km_desde`, `km_hasta`, `ancho_m`, `largo_m`), dibujado en el KMZ y la imagen, y en la tarjeta de la app.
Con píxeles de 10 m es una estimación: sirve para saber qué tramo recorrer, no para medir el canal.

**Calidad 0–100** (`calidad()` en `analisis.py`, pesos en `config.py`): 40 % qué tan marcado está en la última pasada
(z / 2,5, tope 1), 40 % fracción de fechas en que aparece (z > 0,5) y 20 % persistencia (z medio / 1,2, tope 1).
Con la pasada del 3 dic: km 3,9 → 90, km 2,2 → 83, km 0,9 → 67, km 4,3 → 67, km 2,9 → 59…

## Resultado revisado a mano (pasada del 3 dic 2026, comparada con 28 nov, 13 nov, 8 nov y 24 oct)

Kilómetros a lo largo de la playa desde el inicio de la arena junto a Punta Curiñanco (la playa mide ~4,7 km).

| | Sector | Por qué |
|---|---|---|
| ★1 | **km 2,2** | Canal en las 5 fechas y activo el 3 dic. El más constante. |
| ★2 | **km 3,8** (sur) | Canal en las 5 fechas, activo el 3 dic, entre dos bancos. ~230 m al norte de la laguna del estero. |
| ★3 | **km 1,2–1,4** | Canal en 4 de 5 fechas; se corre dentro de ese tramo. |
| | km 0,9 y 2,9 | Activos el 3 dic, pero intermitentes. |
| | km 3,4 y 4,6 | Se repiten (4 de 5), pero el 3 dic se veían poco. |
| | Rincón Norte / Sur | Arena + roca en los extremos. |
| | Laguna del estero (km 4,0) | Cerrada por la arena en todas las fechas; si se abre al mar, revisar la boca. |

Ubicación ±30–50 m. Los canales se mueven con cada temporal: hay que confirmarlos en terreno
(agua oscura sin rompiente entre la espuma, pegada a la orilla).

## Actualizar con pasadas nuevas

Sentinel-2 pasa cada 2–5 días (hora local ~11:55). Desde la raíz del repo, en Windows:

```
pip install -r canales/requirements.txt
python canales/canales.py buscar                  # lista las pasadas recientes y sus nubes
python canales/canales.py todo --n 7              # baja las 7 más recientes, analiza y genera salidas automáticas
```

`todo` deja en `canales/salidas/`:
- `revision_<fecha>.png`: las franjas de cada fecha lado a lado con los candidatos marcados. **Mírala antes de confiar en
  el resultado** (en especial que la fecha más reciente no tenga nubes sobre la playa).
- `candidatos_<fecha>.json`: cada candidato con su puntaje por fecha.
- `Curinanco_mejores_sectores_<fecha>_auto.{png,kmz}`: salidas desde `zonas/auto_<fecha>.json`.

Para una versión revisada, copia `zonas/auto_<fecha>.json` a `zonas/<fecha>.json`, ajusta nombres, textos y cuáles van
como mejores (puedes juntar dos canales vecinos en un rango con `desde`/`hasta`, como el ★3), y genera:

```
python canales/canales.py salidas zonas/<fecha>.json
```

## Cómo funciona

1. **Datos.** Sentinel-2 L2A del catálogo público Earth Search (AWS, sin cuenta), tesela `18HXB`. Solo se leen por rango
   las bandas B02, B03, B04, B08 (10 m) y SCL (20 m) de la ventana de la playa (~1,5 MB por fecha), en `canales/cache/` (no se sube al repo).
2. **Línea de referencia.** En la fecha más reciente se busca, fila por fila (10 m), el borde mar–arena entre los dos
   extremos de la playa y se ajusta un polinomio robusto (descarta saltos por el estero o arena en suspensión).
3. **Enderezar.** Cada fecha se recorta en una franja de 500 m mar adentro y 150 m hacia tierra alineada a esa línea.
   La orilla de cada fecha se vuelve a buscar dentro de la franja (la marea la corre).
4. **Puntaje de canal.** Espuma = qué tan blanco es el píxel (mínimo de R, G, B). Se promedia la espuma en los primeros
   250 m desde la orilla; poca espuma = canal. Se normaliza dentro de cada fecha (z), porque el tamaño del mar cambia.
5. **Fechas que no sirven.** Con nubes al lado de la rompiente (> 5 % en tierra o mar afuera; el SCL marca la espuma como
   nube, por eso no se mide encima) o con el mar tan grande que rompe en todo (espuma media > 75 %).
6. **Candidatos.** Picos del puntaje medio entre fechas (persistencia) y de la fecha más reciente. Clases:
   *mejor* = activo en la última fecha (z ≥ 1), presente en ≥ 75 % de las fechas y persistencia ≥ 0,5;
   *constante* = presente en ≥ 75 % de las fechas; *activo* = muy marcado en la última (z ≥ 1,5).
   Umbrales en `config.py`.

## Archivos

| Archivo | Qué hace |
|---|---|
| `canales.py` | Línea de comandos: `buscar`, `bajar`, `analizar`, `salidas`, `todo` |
| `config.py` | Ventana, extremos de la arena, umbrales |
| `s2.py` | Búsqueda STAC y descarga por rango de los COG |
| `analisis.py` | Línea de referencia, franjas, puntajes, candidatos y zonas automáticas |
| `salidas.py` | Imagen anotada, KMZ (con la imagen satelital como capa) y hoja de revisión |
| `zonas/2026-12-03.json` | Zonas revisadas del 3 dic 2026 (fuente del KMZ vigente) |
| `zonas/auto_*.json` | Zonas automáticas sin revisar (todos los pozones numerados por calidad) |
| `../.github/workflows/canales.yml` | Workflow del botón: corre `todo --publicar` y publica en la rama `canales-datos` |
| `../js/canales.js` | Tarjeta de la app: ranking, botón, token y seguimiento de la corrida |

## Limitaciones

- 10 m de resolución: se ven canales de unos 30 m o más. Lo fino (canaletas pegadas a la orilla) no.
- Una foto por pasada, a mediodía y con la marea que toque. Sin olas no hay espuma y no se ve nada.
- La línea de referencia y los kilómetros dependen de los extremos marcados en Google Maps (`NORTE` y `SUR` en `config.py`).
