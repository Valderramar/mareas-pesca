/* Pronóstico de viento, presión y oleaje desde Open-Meteo (gratis, sin clave). Opcional:
 * si falla, el índice de piques se calcula sin el factor clima. */
(function (root) {
  'use strict';
  var KEY = 'mareas.clima.v1', TTL = 60 * 60000;

  function url(base, lat, lon, vars) {
    return base + '?latitude=' + lat.toFixed(3) + '&longitude=' + lon.toFixed(3) +
      '&hourly=' + vars + '&timeformat=unixtime&timezone=GMT&past_days=1&forecast_days=8';
  }

  function getJSON(u) {
    return fetch(u).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
  }

  function cacheGet(id) {
    try {
      var c = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (c && c.id === id && Date.now() - c.at < TTL) return c.data;
    } catch (e) { /* sin almacenamiento */ }
    return null;
  }
  function cacheSet(id, data) {
    try { localStorage.setItem(KEY, JSON.stringify({ id: id, at: Date.now(), data: data })); } catch (e) { /* */ }
  }

  function series(json, name) {
    if (!json || !json.hourly || !json.hourly[name]) return null;
    var v = json.hourly[name];
    return v.some(function (x) { return x !== null; }) ? v : null;
  }

  /** Devuelve {t:[ms], presion, viento, rafaga, dirViento, lluvia, ola, swell, periodo, dirSwell, tempMar} o null. */
  function load(lat, lon) {
    var id = lat.toFixed(2) + ',' + lon.toFixed(2);
    var cached = cacheGet(id);
    if (cached) return Promise.resolve(cached);
    var fc = getJSON(url('https://api.open-meteo.com/v1/forecast', lat, lon,
      'pressure_msl,wind_speed_10m,wind_gusts_10m,wind_direction_10m,precipitation,cloud_cover'));
    // el punto marino se corre ~4 km mar adentro (costa expuesta al oeste)
    var mar = getJSON(url('https://marine-api.open-meteo.com/v1/marine', lat, lon - 0.05,
      'wave_height,swell_wave_height,swell_wave_period,swell_wave_direction,sea_surface_temperature'));
    return Promise.allSettled([fc, mar]).then(function (r) {
      var f = r[0].status === 'fulfilled' ? r[0].value : null;
      var m = r[1].status === 'fulfilled' ? r[1].value : null;
      if (!f && !m) return null;
      var base = f || m;
      var t = base.hourly.time.map(function (s) { return s * 1000; });
      var mt = m ? m.hourly.time.map(function (s) { return s * 1000; }) : null;
      var align = function (vals) { // re-muestrea la serie marina a la grilla horaria del pronóstico
        if (!vals) return null;
        if (!f) return vals;
        var idx = {};
        mt.forEach(function (x, i) { idx[x] = vals[i]; });
        return t.map(function (x) { return idx[x] === undefined ? null : idx[x]; });
      };
      var data = {
        t: t,
        presion: series(f, 'pressure_msl'), viento: series(f, 'wind_speed_10m'),
        rafaga: series(f, 'wind_gusts_10m'), dirViento: series(f, 'wind_direction_10m'),
        lluvia: series(f, 'precipitation'), nubes: series(f, 'cloud_cover'),
        ola: align(series(m, 'wave_height')), swell: align(series(m, 'swell_wave_height')),
        periodo: align(series(m, 'swell_wave_period')), dirSwell: align(series(m, 'swell_wave_direction')),
        tempMar: align(series(m, 'sea_surface_temperature'))
      };
      cacheSet(id, data);
      return data;
    }).catch(function () { return null; });
  }

  /** Valor interpolado de la serie 'key' en ms; null si no hay dato. */
  function at(w, key, ms) {
    if (!w || !w[key]) return null;
    var t = w.t, v = w[key];
    if (ms < t[0] || ms > t[t.length - 1]) return null;
    var i = Math.min(t.length - 2, Math.floor((ms - t[0]) / 3600000));
    while (i > 0 && t[i] > ms) i--;
    while (i < t.length - 2 && t[i + 1] < ms) i++;
    var a = v[i], b = v[i + 1];
    if (a === null || b === null) return a !== null ? a : b;
    var f = (ms - t[i]) / (t[i + 1] - t[i]);
    return a + (b - a) * f;
  }

  var api = { load: load, at: at };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Weather = api;
})(this);
