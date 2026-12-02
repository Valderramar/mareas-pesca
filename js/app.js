/* Interfaz: tabla de mareas, gráfico del día, índice de piques, clima y bitácora. */
(function () {
  'use strict';
  var HOUR = T.HOUR, DAY = T.DAY, MIN = 60000;
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); };
  var num = function (x, d) { return x.toFixed(d === undefined ? 2 : d).replace('.', ','); };

  // offsetMin: +4 min corrige el sesgo medido contra el mareógrafo SHOA de Corral (data/validacion.json);
  // Curiñanco va 2 min antes que Corral (según tablademareas).
  var LUGARES = {
    curinanco: { nombre: 'Curiñanco', lat: -39.7423, lon: -73.3941, offsetMin: 2 },
    corral: { nombre: 'Bahía de Corral / Niebla', lat: -39.8700, lon: -73.4000, offsetMin: 4 }
  };
  var CORRAL = { lat: -39.8866, lon: -73.4275 };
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

  // ---------- cálculo ----------
  var C = null; // contexto calculado

  function compute() {
    var L = lugar(), A = S.ajustes;
    var pred = new Tide.Predictor(window.MODELO_CORRAL, { offsetMin: L.offsetMin + (+A.offsetMinUser || 0), offsetM: +A.offsetMUser || 0 });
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
    var hwNear = function (ms) {
      var best = null;
      extremesFor(pred, ms).forEach(function (e) { if (e.tipo === 'H' && (best === null || Math.abs(e.t - ms) < Math.abs(best - ms))) best = e.t; });
      return best;
    };
    var cal = Bite.calibrate(registrosMs(), hwNear, Bite.DEFAULTS.mareaMu, A.especie);
    if (A.usarBitacora && cal.registros > 0) params.mareaMu = cal.mu;
    C = { pred: pred, extremes: extremes, sunDays: sunDays, moon: moon, weather: S.weather, params: params, cal: cal, L: L };
  }

  // extremos para un instante cualquiera (bitácora con fechas antiguas)
  function extremesFor(pred, ms) { return pred.extremes(ms - 9 * HOUR, ms + 9 * HOUR); }

  function registrosMs() {
    return S.bitacora.map(function (r) {
      var a = T.fromLocal(r.fecha, r.desde), b = T.fromLocal(r.fecha, r.hasta);
      if (b < a) b += DAY;
      return Object.assign({}, r, { desdeMs: a, hastaMs: b });
    });
  }

  function score(ms) { return Bite.scoreAt(ms, C); }

  function seriesFor(a, b, stepMin) {
    var out = [];
    for (var t = a; t <= b; t += stepMin * MIN) { var s = score(t); s.t = t; out.push(s); }
    return out;
  }

  function lvl(v) { return v >= 75 ? 3 : v >= 55 ? 2 : v >= 35 ? 1 : 0; }
  function pill(v) { return '<span class="pill lvl-' + lvl(v) + '">' + v + ' · ' + Bite.label(v) + '</span>'; }

  // ---------- render ----------
  function render() {
    compute();
    renderAhora();
    renderDia();
    renderSemana();
    renderClima();
    renderBitacora();
    $('fecha').value = T.dayKey(S.day);
    $('pie').textContent = 'Hora de Chile (' + T.utcLabel(Date.now()) + ') · modelo ajustado a Bahía de Corral · no apto para navegación';
  }

  function renderAhora() {
    var now = Date.now(), p = C.pred, h = p.height(now), sl = p.slope(now);
    var next = C.extremes.filter(function (e) { return e.t > now; }).slice(0, 2);
    var s = score(now);
    var html = '<div class="ahora">' +
      '<div><div class="lbl">Ahora ' + T.hm(now) + '</div><div class="big">' + num(h) + ' m</div><div>' +
      (Math.abs(sl) < 0.02 ? 'estoa (casi quieta)' : sl > 0 ? '↑ subiendo' : '↓ bajando') + '</div></div>';
    next.forEach(function (e) {
      html += '<div><div class="lbl">' + (e.tipo === 'H' ? 'Pleamar' : 'Bajamar') + ' en ' + T.dur(e.t - now) + '</div>' +
        '<div class="big">' + T.hm(e.t) + '</div><div>' + num(e.h, 1) + ' m</div></div>';
    });
    html += '</div><div class="row" style="justify-content:center">Índice de piques ahora: ' + pill(s.total) + '</div>';
    if (s.aviso) html += '<div class="aviso" style="text-align:center">⚠ ' + esc(s.aviso) + '</div>';
    if (S.lugarId === 'gps' && S.gps && S.gps.lejos) {
      html += '<p class="aviso">Estás a ' + Math.round(S.gps.dist) + ' km de Corral: la marea de esta app puede no servir ahí. Sol, luna y clima sí son de tu posición.</p>';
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
    drawChart(d0, d1, series, ex);

    var w = Bite.windows(series, 3);
    $('ventanas').innerHTML = w.map(function (x) {
      return '<div class="ventana"><div><b>' + T.hm(x.start) + '–' + T.hm(x.end + 10 * MIN) + '</b> <span class="muted small">máx. ' + T.hm(x.peakT) + '</span></div>' + pill(x.peak) + '</div>';
    }).join('');

    $('extremosDia').innerHTML = '<table><tr><th>Hora</th><th>Marea</th><th class="num">Altura</th></tr>' + ex.map(function (e) {
      return '<tr><td>' + T.hm(e.t) + '</td><td>' + (e.tipo === 'H' ? 'Pleamar' : 'Bajamar') + '</td><td class="num">' + num(e.h, 2) + ' m</td></tr>';
    }).join('') + '</table>';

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

  function drawChart(d0, d1, series, ex) {
    var W = 360, Hh = 200, L = 30, R = 8, Tp = 18, PH = 120, x0 = L, xw = W - L - R;
    var ymin = -0.3, ymax = 2.2;
    var X = function (t) { return x0 + (t - d0) / (d1 - d0) * xw; };
    var Y = function (h) { return Tp + (ymax - h) / (ymax - ymin) * PH; };
    var s = '<svg viewBox="0 0 ' + W + ' ' + Hh + '" width="100%" role="img" aria-label="Curva de marea e índice de piques" id="svgDia">';
    var sun = sunOf(d0);
    if (sun) {
      s += '<rect x="' + x0 + '" y="' + Tp + '" width="' + Math.max(0, X(sun.sunrise) - x0) + '" height="' + PH + '" fill="var(--night)"/>';
      s += '<rect x="' + X(sun.sunset) + '" y="' + Tp + '" width="' + Math.max(0, x0 + xw - X(sun.sunset)) + '" height="' + PH + '" fill="var(--night)"/>';
    }
    for (var hgt = 0; hgt <= 2; hgt += 0.5) {
      s += '<line x1="' + x0 + '" x2="' + (x0 + xw) + '" y1="' + Y(hgt) + '" y2="' + Y(hgt) + '" stroke="var(--line)" stroke-width="0.6"/>';
      s += '<text x="' + (x0 - 4) + '" y="' + (Y(hgt) + 3) + '" font-size="8" text-anchor="end" fill="var(--muted)">' + num(hgt, 1) + '</text>';
    }
    var pts = series.map(function (p) { return X(p.t).toFixed(1) + ',' + Y(C.pred.height(p.t)).toFixed(1); });
    s += '<path d="M' + X(d0) + ',' + Y(ymin) + ' L' + pts.join(' L') + ' L' + X(d1) + ',' + Y(ymin) + ' Z" fill="var(--water-fill)"/>';
    s += '<path d="M' + pts.join(' L') + '" fill="none" stroke="var(--water)" stroke-width="2"/>';
    ex.forEach(function (e) {
      var up = e.tipo === 'H', x = X(e.t);
      var anchor = x < x0 + 16 ? 'start' : x > x0 + xw - 16 ? 'end' : 'middle';
      s += '<circle cx="' + x + '" cy="' + Y(e.h) + '" r="2.6" fill="var(--water)"/>';
      s += '<text x="' + x + '" y="' + (Y(e.h) + (up ? -6 : 12)) + '" font-size="8.5" text-anchor="' + anchor + '" fill="var(--ink)">' + T.hm(e.t) + '</text>';
    });
    // franja del índice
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
    $('grafico').innerHTML = s;

    var svg = $('svgDia');
    var onMove = function (ev) {
      var r = svg.getBoundingClientRect();
      var x = (ev.clientX - r.left) / r.width * W;
      var t = d0 + Math.max(0, Math.min(1, (x - x0) / xw)) * (d1 - d0);
      var sc = score(t), h = C.pred.height(t), sl = C.pred.slope(t);
      var c = $('cursor'); c.setAttribute('x1', X(t)); c.setAttribute('x2', X(t)); c.setAttribute('visibility', 'visible');
      var p = sc.parts, f = function (v) { return v === undefined ? '–' : Math.round(v * 100); };
      $('tip').innerHTML = '<b>' + T.hm(t) + '</b> · ' + num(h) + ' m ' + (sl > 0.02 ? '↑' : sl < -0.02 ? '↓' : '≈') + ' · ' + pill(sc.total) +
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
      var f = function (tipo) {
        return ex.filter(function (e) { return e.tipo === tipo; }).map(function (e) { return T.hm(e.t) + ' <span class="muted small">' + num(e.h, 1) + '</span>'; }).join('<br>');
      };
      html += '<tr data-day="' + d0 + '"' + (d0 === S.day ? ' class="sel"' : '') + ' style="cursor:pointer"><td><b>' + T.dateLabel(d0 + 12 * HOUR) +
        '</b><br><span class="muted small">coef. ' + coef + '</span></td><td>' + f('H') + '</td><td>' + f('L') + '</td><td>' +
        (w ? T.hm(w.start) + '–' + T.hm(w.end + 15 * MIN) + '<br>' + pill(w.peak) : '') + '</td></tr>';
    }
    html += '</table><p class="muted small">La ventana busca desde las 04:00. Toca un día para verlo arriba.</p>';
    $('semana').innerHTML = html;
    Array.prototype.forEach.call($('semana').querySelectorAll('tr[data-day]'), function (tr) {
      tr.addEventListener('click', function () { S.day = +tr.getAttribute('data-day'); render(); window.scrollTo({ top: 0, behavior: 'smooth' }); });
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

  function faseMarea(ms) {
    var ex = extremesFor(C.pred, ms).filter(function (e) { return e.tipo === 'H'; });
    if (!ex.length) return '';
    var hw = ex.reduce(function (a, e) { return Math.abs(e.t - ms) < Math.abs(a.t - ms) ? e : a; });
    var d = Math.round((ms - hw.t) / MIN), sgn = d >= 0 ? '+' : '−', a = Math.abs(d);
    return 'pleamar (' + T.hm(hw.t) + ') ' + sgn + Math.floor(a / 60) + ':' + T.pad(a % 60);
  }

  function plural(w, n) {
    if (n === 1 || !w) return w || '';
    return /[aeiouáéíóú]$/i.test(w) ? w + 's' : /s$/i.test(w) ? w : w + 'es';
  }

  function renderBitacora() {
    var regs = registrosMs().sort(function (a, b) { return b.desdeMs - a.desdeMs; });
    var cal = C.cal;
    $('calibracion').innerHTML = cal.registros
      ? 'Según tu bitácora (' + cal.registros + ' salida' + (cal.registros > 1 ? 's' : '') + ' de ' + esc(S.ajustes.especie) + '), el índice centra el mejor pique en ' +
        '<b>pleamar ' + (cal.mu >= 0 ? '+' : '−') + Math.floor(Math.abs(cal.mu)) + ':' + T.pad(Math.round(Math.abs(cal.mu) % 1 * 60)) + ' h</b>' +
        (S.ajustes.usarBitacora ? '' : ' (desactivado en Ajustes)') + '.'
      : 'Registra tus capturas y el índice se ajustará a tu experiencia.';
    $('bitacora').innerHTML = regs.map(function (r) {
      var mid = (r.desdeMs + r.hastaMs) / 2, sc = score(mid);
      var pesos = (r.pesos || []).length ? ' · ' + r.pesos.map(function (p) { return num(+p, 1).replace(',0', ''); }).join(' y ') + ' kg' : '';
      return '<div class="reg"><div><b>' + esc(T.dateLabel(r.desdeMs)) + '</b> ' + esc(r.desde) + '–' + esc(r.hasta) + ' · ' + esc(LUGARES[r.lugar] ? LUGARES[r.lugar].nombre : (r.lugar || '')) +
        '<br>' + esc(r.cantidad) + ' ' + esc(plural(r.especie, +r.cantidad)) + pesos + (+r.perdidas ? ' · ' + esc(r.perdidas) + ' perdida' + (+r.perdidas > 1 ? 's' : '') : '') +
        '<br><span class="muted small">' + faseMarea(mid) + ' · índice ' + sc.total + (r.carnada ? ' · ' + esc(r.carnada) : '') + (r.notas ? ' · ' + esc(r.notas) : '') + '</span></div>' +
        '<div><button type="button" data-del="' + esc(r.id) + '" aria-label="Borrar">✕</button></div></div>';
    }).join('') || '<p class="muted">Sin registros.</p>';
    Array.prototype.forEach.call($('bitacora').querySelectorAll('button[data-del]'), function (b) {
      b.addEventListener('click', function () {
        if (!confirm('¿Borrar este registro?')) return;
        S.bitacora = S.bitacora.filter(function (r) { return r.id !== b.getAttribute('data-del'); });
        save(K_BIT, S.bitacora); render();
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
    html += '<p class="muted small">Con la bitácora activa, “Mejor hora vs pleamar” se reemplaza por lo calculado de tus capturas.</p>';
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
      p.dist = distKm(p, CORRAL); p.lejos = p.dist > 60;
      // misma corrección horaria que el punto predefinido más cercano
      var cur = distKm(p, LUGARES.curinanco), cor = distKm(p, LUGARES.corral);
      p.offsetMin = cur < cor ? LUGARES.curinanco.offsetMin : LUGARES.corral.offsetMin;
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

  function setupForm() {
    var f = $('formCaptura');
    var reset = function () {
      f.fecha.value = T.dayKey(Date.now());
      var now = Date.now();
      f.hasta.value = T.hm(now); f.desde.value = T.hm(now - HOUR);
    };
    reset();
    f.addEventListener('submit', function (e) {
      e.preventDefault();
      var pesos = (f.pesos.value || '').split(/[;\/y]|,\s+|\s+/).map(function (x) { return parseFloat(x.replace(',', '.')); }).filter(function (x) { return isFinite(x) && x > 0; });
      S.bitacora.push({
        id: 'r-' + Date.now(), fecha: f.fecha.value, desde: f.desde.value, hasta: f.hasta.value,
        lugar: S.lugarId === 'gps' ? (S.gps ? S.gps.lat.toFixed(4) + ',' + S.gps.lon.toFixed(4) : 'gps') : S.lugarId,
        especie: f.especie.value.trim().toLowerCase(), cantidad: +f.cantidad.value || 0, perdidas: +f.perdidas.value || 0,
        pesos: pesos, carnada: f.carnada.value.trim(), notas: f.notas.value.trim()
      });
      save(K_BIT, S.bitacora);
      f.pesos.value = ''; f.notas.value = ''; f.carnada.value = ''; f.cantidad.value = 1; f.perdidas.value = 0;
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
    $('prev').addEventListener('click', function () { S.day = T.addDays(S.day, -1); render(); });
    $('next').addEventListener('click', function () { S.day = T.addDays(S.day, 1); render(); });
    $('hoy').addEventListener('click', function () { S.day = T.dayStartOf(Date.now()); render(); });
    $('fecha').addEventListener('change', function (e) { if (e.target.value) { S.day = T.fromKey(e.target.value); render(); } });
    $('btnGps').addEventListener('click', pedirGps);
  }

  setupLugar();
  setupNav();
  setupForm();
  renderAjustes();
  render();
  refreshWeather();
  setInterval(function () { compute(); renderAhora(); }, 60000);

  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(function () { /* sin modo offline */ });
  }
})();
