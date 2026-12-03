/* fame-core.js — noyau partagé des 6 applications Fame Software (v1.0).
 *
 * Une seule implémentation, au lieu de 6 copiées-collées, pour :
 *  - la bascule principal -> secours (serveurs Cloudflare),
 *  - l'échappement HTML, les toasts, le sélecteur $,
 *  - le cache des cours (1 seule clé localStorage) et de la santé,
 *  - le cycle de 60 s avec garde onglet caché + vol unique.
 *
 * RÈGLES (reprises des 6 applis, ne pas les assouplir) :
 *  - les appels POST et tout ce qui touche PayPal / admin ne passent JAMAIS
 *    par le secours (primaryOnly) : ils restent sur le principal ;
 *  - la bascule a lieu sur erreur réseau / délai dépassé ou HTTP >= 500.
 *    Une réponse 4xx du principal est renvoyée telle quelle (le secours,
 *    même code et mêmes données, répondrait pareil) ;
 *  - aucun montant, aucune note, aucune donnée n'est inventée ici.
 *
 * Utilisation : charger ce fichier AVANT le script principal de l'appli :
 *   <script src="assets/fame-core.js"></script>
 * Puis utiliser window.Fame.* à la place des fonctions locales, et brancher
 * l'affichage propre à l'appli sur Fame.onServerUsed = function (server) {}.
 */
(function (global) {
  "use strict";

  var PRIMARY = "https://fame-server.thastevefame.workers.dev";
  var BACKUP = "https://fame-server-backup.thastevefame.workers.dev";
  var DEFAULT_TIMEOUT_MS = 8000;
  var QUOTES_TTL_MS = 60 * 1000;
  var HEALTH_TTL_MS = 5 * 60 * 1000;

  var SERVERS = [
    { key: "principal", label: "Principal", base: PRIMARY, host: "fame-server.thastevefame.workers.dev" },
    { key: "secours", label: "Secours", base: BACKUP, host: "fame-server-backup.thastevefame.workers.dev" }
  ];

  /* Clé unique du cache des cours (les 6 applis partagent la même origine,
     donc le même localStorage). Anciennes clés nettoyées à la première
     lecture : omega.lastQuotes.v1, marketpulse.quotes.v1, zeta-quotes-v1. */
  var QUOTES_KEY = "fame.quotes.v1";
  var LEGACY_QUOTES_KEYS = ["omega.lastQuotes.v1", "marketpulse.quotes.v1", "zeta-quotes-v1"];

  var Fame = {
    version: "1.0.0",
    SERVERS: SERVERS,
    SERVER: PRIMARY,
    SERVER_BACKUP: BACKUP,
    QUOTES_KEY: QUOTES_KEY,
    activeServer: null, /* dernier serveur ayant répondu : SERVERS[i] ou null */
    onServerUsed: null /* function (server) — branchement UI propre à chaque appli */
  };

  function $(id) { return document.getElementById(id); }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  /* Toast : utilise le conteneur #toast de l'appli (Relay, Business Ultimum)
     s'il existe, sinon crée un conteneur fixe neutre. Bunkers OS garde son
     propre toast (icône bouclier) et n'utilise pas celui-ci. */
  var toastTimer = null;
  function toast(msg) {
    var t = $("toast");
    if (t) {
      t.textContent = msg;
      t.classList.add("show");
      if (toastTimer) clearTimeout(toastTimer);
      toastTimer = setTimeout(function () { t.classList.remove("show"); }, 3200);
      return;
    }
    var box = $("fame-toast");
    if (!box) {
      box = document.createElement("div");
      box.id = "fame-toast";
      box.style.cssText = "position:fixed;left:50%;transform:translateX(-50%);bottom:20px;background:#111827;color:#f9fafb;padding:12px 18px;border-radius:999px;font-size:14px;z-index:9999;box-shadow:0 8px 24px rgba(0,0,0,.35);display:none";
      document.body.appendChild(box);
    }
    box.textContent = msg;
    box.style.display = "block";
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { box.style.display = "none"; }, 3200);
  }

  function setActiveServer(server) {
    Fame.activeServer = server || null;
    if (typeof Fame.onServerUsed === "function") {
      try { Fame.onServerUsed(Fame.activeServer); } catch (e) { /* l'UI ne doit jamais casser l'appel */ }
    }
  }

  /* Fetch avec délai maximal. Ne jette jamais : renvoie toujours un objet. */
  function fetchTimed(url, timeoutMs) {
    var s = Date.now();
    var ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, timeoutMs || DEFAULT_TIMEOUT_MS) : null;
    return fetch(url, ctrl ? { signal: ctrl.signal } : undefined).then(function (r) {
      if (timer) clearTimeout(timer);
      return r.json().catch(function () { return null; }).then(function (d) {
        return { ok: r.ok, ms: Date.now() - s, data: d, status: r.status, timeout: false };
      });
    }).catch(function (e) {
      if (timer) clearTimeout(timer);
      return { ok: false, ms: Date.now() - s, data: null, status: 0, timeout: !!(e && e.name === "AbortError") };
    });
  }

  /* Un GET JSON, sans bascule. Jette sur erreur réseau, délai ou HTTP !ok. */
  function fetchJSONOnce(url, timeoutMs) {
    var ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, timeoutMs || DEFAULT_TIMEOUT_MS) : null;
    return fetch(url, ctrl ? { signal: ctrl.signal } : undefined).then(function (r) {
      if (timer) clearTimeout(timer);
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    }).catch(function (e) { if (timer) clearTimeout(timer); throw e; });
  }

  /* Bascule principal -> secours. opts : { method, body, headers,
     timeoutMs, primaryOnly, acceptHttpError }.
     Renvoie { response, server }. Ne jette que si les deux serveurs
     échouent (ou le principal seul si primaryOnly / POST).
     HTTP >= 500 ou erreur réseau -> bascule ; 4xx -> renvoyé tel quel. */
  function fetchRaw(path, opts) {
    opts = opts || {};
    var method = (opts.method || "GET").toUpperCase();
    var timeoutMs = opts.timeoutMs || DEFAULT_TIMEOUT_MS;
    var primaryOnly = !!opts.primaryOnly || method !== "GET";
    var tries = primaryOnly ? [SERVERS[0]] : SERVERS;
    var lastErr = null;
    var i = 0;
    function attempt() {
      var srv = tries[i];
      var ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
      var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, timeoutMs) : null;
      var o = { signal: ctrl ? ctrl.signal : undefined, method: method };
      if (opts.body != null) o.body = opts.body;
      if (opts.headers) o.headers = opts.headers;
      return fetch(srv.base + path, o).then(function (r) {
        if (timer) clearTimeout(timer);
        if (r.status >= 500 && i + 1 < tries.length) { i++; return attempt(); }
        setActiveServer(srv);
        return { response: r, server: srv };
      }).catch(function (e) {
        if (timer) clearTimeout(timer);
        lastErr = e;
        if (i + 1 < tries.length) { i++; return attempt(); }
        throw lastErr;
      });
    }
    return attempt();
  }

  /* GET JSON avec bascule. Renvoie les données ; jette si les deux
     serveurs échouent ou si la réponse HTTP est en erreur. */
  function fetchJSON(path, opts) {
    return fetchRaw(path, opts).then(function (out) {
      if (!out.response.ok) throw new Error("HTTP " + out.response.status);
      return out.response.json();
    });
  }

  /* Version chronométrée de la bascule (diagnostics) : ne jette jamais,
     renvoie le résultat du principal, ou du secours s'il répond mieux. */
  function fetchTimedFailover(path, timeoutMs) {
    return fetchTimed(PRIMARY + path, timeoutMs).then(function (r) {
      if (r.ok) { setActiveServer(SERVERS[0]); return r; }
      return fetchTimed(BACKUP + path, timeoutMs).then(function (r2) {
        if (r2.ok) setActiveServer(SERVERS[1]);
        return r2.ok ? r2 : r;
      });
    });
  }

  /* ---------- Cache des cours (60 s, localStorage + mémoire) ---------- */
  var quotesMem = null; /* { data, at } */
  function readQuotesCache() {
    if (quotesMem) return quotesMem;
    try {
      var raw = localStorage.getItem(QUOTES_KEY);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      if (!parsed || !parsed.data) return null;
      quotesMem = { data: parsed.data, at: parsed.at || 0 };
      return quotesMem;
    } catch (e) { return null; }
  }
  function writeQuotesCache(data) {
    quotesMem = { data: data, at: Date.now() };
    try {
      localStorage.setItem(QUOTES_KEY, JSON.stringify(quotesMem));
      LEGACY_QUOTES_KEYS.forEach(function (k) { localStorage.removeItem(k); });
    } catch (e) { /* stockage indisponible : le cache mémoire suffit */ }
  }
  /* Cours en direct, avec repli sur le dernier relevé connu (étiqueté
     hors-ligne par l'appelant). Renvoie { data, offline, at, server }. */
  function getQuotes(force) {
    var cached = readQuotesCache();
    if (!force && cached && (Date.now() - cached.at) < QUOTES_TTL_MS) {
      return Promise.resolve({ data: cached.data, offline: false, at: cached.at, server: Fame.activeServer });
    }
    return fetchJSON("/api/quotes").then(function (d) {
      writeQuotesCache(d);
      return { data: d, offline: false, at: Date.now(), server: Fame.activeServer };
    }).catch(function (e) {
      if (cached) return { data: cached.data, offline: true, at: cached.at, server: Fame.activeServer };
      throw e;
    });
  }

  /* ---------- Santé du serveur (cache mémoire 5 min) ---------- */
  var healthMem = null; /* { data, server, at } */
  function getHealth(force) {
    if (!force && healthMem && (Date.now() - healthMem.at) < HEALTH_TTL_MS) {
      return Promise.resolve({ data: healthMem.data, server: healthMem.server });
    }
    return fetchJSON("/api/health").then(function (d) {
      healthMem = { data: d, server: Fame.activeServer, at: Date.now() };
      return { data: d, server: Fame.activeServer };
    });
  }

  /* ---------- Cycle régulier (60 s) ----------
     N'exécute fn que si l'onglet est visible et qu'aucune exécution
     précédente n'est encore en cours (vol unique). Relance à la
     réapparition de l'onglet. Renvoie une fonction d'arrêt. */
  function every(fn, ms) {
    ms = ms || 60000;
    var inFlight = false;
    function run() {
      if (document.hidden || inFlight) return;
      var r;
      try { r = fn(); } catch (e) { return; }
      if (r && typeof r.then === "function") {
        inFlight = true;
        r.then(function () { inFlight = false; }, function () { inFlight = false; });
      }
    }
    var id = setInterval(run, ms);
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden) run();
    });
    run();
    return function () { clearInterval(id); };
  }

  Fame.$ = $;
  Fame.esc = esc;
  Fame.toast = toast;
  Fame.fetchTimed = fetchTimed;
  Fame.fetchJSONOnce = fetchJSONOnce;
  Fame.fetchRaw = fetchRaw;
  Fame.fetchJSON = fetchJSON;
  Fame.fetchTimedFailover = fetchTimedFailover;
  Fame.readQuotesCache = readQuotesCache;
  Fame.writeQuotesCache = writeQuotesCache;
  Fame.getQuotes = getQuotes;
  Fame.getHealth = getHealth;
  Fame.every = every;

  global.Fame = Fame;
})(typeof window !== "undefined" ? window : this);
