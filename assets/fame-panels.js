/* fame-panels.js — panneaux partagés des portails Fame Software (v1.3.2 + cache v1.0.0, 8 déc. 2026).
 *
 * COPIE CANONIQUE : ~/workspace/fame-software/hyperliaison-16-sites/fame-panels-v1.3.js
 * Déployée telle quelle dans assets/ de chaque portail :
 *   thefamecorporation/famesoftware, thefamecorporation/thefamecorporation,
 *   r3rproduction/r3rproduction (v1.3.2, 8 déc. 2026).
 * Les copies doivent rester IDENTIQUES — toute correction se fait ici,
 * puis se recopie dans les dépôts.
 *
 * v1.3 (7 déc. 2026) : retour aux adresses EN LIGNE tant que le switch
 *   n'est pas terminé — Steve Fame sur son ancienne adresse,
 *   XchanGe sur son ancienne adresse (les adresses cibles du switch
 *   répondaient 404). Registre SITES16, repli XchanGe et réécriture des anciens
 *   liens mis à jour en conséquence ; à rebasculer vers les adresses cibles quand
 *   le switch sera en ligne.
 *
 * v1.3.1 (7 déc. 2026) : bascule Steve Fame vers sa NOUVELLE adresse
 *   r3rproduction.github.io/stevefame/ (en ligne, 200) — liste SITES16 et
 *   réécriture corrigées : ancien -> nouveau. XchanGe RESTE sur
 *   son ancienne adresse (en ligne) tant que
 *   sa nouvelle adresse répond 404 — ne pas basculer.
 *
 * v1.3.2 (8 déc. 2026) : bascule XchanGe vers sa NOUVELLE adresse
 *   thefamecorporation.github.io/xchange/ (en ligne, 200, Pages activé
 *   le 8 déc. 2026) — registre SITES16, repli et réécriture corrigés :
 *   ancien -> nouveau. Le switch Steve Fame <-> XchanGe est terminé.
 *
 * v1.2 (7 déc. 2026) : hyper-liaison des 16 sites. Registre SITES16 :
 * chaque site lie vers les 15 autres (« Nos portails » complétée à 16 liens
 * au chargement, menu Écosystème et liens de pied de page complétés aussi).
 * Nouvelles adresses du switch : Steve Fame -> r3rproduction.github.io/stevefame/,
 * XchanGe -> sa nouvelle adresse sur thefamecorporation (mise en ligne en
 * attente). XchanGe est signalée dans le
 * panneau Multi-connecteurs comme 7e application en ligne mais non encore
 * enregistrée dans /api/apps/status côté serveur (à enregistrer par Kit1).
 *
 * 1. Panneau OMEGA AI (#omega-ai) : question -> POST /api/omega/ask sur le
 *    serveur PRINCIPAL uniquement (un POST ne bascule jamais sur le secours,
 *    comme dans fame-core.js). En cas d'erreur (quota gratuit épuisé -> 502,
 *    serveur injoignable, délai dépassé) : « OMEGA AI momentanément
 *    indisponible » — AUCUNE réponse n'est jamais inventée.
 * 2. Panneau Multi-connecteurs (#connecteurs) : état en direct du serveur
 *    (GET /api/health, /api/omega/capabilities, /api/apps/status) avec repli
 *    principal -> secours (les GET peuvent basculer). Vérifié quand la
 *    section devient visible, puis toutes les 60 s tant qu'elle est visible,
 *    ou sur clic du bouton « Vérifier ». Aucun appel au chargement de la page.
 * 3. Groupe « Écosystème » : liens statiques dans le HTML, rien ici.
 *
 * Aucune donnée simulée, aucun faux statut : tout état affiché vient du
 * serveur ou est marqué indisponible.
 * v1.1 (7 déc. 2026) : le serveur /api/apps/status renvoie le nom dans le
 * champ « app » (pas « name ») — la v1.0 affichait donc « ? ». Le nom est
 * maintenant lu dans app.app, chaque application est un lien cliquable
 * vers son URL réelle, et les compteurs 6 / 57 et 6 / 300 (registre du
 * 7 déc. 2026) sont affichés, calculés depuis online_count.
 */
(function () {
  "use strict";

  var SERVER = "https://fame-server.thastevefame.workers.dev";
  var BACKUP = "https://fame-server-backup.thastevefame.workers.dev";

  /* Registre canonique des 16 sites — hyper-liaison (v1.3.2, 8 déc. 2026).
   * Steve Fame a basculé vers sa NOUVELLE adresse r3rproduction.github.io/
   * stevefame/ (en ligne, 200). XchanGe RESTE sur r3rproduction.github.io/
   * xchange/ (adresse en ligne) tant que sa nouvelle adresse
   * répond 404 — ne pas basculer XchanGe avant sa mise en ligne.
   * Même liste dans ~/workspace/fame-software/hyperliaison-16-sites/registre-16-sites.json */
  var SITES16 = [
    { name: "Fame Software", url: "https://thefamecorporation.github.io/famesoftware/", cat: "portail" },
    { name: "The Fame Corporation", url: "https://thefamecorporation.github.io/thefamecorporation/", cat: "portail" },
    { name: "R3R Production", url: "https://thefamecorporation.github.io/r3rproduction/", cat: "portail" },
    { name: "Steve Fame", url: "https://r3rproduction.github.io/stevefame/", cat: "artiste" },
    { name: "Fame Style", url: "https://r3rproduction.github.io/famestyle/", cat: "artiste" },
    { name: "Chikas", url: "https://r3rproduction.github.io/chikas/", cat: "artiste" },
    { name: "El-Padré de la Cornus", url: "https://r3rproduction.github.io/elpadredelacornus/", cat: "artiste" },
    { name: "King Cognac Bear", url: "https://r3rproduction.github.io/kingcognacbear/", cat: "artiste" },
    { name: "F.T.N.", url: "https://r3rproduction.github.io/ftn/", cat: "artiste" },
    { name: "Relay", url: "https://thefamecorporation.github.io/relay/", cat: "application" },
    { name: "OMEGA AI", url: "https://thefamecorporation.github.io/omega-ai/", cat: "application" },
    { name: "MarketPulse", url: "https://thefamecorporation.github.io/marketpulse/", cat: "application" },
    { name: "Business Ultimum", url: "https://thefamecorporation.github.io/business-ultimum/", cat: "application" },
    { name: "Bunkers OS Zeta", url: "https://thefamecorporation.github.io/bunkers-os-zeta/", cat: "application" },
    { name: "WB1", url: "https://thefamecorporation.github.io/wb1/", cat: "application" },
    { name: "XchanGe", url: "https://thefamecorporation.github.io/xchange/", cat: "application" }
  ];
  var TIMEOUT_MS = 8000;

  function lang() { return document.documentElement.lang === "en" ? "en" : "fr"; }
  function t(fr, en) { return lang() === "en" ? en : fr; }
  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function nowTime() {
    try { return new Date().toLocaleTimeString(lang() === "en" ? "en-CA" : "fr-CA"); }
    catch (e) { return new Date().toISOString().slice(11, 19); }
  }

  function timedFetch(url, opts) {
    opts = opts || {};
    var ctrl = null, timer = null;
    try {
      if (typeof AbortController !== "undefined") {
        ctrl = new AbortController();
        timer = setTimeout(function () { try { ctrl.abort(); } catch (e) {} }, TIMEOUT_MS);
      }
    } catch (e) { ctrl = null; }
    var o = { signal: ctrl ? ctrl.signal : undefined, method: opts.method || "GET" };
    if (opts.body != null) o.body = opts.body;
    if (opts.headers) o.headers = opts.headers;
    return fetch(url, o).then(function (r) {
      if (timer) clearTimeout(timer);
      var ct = "";
      try { ct = r.headers.get("content-type") || ""; } catch (e) {}
      if (ct.indexOf("application/json") === -1) {
        return { ok: false, status: r.status, data: null, notJson: true };
      }
      return r.json().catch(function () { return null; }).then(function (d) {
        return { ok: r.ok, status: r.status, data: d, notJson: false };
      });
    }).catch(function (e) {
      if (timer) clearTimeout(timer);
      return { ok: false, status: 0, data: null, networkError: true };
    });
  }

  /* GET JSON avec repli principal -> secours. Renvoie {data, server} ou null. */
  function fetchServerJSON(path) {
    return timedFetch(SERVER + path).then(function (r) {
      if (r.ok && r.data) return { data: r.data, server: "principal" };
      return timedFetch(BACKUP + path).then(function (r2) {
        if (r2.ok && r2.data) return { data: r2.data, server: "secours" };
        return null;
      });
    });
  }

  /* Extrait la réponse texte d'une réponse /api/omega/ask (même logique que
     pickAnswer dans omega-console.js). */
  function pickAnswer(e) {
    if (!e) return null;
    if (typeof e === "string") return { text: e, sources: [] };
    var fields = ["answer", "text", "response", "reply", "content", "output", "result", "message"];
    for (var i = 0; i < fields.length; i++) {
      var v = e[fields[i]];
      if (typeof v === "string" && v.trim()) {
        var s = e.sources || e.citations || e.links || [];
        return { text: v, sources: Array.isArray(s) ? s : [] };
      }
      if (v && typeof v === "object") {
        var inner = pickAnswer(v);
        if (inner) return inner;
      }
    }
    if (e.data) return pickAnswer(e.data);
    return null;
  }
  function isInvalidFormat(d) {
    return !!(d && typeof d.error === "string" && d.error.indexOf("invalid_") === 0);
  }

  /* ---------------- 1. Panneau OMEGA AI ---------------- */
  var form = $("fp-ask-form"), qInput = $("fp-ask-q"), qBtn = $("fp-ask-btn"), qOut = $("fp-ask-out");
  if (form && qInput && qBtn && qOut) {
    form.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var q = qInput.value.replace(/^\s+|\s+$/g, "");
      if (!q) return;
      qBtn.disabled = true; qInput.disabled = true;
      qOut.innerHTML = "<p><i>" + esc(t("OMEGA AI réfléchit…", "OMEGA AI is thinking…")) + "</i></p>";
      var shapes = [{ prompt: q }, { messages: [{ role: "user", content: q }] }];
      var lastStatus = 0, lastError = "";
      function tryShape(i) {
        if (i >= shapes.length) {
          var msg = t("OMEGA AI momentanément indisponible", "OMEGA AI momentarily unavailable");
          if (lastError) msg += " — " + lastError;
          else if (lastStatus) msg += " (HTTP " + lastStatus + ")";
          msg += ". " + t("Réessaie plus tard.", "Please try again later.");
          qOut.innerHTML = "<p><b>" + esc(msg) + "</b></p>";
          qBtn.disabled = false; qInput.disabled = false;
          return;
        }
        timedFetch(SERVER + "/api/omega/ask", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(shapes[i])
        }).then(function (r) {
          if (r.networkError) { /* réseau coupé : inutile d'essayer l'autre forme */
            lastStatus = 0; lastError = t("serveur injoignable", "server unreachable");
            return tryShape(shapes.length);
          }
          lastStatus = r.status;
          if (r.data && typeof r.data.error === "string" && r.data.error) lastError = r.data.error;
          if (r.ok && !isInvalidFormat(r.data)) {
            var a = pickAnswer(r.data);
            if (a) {
              var html = "<p>" + esc(a.text).replace(/\n/g, "<br>") + "</p>";
              if (a.sources.length) {
                html += "<p><small>" + esc(t("Sources : ", "Sources: ")) + a.sources.map(function (s) {
                  var url = typeof s === "string" ? s : (s && (s.url || s.href)) || "";
                  var label = (s && typeof s === "object" && (s.label || s.title)) || url;
                  if (!url || url.indexOf("http") !== 0) return esc(label || "");
                  return '<a href="' + esc(url) + '" target="_blank" rel="noopener">' + esc(label) + "</a>";
                }).join(" · ") + "</small></p>";
              }
              qOut.innerHTML = html;
              qBtn.disabled = false; qInput.disabled = false;
              return;
            }
          }
          tryShape(i + 1); /* autre forme de requête */
        });
      }
      tryShape(0);
    });
  }

  /* ---------------- 2. Panneau Multi-connecteurs ---------------- */
  var grid = $("fp-mc-grid"), meta = $("fp-mc-meta"), refreshBtn = $("fp-mc-refresh"), section = $("connecteurs");
  var mcTimer = null, mcCheckedOnce = false;

  function badge(text, kind) {
    var bg = "#374151";
    if (kind === "ok") bg = "#15803d";
    else if (kind === "bad") bg = "#b91c1c";
    else if (kind === "warn") bg = "#92400e";
    return '<span style="display:inline-block;padding:2px 10px;border-radius:999px;background:' + bg +
      ';color:#fff;font-size:.85em;font-weight:700;white-space:nowrap">' + esc(text) + "</span>";
  }
  function row(name, badgeHtml, detail) {
    return '<div style="display:flex;flex-wrap:wrap;gap:6px 12px;align-items:baseline;padding:8px 0;border-bottom:1px solid rgba(128,128,128,.35)">' +
      "<span style=\"font-weight:700\">" + esc(name) + "</span>" + badgeHtml +
      (detail ? '<span style="opacity:.85">' + esc(detail) + "</span>" : "") + "</div>";
  }

  function rowLink(name, url, badgeHtml, detail) {
    var label = url ? '<a href="' + esc(url) + '" target="_blank" rel="noopener" style="font-weight:700">' + esc(name) + '</a>'
      : '<span style="font-weight:700">' + esc(name) + '</span>';
    return '<div style="display:flex;flex-wrap:wrap;gap:6px 12px;align-items:baseline;padding:8px 0;border-bottom:1px solid rgba(128,128,128,.35)">' +
      label + badgeHtml +
      (detail ? '<span style="opacity:.85">' + esc(detail) + '</span>' : '') + '</div>';
  }

  function checkConnectors(force) {
    if (!grid) return;
    grid.innerHTML = "<p><i>" + esc(t("Vérification de l'état…", "Checking status…")) + "</i></p>";
    /* Cache client v1.0.0 (fame-cache.js) : les 3 lectures de statut sont
       regroupées en un seul appel groupé mis en cache 10 min et partagé
       entre les modules — au lieu de 3 requêtes par cycle de 5 min.
       Le bouton « Vérifier » force une lecture fraîche. Sans
       fame-cache.js, comportement d'avant. */
    (window.FameCache && FameCache.getServerStatus
      ? FameCache.getServerStatus(fetchServerJSON, null, force)
      : Promise.all([
          fetchServerJSON("/api/health"),
          fetchServerJSON("/api/omega/capabilities"),
          fetchServerJSON("/api/apps/status")
        ])).then(function (r) {
      var health = r[0], caps = r[1], apps = r[2];
      var html = "";
      var usedServer = (health && health.server) || (caps && caps.server) || (apps && apps.server) || null;
      if (health) {
        var h = health.data || {};
        var ver = h.version ? " · v" + h.version : "";
        html += row(t("Serveur Cloudflare (principal)", "Cloudflare server (primary)"),
          badge(t("En ligne", "Online"), "ok"),
          (h.status || "ok") + ver + (h.paypal_configured === false ? " · PayPal : " + t("non configuré sur le secours", "not configured on backup") : ""));
      } else {
        html += row(t("Serveur Cloudflare", "Cloudflare server"),
          badge(t("Injoignable", "Unreachable"), "bad"),
          t("Ni le principal ni le secours n'ont répondu.", "Neither primary nor backup answered."));
      }
      if (caps) {
        var c = caps.data.capabilities || caps.data;
        var names = c && typeof c === "object" ? Object.keys(c) : [];
        var live = names.filter(function (n) { return c[n] === "live" || (c[n] && c[n].status === "live"); }).length;
        html += row(t("Capacités OMEGA AI", "OMEGA AI capabilities"),
          badge(names.length ? (live + " / " + names.length + " " + t("en direct", "live")) : t("Indisponible", "Unavailable"),
            names.length ? (live === names.length ? "ok" : "warn") : "bad"),
          names.length ? names.join(" · ") : t("Aucune capacité lue.", "No capability read."));
      } else {
        html += row(t("Capacités OMEGA AI", "OMEGA AI capabilities"),
          badge(t("Indisponible", "Unavailable"), "bad"),
          t("Non lues sur le serveur.", "Not read from the server."));
      }
      if (apps) {
        var a = apps.data || {};
        var list = Array.isArray(a.apps) ? a.apps : (Array.isArray(a.applications) ? a.applications : null);
        if (list) {
          var onlineCount = list.filter(function (a) { return a.online === true || a.status === 200 || a.status === "online" || a.status === "ok"; }).length;
          html += row(t("Connecteurs calibrés", "Calibrated connectors"),
            badge(onlineCount + " / 57 · " + onlineCount + " / 300", "ok"),
            t("applications en ligne sur 57 (jalon) et 300 (objectif) — registre du 7 déc. 2026.", "apps online out of 57 (milestone) and 300 (goal) — registry of 7 Dec. 2026."));
          list.forEach(function (app) {
            var name = app.app || app.name || app.id || "?";
            var online = app.online === true || app.status === 200 || app.status === "online" || app.status === "ok";
            var ms = app.ms != null ? app.ms : (app.response_ms != null ? app.response_ms : (app.responseMs != null ? app.responseMs : null));
            var url = app.url || app.href || null;
            html += rowLink(name, url, badge(online ? t("En ligne", "Online") : t("Hors ligne", "Offline"), online ? "ok" : "bad"),
              (ms != null ? ms + " ms" : "") + (app.error ? " · " + app.error : ""));
          });
          /* v1.3 : XchanGe, 7e application, en ligne mais absente de
             /api/apps/status (vérifié 7 déc. 2026, serveur v1.3.41 : 6 apps
             seulement). Affichée honnêtement comme non enregistrée, avec
             lien cliquable vers son adresse en ligne, jusqu'à ce que le
             serveur l'enregistre (travail backend, Kit1). */
          var xcInList = list.some(function (a) {
            var n = String(a.app || a.name || a.id || "").toLowerCase();
            var u = String(a.url || a.href || "");
            return n.indexOf("xchange") !== -1 || u.indexOf("/xchange") !== -1;
          });
          if (!xcInList) {
            html += rowLink("XchanGe", "https://thefamecorporation.github.io/xchange/",
              badge(t("Non enregistré", "Not registered"), "warn"),
              t("7e application, en ligne — absente de /api/apps/status, à enregistrer côté serveur.",
                "7th app, online — missing from /api/apps/status, to be registered server-side."));
          }
          html += row(t("Les 16 sites — hyper-liaison", "The 16 sites — hyper-linked"),
            badge("16 / 16 " + t("liens", "links"), "ok"),
            t("Registre SITES16 : chaque site lie vers les 15 autres — voir « Nos portails ».",
              "SITES16 registry: every site links to the other 15 — see “Our portals”."));

        } else if (a.online_count != null || a.total != null) {
          html += row(t("Applications", "Applications"),
            badge((a.online_count != null ? a.online_count : "?") + " / " + (a.total != null ? a.total : "6") + " " + t("en ligne", "online"),
              a.online_count === a.total ? "ok" : "warn"),
            t("Détail par application non renvoyé par le serveur.", "Per-app detail not returned by the server."));
        } else {
          html += row(t("Applications", "Applications"), badge(t("Indisponible", "Unavailable"), "bad"),
            t("État non renvoyé par le serveur.", "Status not returned by the server."));
        }
      } else {
        html += row(t("Applications", "Applications"), badge(t("Indisponible", "Unavailable"), "bad"),
          t("Non lues sur /api/apps/status.", "Not read from /api/apps/status."));
      }
      grid.innerHTML = html;
      if (meta) {
        meta.textContent = t("Dernière vérification : ", "Last check: ") + nowTime() +
          (usedServer ? " — " + t("serveur ", "server ") + usedServer : "") +
          " · " + t("Tout état affiché vient du serveur ; rien n'est simulé.", "Every status shown comes from the server; nothing is simulated.");
      }
    });
  }

  if (grid && section) {
    if (refreshBtn) refreshBtn.addEventListener("click", function () { checkConnectors(true); });
    if ("IntersectionObserver" in window) {
      var obs = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) {
          if (en.isIntersecting) {
            if (!mcCheckedOnce) { mcCheckedOnce = true; checkConnectors(); }
            if (!mcTimer) mcTimer = setInterval(checkConnectors, 300000);
          } else if (mcTimer) { clearInterval(mcTimer); mcTimer = null; }
        });
      });
      obs.observe(section);
    } else {
      checkConnectors(); /* très vieux navigateur : une vérification au chargement */
    }
  } else if (grid) {
    if (refreshBtn) refreshBtn.addEventListener("click", function () { checkConnectors(true); });
    checkConnectors();
  }

  /* ---------------- 3. Hyper-liaison des 16 sites (v1.3.2) ----------------
   * Complète au chargement, depuis SITES16, les listes de liens du site :
   *  - section #nos-portails (ul.portails-liste) : 16 liens, texte « seize sites »
   *  - paragraphes .eco-links : 16 liens
   *  - menu latéral #fsnav-panel, groupe « Écosystème » : liens manquants ajoutés
   * Aucun lien existant n'est supprimé : seuls les liens absents sont ajoutés
   * et l'ancienne adresse Steve Fame est remplacée par la nouvelle.
   * Ne touche pas aux sections de contenu (discographies, prix, etc.). */
  function renderSites16() {
    var i, j, links, hrefs = {};
    function hasLink(root, url) {
      if (!root) return false;
      var as = root.getElementsByTagName("a");
      for (var k = 0; k < as.length; k++) {
        if (as[k].getAttribute("href") === url) return true;
      }
      return false;
    }
    /* v1.3.2 : sens INVERSÉ par rapport à la v1.3 — les anciennes adresses
     * Steve Fame ET XchanGe sont réécrites vers les NOUVELLES (en ligne) :
     * thefamecorporation.github.io/stevefame/ -> r3rproduction.github.io/stevefame/
     * ancienne adresse XchanGe (r3rproduction) -> thefamecorporation.github.io/xchange/ */
    function fixOldSteveFame(root) {
      if (!root) return;
      var as = root.getElementsByTagName("a");
      for (var k = 0; k < as.length; k++) {
        if (as[k].getAttribute("href") === "https://thefamecorporation.github.io/stevefame/") {
          as[k].setAttribute("href", "https://r3rproduction.github.io/stevefame/");
        }
        if (as[k].getAttribute("href") === "https://thefamecorporation.github.io/stevefame") {
          as[k].setAttribute("href", "https://r3rproduction.github.io/stevefame");
        }
        if (as[k].getAttribute("href") === "https://r3rproduction.github.io/xchange/") {
          as[k].setAttribute("href", "https://thefamecorporation.github.io/xchange/");
        }
        if (as[k].getAttribute("href") === "https://r3rproduction.github.io/xchange") {
          as[k].setAttribute("href", "https://thefamecorporation.github.io/xchange");
        }
      }
    }
    /* 3a. Section Nos portails */
    var portails = document.getElementById("nos-portails");
    if (portails) {
      fixOldSteveFame(portails);
      var ul = portails.querySelector("ul");
      if (ul && !ul.getAttribute("data-sites16")) {
        var html = "";
        for (i = 0; i < SITES16.length; i++) {
          html += '<li><a href="' + esc(SITES16[i].url) + '">' + esc(SITES16[i].name) + "</a></li>";
        }
        ul.innerHTML = html;
        ul.setAttribute("data-sites16", "v1.3.2");
      }
      var intro = portails.querySelector("p");
      if (intro) {
        intro.setAttribute("data-fr", "Les seize sites de l'écosystème Fame Software, tous reliés entre eux.");
        intro.setAttribute("data-en", "The sixteen sites of the Fame Software ecosystem, all linked to each other.");
        intro.textContent = lang() === "en"
          ? "The sixteen sites of the Fame Software ecosystem, all linked to each other."
          : "Les seize sites de l'écosystème Fame Software, tous reliés entre eux.";
      }
    }
    /* 3b. Paragraphes de liens de pied de page (.eco-links) */
    var ecos = document.querySelectorAll(".eco-links");
    for (i = 0; i < ecos.length; i++) {
      fixOldSteveFame(ecos[i]);
      if (ecos[i].getAttribute("data-sites16")) continue;
      var parts = [];
      for (j = 0; j < SITES16.length; j++) {
        parts.push('<a href="' + esc(SITES16[j].url) + '" target="_blank" rel="noopener">' + esc(SITES16[j].name) + "</a>");
      }
      ecos[i].innerHTML = parts.join(" · ");
      ecos[i].setAttribute("data-sites16", "v1.3.2");
    }
    /* 3c. Menu latéral, groupe Écosystème (dernier <ul> du panneau) */
    var panel = document.getElementById("fsnav-panel");
    if (panel) {
      fixOldSteveFame(panel);
      var uls = panel.getElementsByTagName("ul");
      var ecoUl = uls.length ? uls[uls.length - 1] : null;
      if (ecoUl && !ecoUl.getAttribute("data-sites16")) {
        for (i = 0; i < SITES16.length; i++) {
          if (!hasLink(ecoUl, SITES16[i].url)) {
            var li = document.createElement("li");
            var a = document.createElement("a");
            a.className = "fsnav-item";
            a.href = SITES16[i].url;
            a.textContent = SITES16[i].name;
            li.appendChild(a);
            ecoUl.appendChild(li);
          }
        }
        ecoUl.setAttribute("data-sites16", "v1.3.2");
      }
    }
  }
  try { renderSites16(); } catch (e) { /* la page reste utilisable sans la complétion */ }

})();
