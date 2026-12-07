/* The Fame Corporation — Sous-assistant Portail (staging, 2026-12-05).
   Identité : "thefamecorporation", rôle "sub-assistant", superviseur
   "omega-ai", parents : omega-ai + les 5 assistantes (relay, marketpulse,
   business-ultimum, bunkers-os-zeta, wb1). Domaine : portail groupe — plan
   de développement, documents. Le portail reçoit les tâches réparties par
   OMEGA et par les 5 assistantes (enveloppe v1).
   Ce que fait ce module, seul, quand la page est ouverte :
   - se vérifie toutes les 60 s (santé des 2 serveurs, badge OMEGA, HEAD des
     15 liens portails, HEAD des 5 documents du plan, racine) ;
   - exécute uniquement ce que le portail sait déjà faire : vérification
     des liens sortants par HEAD (omega-live.js), badge OMEGA ;
   - conserve les résultats sur cet appareil (localStorage) et prépare un
     rapport pour OMEGA au format du protocole proposé
     (POST /api/omega/app-report).
   FAIT RÉEL SIGNALÉ HONNÊTEMENT, PAS MASQUÉ : la racine
   https://thefamecorporation.github.io/ est en 404 (dépôt racine à créer
   par Steve, D5) et 5 des 15 liens du portail pointent vers des dépôts
   artistes inexistants (chikas, elpadredelacornus, kingcognacbear,
   famestyle, ftn — 404 attendu, D5). Tant que ces dépôts n'existent pas,
   la vérification des liens échoue honnêtement et le statut du portail
   reste "degraded" — c'est l'état réel, pas un bug du module.
   SECOURS HORS RÔLE (précision Steve 2026-12-05) : chaque site gère chaque
   tâche tout en gardant son rôle spécifique. Le portail ACCEPTE donc aussi
   des tâches hors de son rôle quand le répartiteur les confie en secours
   (spécialiste saturé, hors ligne, bascule) — À CONDITION de pouvoir les
   exécuter honnêtement avec ses capacités réelles (HEAD/GET publics,
   lecture du DOM, santé serveur). Sinon il refuse avec la raison honnête
   (ex. check_versions : le portail groupe n'affiche pas les versions des
   applis — délégué à famesoftware, même en secours). Le rôle spécifique
   reste la PRIORITÉ. Une tâche hors rôle n'est acceptée que si le
   répartiteur la marque secours (payload.fallback === true, ou
   fallbackReason, ou delegatedFrom). Toute tâche exécutée hors rôle est
   signalée (champ fallback: true, comptée dans le rapport).
   BANQUE DE DONNÉES LOCALE (précision Steve 2026-12-05) : le portail est
   l'EXPERT des documents et du plan de développement. À chaque tâche
   exécutée et chaque mesure vérifiée, il enregistre le résultat RÉEL
   (type, résultat, source, horodatage) dans sa banque locale
   (localStorage "thefamecorporation-bank-v1"), qui grandit toute seule —
   jamais rien d'inventé. Taille plafonnée à 500 entrées (plus ancien
   effacé). Lisible par OMEGA en couche 1 via getBank() / getStatus().bank /
   buildReport().bank — lecture locale quand la page est ouverte, le canal
   serveur n'existant pas encore.
   Ce qu'il ne fait PAS : aucun envoi vers une route inexistante (le canal
   /api/omega/app-report n'existe pas sur le serveur v1.3.39) ; aucune mise
   à jour de contenu, aucun argent, aucun secret, aucune écriture GitHub —
   toujours "Steve requis". Réel seulement : un chiffre non mesuré est
   absent. Dépend de omega-live.js (badge, HEAD des liens) chargé avant.
   BRANCHEMENT (documenté, NON appliqué — index.html non modifié) :
   ajouter après <script src="assets/omega-live.js"></script> :
   <script src="assets/thefamecorporation-subassistant.js"></script>
   OBJECTIFS MESURÉS (Steve 2026-12-05) : (1) Performance — taux de
   réussite tâches et vérifications mesurés (getStatus().performance) ;
   (2) Vitesse — latence réelle en ms de chaque tâche et vérification
   (getStatus().latency) ; (3) Auto-calibration — l'intervalle de
   vérification s'ajuste seul selon la charge mesurée (60 s de base, ×2
   jusqu'à 240 s quand saturé, retour progressif quand ok) ;
   (4) Légèreté ULTRA NANO — banque locale en format compact (clés courtes,
   entrées minimales, plafond strict 500), taille mesurée en octets
   (getStatus().storage) — chantier Nano data (MessagePack/CBOR, clés
   courtes, delta, dictionnaire, gzip/brotli, ratios mesurés) ; ne jamais
   ré-encoder les MP3 (la banque ne contient aucune donnée MP3) ;
   (5) Auto-stabilisation — bascule primaire→secours mesurée et comptée,
   retour au primaire quand il revient (getStatus().connectors). Le tout
   lisible par OMEGA en couche 1. */
(function () {
  "use strict";
  var LS_KEY = "thefamecorporation-subassistant-v1";
  var BANK_KEY = "thefamecorporation-bank-v1";
  var CHECK_EVERY_MS = 60000;
  var LINKS_THROTTLE_MS = 900000; /* HEAD liens : 1×/15 min max (G-04) */
  var lastLinksAt = 0;
  var MAX_CHECKS = 20;
  var MAX_TASKS_KEPT = 50;
  var MAX_QUEUE = 10;
  var MAX_BANK_ENTRIES = 200; /* banque locale plafonnée : le plus ancien est effacé (registre v1.3, plafond unifié 200) */
  var PRIMARY = "https://fame-server.thastevefame.workers.dev";
  var BACKUP = "https://fame-server-backup.thastevefame.workers.dev";
  var ROOT_URL = "https://thefamecorporation.github.io/";
  var ARTIST_SLUGS_404 = ["chikas", "elpadredelacornus", "kingcognacbear", "famestyle", "ftn"];
  var CORP_DOCS = [
    "plan-developpement-25-ans-the-fame-corporation.pdf",
    "plan-developpement-25-ans-the-fame-corporation-en.pdf",
    "feuille-de-route-strategique-the-fame-corporation.pdf",
    "feuille-de-route-strategique-the-fame-corporation-en.pdf",
    "plan-developpement.html"
  ];

  var state = { checks: [], counters: { ok: 0, fail: 0 }, lastAt: null, lastStatus: "unknown" };
  var timer = null;
  var tasks = { running: 0, queue: [], byId: {}, seenKeys: {} };
  var perf = { lastLatencyMs: null, lastAt: null, lastServer: null, servers: {},
    failovers: { toBackup: 0, toPrimary: 0, lastFailoverAt: null, lastReturnAt: null, current: null } };
  var bank = { entries: [] };
  var primaryDown = false;
  var currentIntervalMs = CHECK_EVERY_MS;
  var calibrationAdjustments = 0;

  function load() {
    try {
      var raw = localStorage.getItem(LS_KEY);
      if (!raw) return;
      var d = JSON.parse(raw);
      if (d && d.counters) state.counters = d.counters;
      if (d && Array.isArray(d.checks)) state.checks = d.checks.slice(-MAX_CHECKS);
      if (d && d.lastAt) state.lastAt = d.lastAt;
      if (d && d.lastStatus) state.lastStatus = d.lastStatus;
      if (d && d.tasks && typeof d.tasks === "object") {
        /* Une tâche restée queued/accepted/running à la recharge n'a jamais
           tourné : marquée failed honnêtement, le répartiteur la renvoie. */
        var ids = Object.keys(d.tasks.byId || {});
        ids.forEach(function (id) {
          var rec = d.tasks.byId[id];
          if (rec && (rec.status === "queued" || rec.status === "accepted" || rec.status === "running")) {
            rec.status = "failed";
            rec.result = { error: "page rechargée avant exécution — renvoyer la tâche" };
            rec.reportedAt = new Date().toISOString();
          }
        });
        tasks.byId = d.tasks.byId || {};
        tasks.seenKeys = d.tasks.seenKeys || {};
      }
      if (d && d.perf && typeof d.perf === "object") {
        if (d.perf.servers) perf.servers = d.perf.servers;
        if (typeof d.perf.lastLatencyMs === "number") perf.lastLatencyMs = d.perf.lastLatencyMs;
        if (d.perf.lastServer) perf.lastServer = d.perf.lastServer;
        if (d.perf.lastAt) perf.lastAt = d.perf.lastAt;
        if (d.perf.failovers && typeof d.perf.failovers === "object") {
          var f = d.perf.failovers;
          if (typeof f.toBackup === "number") perf.failovers.toBackup = f.toBackup;
          if (typeof f.toPrimary === "number") perf.failovers.toPrimary = f.toPrimary;
          if (f.lastFailoverAt) perf.failovers.lastFailoverAt = f.lastFailoverAt;
          if (f.lastReturnAt) perf.failovers.lastReturnAt = f.lastReturnAt;
          if (f.current) perf.failovers.current = f.current;
        }
      }
      if (d && typeof d.intervalMs === "number") {
        currentIntervalMs = Math.max(60000, Math.min(240000, d.intervalMs));
      }
      if (d && typeof d.calibrationAdjustments === "number") calibrationAdjustments = d.calibrationAdjustments;
    } catch (e) { /* stockage indisponible : on continue sans historique */ }
    try {
      var braw = localStorage.getItem(BANK_KEY);
      if (braw) {
        var b = JSON.parse(braw);
        if (b && Array.isArray(b.entries)) bank.entries = b.entries.slice(-MAX_BANK_ENTRIES);
      }
    } catch (e) { /* banque illisible : on repart d'une banque vide */ }
  }
  function save() {
    try {
      localStorage.setItem(LS_KEY, JSON.stringify({
        checks: state.checks.slice(-MAX_CHECKS),
        counters: state.counters,
        lastAt: state.lastAt, lastStatus: state.lastStatus, updatedAt: new Date().toISOString(),
        tasks: { byId: tasks.byId, seenKeys: tasks.seenKeys },
        perf: perf, intervalMs: currentIntervalMs, calibrationAdjustments: calibrationAdjustments
      }));
    } catch (e) { /* stockage indisponible : on continue sans persistance */ }
    try {
      localStorage.setItem(BANK_KEY, JSON.stringify({
        app: "thefamecorporation", updatedAt: new Date().toISOString(),
        entries: bank.entries.slice(-MAX_BANK_ENTRIES)
      }));
    } catch (e) { /* banque non persistée : elle reste en mémoire vive */ }
  }
  function el(id) { return document.getElementById(id); }
  function fmtTime(iso) {
    try { return new Date(iso).toLocaleString("fr-CA", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" }); }
    catch (e) { return iso || ""; }
  }
  function trim(s) { return String(s == null ? "" : s).replace(/^\s+|\s+$/g, ""); }

  /* ---------- Banque de données locale ULTRA NANO (matière : documents, plan, liens) ----------
     Stockage compact : clés courtes (t/i/y/k/s/r), résultats minimaux par
     kind, sources raccourcies. Une entrée lisible {at, taskId, type, kind,
     source, result} est compactée à l'écriture et décompactée à la lecture
     (getBank) — OMEGA lit la forme lisible en couche 1. Résultat RÉEL
     seulement. Plafond strict 500 entrées, plus ancien effacé (FIFO).
     Taille mesurée en octets : bankBytes() = JSON.stringify().length du
     stockage compact. Ne jamais ré-encoder les MP3 : la banque ne contient
     aucune donnée MP3, que des mesures et des textes affichés. */
  function compactResult(kind, r) {
    if (r === null || r === undefined || typeof r !== "object") return r;
    if (kind === "link" || kind === "document" || kind === "root") {
      var o = { u: r.url, o: !!r.ok, s: r.status, m: r.ms };
      if (r.known404) o.k = true;
      return o;
    }
    if (kind === "version-price") return { a: r.app, v: r.version, p: r.price };
    if (kind === "badge") return { p: r.badgePresent, x: r.badgeText, o: r.badgeOnline, c: r.capabilitiesOk, n: r.capabilitiesCount, v: r.server, m: r.ms };
    if (kind === "health") return { o: !!r.ok, s: r.status, m: r.ms, v: r.server, n: r.version };
    if (kind === "task") return { s: r.status, f: !!r.fallback, d: r.durationMs, m: r.summary };
    return r;
  }
  function expandResult(kind, r) {
    if (r === null || r === undefined || typeof r !== "object") return r;
    if (kind === "link" || kind === "document" || kind === "root") {
      var o = { url: r.u, ok: !!r.o, status: r.s, ms: r.m };
      if (r.k) o.known404 = true;
      return o;
    }
    if (kind === "version-price") return { app: r.a, version: r.v, price: r.p };
    if (kind === "badge") return { badgePresent: r.p, badgeText: r.x, badgeOnline: !!r.o, capabilitiesOk: r.c, capabilitiesCount: r.n, server: r.v, ms: r.m };
    if (kind === "health") return { ok: !!r.o, status: r.s, ms: r.m, server: r.v, version: r.n };
    if (kind === "task") return { status: r.s, fallback: !!r.f, durationMs: r.d, summary: r.m };
    return r;
  }
  function compactEntry(e) {
    return {
      t: e.at || new Date().toISOString(),
      i: e.taskId || null,
      y: e.type || "cycle",
      k: e.kind || "measure",
      s: e.source || "",
      r: compactResult(e.kind || "measure", (e.result === undefined ? null : e.result))
    };
  }
  function expandEntry(c) {
    return {
      at: c.t, taskId: c.i, type: c.y, kind: c.k, source: c.s,
      result: expandResult(c.k, c.r),
      taskType: c.y, measuredAt: c.t
    };
  }
  function recordBank(entry) {
    if (!entry || typeof entry !== "object") return;
    bank.entries.push(compactEntry(entry));
    while (bank.entries.length > MAX_BANK_ENTRIES) bank.entries.shift();
    save();
  }
  function bankBytes() {
    try { return JSON.stringify(bank.entries).length; }
    catch (e) { return null; }
  }
  function getBank() {
    var byKind = {};
    var expanded = bank.entries.map(expandEntry);
    expanded.forEach(function (e) { byKind[e.kind] = (byKind[e.kind] || 0) + 1; });
    var bytes = bankBytes();
    var bytesExpanded = null;
    try { bytesExpanded = JSON.stringify(expanded).length; } catch (e) { bytesExpanded = null; }
    return {
      app: "thefamecorporation",
      entries: bank.entries.length,
      cap: MAX_BANK_ENTRIES,
      oldestAt: expanded.length ? expanded[0].at : null,
      newestAt: expanded.length ? expanded[expanded.length - 1].at : null,
      byKind: byKind,
      bytes: bytes,
      bytesExpanded: bytesExpanded,
      ratio: (bytes !== null && bytesExpanded) ? Math.round(bytes / bytesExpanded * 100) / 100 : null,
      recent: expanded.slice(-10)
    };
  }

  /* ---------- Appels réseau (réels, avec bascule primaire → secours) ---------- */
  function timedFetch(url, opts, ms) {
    var t0 = Date.now();
    var ctrl = null, t = null;
    try {
      if (typeof AbortController !== "undefined") {
        ctrl = new AbortController();
        t = setTimeout(function () { try { ctrl.abort(); } catch (e) {} }, ms || 8000);
      }
    } catch (e) { ctrl = null; }
    var o = opts || {};
    if (ctrl) o.signal = ctrl.signal;
    return fetch(url, o).then(function (res) {
      if (t) clearTimeout(t);
      return { res: res, ms: Date.now() - t0 };
    }, function (err) {
      if (t) clearTimeout(t);
      throw err;
    });
  }
  function notePerf(server, ms, ok) {
    var at = new Date().toISOString();
    if (typeof ms === "number") { perf.lastLatencyMs = ms; }
    perf.lastAt = at; perf.lastServer = server;
    perf.servers[server] = { latencyMs: (typeof ms === "number" ? ms : null), ok: !!ok, at: at };
    /* Auto-stabilisation : bascule primaire→secours comptée, retour compté. */
    if (server === "principal" && !ok) primaryDown = true;
    if (server === "principal" && ok) {
      primaryDown = false;
      noteReturn();
    }
    if (server === "secours" && ok && primaryDown) {
      noteFailover();
      primaryDown = false;
    }
  }
  function noteFailover() {
    var f = perf.failovers;
    if (f.current !== "secours") {
      f.toBackup++; f.lastFailoverAt = new Date().toISOString(); f.current = "secours";
    }
  }
  function noteReturn() {
    var f = perf.failovers;
    if (f.current === "secours") {
      f.toPrimary++; f.lastReturnAt = new Date().toISOString(); f.current = "principal";
    } else if (!f.current) {
      f.current = "principal";
    }
  }
  function notePrimaryDown() { primaryDown = true; }
  function getJson(path) {
    return timedFetch(PRIMARY + path, {}, 8000).then(function (r) {
      if (r.res && r.res.ok) {
        notePerf("principal", r.ms, true);
        return r.res.json().catch(function () { return null; }).then(function (d) {
          return { ok: true, status: r.res.status, ms: r.ms, server: "principal", data: d };
        });
      }
      notePerf("principal", r.ms, false);
      return timedFetch(BACKUP + path, {}, 8000).then(function (b) {
        notePerf("secours", b.ms, !!(b.res && b.res.ok));
        if (b.res && b.res.ok) {
          return b.res.json().catch(function () { return null; }).then(function (d) {
            return { ok: true, status: b.res.status, ms: b.ms, server: "secours", data: d };
          });
        }
        return { ok: false, status: b.res ? b.res.status : 0, ms: b.ms, server: "secours", data: null };
      });
    }).catch(function () {
      notePrimaryDown();
      return timedFetch(BACKUP + path, {}, 8000).then(function (b) {
        notePerf("secours", b.ms, !!(b.res && b.res.ok));
        if (b.res && b.res.ok) {
          return b.res.json().catch(function () { return null; }).then(function (d) {
            return { ok: true, status: b.res.status, ms: b.ms, server: "secours", data: d };
          });
        }
        return { ok: false, status: b.res ? b.res.status : 0, ms: b.ms, server: "secours", data: null };
      }).catch(function () {
        return { ok: false, status: 0, ms: null, server: "secours", data: null };
      });
    });
  }
  function headUrl(url) {
    var t0 = Date.now();
    return timedFetch(url, { method: "HEAD" }, 8000).then(function (r) {
      return { url: url, ok: !!(r.res && r.res.ok), status: r.res ? r.res.status : 0, ms: Date.now() - t0 };
    }).catch(function () {
      return { url: url, ok: false, status: 0, ms: Date.now() - t0 };
    });
  }

  /* ---------- Lectures réelles sur la page ---------- */
  function portalOrigin() {
    try {
      if (typeof location !== "undefined" && location.origin && /^https?:/.test(location.origin)) return location.origin;
    } catch (e) { /* location illisible */ }
    return "https://thefamecorporation.github.io";
  }
  function collectPortalLinks() {
    var urls = [];
    try {
      Array.prototype.forEach.call(document.querySelectorAll("[data-reach-url], [data-reach]"), function (n) {
        var u = n.getAttribute("data-reach-url") || n.getAttribute("data-reach");
        if (u && urls.indexOf(u) === -1) urls.push(u);
      });
    } catch (e) { /* DOM illisible : aucune URL collectée */ }
    return urls;
  }
  function docUrls() {
    var base = portalOrigin() + "/thefamecorporation/";
    return CORP_DOCS.map(function (f) { return base + f; });
  }
  function readBadge() {
    var present = false, text = "";
    try {
      var b = document.getElementById("omega-badge");
      if (b) { present = true; text = trim((b.textContent || "").replace(/\s+/g, " ")).slice(0, 120); }
    } catch (e) { /* badge illisible */ }
    return { present: present, text: text, online: /en ligne/i.test(text) };
  }
  function slugOf(url) {
    var m = /^https?:\/\/thefamecorporation\.github\.io\/([a-z0-9-]+)\/?$/.exec(url || "");
    return m ? m[1] : null;
  }

  /* ---------- Vérifications (réutilisées par les tâches) ---------- */
  function verifyLinks(urls, taskId, type, kind) {
    var t0 = Date.now();
    var list = (urls || []).filter(function (u) {
      return typeof u === "string" && /^https?:\/\//.test(u);
    }).slice(0, 20);
    if (!list.length) {
      return Promise.resolve({ links: [], ok: false, okCount: 0, total: 0, detail: "aucune URL à vérifier" });
    }
    return Promise.all(list.map(headUrl)).then(function (links) {
      var okCount = links.filter(function (l) { return l.ok; }).length;
      var at = new Date().toISOString();
      links.forEach(function (l) {
        var slug = slugOf(l.url);
        var known = !l.ok && l.status === 404 && slug && ARTIST_SLUGS_404.indexOf(slug) !== -1;
        recordBank({
          at: at, taskId: taskId || null, type: type || "verify_links", kind: kind || "link",
          source: "HEAD",
          result: { url: l.url, ok: l.ok, status: l.status, ms: l.ms, known404: !!known }
        });
      });
      var bad = links.filter(function (l) { return !l.ok; });
      var knownBad = bad.filter(function (l) {
        var s = slugOf(l.url);
        return l.status === 404 && s && ARTIST_SLUGS_404.indexOf(s) !== -1;
      });
      var unexpectedBad = bad.filter(function (l) { return knownBad.indexOf(l) === -1; });
      var detail = okCount + "/" + links.length + " en ligne";
      if (knownBad.length) detail += " — " + knownBad.length + " en 404 attendu (dépôts artistes à créer par Steve, D5)";
      if (unexpectedBad.length) detail += " — hors ligne inattendu : " + unexpectedBad.map(function (l) { return l.url + " (" + l.status + ")"; }).join(", ");
      return {
        links: links, ok: okCount === links.length, okCount: okCount, total: links.length,
        known404: knownBad.length, unexpectedFailures: unexpectedBad.length, durationMs: Date.now() - t0, detail: detail
      };
    });
  }
  function checkBadge(taskId, type) {
    return getJson("/api/omega/capabilities").then(function (c) {
      var badge = readBadge();
      var capsCount = null;
      try {
        var d = c.data && (c.data.capabilities || c.data);
        if (Array.isArray(d)) capsCount = d.length;
        else if (d && typeof d === "object") capsCount = Object.keys(d).length;
      } catch (e) { capsCount = null; }
      var ok = c.ok && badge.present;
      recordBank({
        at: new Date().toISOString(), taskId: taskId || null, type: type || "check_badge", kind: "badge",
        source: "badge",
        result: { badgePresent: badge.present, badgeText: badge.text, badgeOnline: badge.online, capabilitiesOk: c.ok, capabilitiesCount: capsCount, server: c.server, ms: c.ms }
      });
      return {
        ok: ok, badge: badge, capabilitiesOk: c.ok, capabilitiesCount: capsCount,
        server: c.server, latencyMs: c.ms,
        detail: badge.present
          ? ("badge lu : « " + badge.text + " » ; capacités " + (c.ok ? "lues (" + c.server + ", " + c.ms + " ms)" : "injoignables"))
          : "badge #omega-badge absent de la page"
      };
    });
  }
  function healthCheck(taskId, type) {
    return getJson("/api/health").then(function (h) {
      recordBank({
        at: new Date().toISOString(), taskId: taskId || null, type: type || "health_check", kind: "health",
        source: "health",
        result: { ok: h.ok, status: h.status, ms: h.ms, server: h.server, version: h.data && h.data.version ? h.data.version : null }
      });
      return {
        ok: h.ok, status: h.status, ms: h.ms, server: h.server,
        version: h.data && h.data.version ? h.data.version : null,
        detail: h.ok
          ? ("serveur en ligne via " + h.server + " — v" + (h.data && h.data.version ? h.data.version : "?") + " — " + h.ms + " ms")
          : ("santé HTTP " + h.status + " (" + h.server + ")")
      };
    });
  }
  function checkRoot(taskId, type) {
    return headUrl(ROOT_URL).then(function (r) {
      recordBank({
        at: new Date().toISOString(), taskId: taskId || null, type: type || "cycle", kind: "root",
        source: "HEAD",
        result: { url: r.url, ok: r.ok, status: r.status, ms: r.ms, known404: !r.ok && r.status === 404 }
      });
      return r;
    });
  }

  function runCheck() {
    if (typeof document !== "undefined" && document.hidden) return Promise.resolve(null);
    var at = new Date().toISOString();
    var t0 = Date.now();
    var results = [];
    return healthCheck(null, "cycle").then(function (h) {
      results.push({ name: "server_health", ok: h.ok, detail: h.detail, ms: h.ms });
      return checkBadge(null, "cycle");
    }).then(function (b) {
      results.push({ name: "omega_badge", ok: b.ok, detail: b.detail, ms: b.latencyMs });
      return ((Date.now() - lastLinksAt < LINKS_THROTTLE_MS) ? Promise.resolve(null) : verifyLinks(collectPortalLinks(), null, "cycle").then(function (lr) { lastLinksAt = Date.now(); return lr; }));
    }).then(function (lr) {
      if (lr) results.push({ name: "links", ok: lr.ok, detail: lr.detail, ms: lr.durationMs });
      return verifyLinks(docUrls(), null, "cycle", "document");
    }).then(function (dr) {
      results.push({
        name: "documents", ok: dr.ok, ms: dr.durationMs,
        detail: dr.ok
          ? "5/5 documents du plan en ligne (4 PDF + plan-developpement.html)"
          : dr.detail
      });
      return checkRoot(null, "cycle");
    }).then(function (root) {
      results.push({
        name: "root_404_known", ok: root.ok, known: !root.ok && root.status === 404, ms: root.ms,
        detail: root.ok
          ? "racine thefamecorporation.github.io/ en ligne"
          : "racine en 404 (HTTP " + root.status + ") — dépôt racine à créer par Steve (D5) — signalé, pas masqué"
      });
      var allOk = results.every(function (r) { return r.ok; });
      var cycleMs = Date.now() - t0;
      state.checks.push({ at: at, ok: allOk, checks: results, durationMs: cycleMs });
      if (state.checks.length > MAX_CHECKS) state.checks = state.checks.slice(-MAX_CHECKS);
      if (allOk) state.counters.ok++; else state.counters.fail++;
      state.lastAt = at;
      /* Branche down (correctif ronde 5 IA, BETA B5) : le check
         server_health n'est ok:false que quand les DEUX serveurs
         échouent — une panne totale s'affiche « hors ligne », jamais
         « dégradé ». */
      var serversDown = results.some(function (r) { return r.name === "server_health" && !r.ok; });
      state.lastStatus = allOk ? "ok" : (serversDown ? "down" : "degraded");
      applyCalibration(getLoad().loadLevel, cycleMs);
      save();
      render();
      return { at: at, ok: allOk, checks: results, durationMs: cycleMs };
    }).catch(function (err) {
      results.push({ name: "cycle_error", ok: false, detail: String(err && err.message ? err.message : err) });
      state.checks.push({ at: at, ok: false, checks: results });
      if (state.checks.length > MAX_CHECKS) state.checks = state.checks.slice(-MAX_CHECKS);
      state.counters.fail++;
      state.lastAt = at;
      state.lastStatus = results.some(function (r) { return r.name === "server_health" && !r.ok; }) ? "down" : "degraded";
      save();
      render();
      return { at: at, ok: false, checks: results, durationMs: Date.now() - t0 };
    });
  }

  function buildReport() {
    var last = state.checks[state.checks.length - 1] || null;
    var ts = taskSummary();
    var perfM = computePerformance();
    var latM = computeLatency();
    return {
      app: "thefamecorporation",
      at: state.lastAt || new Date().toISOString(),
      status: state.lastStatus,
      version: "1",
      checks: last ? last.checks : [],
      metrics: {
        checks_ok: state.counters.ok,
        checks_fail: state.counters.fail,
        tasks_received: ts.received,
        tasks_done: ts.done,
        tasks_failed: ts.failed,
        tasks_refused: ts.refused,
        tasks_fallback: ts.fallback,
        tasks_fallback_done: ts.fallbackDone,
        tasks_running: tasks.running,
        tasks_queued: tasks.queue.length,
        bank_entries: bank.entries.length,
        bank_bytes: bankBytes(),
        tasks_success_rate: perfM.tasksSuccessRate,
        checks_success_rate: perfM.checksSuccessRate,
        last_task_ms: latM.lastTaskMs,
        avg_task_ms: latM.avgTaskMs,
        last_check_ms: latM.lastCheckMs,
        avg_check_ms: latM.avgCheckMs,
        failovers_to_backup: perf.failovers.toBackup,
        failovers_to_primary: perf.failovers.toPrimary,
        calibration_interval_ms: currentIntervalMs,
        latency_ms: perf.lastLatencyMs,
        server_used: perf.lastServer
      },
      tasks: lastTasks(10),
      bank: getBank(),
      needs: [
        "canal POST /api/omega/app-report (serveur v1.3.40+, décision Steve D1) — rapports et banque lisibles localement seulement pour l'instant",
        "dépôt racine thefamecorporation.github.io à créer par Steve (D5) — racine en 404",
        "5 dépôts artistes à créer par Steve (D5) — chikas, elpadredelacornus, kingcognacbear, famestyle, ftn : 5 liens du portail en 404 attendu",
        "QR Instagram staging seulement (404 live)",
        "jeton beacon Web Analytics (visites non mesurables — placeholder __CF_BEACON_TOKEN__)"
      ],
      next_action: "prochaine vérification dans 60 s"
    };
  }

  function render() {
    var st = el("ag-status");
    if (st) {
      st.textContent = state.lastAt
        ? ("The Fame Corporation — Sous-assistant Portail : " + (state.lastStatus === "ok" ? "en ligne (staging)" : state.lastStatus === "degraded" ? "dégradé (staging) — voir le détail ci-dessous" : state.lastStatus === "down" ? "hors ligne" : "état inconnu (staging)") + " — dernière vérification " + fmtTime(state.lastAt) + ".")
        : "The Fame Corporation — Sous-assistant Portail : démarrage… (staging)";
    }
    var lc = el("ag-last-check");
    if (lc) lc.textContent = "Dernière vérification : " + (state.lastAt ? fmtTime(state.lastAt) : "jamais");
    var ct = el("ag-counters");
    if (ct) ct.textContent = "Vérifications réussies : " + state.counters.ok + " · en échec : " + state.counters.fail + " · entrées banque : " + bank.entries.length;
    var bk = el("ag-bank");
    if (bk) bk.textContent = "Banque locale : " + bank.entries.length + " / " + MAX_BANK_ENTRIES + " entrées (documents, plan, liens vérifiés).";
    var pre = el("ag-report-json");
    if (pre) {
      try { pre.textContent = JSON.stringify(buildReport(), null, 2); }
      catch (e) { pre.textContent = "{}"; }
    }
  }

  /* ---------- Auto-calibration (règle mesurée, documentée) ----------
     Intervalle de base 60 s. Après chaque cycle, selon la charge mesurée :
     - saturé (1/1 emplacement occupé, ou latence > 3000 ms) : intervalle ×2,
       plafonné à 240 s — on espace les vérifications pour ne pas aggraver ;
     - tendu (latence > 1500 ms) : +30 s, plafonné à 180 s ;
     - ok : −15 s par cycle, plancher 60 s — on resserre quand tout va bien.
     Chaque changement est compté (calibrationAdjustments) et visible dans
     getStatus().calibration. L'intervalle est persisté (reprise après
     rechargement). Jamais de vérification en dessous de 60 s : le portail
     ne doit pas spammer le serveur. */
  function applyCalibration(level, ms) {
    var prev = currentIntervalMs;
    var slow = (level === "sature") || (typeof ms === "number" && ms > 3000);
    var strained = (level === "tendu") || (typeof ms === "number" && ms > 1500);
    if (slow) currentIntervalMs = Math.min(240000, currentIntervalMs * 2);
    else if (strained) currentIntervalMs = Math.min(180000, currentIntervalMs + 30000);
    else currentIntervalMs = Math.max(60000, currentIntervalMs - 15000);
    if (currentIntervalMs !== prev) {
      calibrationAdjustments++;
      reschedule();
    }
    return currentIntervalMs;
  }
  function reschedule() {
    if (typeof document === "undefined" || !timer) return;
    try {
      clearInterval(timer);
      timer = setInterval(function () {
        if (document.visibilityState === "visible") runCheck();
      }, currentIntervalMs);
    } catch (e) { /* replanification impossible : on garde l'ancien minuteur */ }
  }

  /* ---- Branchement livraison (ALPHA B1, 2026-12-06) --------------
     À son chargement navigateur, le module s'abonne à ses livraisons
     et achemine chaque enveloppe vers receiveTask(). Si OmegaDispatch
     est chargé sur la page, on utilise son listenDelivery() ; sinon
     (cas réel des pages modules, qui ne chargent pas
     omega-dispatch.js), un récepteur local lit la même boîte
     partagée (localStorage omega.dispatch.inbox.<site>.v1 +
     BroadcastChannel « omega-dispatch » + événement storage +
     polling 5 s) avec la même déduplication par idempotencyKey.
     En Node/tests (ni window ni document, ni répartiteur fourni),
     rien n'est branché : le test appelle
     subscribeDelivery(dispatch) explicitement. */
  var DELIVERY_CHANNEL = "omega-dispatch";
  var DELIVERY_POLL_MS = 5000;
  var deliverySubscribed = false;
  var deliveryDispatch = null;
  var deliverySeen = {};
  function deliveryLoadJSON(key, fallback) {
    try { var v = (typeof localStorage !== "undefined") ? localStorage.getItem(key) : null; return v ? JSON.parse(v) : fallback; } catch (e) { return fallback; }
  }
  function deliverySaveJSON(key, val) {
    try { if (typeof localStorage !== "undefined") localStorage.setItem(key, JSON.stringify(val)); } catch (e) { /* stockage indisponible : déduplication en mémoire seulement */ }
  }
  function deliverToReceiveTask(env) {
    var result;
    try { result = receiveTask(env); } catch (e) { result = { status: "failed", error: "receiveTask en échec : " + ((e && e.message) || String(e)) }; }
    var D = deliveryDispatch || ((typeof window !== "undefined" && window.OmegaDispatch) ? window.OmegaDispatch : null);
    if (D && typeof D.ackDelivery === "function") {
      try { Promise.resolve(result).then(function (r) { try { D.ackDelivery(r, env); } catch (e) { /* accusé perdu : tâche déjà exécutée */ } }); } catch (e) { /* pas de promesse : accusé ignoré */ }
    }
    return result;
  }
  function subscribeDelivery(dispatch) {
    if (deliverySubscribed) return { ok: true, already: true };
    var D = dispatch || ((typeof window !== "undefined" && window.OmegaDispatch) ? window.OmegaDispatch : null);
    if (D && typeof D.listenDelivery === "function") {
      var sub = null;
      try { sub = D.listenDelivery(ASSISTANT.id, function (env) { deliverToReceiveTask(env); }); } catch (e) { return { ok: false, error: "listenDelivery en échec : " + ((e && e.message) || String(e)) }; }
      if (sub && sub.ok) {
        deliverySubscribed = true;
        deliveryDispatch = D;
        return { ok: true, via: "dispatch", stop: function () { deliverySubscribed = false; deliveryDispatch = null; return sub.stop(); } };
      }
      return (sub && typeof sub === "object") ? sub : { ok: false, error: "listenDelivery sans résultat" };
    }
    if (typeof window === "undefined" || typeof document === "undefined") {
      return { ok: false, error: "livraison non branchée : ni OmegaDispatch ni navigateur (Node/test) — appeler subscribeDelivery(dispatch) explicitement." };
    }
    /* Récepteur local : même protocole que omega-dispatch.js. */
    var siteId = ASSISTANT.id;
    function inboxKey() { return "omega.dispatch.inbox." + siteId + ".v1"; }
    function seenKey() { return "omega.dispatch.seen." + siteId + ".v1"; }
    function hasSeen(key) { return !!deliverySeen[key] || deliveryLoadJSON(seenKey(), []).indexOf(key) !== -1; }
    function markSeen(key) {
      deliverySeen[key] = true;
      var seen = deliveryLoadJSON(seenKey(), []);
      if (seen.indexOf(key) === -1) { seen.push(key); if (seen.length > 200) seen = seen.slice(-200); deliverySaveJSON(seenKey(), seen); }
    }
    function receive(env) {
      if (!env || typeof env !== "object") return;
      var key = env.idempotencyKey || env.id;
      if (!key || hasSeen(key)) return; /* déjà remise : jamais deux fois */
      markSeen(key);
      deliverToReceiveTask(env);
    }
    function drainInbox() { deliveryLoadJSON(inboxKey(), []).forEach(function (r) { if (r && r.envelope) receive(r.envelope); }); }
    if (typeof localStorage === "undefined" && typeof BroadcastChannel === "undefined") {
      return { ok: false, error: "livraison non branchée : aucun canal disponible (ni localStorage ni BroadcastChannel)." };
    }
    drainInbox();
    var bc = null;
    if (typeof BroadcastChannel !== "undefined") {
      try {
        bc = new BroadcastChannel(DELIVERY_CHANNEL);
        bc.onmessage = function (ev) { var d = ev && ev.data; if (d && d.channel === DELIVERY_CHANNEL && d.envelope && (!d.site || d.site === siteId)) receive(d.envelope); };
      } catch (e) { bc = null; }
    }
    function onStorage(ev) { if (ev && ev.key === inboxKey()) drainInbox(); }
    if (typeof window.addEventListener === "function") window.addEventListener("storage", onStorage);
    var timer = null;
    if (typeof localStorage !== "undefined") {
      timer = setInterval(drainInbox, DELIVERY_POLL_MS);
      if (timer && typeof timer.unref === "function") { try { timer.unref(); } catch (e) {} }
    }
    deliverySubscribed = true;
    return { ok: true, via: "local", stop: function () {
      if (bc) { try { bc.close(); } catch (e) {} }
      if (typeof window.removeEventListener === "function") window.removeEventListener("storage", onStorage);
      if (timer) clearInterval(timer);
      deliverySubscribed = false;
      return { ok: true };
    } };
  }

  function start() {
    subscribeDelivery();
    load();
    render();
    setTimeout(function () { runCheck(); }, 2000);
    if (!timer) {
      timer = setInterval(function () {
        if (document.visibilityState === "visible") runCheck();
      }, currentIntervalMs);
    }
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden) runCheck();
    });
  }

  /* ================= The Fame Corporation — Sous-assistant Portail =================
     Identité, réception de tâches (enveloppe v1), file d'exécution, charge
     temps réel pour le répartiteur. Rôle spécifique = PRIORITÉ ; secours hors
     rôle accepté seulement si exécutable honnêtement et marqué secours. */
  var ASSISTANT = {
    id: "thefamecorporation",
    name: "The Fame Corporation — Sous-assistant Portail",
    role: "sub-assistant",
    supervisor: "omega-ai",
    parents: ["omega-ai", "relay", "marketpulse", "business-ultimum", "bunkers-os-zeta", "wb1"],
    domain: "Portail groupe : plan de développement, documents",
    specialties: ["documents", "plan de développement", "liens", "badge OMEGA"],
    accepts: ["verify_links", "check_badge", "report_status", "web_search"],
    searchAngle: "groupe, plan de développement et documents",
    fallbackAccepts: ["health_check", "probe_url"],
    maxConcurrent: 1,
    version: "1"
  };
  var PRIORITIES = ["low", "normal", "high", "critical"];
  /* Types refusés durs : jamais exécutés, toujours "Steve requis". */
  var HARD_REFUSAL = {
    update_content: "mise à jour de contenu en ligne — Steve requis (règle d'or : aucune mise en ligne sans feu vert explicite)",
    update_plan: "mise à jour du plan de développement — Steve requis",
    update_documents: "mise à jour des documents — Steve requis",
    update_versions: "mise à jour des versions affichées — Steve requis (domaine de famesoftware, lecture seule)",
    update_prices: "mise à jour des prix affichés — Steve requis (domaine de famesoftware, lecture seule)",
    deploy: "mise en ligne — Steve requis (règle d'or)",
    publish: "mise en ligne — Steve requis (règle d'or)",
    push_github: "écriture GitHub — Steve requis",
    write_github: "écriture GitHub — Steve requis",
    send_secret: "secret — jamais en clair, jamais en chat — Steve requis",
    transfer_funds: "mouvement d'argent — Steve requis",
    payment: "paiement — Steve requis",
    withdraw: "retrait — jamais via un portail, Steve requis",
    confirm_deposit: "confirmation de dépôt — Steve requis (session + double PIN)",
    place_order: "ordre réel — jamais via un portail, Steve requis"
  };
  /* Types hors domaine : refusés avec délégation honnête vers l'assistant compétent.
     (Les types secours ne figurent PAS ici : ils passent par la branche secours.) */
  var DELEGATE_BY_TYPE = {
    check_balance: "wb1", watch_deposit: "wb1", calc_interest: "wb1", report_account: "wb1",
    market_quote: "marketpulse", check_markets: "marketpulse", check_ndax: "marketpulse",
    manage_subscription: "business-ultimum", analyse_subscriptions: "business-ultimum",
    calc_r3_payments: "business-ultimum", manage_clients: "business-ultimum",
    manage_invoices: "business-ultimum", calc_quote: "business-ultimum",
    navigate: "bunkers-os-zeta", analyze_url: "bunkers-os-zeta", open_browser: "bunkers-os-zeta",
    ask_omega: "omega-ai",
    check_versions: "famesoftware"
  };
  /* Type proche du rôle mais non exposé : refusé avec la raison exacte. */
  var NEAR_MISS = {
    check_documents: "type non exposé : les documents sont vérifiés à chaque cycle par runCheck (banque locale), mais check_documents n'est pas dans les accepts du portail — à ajouter si Steve le veut"
  };
  /* Secours hors rôle : ce que le portail PEUT honnêtement exécuter avec ses
     capacités réelles (HEAD/GET publics, lecture DOM, santé serveur). */
  var FALLBACK_ACCEPTS = {
    health_check: "santé serveur via GET /api/health (primaire → secours)",
    probe_url: "sonde HEAD d'une URL publique (payload.url)"
  };

  /* Origine d'une tâche : "omega", "steve", un assistant, ou UN SERVEUR
     ("server:principal", "server:secours", "fame-server",
     "fame-server-backup", "principal", "secours"). Une tâche est acceptée
     quel que soit le serveur d'origine — jamais un seul serveur supposé. */
  function originKind(from) {
    if (from === "omega") return "omega";
    if (from === "steve") return "steve";
    if (typeof from === "string" && /^server:[a-z0-9-]+$/.test(from)) return "server";
    if (from === "fame-server" || from === "fame-server-backup" || from === "principal" || from === "secours") return "server";
    if (typeof from === "string" && /^[a-z0-9][a-z0-9-]*$/.test(from)) return "assistant";
    return null;
  }
  /* Date <yyyymmdd> de la clé d'idempotence : date telle qu'écrite dans
     createdAt (fuseau de l'émetteur), JAMAIS convertie en UTC — un
     createdAt "2026-12-05T23:30:00-05:00" donne 20261205, pas 20261206
     (même règle que les 5 assistants et le répartiteur ; l'ancienne
     version convertissait en UTC — bug corrigé 2026-12-06). */
  function yyyymmdd(iso) {
    if (typeof iso === "string") {
      var m = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
      if (m) return m[1] + m[2] + m[3];
    }
    try { var d = new Date(iso); if (isNaN(d)) return null; return d.toISOString().slice(0, 10).replace(/-/g, ""); }
    catch (e) { return null; }
  }
  /* Seq de l'id d'enveloppe "task-<app>-<yyyymmdd>-<seq>" — 4e partie de
     la clé d'idempotence (format unique). */
  function seqOfId(id) {
    if (typeof id !== "string") return null;
    var m = id.match(/^task-[a-z0-9-]+-\d{8}-(\d+)$/);
    return m ? m[1] : null;
  }
  /* Clé d'idempotence — FORMAT UNIQUE (décision coordinateur 2026-12-06) :
     "<type>:<yyyymmdd>:<cible>:<seq>" — cible = destinataire (env.to),
     comme le génère le répartiteur (dispatchIdempotencyKey(type, to, ...))
     et comme le valident les assistants. Même enveloppe renvoyée (même id)
     → même clé → résultat rejoué sans ré-exécution ; tâche distincte (seq
     différent) → clé distincte → exécutée. L'ancien format sans seq est
     rejeté comme invalide. */
  function makeIdempotencyKey(type, createdAt, target, seq) {
    var ymd = yyyymmdd(createdAt);
    if (!ymd || !type || !target || seq == null) return null;
    return type + ":" + ymd + ":" + String(target) + ":" + String(seq);
  }
  function taskSummary() {
    var s = { received: 0, done: 0, failed: 0, refused: 0, queued: 0, running: 0, fallback: 0, fallbackDone: 0 };
    Object.keys(tasks.byId).forEach(function (id) {
      var t = tasks.byId[id];
      var st = t.status;
      s.received++;
      if (st === "done") s.done++;
      else if (st === "failed") s.failed++;
      else if (st === "refused") s.refused++;
      else if (st === "queued") s.queued++;
      else if (st === "running" || st === "accepted") s.running++;
      if (t.fallback) {
        s.fallback++;
        if (st === "done") s.fallbackDone++;
      }
    });
    return s;
  }
  function lastTasks(n) {
    var all = Object.keys(tasks.byId).map(function (id) { return tasks.byId[id]; });
    all.sort(function (a, b) { return String(a.createdAt) < String(b.createdAt) ? 1 : -1; });
    return all.slice(0, n || 10).map(function (t) {
      return { id: t.id, type: t.type, from: t.from, status: t.status, fallback: !!t.fallback, durationMs: (typeof t.durationMs === "number" ? t.durationMs : null), reportedAt: t.reportedAt || null };
    });
  }
  function recordTask(rec) {
    tasks.byId[rec.id] = rec;
    var ids = Object.keys(tasks.byId);
    if (ids.length > MAX_TASKS_KEPT) {
      ids.sort(function (a, b) { return String(tasks.byId[a].createdAt) < String(tasks.byId[b].createdAt) ? -1 : 1; });
      while (Object.keys(tasks.byId).length > MAX_TASKS_KEPT) {
        var old = ids.shift();
        if (old) {
          var oldKey = tasks.byId[old] ? tasks.byId[old].idempotencyKey : null;
          delete tasks.byId[old];
          if (oldKey && tasks.seenKeys[oldKey] === old) delete tasks.seenKeys[oldKey];
        }
      }
    }
    save();
  }
  function recordTaskResult(rec) {
    var summary = null;
    try {
      var s = JSON.stringify(rec.result);
      summary = s ? s.slice(0, 200) : null;
    } catch (e) { summary = null; }
    recordBank({
      at: new Date().toISOString(), taskId: rec.id, type: rec.type, kind: "task",
      source: "tâche de " + rec.from + (rec.fallback ? " (secours hors rôle)" : ""),
      result: { status: rec.status, fallback: !!rec.fallback, durationMs: (typeof rec.durationMs === "number" ? rec.durationMs : null), summary: summary }
    });
  }

  /* ---------- Mesures : performance, vitesse, connecteurs ---------- */
  function computePerformance() {
    var ts = taskSummary();
    var tasksDen = ts.done + ts.failed;
    var checksDen = state.counters.ok + state.counters.fail;
    function rate(n, d) { return d > 0 ? Math.round(n / d * 1000) / 1000 : null; }
    return {
      tasksSuccessRate: rate(ts.done, tasksDen),
      checksSuccessRate: rate(state.counters.ok, checksDen),
      tasksDone: ts.done, tasksFailed: ts.failed, tasksRefused: ts.refused,
      checksOk: state.counters.ok, checksFail: state.counters.fail,
      note: "tâches refusées exclues du taux : ce sont des décisions honnêtes, pas des échecs"
    };
  }
  function computeLatency() {
    var taskMs = [], checkMs = [];
    Object.keys(tasks.byId).forEach(function (id) {
      var t = tasks.byId[id];
      if ((t.status === "done" || t.status === "failed") && typeof t.durationMs === "number") taskMs.push(t.durationMs);
    });
    state.checks.forEach(function (c) { if (typeof c.durationMs === "number") checkMs.push(c.durationMs); });
    function avg(a) {
      if (!a.length) return null;
      var s = 0; a.forEach(function (v) { s += v; });
      return Math.round(s / a.length * 10) / 10;
    }
    function last(a) { return a.length ? a[a.length - 1] : null; }
    return {
      lastTaskMs: last(taskMs), avgTaskMs: avg(taskMs),
      lastCheckMs: last(checkMs), avgCheckMs: avg(checkMs),
      lastApiMs: perf.lastLatencyMs
    };
  }
  function getConnectors() {
    function conn(name) {
      var s = perf.servers[name] || null;
      return { name: name, ok: s ? !!s.ok : null, latencyMs: s ? s.latencyMs : null, at: s ? s.at : null };
    }
    return {
      current: perf.failovers.current,
      primary: conn("principal"),
      backup: conn("secours"),
      failovers: {
        toBackup: perf.failovers.toBackup,
        toPrimary: perf.failovers.toPrimary,
        lastFailoverAt: perf.failovers.lastFailoverAt,
        lastReturnAt: perf.failovers.lastReturnAt
      },
      note: "bascule primaire→secours comptée à chaque appel API ; retour au primaire compté quand il revient"
    };
  }
  function getStorage() {
    var bytes = bankBytes();
    var stateBytes = null;
    try {
      stateBytes = JSON.stringify({ checks: state.checks, counters: state.counters, tasks: tasks.byId }).length;
    } catch (e) { stateBytes = null; }
    return {
      bankEntries: bank.entries.length,
      bankBytes: bytes,
      bankBytesPerEntry: (bytes !== null && bank.entries.length) ? Math.round(bytes / bank.entries.length * 10) / 10 : null,
      bankCap: MAX_BANK_ENTRIES,
      stateBytes: stateBytes,
      note: "banque ULTRA NANO : clés courtes, entrées minimales, plafond strict — taille mesurée en octets"
    };
  }

  /* Charge temps réel pour le répartiteur. Niveaux (seuils OMEGA §9.2) :
     sature si 1/1 occupé ou latence > 3000 ms ; tendu si latence > 1500 ms ;
     sinon ok. Point dur 10 % : marge < 10 % (1/1 occupé) = hardPointBreached
     true ; receiveTask refuse alors les tâches low/normal pour bascule. */
  function getLoad() {
    var util = tasks.running / ASSISTANT.maxConcurrent;
    var marginPct = Math.round((1 - util) * 100);
    var lat = perf.lastLatencyMs;
    var level = "ok";
    if (util >= 1 || (lat !== null && lat > 3000)) level = "sature";
    else if (lat !== null && lat > 1500) level = "tendu";
    return {
      app: "thefamecorporation",
      at: new Date().toISOString(),
      running: tasks.running,
      queued: tasks.queue.length,
      maxConcurrent: ASSISTANT.maxConcurrent,
      utilization: util,
      loadLevel: level,
      latencyMs: lat,
      servers: perf.servers,
      serverUsed: perf.lastServer,
      marginPct: marginPct,
      hardPointPct: 10,
      hardPointBreached: marginPct < 10,
      bankEntries: bank.entries.length,
      bankBytes: bankBytes(),
      fallback: {
        available: tasks.running < ASSISTANT.maxConcurrent,
        canDo: Object.keys(FALLBACK_ACCEPTS),
        inRole: ASSISTANT.accepts.slice()
      },
      note: "Sous-assistant portail — rôle prioritaire : plan de développement, documents du groupe. Racine en 404 (D5) signalée, pas masquée."
    };
  }
  function getStatus() {
    return {
      app: "thefamecorporation",
      assistant: ASSISTANT.id,
      name: ASSISTANT.name,
      role: ASSISTANT.role,
      supervisor: ASSISTANT.supervisor,
      parents: ASSISTANT.parents.slice(),
      status: state.lastStatus,
      version: ASSISTANT.version,
      at: state.lastAt || new Date().toISOString(),
      checksOk: state.counters.ok,
      checksFail: state.counters.fail,
      load: getLoad(),
      bank: getBank(),
      performance: computePerformance(),
      latency: computeLatency(),
      calibration: {
        intervalMs: currentIntervalMs, baseMs: CHECK_EVERY_MS, minMs: 60000, maxMs: 240000,
        adjustments: calibrationAdjustments,
        rule: "saturé → intervalle ×2 (max 240 s) ; tendu → +30 s (max 180 s) ; ok → −15 s (min 60 s)"
      },
      storage: getStorage(),
      connectors: getConnectors(),
      needs: buildReport().needs,
      tasks: taskSummary(),
      note: "Sous-assistant portail — lecture seule (liens, documents) ; racine en 404 (D5) ; aucune mise en ligne sans feu vert Steve."
    };
  }

  /* Exécution d'une tâche acceptée — réutilise les fonctions existantes. */
  function runTaskHandler(rec) {
    var payload = rec.payload || {};
    if (rec.type === "verify_links") {
      var urls = (payload.urls && Array.isArray(payload.urls)) ? payload.urls : collectPortalLinks();
      return verifyLinks(urls, rec.id, rec.type).then(function (r) {
        return {
          links: r.links, okCount: r.okCount, total: r.total, ok: r.ok,
          known404: r.known404, unexpectedFailures: r.unexpectedFailures,
          source: (payload.urls && payload.urls.length) ? "URLs fournies par la tâche" : "liens [data-reach] de la page",
          note: r.known404 ? "404 attendu : dépôts artistes à créer par Steve (D5)" : undefined
        };
      });
    }
    if (rec.type === "check_badge") {
      return checkBadge(rec.id, rec.type);
    }
    if (rec.type === "health_check") {
      return healthCheck(rec.id, rec.type);
    }
    if (rec.type === "probe_url") {
      if (typeof payload.url !== "string" || !/^https?:\/\//.test(payload.url)) {
        return Promise.reject(new Error("payload invalide : url http(s) attendue"));
      }
      return headUrl(payload.url).then(function (r) {
        recordBank({
          at: new Date().toISOString(), taskId: rec.id, type: rec.type, kind: "link",
          source: "sonde",
          result: { url: r.url, ok: r.ok, status: r.status, ms: r.ms }
        });
        return { url: r.url, ok: r.ok, status: r.status, ms: r.ms, fallback: true };
      });
    }
    if (rec.type === "report_status") {
      return Promise.resolve(getStatus());
    }
    if (rec.type === "web_search") {
      /* Part de recherche web (phase 2) : le portail exécute SA part seul —
         sa propre exécution, sa propre banque, sans attendre les autres
         sites. Sans endpoint configuré, la part échoue honnêtement
         (jamais inventée) ; avec endpoint, GET endpoint?q=<requête +
         angle>, seuls les résultats avec URL vérifiable sont gardés. */
      var ws = payload;
      var query = ws.query;
      var angle = ws.angle || ASSISTANT.searchAngle || "groupe, plan de développement et documents";
      var endpoint = ws.endpoint || null;
      var wsT0 = Date.now();
      if (typeof query !== "string" || !query.trim()) {
        return Promise.resolve({ executed: false, error: "Recherche sans requête : payload.query (string) requis — part non exécutée, jamais inventée." });
      }
      if (!endpoint) {
        return Promise.resolve({ executed: false, searchId: ws.searchId || null, partIndex: ws.partIndex, partCount: ws.partCount,
          error: "Aucun moteur de recherche configuré (endpoint null) — part non exécutée, jamais inventée." });
      }
      var wsUrl = endpoint + (endpoint.indexOf("?") === -1 ? "?q=" : "&q=") + encodeURIComponent(query + " " + angle);
      return timedFetch(wsUrl, { method: "GET" }, 8000).then(function (r) {
        if (!r.res.ok) return { executed: false, searchId: ws.searchId || null, partIndex: ws.partIndex, partCount: ws.partCount, error: "Moteur de recherche en échec : HTTP " + r.res.status + " — part non exécutée, jamais inventée." };
        return r.res.json().then(function (data) {
          var ms = Date.now() - wsT0;
          var list = (data && Array.isArray(data.results)) ? data.results : [];
          var kept = [];
          list.forEach(function (it) {
            if (it && typeof it.url === "string" && it.url) kept.push({ title: typeof it.title === "string" ? it.title : it.url, url: it.url, snippet: typeof it.snippet === "string" ? it.snippet : null });
          });
          recordBank({ at: new Date().toISOString(), taskId: rec.id, type: rec.type, kind: "task", source: "web_search", result: { status: "done", fallback: false, durationMs: ms, summary: kept.length + " résultat(s) vérifié(s) pour « " + query + " »" } });
          return { ok: true, executed: true, searchId: ws.searchId || null, partIndex: ws.partIndex, partCount: ws.partCount,
            angle: angle, results: kept, latencyMs: ms,
            detail: kept.length + " résultat(s) vérifié(s) pour « " + query + " » (angle : " + angle + ", " + ms + " ms)" };
        });
      }).catch(function (e) {
        return { executed: false, searchId: ws.searchId || null, partIndex: ws.partIndex, partCount: ws.partCount,
          error: "Moteur de recherche injoignable : " + ((e && e.message) || String(e)) + " — part non exécutée, jamais inventée." };
      });
    }
    return Promise.reject(new Error("type non géré : " + rec.type));
  }
  function processQueue() {
    while (tasks.running < ASSISTANT.maxConcurrent && tasks.queue.length > 0) {
      var rec = tasks.queue.shift();
      tasks.running++;
      var t0 = Date.now();
      rec.status = "running";
      recordTask(rec);
      runTaskHandler(rec).then(function (res) {
        rec.status = "done"; rec.result = res; rec.reportedAt = new Date().toISOString();
        rec.durationMs = Date.now() - t0;
        recordTaskResult(rec);
      }).catch(function (err) {
        rec.status = "failed";
        rec.result = { error: String(err && err.message ? err.message : err) };
        rec.reportedAt = new Date().toISOString();
        rec.durationMs = Date.now() - t0;
        recordTaskResult(rec);
      }).then(function () {
        tasks.running--;
        recordTask(rec);
        processQueue();
      });
    }
  }

  /* Réception d'une tâche (enveloppe v1 exacte). Valide, accepte ou refuse
     avec une raison honnête. Retourne l'enveloppe normalisée (copie). */
  function receiveTask(env) {
    var now = new Date().toISOString();
    function refused(reason, extra, skipRecord) {
      var rec = { id: (env && env.id) || null, type: (env && env.type) || null, from: (env && env.from) || null, to: (env && env.to) || null, createdAt: (env && env.createdAt) || null, priority: (env && env.priority) || null, payload: (env && env.payload) || {}, idempotencyKey: (env && env.idempotencyKey) || null, status: "refused", result: { refused: true, reason: reason, by: "thefamecorporation" }, reportedAt: now };
      if (extra) for (var k in extra) rec.result[k] = extra[k];
      if (rec.id && !skipRecord) recordTask(rec);
      return rec;
    }
    if (!env || typeof env !== "object") return refused("enveloppe invalide : objet attendu");
    if (typeof env.id !== "string" || !/^task-[a-z0-9-]+-\d{8}-\d+$/.test(env.id)) return refused("id invalide : attendu task-<app>-<yyyymmdd>-<seq>");
    if (env.to !== "thefamecorporation") return refused("destinataire « " + env.to + " » ≠ thefamecorporation");
    var kind = originKind(env.from);
    if (!kind) return refused("expéditeur « " + env.from + " » inconnu — attendu omega, steve, un assistant, ou un serveur (server:<nom>)");
    if (typeof env.type !== "string" || !env.type) return refused("type manquant");
    if (PRIORITIES.indexOf(env.priority) === -1) return refused("priority invalide : low|normal|high|critical attendue");
    var datePart = yyyymmdd(env.createdAt);
    if (!datePart) return refused("createdAt invalide : ISO-8601 attendue");
    if (env.payload !== undefined && (typeof env.payload !== "object" || env.payload === null)) return refused("payload invalide : objet attendu");
    var expectedKey = makeIdempotencyKey(env.type, env.createdAt, env.to || "thefamecorporation", seqOfId(env.id));
    if (expectedKey && env.idempotencyKey !== expectedKey) return refused("idempotencyKey « " + env.idempotencyKey + " » ≠ attendu « " + expectedKey + " » (déterministe type+date+cible+seq)");
    if (tasks.seenKeys[env.idempotencyKey]) {
      /* Rejeu sans ré-exécution : même enveloppe renvoyée → résultat
         d'origine, marqué replayed (même règle que les portails artistes). */
      var origId = tasks.seenKeys[env.idempotencyKey];
      var prev = tasks.byId[origId];
      if (prev) {
        var replay = JSON.parse(JSON.stringify(prev));
        replay.result = replay.result || {};
        replay.result.replayed = true;
        replay.result.replayOf = origId;
        return replay;
      }
      return refused("tâche déjà reçue (idempotencyKey « " + env.idempotencyKey + " »)", { duplicate: true, originalId: origId }, true);
    }
    if (HARD_REFUSAL[env.type]) return refused(HARD_REFUSAL[env.type]);
    if (DELEGATE_BY_TYPE[env.type]) return refused("hors domaine The Fame Corporation — délégué à " + DELEGATE_BY_TYPE[env.type], { delegatedTo: DELEGATE_BY_TYPE[env.type], delegate: true });
    if (NEAR_MISS[env.type]) return refused(NEAR_MISS[env.type]);
    var payload = env.payload || {};
    /* Signal de secours canonique (registre v1.3) : env.fallback OU
       payload.fallback — le répartiteur pose les deux. */
    var fallbackMarked = env.fallback === true || payload.fallback === true ||
      (typeof payload.fallbackReason === "string" && payload.fallbackReason.length > 0) ||
      (typeof payload.delegatedFrom === "string" && payload.delegatedFrom.length > 0);
    var inRole = ASSISTANT.accepts.indexOf(env.type) !== -1;
    var isFallbackType = !!FALLBACK_ACCEPTS[env.type];
    if (!inRole && !isFallbackType) return refused("type « " + env.type + " » inconnu de The Fame Corporation — acceptés : " + ASSISTANT.accepts.join(", ") + " (+ secours : " + Object.keys(FALLBACK_ACCEPTS).join(", ") + ")");
    if (!inRole && isFallbackType && !fallbackMarked) {
      return refused("hors rôle The Fame Corporation — « " + env.type + " » accepté uniquement en secours (spécialiste saturé / hors ligne / bascule) : le répartiteur doit marquer la tâche (env.fallback ou payload.fallback ou fallbackReason)", { fallbackRequired: true });
    }
    var isFallback = !inRole || fallbackMarked;
    /* Point dur 10 % : l'unique emplacement est occupé (marge 0 %). Les
       tâches low/normal sont refusées pour que le répartiteur les bascule
       vers l'autre serveur ; seules high/critical sont mises en file. */
    if (tasks.running >= ASSISTANT.maxConcurrent) {
      if (env.priority === "low" || env.priority === "normal") {
        return refused("point dur 10 % : charge maximale (1/1 emplacement, marge 0 %) — basculer la tâche vers l'autre serveur", { loadLevel: "sature" });
      }
      if (tasks.queue.length >= MAX_QUEUE) return refused("file pleine (" + MAX_QUEUE + " tâches en attente)");
    }
    tasks.seenKeys[env.idempotencyKey] = env.id;
    var rec = {
      id: env.id, type: env.type, from: env.from, originKind: kind, to: "thefamecorporation",
      createdAt: env.createdAt, priority: env.priority, payload: env.payload || {},
      idempotencyKey: env.idempotencyKey,
      status: tasks.running < ASSISTANT.maxConcurrent ? "accepted" : "queued",
      result: null, reportedAt: null, fallback: isFallback
    };
    recordTask(rec);
    if (rec.status === "accepted") { tasks.queue.push(rec); processQueue(); }
    else tasks.queue.push(rec);
    return rec;
  }

  /* Auto-gestion des opérations (phase 4) : le site opère SES opérations
     lui-même — vérification fraîche (runCheck) + rapport (buildReport) —
     sous supervision d'OMEGA. Retourne une promesse { site, at, ok,
     status, report } honnête : une opération non exécutée est déclarée
     non exécutée (jamais ok:true sans effet). */
  function runOperations() {
    var at = new Date().toISOString();
    try {
      return runCheck().then(function (entry) {
        var report = null;
        try { report = buildReport(); } catch (e) { report = null; }
        if (!entry && !report) return { site: "thefamecorporation", at: at, ok: false, status: "unknown", error: "runCheck non exécuté (page masquée ou erreur) — aucune opération simulée." };
        var status = report ? report.status : (entry ? (entry.ok ? "ok" : "degraded") : "unknown");
        return { site: "thefamecorporation", at: at, ok: true, status: status, report: report, lastCheckAt: entry ? entry.at : null };
      }, function (err) {
        return { site: "thefamecorporation", at: at, ok: false, status: "error", error: "runCheck en échec : " + ((err && err.message) || String(err)) + " — aucune opération simulée." };
      });
    } catch (e) {
      return Promise.resolve({ site: "thefamecorporation", at: at, ok: false, status: "error", error: "runOperations en échec : " + ((e && e.message) || String(e)) });
    }
  }

  var api = {
    start: start, runCheck: runCheck, buildReport: buildReport, runOperations: runOperations, getBank: getBank, state: state,
    assistant: ASSISTANT, receiveTask: receiveTask, getLoad: getLoad, getStatus: getStatus,
    subscribeDelivery: subscribeDelivery,
    taskSummary: taskSummary
  };
  if (typeof window !== "undefined") {
    window.TheFameCorporationSubassistant = api;
    if (typeof document !== "undefined") {
      if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
      else start();
    }
  }
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
    module.exports._internals = {
      recordBank: recordBank, bank: bank, tasks: tasks, perf: perf,
      ASSISTANT: ASSISTANT, MAX_BANK_ENTRIES: MAX_BANK_ENTRIES,
      verifyLinks: verifyLinks, docUrls: docUrls,
      collectPortalLinks: collectPortalLinks, readBadge: readBadge,
      applyCalibration: applyCalibration, bankBytes: bankBytes,
      expandEntry: expandEntry, getConnectors: getConnectors,
      computePerformance: computePerformance, computeLatency: computeLatency,
      yyyymmdd: yyyymmdd, seqOfId: seqOfId, makeIdempotencyKey: makeIdempotencyKey,
      getIntervalMs: function () { return currentIntervalMs; }
    };
  }
})();
