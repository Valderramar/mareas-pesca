# Mareas y piques · costa de Valdivia

App web (GitHub Pages) con la tabla de mareas de la **costa de Valdivia** (Región de Los Ríos, Chile), de Mehuín a
Hueicolla, en **hora chilena**, con el **mareógrafo de Corral en vivo**, un **índice de piques** de 0 a 100 y una
**bitácora de salidas** que ajusta el índice a lo que te ha funcionado.

**Usar en línea:** https://valderramar.github.io/mareas-pesca/
En Android: menú de Chrome → *Agregar a pantalla principal*. Las mareas funcionan sin señal en la playa.

## Qué muestra

- Nivel actual, si sube o baja, y la próxima pleamar y bajamar con cuenta regresiva.
- **Mareógrafo de Corral** (con conexión): cuánto más alto o más bajo está el mar respecto de la tabla en este momento.
- Gráfico del día con la curva de marea, el nivel medido, la noche sombreada, las culminaciones de la luna (☾) y una franja
  con el índice de piques. Si tocas el gráfico, ves la hora, la altura y el desglose del índice.
- En días pasados, a qué hora fue de verdad cada pleamar y bajamar según el mareógrafo.
- **Altura esperada** de las próximas mareas: la tabla más el efecto de la presión pronosticada (~1,6 cm por hPa en Corral)
  y de lo que marca hoy el mareógrafo. A 24 h, el error del nivel baja de 11 cm (solo la tabla) a 5 cm.
- Mejores horas del día, la tabla de pleamares y bajamares, y el sol y la luna.
- Los próximos 7 días con coeficiente y mejor ventana de pesca.
- Viento, ráfagas, oleaje y presión desde Open-Meteo, si hay conexión.
- Bitácora: cada salida guarda las horas que pescaste y cada captura con su hora exacta y su peso. Muestra en qué momento de
  la marea fue cada pique y qué índice tenía, y las capturas aparecen como puntos en el gráfico del día. Las salidas se pueden
  editar, y el formulario se guarda solo mientras pescas: puedes ir sumando capturas con "+ Captura ahora" y cerrar la app.

Playas: Mehuín, Maiquillahue, Pilolcura, Curiñanco, Calfuco, Niebla / Los Molinos, Corral, Chaihuín y Hueicolla, o tu
ubicación por GPS (usa la playa más cercana).

## Cómo se calcula la marea

`js/tide.js` hace una predicción armónica en el navegador con 23 componentes, incluida la variación estacional del nivel
medio (Sa y Ssa), y correcciones nodales. Las constantes salen de un ajuste por mínimos cuadrados a tres años completos
(diciembre 2023 – noviembre 2026) de mediciones del mareógrafo del SHOA en Corral (red IOC, estación `corr`) con
`tools/fit_observado.py`. Las demás playas se
calculan desde Corral como puertos secundarios, con el desfase de hora y la razón de alturas de su tabla en tablademareas.

### Validación contra el mareógrafo

El ajuste se probó en meses que no usó. Los números vigentes están en `data/modelo_corral.json` (`validacion`) y en la
sección "Cómo funciona" de la app. En 580 pleamares y bajamares de junio a noviembre de 2023, fuera del ajuste, la hora
calzó con una mediana de 10 min (48 % dentro de 10 min) y el rango con una mediana de 3 cm; el modelo anterior, ajustado a
la tabla de diciembre de 2026, dio 12 min (43 %) y 5 cm en los mismos meses.

Parte de ese error es del propio mareógrafo: con olas y oscilaciones de la bahía, una pleamar plana no tiene un minuto exacto.
El nivel absoluto sube o baja 20–40 cm con temporales, presión y crecidas del río Valdivia; la tarjeta del mareógrafo lo muestra.
**No sirve para navegar:** para eso usa las tablas del SHOA.

## Índice de piques

Es una heurística transparente, **no una probabilidad calibrada**. Es el promedio ponderado, de 0 a 100, de:

| Factor | Peso | Criterio |
|---|---|---|
| Marea | 35 | Campana centrada en pleamar + 0,5 h (σ 1,5 h). Un pico menor en el repunte (bajamar + 1,5 h) |
| Amplitud | 15 | Coeficiente del ciclo en curso: más agua en movimiento suma más |
| Luz | 20 | Picos en el amanecer y el atardecer. La noche suma más que el mediodía |
| Solunar | 10 | Culminaciones de la luna (±1 h) y salida o puesta (±30 min). Es tradición de pesca y tiene poca evidencia |
| Viento y mar | 20 | Ola de 1–2,5 m ideal y más de 3,5 m mala; viento bajo 15 km/h; presión estable o bajando poco |

Los pesos y la ventana se cambian en *Ajustes*. Con la bitácora activa, el centro de la campana de marea se calcula de tus
salidas: cada una dice cuántas horas pescaste y cuántos peces sacaste (también 0). Las horas en que picó acercan la campana y
las horas sin pique la alejan. Una captura con hora exacta pesa más que una de la que solo se sabe que fue durante la salida.
La app muestra el resultado con su incertidumbre.

La bitácora vive en el `localStorage` del navegador. Usa *Exportar* e *Importar* (JSON) para respaldarla o pasarla a
otro teléfono.

## Estructura

```
index.html, css/, js/          app estática sin compilación
js/tide.js                     predicción armónica (port de tools/tide.py)
js/modelo.js                   constantes (generado desde data/modelo_corral.json)
js/obs.js                      mareógrafo de Corral en vivo (IOC)
js/bite.js                     índice de piques y calibración con la bitácora
js/canales.js                  tarjeta de pozones de Curiñanco y botón "Nueva pasada"
js/astro.js                    sol y luna (SunCalc)
js/weather.js                  Open-Meteo (viento, presión, oleaje)
sw.js, manifest.webmanifest    instalable y sin conexión
tools/                         ajuste, verificación y pruebas
canales/                       canales de retorno en Curiñanco con Sentinel-2 (Python, aparte de la app)
```

## Actualizar el modelo

1. `python tools/fit_observado.py data/modelo_corral.json --desde 2023-12 --hasta 2026-11 --cache <carpeta> --validar-desde 2023-06 --validar-hasta 2023-11 --comparar data/modelo_tabla_2026-12.json`
   (usa años completos; baja al caché los meses que falten, 1–3 min cada uno, y la presión de ERA5 para el efecto de la presión).
2. `python tools/build_modelo.py` y `python tools/check_js.py` (comprueba que JS y Python den lo mismo).
3. `python tools/test_app.py <carpeta>` (prueba en Chrome sin cabeza, requiere Playwright) y revisa las capturas.
4. Sube la versión de `CACHE` en `sw.js`.

## Canales de retorno en Curiñanco

`canales/` ubica los canales de retorno (pozones) de Playa Curiñanco con pasadas de Sentinel-2 y genera un KMZ para Google
Earth y una imagen anotada de toda la playa. Vigente: pasada del 3 dic 2026
([KMZ](canales/salidas/Curinanco_mejores_sectores_2026-12-03.kmz), [imagen](canales/salidas/Curinanco_mejores_sectores_2026-12-03.png)).
En la app, con Curiñanco elegido, la tarjeta **Pozones de Curiñanco** los muestra de mayor a menor calidad, y el botón
**Nueva pasada** lanza el análisis con la pasada más reciente en GitHub Actions (requiere pegar una vez un token de GitHub).
Cómo actualizarlo y cómo funciona: [`canales/README.md`](canales/README.md).

Créditos: SunCalc © Vladimir Agafonkin (BSD-2, `js/vendor/`). Pronóstico: [Open-Meteo](https://open-meteo.com). Mareógrafo:
SHOA / IOC Sea Level Monitoring. Desfases entre playas: tablademareas.com. Imágenes: Copernicus Sentinel-2 (ESA), vía
Earth Search de Element 84.
