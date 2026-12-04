/* Nivel medido por el mareógrafo SHOA de Corral (IOC Sea Level Monitoring, estación corr, radar).
 * Opcional: si no hay red, la app sigue con la predicción. Horas en ms epoch (UTC). */
(function (root) {
  'use strict';
  var MIN = 60000, HOUR = 3600000;
  var BASE = 'https://www.ioc-sealevelmonitoring.org/service.php?query=data&code=corr&format=json';
  var memo = {};

  function iso(ms) { return new Date(ms).toISOString().slice(0, 16); }

  function parseT(s) {
    return Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10), +s.slice(11, 13), +s.slice(14, 16), +s.slice(17, 19) || 0);
  }

  /** Filtra el radar, quita saltos aislados y suaviza con media móvil de ±10 min. Devuelve {t, h} en metros de la tabla. */
  function procesar(rows, cero) {
    var pts = [];
    rows.forEach(function (r) {
      if (r.sensor !== 'rad' || r.slevel === null || r.slevel === undefined) return;
      var v = +r.slevel - cero;
      if (isFinite(v) && v > -1.5 && v < 4) pts.push([parseT(r.stime), v]);
    });
    pts.sort(function (a, b) { return a[0] - b[0]; });
    var limpio = [];
    for (var i = 0; i < pts.length; i++) {
      var w = [];
      for (var j = Math.max(0, i - 7); j <= Math.min(pts.length - 1, i + 7); j++) {
        if (Math.abs(pts[j][0] - pts[i][0]) <= 8 * MIN) w.push(pts[j][1]);
      }
      w.sort(function (a, b) { return a - b; });
      if (Math.abs(pts[i][1] - w[w.length >> 1]) < 0.1) limpio.push(pts[i]);
    }
    var t = [], h = [], a = 0, b = 0, sum = 0;
    for (i = 0; i < limpio.length; i++) {
      var ti = limpio[i][0];
      while (b < limpio.length && limpio[b][0] <= ti + 10 * MIN) { sum += limpio[b][1]; b++; }
      while (limpio[a][0] < ti - 10 * MIN) { sum -= limpio[a][1]; a++; }
      if (b - a >= 8) { t.push(ti); h.push(sum / (b - a)); }
    }
    return { t: t, h: h };
  }

  function bajar(t0, t1) {
    return fetch(BASE + '&timestart=' + iso(t0) + '&timestop=' + iso(t1))
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (rows) {
        return (Array.isArray(rows) ? rows : []).filter(function (r) { return r.sensor === 'rad' && r.slevel !== null && r.slevel !== undefined; });
      });
  }

  /** Datos de un día local [d0, d1) con 3 h de margen. Mientras el día no termina, cada 4 min baja solo lo nuevo
   * (unos pocos kB en vez de ~200 kB); un día completo queda en memoria. */
  function load(d0, d1, cero) {
    var now = Date.now(), m = memo[d0];
    if (m && m.ok !== false && (now - m.at < 4 * MIN || m.hasta >= d1 + 3 * HOUR)) return m.p;
    var base = m && m.raw ? m.raw : [];
    var desde = base.length ? parseT(base[base.length - 1].stime) - 20 * MIN : d0 - 3 * HOUR;
    var hasta = Math.min(now + MIN, d1 + 3 * HOUR);
    var nuevo = { at: now, raw: base, hasta: hasta };
    nuevo.p = bajar(desde, hasta).then(function (rows) {
      var vistos = {}, raw = [];
      base.concat(rows).forEach(function (r) { if (!vistos[r.stime]) { vistos[r.stime] = 1; raw.push(r); } });
      raw.sort(function (a, b) { return a.stime < b.stime ? -1 : a.stime > b.stime ? 1 : 0; });
      nuevo.raw = raw;
      nuevo.ok = true;
      var o = procesar(raw, cero);
      o.d0 = d0;
      return o.t.length ? o : null;
    });
    nuevo.p.catch(function () { nuevo.ok = false; });
    memo[d0] = nuevo;
    return nuevo.p;
  }

  function at(o, ms) {
    var t = o.t, lo = 0, hi = t.length - 1;
    if (!t.length || ms < t[0] || ms > t[hi]) return null;
    while (hi - lo > 1) { var mid = (lo + hi) >> 1; if (t[mid] <= ms) lo = mid; else hi = mid; }
    if (t[hi] - t[lo] > 15 * MIN) return null;
    var f = t[hi] === t[lo] ? 0 : (ms - t[lo]) / (t[hi] - t[lo]);
    return o.h[lo] + (o.h[hi] - o.h[lo]) * f;
  }

  /** Diferencia medida − predicha (m), promedio de las últimas `horas` con datos. */
  function residuo(o, pred, horas) {
    var tEnd = o.t[o.t.length - 1], s = 0, n = 0;
    for (var i = o.t.length - 1; i >= 0 && o.t[i] > tEnd - horas * HOUR; i -= 5) { s += o.h[i] - pred.height(o.t[i]); n++; }
    return n ? s / n : null;
  }

  /** Pleamar o bajamar medida cerca de la predicha: centro del tramo a menos de 3 cm del extremo. */
  function extremo(o, tPred, tipo) {
    var t = o.t, h = o.h, best = -1;
    if (!t.length || tPred - 150 * MIN < t[0] || tPred + 30 * MIN > t[t.length - 1]) return null;
    var ini = -1, fin = -1;
    for (var i = 0; i < t.length; i++) {
      if (t[i] < tPred - 150 * MIN || t[i] > tPred + 150 * MIN) continue;
      if (ini < 0) ini = i;
      fin = i;
      if (best < 0 || (tipo === 'H' ? h[i] > h[best] : h[i] < h[best])) best = i;
    }
    if (best < 0 || fin - ini < 120 || best - ini < 5 || fin - best < 20) return null;
    if (t[t.length - 1] - t[best] < 40 * MIN) return null;
    var lo = best, hi = best;
    while (lo > ini && Math.abs(h[lo - 1] - h[best]) < 0.03 && t[lo] - t[lo - 1] < 5 * MIN) lo--;
    while (hi < fin && Math.abs(h[hi + 1] - h[best]) < 0.03 && t[hi + 1] - t[hi] < 5 * MIN) hi++;
    return { t: Math.round((t[lo] + t[hi]) / 2), h: h[best], tipo: tipo };
  }

  var api = { load: load, procesar: procesar, at: at, residuo: residuo, extremo: extremo };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Obs = api;
})(this);
