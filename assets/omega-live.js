/* omega-live.js — vérifications en direct des portails Fame Software.
 * Version canonique unique (3 déc. 2026) : le même fichier sert les
 * 3 portails qui l'utilisent (Fame Software, The Fame Corporation,
 * R3R Production). Ne pas réécrire une copie locale : toute correction
 * se fait ici et se propage aux 3 portails.
 *
 * Ce que fait ce fichier (et rien d'autre) :
 *  1. Joignabilité des 6 applis et des portails : chaque indicateur
 *     (<span data-reach="URL"> ou <div class="reach"
 *     data-reach-url="URL">) est vérifié par une requête HEAD vers
 *     l'adresse (même origine, GitHub Pages) et passe à « En ligne »
 *     ou « Indisponible » sous 8 s (délai d'expiration).
 *  2. Badge OMEGA AI (#omega-badge) + capacités (#omega-caps) : lus en
 *     direct sur le vrai serveur Cloudflare (/api/health puis
 *     /api/omega/capabilities), avec repli automatique principal ->
 *     secours. Les POST ne vont jamais sur le secours. Santé et
 *     capacités sont vérifiées indépendamment : un échec des capacités
 *     ne marque pas le badge hors ligne à tort. Chaque capacité
 *     affiche son propre état : en direct, dégradé (quota Workers AI
 *     épuisé), à venir (chansons, vidéo) ou indisponible.
 *  3. Filet de sécurité : passé 12 s, tout état encore en attente est
 *     résolu en « Indisponible » — aucun état d'attente ne reste
 *     visible une fois la page chargée.
 *
 * Ce que ce fichier ne fait JAMAIS : toucher aux prix, aux compteurs bêta,
 * aux statistiques d'artistes, aux versions ou aux listes d'actualités.
 * Ce sont des instantanés datés affichés tels quels dans la page, sans
 * source en direct — les modifier serait inventer des données.
 * Aucune donnée n'est envoyée nulle part : que des lectures (GET/HEAD).
 */
(function () {
  "use strict";

  var SERVER = "https://fame-server.thastevefame.workers.dev";
  var SERVER_BACKUP = "https://fame-server-backup.thastevefame.workers.dev";
  var TIMEOUT_MS = 8000;
  var SAFETY_NET_MS = 12000;

  function timedFetch(url, ms, opts) {
    opts = opts || {};
    var ctrl = null, timer = null;
    try {
      if (typeof AbortController !== "undefined") {
        ctrl = new AbortController();
        timer = setTimeout(function () { try { ctrl.abort(); } catch (e) {} }, ms || TIMEOUT_MS);
      }
    } catch (e) { ctrl = null; }
    var o = { method: opts.method || "GET" };
    if (ctrl) o.signal = ctrl.signal;
    return fetch(url, o).then(function (r) {
      if (timer) clearTimeout(timer);
      return r;
    }).catch(function (e) {
      if (timer) clearTimeout(timer);
      throw e;
    });
  }

  function fetchServerJSON(path) {
    return timedFetch(SERVER + path).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    }).catch(function () {
      return timedFetch(SERVER_BACKUP + path).then(function (r) {
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.json();
      });
    });
  }

  function lang() {
    return (document.documentElement.lang || "fr").indexOf("en") === 0 ? "en" : "fr";
  }

  /* 1) Joignabilité des applis et portails.
   * Deux formes existent : <span data-reach="URL"> (Corporation, R3R)
   * et <div class="reach" data-reach-url="URL"> (Fame Software).
   * Chaque état se résout en « En ligne » ou « Indisponible » sous 8 s
   * (délai d'expiration) — jamais d'état d'attente affiché une fois la
   * page chargée. */
  function checkReach() {
    var nodes = document.querySelectorAll("[data-reach-url], [data-reach]");
    Array.prototype.forEach.call(nodes, function (node) {
      var url = node.getAttribute("data-reach-url") || node.getAttribute("data-reach");
      if (!url) return;
      var en = lang() === "en";
      var txt = node.querySelector(".reach-text");
      var isReachDiv = !!txt || (node.className && String(node.className).indexOf("reach") !== -1);
      function setState(ok, status) {
        if (isReachDiv) {
          var t = txt || node;
          t.textContent = "Site : " + (en ? (ok ? "Online" : "Unavailable") : (ok ? "En ligne" : "Indisponible"));
          node.classList.remove("is-ok", "is-bad");
          node.classList.add(ok ? "is-ok" : "is-bad");
        } else if (ok) {
          node.textContent = en ? "● Online" : "● En ligne";
          node.style.color = "#22c55e";
        } else {
          node.textContent = (en ? "● Unavailable (" : "● Indisponible (") + status + ")";
          node.style.color = "#ef4444";
        }
      }
      timedFetch(url, TIMEOUT_MS, { method: "HEAD" }).then(function (r) {
        setState(r.ok, r.status);
      }).catch(function () {
        if (isReachDiv) {
          setState(false, 0);
        } else {
          node.textContent = en ? "● Unavailable" : "● Indisponible";
          node.style.color = "#ef4444";
        }
      });
    });
  }

  /* 2) Badge OMEGA AI + capacités (serveur Cloudflare). */
  function checkOmega() {
    var badge = document.getElementById("omega-badge");
    var caps = document.getElementById("omega-caps");
    if (!badge && !caps) return;

    function setBadge(online, version) {
      if (!badge) return;
      var txt = badge.querySelector(".badge-text");
      if (!txt) {
        var spans = badge.querySelectorAll("span");
        txt = spans.length > 1 ? spans[1] : spans[0] || badge;
      }
      var dot = badge.querySelector(".dot, .live-dot");
      var time = badge.querySelector(".badge-time");
      var now = new Date();
      var hhmm = String(now.getHours()).padStart(2, "0") + ":" + String(now.getMinutes()).padStart(2, "0");
      if (online) {
        txt.textContent = "OMEGA AI — " + (lang() === "en" ? "Server online" : "Serveur en ligne") + (version ? " (v" + version + ")" : "");
        if (dot) dot.className = dot.className.replace("dot-unknown", "dot-live").replace("live-dot", "live-dot");
        badge.classList.add("is-online");
        badge.classList.remove("is-local");
        if (time) time.textContent = " — " + (lang() === "en" ? "checked " : "vérifié ") + hhmm;
      } else {
        txt.textContent = "OMEGA AI — " + (lang() === "en" ? "Unavailable" : "Indisponible");
        if (dot && dot.className.indexOf("dot ") === 0) dot.className = "dot dot-off";
        badge.classList.remove("is-online");
        if (time) time.textContent = " — " + (lang() === "en" ? "checked " : "vérifié ") + hhmm;
      }
    }

    /* Un état par capacité, lu sur le serveur — jamais un état en attente.
       Clé (pas libellé) : live -> En ligne, degraded -> Dégradé (quota
       Workers AI épuisé), unavailable -> Indisponible, sauf Chansons et
       Vidéo, déjà annoncées « à venir » sur la page. */
    function capState(key, status) {
      var en = lang() === "en";
      if (status === "live") return { text: en ? "Online" : "En ligne", cls: "cap is-live" };
      if (status === "degraded") return { text: en ? "Degraded" : "Dégradé", cls: "cap is-demo" };
      if (status === "unavailable" && (key === "songs" || key === "video")) {
        return { text: en ? "Coming soon" : "À venir", cls: "cap is-local" };
      }
      return { text: en ? "Unavailable" : "Indisponible", cls: "cap is-off" };
    }

    function renderCaps(items) {
      if (!caps) return;
      caps.innerHTML = "";
      if (!items.length) {
        var none = document.createElement("span");
        none.className = "cap is-off";
        none.textContent = lang() === "en" ? "Capabilities: unavailable" : "Capacités : indisponible";
        caps.appendChild(none);
        return;
      }
      items.forEach(function (x) {
        if (!x || !x.label) return;
        var st = capState(x.key || "", x.status || "");
        var s = document.createElement("span");
        s.className = st.cls;
        s.textContent = x.label + " · " + st.text;
        caps.appendChild(s);
      });
    }

    /* Repli si la vérification en direct échoue : les pastilles statiques
       .cap[data-cap] passent à un état résolu (Indisponible, sauf Chansons
       et Vidéo, déjà annoncées « à venir »), sans état d'attente. */
    function fallbackCaps() {
      if (!caps) return;
      var spans = caps.querySelectorAll(".cap[data-cap]");
      if (!spans.length) return;
      Array.prototype.forEach.call(spans, function (sp) {
        var key = sp.getAttribute("data-cap");
        var state = sp.querySelector(".cap-state");
        if (!state) return;
        if (key === "songs" || key === "video") {
          state.textContent = lang() === "en" ? "Coming soon" : "À venir";
          sp.className = "cap is-local";
        } else {
          state.textContent = lang() === "en" ? "Unavailable" : "Indisponible";
          sp.className = "cap is-off";
        }
      });
    }

    /* Santé et capacités vérifiées indépendamment : un échec des
       capacités ne doit pas marquer le badge hors ligne à tort. */
    fetchServerJSON("/api/health").then(function (h) {
      setBadge(true, h.version || null);
    }).catch(function () {
      setBadge(false, null);
    });
    if (caps) {
      fetchServerJSON("/api/omega/capabilities").then(function (c) {
        var items = [];
        var raw = (c && c.capabilities) || c || {};
        if (Array.isArray(raw)) {
          items = raw.map(function (x) {
            if (typeof x === "string") return { key: x, label: x, status: "" };
            return { key: x.key || x.id || x.name || "", label: x.label || x.name || "", status: x.status || "" };
          });
        } else if (raw && typeof raw === "object") {
          items = Object.keys(raw).map(function (k) {
            var v = raw[k];
            if (typeof v === "string") return { key: k, label: k, status: v };
            return { key: k, label: (v && v.label) || k, status: (v && v.status) || "" };
          });
        }
        renderCaps(items);
      }).catch(function () {
        fallbackCaps();
      });
    }
  }

  /* 3) Filet de sécurité : aucun état en attente ne survit au chargement. */
  function safetyNet() {
    var en = lang() === "en";
    var nodes = document.querySelectorAll("[data-reach-url], [data-reach]");
    Array.prototype.forEach.call(nodes, function (node) {
      var t = node.textContent || "";
      if (t.indexOf("Vérification") === -1 && t.indexOf("Checking") === -1) return;
      var txt = node.querySelector(".reach-text");
      if (txt || (node.className && String(node.className).indexOf("reach") !== -1)) {
        var target = txt || node;
        target.textContent = "Site : " + (en ? "Unavailable" : "Indisponible");
        node.classList.remove("is-ok");
        node.classList.add("is-bad");
      } else {
        node.textContent = en ? "● Unavailable" : "● Indisponible";
        node.style.color = "#ef4444";
      }
    });
    var badge = document.getElementById("omega-badge");
    if (badge && badge.textContent.indexOf("Vérification") !== -1) {
      var txt = badge.querySelector(".badge-text") || badge.querySelectorAll("span")[1] || badge;
      txt.textContent = "OMEGA AI — " + (en ? "Unavailable" : "Indisponible");
      var dot = badge.querySelector(".dot");
      if (dot) dot.className = "dot dot-off";
    }
    var caps = document.getElementById("omega-caps");
    if (caps && caps.textContent.indexOf("vérification") !== -1) {
      caps.innerHTML = "";
      var s = document.createElement("span");
      s.className = "cap is-off";
      s.textContent = en ? "Capabilities: unavailable" : "Capacités : indisponible";
      caps.appendChild(s);
    }
  }

  function run() {
    checkReach();
    checkOmega();
    setTimeout(safetyNet, SAFETY_NET_MS);
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", run);
  } else {
    run();
  }
})();
