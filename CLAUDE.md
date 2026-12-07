# CLAUDE.md · Mareas y piques

Contexto para Claude Code. Resume cómo y por qué se construyó esta app (claude.ai web, 1 al 4 de diciembre de 2026;
Claude Code en el PC de Rodrigo desde el 4 de diciembre) para seguir trabajando sin repetir lo ya hecho.

## Qué es y quién la usa

- App web estática con la tabla de mareas de la **costa de Valdivia** (Región de Los Ríos, Chile), de Mehuín a Hueicolla,
  en hora chilena, con el **mareógrafo de Corral en vivo**, un **índice de piques** de 0 a 100 y una **bitácora de salidas**.
- Es de Rodrigo (GitHub `Valderramar`). La usa en Android, instalada desde Chrome como PWA, para pescar **corvina de orilla en Curiñanco**.
- Idioma: español de Chile, en la interfaz y en las respuestas. Las horas siempre van en `America/Santiago`
  (en verano UTC−3, en invierno UTC−4). Nunca se muestra UTC al usuario.

## Estado al 4 de diciembre de 2026

- Publicada en https://valderramar.github.io/mareas-pesca/. Repo `Valderramar/mareas-pesca`, rama `main`, Pages desde `main` / raíz.
  Clon local en `C:\Users\Rodrigo\Desktop\mareas-pesca`.
- Versión 2 (caché `mareas-pesca-v2`): modelo ajustado al mareógrafo, mareógrafo en vivo, altura esperada con la presión,
  nueve playas y calibración con salidas sin capturas.
- Probado: JS = Python (`tools/check_js.py`); la app en Chrome sin cabeza, claro y oscuro, con APIs simuladas y con las reales
  (`tools/test_app.py` y `--real`). Open-Meteo y el mareógrafo responden desde el navegador (CORS abierto), verificado el 4 dic.
- **Falta:** verlo en el teléfono de Rodrigo después de publicar (que el service worker tome la v2).

## Arquitectura (sin build, JS vanilla tipo ES5)

| Archivo | Qué hace |
|---|---|
| `index.html`, `css/style.css` | Interfaz pensada primero para el teléfono, con modo oscuro |
| `js/time.js` (`T`) | Hora chilena con `Intl`: inicio de día local, formatos, cambios de horario |
| `js/tide.js` (`Tide.Predictor`) | Predicción armónica, pleamares y bajamares, coeficiente. Opciones `offsetMin`, `escala` (puerto secundario) y `offsetM` |
| `js/modelo.js` | `window.MODELO_CORRAL`. Se **genera** con `tools/build_modelo.py` desde `data/modelo_corral.json` |
| `js/astro.js` (`Astro`) | Sol (SunCalc) y eventos de la luna, buscados barriendo su altura para no depender de la zona horaria del navegador |
| `js/weather.js` (`Weather`) | Open-Meteo: viento, ráfagas, presión, lluvia y oleaje. El punto marino se corre 0,05° al oeste. Caché de 1 h en localStorage |
| `js/obs.js` (`Obs`) | Mareógrafo de Corral (IOC): baja, limpia y suaviza el radar; residuo medido − tabla; pleamares y bajamares medidas |
| `js/bite.js` (`Bite`) | Índice de piques, ventanas buenas y calibración con la bitácora |
| `js/app.js` | Interfaz: tarjeta "ahora" con el mareógrafo, gráfico SVG, 7 días, clima, bitácora, ajustes. `LUGARES` define las playas |
| `js/canales.js` (`Canales`) | Tarjeta "Pozones de Curiñanco": ranking por calidad y botón "Nueva pasada" (workflow de GitHub). Ver sección Canales |
| `sw.js`, `manifest.webmanifest` | PWA que funciona sin conexión. Las mareas se calculan en el teléfono |
| `tools/` | `tide.py` (referencia), `fit_observado.py` (ajuste al mareógrafo), `fit_harmonics.py` (ajuste a una tabla), `build_modelo.py`, `check_js.py`, `test_app.py` |
| `data/` | `modelo_corral.json` (modelo vigente), `modelo_tabla_2026-12.json` (modelo v1, ajustado a la tabla) y `validacion.json` (validación del v1) |

### Reglas al modificar

1. `js/tide.js` y `tools/tide.py` deben quedar idénticos en el algoritmo (lista `CONST` y `nodal`). Después de tocar cualquiera,
   corre `python tools/check_js.py`. En Windows el comando es `python`, no `python3`.
2. Si cambias `data/modelo_corral.json`, corre `python tools/build_modelo.py`.
3. Prueba siempre con `python tools/test_app.py <carpeta>` (Playwright con `channel="chrome"`, APIs simuladas: el mareógrafo
   va 12 cm sobre la tabla y la prueba exige que la app lo diga) y revisa las capturas. `--real` usa las APIs verdaderas.
   Necesita `pip install playwright scipy numpy` y Chrome instalado. No la corras entre las 23:55 y las 00:00: adelanta el
   reloj 5 min, cruza la medianoche y la app pide el día nuevo al mareógrafo (falla "al refrescar [185, …]"; pasa igual en v3).
4. Cada vez que cambies archivos estáticos, **sube la versión de `CACHE` en `sw.js`** (hoy `mareas-pesca-v4`) y agrega ahí los archivos nuevos.
5. No cambies las claves de localStorage sin una migración: `mareas.bitacora.v1` (bitácora del usuario), `mareas.ajustes.v1`,
   `mareas.lugar.v1`, `mareas.clima.v1`, `mareas.borrador.v1` (formulario a medio llenar, dura 24 h) y `mareas.canales.v1`
   (token de GitHub y último ranking de pozones). Los ids de `LUGARES`
   también se guardan (`curinanco` y `corral` vienen de la v1): no los renombres.
   Registro de la bitácora: `{id, fecha, desde, hasta, lugar, especie, perdidas, carnada, notas, capturas: [{hora: 'HH:MM' | '', kg | null}],
   cantidad, pesos}`. `capturas` es de la v2; `cantidad` y `pesos` se siguen llenando, y los registros sin `capturas`
   (v1, importados) se leen como `cantidad` capturas sin hora (`capturasDe` en `js/app.js`). `fecha` es la del inicio:
   una hora menor que `desde` en más de 6 h cae al día siguiente (`horaEnSalida`).
6. Sin dependencias ni paso de compilación. La única librería externa es SunCalc, copiada en `js/vendor/` con su licencia.
7. Los commits llevan las líneas de atribución de la sesión cuando corresponda.

## Modelo de marea (v2, desde el 4 dic 2026)

- 23 constituyentes ajustadas por mínimos cuadrados a **medias horarias del radar del mareógrafo de Corral**:
  SA, SSA, MM, MF, Q1, O1, P1, K1, 2N2, MU2, N2, NU2, M2, L2, T2, S2, K2, M3, MN4, M4, MS4, M6, 2MS6.
  Argumentos de Doodson con τ = T + h − s; correcciones nodales f y u de Pugh (1987) para M2, K1, O1, K2, Mm y Mf
  (M3, M4, M6 derivadas de M2). La media horaria es el valor central de una parábola ajustada a ±30 min, descartando lecturas
  a más de 8 cm de ella. Se sacan las horas con residuo > 4 desviaciones.
- Se ajusta con **años completos** para que SA no se confunda con la diferencia entre un invierno y otro: el invierno de 2026
  quedó 10–20 cm más alto que el de 2025 (lluvias y río Valdivia). El nivel diario se aleja de la tabla entre −32 y +40 cm.
  El vigente usa **tres años, dic 2023 – nov 2026** (24.969 horas). SA sale 11 cm con un solo año (dic25–nov26), 8 cm con otro
  (jun24–may25) y 7 cm con los tres. En jun–nov 2023, que ninguno vio, el de tres años tiene el menor error de nivel:
  rms horario 12,7 cm y sesgo +1,9 cm, contra 14,6 / −7,2 y 13,3 / +6,3 de los de un año.
- Validación del vigente en jun–nov 2023 (580 extremos): hora mediana 10,4 min (48 % dentro de 10 min, p90 31), rango
  mediano 3,3 cm. El modelo v1 en esos meses: 11,6 min (43 %) y 5,3 cm, con sesgo de −4,4 min.
- Desde julio de 2026 el mar en Corral anda 8–19 cm sobre lo normal (residuo mensual). El 4 dic a la 01:20 marcaba +13 cm.
- `Z0` = 0,895 m = nivel medio sobre el nivel de reducción de la tabla de **Corral** de tablademareas (0,8545 de Bahía de
  Corral × 1,047). `mareografo.cero_m` = lectura del radar que corresponde al 0 de la tabla (nivel = radar − cero_m).
- Valores y validación vigentes: ver `data/modelo_corral.json` (`ajuste` y `validacion`); la app los muestra en "Cómo funciona".
- Modelo v1 (diciembre 2026, ajustado a 118 extremos de la tabla de tides4fishing) guardado en `data/modelo_tabla_2026-12.json`.
- La mediana de ~10 min es en buena parte ruido de la medición: con olas y seiches una pleamar plana no tiene minuto exacto.

### Playas (puertos secundarios de Corral)

`LUGARES` en `js/app.js`. Desfase = promedio de pleamar y bajamar, y escala = razón de alturas, ambos de comparar la tabla de
cada playa con la de Corral en tablademareas (diciembre 2026, 238 extremos, diferencias constantes):

| Playa | Pleamar | Bajamar | Usado | Escala |
|---|---|---|---|---|
| Mehuín | −7 | −11 | −9 min | 0,94 |
| Maiquillahue | −7 | −9 | −8 | 0,94 |
| Pilolcura | −4 | −6 | −5 | 0,95 |
| Curiñanco | −4 | −4 | −4 | 0,95 |
| Calfuco | −3 | −4 | −4 | 0,95 |
| Niebla / Los Molinos | −1 | −1 | −1 | 0,99 |
| Corral | 0 | 0 | 0 | 1 |
| Chaihuín | +9 | +7 | +8 | 1,17 |
| Hueicolla | +22 | +18 | +20 | 1,43 |

No están validadas con mediciones (solo hay mareógrafo en Corral). Valdivia ciudad se dejó fuera: la tabla le da la misma
hora que la costa, lo que no es creíble río arriba.

## Mareógrafo en vivo

- Estación IOC `corr` (−39,887; −73,427), sensores radar (`rad`) y presión (`prs`) cada 1 min. La app usa solo `rad`.
- API JSON con CORS abierto: `https://www.ioc-sealevelmonitoring.org/service.php?query=data&code=corr&format=json&timestart=YYYY-MM-DDTHH:MM&timestop=...` (UTC).
  No filtra por sensor ni comprime: un día son ~220 kB. `Obs.load` baja el día una vez y después, cada 4–5 min, solo lo nuevo.
  `bgraph.php` (tabla HTML) no tiene CORS. Los datos llegan con 5–10 min de atraso.
- Limpieza en el navegador: lecturas a más de 10 cm de la mediana de ±7 min fuera; media móvil de ±10 min.
- Residuo "ahora" = promedio de medido − tabla de Corral en las últimas 2 h. Si pasa de 5 cm, la tarjeta muestra entre
  paréntesis las próximas alturas con esa diferencia (persistencia, útil unas 12 h).
- Pleamar o bajamar medida = centro del tramo en que el nivel estuvo a menos de 3 cm del extremo, buscando ±150 min alrededor
  de la predicha. En otras playas se muestra llevada con el mismo desfase y escala.

## Altura esperada (presión + mareógrafo)

- `esperado(t)` en `js/app.js`: k·(P(t) − P_ref) + (residuo medido ahora − k·(P_ahora − P_ref))·exp(−Δt/τ), en Corral, y se
  multiplica por la escala de la playa. P = `pressure_msl` de Open-Meteo para la playa elegida. Constantes en `modelo.meteo`,
  calculadas por `fit_observado.py` contra ERA5 (archive-api de Open-Meteo): con los tres años k = −1,6 cm/hPa (más que el
  barómetro inverso de 1 cm/hPa, porque las bajas traen viento que empuja agua a la costa), P_ref = 1017,7 hPa, y la presión
  explica el 52 % del residuo.
- Prueba con un año (dic 2025 – nov 2026, k = −1,41) y la presión de ERA5 como si fuera un pronóstico perfecto, error rms del nivel:
  a 6 h, tabla 11,0 / persistencia 4,5 / presión + resto 3,7 cm; a 24 h, 11,0 / 8,6 / 5,2; a 72 h, 11,1 / 12,1 / 7,2.
  τ = 72 h (con 24, 48, 72 y 96 h la diferencia es de pocos milímetros). Con pronóstico real el error será algo mayor.
- La lluvia de los 7 días previos casi no agrega (R² 0,48 → 0,50), así que no se usa.

## Observaciones de terreno (Rodrigo)

- **1 dic 2026, Curiñanco.** Tabla v1: pleamar 18:57 (1,0 m). Mareógrafo: el agua siguió subiendo hasta ~18:20, quedó
  casi plana entre 18:20 y 19:40 (máximo a las 18:40, ~1,14 m en la escala de la tabla, o sea más alta que lo previsto) y
  bajó de forma sostenida después de las 19:40.
  A las 18:30 Rodrigo "la vio bajar", pero eran las series de olas en la meseta de la pleamar. Cerca de las 19:00 se veía más alta.
- **Capturas del 1 dic, entre 19:00 y 20:00:** 2 corvinas (3 y 6 kg). Una más grande cortó la araña y otra salió mal enganchada.
  Es el registro semilla de la bitácora (`SEMILLA` en `js/app.js`). Con el modelo v2 queda en pleamar +0:37 y deja mu en +0:33 ± 47 min.
- Patrón que sugiere: el mejor pique está al final de la meseta de pleamar y al comienzo de la vaciante, y la hora se corre
  ~50–60 min por día.

## Índice de piques (heurístico, no es una probabilidad)

Promedio ponderado de 0 a 100 de los factores disponibles (pesos por defecto):
- **Marea (35):** campana centrada en pleamar + `mareaMu` (0,5 h, σ 1,5 h), más un pico de 0,45 en el repunte (bajamar + 1,5 h, σ 1,2 h).
- **Amplitud (15):** `clamp((coef − 30) / 70)`.
- **Luz (20):** picos en la salida del sol + 15 min (σ 60) y en la puesta (σ 75). La noche base vale 0,55 y el día 0,25.
- **Solunar (10):** culminaciones de la luna (σ 60 min) y salida o puesta (0,7, σ 35). Tiene poca evidencia; por eso pesa poco.
- **Viento y mar (20):** tendencia de la presión en 3 h, altura de ola y viento. Avisa si la ola pasa de 3 m o las ráfagas de 50 km/h.

**Calibración con la bitácora (`Bite.calibrate`).** Cada registro es una salida: `desde`–`hasta` es el tiempo pescando y
puede no tener capturas. Los peces se modelan como un proceso de Poisson con tasa λ·g(t), g = 0,15 + 0,85·factorMarea(t; mu),
mientras se pesca. Una captura con hora exacta aporta log g(t); una sin hora, log ∫g sobre la salida (solo se sabe que fue en
ella); las perdidas cuentan 0,5 y van sin hora. λ tiene previa Gamma(1, 2 h) y se integra; mu tiene previa normal centrada en el
`mareaMu` de Ajustes con 1 h de desviación. Se evalúa la posterior de mu en una grilla de −3 a +3 h y se usa su media; la app
muestra también la desviación. Las horas pescadas sin pique alejan a mu de esa fase. Solo cuentan los registros de la especie
elegida en Ajustes (por defecto corvina). Cada registro usa la marea de su propia playa.

**Formulario.** "+ Captura ahora" agrega una fila con la hora actual si la salida está en curso (si no, vacía) y estira
`desde`–`hasta` para que contengan las horas de captura. Cada salida se puede editar (✎) o borrar (✕); al editar se conserva
su `id` y su `lugar`. Las capturas con hora salen como puntos verdes en el gráfico del día y en la bitácora con su fase de marea
y su índice.

## Canales de retorno en Curiñanco (carpeta `canales/`, desde el 6 dic 2026)

Proyecto aparte de la app (Python, no se sirve en la PWA ni entra en `sw.js`): ubica los **canales de retorno** (pozones)
de Playa Curiñanco con Sentinel-2 y genera un **KMZ** para Google Earth y una imagen anotada. Detalle en `canales/README.md`.

- Comandos (desde la raíz): `python canales/canales.py buscar | bajar | analizar | salidas <zonas.json> | todo`.
  Dependencias en `canales/requirements.txt` (rasterio, pystac-client, scipy, numpy, pillow).
- Datos: Earth Search (`earth-search.aws.element84.com`, STAC) y COG en `sentinel-cogs.s3.us-west-2.amazonaws.com`,
  tesela `18HXB`, lectura por rango de B02/B03/B04/B08/SCL. Caché en `canales/cache/` (en `.gitignore`).
  Los valores ya vienen como reflectancia × 10000 armonizada: **no** restar 1000.
- Extremos de la arena (`NORTE`, `SUR` en `canales/config.py`) los marcó Rodrigo en Google Maps; definen los km
  (playa de ~4,7 km). No los cambies sin que él lo pida.
- Método: franja enderezada por fecha, espuma = mín(R, G, B), puntaje de canal = poca espuma en 0–250 m desde la orilla,
  normalizado (z) por fecha; persistencia = z medio entre fechas usadas. Se descartan fechas con nubes **al lado** de la
  rompiente (el SCL clasifica la espuma como nube) o con el mar saturado (espuma media > 75 %).
- Flujo: `todo` produce candidatos automáticos + `salidas/revision_<fecha>.png`. **Revisar esa hoja a ojo** y pasar las zonas
  buenas a `zonas/<fecha>.json` (formato: `item`, `fecha_imagen`, `fechas_comparadas`, `mejores[]` con `orden`, `nombre`,
  `lat`, `lon`, `km`, `por_que`, `leyenda` y opcional `desde`/`hasta`/`etiqueta` para un rango, `otros[]`, `estero`).
  El KMZ vigente sale de ese JSON revisado con `salidas`.
- Vigente: `zonas/2026-12-03.json` (pasada del 3 dic, comparada con 28 nov, 13 nov, 8 nov y 24 oct).
  Mejores: km 2,2 (5/5 fechas, activo), km 3,8 sur (5/5, activo; laguna del estero ~230 m al sur) y km 1,2–1,4 (4/5).
  El automático coincide (km 2,16 y 3,86 como *mejor*). Una primera versión con el mosaico abr–jun 2026 y capturas del
  teléfono (6 dic, madrugada) quedó reemplazada: decía que el sur no tenía canales, y sí tiene.
- Hecho en claude.ai el 6 dic 2026; el KMZ ya lo abrió Rodrigo en Google Earth del teléfono.
- **Botón y tarjeta en la app (v3 y v4, 6 dic):** `js/canales.js` (`Canales.iniciar`, `Canales.mostrar`) arma la tarjeta
  `#canales`, visible solo con Curiñanco: pozones **siempre de mayor a menor calidad** (la app vuelve a ordenar por `calidad`),
  enlace a Google Maps por pozón, archivos y botón "Nueva pasada". El botón hace `workflow_dispatch` de
  `.github/workflows/canales.yml` con un token fine-grained (Actions: lectura y escritura, solo este repo) guardado en
  `localStorage` `mareas.canales.v1` (`{token, datos, cargado, corrida: {t0, url}}`), sigue la corrida cada 10 s y recarga.
  El workflow publica `ultimo.json` / `ultimo.kmz` / `ultimo.png` / `revision.png` en la rama `canales-datos` (force-push,
  un solo commit). La app lee `ultimo.json` con la API de contenidos (sin token) o desde raw.githubusercontent.com.
- Calidad 0–100 = 40 % z en la última pasada (/2,5) + 40 % fracción de fechas con canal + 20 % persistencia (/1,2).
  `ultimo.json` trae `pozones[]` con `rango`, `km`, `lat`, `lon`, `calidad`, `clase`, `estado`, `fechas_con_canal`, `fechas_usadas`
  y, desde la v4, el **área estimada**: `poligono` ([lat, lon]), `km_desde`, `km_hasta`, `ancho_m`, `largo_m`.
- Área (`area_pozon`): a lo largo de la playa, filas donde ½·z última + ½·persistencia sigue ≥ 60 % del pico (30 m a ±100 m);
  mar adentro, desde la línea de referencia hasta la rompiente de la última pasada (mediana de ±100 m, 60–400 m). Se usa la
  línea de referencia y no la orilla de cada fecha porque esa salta donde corre el estero (km ~0,8) o hay arena en suspensión.
- `tools/test_app.py` simula GitHub (contenidos, dispatch y corridas) y exige que la lista salga ordenada por calidad, que el
  dispatch lleve el token y que la tarjeta se oculte fuera de Curiñanco.

## Fuentes y limitaciones del entorno

- tablademareas.com y tides4fishing.com son del mismo proveedor (NAUTIDE). Sirven para desfases entre playas, no para validar.
  Su tabla mensual se lee de los bloques `tabla_mareas_marea` del HTML (alturas con coma decimal).
- La tabla oficial del SHOA no respondió desde el sandbox de claude.ai. El SHOA publica gratis en línea 3 meses de pronóstico.
- Desde el sandbox de claude.ai no se llega a open-meteo.com, valderramar.github.io ni el IOC; desde el PC de Rodrigo (Claude Code) sí.
  Desde el 6 dic el sandbox sí llega a Earth Search y a los COG de Sentinel-2 (Rodrigo agregó esos dominios permitidos).
- Bajar un mes del IOC toma 1–3 min (~6 MB). Para reajustar: `python tools/fit_observado.py ... --cache <carpeta>` guarda los meses.

## Pendientes e ideas

1. Ver la v2 en el teléfono después de publicarla: mareógrafo en la tarjeta "ahora", columna "Medido" en días pasados, playas nuevas.
2. Reajustar cada año con el año completo más reciente y revisar si SA cambia mucho.
3. Validar los desfases de las playas con observaciones propias (hora en que el agua deja de subir en la playa).
4. Sincronizar la bitácora entre teléfonos (p. ej. Supabase). Hoy vive solo en localStorage, con exportar e importar JSON.
5. Cuando haya ≥10 salidas registradas, revisar los pesos del índice con los datos.
6. Medir la altura esperada con pronósticos reales de presión (no ERA5): guardar unos días de pronóstico y compararlos con el mareógrafo.
7. Canales: actualizar con cada pasada despejada nueva (`python canales/canales.py todo`, revisar la hoja) y contrastar con
   lo que Rodrigo vea en terreno (hoy basta el botón "Nueva pasada" de la app).
8. Canales: Rodrigo tiene que crear el token fine-grained y pegarlo en la tarjeta para usar el botón. Ideas: marcar en la
   tarjeta el pozón más cercano a su GPS; anotar en la bitácora en qué pozón pescó para ver si la calidad predice capturas.
