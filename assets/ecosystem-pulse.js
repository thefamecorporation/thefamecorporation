/*! ecosystem-pulse.js v1.0.1 — pulsation écosystème Fame Software (2026-12-09).
 *
 * Enregistre le site auprès du serveur (POST /api/ecosystem/heartbeat) et
 * exécute les tâches distribuées qu'il peut réellement faire côté client
 * (claim/done/fail vers /api/ecosystem/tasks/*).
 *
 * Règles :
 * - Jamais bloquant : chargé avec `defer`, travail différé, erreurs avalées
 *   silencieusement (console.debug seulement). Aucun secret ici.
 * - v1.0.1 : la pulsation est ANONYME depuis le serveur v1.3.54 — le
 *   registre restait à 0/16 car la pulsation exigeait une session
 *   connectée. Le serveur n'accepte que : site (liste fixe de 16),
 *   santé, version, charge, capacités. Aucune donnée personnelle, aucun
 *   identifiant visiteur, aucun tracking : c'est un heartbeat de site,
 *   pas une mesure d'audience. Si une session existe, elle est jointe
 *   (pulsation authentifiée : alerte version_drift possible).
 * - Les TÂCHES restent authentifiées (claim/done/fail exigent une
 *   session) : un faux « done » anonyme serait un faux travail. Sans
 *   session, le poll de tâches reste muet.
 * - Ne réclame QUE les types de tâches exécutables dans le navigateur :
 *   health_check, sync_check, cache_refresh. Les autres types restent en
 *   attente pour le serveur ou un autre agent — jamais de faux « done ».
 * - Applique l'intervalle de pulsation renvoyé par le serveur
 *   (autoCorrected.heartbeatIntervalMs), défaut 5 min.
 *
 * Usage dans chaque index.html, juste avant </body> :
 *   <script src="assets/ecosystem-pulse.js" data-site="relay" defer></script>
 * Attributs optionnels : data-version="1.3.54".
 */
(function () {
  'use strict';

  var DEFAULT_SERVER = 'https://fame-server.thastevefame.workers.dev';
  var LOGIN_KEY = 'fame-pin-login-token';
  var LOGIN_EXP_KEY = 'fame-pin-login-expires';
  var DEFAULT_INTERVAL_MS = 5 * 60 * 1000;
  var TASK_POLL_MS = 10 * 60 * 1000;
  var FETCH_TIMEOUT_MS = 8000;
  var SUPPORTED_TASK_TYPES = { health_check: 1, sync_check: 1, cache_refresh: 1 };
  var QUOTE_CACHE_KEYS = ['fame.quotes.v1', 'omega.lastQuotes.v1', 'marketpulse.quotes.v1', 'zeta-quotes-v1'];

  function debug() {
    try {
      if (window.console && window.console.debug) window.console.debug.apply(window.console, ['[eco-pulse]'].concat(Array.prototype.slice.call(arguments)));
    } catch (e) { /* ignore */ }
  }

  function siteSlug() {
    try {
      var s = document.currentScript;
      if (s && s.getAttribute('data-site')) return s.getAttribute('data-site');
    } catch (e) { /* ignore */ }
    try {
      var el = document.querySelector('script[data-site]');
      if (el) return el.getAttribute('data-site');
    } catch (e) { /* ignore */ }
    if (window.FAME_ECO_SITE) return String(window.FAME_ECO_SITE);
    return '';
  }

  function siteVersion() {
    try {
      var s = document.currentScript;
      if (s && s.getAttribute('data-version')) return s.getAttribute('data-version');
    } catch (e) { /* ignore */ }
    return '';
  }

  function serverBase() {
    try {
      if (window.Fame && window.Fame.SERVER) return String(window.Fame.SERVER).replace(/\/+$/, '');
    } catch (e) { /* ignore */ }
    return DEFAULT_SERVER;
  }

  function readSession() {
    try {
      var token = window.localStorage.getItem(LOGIN_KEY);
      if (!token) return null;
      var exp = Number(window.localStorage.getItem(LOGIN_EXP_KEY) || 0);
      if (exp && Date.now() >= exp) return null;
      return token;
    } catch (e) { return null; }
  }

  function fetchJson(url, options) {
    var ctrl = null;
    var timer = null;
    try {
      if (typeof AbortController !== 'undefined') {
        ctrl = new AbortController();
        timer = setTimeout(function () { try { ctrl.abort(); } catch (e) { /* ignore */ } }, FETCH_TIMEOUT_MS);
      }
    } catch (e) { /* ignore */ }
    var opts = options || {};
    if (ctrl) opts.signal = ctrl.signal;
    return window.fetch(url, opts).then(function (res) {
      if (timer) clearTimeout(timer);
      if (!res.ok) {
        var err = new Error('http ' + res.status);
        err.status = res.status;
        throw err;
      }
      return res.json().catch(function () { return null; });
    }).catch(function (e) {
      if (timer) clearTimeout(timer);
      throw e;
    });
  }

  function apiFetch(path, method, body, token) {
    var headers = { 'Content-Type': 'application/json' };
    if (token) headers['X-Login-Session'] = token;
    var opts = { method: method || 'GET', headers: headers };
    if (body !== undefined) opts.body = JSON.stringify(body);
    // Fame.fetchRaw (fame-core.js) ajoute la bascule principal -> secours
    // sur les lectures ; pour les écritures on passe par le principal seul.
    if (method === 'GET' && window.Fame && typeof window.Fame.fetchRaw === 'function') {
      return window.Fame.fetchRaw(path, { method: 'GET', headers: headers }).then(function (r) {
        if (!r.response.ok) {
          var err = new Error('http ' + r.response.status);
          err.status = r.response.status;
          throw err;
        }
        return r.response.json().catch(function () { return null; });
      });
    }
    return fetchJson(serverBase() + path, opts);
  }

  function loadPct() {
    try {
      if (window.performance && window.performance.memory) {
        var m = window.performance.memory;
        if (m.jsHeapSizeLimit > 0) return Math.max(0, Math.min(100, Math.round((m.usedJSHeapSize / m.jsHeapSizeLimit) * 100)));
      }
    } catch (e) { /* ignore */ }
    return 0;
  }

  var SITE = siteSlug();
  var VERSION = siteVersion();
  var intervalMs = DEFAULT_INTERVAL_MS;
  var lastBeatAt = 0;
  var taskRunning = false;

  function heartbeat() {
    // v1.0.1 : pulsation anonyme (serveur v1.3.54) — la session, si elle
    // existe, est jointe mais n'est plus exigée. Sans session, le serveur
    // enregistre quand même le site (santé « offline » déclarée ignorée,
    // pas d'alerte version_drift, écriture limitée à 1/min/site).
    var token = readSession();
    return apiFetch('/api/ecosystem/heartbeat', 'POST', {
      site: SITE,
      health: 'ok',
      version: VERSION,
      loadPct: loadPct(),
      capabilities: ['browser-pulse']
    }, token).then(function (data) {
      lastBeatAt = Date.now();
      if (data && data.autoCorrected && typeof data.autoCorrected.heartbeatIntervalMs === 'number') {
        var next = data.autoCorrected.heartbeatIntervalMs;
        if (next >= 60000 && next <= 3600000) intervalMs = next;
      }
      debug('heartbeat ok', data && data.site, 'intervalle', intervalMs);
      return data;
    }).catch(function (e) {
      debug('heartbeat ignoré :', e && (e.status || e.message));
      return null;
    });
  }

  function runTask(task) {
    if (task.type === 'health_check') {
      return apiFetch('/api/health', 'GET', undefined, readSession()).then(function (d) {
        return 'health ok' + (d && d.version ? ' v' + d.version : '');
      });
    }
    if (task.type === 'sync_check') {
      return apiFetch('/api/ecosystem/status', 'GET', undefined, readSession()).then(function (d) {
        if (!d) throw new Error('status vide');
        return 'status lu : ' + (d.online || 0) + ' en ligne, ' + (d.unknown || 0) + ' inconnus';
      });
    }
    if (task.type === 'cache_refresh') {
      var cleared = 0;
      try {
        QUOTE_CACHE_KEYS.forEach(function (k) {
          if (window.localStorage.getItem(k) !== null) { window.localStorage.removeItem(k); cleared++; }
        });
      } catch (e) { /* ignore */ }
      return Promise.resolve('caches locaux vidés : ' + cleared + ' clé(s)');
    }
    return Promise.reject(new Error('type non pris en charge côté client : ' + task.type));
  }

  function pollTasks() {
    if (taskRunning) return Promise.resolve();
    var token = readSession();
    if (!token) return Promise.resolve();
    taskRunning = true;
    return apiFetch('/api/ecosystem/tasks?site=' + encodeURIComponent(SITE) + '&status=pending&limit=10', 'GET', undefined, token)
      .then(function (data) {
        var tasks = (data && data.tasks) || [];
        var next = null;
        for (var i = 0; i < tasks.length; i++) {
          if (SUPPORTED_TASK_TYPES[tasks[i].type]) { next = tasks[i]; break; }
        }
        if (!next) return null;
        debug('tâche réclamée :', next.id, next.type);
        return apiFetch('/api/ecosystem/tasks/' + encodeURIComponent(next.id) + '/claim', 'POST', { site: SITE }, token)
          .then(function () { return runTask(next); })
          .then(function (result) {
            return apiFetch('/api/ecosystem/tasks/' + encodeURIComponent(next.id) + '/done', 'POST', { site: SITE, result: String(result).slice(0, 1024) }, token)
              .then(function () { debug('tâche terminée :', next.id); });
          })
          .catch(function (e) {
            debug('tâche échouée :', next.id, e && (e.status || e.message));
            return apiFetch('/api/ecosystem/tasks/' + encodeURIComponent(next.id) + '/fail', 'POST', { site: SITE, error: String((e && e.message) || 'erreur').slice(0, 512) }, token)
              .catch(function () { /* ignore */ });
          });
      })
      .catch(function (e) { debug('poll tâches ignoré :', e && (e.status || e.message)); })
      .then(function () { taskRunning = false; });
  }

  function beatLoop() {
    heartbeat().then(function () {
      setTimeout(beatLoop, intervalMs);
    });
  }

  function taskLoop() {
    pollTasks().then(function () {
      setTimeout(taskLoop, TASK_POLL_MS);
    });
  }

  function start() {
    if (!SITE) { debug('pas de data-site — pulsation désactivée'); return; }
    if (typeof window.fetch !== 'function') { debug('fetch indisponible'); return; }
    // Premier battement peu après le chargement, puis en boucle.
    setTimeout(beatLoop, 2000);
    setTimeout(taskLoop, 15000);
    try {
      document.addEventListener('visibilitychange', function () {
        if (!document.hidden && Date.now() - lastBeatAt > intervalMs) heartbeat();
      });
    } catch (e) { /* ignore */ }
  }

  window.FameEcoPulse = {
    site: SITE,
    version: '1.0.1',
    heartbeat: heartbeat,
    pollTasks: pollTasks,
    intervalMs: function () { return intervalMs; }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})();
