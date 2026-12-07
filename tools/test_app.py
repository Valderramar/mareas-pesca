"""Prueba de humo de la app en Chrome sin cabeza (Playwright).

Uso: python tools/test_app.py [carpeta_capturas] [--real]

Sin --real simula Open-Meteo y el mareógrafo (nivel de la tabla + 12 cm, para comprobar que la app lo detecta).
Con --real usa las APIs de verdad.
"""
import functools
import http.server
import json
import math
import sys
import threading
import time
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(root / "tools"))
import tide  # noqa: E402

args = [a for a in sys.argv[1:] if not a.startswith("--")]
REAL = "--real" in sys.argv
out = Path(args[0] if args else "/tmp/capturas")
out.mkdir(parents=True, exist_ok=True)

m = json.loads((root / "data" / "modelo_corral.json").read_text(encoding="utf-8"))
model = {"Z0": m["Z0"], "const": {k: tuple(v) for k, v in m["constituyentes"].items()}}
CERO = m["mareografo"]["cero_m"]
SURGE = 0.12

class Silencioso(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


sys.stdout.reconfigure(encoding="utf-8")
Handler = functools.partial(Silencioso, directory=str(root))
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


# Pozones de Curiñanco (rama canales-datos): la lista viene desordenada a propósito, la app debe ordenarla por calidad.
def pozon(r, km_, q, estado, n):
    return {"rango": r, "km": km_, "lat": -39.74, "lon": -73.395, "calidad": q, "clase": "mejor", "estado": estado,
            "fechas_con_canal": n, "fechas_usadas": 5, "z_ultima": 1.5,
            "km_desde": km_ - 0.04, "km_hasta": km_ + 0.05, "ancho_m": 90, "largo_m": 120,
            "poligono": [[-39.7400, -73.3950], [-39.7408, -73.3947], [-39.7407, -73.3960], [-39.7399, -73.3962], [-39.7400, -73.3950]]}
CANALES = [
    {"version": 1, "generado": "2026-12-07T02:00:00Z", "playa": "Curiñanco",
     "pasada": {"fecha": "2026-12-03", "hora_utc": "2026-12-03T14:53:57Z", "id": "S2B_18HXB_20261203_0_L2A"},
     "fechas_usadas": ["2026-12-03", "2026-11-28", "2026-11-13", "2026-11-08", "2026-10-24"], "fechas_descartadas": [],
     "pozones": [pozon(2, 2.16, 83, "marcado en la última pasada y se repite", 5),
                 pozon(3, 0.85, 67, "marcado en la última pasada, aparece y desaparece", 2),
                 pozon(1, 3.86, 90, "marcado en la última pasada y se repite", 4)],
     "archivos": {"kmz": "ultimo.kmz", "imagen": "ultimo.png", "revision": "revision.png"}},
    {"version": 1, "generado": "2026-12-08T02:00:00Z", "playa": "Curiñanco",
     "pasada": {"fecha": "2026-12-08", "hora_utc": "2026-12-08T14:53:57Z", "id": "S2C_18HXB_20261208_0_L2A"},
     "fechas_usadas": ["2026-12-08", "2026-12-03", "2026-11-28"], "fechas_descartadas": [],
     "pozones": [pozon(1, 2.16, 88, "marcado en la última pasada y se repite", 3),
                 pozon(2, 4.33, 71, "marcado en la última pasada y se repite", 3)],
     "archivos": {"kmz": "ultimo.kmz", "imagen": "ultimo.png", "revision": "revision.png"}},
]
gh = {"datos": 0, "consultas_runs": 0, "dispatch": []}
CORS = {"Access-Control-Allow-Origin": "*"}


def github(route):
    req, url = route.request, route.request.url
    if req.method == "OPTIONS":
        return route.fulfill(status=204, headers={**CORS, "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "GET,POST"})
    if "/contents/ultimo.json" in url:
        return route.fulfill(json=CANALES[gh["datos"]], headers=CORS)
    if url.endswith("/dispatches") and req.method == "POST":
        gh["dispatch"].append((req.headers.get("authorization"), req.post_data))
        return route.fulfill(status=204, body="", headers=CORS)
    if "/actions/workflows/canales.yml/runs" in url:
        gh["consultas_runs"] += 1
        creado = datetime.fromtimestamp(time.time() + 60, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        listo = gh["consultas_runs"] >= 2
        if listo:
            gh["datos"] = 1
        run = {"id": 1, "created_at": creado, "status": "completed" if listo else "in_progress",
               "conclusion": "success" if listo else None, "html_url": "https://github.com/x/runs/1"}
        return route.fulfill(json={"total_count": 1, "workflow_runs": [run]}, headers=CORS)
    return route.fulfill(status=404, body="", headers=CORS)


def mareografo(route):
    q = parse_qs(urlparse(route.request.url).query)
    a = datetime.strptime(q["timestart"][0], "%Y-%m-%dT%H:%M").replace(tzinfo=timezone.utc).timestamp()
    b = min(datetime.strptime(q["timestop"][0], "%Y-%m-%dT%H:%M").replace(tzinfo=timezone.utc).timestamp(), time.time() - 420)
    rows, t = [], a
    while t <= b:
        h = tide.height(model, t / 86400 + 2440587.5) + CERO + SURGE + 0.01 * math.sin(t / 97)
        s = datetime.fromtimestamp(t, timezone.utc).strftime("%Y-%m-%d %H:%M:%S")
        rows.append({"slevel": round(h, 3), "stime": s, "sensor": "rad"})
        rows.append({"slevel": round(h - 2.9, 3), "stime": s, "sensor": "prs"})
        t += 60
    route.fulfill(json=rows, headers={"Access-Control-Allow-Origin": "*"})


errors = []
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome")
    for name, scheme in (("claro", "light"), ("oscuro", "dark")):
        ctx = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2,
                            timezone_id="America/Santiago", locale="es-CL", color_scheme=scheme)
        pg = ctx.new_page()
        pg.on("console", lambda msg: msg.type == "error" and errors.append(msg.text))
        pg.on("pageerror", lambda e: errors.append(str(e)))
        pedidos = []

        def anotar(req):
            if "ioc-sealevelmonitoring" in req.url:
                q = parse_qs(urlparse(req.url).query)
                f = lambda k: datetime.strptime(q[k][0], "%Y-%m-%dT%H:%M").timestamp()
                pedidos.append(round((f("timestop") - f("timestart")) / 60))
        pg.on("request", anotar)
        pg.clock.install()
        if not REAL:
            pg.route("https://api.open-meteo.com/**", lambda r: r.fulfill(json=forecast))
            pg.route("https://marine-api.open-meteo.com/**", lambda r: r.fulfill(json=marine))
            pg.route("https://www.ioc-sealevelmonitoring.org/**", mareografo)
            gh.update(datos=0, consultas_runs=0, dispatch=[])
            pg.route("https://api.github.com/**", github)
            pg.route("https://raw.githubusercontent.com/**", github)
        pg.goto("http://127.0.0.1:8765/index.html")
        pg.wait_for_selector("#svgDia")
        pg.wait_for_selector(".mareografo", timeout=20000)
        pg.wait_for_timeout(800)
        box = pg.locator("#svgDia").bounding_box()
        pg.mouse.click(box["x"] + box["width"] * 0.3, box["y"] + box["height"] * 0.4)
        pg.screenshot(path=str(out / f"app-{name}-arriba.png"))
        pg.screenshot(path=str(out / f"app-{name}-completa.png"), full_page=True)
        if name == "oscuro" and not REAL:
            pg.locator("#canales").screenshot(path=str(out / "canales-oscuro.png"))
        if name == "claro":
            leer = """() => ({
                titulo: document.getElementById('tituloDia').textContent,
                extremos: document.getElementById('extremosDia').innerText,
                ventanas: document.getElementById('ventanas').innerText,
                ahora: document.getElementById('ahora').innerText,
                tip: document.getElementById('tip').innerText,
                calib: document.getElementById('calibracion').innerText,
                bitacora: document.getElementById('bitacora').innerText,
                precision: document.getElementById('txtPrecision').textContent
            })"""
            info = pg.evaluate(leer)
            print(json.dumps(info, ensure_ascii=False, indent=1))
            if not REAL:
                assert "12 cm más alto" in info["ahora"] or "11 cm más alto" in info["ahora"] or "13 cm más alto" in info["ahora"], info["ahora"]
            # pozones de Curiñanco: ordenados de mayor a menor calidad, y botón "Nueva pasada"
            pg.wait_for_selector("#cnLista .pozon")
            assert pg.locator("#canales").is_visible()
            calidades = [int(x) for x in pg.locator("#cnLista .pill").all_text_contents()]
            print("pozones (calidad):", calidades, "·", pg.locator("#cnInfo").inner_text())
            assert calidades == sorted(calidades, reverse=True), calidades
            if not REAL:
                primero = pg.locator("#cnLista .pozon").first.inner_text()
                assert calidades == [90, 83, 67] and "km 3,9" in primero, primero
                assert "km 3,82–3,91" in primero and "90 m de ancho" in primero and "120 m mar adentro" in primero, primero
                pg.locator("#canales").screenshot(path=str(out / "canales-claro.png"))
                pg.click("#cnBoton")
                assert "pega primero" in pg.locator("#cnEstado").inner_text()
                pg.fill("#cnTokenIn", "github_pat_prueba")
                pg.click("#cnTokenOk")
                pg.click("#cnBoton")
                pg.wait_for_function("document.getElementById('cnEstado').textContent.indexOf('Analizando') >= 0", timeout=10000)
                print("botón:", pg.locator("#cnEstado").inner_text())
                assert gh["dispatch"] and gh["dispatch"][0][0] == "Bearer github_pat_prueba", gh["dispatch"]
                assert pg.locator("#cnBoton").is_disabled()
                pg.clock.fast_forward(11000)
                pg.wait_for_function("document.getElementById('cnEstado').textContent.indexOf('Ranking actualizado') >= 0", timeout=10000)
                print("botón:", pg.locator("#cnEstado").inner_text(), "·", pg.locator("#cnInfo").inner_text())
                calidades = [int(x) for x in pg.locator("#cnLista .pill").all_text_contents()]
                assert calidades == [88, 71] and "8 dic" in pg.locator("#cnInfo").inner_text(), calidades
                assert not pg.locator("#cnBoton").is_disabled()
                pg.locator("#canales").screenshot(path=str(out / "canales-claro-actualizado.png"))
            n0 = len(pedidos)
            pg.clock.fast_forward("05:10")
            pg.wait_for_timeout(1500)
            print("minutos pedidos al mareógrafo: al abrir", pedidos[:n0], "· al refrescar", pedidos[n0:])
            assert pedidos[n0:] and all(x < 60 for x in pedidos[n0:]), pedidos
            pg.click("#prev")
            pg.wait_for_selector("#extremosDia th:has-text('Medido')", timeout=20000)
            print("ayer:", pg.locator("#extremosDia").inner_text().replace("\n", " | "))
            pg.screenshot(path=str(out / "app-claro-ayer.png"))
            pg.click("#hoy")
            for lugar in ("mehuin", "hueicolla"):
                pg.select_option("#lugar", lugar)
                pg.wait_for_timeout(300)
                print(lugar + ":", pg.locator("#extremosDia").inner_text().replace("\n", " | "))
                assert pg.locator("#canales").is_hidden(), "la tarjeta de pozones solo va en Curiñanco"
            pg.select_option("#lugar", "curinanco")
            assert pg.locator("#canales").is_visible()
            f = pg.locator("#formCaptura")
            # salida sin pique
            f.locator("[name=fecha]").fill("2026-12-02")
            f.locator("[name=desde]").fill("17:00")
            f.locator("[name=hasta]").fill("21:00")
            f.locator("button[type=submit]").click()
            pg.wait_for_timeout(500)
            print("con salida sin pique:", pg.locator("#calibracion").inner_text())
            # salida con dos capturas con hora; la segunda queda fuera del tramo y debe estirar el 'hasta'
            f.locator("[name=fecha]").fill("2026-12-03")
            f.locator("[name=desde]").fill("19:00")
            pg.click("#addCaptura")
            pg.click("#addCaptura")
            filas = pg.locator("#filasCaptura .fila-cap")
            filas.nth(0).locator(".capHora").fill("19:40")
            filas.nth(1).locator(".capHora").fill("20:10")
            filas.nth(0).locator(".capKg").fill("4,5")
            f.locator("[name=hasta]").fill("20:30")
            filas.nth(1).locator(".capHora").fill("20:50")
            filas.nth(1).locator(".capHora").dispatch_event("change")
            assert f.locator("[name=hasta]").input_value() == "20:50", f.locator("[name=hasta]").input_value()
            # el borrador sobrevive a recargar la página
            pg.reload()
            pg.wait_for_selector("#svgDia")
            assert pg.locator("#filasCaptura .fila-cap").count() == 2, "se perdió el borrador"
            f.locator("button[type=submit]").click()
            pg.wait_for_timeout(500)
            assert pg.locator("#filasCaptura .fila-cap").count() == 0
            print("con horas exactas:", pg.locator("#calibracion").inner_text())
            reg = pg.locator(".reg", has_text="3 dic").first.inner_text().replace("\n", " | ")
            print("registro 3 dic:", reg)
            assert "19:40" in reg and "20:50" in reg and "4,5 kg" in reg, reg
            # editar la salida semilla y ponerle hora a la primera corvina
            pg.click("button[data-edit='r-2026-12-01']")
            assert pg.locator("#filasCaptura .fila-cap").count() == 2
            pg.locator("#filasCaptura .fila-cap").nth(0).locator(".capHora").fill("19:20")
            f.locator("button[type=submit]").click()
            pg.wait_for_timeout(500)
            reg = pg.locator(".reg", has_text="1 dic").first.inner_text().replace("\n", " | ")
            print("semilla editada:", reg)
            assert "19:20" in reg and "sin hora" in reg and "2 corvinas" in reg, reg
            assert pg.locator(".reg").count() == 3, pg.locator(".reg").count()
            print("calibración final:", pg.locator("#calibracion").inner_text())
            pg.fill("#fecha", "2026-12-03")
            pg.dispatch_event("#fecha", "change")
            pg.wait_for_timeout(400)
            print("marcas de captura en el gráfico del 3 dic:", pg.locator("#svgDia circle title").all_text_contents())
            pg.screenshot(path=str(out / "app-claro-bitacora.png"), full_page=True)
        ctx.close()
    b.close()
srv.shutdown()
print("errores de consola:", errors or "ninguno")
sys.exit(1 if errors else 0)
