/* omega-live.js — vérifications en direct des portails Fame Software.
 *
 * Ce que fait ce fichier (et rien d'autre) :
 *  1. Joignabilité des 6 applis et des portails : chaque <span data-reach="URL">
 *     est vérifié par une requête HEAD vers l'adresse (même origine,
 *     GitHub Pages) et passe à « En ligne » ou « Indisponible ».
 *  2. Badge OMEGA AI (#omega-badge) + capacités (#omega-caps) : lus en direct
 *     sur le vrai serveur Cloudflare (/api/health puis /api/omega/capabilities),
 *     avec repli automatique principal -> secours. Les POST ne vont jamais
 *     sur le secours. Chaque capacité affiche son propre état :
 *     en direct, dégradé (quota Workers AI épuisé), à venir (chansons, vidéo)
 *     ou indisponible.
 *  3. Filet de sécurité : passé 12 s, tout état encore en attente est résolu en « Indisponible » —
 *     aucun état d'attente ne reste visible une fois la page chargée.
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

  /* 1) Joignabilité des applis et portails (spans data-reach). */
  function checkReach() {
    var spans = document.querySelectorAll("[data-reach]");
    Array.prototype.forEach.call(spans, function (span) {
      var url = span.getAttribute("data-reach");
      if (!url) return;
      timedFetch(url, TIMEOUT_MS, { method: "HEAD" }).then(function (r) {
        if (r.ok) {
          span.textContent = lang() === "en" ? "● Online" : "● En ligne";
          span.style.color = "#22c55e";
        } else {
          span.textContent = (lang() === "en" ? "● Unavailable (" : "● Indisponible (") + r.status + ")";
          span.style.color = "#ef4444";
        }
      }).catch(function () {
        span.textContent = lang() === "en" ? "● Unavailable" : "● Indisponible";
        span.style.color = "#ef4444";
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

    /* Un état par capacité, lu sur le serveur — jamais un état en attente. */
    function capState(key, status) {
      var en = lang() === "en";
      if (status === "live") return " ✓";
      if (status === "degraded") return en ? " — degraded" : " — dégradé";
      if (status === "unavailable" && (key === "songs" || key === "video")) {
        return en ? " — coming soon" : " — à venir";
      }
      if (status === "unavailable") return en ? " — unavailable" : " — indisponible";
      return status ? " — " + status : (en ? " — unavailable" : " — indisponible");
    }

    function renderCaps(items) {
      if (!caps) return;
      caps.innerHTML = "";
      if (!items.length) {
        var none = document.createElement("span");
        none.className = "cap";
        none.textContent = lang() === "en" ? "Capabilities: unavailable" : "Capacités : indisponible";
        caps.appendChild(none);
        return;
      }
      items.forEach(function (x) {
        if (!x || !x.label) return;
        var s = document.createElement("span");
        s.className = "cap";
        s.textContent = x.label + capState(x.key || "", x.status || "");
        caps.appendChild(s);
      });
    }

    fetchServerJSON("/api/health").then(function (h) {
      setBadge(true, h.version || null);
      return fetchServerJSON("/api/omega/capabilities");
    }).then(function (c) {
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
      setBadge(false, null);
      renderCaps([]);
    });
  }

  /* 3) Filet de sécurité : aucun état en attente ne survit au chargement. */
  function safetyNet() {
    var spans = document.querySelectorAll("[data-reach]");
    Array.prototype.forEach.call(spans, function (span) {
      if (span.textContent.indexOf("Vérification") !== -1 || span.textContent.indexOf("Checking") !== -1) {
        span.textContent = lang() === "en" ? "● Unavailable" : "● Indisponible";
        span.style.color = "#ef4444";
      }
    });
    var badge = document.getElementById("omega-badge");
    if (badge && badge.textContent.indexOf("Vérification") !== -1) {
      var txt = badge.querySelector(".badge-text") || badge.querySelectorAll("span")[1] || badge;
      txt.textContent = "OMEGA AI — " + (lang() === "en" ? "Unavailable" : "Indisponible");
      var dot = badge.querySelector(".dot");
      if (dot) dot.className = "dot dot-off";
    }
    var caps = document.getElementById("omega-caps");
    if (caps && caps.textContent.indexOf("vérification") !== -1) {
      caps.innerHTML = "";
      var s = document.createElement("span");
      s.className = "cap";
      s.textContent = lang() === "en" ? "Capabilities: unavailable" : "Capacités : indisponible";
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
