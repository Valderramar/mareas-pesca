/* Pozones (canales de retorno) de Curiñanco: ranking de mayor a menor calidad y botón "Nueva pasada".
 *
 * Los datos los genera el workflow `.github/workflows/canales.yml` (Sentinel-2, canales/canales.py) y quedan en la
 * rama `canales-datos`: ultimo.json, ultimo.kmz, ultimo.png y revision.png. El botón lanza ese workflow con la API
 * de GitHub (workflow_dispatch) usando un token que el usuario pega una vez; el token queda solo en este navegador. */
(function (root) {
  'use strict';
  var REPO = 'Valderramar/mareas-pesca', WORKFLOW = 'canales.yml', RAMA = 'canales-datos';
  var API = 'https://api.github.com/repos/' + REPO;
  var RAW = 'https://raw.githubusercontent.com/' + REPO + '/' + RAMA + '/';
  var K = 'mareas.canales.v1';            // {token, datos, cargado, corrida: {t0}}
  var PAGINA_TOKEN = 'https://github.com/settings/personal-access-tokens/new';
  var MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  var DIA = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
  var POLL_MS = 10000, MAX_MS = 25 * 60000;

  var el = null, visible = false, timer = null, st = leer();

  function leer() { try { return JSON.parse(localStorage.getItem(K)) || {}; } catch (e) { return {}; } }
  function guardar() { try { localStorage.setItem(K, JSON.stringify(st)); } catch (e) { /* modo privado */ } }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); }
  function $(id) { return document.getElementById(id); }
  function km(x) { return x.toFixed(1).replace('.', ','); }
  function km2(x) { return x.toFixed(2).replace('.', ','); }
  function nivel(q) { return q >= 75 ? 3 : q >= 55 ? 2 : q >= 35 ? 1 : 0; }

  function fechaLarga(iso) {          // '2026-12-03' -> 'jue 3 dic'
    var a = iso.split('-').map(Number), d = new Date(Date.UTC(a[0], a[1] - 1, a[2], 12));
    return DIA[d.getUTCDay()] + ' ' + a[2] + ' ' + MES[a[1] - 1];
  }
  function hace(iso) {
    var hoy = T.dayStartOf(Date.now()), dia = T.fromKey(iso);
    var n = Math.round((hoy - dia) / 864e5);
    return n <= 0 ? 'hoy' : n === 1 ? 'ayer' : 'hace ' + n + ' días';
  }

  // ---------- datos ----------
  function cargar() {
    var api = fetch(API + '/contents/ultimo.json?ref=' + RAMA, { headers: { Accept: 'application/vnd.github.raw' }, cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); });
    return api.catch(function () {
      return fetch(RAW + 'ultimo.json?t=' + Date.now(), { cache: 'no-store' })
        .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); });
    }).then(function (d) {
      if (!d || !d.pozones) throw new Error('formato');
      st.datos = d; st.cargado = Date.now(); guardar(); pintar();
      return d;
    });
  }

  function gh(path, opts) {
    opts = opts || {};
    var h = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', Authorization: 'Bearer ' + st.token };
    if (opts.body) h['Content-Type'] = 'application/json';
    return fetch(API + path, { method: opts.method || 'GET', headers: h, body: opts.body, cache: 'no-store' });
  }

  // ---------- botón ----------
  function nuevaPasada() {
    if (!st.token) {
      $('cnToken').open = true;
      estado('Para usar el botón, pega primero tu token de GitHub (abajo).', 'aviso');
      return;
    }
    $('cnBoton').disabled = true;
    estado('Pidiendo la pasada a GitHub…');
    var t0 = Date.now();
    gh('/actions/workflows/' + WORKFLOW + '/dispatches', { method: 'POST', body: JSON.stringify({ ref: 'main' }) })
      .then(function (r) {
        if (r.status === 204) { st.corrida = { t0: t0 }; guardar(); seguir(); return; }
        $('cnBoton').disabled = false;
        if (r.status === 401) estado('GitHub no aceptó el token (¿venció o está mal copiado?).', 'aviso');
        else if (r.status === 403) estado('El token no tiene permiso de Actions (lectura y escritura) en mareas-pesca.', 'aviso');
        else if (r.status === 404) estado('GitHub no encuentra el workflow o el token no ve el repo (' + r.status + ').', 'aviso');
        else estado('GitHub respondió ' + r.status + '. Prueba de nuevo en un rato.', 'aviso');
      })
      .catch(function () { $('cnBoton').disabled = false; estado('Sin conexión: no se pudo pedir la pasada.', 'aviso'); });
  }

  function seguir() {
    clearTimeout(timer);
    var c = st.corrida;
    if (!c) return;
    if (Date.now() - c.t0 > MAX_MS) { terminar('Se demoró demasiado. Revisa la corrida en GitHub.', 'aviso', c.url); return; }
    $('cnBoton').disabled = true;
    gh('/actions/workflows/' + WORKFLOW + '/runs?event=workflow_dispatch&per_page=5')
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (j) {
        var run = (j.workflow_runs || []).filter(function (x) { return Date.parse(x.created_at) >= c.t0 - 120000; })
          .sort(function (a, b) { return Date.parse(b.created_at) - Date.parse(a.created_at); })[0];
        var seg = Math.round((Date.now() - c.t0) / 1000), reloj = Math.floor(seg / 60) + ':' + T.pad(seg % 60);
        if (!run) { estado('Esperando que GitHub parta… ' + reloj); }
        else {
          c.url = run.html_url; guardar();
          if (run.status !== 'completed') {
            estado((run.status === 'in_progress' ? 'Analizando las pasadas de Sentinel-2… ' : 'En cola en GitHub… ') + reloj +
              ' <span class="muted">(suele tardar 2–4 min; puedes cerrar la app)</span>');
          } else if (run.conclusion === 'success') {
            estado('Listo. Cargando el ranking…');
            var antes = st.datos && st.datos.generado;
            return recargar(antes, 4);
          } else {
            terminar('La corrida terminó con error (' + run.conclusion + ').', 'aviso', run.html_url);
            return;
          }
        }
        timer = setTimeout(seguir, POLL_MS);
      })
      .catch(function () { estado('Sin conexión; reintento en unos segundos…'); timer = setTimeout(seguir, POLL_MS); });
  }

  function recargar(antes, intentos) {
    return cargar().then(function (d) {
      if (d.generado === antes && intentos > 1) { timer = setTimeout(function () { recargar(antes, intentos - 1); }, 5000); return; }
      terminar(d.generado === antes ? 'Terminó, pero no llegó un ranking nuevo todavía. Recarga en un minuto.'
        : 'Ranking actualizado con la pasada del ' + fechaLarga(d.pasada.fecha) + '.', d.generado === antes ? 'aviso' : 'ok');
    }).catch(function () { terminar('Terminó, pero no pude bajar el ranking. Recarga en un minuto.', 'aviso'); });
  }

  function terminar(msg, tipo, url) {
    clearTimeout(timer);
    st.corrida = null; guardar();
    $('cnBoton').disabled = false;
    estado(msg + (url ? ' <a href="' + esc(url) + '" target="_blank" rel="noopener">Ver en GitHub</a>' : ''), tipo);
  }

  function estado(html, tipo) {
    var e = $('cnEstado');
    if (!e) return;
    e.className = 'small cn-estado' + (tipo ? ' ' + tipo : '');
    e.innerHTML = html;
  }

  // ---------- vista ----------
  function armar() {
    el.innerHTML =
      '<h2>Pozones de Curiñanco</h2>' +
      '<div id="cnInfo" class="muted small"></div>' +
      '<ol id="cnLista" class="pozones"></ol>' +
      '<div id="cnArchivos" class="row small"></div>' +
      '<button type="button" class="primary" id="cnBoton">Nueva pasada</button>' +
      '<div id="cnEstado" class="small cn-estado"></div>' +
      '<details id="cnToken"><summary class="small">Token de GitHub para el botón</summary>' +
      '<div class="texto small">' +
      '<p>El botón le pide a GitHub que analice las pasadas más recientes de Sentinel-2 (gratis, en sus servidores). ' +
      'Para eso necesita un token tuyo, que se guarda solo en este teléfono:</p>' +
      '<ol><li>Entra a <a href="' + PAGINA_TOKEN + '" target="_blank" rel="noopener">GitHub → Fine-grained token</a>.</li>' +
      '<li><b>Repository access:</b> Only select repositories → <b>mareas-pesca</b>.</li>' +
      '<li><b>Permissions → Actions:</b> Read and write. Nada más.</li>' +
      '<li>Genera, copia y pégalo aquí.</li></ol>' +
      '<label>Token<input id="cnTokenIn" type="password" autocomplete="off" placeholder="github_pat_…"></label>' +
      '<div class="row"><button type="button" id="cnTokenOk">Guardar token</button>' +
      '<button type="button" id="cnTokenBorrar">Borrar</button><span id="cnTokenMsg" class="muted"></span></div>' +
      '</div></details>' +
      '<p class="muted small">Calidad 0–100: 40 % qué tan marcado está el canal en la última pasada, 40 % en cuántas fechas ' +
      'aparece y 20 % su persistencia. Área: el tramo de playa donde está el canal, desde la orilla hasta la rompiente ' +
      '(se ve dibujada en el KMZ). Imagen de 10 m: los canales se mueven con cada temporal, confírmalos en terreno ' +
      '(agua oscura sin rompiente entre la espuma).</p>';
    $('cnBoton').addEventListener('click', nuevaPasada);
    $('cnTokenOk').addEventListener('click', function () {
      var v = $('cnTokenIn').value.trim();
      if (!v) return;
      st.token = v; guardar(); $('cnTokenIn').value = '';
      $('cnTokenMsg').textContent = 'Guardado.';
      estado('');
    });
    $('cnTokenBorrar').addEventListener('click', function () {
      delete st.token; guardar(); $('cnTokenMsg').textContent = 'Borrado.';
    });
  }

  function pintar() {
    if (!el || !$('cnLista')) return;
    var d = st.datos;
    $('cnTokenMsg').textContent = st.token ? 'Hay un token guardado.' : '';
    if (!d) {
      $('cnInfo').textContent = 'Todavía no hay un ranking guardado. Toca "Nueva pasada" para generarlo.';
      $('cnLista').innerHTML = ''; $('cnArchivos').innerHTML = '';
      return;
    }
    var p = d.pasada || {};
    $('cnInfo').innerHTML = 'Pasada Sentinel-2 del <b>' + esc(fechaLarga(p.fecha)) + '</b> (' + esc(hace(p.fecha)) + ') · ' +
      (d.fechas_usadas || []).length + ' fechas comparadas' +
      (navigator.onLine === false ? ' · <span class="aviso">sin conexión, datos guardados</span>' : '');
    var lista = (d.pozones || []).slice().sort(function (a, b) { return b.calidad - a.calidad || a.rango - b.rango; });
    $('cnLista').innerHTML = lista.map(function (z, i) {
      var mapa = 'https://www.google.com/maps/search/?api=1&query=' + z.lat + ',' + z.lon;
      return '<li class="pozon"><span class="rango lvl-' + nivel(z.calidad) + '">' + (i + 1) + '</span>' +
        '<div class="pz"><div><b>km ' + km(z.km) + '</b> <span class="pill lvl-' + nivel(z.calidad) + '">' + z.calidad + '</span></div>' +
        '<div class="small muted">' + esc(z.estado) + ' · ' + z.fechas_con_canal + ' de ' + z.fechas_usadas + ' fechas</div>' +
        (z.ancho_m ? '<div class="small">Área: km ' + km2(z.km_desde) + '–' + km2(z.km_hasta) + ' · ~' + z.ancho_m +
          ' m de ancho · ~' + z.largo_m + ' m mar adentro</div>' : '') + '</div>' +
        '<a class="btn small" href="' + mapa + '" target="_blank" rel="noopener">Mapa</a></li>';
    }).join('') || '<li class="muted small">La última pasada no mostró canales claros.</li>';
    var a = d.archivos || {};
    $('cnArchivos').innerHTML = [['kmz', 'KMZ (Google Earth)'], ['imagen', 'Imagen'], ['revision', 'Revisión']]
      .filter(function (x) { return a[x[0]]; })
      .map(function (x) { return '<a class="btn" href="' + RAW + esc(a[x[0]]) + '" target="_blank" rel="noopener">' + x[1] + '</a>'; }).join('');
  }

  // ---------- API pública ----------
  root.Canales = {
    iniciar: function (seccion) {
      el = seccion;
      if (!el) return;
      armar();
      pintar();
      cargar().catch(function () { pintar(); });
      if (st.corrida) seguir();
    },
    // solo se muestra en Curiñanco
    mostrar: function (lugarId) {
      if (!el) return;
      visible = lugarId === 'curinanco';
      el.hidden = !visible;
    },
    _estado: function () { return st; }
  };
})(this);
