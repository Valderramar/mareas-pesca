/* Utilidades de hora chilena (America/Santiago), con horario de verano/invierno vía Intl. */
(function (root) {
  'use strict';
  var TZ = 'America/Santiago';
  var HOUR = 3600000, DAY = 86400000;

  var fmtParts = new Intl.DateTimeFormat('en-US', {
    timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', weekday: 'short'
  });
  var WD = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

  function parts(ms) {
    var o = {};
    fmtParts.formatToParts(new Date(ms)).forEach(function (p) { o[p.type] = p.value; });
    return { y: +o.year, m: +o.month, d: +o.day, H: +o.hour % 24, M: +o.minute, S: +o.second, wd: WD[o.weekday] };
  }

  /** Desfase local respecto de UTC en minutos (ej. -180 en verano). */
  function offsetMin(ms) {
    var p = parts(ms);
    return Math.round((Date.UTC(p.y, p.m - 1, p.d, p.H, p.M, p.S) - ms) / 60000);
  }

  /** Instante (ms) de la medianoche local del día y-m-d. */
  function dayStart(y, m, d) {
    var guess = Date.UTC(y, m - 1, d);
    var t = guess - offsetMin(guess) * 60000;
    t = guess - offsetMin(t) * 60000;
    return t;
  }

  function dayStartOf(ms) { var p = parts(ms); return dayStart(p.y, p.m, p.d); }
  function addDays(dayMs, n) { var p = parts(dayMs + 12 * HOUR + n * DAY); return dayStart(p.y, p.m, p.d); }
  function dayKey(ms) { var p = parts(ms); return p.y + '-' + pad(p.m) + '-' + pad(p.d); }
  function fromKey(key) { var a = key.split('-').map(Number); return dayStart(a[0], a[1], a[2]); }
  /** Convierte 'YYYY-MM-DD' + 'HH:MM' en hora local a ms. */
  function fromLocal(key, hhmm) {
    var a = key.split('-').map(Number), b = hhmm.split(':').map(Number);
    var guess = Date.UTC(a[0], a[1] - 1, a[2], b[0], b[1]);
    var t = guess - offsetMin(guess) * 60000;
    return guess - offsetMin(t) * 60000;
  }

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function hm(ms) { var p = parts(ms); return pad(p.H) + ':' + pad(p.M); }
  var DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
  var MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  function dateLabel(ms) { var p = parts(ms); return DIAS[p.wd] + ' ' + p.d + ' ' + MESES[p.m - 1]; }
  function utcLabel(ms) { var o = offsetMin(ms) / 60; return 'UTC' + (o >= 0 ? '+' : '−') + Math.abs(o); }
  function dur(msDiff) {
    var m = Math.round(Math.abs(msDiff) / 60000), h = Math.floor(m / 60);
    return (h ? h + ' h ' : '') + (m % 60) + ' min';
  }

  var api = { TZ: TZ, HOUR: HOUR, DAY: DAY, parts: parts, offsetMin: offsetMin, dayStart: dayStart,
    dayStartOf: dayStartOf, addDays: addDays, dayKey: dayKey, fromKey: fromKey, fromLocal: fromLocal,
    hm: hm, dateLabel: dateLabel, utcLabel: utcLabel, dur: dur, pad: pad };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.T = api;
})(this);
