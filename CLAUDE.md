# CLAUDE.md · Mareas y piques

Contexto para Claude Code. Resume cómo y por qué se construyó esta app (conversación del 1 al 4 de diciembre de 2026)
para seguir trabajando sin repetir lo ya hecho.

## Qué es y quién la usa

- App web estática que muestra la tabla de mareas de **Curiñanco y Bahía de Corral** (Valdivia, Región de Los Ríos, Chile)
  en hora chilena, con un **índice de piques** de 0 a 100 y una **bitácora de capturas**.
- Es de Rodrigo (GitHub `Valderramar`). La usa en Android, instalada desde Chrome como PWA, para pescar **corvina de orilla en Curiñanco**.
- Idioma: español de Chile, en la interfaz y en las respuestas. Las horas siempre van en `America/Santiago`
  (en verano UTC−3, en invierno UTC−4). Nunca se muestra UTC al usuario.

## Estado al 4 de diciembre de 2026

- Publicada en https://valderramar.github.io/mareas-pesca/. Repo `Valderramar/mareas-pesca`, rama `main`, Pages desde `main` / raíz.
  Rodrigo creó el repo y activó Pages a mano, porque desde las sesiones de Claude no se pueden crear repos ni activar Pages por la API.
- Probado: el motor JS da lo mismo que Python (`tools/check_js.py`) y la página carga sin errores en Chrome sin cabeza,
  en modo claro y oscuro (`tools/test_app.py`).
- **Sin probar con datos reales:** las llamadas a Open-Meteo desde el navegador. Solo se probaron con respuestas simuladas,
  porque el sandbox no llega a open-meteo.com. Es lo primero que hay que confirmar en el teléfono.

## Arquitectura (sin build, JS vanilla tipo ES5)

| Archivo | Qué hace |
|---|---|
| `index.html`, `css/style.css` | Interfaz pensada primero para el teléfono, con modo oscuro |
| `js/time.js` (`T`) | Hora chilena con `Intl`: inicio de día local, formatos, cambios de horario |
| `js/tide.js` (`Tide.Predictor`) | Predicción armónica, búsqueda de pleamares y bajamares, coeficiente |
| `js/modelo.js` | `window.MODELO_CORRAL`. Se **genera** con `tools/build_modelo.py` desde `data/modelo_corral.json` |
| `js/astro.js` (`Astro`) | Sol (SunCalc) y eventos de la luna, buscados barriendo su altura para no depender de la zona horaria del navegador |
| `js/weather.js` (`Weather`) | Open-Meteo: pronóstico de viento, ráfagas, presión y lluvia, y oleaje del API marino. El punto marino se corre 0,05° al oeste. Caché de 1 h en localStorage |
| `js/bite.js` (`Bite`) | Índice de piques, ventanas buenas y calibración con la bitácora |
| `js/app.js` | Interfaz: tarjeta "ahora", gráfico SVG, 7 días, clima, bitácora, ajustes |
| `sw.js`, `manifest.webmanifest` | PWA que funciona sin conexión. Las mareas se calculan en el teléfono |
| `tools/` | `tide.py` (referencia), `fit_harmonics.py`, `build_modelo.py`, `check_js.py`, `test_app.py` y el CSV de extremos de diciembre de 2026 |
| `data/` | `modelo_corral.json` (constantes) y `validacion.json` (comparación con el mareógrafo) |

### Reglas al modificar

1. `js/tide.js` y `tools/tide.py` deben quedar idénticos en el algoritmo. Después de tocar cualquiera, corre `python3 tools/check_js.py`.
2. Si cambias `data/modelo_corral.json`, corre `python3 tools/build_modelo.py`.
3. Prueba siempre con `python3 tools/test_app.py /tmp/capturas`, que usa Playwright con `channel="chrome"` y simula Open-Meteo, y revisa las capturas.
4. Cada vez que cambies archivos estáticos, **sube la versión de `CACHE` en `sw.js`** (hoy `mareas-pesca-v1`) para que el teléfono tome la versión nueva.
5. No cambies las claves de localStorage sin una migración: `mareas.bitacora.v1` (bitácora del usuario), `mareas.ajustes.v1`, `mareas.lugar.v1` y `mareas.clima.v1`.
6. Sin dependencias ni paso de compilación. La única librería externa es SunCalc, copiada en `js/vendor/` con su licencia.
7. Los commits llevan las líneas de atribución de la sesión cuando corresponda.

## Modelo de marea

- 14 constituyentes. Se ajustan M2, S2, N2, K1, O1, Q1, M4, MS4, MN4 y M6. K2, P1, NU2 y 2N2 se infieren de S2, K1 y N2
  con razones 0,272, 0,331, 0,194 y 0,133, y la misma fase. Se usan argumentos de Doodson con τ = T + h − s y correcciones nodales f y u de Pugh (1987).
- El ajuste usa las 118 pleamares y bajamares de diciembre de 2026 para Bahía de Corral (tides4fishing), en hora local UTC−3.
  Primero hace mínimos cuadrados sobre una curva interpolada con coseno y después lo refina con `least_squares` sobre los extremos.
  Residuos: 3,5 min de desviación estándar en hora (máximo 8) y 4,6 cm en altura (máximo 12).
- Valores principales: Z0 0,85 m, M2 0,44 m, K1 0,16 m, S2 0,15 m, O1 0,12 m. La marea es mixta y principalmente semidiurna.
- **Correcciones de hora:** Corral +4 min, que es el atraso mediano del modelo frente al mareógrafo, y Curiñanco +2 min,
  porque va 2 min antes que Corral según el mismo proveedor. Están en `LUGARES` en `js/app.js`.
- Coeficiente = 100 × mayor rango entre extremos consecutivos ÷ (2 × (M2 + S2 + K1 + O1)). En diciembre varía aprox. entre 30 y 110.

## Validación contra el mareógrafo SHOA de Corral

- Estación IOC `corr` (−39,887; −73,427), con radar (`rad`) y presión (`prs`) cada 1 min.
- Datos tabulados: `https://www.ioc-sealevelmonitoring.org/bgraph.php?code=corr&output=tab&period=<días>&endtime=<YYYY-MM-DDTHH:MM>` (UTC).
  Desde el sandbox solo se llega con **WebFetch** (curl está bloqueado). Agregar `endtime` también evita la caché de WebFetch.
- Como hora observada se usó el centro del tramo en que el nivel estuvo a menos de 3 cm del extremo. Es más robusto que el minuto
  exacto del máximo, porque el oleaje y las seiches meten ruido.
- Resultado: diferencias de +3, +5, +2 y +2 min (15 jul); +12, +2 y +8 min (1 oct); −7, +32 y +6 min (1 dic). El +32 fue
  una bajamar plana medida al minuto. El rango calzó dentro de ±10 cm. Detalle en `data/validacion.json`.
- El cero del radar respecto del modelo estuvo ~4,18 m en diciembre y ~4,5 m en julio. El nivel medio cambia por estación,
  por las crecidas del río Valdivia y por los temporales: ±20–30 cm que el modelo no incluye.

## Observaciones de terreno (Rodrigo)

- **1 dic 2026, Curiñanco.** Tabla: pleamar 18:57 (1,0 m). Mareógrafo: el agua siguió subiendo hasta ~18:20, quedó
  casi plana entre 18:20 y 19:40 (máximo a las 18:40, ~1,14 m en la escala de la tabla, o sea más alta que lo previsto) y
  bajó de forma sostenida después de las 19:40.
  A las 18:30 Rodrigo "la vio bajar", pero eran las series de olas en la meseta de la pleamar. Cerca de las 19:00 se veía más alta.
- **Capturas del 1 dic, entre 19:00 y 20:00:** 2 corvinas (3 y 6 kg). Una más grande cortó la araña y otra salió mal enganchada.
  Eso es pleamar +0:34. Es el registro semilla de la bitácora (`SEMILLA` en `js/app.js`) y deja `mareaMu` calibrado en ~+0,5 h.
- Patrón que sugiere: el mejor pique está al final de la meseta de pleamar y al comienzo de la vaciante, y la hora se corre
  ~50–60 min por día.

## Índice de piques (heurístico, no es una probabilidad)

Promedio ponderado de 0 a 100 de los factores disponibles (pesos por defecto):
- **Marea (35):** campana centrada en pleamar + `mareaMu` (0,5 h, σ 1,5 h), más un pico de 0,45 en el repunte (bajamar + 1,5 h, σ 1,2 h).
- **Amplitud (15):** `clamp((coef − 30) / 70)`.
- **Luz (20):** picos en la salida del sol + 15 min (σ 60) y en la puesta (σ 75). La noche base vale 0,55 y el día 0,25.
- **Solunar (10):** culminaciones de la luna (σ 60 min) y salida o puesta (0,7, σ 35). Tiene poca evidencia; por eso pesa poco.
- **Viento y mar (20):** tendencia de la presión en 3 h, altura de ola y viento. Avisa si la ola pasa de 3 m o las ráfagas de 50 km/h.

Calibración: con la bitácora activa, `mareaMu` = (4 × 0,5 + Σ peces × Δh) / (4 + Σ peces), donde peces = capturas + 0,5 × perdidas,
y solo cuenta la especie elegida en Ajustes (por defecto corvina).

## Fuentes y limitaciones del entorno

- tablademareas.com y tides4fishing.com son del mismo proveedor (NAUTIDE). Curiñanco es Bahía de Corral −2 min, con las mismas alturas.
  No sirven para validarse una con otra.
- La tabla oficial del SHOA no respondió desde el sandbox. El SHOA publica gratis en línea 3 meses de pronóstico (mes anterior, actual y siguiente).
- Desde el shell del sandbox no se llega a open-meteo.com, valderramar.github.io ni el IOC. Para verificar el sitio publicado usa WebFetch.
- GitHub desde la sesión: se puede hacer push después de `add_repo` con acceso push. No se pueden crear repos ni activar Pages por la API.

## Pendientes e ideas

1. Confirmar en el teléfono que "Viento y mar" muestra datos reales y que el factor clima entra al índice.
2. Reajustar el modelo con más meses (p. ej. enero de 2027) y validar contra el mareógrafo. Evaluar agregar Sa/Ssa para el nivel medio estacional.
3. Usar en la calibración las salidas sin capturas como negativos. Hoy `Bite.calibrate` las ignora.
4. Sincronizar la bitácora entre teléfonos (p. ej. Supabase). Hoy vive solo en localStorage, con exportar e importar JSON.
5. Agregar más lugares de la costa (Pilolcura, Los Molinos, Calfuco, Chaihuín, Mehuín) con su corrección de hora.
6. Cuando haya ≥10 salidas registradas, revisar los pesos del índice con los datos.
7. Mostrar el nivel observado del mareógrafo en la app, si el IOC permite CORS (no verificado).
