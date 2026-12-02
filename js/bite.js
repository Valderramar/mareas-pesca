/* Índice de piques (0-100). Es una heurística transparente, no una probabilidad calibrada:
 * combina factores con pesos ajustables y se afina con la bitácora de capturas. */
(function (root) {
  'use strict';
  var HOUR = 3600000, MIN = 60000;

  var DEFAULTS = {
    pesos: { marea: 35, amplitud: 15, luz: 20, solunar: 10, clima: 20 },
    mareaMu: 0.5,      // horas después de la pleamar con mejor pique (+ = vaciante)
    mareaSigma: 1.5,   // ancho de la ventana alrededor de la pleamar (h)
    repunteAmp: 0.45,  // importancia del repunte (inicio de llenante tras la bajamar)
    repunteMu: 1.5,
    repunteSigma: 1.2
  };

  function gauss(x, mu, s) { var z = (x - mu) / s; return Math.exp(-0.5 * z * z); }
  function clamp(x) { return Math.max(0, Math.min(1, x)); }

  /** ctx: {pred, extremes, sunDays:[{start,end,sunrise,sunset,...}], moon:[eventos], weather, params} */
  function scoreAt(ms, ctx) {
    var P = ctx.params, parts = {}, i, e;

    // 1. Fase de marea
    var best = 0;
    for (i = 0; i < ctx.extremes.length; i++) {
      e = ctx.extremes[i];
      var dh = (ms - e.t) / HOUR;
      if (Math.abs(dh) > 8) continue;
      var v = e.tipo === 'H' ? gauss(dh, P.mareaMu, P.mareaSigma) : P.repunteAmp * gauss(dh, P.repunteMu, P.repunteSigma);
      if (v > best) best = v;
    }
    parts.marea = best;

    // 2. Amplitud del ciclo en curso (coeficiente)
    var near = ctx.extremes.filter(function (x) { return Math.abs(x.t - ms) < 8 * HOUR; });
    var range = 0;
    for (i = 1; i < near.length; i++) range = Math.max(range, Math.abs(near[i].h - near[i - 1].h));
    var coef = Math.round(100 * range / ctx.pred.refRange);
    parts.amplitud = clamp((coef - 30) / 70);

    // 3. Luz: amanecer y atardecer
    var day = null;
    for (i = 0; i < ctx.sunDays.length; i++) if (ms >= ctx.sunDays[i].start && ms < ctx.sunDays[i].end) day = ctx.sunDays[i];
    if (day) {
      var night = ms < day.sunrise || ms > day.sunset;
      var luz = night ? 0.55 : 0.25;
      ctx.sunDays.forEach(function (d) {
        luz = Math.max(luz, gauss((ms - d.sunrise) / MIN, 15, 60), gauss((ms - d.sunset) / MIN, 0, 75));
      });
      parts.luz = luz;
    }

    // 4. Solunar (tradición de pesca; evidencia débil)
    var sol = 0.2;
    ctx.moon.forEach(function (m) {
      var d = (ms - m.t) / MIN;
      if (Math.abs(d) > 240) return;
      if (m.tipo === 'culmina' || m.tipo === 'anticulmina') sol = Math.max(sol, gauss(d, 0, 60));
      else sol = Math.max(sol, 0.7 * gauss(d, 0, 35));
    });
    parts.solunar = sol;

    // 5. Clima y mar (si hay pronóstico)
    var W = root.Weather || (typeof require !== 'undefined' ? require('./weather.js') : null);
    var w = ctx.weather, sub = [], aviso = null;
    if (w) {
      var p0 = W.at(w, 'presion', ms), p3 = W.at(w, 'presion', ms - 3 * HOUR);
      if (p0 !== null && p3 !== null) {
        var dp = p0 - p3;
        sub.push(Math.abs(dp) < 1 ? 0.8 : dp < 0 ? (dp > -3 ? 1.0 : 0.5) : (dp < 3 ? 0.6 : 0.3));
      }
      var ola = W.at(w, 'ola', ms);
      if (ola === null) ola = W.at(w, 'swell', ms);
      if (ola !== null) {
        sub.push(ola < 0.5 ? 0.4 : ola < 1 ? 0.8 : ola <= 2.5 ? 1.0 : ola <= 3.5 ? 0.5 : 0.1);
        if (ola > 3) aviso = 'Mar grueso (' + ola.toFixed(1) + ' m)';
      }
      var vto = W.at(w, 'viento', ms);
      if (vto !== null) {
        sub.push(vto < 15 ? 1.0 : vto < 25 ? 0.8 : vto < 35 ? 0.5 : 0.2);
        var raf = W.at(w, 'rafaga', ms);
        if (raf !== null && raf > 50) aviso = (aviso ? aviso + ' · ' : '') + 'Ráfagas ' + Math.round(raf) + ' km/h';
      }
      if (sub.length) parts.clima = sub.reduce(function (a, b) { return a + b; }, 0) / sub.length;
    }

    var num = 0, den = 0;
    for (var k in P.pesos) {
      if (parts[k] === undefined) continue;
      num += P.pesos[k] * parts[k];
      den += P.pesos[k];
    }
    return { total: den ? Math.round(100 * num / den) : 0, parts: parts, coef: coef, aviso: aviso };
  }

  /** Ventanas continuas con índice alto. series: [{t, total}] */
  function windows(series, maxN) {
    if (!series.length) return [];
    var top = Math.max.apply(null, series.map(function (s) { return s.total; }));
    var thr = Math.max(55, top - 10), out = [], cur = null;
    series.forEach(function (s) {
      if (s.total >= thr) {
        if (!cur) cur = { start: s.t, end: s.t, peak: s.total, peakT: s.t };
        cur.end = s.t;
        if (s.total > cur.peak) { cur.peak = s.total; cur.peakT = s.t; }
      } else if (cur) { out.push(cur); cur = null; }
    });
    if (cur) out.push(cur);
    if (!out.length) { // día flojo: muestra igual el mejor momento
      var b = series.reduce(function (a, s) { return s.total > a.total ? s : a; });
      out.push({ start: b.t - 30 * MIN, end: b.t + 30 * MIN, peak: b.total, peakT: b.t });
    }
    return out.sort(function (a, b) { return b.peak - a.peak; }).slice(0, maxN || 3);
  }

  function label(v) {
    return v >= 75 ? 'Muy bueno' : v >= 55 ? 'Bueno' : v >= 35 ? 'Regular' : 'Bajo';
  }

  /** Ajusta mareaMu con la bitácora: promedio (ponderado por capturas) de horas desde la pleamar. */
  function calibrate(registros, pleamarCercana, mu0, especie) {
    var k = 4, sum = k * mu0, n = k, usados = 0;
    registros.forEach(function (r) {
      if (especie && r.especie && r.especie.toLowerCase() !== especie.toLowerCase()) return;
      var peces = (+r.cantidad || 0) + 0.5 * (+r.perdidas || 0);
      if (!peces) return;
      var mid = (r.desdeMs + r.hastaMs) / 2;
      var hw = pleamarCercana(mid);
      if (hw === null) return;
      var dh = (mid - hw) / HOUR;
      if (Math.abs(dh) > 6.5) return;
      sum += peces * dh; n += peces; usados++;
    });
    return { mu: sum / n, registros: usados, peces: n - k };
  }

  var api = { DEFAULTS: DEFAULTS, scoreAt: scoreAt, windows: windows, label: label, calibrate: calibrate };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Bite = api;
})(this);
