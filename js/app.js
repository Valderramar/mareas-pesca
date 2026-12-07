/* Interfaz: tabla de mareas, gráfico del día, mareógrafo, índice de piques, clima y bitácora. */
(function () {
  'use strict';
  var HOUR = T.HOUR, DAY = T.DAY, MIN = 60000;
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); };
  var num = function (x, d) { return x.toFixed(d === undefined ? 2 : d).replace('.', ','); };

  var MODELO = window.MODELO_CORRAL;
  var CERO = MODELO.mareografo ? MODELO.mareografo.cero_m : null;
  var METEO = MODELO.meteo || null;

  // El modelo reproduce el mareógrafo de Corral. Cada playa es un puerto secundario: offsetMin y escala salen de
  // comparar su tabla con la de Corral en tablademareas (diciembre de 2026, promedio de pleamar y bajamar).
  var LUGARES = {
    mehuin: { nombre: 'Mehuín', lat: -39.4321, lon: -73.2158, offsetMin: -9, escala: 0.94 },
    maiquillahue: { nombre: 'Maiquillahue', lat: -39.4636, lon: -73.2626, offsetMin: -8, escala: 0.94 },
    pilolcura: { nombre: 'Pilolcura', lat: -39.6696, lon: -73.3542, offsetMin: -5, escala: 0.95 },
    curinanco: { nombre: 'Curiñanco', lat: -39.7423, lon: -73.3941, offsetMin: -4, escala: 0.95 },
    calfuco: { nombre: 'Calfuco', lat: -39.7872, lon: -73.3895, offsetMin: -4, escala: 0.95 },
    niebla: { nombre: 'Niebla / Los Molinos', lat: -39.8712, lon: -73.3958, offsetMin: -1, escala: 0.99 },
    corral: { nombre: 'Corral (mareógrafo)', lat: -39.8866, lon: -73.4275, offsetMin: 0, escala: 1 },
    chaihuin: { nombre: 'Chaihuín', lat: -39.9542, lon: -73.5881, offsetMin: 8, escala: 1.17 },
    hueicolla: { nombre: 'Hueicolla', lat: -40.1606, lon: -73.6632, offsetMin: 20, escala: 1.43 }
  };
  var K_AJ = 'mareas.ajustes.v1', K_BIT = 'mareas.bitacora.v1', K_LUGAR = 'mareas.lugar.v1';

  var SEMILLA = [{
    id: 'r-2026-12-01', fecha: '2026-12-01', desde: '19:00', hasta: '20:00', lugar: 'curinanco',
    especie: 'corvina', cantidad: 2, perdidas: 2, pesos: [3, 6], carnada: '',
    notas: 'Una más grande cortó la araña y otra salió mal enganchada.'
  }];

  function load(k, def) { try { var v = localStorage.getItem(k); return v === null ? def : JSON.parse(v); } catch (e) { return def; } }
  function save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* modo privado */ } }

  function defaultsAjustes() {
    var d = JSON.parse(JSON.stringify(Bite.DEFAULTS));
    d.offsetMinUser = 0; d.offsetMUser = 0; d.usarBitacora = true; d.especie = 'corvina';
    return d;
  }

  var S = {
    lugarId: load(K_LUGAR, 'curinanco'),
    gps: null,
    day: T.dayStartOf(Date.now()),
    weather: null,
    obs: null,
    obsHoy: null,
    editId: null,
    ajustes: Object.assign(defaultsAjustes(), load(K_AJ, {})),
    bitacora: load(K_BIT, null)
  };
  if (!S.bitacora) { S.bitacora = SEMILLA.slice(); save(K_BIT, S.bitacora); }
  if (!LUGARES[S.lugarId]) S.lugarId = 'curinanco';

  function lugar() {
    if (S.lugarId === 'gps' && S.gps) return S.gps;
    return LUGARES[S.lugarId] || LUGARES.curinanco;
  }

  function distKm(a, b) {
    var R = 6371, r = Math.PI / 180;
    var dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
    var x = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * R * Math.asin(Math.sqrt(x));
  }

  function cercano(p) {
    var best = null;
    Object.keys(LUGARES).forEach(function (k) {
      var d = distKm(p, LUGARES[k]);
      if (!best || d < best.d) best = { id: k, L: LUGARES[k], d: d };
    });
    return best;
  }

  /** Lugar de un registro: id conocido o "lat,lon" del GPS (usa la marea de la playa más cercana). */
  function lugarDe(id) {
    if (LUGARES[id]) return LUGARES[id];
    var m = /^(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)$/.exec(id || '');
    if (!m) return LUGARES.curinanco;
    var p = { lat: +m[1], lon: +m[2] }, c = cercano(p);
    return { nombre: 'cerca de ' + c.L.nombre, lat: p.lat, lon: p.lon, offsetMin: c.L.offsetMin, escala: c.L.escala };
  }

  function predFor(L) {
    var A = S.ajustes;
    return new Tide.Predictor(MODELO, { offsetMin: L.offsetMin + (+A.offsetMinUser || 0), offsetM: +A.offsetMUser || 0, escala: L.escala || 1 });
  }
  var predCorral = new Tide.Predictor(MODELO);

  // ---------- cálculo ----------
  var C = null;
  var memoEx = {};

  function compute() {
    var L = lugar(), A = S.ajustes;
    var pred = predFor(L);
    var today = T.dayStartOf(Date.now());
    var t0 = Math.min(S.day, today) - DAY, t1 = Math.max(S.day, today) + 9 * DAY;
    var extremes = pred.extremes(t0, t1);
    var sunDays = [];
    for (var d = T.addDays(Math.min(S.day, today), -1); d < t1; d = T.addDays(d, 1)) {
      var sd = Astro.sunDay(d, L.lat, L.lon);
      sd.start = d; sd.end = T.addDays(d, 1);
      sunDays.push(sd);
    }
    var moon = Astro.moonEvents(t0, t1, L.lat, L.lon);
    var params = JSON.parse(JSON.stringify(A));
    var regs = registrosMs();
    var cal = Bite.calibrate(regs, function (mid, horas, r) {
      var Lr = lugarDe(r.lugar), key = r.id + '|' + r.fecha + r.desde + r.hasta + '|' + Lr.offsetMin + '|' + Lr.escala + '|' + A.offsetMinUser + '|' + A.offsetMUser;
      if (!memoEx[key]) memoEx[key] = predFor(Lr).extremes(mid - (horas / 2 + 9) * HOUR, mid + (horas / 2 + 9) * HOUR);
      return memoEx[key];
    }, A, A.especie, A.mareaMu);
    if (A.usarBitacora && cal.registros > 0) params.mareaMu = cal.mu;
    C = { pred: pred, extremes: extremes, sunDays: sunDays, moon: moon, weather: S.weather, params: params, cal: cal, L: L, regs: regs };
  }

  /** Capturas de un registro: [{hora, kg}]. Los registros antiguos solo traen cantidad y pesos. */
  function capturasDe(r) {
    if (Array.isArray(r.capturas)) return r.capturas;
    var out = [];
    for (var i = 0; i < (+r.cantidad || 0); i++) out.push({ hora: '', kg: r.pesos && +r.pesos[i] > 0 ? +r.pesos[i] : null });
    return out;
  }

  /** Hora HH:MM de una salida que empezó en `fecha` a las desdeMs (pasada la medianoche cae al día siguiente). */
  function horaEnSalida(fecha, desdeMs, hhmm) {
    var t = T.fromLocal(fecha, hhmm);
    return t < desdeMs - 6 * HOUR ? t + DAY : t;
  }

  function registrosMs() {
    return S.bitacora.map(function (r) {
      var a = T.fromLocal(r.fecha, r.desde), b = T.fromLocal(r.fecha, r.hasta);
      if (b < a) b += DAY;
      var caps = capturasDe(r);
      var capMs = caps.filter(function (c) { return c.hora; }).map(function (c) { return horaEnSalida(r.fecha, a, c.hora); });
      return Object.assign({}, r, { desdeMs: a, hastaMs: b, caps: caps, capMs: capMs, cantidad: caps.length });
    });
  }

  /** Contexto del índice para un instante cualquiera en un lugar (bitácora con fechas antiguas). */
  function ctxEn(ms, L) {
    var pred = predFor(L), d0 = T.dayStartOf(ms), sunDays = [];
    for (var d = T.addDays(d0, -1); d <= T.addDays(d0, 1); d = T.addDays(d, 1)) {
      var sd = Astro.sunDay(d, L.lat, L.lon);
      sd.start = d; sd.end = T.addDays(d, 1);
      sunDays.push(sd);
    }
    var w = S.weather && ms >= S.weather.t[0] && ms <= S.weather.t[S.weather.t.length - 1] ? S.weather : null;
    return {
      pred: pred, extremes: pred.extremes(ms - 18 * HOUR, ms + 18 * HOUR), sunDays: sunDays,
      moon: Astro.moonEvents(ms - DAY, ms + DAY, L.lat, L.lon), weather: w, params: C.params
    };
  }

  function score(ms) { return Bite.scoreAt(ms, C); }

  function seriesFor(a, b, stepMin) {
    var out = [];
    for (var t = a; t <= b; t += stepMin * MIN) { var s = score(t); s.t = t; out.push(s); }
    return out;
  }

  function lvl(v) { return v >= 75 ? 3 : v >= 55 ? 2 : v >= 35 ? 1 : 0; }
  function pill(v) { return '<span class="pill lvl-' + lvl(v) + '">' + v + ' · ' + Bite.label(v) + '</span>'; }
  function hm(h) { var a = Math.abs(h), m = Math.round(a * 60); return (h < 0 ? '−' : '+') + Math.floor(m / 60) + ':' + T.pad(m % 60); }
  function cm(x) { return (x >= 0 ? '+' : '−') + Math.round(Math.abs(x) * 100) + ' cm'; }

  // ---------- mareógrafo ----------
  /** Lleva el nivel medido en Corral al lugar elegido (mismo desfase y escala que la tabla). */
  function obsEnLugar(o, L) {
    if (!o) return null;
    var sh = (L.offsetMin || 0) * MIN, k = L.escala || 1;
    return { t: o.t.map(function (t) { return t + sh; }), h: o.h.map(function (h) { return h * k; }) };
  }

  function estadoMareografo() {
    var o = S.obsHoy;
    if (!o || !o.t.length) return null;
    var i = o.t.length - 1, t = o.t[i];
    if (Date.now() - t > 3 * HOUR) return null;
    return { t: t, h: o.h[i], tabla: predCorral.height(t), res: Obs.residuo(o, predCorral, 2) };
  }

  /** Diferencia esperada entre el mar y la tabla en Corral (m) para un instante futuro: efecto de la presión
   * pronosticada más lo que el mareógrafo marca hoy y la presión no explica, que se desvanece en ~3 días. */
  function esperado(t) {
    var mg = estadoMareografo(), w = S.weather, k = METEO ? METEO.cm_por_hPa / 100 : 0;
    var pres = function (x) { return w && METEO ? Weather.at(w, 'presion', x) : null; };
    var P = pres(t), s = P === null ? null : k * (P - METEO.presion_ref_hPa);
    if (mg && mg.res !== null && t >= mg.t) {
      var P0 = pres(mg.t), resto = mg.res - (P0 === null || s === null ? 0 : k * (P0 - METEO.presion_ref_hPa));
      s = (s === null ? 0 : s) + resto * Math.exp(-(t - mg.t) / ((METEO ? METEO.tau_h : 72) * HOUR));
    }
    return s;
  }

  function medido(e) {
    if (!S.obs) return null;
    var L = C.L, shift = (L.offsetMin + (+S.ajustes.offsetMinUser || 0)) * MIN;
    var x = Obs.extremo(S.obs, e.t - shift, e.tipo);
    if (!x) return null;
    return { t: x.t + (L.offsetMin || 0) * MIN, h: x.h * (L.escala || 1) };
  }

  // ---------- render ----------
  function render() {
    compute();
    renderAhora();
    renderDia();
    renderSemana();
    renderClima();
    renderBitacora();
    if (window.Canales) Canales.mostrar(S.lugarId);
    $('fecha').value = T.dayKey(S.day);
    $('pie').textContent = 'Hora de Chile (' + T.utcLabel(Date.now()) + ') · modelo ajustado al mareógrafo de Corral · no apto para navegación';
  }

  function renderAhora() {
    var now = Date.now(), p = C.pred, h = p.height(now), sl = p.slope(now);
    var next = C.extremes.filter(function (e) { return e.t > now; }).slice(0, 2);
    var s = score(now), mg = estadoMareografo(), k = C.L.escala || 1, hayEsp = false;
    var html = '<div class="ahora">' +
      '<div><div class="lbl">Ahora ' + T.hm(now) + '</div><div class="big">' + num(h) + ' m</div><div>' +
      (Math.abs(sl) < 0.02 ? 'estoa (casi quieta)' : sl > 0 ? '↑ subiendo' : '↓ bajando') + '</div></div>';
    next.forEach(function (e) {
      var sx = esperado(e.t), esp = sx !== null && Math.abs(sx) >= 0.05;
      if (esp) hayEsp = true;
      html += '<div><div class="lbl">' + (e.tipo === 'H' ? 'Pleamar' : 'Bajamar') + ' en ' + T.dur(e.t - now) + '</div>' +
        '<div class="big">' + T.hm(e.t) + '</div><div>' + num(e.h, 1) + ' m' +
        (esp ? ' <span class="muted small">(~' + num(e.h + sx * k, 1) + ')</span>' : '') + '</div></div>';
    });
    html += '</div><div class="row" style="justify-content:center">Índice de piques ahora: ' + pill(s.total) + '</div>';
    if (s.aviso) html += '<div class="aviso" style="text-align:center">⚠ ' + esc(s.aviso) + '</div>';
    if (mg) {
      var hace = Math.round((now - mg.t) / MIN);
      var dif = mg.res === null ? '' : Math.abs(mg.res) < 0.05 ? 'calza con la tabla.' :
        'el mar está <b>' + Math.round(Math.abs(mg.res) * 100) + ' cm ' + (mg.res > 0 ? 'más alto' : 'más bajo') + '</b> que la tabla.';
      if (hayEsp) dif += ' Entre paréntesis, la altura esperada con esa diferencia y la presión pronosticada.';
      html += '<p class="mareografo"><span class="dot"></span>Mareógrafo de Corral, ' + T.hm(mg.t) + (hace > 15 ? ' (hace ' + T.dur(now - mg.t) + ')' : '') +
        ': ' + num(mg.h) + ' m medido, ' + num(mg.tabla) + ' m en la tabla; ' + dif + '</p>';
    }
    if (S.lugarId === 'gps' && S.gps && S.gps.lejos) {
      html += '<p class="aviso">Estás a ' + Math.round(S.gps.dist) + ' km de la playa más cercana de la lista: la marea puede no servir ahí. Sol, luna y clima sí son de tu posición.</p>';
    }
    $('ahora').innerHTML = html;
  }

  function dayExtremes(d0, d1) { return C.extremes.filter(function (e) { return e.t >= d0 && e.t < d1; }); }
  function sunOf(d0) { return C.sunDays.filter(function (s) { return s.start === d0; })[0]; }

  function renderDia() {
    var d0 = S.day, d1 = T.addDays(d0, 1);
    var ex = dayExtremes(d0, d1);
    var series = seriesFor(d0, d1, 10);
    var coef = C.pred.coefficient(C.extremes.filter(function (e) { return e.t >= d0 - 6 * HOUR && e.t < d1 + 6 * HOUR; }));
    $('tituloDia').innerHTML = esc(T.dateLabel(d0 + 12 * HOUR)) + ' · ' + esc(C.L.nombre) + ' <span class="muted small">coef. ' + coef + '</span>';
    var obs = obsEnLugar(S.obs, C.L);
    drawChart(d0, d1, series, ex, obs);

    var w = Bite.windows(series, 3);
    $('ventanas').innerHTML = w.map(function (x) {
      return '<div class="ventana"><div><b>' + T.hm(x.start) + '–' + T.hm(x.end + 10 * MIN) + '</b> <span class="muted small">máx. ' + T.hm(x.peakT) + '</span></div>' + pill(x.peak) + '</div>';
    }).join('');

    var now = Date.now(), k = C.L.escala || 1;
    var med = ex.map(medido), esp = ex.map(function (e) { return e.t > now ? esperado(e.t) : null; });
    var hayMed = med.some(Boolean), hayEsp = esp.some(function (x) { return x !== null; });
    var col = hayMed || hayEsp;
    $('extremosDia').innerHTML = '<table><tr><th>Hora</th><th>Marea</th><th class="num">Tabla</th>' + (col ? '<th class="num">' + (hayMed ? 'Medido' : 'Esperado') + (hayMed && hayEsp ? ' / esperado' : '') + '</th>' : '') + '</tr>' + ex.map(function (e, i) {
      var m = med[i], x = esp[i], celda = '';
      if (m) celda = T.hm(m.t) + '<br><span class="muted small">' + num(m.h, 2) + ' m</span>';
      else if (x !== null) celda = '≈ ' + num(e.h + x * k, 2) + ' m';
      return '<tr><td>' + T.hm(e.t) + '</td><td>' + (e.tipo === 'H' ? 'Pleamar' : 'Bajamar') + '</td><td class="num">' + num(e.h, 2) + ' m</td>' +
        (col ? '<td class="num">' + celda + '</td>' : '') + '</tr>';
    }).join('') + '</table>' +
      (hayMed ? '<p class="muted small">Medido: mareógrafo de Corral, llevado a este lugar con el mismo desfase de la tabla. La hora es el centro del tramo en que el agua estuvo a menos de 3 cm del máximo o mínimo.</p>' : '') +
      (hayEsp ? '<p class="muted small">Esperado: la tabla más el efecto de la presión pronosticada (' + num(Math.abs(METEO ? METEO.cm_por_hPa : 1.4), 1) +
        ' cm por hPa) y de la diferencia que marca hoy el mareógrafo. La hora no cambia.</p>' : '');

    var sun = sunOf(d0), mp = Astro.moonPhase(d0 + 12 * HOUR);
    var mev = C.moon.filter(function (m) { return m.t >= d0 && m.t < d1; });
    var nombres = { sale: 'Sale la luna', pone: 'Se pone la luna', culmina: 'Luna arriba (mayor)', anticulmina: 'Luna abajo (mayor)' };
    var rows = [];
    if (sun) {
      rows.push([sun.dawn, 'Primera luz']); rows.push([sun.sunrise, 'Sale el sol']);
      rows.push([sun.sunset, 'Se pone el sol']); rows.push([sun.dusk, 'Última luz']);
    }
    mev.forEach(function (m) { rows.push([m.t, nombres[m.tipo]]); });
    rows = rows.filter(function (r) { return isFinite(r[0]); }).sort(function (a, b) { return a[0] - b[0]; });
    $('astroDia').innerHTML = '<table>' + rows.map(function (r) { return '<tr><td>' + T.hm(r[0]) + '</td><td>' + r[1] + '</td></tr>'; }).join('') +
      '<tr><td colspan="2">' + mp.name + ' · ' + Math.round(mp.fraction * 100) + '% iluminada</td></tr></table>';
  }

  function drawChart(d0, d1, series, ex, obs) {
    var W = 360, Hh = 200, L = 30, R = 8, Tp = 18, PH = 120, x0 = L, xw = W - L - R;
    var alturas = series.map(function (p) { return C.pred.height(p.t); });
    var enDia = [];
    if (obs) obs.t.forEach(function (t, i) { if (t >= d0 && t <= d1) enDia.push([t, obs.h[i]]); });
    var futuro = [];
    for (var tf = Math.max(d0, Date.now()); tf <= d1; tf += 20 * MIN) {
      var sx = esperado(tf);
      if (sx === null) { futuro = []; break; }
      futuro.push([tf, C.pred.height(tf) + sx * (C.L.escala || 1)]);
    }
    var hs = alturas.concat(enDia.map(function (p) { return p[1]; }), futuro.map(function (p) { return p[1]; }));
    var ymax = Math.max(2.2, Math.ceil((Math.max.apply(null, hs) + 0.25) * 2) / 2);
    var ymin = Math.min(-0.3, Math.floor((Math.min.apply(null, hs) - 0.15) * 2) / 2);
    var X = function (t) { return x0 + (t - d0) / (d1 - d0) * xw; };
    var Y = function (h) { return Tp + (ymax - h) / (ymax - ymin) * PH; };
    var s = '<svg viewBox="0 0 ' + W + ' ' + Hh + '" width="100%" role="img" aria-label="Curva de marea e índice de piques" id="svgDia">';
    var sun = sunOf(d0);
    if (sun) {
      s += '<rect x="' + x0 + '" y="' + Tp + '" width="' + Math.max(0, X(sun.sunrise) - x0) + '" height="' + PH + '" fill="var(--night)"/>';
      s += '<rect x="' + X(sun.sunset) + '" y="' + Tp + '" width="' + Math.max(0, x0 + xw - X(sun.sunset)) + '" height="' + PH + '" fill="var(--night)"/>';
    }
    for (var hgt = Math.ceil(ymin * 2) / 2; hgt <= ymax; hgt += 0.5) {
      s += '<line x1="' + x0 + '" x2="' + (x0 + xw) + '" y1="' + Y(hgt) + '" y2="' + Y(hgt) + '" stroke="var(--line)" stroke-width="0.6"/>';
      s += '<text x="' + (x0 - 4) + '" y="' + (Y(hgt) + 3) + '" font-size="8" text-anchor="end" fill="var(--muted)">' + num(hgt, 1) + '</text>';
    }
    var pts = series.map(function (p, i) { return X(p.t).toFixed(1) + ',' + Y(alturas[i]).toFixed(1); });
    s += '<path d="M' + X(d0) + ',' + Y(ymin) + ' L' + pts.join(' L') + ' L' + X(d1) + ',' + Y(ymin) + ' Z" fill="var(--water-fill)"/>';
    s += '<path d="M' + pts.join(' L') + '" fill="none" stroke="var(--water)" stroke-width="2"/>';
    if (enDia.length > 1) {
      var tramos = [], cur = [];
      enDia.forEach(function (p, i) {
        if (i && p[0] - enDia[i - 1][0] > 15 * MIN) { tramos.push(cur); cur = []; }
        if (i % 3 === 0 || i === enDia.length - 1) cur.push(X(p[0]).toFixed(1) + ',' + Y(p[1]).toFixed(1));
      });
      tramos.push(cur);
      tramos.forEach(function (tr) { if (tr.length > 1) s += '<path d="M' + tr.join(' L') + '" fill="none" stroke="var(--obs)" stroke-width="1.6"/>'; });
    }
    if (futuro.length > 1) {
      s += '<path d="M' + futuro.map(function (p) { return X(p[0]).toFixed(1) + ',' + Y(p[1]).toFixed(1); }).join(' L') +
        '" fill="none" stroke="var(--obs)" stroke-width="1.3" stroke-dasharray="4 3"/>';
    }
    var capturas = 0;
    C.regs.forEach(function (r) {
      r.capMs.forEach(function (t) {
        if (t < d0 || t >= d1) return;
        capturas++;
        s += '<circle cx="' + X(t).toFixed(1) + '" cy="' + Y(C.pred.height(t)).toFixed(1) + '" r="4" fill="var(--good)" stroke="var(--card)" stroke-width="1.2">' +
          '<title>Captura ' + T.hm(t) + '</title></circle>';
      });
    });
    ex.forEach(function (e) {
      var up = e.tipo === 'H', x = X(e.t);
      var anchor = x < x0 + 16 ? 'start' : x > x0 + xw - 16 ? 'end' : 'middle';
      s += '<circle cx="' + x + '" cy="' + Y(e.h) + '" r="2.6" fill="var(--water)"/>';
      s += '<text x="' + x + '" y="' + (Y(e.h) + (up ? -6 : 12)) + '" font-size="8.5" text-anchor="' + anchor + '" fill="var(--ink)">' + T.hm(e.t) + '</text>';
    });
    var sy = Tp + PH + 8, sh = 14, step = xw * (10 * MIN) / (d1 - d0);
    series.forEach(function (p) {
      var o = 0.06 + 0.94 * Math.pow(p.total / 100, 1.6);
      s += '<rect x="' + X(p.t).toFixed(1) + '" y="' + sy + '" width="' + (step + 0.3).toFixed(2) + '" height="' + sh + '" fill="var(--accent)" fill-opacity="' + o.toFixed(2) + '"/>';
    });
    s += '<text x="' + (x0 - 4) + '" y="' + (sy + 10) + '" font-size="7.5" text-anchor="end" fill="var(--muted)">pique</text>';
    C.moon.forEach(function (m) {
      if (m.t < d0 || m.t >= d1 || (m.tipo !== 'culmina' && m.tipo !== 'anticulmina')) return;
      s += '<text x="' + X(m.t) + '" y="' + (Tp - 5) + '" font-size="9" text-anchor="middle" fill="var(--muted)">☾</text>';
    });
    for (var hr = 0; hr <= 24; hr += 3) {
      var tt = d0 + hr * HOUR;
      if (tt > d1) break;
      s += '<text x="' + X(tt) + '" y="' + (sy + sh + 12) + '" font-size="8.5" text-anchor="middle" fill="var(--muted)">' + hr + 'h</text>';
    }
    var now = Date.now();
    if (now >= d0 && now < d1) {
      s += '<line x1="' + X(now) + '" x2="' + X(now) + '" y1="' + Tp + '" y2="' + (sy + sh) + '" stroke="#d64541" stroke-width="1.4"/>';
    }
    s += '<line id="cursor" x1="0" x2="0" y1="' + Tp + '" y2="' + (sy + sh) + '" stroke="var(--ink)" stroke-width="0.8" stroke-dasharray="2 2" visibility="hidden"/>';
    s += '<rect id="hit" x="' + x0 + '" y="0" width="' + xw + '" height="' + Hh + '" fill="transparent"/></svg>';
    if (enDia.length > 1 || futuro.length > 1 || capturas) {
      s += '<div class="leyenda"><span><i class="ln tabla"></i>tabla</span>' +
        (enDia.length > 1 ? '<span><i class="ln medido"></i>medido (mareógrafo de Corral)</span>' : '') +
        (futuro.length > 1 ? '<span><i class="ln esperado"></i>esperado (presión y mareógrafo)</span>' : '') +
        (capturas ? '<span><i class="pt"></i>captura de la bitácora</span>' : '') + '</div>';
    }
    $('grafico').innerHTML = s;

    var svg = $('svgDia');
    var onMove = function (ev) {
      var r = svg.getBoundingClientRect();
      var x = (ev.clientX - r.left) / r.width * W;
      var t = d0 + Math.max(0, Math.min(1, (x - x0) / xw)) * (d1 - d0);
      var sc = score(t), h = C.pred.height(t), sl = C.pred.slope(t);
      var c = $('cursor'); c.setAttribute('x1', X(t)); c.setAttribute('x2', X(t)); c.setAttribute('visibility', 'visible');
      var p = sc.parts, f = function (v) { return v === undefined ? '–' : Math.round(v * 100); };
      var ho = obs ? Obs.at(obs, t) : null;
      $('tip').innerHTML = '<b>' + T.hm(t) + '</b> · ' + num(h) + ' m ' + (sl > 0.02 ? '↑' : sl < -0.02 ? '↓' : '≈') +
        (ho !== null ? ' <span class="small">(medido ' + num(ho) + ')</span>' : '') + ' · ' + pill(sc.total) +
        '<br><span class="small">marea ' + f(p.marea) + ' · amplitud ' + f(p.amplitud) + ' · luz ' + f(p.luz) + ' · solunar ' + f(p.solunar) + ' · clima ' + f(p.clima) + '</span>' +
        (sc.aviso ? '<br><span class="aviso">⚠ ' + esc(sc.aviso) + '</span>' : '');
    };
    svg.addEventListener('pointermove', onMove);
    svg.addEventListener('pointerdown', onMove);
  }

  function renderSemana() {
    var today = T.dayStartOf(Date.now()), html = '<table><tr><th>Día</th><th>Pleamares</th><th>Bajamares</th><th>Mejor ventana</th></tr>';
    for (var i = 0; i < 7; i++) {
      var d0 = T.addDays(today, i), d1 = T.addDays(d0, 1);
      var ex = dayExtremes(d0, d1);
      var coef = C.pred.coefficient(C.extremes.filter(function (e) { return e.t >= d0 - 6 * HOUR && e.t < d1 + 6 * HOUR; }));
      var w = Bite.windows(seriesFor(d0 + 4 * HOUR, d1, 15), 1)[0];
      var hw = ex.filter(function (e) { return e.tipo === 'H' && e.t > Date.now(); }).sort(function (a, b) { return b.h - a.h; })[0];
      var sx = hw ? esperado(hw.t) : null;
      var nivel = sx !== null && Math.abs(sx) >= 0.05 ? '<br><span class="muted small">mar ' + cm(sx * (C.L.escala || 1)) + '</span>' : '';
      var f = function (tipo) {
        return ex.filter(function (e) { return e.tipo === tipo; }).map(function (e) { return T.hm(e.t) + ' <span class="muted small">' + num(e.h, 1) + '</span>'; }).join('<br>');
      };
      html += '<tr data-day="' + d0 + '"' + (d0 === S.day ? ' class="sel"' : '') + ' style="cursor:pointer"><td><b>' + T.dateLabel(d0 + 12 * HOUR) +
        '</b><br><span class="muted small">coef. ' + coef + '</span>' + nivel + '</td><td>' + f('H') + '</td><td>' + f('L') + '</td><td>' +
        (w ? T.hm(w.start) + '–' + T.hm(w.end + 15 * MIN) + '<br>' + pill(w.peak) : '') + '</td></tr>';
    }
    html += '</table><p class="muted small">La ventana busca desde las 04:00. Toca un día para verlo arriba.</p>';
    $('semana').innerHTML = html;
    Array.prototype.forEach.call($('semana').querySelectorAll('tr[data-day]'), function (tr) {
      tr.addEventListener('click', function () { setDay(+tr.getAttribute('data-day')); window.scrollTo({ top: 0, behavior: 'smooth' }); });
    });
  }

  function renderClima() {
    var w = S.weather;
    if (!w) { $('clima').innerHTML = '<p class="muted">Sin pronóstico (sin conexión o cargando). El índice se calcula igual, sin este factor.</p>'; return; }
    var d0 = S.day, rows = '';
    var DIR = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];
    var dir = function (deg) { return deg === null ? '' : DIR[Math.round(deg / 45) % 8]; };
    var v = function (k, t, d) { var x = Weather.at(w, k, t); return x === null ? '–' : num(x, d); };
    for (var hr = 3; hr <= 24; hr += 3) {
      var t = d0 + hr * HOUR;
      if (t > w.t[w.t.length - 1]) break;
      var p0 = Weather.at(w, 'presion', t), p3 = Weather.at(w, 'presion', t - 3 * HOUR);
      var tend = p0 === null || p3 === null ? '' : p0 - p3 > 1 ? ' ↑' : p0 - p3 < -1 ? ' ↓' : ' =';
      rows += '<tr><td>' + T.hm(t) + '</td><td class="num">' + v('viento', t, 0) + ' ' + dir(Weather.at(w, 'dirViento', t)) +
        '<br><span class="muted small">ráf. ' + v('rafaga', t, 0) + '</span></td><td class="num">' + v('ola', t, 1) + ' m<br><span class="muted small">' +
        v('periodo', t, 0) + ' s ' + dir(Weather.at(w, 'dirSwell', t)) + '</span></td><td class="num">' + v('presion', t, 0) + tend + '</td></tr>';
    }
    if (!rows) { $('clima').innerHTML = '<p class="muted">No hay pronóstico para esta fecha (solo 7 días hacia adelante).</p>'; return; }
    var sst = Weather.at(w, 'tempMar', d0 + 15 * HOUR);
    $('clima').innerHTML = '<table><tr><th>Hora</th><th class="num">Viento km/h</th><th class="num">Ola</th><th class="num">Presión hPa</th></tr>' + rows + '</table>' +
      (sst !== null ? '<p class="small">Temperatura del mar (modelo): ' + num(sst, 1) + ' °C</p>' : '') +
      '<p class="muted small">Pronóstico Open-Meteo para el punto elegido; el oleaje es mar adentro, en la orilla cambia según la playa.</p>';
  }

  function pleamarCercana(ms, ex) {
    var hs = ex.filter(function (e) { return e.tipo === 'H'; });
    return hs.length ? hs.reduce(function (a, e) { return Math.abs(e.t - ms) < Math.abs(a.t - ms) ? e : a; }) : null;
  }

  function faseMarea(ms, ex) {
    var hw = pleamarCercana(ms, ex);
    return hw ? 'pleamar (' + T.hm(hw.t) + ') ' + hm((ms - hw.t) / HOUR) : '';
  }

  function plural(w, n) {
    if (n === 1 || !w) return w || '';
    return /[aeiouáéíóú]$/i.test(w) ? w + 's' : /s$/i.test(w) ? w : w + 'es';
  }

  function renderBitacora() {
    var regs = C.regs.slice().sort(function (a, b) { return b.desdeMs - a.desdeMs; });
    var cal = C.cal, esp = S.ajustes.especie;
    var capt = 0;
    C.regs.forEach(function (r) { if (!esp || !r.especie || r.especie.toLowerCase() === esp.toLowerCase()) capt += +r.cantidad || 0; });
    $('calibracion').innerHTML = cal.registros
      ? 'Según tu bitácora de ' + esc(esp) + ' (' + cal.registros + ' salida' + (cal.registros > 1 ? 's' : '') + ', ' + capt + ' ' + esc(plural(esp, capt)) +
        ' en ' + num(cal.horas, 1).replace(',0', '') + ' h de pesca' + (cal.conHora ? ', ' + cal.conHora + ' con hora exacta' : '') +
        (cal.sinPique ? ', ' + cal.sinPique + ' sin pique' : '') +
        '), el índice centra el mejor pique en <b>pleamar ' + hm(cal.mu) + ' h</b>' +
        (cal.sd !== null ? ' <span class="small">(± ' + Math.round(cal.sd * 60) + ' min de incertidumbre)</span>' : '') +
        (S.ajustes.usarBitacora ? '' : ' (desactivado en Ajustes)') + '.'
      : 'Registra tus salidas, también las sin pique, y el índice se ajustará a tu experiencia.';
    var kg = function (x) { return num(+x, 1).replace(',0', '') + ' kg'; };
    $('bitacora').innerHTML = regs.map(function (r) {
      var Lr = lugarDe(r.lugar), mid = (r.desdeMs + r.hastaMs) / 2, ctx = ctxEn(mid, Lr);
      var sc = Bite.scoreAt(mid, ctx);
      var caps = r.caps, n = caps.length, perd = +r.perdidas || 0;
      var conHora = caps.some(function (c) { return c.hora; });
      var pesos = caps.filter(function (c) { return c.kg; }).map(function (c) { return num(+c.kg, 1).replace(',0', ''); });
      var que = n || perd ? n + ' ' + esc(plural(r.especie, n)) : 'sin capturas (' + esc(r.especie) + ')';
      if (!conHora && pesos.length) que += ' · ' + pesos.join(' y ') + ' kg';
      var lista = '';
      if (conHora) {
        lista = '<div class="cap-lista">' + caps.map(function (c) {
          if (!c.hora) return 'sin hora' + (c.kg ? ' · ' + kg(c.kg) : '');
          var t = horaEnSalida(r.fecha, r.desdeMs, c.hora), hw = pleamarCercana(t, ctx.extremes);
          return '<b>' + esc(c.hora) + '</b>' + (c.kg ? ' · ' + kg(c.kg) : '') +
            (hw ? ' <span class="muted small">pleamar ' + hm((t - hw.t) / HOUR) + ' · índice ' + Bite.scoreAt(t, ctx).total + '</span>' : '');
        }).join('<br>') + '</div>';
      }
      return '<div class="reg' + (S.editId === r.id ? ' editando' : '') + '"><div><b>' + esc(T.dateLabel(r.desdeMs)) + '</b> ' + esc(r.desde) + '–' + esc(r.hasta) + ' · ' + esc(Lr.nombre) +
        '<br>' + que + (perd ? ' · ' + perd + ' perdida' + (perd > 1 ? 's' : '') : '') + (lista || '<br>') +
        '<span class="muted small">' + faseMarea(mid, ctx.extremes) + ' · índice ' + sc.total + (r.carnada ? ' · ' + esc(r.carnada) : '') + (r.notas ? ' · ' + esc(r.notas) : '') + '</span></div>' +
        '<div class="acciones"><button type="button" data-edit="' + esc(r.id) + '" aria-label="Editar">✎</button>' +
        '<button type="button" data-del="' + esc(r.id) + '" aria-label="Borrar">✕</button></div></div>';
    }).join('') || '<p class="muted">Sin registros.</p>';
    Array.prototype.forEach.call($('bitacora').querySelectorAll('button[data-del]'), function (b) {
      b.addEventListener('click', function () {
        if (!confirm('¿Borrar este registro?')) return;
        S.bitacora = S.bitacora.filter(function (r) { return r.id !== b.getAttribute('data-del'); });
        if (S.editId === b.getAttribute('data-del')) limpiarForm();
        save(K_BIT, S.bitacora); render();
      });
    });
    Array.prototype.forEach.call($('bitacora').querySelectorAll('button[data-edit]'), function (b) {
      b.addEventListener('click', function () {
        var r = S.bitacora.filter(function (x) { return x.id === b.getAttribute('data-edit'); })[0];
        if (!r) return;
        cargarForm({ editId: r.id, fecha: r.fecha, desde: r.desde, hasta: r.hasta, especie: r.especie, perdidas: r.perdidas,
          carnada: r.carnada, notas: r.notas, capturas: capturasDe(r) });
        render();
        $('formCaptura').scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    });
  }

  // ---------- ajustes ----------
  var CAMPOS = [
    ['pesos.marea', 'Peso: marea', 0, 50, 1], ['pesos.amplitud', 'Peso: amplitud', 0, 50, 1], ['pesos.luz', 'Peso: luz', 0, 50, 1],
    ['pesos.solunar', 'Peso: solunar', 0, 50, 1], ['pesos.clima', 'Peso: viento y mar', 0, 50, 1],
    ['mareaMu', 'Mejor hora vs pleamar (h)', -3, 3, 0.25], ['mareaSigma', 'Ancho ventana (h)', 0.5, 3, 0.25],
    ['repunteAmp', 'Peso del repunte', 0, 1, 0.05], ['offsetMinUser', 'Corrección hora (min)', -60, 60, 1],
    ['offsetMUser', 'Corrección altura (m)', -0.5, 0.5, 0.05]
  ];
  function getK(o, k) { return k.split('.').reduce(function (a, p) { return a[p]; }, o); }
  function setK(o, k, v) { var ps = k.split('.'), last = ps.pop(); ps.reduce(function (a, p) { return a[p]; }, o)[last] = v; }

  function renderAjustes() {
    var A = S.ajustes, html = '';
    CAMPOS.forEach(function (c) {
      html += '<div class="slider"><span>' + c[1] + '</span><input type="range" data-k="' + c[0] + '" min="' + c[2] + '" max="' + c[3] + '" step="' + c[4] + '" value="' + getK(A, c[0]) + '"><output>' + getK(A, c[0]) + '</output></div>';
    });
    html += '<label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="usarBit" style="width:auto"' + (A.usarBitacora ? ' checked' : '') + '> Ajustar la hora ideal con mi bitácora</label>';
    html += '<label>Especie para el ajuste<input id="espAj" value="' + esc(A.especie) + '"></label>';
    html += '<p class="muted small">Con la bitácora activa, “Mejor hora vs pleamar” es el punto de partida: tus salidas, con y sin capturas, lo corrigen.</p>';
    html += '<button type="button" id="resetAj">Restablecer valores</button>';
    $('ajustes').innerHTML = html;
    Array.prototype.forEach.call($('ajustes').querySelectorAll('input[type=range]'), function (inp) {
      inp.addEventListener('input', function () { inp.nextElementSibling.textContent = inp.value; });
      inp.addEventListener('change', function () { setK(S.ajustes, inp.getAttribute('data-k'), +inp.value); save(K_AJ, S.ajustes); render(); });
    });
    $('usarBit').addEventListener('change', function (e) { S.ajustes.usarBitacora = e.target.checked; save(K_AJ, S.ajustes); render(); });
    $('espAj').addEventListener('change', function (e) { S.ajustes.especie = e.target.value.trim() || 'corvina'; save(K_AJ, S.ajustes); render(); });
    $('resetAj').addEventListener('click', function () { S.ajustes = defaultsAjustes(); save(K_AJ, S.ajustes); renderAjustes(); render(); });
  }

  // ---------- eventos ----------
  function setDay(d) {
    S.day = d;
    S.obs = d === T.dayStartOf(Date.now()) ? S.obsHoy : null;
    refreshObs();
    render();
  }

  function pedirObs(d0, set) {
    Obs.load(d0, T.addDays(d0, 1), CERO).then(function (o) { set(o); render(); }).catch(function () { /* sin red */ });
  }

  function refreshObs() {
    if (!window.Obs || CERO === null) return;
    var hoy = T.dayStartOf(Date.now()), d = S.day;
    pedirObs(hoy, function (o) { S.obsHoy = o; if (S.day === hoy) S.obs = o; });
    if (d < hoy) pedirObs(d, function (o) { if (S.day === d) S.obs = o; });
  }

  function setupLugar() {
    var sel = $('lugar');
    sel.innerHTML = Object.keys(LUGARES).map(function (k) { return '<option value="' + k + '">' + LUGARES[k].nombre + '</option>'; }).join('') +
      '<option value="gps">Mi ubicación (GPS)</option>';
    sel.value = S.lugarId === 'gps' && !S.gps ? 'curinanco' : S.lugarId;
    if (S.lugarId === 'gps' && !S.gps) S.lugarId = 'curinanco';
    sel.addEventListener('change', function () {
      if (sel.value === 'gps') { pedirGps(); return; }
      S.lugarId = sel.value; save(K_LUGAR, S.lugarId); refreshWeather(); render();
    });
  }

  function pedirGps() {
    if (!navigator.geolocation) { alert('Este navegador no entrega ubicación.'); return; }
    $('btnGps').textContent = '📍 …';
    navigator.geolocation.getCurrentPosition(function (pos) {
      var p = { nombre: 'Mi ubicación', lat: pos.coords.latitude, lon: pos.coords.longitude };
      var c = cercano(p);
      p.dist = c.d; p.lejos = c.d > 25;
      p.nombre = 'Mi ubicación (cerca de ' + c.L.nombre.replace(/ \(.*\)$/, '') + ')';
      p.offsetMin = c.L.offsetMin; p.escala = c.L.escala;
      S.gps = p; S.lugarId = 'gps'; $('lugar').value = 'gps'; $('btnGps').textContent = '📍 GPS';
      refreshWeather(); render();
    }, function () {
      $('btnGps').textContent = '📍 GPS'; $('lugar').value = S.lugarId === 'gps' ? 'curinanco' : S.lugarId;
      alert('No se pudo obtener la ubicación.');
    }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 300000 });
  }

  function refreshWeather() {
    var L = lugar();
    S.weather = null;
    Weather.load(L.lat, L.lon).then(function (w) { S.weather = w; C && render(); });
  }

  // ---------- formulario de salidas ----------
  var K_BORR = 'mareas.borrador.v1';

  function numerarFilas() {
    Array.prototype.forEach.call($('filasCaptura').children, function (d, i) { d.querySelector('.n').textContent = (i + 1) + '.'; });
  }

  function filaCaptura(c) {
    var d = document.createElement('div');
    d.className = 'fila-cap';
    d.innerHTML = '<span class="n"></span><input type="time" class="capHora" aria-label="Hora de la captura">' +
      '<input class="capKg" inputmode="decimal" placeholder="kg" aria-label="Peso en kg">' +
      '<button type="button" aria-label="Quitar captura">✕</button>';
    d.querySelector('.capHora').value = c.hora || '';
    d.querySelector('.capKg').value = c.kg ? String(c.kg).replace('.', ',') : '';
    d.querySelector('button').addEventListener('click', function () { d.remove(); numerarFilas(); guardarBorrador(); });
    $('filasCaptura').appendChild(d);
    numerarFilas();
    return d;
  }

  function leerCapturas() {
    return Array.prototype.map.call($('filasCaptura').children, function (d) {
      var kg = parseFloat(d.querySelector('.capKg').value.replace(',', '.'));
      return { hora: d.querySelector('.capHora').value || '', kg: isFinite(kg) && kg > 0 ? kg : null };
    });
  }

  function estadoForm() {
    var f = $('formCaptura');
    return { editId: S.editId, fecha: f.fecha.value, desde: f.desde.value, hasta: f.hasta.value, especie: f.especie.value,
      perdidas: f.perdidas.value, carnada: f.carnada.value, notas: f.notas.value, capturas: leerCapturas() };
  }

  function cargarForm(d) {
    var f = $('formCaptura');
    f.fecha.value = d.fecha || ''; f.desde.value = d.desde || ''; f.hasta.value = d.hasta || '';
    f.especie.value = d.especie || 'corvina'; f.perdidas.value = d.perdidas || 0;
    f.carnada.value = d.carnada || ''; f.notas.value = d.notas || '';
    $('filasCaptura').innerHTML = '';
    (d.capturas || []).forEach(filaCaptura);
    S.editId = d.editId || null;
    $('btnGuardar').textContent = S.editId ? 'Guardar cambios' : 'Guardar salida';
    $('cancelarEdicion').hidden = !S.editId;
  }

  function limpiarForm() {
    var now = Date.now();
    cargarForm({ fecha: T.dayKey(now - 2 * HOUR), desde: T.hm(now - 2 * HOUR), hasta: T.hm(now), especie: 'corvina' });
    try { localStorage.removeItem(K_BORR); } catch (e) { /* */ }
  }

  function guardarBorrador() { save(K_BORR, Object.assign(estadoForm(), { at: Date.now() })); }

  /** Estira desde–hasta para que contengan las horas de captura. */
  function ajustarTramo() {
    var f = $('formCaptura');
    if (!f.fecha.value || !f.desde.value || !f.hasta.value) return;
    var a = T.fromLocal(f.fecha.value, f.desde.value), b = T.fromLocal(f.fecha.value, f.hasta.value);
    if (b < a) b += DAY;
    leerCapturas().forEach(function (c) {
      if (!c.hora) return;
      var t = horaEnSalida(f.fecha.value, a, c.hora);
      if (t > b) { b = t; f.hasta.value = c.hora; }
      if (t < a) { a = t; f.desde.value = c.hora; }
    });
  }

  function setupForm() {
    var f = $('formCaptura');
    var borr = load(K_BORR, null);
    if (borr && Date.now() - borr.at < DAY) cargarForm(borr); else limpiarForm();
    f.addEventListener('input', guardarBorrador);
    f.addEventListener('change', function (e) {
      if (e.target.classList.contains('capHora')) ajustarTramo();
      guardarBorrador();
    });
    $('addCaptura').addEventListener('click', function () {
      var now = Date.now(), a = f.fecha.value && f.desde.value ? T.fromLocal(f.fecha.value, f.desde.value) : now;
      var enCurso = now >= a - HOUR && now - a < 16 * HOUR;
      var d = filaCaptura({ hora: enCurso ? T.hm(now) : '' });
      ajustarTramo();
      guardarBorrador();
      (enCurso ? d.querySelector('.capKg') : d.querySelector('.capHora')).focus();
    });
    $('cancelarEdicion').addEventListener('click', function () { limpiarForm(); render(); });
    f.addEventListener('submit', function (e) {
      e.preventDefault();
      ajustarTramo();
      var caps = leerCapturas(), viejo = null;
      if (S.editId) viejo = S.bitacora.filter(function (r) { return r.id === S.editId; })[0];
      var reg = {
        id: viejo ? viejo.id : 'r-' + Date.now(), fecha: f.fecha.value, desde: f.desde.value, hasta: f.hasta.value,
        lugar: viejo ? viejo.lugar : S.lugarId === 'gps' ? (S.gps ? S.gps.lat.toFixed(4) + ',' + S.gps.lon.toFixed(4) : 'gps') : S.lugarId,
        especie: f.especie.value.trim().toLowerCase(), cantidad: caps.length, perdidas: +f.perdidas.value || 0,
        pesos: caps.filter(function (c) { return c.kg; }).map(function (c) { return c.kg; }), capturas: caps,
        carnada: f.carnada.value.trim(), notas: f.notas.value.trim()
      };
      if (viejo) S.bitacora = S.bitacora.map(function (r) { return r.id === viejo.id ? reg : r; });
      else S.bitacora.push(reg);
      save(K_BIT, S.bitacora);
      limpiarForm();
      render();
    });
    $('exportar').addEventListener('click', function () {
      var blob = new Blob([JSON.stringify({ app: 'mareas-pesca', version: 1, bitacora: S.bitacora }, null, 2)], { type: 'application/json' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = 'bitacora-pesca-' + T.dayKey(Date.now()) + '.json';
      document.body.appendChild(a); a.click(); a.remove();
    });
    $('importar').addEventListener('change', function (e) {
      var file = e.target.files[0];
      if (!file) return;
      file.text().then(function (txt) {
        var data = JSON.parse(txt), regs = Array.isArray(data) ? data : data.bitacora;
        if (!Array.isArray(regs)) throw new Error('formato');
        var ids = {};
        S.bitacora.forEach(function (r) { ids[r.id] = 1; });
        var n = 0;
        regs.forEach(function (r) { if (r && r.fecha && r.desde && r.hasta && !ids[r.id]) { S.bitacora.push(r); n++; } });
        save(K_BIT, S.bitacora); render();
        alert('Importados ' + n + ' registros nuevos.');
      }).catch(function () { alert('El archivo no parece una bitácora válida.'); });
      e.target.value = '';
    });
  }

  function setupNav() {
    $('prev').addEventListener('click', function () { setDay(T.addDays(S.day, -1)); });
    $('next').addEventListener('click', function () { setDay(T.addDays(S.day, 1)); });
    $('hoy').addEventListener('click', function () { setDay(T.dayStartOf(Date.now())); });
    $('fecha').addEventListener('change', function (e) { if (e.target.value) setDay(T.fromKey(e.target.value)); });
    $('btnGps').addEventListener('click', pedirGps);
  }

  function textosModelo() {
    var v = MODELO.validacion, a = MODELO.fuente_ajuste || '';
    var m = /(\d{4}-\d{2}) a (\d{4}-\d{2})/.exec(a);
    var MES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
    var mes = function (k) { var p = k.split('-'); return MES[+p[1] - 1] + ' de ' + p[0]; };
    if (m && $('txtAjuste')) $('txtAjuste').textContent = 'las mediciones del mareógrafo del SHOA en Corral entre ' + mes(m[1]) + ' y ' + mes(m[2]);
    if (v && $('txtPrecision')) {
      var r = /(\d{4}-\d{2}) a (\d{4}-\d{2})/.exec(v.meses || '');
      $('txtPrecision').textContent = 'En ' + v.extremos + ' pleamares y bajamares que el ajuste no vio' + (r ? ' (' + mes(r[1]) + ' a ' + mes(r[2]) + ')' : '') +
        ', la hora calzó con el mareógrafo con una mediana de ' + num(v.mediana_error_hora_min, 0) + ' min (' + num(v.pct_dentro_10_min, 0) +
        '% dentro de 10 min) y la diferencia entre pleamar y bajamar con una mediana de ' + num(v.mediana_error_rango_cm, 0) + ' cm.';
    }
  }

  textosModelo();
  setupLugar();
  setupNav();
  setupForm();
  renderAjustes();
  if (window.Canales) Canales.iniciar($('canales'));
  render();
  refreshWeather();
  refreshObs();
  setInterval(function () { compute(); renderAhora(); }, 60000);
  setInterval(refreshObs, 5 * 60000);

  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(function () { /* sin modo offline */ });
  }
})();
