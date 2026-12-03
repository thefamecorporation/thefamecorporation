/* omega-live.js — vérifications en direct des portails Fame Software.
 *
 * Ce que fait ce fichier (et rien d'autre) :
 *  1. Joignabilité des 6 applis : chaque <span data-reach="URL"> est vérifié
 *     par une requête HEAD vers l'adresse (même origine, GitHub Pages) et
 *     passe à « En ligne » ou « Hors ligne ».
 *  2. Badge OMEGA AI (#omega-badge) + capacités (#omega-caps) : lus en direct
 *     sur le vrai serveur Cloudflare (/api/health puis /api/omega/capabilities),
 *     avec repli automatique principal -> secours. Les POST ne vont jamais
 *     sur le secours.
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

  function timedFetch(url, ms) {
    return fetch(url, { signal: AbortSignal.timeout(ms || TIMEOUT_MS) });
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
          span.textContent = (lang() === "en" ? "● Offline (" : "● Hors ligne (") + r.status + ")";
          span.style.color = "#ef4444";
        }
      }).catch(function () {
        span.textContent = lang() === "en" ? "● Offline" : "● Hors ligne";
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
        txt.textContent = "OMEGA AI — " + (lang() === "en" ? "Server offline" : "Serveur hors ligne");
        if (dot && dot.className.indexOf("dot ") === 0) dot.className = "dot dot-off";
        badge.classList.remove("is-online");
        if (time) time.textContent = " — " + (lang() === "en" ? "checked " : "vérifié ") + hhmm;
      }
    }

    fetchServerJSON("/api/health").then(function (h) {
      setBadge(true, h.version || null);
      return fetchServerJSON("/api/omega/capabilities");
    }).then(function (c) {
      if (!caps) return;
      var items = [];
      if (Array.isArray(c.capabilities)) {
        items = c.capabilities;
      } else if (c.capabilities && typeof c.capabilities === "object") {
        items = Object.keys(c.capabilities).map(function (k) { return c.capabilities[k]; });
      }
      var live = items.filter(function (x) { return x && x.label && x.status === "live"; });
      var down = items.filter(function (x) { return x && x.label && x.status !== "live"; });
      caps.innerHTML = "";
      live.forEach(function (x) {
        var s = document.createElement("span");
        s.className = "cap";
        s.textContent = x.label + " ✓";
        caps.appendChild(s);
      });
      down.forEach(function (x) {
        var s = document.createElement("span");
        s.className = "cap";
        s.textContent = x.label + " — " + (lang() === "en" ? "unavailable" : "indisponible");
        caps.appendChild(s);
      });
      if (!items.length) {
        var s = document.createElement("span");
        s.className = "cap";
        s.textContent = lang() === "en" ? "Capabilities: check…" : "Capacités : vérification…";
        caps.appendChild(s);
      }
    }).catch(function () {
      setBadge(false, null);
    });
  }

  function run() { checkReach(); checkOmega(); }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", run);
  } else {
    run();
  }
})();
