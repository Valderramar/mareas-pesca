/* Prediccion armonica de mareas. Port directo de tools/tide.py (ver tools/check_js.py).
 * Tiempos en milisegundos epoch (UTC). Alturas en metros sobre el nivel de referencia del modelo. */
(function (root) {
  'use strict';
  var DEG = Math.PI / 180;

  // nombre: [coeficientes sobre (tau, s, h, p, N, p1), desfase grados, tipo nodal]
  var CONST = {
    M2: [[2, 0, 0, 0, 0, 0], 0, 'M2'],
    S2: [[2, 2, -2, 0, 0, 0], 0, '1'],
    N2: [[2, -1, 0, 1, 0, 0], 0, 'M2'],
    K2: [[2, 2, 0, 0, 0, 0], 0, 'K2'],
    NU2: [[2, -1, 2, -1, 0, 0], 0, 'M2'],
    '2N2': [[2, -2, 0, 2, 0, 0], 0, 'M2'],
    K1: [[1, 1, 0, 0, 0, 0], 90, 'K1'],
    O1: [[1, -1, 0, 0, 0, 0], -90, 'O1'],
    P1: [[1, 1, -2, 0, 0, 0], -90, '1'],
    Q1: [[1, -2, 0, 1, 0, 0], -90, 'O1'],
    M4: [[4, 0, 0, 0, 0, 0], 0, 'M4'],
    MS4: [[4, 2, -2, 0, 0, 0], 0, 'M2'],
    MN4: [[4, -1, 0, 1, 0, 0], 0, 'M4'],
    M6: [[6, 0, 0, 0, 0, 0], 0, 'M6'],
    SA: [[0, 0, 1, 0, 0, -1], 0, '1'],
    SSA: [[0, 0, 2, 0, 0, 0], 0, '1'],
    MM: [[0, 1, 0, -1, 0, 0], 0, 'Mm'],
    MF: [[0, 2, 0, 0, 0, 0], 0, 'Mf'],
    MU2: [[2, -2, 2, 0, 0, 0], 0, 'M2'],
    L2: [[2, 1, 0, -1, 0, 0], 180, 'M2'],
    T2: [[2, 2, -3, 0, 0, 1], 0, '1'],
    M3: [[3, 0, 0, 0, 0, 0], 180, 'M3'],
    '2MS6': [[6, 2, -2, 0, 0, 0], 0, 'M4']
  };

  function jd(ms) { return ms / 86400000 + 2440587.5; }

  function mod1(x) { return x - Math.floor(x); }

  function astro(j) {
    var T = (j - 2451545.0) / 36525.0;
    var s = 218.3164477 + 481267.88123421 * T;
    var h = 280.4664567 + 36000.76982779 * T;
    var p = 83.3532465 + 4069.0137287 * T;
    var N = 125.04452 - 1934.136261 * T;
    var p1 = 282.93768 + 1.71946 * T;
    var Tsun = 360.0 * mod1(j - 2451545.0);
    var tau = Tsun + h - s;
    return [tau, s, h, p, N, p1];
  }

  function nodal(kind, N) {
    var n = N * DEG, f, u, r;
    switch (kind) {
      case '1': return [1, 0];
      case 'M2': return [1.0004 - 0.0373 * Math.cos(n) + 0.0002 * Math.cos(2 * n), -2.14 * Math.sin(n)];
      case 'K1':
        return [1.0060 + 0.1150 * Math.cos(n) - 0.0088 * Math.cos(2 * n) + 0.0006 * Math.cos(3 * n),
          -8.86 * Math.sin(n) + 0.68 * Math.sin(2 * n) - 0.07 * Math.sin(3 * n)];
      case 'O1':
        return [1.0089 + 0.1871 * Math.cos(n) - 0.0147 * Math.cos(2 * n) + 0.0014 * Math.cos(3 * n),
          10.80 * Math.sin(n) - 1.34 * Math.sin(2 * n) + 0.19 * Math.sin(3 * n)];
      case 'K2':
        return [1.0241 + 0.2863 * Math.cos(n) + 0.0083 * Math.cos(2 * n) - 0.0015 * Math.cos(3 * n),
          -17.74 * Math.sin(n) + 0.68 * Math.sin(2 * n) - 0.04 * Math.sin(3 * n)];
      case 'M4': r = nodal('M2', N); return [r[0] * r[0], 2 * r[1]];
      case 'M6': r = nodal('M2', N); return [r[0] * r[0] * r[0], 3 * r[1]];
      case 'M3': r = nodal('M2', N); return [Math.pow(r[0], 1.5), 1.5 * r[1]];
      case 'Mm': return [1.0 - 0.130 * Math.cos(n), 0];
      case 'Mf':
        return [1.043 + 0.414 * Math.cos(n), -23.7 * Math.sin(n) + 2.7 * Math.sin(2 * n) - 0.4 * Math.sin(3 * n)];
    }
    throw new Error('tipo nodal desconocido ' + kind);
  }

  /** Crea un predictor a partir del JSON del modelo. opts.offsetMin corre las horas, opts.escala multiplica
   * las alturas sobre el nivel de reducción (puerto secundario) y opts.offsetM suma altura. */
  function Predictor(modelo, opts) {
    opts = opts || {};
    this.Z0 = modelo.Z0;
    this.escala = opts.escala || 1;
    this.offsetM = opts.offsetM || 0;
    this.shift = (opts.offsetMin || 0) * 60000;
    this.terms = [];
    for (var name in modelo.constituyentes) {
      var c = CONST[name];
      if (!c) continue;
      var Hg = modelo.constituyentes[name];
      this.terms.push({ d: c[0], off: c[1], kind: c[2], H: Hg[0], g: Hg[1] });
    }
    // amplitud de referencia para el coeficiente (rango medio de sicigias con desigualdad diurna)
    var amp = function (n) { return modelo.constituyentes[n] ? modelo.constituyentes[n][0] : 0; };
    this.refRange = 2 * this.escala * (amp('M2') + amp('S2') + amp('K1') + amp('O1'));
  }

  /** Altura en el instante ms (epoch). */
  Predictor.prototype.height = function (ms) {
    var j = jd(ms - this.shift);
    var a = astro(j), N = a[4], z = this.Z0;
    for (var i = 0; i < this.terms.length; i++) {
      var t = this.terms[i], d = t.d;
      var V = d[0] * a[0] + d[1] * a[1] + d[2] * a[2] + d[3] * a[3] + d[4] * a[4] + d[5] * a[5] + t.off;
      var fu = nodal(t.kind, N);
      z += fu[0] * t.H * Math.cos((V + fu[1] - t.g) * DEG);
    }
    return this.escala * z + this.offsetM;
  };

  Predictor.prototype.slope = function (ms) { // m/h
    var e = 30000;
    return (this.height(ms + e) - this.height(ms - e)) / (2 * e) * 3600000;
  };

  /** Pleamares y bajamares entre t0 y t1 (ms). Devuelve [{t, h, tipo:'H'|'L'}]. */
  Predictor.prototype.extremes = function (t0, t1) {
    var step = 10 * 60000, out = [];
    var t = t0, d = this.slope(t);
    while (t < t1) {
      var t2 = t + step, d2 = this.slope(t2);
      if ((d > 0 && d2 <= 0) || (d < 0 && d2 >= 0)) {
        var lo = t, hi = t2, up = d > 0;
        for (var k = 0; k < 25; k++) {
          var mid = 0.5 * (lo + hi);
          if ((this.slope(mid) > 0) === up) lo = mid; else hi = mid;
        }
        var tm = Math.round(0.5 * (lo + hi));
        out.push({ t: tm, h: this.height(tm), tipo: up ? 'H' : 'L' });
      }
      t = t2; d = d2;
    }
    return out;
  };

  /** Curva muestreada cada stepMin minutos. */
  Predictor.prototype.curve = function (t0, t1, stepMin) {
    var st = (stepMin || 10) * 60000, out = [];
    for (var t = t0; t <= t1; t += st) out.push({ t: t, h: this.height(t) });
    return out;
  };

  /** Coeficiente 0-120 aprox: mayor rango entre extremos consecutivos / rango de referencia. */
  Predictor.prototype.coefficient = function (extremes) {
    var r = 0;
    for (var i = 1; i < extremes.length; i++) r = Math.max(r, Math.abs(extremes[i].h - extremes[i - 1].h));
    return Math.round(100 * r / this.refRange);
  };

  var api = { Predictor: Predictor, jd: jd, astro: astro, nodal: nodal, CONST: CONST };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Tide = api;
})(this);
