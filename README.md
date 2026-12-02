# Mareas y piques · Curiñanco

App web (GitHub Pages) con la tabla de mareas para **Curiñanco y Bahía de Corral** (Región de Los Ríos, Chile)
en **hora chilena**, un **índice de piques** de 0 a 100 y una **bitácora de capturas** que ajusta el índice a lo que
te ha funcionado.

**Usar en línea:** https://valderramar.github.io/mareas-pesca/
En Android: menú de Chrome → *Agregar a pantalla principal*. Las mareas funcionan sin señal en la playa.

## Qué muestra

- Nivel actual, si sube o baja, y la próxima pleamar y bajamar con cuenta regresiva.
- Gráfico del día con la curva de marea, la noche sombreada, las culminaciones de la luna (☾) y una franja con el índice de piques. Si tocas el gráfico, ves la hora, la altura y el desglose del índice.
- Mejores horas del día, la tabla de pleamares y bajamares, y el sol y la luna.
- Los próximos 7 días con coeficiente y mejor ventana de pesca.
- Viento, ráfagas, oleaje y presión desde Open-Meteo, si hay conexión.
- Bitácora: cada captura muestra en qué momento de la marea fue y qué índice tenía.

## Cómo se calcula la marea

`js/tide.js` hace una predicción armónica en el navegador con 14 componentes (M2, S2, N2, K2, K1, O1, P1, Q1, NU2, 2N2,
M4, MS4, MN4 y M6) y correcciones nodales. Los parámetros salen de un ajuste a las 118 pleamares y bajamares de diciembre
de 2026 para Bahía de Corral (`tools/extremos_corral_2026-12.csv`) con `tools/fit_harmonics.py`. K2, P1, NU2 y 2N2 se
infieren de S2, K1 y N2 con razones de equilibrio. El ajuste reproduce esa tabla con 3,5 min de desviación estándar
en hora y 4,6 cm en altura.

### Validación contra el mareógrafo

Se comparó el modelo con el mareógrafo del SHOA en Corral (red IOC, estación `corr`) en fechas fuera del mes de ajuste
(`data/validacion.json`):

| Fecha | Diferencia de hora (obs − modelo) | Rango |
|---|---|---|
| 15 jul 2026 | +3, +5, +2, +2 min | ±5 cm |
| 1 oct 2026 | +12, +2, +8 min | ±9 cm |
| 1 dic 2026 | −7, +32 (bajamar plana), +6 min | ±5 cm |

La mediana es +4 min, así que la app suma esa corrección: Corral va con +4 min y Curiñanco, que va 2 min antes, con +2 min.
El nivel absoluto cambia ±20–30 cm por temporales, presión y crecidas del río Valdivia, y ninguna tabla lo incluye.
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

Los pesos y la ventana se cambian en *Ajustes*. Con la bitácora activa, el centro de la campana de marea se corre al
promedio (ponderado por capturas) de tus pescas respecto de la pleamar. Por ejemplo, la salida del 1 dic 2026 con
2 corvinas entre 19:00 y 20:00 queda en pleamar +0:34.

La bitácora vive en el `localStorage` del navegador. Usa *Exportar* e *Importar* (JSON) para respaldarla o pasarla a
otro teléfono.

## Estructura

```
index.html, css/, js/          app estática sin compilación
js/tide.js                     predicción armónica (port de tools/tide.py)
js/modelo.js                   constantes (generado desde data/modelo_corral.json)
js/bite.js                     índice de piques y calibración con la bitácora
js/astro.js                    sol y luna (SunCalc)
js/weather.js                  Open-Meteo (viento, presión, oleaje)
sw.js, manifest.webmanifest    instalable y sin conexión
tools/                         ajuste, verificación y pruebas
```

## Actualizar el modelo

1. Agrega pleamares y bajamares (de otra fuente u otro mes) a un CSV con el formato de `tools/extremos_corral_2026-12.csv`.
2. Ejecuta `python3 tools/fit_harmonics.py tu.csv data/modelo_corral.json --utc-offset -3`.
3. Ejecuta `python3 tools/build_modelo.py` y `python3 tools/check_js.py` (comprueba que JS y Python den lo mismo).
4. Ejecuta `python3 tools/test_app.py` (prueba en Chrome sin cabeza, requiere Playwright).

Créditos: SunCalc © Vladimir Agafonkin (BSD-2, `js/vendor/`). Pronóstico: [Open-Meteo](https://open-meteo.com). Mareógrafo: SHOA / IOC Sea Level Monitoring.
