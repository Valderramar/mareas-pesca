/* Sol y luna (usa SunCalc). Los eventos lunares se obtienen barriendo la altura de la luna,
 * para no depender de la zona horaria del navegador. */
(function (root) {
  'use strict';
  var SC = root.SunCalc || (typeof require !== 'undefined' ? require('./vendor/suncalc.js') : null);
  var MIN = 60000, H0 = 0.133 * Math.PI / 180;

  function sunDay(dayStartMs, lat, lon) {
    var t = SC.getTimes(new Date(dayStartMs + 12 * 3600000), lat, lon);
    return { dawn: +t.dawn, sunrise: +t.sunrise, sunset: +t.sunset, dusk: +t.dusk, noon: +t.solarNoon };
  }

  function moonAlt(ms, lat, lon) { return SC.getMoonPosition(new Date(ms), lat, lon).altitude; }

  /** Eventos lunares entre t0 y t1: sale, pone, culmina (tránsito superior), anticulmina (inferior). */
  function moonEvents(t0, t1, lat, lon) {
    var step = 10 * MIN, out = [];
    var a0 = moonAlt(t0 - step, lat, lon), a1 = moonAlt(t0, lat, lon);
    for (var t = t0; t <= t1; t += step) {
      var a2 = moonAlt(t + step, lat, lon);
      if ((a1 - H0) * (a2 - H0) < 0) {
        var f = (H0 - a1) / (a2 - a1);
        out.push({ t: Math.round(t + f * step), tipo: a2 > a1 ? 'sale' : 'pone' });
      }
      if (a1 > a0 && a1 >= a2) out.push({ t: refine(t, step, lat, lon, 1), tipo: 'culmina' });
      if (a1 < a0 && a1 <= a2) out.push({ t: refine(t, step, lat, lon, -1), tipo: 'anticulmina' });
      a0 = a1; a1 = a2;
    }
    return out;
  }

  function refine(t, step, lat, lon, sgn) {
    var lo = t - step, hi = t + step;
    for (var k = 0; k < 20; k++) {
      var m1 = lo + (hi - lo) / 3, m2 = hi - (hi - lo) / 3;
      if (sgn * moonAlt(m1, lat, lon) < sgn * moonAlt(m2, lat, lon)) lo = m1; else hi = m2;
    }
    return Math.round((lo + hi) / 2);
  }

  function moonPhase(ms) {
    var il = SC.getMoonIllumination(new Date(ms)), p = il.phase, name;
    if (p < 0.035 || p > 0.965) name = 'Luna nueva';
    else if (p < 0.215) name = 'Creciente';
    else if (p < 0.285) name = 'Cuarto creciente';
    else if (p < 0.465) name = 'Gibosa creciente';
    else if (p < 0.535) name = 'Luna llena';
    else if (p < 0.715) name = 'Gibosa menguante';
    else if (p < 0.785) name = 'Cuarto menguante';
    else name = 'Menguante';
    return { fraction: il.fraction, phase: p, name: name };
  }

  var api = { sunDay: sunDay, moonEvents: moonEvents, moonPhase: moonPhase };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Astro = api;
})(this);
