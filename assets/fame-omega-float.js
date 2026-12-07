/*! fame-omega-float.js v1.0.0 — boîte OMEGA AI flottante, depuis chaque site (staging, 2026-12-06).
 *
 * Exigence Steve : contrôler OMEGA de partout dans l'écosystème — la boîte
 * de chat OMEGA doit être disponible depuis les 14 sites (hors OMEGA lui-même).
 *
 * Ce module ajoute une boîte OMEGA COMPLÈTE sur chaque site, en fenêtre
 * flottante (jamais intégrée dans la page) :
 *  - bouton flottant discret « OMEGA AI » (bas-gauche sur les applis et les
 *    portails artistes ; sur les 3 portails Fame Software / The Fame
 *    Corporation / R3R Production, le bouton flottant OMEGA EXISTANT
 *    (#omega-chat-btn / #omega-chat-fab, bas-droite) est réutilisé — aucun
 *    bouton en double, et l'ancien panneau « Mode local » (formulaire sans
 *    gestionnaire JS : mort) est masqué, remplacé par cette boîte en direct) ;
 *  - le panneau ne recouvre jamais le bouton PIN flottant (bas-droite) : il
 *    s'ouvre en bas-droite AU-DESSUS de lui — ni la boîte « Regarder la pub »
 *    (bas-gauche des 3 portails).
 *
 * Contenu de la boîte :
 *  - CLIENT (tout le monde) : poser une question à OMEGA AI — POST
 *    /api/omega/ask (route existante, publique ; en-têtes de session joints
 *    quand on est connecté, comme la boîte OMEGA elle-même). Accès limité :
 *    jamais de contrôle créateur, jamais de structure (aucune connaissance,
 *    aucun prompt système, aucun secret dans ce module ni dans les appels).
 *  - CRÉATEUR (Steve, rôle owner) : porte créateur reprise de la boîte OMEGA
 *    (omega-chat-simple.js) — connecté (e-mail + mot de passe) + session
 *    élevée (double PIN) + rôle owner lu par GET /api/pin/status?email=.
 *    Une fois la porte ouverte : supervision (GET /api/omega/load, résumé
 *    public + détail créateur), file des tâches (GET /api/omega/tasks),
 *    annulation (POST /api/omega/tasks/:id/cancel), commande (POST
 *    /api/omega/evolution/propose — proposition en staging, jamais appliquée
 *    sans feu vert Steve). Les routes tâches / évolution exigent le jeton
 *    administrateur (X-Admin-Token, requireAdmin côté serveur) : sans lui,
 *    le serveur répond 401 et la boîte l'affiche honnêtement — ce module ne
 *    collecte JAMAIS de jeton (ni en chat, ni dans un formulaire).
 *  - Connexion créateur : boutons « Connexion créateur » (ouvre la fenêtre
 *    flottante e-mail + mot de passe) et « Activer l'accès (double PIN) »
 *    (ouvre la fenêtre flottante double PIN) — jamais de mot de passe ni de
 *    PIN demandés dans le chat OMEGA lui-même.
 *
 * Aucun secret transmis : seuls la question de l'utilisateur et les en-têtes
 * de session (jetons, jamais affichés) partent vers le serveur.
 * ES5, sans dépendance externe. Auto-démarrage sur DOMContentLoaded.
 * Charge : window.FameOmegaFloat = { version, init, open, close, ask }.
 */
(function (global) {
  "use strict";

  var VERSION = "1.0.0";
  var PRIMARY = "https://fame-server.thastevefame.workers.dev";
  var OMEGA_SITE_URL = "https://thefamecorporation.github.io/omega-ai";
  var ASK_URL = "/api/omega/ask";
  var LOAD_URL = "/api/omega/load";
  var TASKS_URL = "/api/omega/tasks";
  var PROPOSE_URL = "/api/omega/evolution/propose";
  var PIN_STATUS_URL = "/api/pin/status";
  var ROLE_CACHE_KEY = "omega.float.role.v1";
  var ROLE_CACHE_MS = 5 * 60 * 1000;

  var app = "";
  var built = false;
  var els = {};
  var gateState = "need-login";
  var creatorVerified = false;
  var creatorEmail = "";

  function $(id) {
    return document.getElementById(id);
  }

  function pinApi() {
    try { return global.FamePin || null; } catch (e) { return null; }
  }

  function trim(s) {
    return String(s == null ? "" : s).replace(/^\s+|\s+$/g, "");
  }

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function authHeaders() {
    var pin = pinApi();
    try { return pin && pin.authHeaders ? pin.authHeaders() : {}; } catch (e) { return {}; }
  }

  function api(path, opts) {
    opts = opts || {};
    var headers = { "Content-Type": "application/json" };
    var ah = authHeaders();
    for (var k in ah) headers[k] = ah[k];
    if (opts.headers) for (var k2 in opts.headers) headers[k2] = opts.headers[k2];
    return global.fetch(PRIMARY + path, {
      method: opts.method || "GET",
      headers: headers,
      body: opts.body ? JSON.stringify(opts.body) : undefined
    }).then(function (r) {
      return r.json().catch(function () { return null; }).then(function (d) {
        return { ok: r.ok, status: r.status, data: d };
      });
    });
  }

  /* Extrait la réponse texte d'une réponse /api/omega/ask (même logique
     que pickAnswer dans fame-panels.js / omega-console.js). */
  function pickAnswer(e) {
    if (!e) return null;
    if (typeof e === "string") return e;
    var fields = ["answer", "text", "response", "reply", "content", "output", "result", "message"];
    for (var i = 0; i < fields.length; i++) {
      var v = e[fields[i]];
      if (typeof v === "string" && trim(v)) return v;
      if (v && typeof v === "object") {
        var inner = pickAnswer(v);
        if (inner) return inner;
      }
    }
    if (e.data) return pickAnswer(e.data);
    return null;
  }

  /* ---------- construction de la boîte ---------- */
  function ensureStyle() {
    if ($("fame-omega-float-style")) return;
    var style = document.createElement("style");
    style.id = "fame-omega-float-style";
    style.textContent =
      "#fame-omega-float-btn{position:fixed;left:16px;bottom:16px;z-index:9970;min-height:48px;padding:12px 20px;border-radius:999px;border:1px solid #111;background:#111;color:#fff;font:inherit;font-weight:700;font-size:16px;cursor:pointer;box-shadow:0 4px 16px rgba(0,0,0,.3)}" +
      "#fame-omega-float-btn[hidden]{display:none!important}" +
      "#fame-omega-float-panel{position:fixed;right:16px;bottom:84px;z-index:9975;width:min(420px,calc(100vw - 32px));max-height:min(640px,calc(100vh - 110px));display:flex;flex-direction:column;background:#fff;color:#111;border-radius:16px;border:1px solid #ccc;box-shadow:0 12px 40px rgba(0,0,0,.35);overflow:hidden}" +
      "#fame-omega-float-panel[hidden]{display:none!important}" +
      ".fame-omega-float-head{display:flex;align-items:center;gap:8px;padding:12px 14px;border-bottom:1px solid #eee}" +
      ".fame-omega-float-head strong{flex:1;font-size:1.05rem}" +
      ".fame-omega-float-mode{font-size:.8rem;font-weight:700;padding:3px 10px;border-radius:999px;border:1px solid #111}" +
      ".fame-omega-float-mode.creator{background:#111;color:#fff}" +
      ".fame-omega-float-close{appearance:none;border:1px solid #ccc;background:#fff;border-radius:8px;min-width:40px;min-height:40px;font:inherit;cursor:pointer}" +
      ".fame-omega-float-gate{padding:10px 14px;border-bottom:1px solid #eee;font-size:.9rem;background:#f7f7f7}" +
      ".fame-omega-float-gate .row{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px}" +
      ".fame-omega-float-gate button{appearance:none;padding:8px 14px;border-radius:999px;border:1px solid #111;background:#fff;color:#111;font:inherit;font-weight:700;font-size:.9rem;cursor:pointer}" +
      ".fame-omega-float-gate button.primary{background:#111;color:#fff}" +
      ".fame-omega-float-log{flex:1;overflow-y:auto;padding:12px 14px;display:grid;gap:10px;align-content:start;min-height:120px}" +
      ".fame-omega-float-log p{margin:0;font-size:.95rem;line-height:1.45}" +
      ".fame-omega-float-log .q{font-weight:700}" +
      ".fame-omega-float-log .err{color:#b3261e}" +
      ".fame-omega-float-log .sys{color:#555;font-size:.85rem}" +
      ".fame-omega-float-creator{border-top:1px solid #eee;padding:10px 14px;font-size:.9rem;display:grid;gap:8px}" +
      ".fame-omega-float-creator[hidden]{display:none!important}" +
      ".fame-omega-float-creator h4{margin:0;font-size:.95rem}" +
      ".fame-omega-float-creator .row{display:flex;flex-wrap:wrap;gap:8px}" +
      ".fame-omega-float-creator button,.fame-omega-float-creator input{font:inherit;font-size:.9rem}" +
      ".fame-omega-float-creator button{appearance:none;padding:8px 14px;border-radius:999px;border:1px solid #111;background:#fff;color:#111;font-weight:700;cursor:pointer}" +
      ".fame-omega-float-creator input{flex:1;min-width:140px;padding:8px 12px;border:1px solid #ccc;border-radius:8px}" +
      ".fame-omega-float-form{display:flex;gap:8px;padding:12px 14px;border-top:1px solid #eee}" +
      ".fame-omega-float-form input{flex:1;min-width:0;padding:10px 12px;border:1px solid #ccc;border-radius:10px;font:inherit;font-size:16px}" +
      ".fame-omega-float-form button{appearance:none;padding:10px 18px;border-radius:10px;border:1px solid #111;background:#111;color:#fff;font:inherit;font-weight:700;cursor:pointer}" +
      ".fame-omega-float-foot{padding:8px 14px 12px;font-size:.82rem;color:#555}" +
      ".fame-omega-float-foot a{color:inherit}";
    document.head.appendChild(style);
  }

  function logLine(cls, text) {
    if (!els.log) return;
    var p = document.createElement("p");
    if (cls) p.className = cls;
    p.textContent = text;
    els.log.appendChild(p);
    els.log.scrollTop = els.log.scrollHeight;
  }

  function buildPanel() {
    if (built || !document.body) return;
    ensureStyle();
    var panel = document.createElement("div");
    panel.id = "fame-omega-float-panel";
    panel.hidden = true;
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", "Chat OMEGA AI");
    panel.innerHTML =
      '<div class="fame-omega-float-head"><strong>OMEGA AI</strong>' +
      '<span class="fame-omega-float-mode" id="fame-omega-float-mode">Client</span>' +
      '<button class="fame-omega-float-close" type="button" id="fame-omega-float-close" aria-label="Fermer">✕</button></div>' +
      '<div class="fame-omega-float-gate" id="fame-omega-float-gate">' +
      '<span id="fame-omega-float-gate-text">Accès client : posez votre question à OMEGA AI.</span>' +
      '<div class="row"><button type="button" id="fame-omega-float-login-btn">Connexion créateur</button>' +
      '<button type="button" id="fame-omega-float-pin-btn" class="primary">Activer l\u2019accès (double PIN)</button></div></div>' +
      '<div class="fame-omega-float-log" id="fame-omega-float-log" aria-live="polite"></div>' +
      '<div class="fame-omega-float-creator" id="fame-omega-float-creator" hidden>' +
      '<h4>Supervision créateur</h4>' +
      '<div class="row"><button type="button" id="fame-omega-float-load-btn">Actualiser la supervision</button>' +
      '<button type="button" id="fame-omega-float-tasks-btn">Voir les tâches</button></div>' +
      '<div id="fame-omega-float-load" aria-live="polite"></div>' +
      '<div id="fame-omega-float-tasks" aria-live="polite"></div>' +
      '<h4>Commander OMEGA</h4>' +
      '<div class="row"><input id="fame-omega-float-cmd" type="text" autocomplete="off" maxlength="500" placeholder="Ex. : vérifie les 15 sites et signale les écarts">' +
      '<button type="button" id="fame-omega-float-cmd-btn">Proposer la commande</button></div>' +
      '<div id="fame-omega-float-cmd-out" aria-live="polite"></div></div>' +
      '<form class="fame-omega-float-form" id="fame-omega-float-form">' +
      '<input id="fame-omega-float-input" type="text" autocomplete="off" maxlength="500" placeholder="Posez votre question…" aria-label="Votre message">' +
      '<button type="submit">Envoyer</button></form>' +
      '<div class="fame-omega-float-foot">Boîte OMEGA complète — <a href="' + OMEGA_SITE_URL + '" target="_blank" rel="noopener">ouvrir le site OMEGA AI</a>. Lecture seule dans le chat : le chat ne modifie rien, aucun paiement.</div>';
    document.body.appendChild(panel);
    els = {
      panel: panel,
      log: $("fame-omega-float-log"),
      mode: $("fame-omega-float-mode"),
      gate: $("fame-omega-float-gate"),
      gateText: $("fame-omega-float-gate-text"),
      loginBtn: $("fame-omega-float-login-btn"),
      pinBtn: $("fame-omega-float-pin-btn"),
      creator: $("fame-omega-float-creator"),
      loadOut: $("fame-omega-float-load"),
      tasksOut: $("fame-omega-float-tasks"),
      cmdInput: $("fame-omega-float-cmd"),
      cmdOut: $("fame-omega-float-cmd-out"),
      form: $("fame-omega-float-form"),
      input: $("fame-omega-float-input")
    };
    $("fame-omega-float-close").addEventListener("click", close);
    els.loginBtn.addEventListener("click", function () {
      var pin = pinApi();
      if (pin && typeof pin.openLoginBox === "function") pin.openLoginBox();
      else logLine("err", "Connexion créateur indisponible : module PIN non chargé.");
    });
    els.pinBtn.addEventListener("click", function () {
      var pin = pinApi();
      if (pin && typeof pin.openPinBox === "function") {
        if (!pin.openPinBox()) logLine("err", "Définissez d'abord vos deux PIN (connexion créateur, puis définition des PIN).");
      } else logLine("err", "Vérification double PIN indisponible : module PIN non chargé.");
    });
    els.form.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var q = trim(els.input.value);
      if (!q) return;
      els.input.value = "";
      ask(q);
    });
    $("fame-omega-float-load-btn").addEventListener("click", refreshLoad);
    $("fame-omega-float-tasks-btn").addEventListener("click", refreshTasks);
    $("fame-omega-float-cmd-btn").addEventListener("click", proposeCommand);
    built = true;
    updateGateUI();
    logLine("sys", "OMEGA AI — posez votre question. Accès client : réponses seulement, jamais de contrôle créateur.");
  }

  /* ---------- porte créateur (reprise de la boîte OMEGA) ---------- */
  function readRoleCache() {
    try {
      var raw = sessionStorage.getItem(ROLE_CACHE_KEY);
      if (!raw) return null;
      var c = JSON.parse(raw);
      if (c && c.expires > Date.now() && typeof c.role === "string") return c.role;
    } catch (e) { /* cache illisible */ }
    return null;
  }

  function writeRoleCache(role) {
    try {
      sessionStorage.setItem(ROLE_CACHE_KEY, JSON.stringify({ role: role, expires: Date.now() + ROLE_CACHE_MS }));
    } catch (e) { /* stockage indisponible */ }
  }

  function clearRoleCache() {
    try { sessionStorage.removeItem(ROLE_CACHE_KEY); } catch (e) { /* stockage indisponible */ }
  }

  function updateGateUI() {
    if (!els.gateText) return;
    var pin = pinApi();
    var loggedIn = !!(pin && pin.isLoggedIn && pin.isLoggedIn());
    var elevated = !!(pin && pin.isElevated && pin.isElevated());
    var creator = creatorVerified && gateState === "open";
    els.mode.textContent = creator ? "Créateur" : "Client";
    els.mode.className = "fame-omega-float-mode" + (creator ? " creator" : "");
    if (els.creator) els.creator.hidden = !creator;
    if (!pin) {
      els.gateText.textContent = "Accès client : posez votre question à OMEGA AI. (Module PIN non chargé : connexion créateur indisponible.)";
    } else if (!loggedIn) {
      els.gateText.textContent = "Accès client : posez votre question à OMEGA AI. Pour contrôler OMEGA (créateur), connectez-vous : e-mail + mot de passe, puis double PIN.";
    } else if (!elevated) {
      els.gateText.textContent = "Connecté (" + (pin.getEmail ? pin.getEmail() : "") + ") — activez l'accès par vos deux PIN pour le contrôle créateur.";
    } else if (gateState === "not-creator") {
      els.gateText.textContent = "Connecté et vérifié, mais ce compte n'est pas créateur (rôle owner requis). Accès client seulement.";
    } else if (gateState === "role-unavailable") {
      els.gateText.textContent = "Rôle indisponible (serveur injoignable) — accès client seulement pour l'instant.";
    } else if (creator) {
      els.gateText.textContent = "Créateur vérifié (" + creatorEmail + ") — vous pouvez commander OMEGA et superviser l'écosystème depuis ce site.";
    } else {
      els.gateText.textContent = "Accès client : posez votre question à OMEGA AI.";
    }
    if (els.loginBtn) els.loginBtn.hidden = loggedIn;
    if (els.pinBtn) els.pinBtn.hidden = !loggedIn || elevated;
  }

  function checkGate() {
    var pin = pinApi();
    if (!pin) { gateState = "need-login"; creatorVerified = false; updateGateUI(); return; }
    if (!pin.isLoggedIn()) { gateState = "need-login"; creatorVerified = false; updateGateUI(); return; }
    if (!pin.isElevated()) { gateState = "need-pins"; creatorVerified = false; creatorEmail = pin.getEmail ? pin.getEmail() || "" : ""; updateGateUI(); return; }
    var cached = readRoleCache();
    if (cached) {
      gateState = cached === "owner" ? "open" : "not-creator";
      creatorVerified = cached === "owner";
      creatorEmail = pin.getEmail ? pin.getEmail() || "" : "";
      updateGateUI();
      if (creatorVerified) refreshLoad();
      return;
    }
    var email = pin.getEmail ? pin.getEmail() || "" : "";
    api(PIN_STATUS_URL + "?email=" + encodeURIComponent(email), { method: "GET" }).then(function (res) {
      if (!res.ok || !res.data || typeof res.data.role !== "string") {
        gateState = "role-unavailable"; creatorVerified = false;
      } else {
        writeRoleCache(res.data.role);
        gateState = res.data.role === "owner" ? "open" : "not-creator";
        creatorVerified = res.data.role === "owner";
        creatorEmail = email;
      }
      updateGateUI();
      if (creatorVerified) refreshLoad();
    }).catch(function () {
      gateState = "role-unavailable"; creatorVerified = false; updateGateUI();
    });
  }

  /* ---------- question (client + créateur) ---------- */
  function ask(q) {
    q = trim(q);
    if (!q) return;
    buildPanel();
    logLine("q", "Vous : " + q);
    logLine("sys", "OMEGA AI réfléchit…");
    var shapes = [{ prompt: q }, { messages: [{ role: "user", content: q }] }];
    var tryShape = function (i) {
      if (i >= shapes.length) {
        logLine("err", "OMEGA AI momentanément indisponible. Réessayez plus tard.");
        return;
      }
      api(ASK_URL, { method: "POST", body: shapes[i] }).then(function (res) {
        var a = res && res.ok ? pickAnswer(res.data) : null;
        if (a) {
          logLine("", "OMEGA AI : " + a);
        } else {
          tryShape(i + 1);
        }
      }).catch(function () { tryShape(i + 1); });
    };
    tryShape(0);
  }

  /* ---------- supervision créateur ---------- */
  function refreshLoad() {
    if (!els.loadOut) return;
    els.loadOut.textContent = "Chargement de la supervision…";
    api(LOAD_URL, { method: "GET" }).then(function (res) {
      if (!res.ok || !res.data) {
        els.loadOut.textContent = "Supervision indisponible (HTTP " + res.status + ").";
        return;
      }
      var d = res.data;
      var level = d.level || d.summary && d.summary.level || "?";
      var t = d.tasks || (d.summary && d.summary.tasks) || {};
      var ev = d.eval || (d.summary && d.summary.eval) || {};
      els.loadOut.textContent = "Charge : " + level +
        " · tâches en file : " + (t.queued == null ? "?" : t.queued) +
        " · en cours : " + (t.running == null ? "?" : t.running) +
        " · terminées : " + (t.done == null ? "?" : t.done) +
        " · évals IA aujourd'hui : " + (ev.today == null ? "?" : ev.today) + "/" + (ev.cap == null ? "?" : ev.cap) + ".";
    }).catch(function () {
      els.loadOut.textContent = "Supervision indisponible (serveur injoignable).";
    });
  }

  function refreshTasks() {
    if (!els.tasksOut) return;
    els.tasksOut.textContent = "Lecture de la file des tâches…";
    api(TASKS_URL + "?limit=10", { method: "GET" }).then(function (res) {
      if (!res.ok) {
        if (res.status === 401) {
          els.tasksOut.textContent = "File des tâches : jeton administrateur requis (formulaire sécurisé, jamais dans le chat).";
        } else {
          els.tasksOut.textContent = "File des tâches indisponible (HTTP " + res.status + ").";
        }
        return;
      }
      var tasks = (res.data && res.data.tasks) || [];
      var counts = (res.data && res.data.counts) || {};
      if (!tasks.length) {
        els.tasksOut.textContent = "Aucune tâche (en file : " + (counts.queued || 0) + ", en cours : " + (counts.running || 0) + ").";
        return;
      }
      var lines = tasks.slice(0, 10).map(function (t) {
        return "· [" + (t.status || "?") + "] " + (t.kind || t.id || "?") + " — " + (t.created_at || "");
      });
      els.tasksOut.textContent = "Tâches (" + tasks.length + ") : " + lines.join(" | ") +
        " — annulation : utilisez le site OMEGA AI (jeton administrateur requis).";
    }).catch(function () {
      els.tasksOut.textContent = "File des tâches indisponible (serveur injoignable).";
    });
  }

  function proposeCommand() {
    if (!els.cmdInput || !els.cmdOut) return;
    var instruction = trim(els.cmdInput.value);
    if (!instruction) { els.cmdOut.textContent = "Écrivez la commande à proposer à OMEGA."; return; }
    els.cmdOut.textContent = "Envoi de la commande en staging…";
    var body = {
      target: "omega-ai",
      title: instruction.slice(0, 120),
      change_type: "commande",
      reason_measured: "Commande créateur depuis " + (app || "site") + " (boîte OMEGA flottante).",
      detail: { instruction: instruction, from_app: app || "", via: "fame-omega-float" }
    };
    api(PROPOSE_URL, { method: "POST", body: body }).then(function (res) {
      if (res.ok) {
        els.cmdOut.textContent = "Commande enregistrée en staging (proposition — jamais appliquée sans feu vert Steve).";
        els.cmdInput.value = "";
      } else if (res.status === 401) {
        els.cmdOut.textContent = "Commande refusée : jeton administrateur requis (formulaire sécurisé, jamais dans le chat).";
      } else if (res.status === 503) {
        els.cmdOut.textContent = "Commande refusée : " + ((res.data && (res.data.message || res.data.error)) || "évolution désactivée ou en pause.");
      } else {
        els.cmdOut.textContent = "Commande refusée : " + ((res.data && (res.data.message || res.data.error)) || ("HTTP " + res.status)) + ".";
      }
    }).catch(function () {
      els.cmdOut.textContent = "Commande impossible : serveur injoignable.";
    });
  }

  /* ---------- ouvrir / fermer ---------- */
  function open() {
    buildPanel();
    els.panel.hidden = false;
    checkGate();
    if (els.input) els.input.focus();
  }

  function close() {
    if (els.panel) els.panel.hidden = true;
  }

  function wireExistingButton(btn) {
    if (!btn) return false;
    btn.addEventListener("click", function (ev) {
      if (ev.preventDefault) ev.preventDefault();
      if (els.panel && !els.panel.hidden) close();
      else open();
    });
    return true;
  }

  function hideDeadLocalPanel() {
    /* Anciens panneaux « Mode local » (formulaire sans gestionnaire JS) :
       masqués, remplacés par cette boîte en direct. Le balisage reste dans
       la page (aucune suppression de contenu), il n'est simplement plus affiché. */
    var dead = $("omega-chat") || $("omega-chat-panel");
    if (dead) dead.hidden = true;
  }

  function init(options) {
    app = (options && options.app) || "";
    if (!app) {
      try {
        var s = document.currentScript;
        if (s) app = s.getAttribute("data-app") || "";
      } catch (e) { /* data-app absent */ }
    }
    /* 3 portails : réutiliser le bouton OMEGA existant (bas-droite). */
    var existing = $("omega-chat-btn") || $("omega-chat-fab");
    if (existing) {
      wireExistingButton(existing);
      hideDeadLocalPanel();
    } else {
      /* Applis + portails artistes : nouveau bouton discret, bas-gauche
         (le bouton PIN flottant est bas-droite ; rien en bas-gauche ici). */
      if (!$("fame-omega-float-btn") && document.body) {
        ensureStyle();
        var btn = document.createElement("button");
        btn.id = "fame-omega-float-btn";
        btn.type = "button";
        btn.setAttribute("aria-label", "Ouvrir le chat OMEGA AI");
        btn.textContent = "OMEGA AI";
        btn.addEventListener("click", function () {
          if (els.panel && !els.panel.hidden) close();
          else open();
        });
        document.body.appendChild(btn);
      }
    }
    document.addEventListener("fame-pin:login", checkGate);
    document.addEventListener("fame-pin:verified", checkGate);
    document.addEventListener("fame-pin:pins-set", checkGate);
    document.addEventListener("fame-pin:logout", function () {
      gateState = "need-login"; creatorVerified = false; creatorEmail = "";
      clearRoleCache(); updateGateUI();
    });
  }

  function autoInit() {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", function () { init(); });
    } else {
      init();
    }
  }

  global.FameOmegaFloat = {
    version: VERSION,
    init: init,
    open: open,
    close: close,
    ask: ask
  };

  autoInit();
})(typeof window !== "undefined" ? window : this);
