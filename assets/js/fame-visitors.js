/**
 * FameVisitors v1.1.0 — Comptage des visiteurs des 16 sites Fame Software
 * v1.1.0 (8 déc. 2026, Chantier D ; rebasé 9 déc. 2026, Chantier 3/3 sur
 * le v1.0.0 avec regroupement d'envoi 1 tentative / 5 min) : compteurs et
 * file stockés en Ultra-Nano (fame-ultra-nano-store.js) quand il est
 * chargé — -56 % sur 16 sites x 90 jours, -57 % sur la file de 500
 * événements. Lecture indifférente (nano ou JSON brut) ; sans le module,
 * le comportement JSON d'origine est conservé à l'identique.
 * ------------------------------------------------------------------------
 * Collecte côté client, sans suivi invasif, sans données personnelles :
 *  - à chaque chargement de page : 1 page vue (views +1)
 *  - 1 visiteur unique par jour et par navigateur (flag unique le 1er
 *    chargement du jour ; l'identifiant anonyme n'est JAMAIS envoyé tel
 *    quel — seul un hash (cyrb53) part vers le serveur, pour déduplication)
 *  - aucun IP, aucun fingerprint, aucun cookie tiers, aucune donnée
 *    personnelle, aucun appel réseau obligatoire, aucun secret, aucune clé
 *
 * Stockage : localStorage, clé "fame-visitors-v1", par site et par jour :
 *   { "famesoftware": { "2026-12-07": { "views": 3, "unique": true } } }
 * File d'envoi : localStorage "fame-visitors-queue-v1" (événements beacon
 *   en attente tant que le serveur ne répond pas).
 *
 * Beacon serveur (optionnel, échoue silencieusement) :
 *   POST https://fame-server.thastevefame.workers.dev/api/visitors/track
 *   { site, date, visitorHash, views, unique }
 *   Le serveur ne l'a pas encore créé (404 au 7 déc. 2026) : les
 *   événements restent en file locale et sont renvoyés plus tard.
 *   La page n'est JAMAIS bloquée et aucune erreur n'est affichée.
 *
 * LIMITE HONNÊTE : localStorage est par navigateur ET par origine.
 * Les chiffres lus ici ne concernent que CE navigateur sur CE site.
 * Un total exact des 16 sites exige le comptage centralisé côté
 * serveur (voir SPEC-SERVEUR-VISITEURS.md).
 *
 * Usage :
 *   <script src="assets/js/fame-visitors.js"></script>
 *   <script>window.FAME_VISITORS_SITE = "famesoftware";</script>
 *   (le slug peut aussi être déduit du chemin de la page)
 *   FameVisitors.getStats("famesoftware")  — stats d'un site
 *   FameVisitors.getAll()                  — stats des 16 sites + total
 *   FameVisitors.record("famesoftware")    — enregistre 1 page vue
 */
(function (global) {
  "use strict";

  var VERSION = "1.1.0";
  var LS_KEY = "fame-visitors-v1";
  var LS_ID = "fame-visitor-id-v1";
  var LS_QUEUE = "fame-visitors-queue-v1";
  var SERVER = "https://fame-server.thastevefame.workers.dev";
  var TRACK_URL = SERVER + "/api/visitors/track";
  var MAX_QUEUE = 500;          // événements gardés en file (au-delà : les plus vieux partent)
  var FLUSH_MIN_MS = 5 * 60 * 1000; // regroupement v1.0.0 (8 déc. 2026) : au plus
  var LS_FLUSH = "fame-visitors-flush-v1"; // 1 tentative d'envoi toutes les 5 min
  var RETENTION_DAYS = 400;     // jours gardés en localStorage (au-delà : purgés)

  /* Les 16 sites — registre ~/workspace/fame-software/hyperliaison-16-sites/registre-16-sites.json */
  var SITES = [
    { slug: "famesoftware",        name: "Fame Software",        category: "portail" },
    { slug: "thefamecorporation",  name: "The Fame Corporation", category: "portail" },
    { slug: "r3rproduction",       name: "R3R Production",       category: "portail" },
    { slug: "stevefame",           name: "Steve Fame",           category: "artiste" },
    { slug: "famestyle",           name: "Fame Style",           category: "artiste" },
    { slug: "chikas",              name: "Chikas",               category: "artiste" },
    { slug: "elpadredelacornus",   name: "El-Padré de la Cornus", category: "artiste" },
    { slug: "kingcognacbear",      name: "King Cognac Bear",     category: "artiste" },
    { slug: "ftn",                 name: "F.T.N.",               category: "artiste" },
    { slug: "relay",               name: "Relay",                category: "application" },
    { slug: "omega-ai",            name: "OMEGA AI",             category: "application" },
    { slug: "marketpulse",         name: "MarketPulse",          category: "application" },
    { slug: "business-ultimum",    name: "Business Ultimum",     category: "application" },
    { slug: "bunkers-os-zeta",     name: "Bunkers OS Zeta",      category: "application" },
    { slug: "wb1",                 name: "WB1",                  category: "application" },
    { slug: "xchange",             name: "XchanGe",              category: "application" }
  ];
  var SLUGS = {};
  SITES.forEach(function (s) { SLUGS[s.slug] = s; });

  /* ---------- environnement : navigateur ou Node (tests) ---------- */
  var hasWindow = typeof global.window !== "undefined";
  var ls = null;
  try {
    ls = (hasWindow && global.window.localStorage) ||
         (typeof global.localStorage !== "undefined" ? global.localStorage : null);
  } catch (e) { ls = null; }
  /* En Node, les tests injectent un localStorage factice via global.localStorage. */

  function storeGet(key) {
    if (!ls) return null;
    try { return ls.getItem(key); } catch (e) { return null; }
  }
  function storeSet(key, value) {
    if (!ls) return false;
    try { ls.setItem(key, value); return true; } catch (e) { return false; }
  }

  /* ---------- dates (UTC, format AAAA-MM-JJ) ---------- */
  function dayStr(d) {
    return d.toISOString().slice(0, 10);
  }
  function shiftDay(dateStr, n) {
    var d = new Date(dateStr + "T00:00:00Z");
    d.setUTCDate(d.getUTCDate() + n);
    return dayStr(d);
  }
  /* Date de référence — surchargeable en test via FameVisitors._setToday("2026-12-07"). */
  var todayOverride = null;
  function today() {
    return todayOverride || dayStr(new Date());
  }

  /* ---------- identifiant anonyme (jamais envoyé tel quel) ---------- */
  function randomId() {
    var s = "";
    try {
      var a = new Uint8Array(16);
      (global.crypto || {}).getRandomValues
        ? global.crypto.getRandomValues(a)
        : a.forEach(function (_, i) { a[i] = Math.floor(Math.random() * 256); });
      for (var i = 0; i < a.length; i++) s += ("0" + a[i].toString(16)).slice(-2);
    } catch (e) {
      s = String(Date.now()) + "-" + Math.floor(Math.random() * 1e9);
    }
    return "fv-" + s;
  }
  function visitorId() {
    var id = storeGet(LS_ID);
    if (!id) { id = randomId(); storeSet(LS_ID, id); }
    return id;
  }
  /* cyrb53 — hash non cryptographique, juste pour anonymiser l'id avant envoi.
     Le serveur déduplique sur (visitorHash, site, date). */
  function hash53(str, seed) {
    seed = seed || 0;
    var h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed;
    for (var i = 0, ch; i < str.length; i++) {
      ch = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
    h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
    h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (h2 >>> 0).toString(16) + (h1 >>> 0).toString(16);
  }
  function visitorHash(site, date) {
    return hash53(visitorId() + "|" + site + "|" + date);
  }

  /* ---------- données locales ---------- */
  /* Stockage Ultra-Nano (Chantier D) : les compteurs sont aplatis en lignes
     { site, date, views, unique } et encodés par FameUltraNanoStore quand
     le module est chargé ; sinon JSON brut comme avant. La lecture accepte
     les deux formats : les anciennes données restent lisibles, rien n'est
     perdu, rien n'est supprimé. */
  function nanoStore() {
    try {
      return (typeof global !== "undefined" && global.FameUltraNanoStore) ||
        (typeof window !== "undefined" && window.FameUltraNanoStore) || null;
    } catch (e) { return null; }
  }
  function flattenCounters(data) {
    var rows = [];
    Object.keys(data || {}).forEach(function (site) {
      var days = data[site] || {};
      Object.keys(days).forEach(function (d) {
        var day = days[d] || {};
        rows.push({ site: site, date: d, views: day.views || 0, unique: !!day.unique });
      });
    });
    return rows;
  }
  function unflattenCounters(rows) {
    var data = {};
    (rows || []).forEach(function (r) {
      if (!r || !r.site || !r.date) return;
      if (!data[r.site]) data[r.site] = {};
      data[r.site][r.date] = { views: r.views || 0, unique: !!r.unique };
    });
    return data;
  }
  function readRaw(key) {
    var raw = storeGet(key);
    if (raw == null || raw === "") return null;
    try { return JSON.parse(raw); } catch (e) { return null; }
  }
  function load() {
    var parsed = readRaw(LS_KEY);
    if (!parsed) return {};
    var ns = nanoStore();
    /* Ultra-Nano : lignes décodées puis re-nichées. JSON brut (ancien
       format, objet niché) : retourné tel quel. Jamais de perte. */
    if (ns && ns.isNano && ns.isNano(parsed)) {
      try { return unflattenCounters(ns.decodeNano(parsed)); } catch (e) { return {}; }
    }
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed;
    return {};
  }
  function save(data) {
    var ns = nanoStore();
    if (ns) {
      try {
        var rows = flattenCounters(data);
        /* < 5 lignes ou aucun gain : on garde le JSON brut niché (lisible
           par load() sans ambiguïté). Sinon Ultra-Nano. */
        if (rows.length >= 5) {
          var r = ns.save(null, LS_KEY, rows, { kind: "contenu" });
          if (r && r.ok && r.format === "nano") return;
        }
      } catch (e) { /* repli JSON ci-dessous */ }
    }
    storeSet(LS_KEY, JSON.stringify(data));
  }

  function loadQueue() {
    var parsed = readRaw(LS_QUEUE);
    if (!parsed) return [];
    var ns = nanoStore();
    if (ns && ns.isNano && ns.isNano(parsed)) {
      try { var rows = ns.decodeNano(parsed); return Array.isArray(rows) ? rows : []; }
      catch (e) { return []; }
    }
    return Array.isArray(parsed) ? parsed : [];
  }
  function saveQueue(q) {
    var list = q.slice(-MAX_QUEUE);
    var ns = nanoStore();
    if (ns) {
      try {
        var r = ns.save(null, LS_QUEUE, list, { kind: "journal", champDate: "date" });
        if (r && r.ok) return; /* nano ou JSON brut : les deux sont lus par loadQueue() */
      } catch (e) { /* repli JSON ci-dessous */ }
    }
    storeSet(LS_QUEUE, JSON.stringify(list));
  }
  /* Format de stockage courant des compteurs : "nano", "plain" ou "vide". */
  function storageFormat() {
    var parsed = readRaw(LS_KEY);
    if (!parsed) return "vide";
    var ns = nanoStore();
    if (ns && ns.isNano && ns.isNano(parsed)) return "nano";
    return "plain";
  }

  function purgeOld(data) {
    var cutoff = shiftDay(today(), -RETENTION_DAYS);
    Object.keys(data).forEach(function (site) {
      Object.keys(data[site]).forEach(function (d) {
        if (d < cutoff) delete data[site][d];
      });
      if (!Object.keys(data[site]).length) delete data[site];
    });
    return data;
  }

  function isKnownSite(slug) { return !!SLUGS[slug]; }

  /* Déduit le slug du site courant : config explicite, puis chemin de page. */
  function detectSite() {
    if (hasWindow && global.window.FAME_VISITORS_SITE && isKnownSite(global.window.FAME_VISITORS_SITE)) {
      return global.window.FAME_VISITORS_SITE;
    }
    if (hasWindow) {
      var path = (global.window.location.pathname || "").toLowerCase();
      var found = null;
      SITES.forEach(function (s) {
        if (path.indexOf("/" + s.slug + "/") !== -1 || path.indexOf("/" + s.slug) === path.length - (s.slug.length + 1)) found = s.slug;
      });
      if (found) return found;
    }
    return null;
  }

  /* ---------- enregistrement ---------- */
  function record(site, dateStr) {
    if (!isKnownSite(site)) return null;
    var date = dateStr || today();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
    var data = purgeOld(load());
    if (!data[site]) data[site] = {};
    if (!data[site][date]) data[site][date] = { views: 0, unique: false };
    var day = data[site][date];
    var firstToday = !day.unique;
    day.views += 1;
    day.unique = true;
    save(data);

    /* Beacon serveur — tentative silencieuse, file locale en cas d'échec. */
    var event = { site: site, date: date, visitorHash: visitorHash(site, date), views: day.views, unique: firstToday };
    var q = loadQueue();
    q.push(event);
    saveQueue(q);
    flushQueue();
    return { site: site, date: date, views: day.views, unique: firstToday };
  }

  /* Envoie la file en attente. Échoue silencieusement : la file est gardée. */
  function flushQueue(force) {
    if (!hasWindow || typeof global.fetch !== "function") return;
    var q = loadQueue();
    if (!q.length) return;
    /* Regroupement v1.0.0 (8 déc. 2026) : au plus 1 tentative d'envoi
       toutes les 5 min (horodatage persisté) — avant, chaque chargement
       de page renvoyait toute la file (1 POST par page vue, 404 tant que
       la route /api/visitors/track n'existe pas). La file locale
       continue d'accumuler les événements : rien n'est perdu, l'envoi
       est seulement regroupé. L'appel récursif de vidage (force) n'est
       pas limité : il ne fait que vider le reste d'un envoi réussi. */
    if (!force) {
      var lastFlush = 0;
      try { lastFlush = parseInt(storeGet(LS_FLUSH) || "0", 10) || 0; } catch (e) { lastFlush = 0; }
      if (Date.now() - lastFlush < FLUSH_MIN_MS) return;
      storeSet(LS_FLUSH, String(Date.now()));
    }
    var batch = q.slice();
    try {
      var sent = global.fetch(TRACK_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ events: batch }),
        keepalive: true
      });
      if (sent && typeof sent.then === "function") {
        sent.then(function (r) {
          if (r && r.ok) {
            var rest = loadQueue().slice(batch.length);
            saveQueue(rest);
            if (rest.length) flushQueue(true);
          }
          /* 404 ou autre erreur : on garde la file, sans rien afficher. */
        }).catch(function () { /* silencieux */ });
      }
    } catch (e) { /* silencieux : jamais de blocage, jamais d'erreur affichée */ }
  }

  /* ---------- lecture / agrégation ---------- */
  function sumRange(days, start, end) {
    var views = 0, uniques = 0;
    Object.keys(days).forEach(function (d) {
      if (d >= start && d <= end) {
        views += days[d].views || 0;
        if (days[d].unique) uniques += 1; /* 1 visiteur unique par jour et par navigateur */
      }
    });
    return { views: views, uniques: uniques };
  }

  function getStats(site, refDate) {
    var ref = refDate || today();
    var empty = { views: 0, uniques: 0 };
    var data = load();
    var days = (data[site] && typeof data[site] === "object") ? data[site] : {};
    var info = SLUGS[site] || { slug: site, name: site, category: "?" };
    return {
      site: info.slug,
      name: info.name,
      category: info.category,
      refDate: ref,
      today: sumRange(days, ref, ref),
      yesterday: sumRange(days, shiftDay(ref, -1), shiftDay(ref, -1)),
      week: sumRange(days, shiftDay(ref, -6), ref),    /* 7 jours : aujourd'hui + 6 jours */
      month: sumRange(days, shiftDay(ref, -29), ref),  /* 30 jours : aujourd'hui + 29 jours */
      total: sumRange(days, "0000-00-00", "9999-12-31"),
      daysRecorded: Object.keys(days).length,
      source: "local" /* données locales : ce navigateur, ce site */
    };
  }

  function getAll(refDate) {
    var ref = refDate || today();
    var perSite = SITES.map(function (s) { return getStats(s.slug, ref); });
    function add(period) {
      return perSite.reduce(function (acc, s) {
        acc.views += s[period].views;
        acc.uniques += s[period].uniques;
        return acc;
      }, { views: 0, uniques: 0 });
    }
    var ranked = perSite.slice().sort(function (a, b) {
      return (b.week.views - a.week.views) || (b.month.views - a.month.views) || (a.name < b.name ? -1 : 1);
    });
    return {
      version: VERSION,
      refDate: ref,
      totalSites: SITES.length,
      source: "local", /* total local : somme des 16 compteurs de CE navigateur */
      today: add("today"),
      yesterday: add("yesterday"),
      week: add("week"),
      month: add("month"),
      total: add("total"),
      perSite: perSite,
      ranking: ranked.map(function (s, i) {
        return { rank: i + 1, site: s.site, name: s.name, weekViews: s.week.views, weekUniques: s.week.uniques, monthViews: s.month.views };
      }),
      topSite: ranked.length ? { site: ranked[0].site, name: ranked[0].name, weekViews: ranked[0].week.views, weekUniques: ranked[0].week.uniques } : null
    };
  }

  var api = {
    version: VERSION,
    sites: SITES,
    record: record,
    getStats: getStats,
    getAll: getAll,
    detectSite: detectSite,
    flushQueue: flushQueue,
    storageFormat: storageFormat,
    queueLength: function () { return loadQueue().length; },
    /* Test uniquement : fige la date de référence ("AAAA-MM-JJ" ou null). */
    _setToday: function (d) { todayOverride = d || null; },
    _reset: function () { storeSet(LS_KEY, "{}"); storeSet(LS_QUEUE, "[]"); }
  };

  /* ---------- auto-enregistrement au chargement de la page ---------- */
  if (hasWindow) {
    try {
      var site = detectSite();
      if (site) record(site);
      /* Renvoie la file à chaque chargement (le serveur répondra un jour). */
      flushQueue();
    } catch (e) { /* jamais de blocage de la page */ }
  }

  global.FameVisitors = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
