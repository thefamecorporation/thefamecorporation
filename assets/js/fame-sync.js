/**
 * fame-sync.js v1.0.0 — Auto-mise à jour des 9 portails depuis les 16 sites
 * ---------------------------------------------------------------------------
 * But : que chaque portail affiche les informations À JOUR des 16 sites sans
 * qu'on ait à retoucher ses 9 pages à chaque changement. Une modification
 * faite sur UN site (prix, photo de profil, sortie, lien, date) apparaît
 * sur les 9 portails au prochain chargement — sans intervention manuelle.
 *
 * Comment ça marche (3 couches, aucune dépendance serveur) :
 *   1. Chaque site publie `site-data.json` à côté de ses pages (sa source
 *      propre : nom, adresse, photo de profil, prix, sorties, compteurs,
 *      liens officiels, date de mise à jour). C'est LE fichier à modifier
 *      quand une donnée change — voir generate-site-data.py.
 *   2. Ce module (fame-sync.js) lit les 16 `site-data.json` en direct
 *      (fetch cross-origin ; GitHub Pages renvoie
 *      `Access-Control-Allow-Origin: *`, vérifié le 8 déc. 2026, et la
 *      CSP de chaque portail autorise les deux origines github.io).
 *   3. Il met à jour le DOM du portail : listes « Nos portails »,
 *      cartes artistes, photos de profil, prix, compteurs, dates.
 *
 * Règles (celles de Steve, appliquées par le code) :
 *   - La page s'affiche D'ABORD avec son contenu statique embarqué
 *     (repli) : si la synchro échoue (hors-ligne, 404, timeout 3 s),
 *     rien ne disparaît, rien ne casse — le contenu d'origine reste.
 *   - Une donnée ABSENTE à la source vide la zone liée (section vide,
 *     jamais de texte inventé) — mais seulement quand la lecture a
 *     RÉUSSI ; en cas d'échec de lecture, on garde l'ancien affichage.
 *   - Aucune date inventée : `updatedAt` vient du site-data.json, sinon
 *     la zone de date reste vide. Aucun innerHTML avec des données
 *     distantes : createElement + textContent seulement.
 *   - Tout est en try/catch : une donnée corrompue n'empêche jamais les
 *     15 autres sites de se synchroniser.
 *
 * Liaisons DOM (à poser dans chaque portail, sans toucher à son design) :
 *   <ul data-sync-list="sites"> …liste « Nos portails » (repli statique)…
 *   <div data-sync-artist="stevefame"> …carte artiste (photo, nom, sortie)…
 *   <img data-sync-photo="chikas"> …photo de profil d'un artiste…
 *   <span data-sync="stevefame.counts.songs">504</span> …compteur…
 *   <ul data-sync-prices="r3rproduction"> …grille de prix (rebuilt)…
 *   <p id="fame-sync-status"></p> …ligne d'état (optionnelle)…
 *   <script src="assets/js/fame-sync.js" defer></script> (avant </body>)
 *
 * Registre SITES16 : adresses seulement (comme fame-panels.js). Les
 * DONNÉES vivent dans les site-data.json — c'est elles qui se mettent
 * à jour toutes seules. Si une adresse change, on met à jour ce registre
 * et on repousse fame-sync.js sur les 9 portails (comme pour fame-panels).
 *
 * Limites honnêtes :
 *   - GitHub Pages met en cache 10 min : après un push, un portail peut
 *     afficher l'ancienne donnée jusqu'à 10 min (navigateur + CDN).
 *   - La synchro lit les données au CHARGEMENT de la page : un visiteur
 *     qui laisse la page ouverte ne voit pas les changements en direct.
 *   - Les compteurs de visiteurs restent locaux (fame-visitors.js) :
 *     ce module ne synchronise que les données éditoriales.
 */
(function (root) {
  "use strict";

  var MODULE_VERSION = "1.0.0";
  var TIME_ZONE = "America/Toronto";
  var MIN_PLAUSIBLE_MS = Date.UTC(2017, 7, 1); /* Fondation : août 2017 */
  var FUTURE_TOLERANCE_MS = 60 * 60 * 1000;
  var FETCH_TIMEOUT_MS = 3000;
  var GH_TFC = "https://thefamecorporation.github.io/";
  var GH_R3R = "https://r3rproduction.github.io/";

  /* Registre des 16 sites : adresses + emplacement de leur site-data.json.
     `data` = chemin du site-data.json RELATIF à l'adresse du site. */
  var SITES16 = [
    { id: "famesoftware",      name: "Fame Software",        cat: "portail",     url: GH_TFC + "famesoftware/",      data: "assets/js/site-data.json" },
    { id: "thefamecorporation",name: "The Fame Corporation", cat: "portail",     url: GH_TFC + "thefamecorporation/",data: "assets/js/site-data.json" },
    { id: "r3rproduction",     name: "R3R Production",       cat: "portail",     url: GH_TFC + "r3rproduction/",     data: "assets/js/site-data.json" },
    { id: "stevefame",         name: "Steve Fame",           cat: "artiste",     url: GH_R3R + "stevefame/",         data: "assets/site-data.json" },
    { id: "famestyle",         name: "Fame Style",           cat: "artiste",     url: GH_R3R + "famestyle/",         data: "assets/js/site-data.json" },
    { id: "chikas",            name: "Chikas",               cat: "artiste",     url: GH_R3R + "chikas/",            data: "assets/site-data.json" },
    { id: "elpadredelacornus", name: "El-Padré de la Cornus",cat: "artiste",     url: GH_R3R + "elpadredelacornus/",   data: "assets/js/site-data.json" },
    { id: "kingcognacbear",    name: "King Cognac Bear",     cat: "artiste",     url: GH_R3R + "kingcognacbear/",     data: "assets/js/site-data.json" },
    { id: "ftn",               name: "F.T.N.",               cat: "artiste",     url: GH_R3R + "ftn/",               data: "assets/site-data.json" },
    { id: "relay",             name: "Relay",                cat: "application", url: GH_TFC + "relay/",             data: "assets/js/site-data.json" },
    { id: "omega-ai",          name: "OMEGA AI",             cat: "application", url: GH_TFC + "omega-ai/",          data: "assets/js/site-data.json" },
    { id: "marketpulse",       name: "MarketPulse",          cat: "application", url: GH_TFC + "marketpulse/",       data: "assets/js/site-data.json" },
    { id: "business-ultimum",  name: "Business Ultimum",     cat: "application", url: GH_TFC + "business-ultimum/",  data: "assets/js/site-data.json" },
    { id: "bunkers-os-zeta",   name: "Bunkers OS Zeta",      cat: "application", url: GH_TFC + "bunkers-os-zeta/",   data: "assets/js/site-data.json" },
    { id: "wb1",               name: "WB1",                  cat: "application", url: GH_TFC + "wb1/",               data: "assets/js/site-data.json" },
    /* XchanGe : adresse EN LIGNE = r3rproduction.github.io/xchange/ ;
       la nouvelle adresse thefamecorporation.github.io/xchange/ est en 404
       (Pages non activé) tant que le switch n'est pas terminé. */
    { id: "xchange",           name: "XchanGe",              cat: "application", url: GH_R3R + "xchange/",           data: "assets/js/site-data.json" }
  ];

  /* ------------------------------------------------------------------ */
  /* Utilitaires purs (testables en Node, sans DOM)                      */
  /* ------------------------------------------------------------------ */

  function pad2(n) { return (n < 10 ? "0" : "") + n; }

  function isValidDate(d) { return d instanceof Date && !isNaN(d.getTime()); }

  function isPlausible(d, nowMs) {
    if (!isValidDate(d)) return false;
    var t = d.getTime();
    var now = typeof nowMs === "number" ? nowMs : Date.now();
    return t >= MIN_PLAUSIBLE_MS && t <= now + FUTURE_TOLERANCE_MS;
  }

  function parseCandidate(value, nowMs) {
    var d = null;
    try {
      if (value instanceof Date) d = value;
      else if (typeof value === "number" && isFinite(value)) d = new Date(value < 1e12 ? value * 1000 : value);
      else if (typeof value === "string") {
        var s = value.replace(/^\s+|\s+$/g, "");
        if (s === "") return null;
        d = new Date(s);
      } else return null;
    } catch (e) { return null; }
    return isPlausible(d, nowMs) ? d : null;
  }

  /** « 08/12/2026 03:01 » — fr-CA, fuseau America/Toronto. */
  function formatToronto(value, nowMs) {
    var d = parseCandidate(value, nowMs);
    if (!d) return "";
    try {
      var parts = new Intl.DateTimeFormat("fr-CA", {
        timeZone: TIME_ZONE, year: "numeric", month: "2-digit",
        day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false
      }).formatToParts(d);
      var get = function (t) {
        for (var i = 0; i < parts.length; i++) if (parts[i].type === t) return parts[i].value;
        return "";
      };
      var h = get("hour");
      if (h === "24") h = "00"; /* minuit : certains moteurs rendent 24:00 */
      return get("day") + "/" + get("month") + "/" + get("year") + " " + pad2(parseInt(h, 10)) + ":" + get("minute");
    } catch (e) { return ""; }
  }

  /** Valide un site-data.json : objet avec id, name et url (chaînes non vides).
      Retourne l'objet nettoyé (copie) ou null. Les champs inconnus sont gardés
      tels quels ; les champs vides restent vides (jamais remplis ici). */
  function validateSiteData(raw) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    if (typeof raw.id !== "string" || raw.id.replace(/^\s+|\s+$/g, "") === "") return null;
    if (typeof raw.name !== "string" || raw.name.replace(/^\s+|\s+$/g, "") === "") return null;
    if (typeof raw.url !== "string" || raw.url.replace(/^\s+|\s+$/g, "") === "") return null;
    var out = {};
    var k;
    for (k in raw) { if (Object.prototype.hasOwnProperty.call(raw, k)) out[k] = raw[k]; }
    /* updatedAt implausible -> on l'efface (pas de date inventée, pas de
       date impossible affichée). */
    if (out.updatedAt !== undefined && out.updatedAt !== null && out.updatedAt !== "") {
      if (!parseCandidate(out.updatedAt)) delete out.updatedAt;
    }
    return out;
  }

  /** Lit un champ pointé « a.b.c » dans un objet. Retourne undefined si absent. */
  function pickField(obj, path) {
    if (!obj || typeof path !== "string") return undefined;
    var parts = path.split(".");
    var cur = obj;
    for (var i = 0; i < parts.length; i++) {
      if (!cur || typeof cur !== "object") return undefined;
      cur = cur[parts[i]];
    }
    return cur;
  }

  /** Valeur affichable d'un champ : chaîne/number/bool -> texte ; tableau
      d'objets {label, price} -> « label — price » joint ; sinon "".
      Retourne { text: string, empty: boolean }. */
  function fieldToText(value) {
    if (value === undefined || value === null) return { text: "", empty: true };
    if (typeof value === "string") {
      var s = value.replace(/^\s+|\s+$/g, "");
      return { text: s, empty: s === "" };
    }
    if (typeof value === "number" || typeof value === "boolean") {
      return { text: String(value), empty: false };
    }
    if (Array.isArray(value)) {
      var bits = [];
      for (var i = 0; i < value.length; i++) {
        var v = value[i];
        if (typeof v === "string" && v.replace(/^\s+|\s+$/g, "") !== "") bits.push(v);
        else if (v && typeof v === "object") {
          var label = typeof v.label === "string" ? v.label : (typeof v.title === "string" ? v.title : "");
          var extra = typeof v.price === "string" ? v.price : (typeof v.date === "string" ? v.date : "");
          var bit = (label + (extra ? " — " + extra : "")).replace(/^\s+|\s+$/g, "");
          if (bit !== "" && bit !== "—") bits.push(bit);
        }
      }
      return { text: bits.join(", "), empty: bits.length === 0 };
    }
    return { text: "", empty: true };
  }

  /** Fusionne les données lues (fraîches) par-dessus le registre statique :
      l'adresse et le nom viennent du site-data.json quand ils sont valides,
      sinon du registre. Retourne la liste des 16 sites, chacun avec
      `ok` (donnée lue ou non) et `data` (objet validé ou null). */
  function mergeSiteData(registry, fetchedById) {
    var out = [];
    for (var i = 0; i < registry.length; i++) {
      var reg = registry[i];
      var data = fetchedById && fetchedById[reg.id] ? validateSiteData(fetchedById[reg.id]) : null;
      out.push({
        id: reg.id,
        name: (data && data.name) || reg.name,
        url: (data && data.url) || reg.url,
        cat: reg.cat,
        ok: !!data,
        data: data
      });
    }
    return out;
  }

  /** Texte d'état de la synchro, fr-CA. */
  function buildStatusText(okCount, total, whenMs) {
    var when = formatToronto(new Date(whenMs).toISOString());
    if (okCount === 0) {
      return "Synchronisation indisponible — les informations affichées sont celles de la page.";
    }
    if (okCount === total) {
      return "Données synchronisées le " + when + " (heure de Toronto) — " + total + "/" + total + " sites à jour.";
    }
    return "Données synchronisées le " + when + " (heure de Toronto) — " + okCount + "/" + total + " sites à jour, les autres affichent leurs informations de la page.";
  }

  /* ------------------------------------------------------------------ */
  /* Lecture réseau (fetch injectable pour les tests)                     */
  /* ------------------------------------------------------------------ */

  function fetchWithTimeout(fetchFn, url, timeoutMs) {
    var ctrl = null;
    var timer = null;
    var options = { cache: "default" };
    try {
      if (typeof AbortController !== "undefined") {
        ctrl = new AbortController();
        options.signal = ctrl.signal;
        timer = setTimeout(function () { try { ctrl.abort(); } catch (e) {} }, timeoutMs);
      }
    } catch (e) { ctrl = null; }
    var p = fetchFn(url, options).then(function (res) {
      if (!res || res.ok === false) throw new Error("HTTP " + (res && res.status));
      return res.json();
    });
    if (timer) {
      p = p.then(function (v) { clearTimeout(timer); return v; },
        function (e) { clearTimeout(timer); throw e; });
    }
    return p;
  }

  /** Lit les 16 site-data.json. Retourne { byId, okCount }.
      Un site en échec ne bloque jamais les autres. */
  function fetchAllSiteData(fetchFn, timeoutMs) {
    var jobs = SITES16.map(function (site) {
      var url = site.url + site.data;
      return fetchWithTimeout(fetchFn, url, timeoutMs || FETCH_TIMEOUT_MS)
        .then(function (json) { return { id: site.id, data: json }; })
        .catch(function () { return { id: site.id, data: null }; });
    });
    var all = (typeof Promise !== "undefined" && Promise.all) ? Promise.all(jobs) : null;
    if (!all) return { then: function () {} };
    return all.then(function (results) {
      var byId = {};
      var ok = 0;
      for (var i = 0; i < results.length; i++) {
        if (results[i].data) { byId[results[i].id] = results[i].data; ok += 1; }
      }
      return { byId: byId, okCount: ok };
    });
  }

  /* ------------------------------------------------------------------ */
  /* Rendu DOM (document injectable pour les tests)                       */
  /* ------------------------------------------------------------------ */

  function setText(el, text) {
    try { el.textContent = text; } catch (e) {}
  }

  function clearChildren(el) {
    try { while (el.firstChild) el.removeChild(el.firstChild); } catch (e) {}
  }

  /** Reconstruit une liste « Nos portails » depuis les données fusionnées.
      Chaque ligne : nom (lien) + date de mise à jour du site (si connue).
      - Conteneur <ul>/<ol> : liste reconstruite entièrement.
      - Autre conteneur (barre de portails, grille de cartes) : les liens
        existants sont mis à jour sur place (href + texte quand le texte
        est le nom du site) — le design n'est pas touché.
      Si la liste n'a AUCUNE donnée fraîche, on ne touche à rien (repli). */
  function slugFromHref(href) {
    if (typeof href !== "string") return "";
    var h = href.replace(/^\s+|\s+$/g, "");
    var m = h.match(/github\.io\/([^/?#]+)/);
    if (m) return m[1];
    var parts = h.split("/").filter(function (p) { return p !== "" && p !== "." && p !== ".."; });
    return parts.length ? parts[parts.length - 1] : "";
  }

  function renderSiteList(doc, merged) {
    var lists = doc.querySelectorAll ? doc.querySelectorAll('[data-sync-list="sites"]') : [];
    var fresh = [];
    for (var i = 0; i < merged.length; i++) if (merged[i].ok) fresh.push(merged[i]);
    if (fresh.length === 0) return 0;
    var bySlug = {};
    var byName = {};
    for (var k = 0; k < merged.length; k++) {
      bySlug[merged[k].id] = merged[k];
      byName[merged[k].name] = merged[k];
    }
    for (var l = 0; l < lists.length; l++) {
      var ul = lists[l];
      var tag = (ul.tagName || "").toUpperCase();
      if (tag === "UL" || tag === "OL") {
        clearChildren(ul);
        for (var j = 0; j < merged.length; j++) {
          var site = merged[j];
          var li = doc.createElement("li");
          var a = doc.createElement("a");
          a.setAttribute("href", site.url);
          setText(a, site.name);
          li.appendChild(a);
          var when = site.data && site.data.updatedAt ? formatToronto(site.data.updatedAt) : "";
          if (when) {
            var span = doc.createElement("span");
            span.setAttribute("class", "sync-date");
            setText(span, " — mis à jour le " + when);
            li.appendChild(span);
          }
          ul.appendChild(li);
        }
      } else {
        /* Mise à jour sur place des liens existants. */
        var links = ul.querySelectorAll ? ul.querySelectorAll("a") : [];
        for (var n = 0; n < links.length; n++) {
          var link = links[n];
          var site2 = bySlug[slugFromHref(link.getAttribute("href") || "")];
          if (!site2) {
            var txt = (link.textContent || "").replace(/^\s+|\s+$/g, "");
            site2 = byName[txt];
          }
          if (!site2) continue;
          try { link.setAttribute("href", site2.url); } catch (e) {}
          var cur = (link.textContent || "").replace(/^\s+|\s+$/g, "");
          if (byName[cur]) setText(link, site2.name);
        }
      }
    }
    return lists.length;
  }

  /** Reconstruit une grille de prix [data-sync-prices="siteId"] depuis
      les prix du site-data.json. Ne touche à rien si la lecture a échoué. */
  function renderPrices(doc, merged) {
    var byId = {};
    for (var i = 0; i < merged.length; i++) byId[merged[i].id] = merged[i];
    var grids = doc.querySelectorAll ? doc.querySelectorAll("[data-sync-prices]") : [];
    var updated = 0;
    for (var g = 0; g < grids.length; g++) {
      var grid = grids[g];
      var site = byId[grid.getAttribute("data-sync-prices") || ""];
      if (!site || !site.ok) continue;
      var prices = (site.data && Array.isArray(site.data.prices)) ? site.data.prices : [];
      if (prices.length === 0) { clearChildren(grid); updated += 1; continue; }
      clearChildren(grid);
      for (var j = 0; j < prices.length; j++) {
        var li = doc.createElement("li");
        var label = doc.createElement("span");
        setText(label, prices[j].label || "");
        li.appendChild(label);
        var sep = doc.createElement("span");
        setText(sep, " — ");
        li.appendChild(sep);
        var strong = doc.createElement("strong");
        setText(strong, prices[j].price || "");
        li.appendChild(strong);
        grid.appendChild(li);
      }
      updated += 1;
    }
    return updated;
  }

  /** Met à jour les champs [data-sync="siteId.champ"] et les photos
      [data-sync-photo="siteId"]. Ne touche à un champ que si la lecture
      du site a RÉUSSI : champ absent/vide à la source -> zone vidée
      (règle de Steve) ; lecture en échec -> on garde l'affichage. */
  function renderFields(doc, merged) {
    var byId = {};
    for (var i = 0; i < merged.length; i++) byId[merged[i].id] = merged[i];
    var updated = 0;
    var els = doc.querySelectorAll ? doc.querySelectorAll("[data-sync]") : [];
    for (var e = 0; e < els.length; e++) {
      var el = els[e];
      var spec = el.getAttribute("data-sync") || "";
      var dot = spec.indexOf(".");
      if (dot <= 0) continue;
      var site = byId[spec.slice(0, dot)];
      if (!site || !site.ok) continue; /* échec de lecture : on garde */
      var value = pickField(site.data, spec.slice(dot + 1));
      var t = fieldToText(value);
      setText(el, t.text);
      updated += 1;
    }
    var imgs = doc.querySelectorAll ? doc.querySelectorAll("[data-sync-photo]") : [];
    for (var p = 0; p < imgs.length; p++) {
      var img = imgs[p];
      var site2 = byId[img.getAttribute("data-sync-photo") || ""];
      if (!site2 || !site2.ok) continue;
      var photo = site2.data && typeof site2.data.profilePhoto === "string"
        ? site2.data.profilePhoto.replace(/^\s+|\s+$/g, "") : "";
      if (photo) { try { img.setAttribute("src", photo); } catch (err) {} updated += 1; }
      else { try { img.removeAttribute("src"); } catch (err2) {} updated += 1; }
    }
    return updated;
  }

  /** Cartes artistes [data-sync-artist="siteId"] : photo + nom + sortie +
      lien du portail, depuis le site-data.json de l'artiste. */
  function renderArtistCards(doc, merged) {
    var byId = {};
    for (var i = 0; i < merged.length; i++) byId[merged[i].id] = merged[i];
    var cards = doc.querySelectorAll ? doc.querySelectorAll("[data-sync-artist]") : [];
    var updated = 0;
    for (var c = 0; c < cards.length; c++) {
      var card = cards[c];
      var site = byId[card.getAttribute("data-sync-artist") || ""];
      if (!site || !site.ok) continue;
      var d = site.data;
      var img = card.querySelector ? card.querySelector("img") : null;
      if (img && typeof d.profilePhoto === "string" && d.profilePhoto.replace(/^\s+|\s+$/g, "") !== "") {
        try { img.setAttribute("src", d.profilePhoto); img.setAttribute("alt", site.name + " — photo de profil"); } catch (e) {}
      }
      var nameEl = card.querySelector ? card.querySelector("[data-sync-artist-name]") : null;
      if (nameEl) setText(nameEl, site.name);
      var relEl = card.querySelector ? card.querySelector("[data-sync-artist-release]") : null;
      if (relEl) {
        var rel = (d.releases && d.releases[0]) ? fieldToText(d.releases[0]).text : "";
        setText(relEl, rel);
      }
      var linkEl = card.querySelector ? card.querySelector("[data-sync-artist-link]") : null;
      if (linkEl) { try { linkEl.setAttribute("href", site.url); } catch (e2) {} }
      /* Tous les liens de la carte qui pointent vers le portail de
         l'artiste (ancien ou nouveau) sont repointés vers l'adresse live. */
      var cardLinks = card.querySelectorAll ? card.querySelectorAll("a") : [];
      for (var a = 0; a < cardLinks.length; a++) {
        var href = cardLinks[a].getAttribute("href") || "";
        if (slugFromHref(href) === site.id) {
          try { cardLinks[a].setAttribute("href", site.url); } catch (e3) {}
        }
      }
      updated += 1;
    }
    return updated;
  }

  function renderStatus(doc, okCount, total) {
    var els = doc.querySelectorAll ? doc.querySelectorAll("[data-sync-status]") : [];
    for (var i = 0; i < els.length; i++) setText(els[i], buildStatusText(okCount, total, Date.now()));
    return els.length;
  }

  /** Point d'entrée : lit les 16 sources puis met à jour la page.
      `opts` : { document, fetch, timeoutMs } — injectables (tests). */
  function init(opts) {
    opts = opts || {};
    var doc = opts.document || (typeof document !== "undefined" ? document : null);
    var fetchFn = opts.fetch || (typeof fetch !== "undefined" ? fetch : null);
    if (!doc || !fetchFn) return null;
    return fetchAllSiteData(fetchFn, opts.timeoutMs || FETCH_TIMEOUT_MS).then(function (res) {
      var merged = mergeSiteData(SITES16, res.byId);
      renderSiteList(doc, merged);
      renderFields(doc, merged);
      renderArtistCards(doc, merged);
      renderPrices(doc, merged);
      renderStatus(doc, res.okCount, SITES16.length);
      return { okCount: res.okCount, total: SITES16.length, merged: merged };
    }).catch(function () { return { okCount: 0, total: SITES16.length, merged: [] }; });
  }

  var api = {
    VERSION: MODULE_VERSION, TIME_ZONE: TIME_ZONE, SITES16: SITES16,
    formatToronto: formatToronto, parseCandidate: parseCandidate,
    validateSiteData: validateSiteData, pickField: pickField,
    fieldToText: fieldToText, mergeSiteData: mergeSiteData,
    buildStatusText: buildStatusText, fetchAllSiteData: fetchAllSiteData,
    renderSiteList: renderSiteList, renderFields: renderFields,
    renderArtistCards: renderArtistCards, renderPrices: renderPrices,
    slugFromHref: slugFromHref, renderStatus: renderStatus,
    init: init
  };

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.FameSync = api;
  if (typeof document !== "undefined") {
    try {
      if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", function () { init(); });
      } else { init(); }
    } catch (e) {}
  }
})(typeof window !== "undefined" ? window : (typeof global !== "undefined" ? global : this));
