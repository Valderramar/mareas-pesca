"""Prueba de humo de la app en Chrome sin cabeza (Playwright), con el clima simulado.

Uso: python3 tools/test_app.py [carpeta_capturas]
"""
import functools
import http.server
import json
import math
import sys
import threading
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parent.parent
out = Path(sys.argv[1] if len(sys.argv) > 1 else "/tmp/capturas")
out.mkdir(parents=True, exist_ok=True)

Handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(root))
Handler.log_message = lambda *a: None
srv = http.server.ThreadingHTTPServer(("127.0.0.1", 8765), Handler)
threading.Thread(target=srv.serve_forever, daemon=True).start()

t0 = int(time.time() // 3600 * 3600) - 24 * 3600
ts = [t0 + 3600 * i for i in range(24 * 9)]
forecast = {"hourly": {
    "time": ts,
    "pressure_msl": [1014 - 6 * math.sin(i / 30) for i in range(len(ts))],
    "wind_speed_10m": [12 + 10 * abs(math.sin(i / 9)) for i in range(len(ts))],
    "wind_gusts_10m": [20 + 15 * abs(math.sin(i / 9)) for i in range(len(ts))],
    "wind_direction_10m": [200 + 40 * math.sin(i / 12) for i in range(len(ts))],
    "precipitation": [0] * len(ts), "cloud_cover": [50] * len(ts)}}
marine = {"hourly": {
    "time": ts,
    "wave_height": [1.6 + 0.8 * math.sin(i / 20) for i in range(len(ts))],
    "swell_wave_height": [1.4 + 0.6 * math.sin(i / 20) for i in range(len(ts))],
    "swell_wave_period": [11] * len(ts), "swell_wave_direction": [240] * len(ts),
    "sea_surface_temperature": [13.2] * len(ts)}}

errors = []
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome")
    for name, scheme in (("claro", "light"), ("oscuro", "dark")):
        ctx = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2,
                            timezone_id="America/Santiago", locale="es-CL", color_scheme=scheme)
        pg = ctx.new_page()
        pg.on("console", lambda m: m.type == "error" and errors.append(m.text))
        pg.on("pageerror", lambda e: errors.append(str(e)))
        pg.route("https://api.open-meteo.com/**", lambda r: r.fulfill(json=forecast))
        pg.route("https://marine-api.open-meteo.com/**", lambda r: r.fulfill(json=marine))
        pg.goto("http://127.0.0.1:8765/index.html")
        pg.wait_for_selector("#svgDia")
        pg.wait_for_timeout(800)
        box = pg.locator("#svgDia").bounding_box()
        pg.mouse.click(box["x"] + box["width"] * 0.8, box["y"] + box["height"] * 0.4)
        pg.screenshot(path=str(out / f"app-{name}-arriba.png"))
        pg.screenshot(path=str(out / f"app-{name}-completa.png"), full_page=True)
        if name == "claro":
            info = pg.evaluate("""() => ({
                titulo: document.getElementById('tituloDia').textContent,
                extremos: document.getElementById('extremosDia').innerText,
                ventanas: document.getElementById('ventanas').innerText,
                ahora: document.getElementById('ahora').innerText,
                bitacora: document.getElementById('bitacora').innerText,
                calib: document.getElementById('calibracion').innerText,
                clima: document.getElementById('clima').innerText.slice(0, 200)
            })""")
            print(json.dumps(info, ensure_ascii=False, indent=1))
            # navegar a mañana y registrar una captura de prueba
            pg.click("#next")
            pg.wait_for_timeout(300)
            print("mañana:", pg.locator("#extremosDia").inner_text().replace("\n", " | "))
        ctx.close()
    b.close()
srv.shutdown()
print("errores de consola:", errors or "ninguno")
sys.exit(1 if errors else 0)
