/**
 * fame-version.js v1.0.0 — Bandeau « Dernière mise à jour » auto, 16 sites Fame
 * ---------------------------------------------------------------------------
 * But : afficher en bas de chaque page la date de la version EN LIGNE, sans
 * intervention manuelle à chaque déploiement, et ne JAMAIS afficher une date
 * vide ou inventée, ni casser la page en cas d'erreur.
 *
 * Comment la date est déterminée (priorité stricte) :
 *   1. `version.json` à côté de ce module (assets/js/version.json), s'il
 *      existe et contient une date valide. C'est la source la plus exacte :
 *      elle est écrite au moment du push (commit + horodatage git), voir
 *      generate-version-json.sh et README-version-auto.md.
 *   2. `document.lastModified` — sur GitHub Pages, l'en-tête Last-Modified
 *      renvoyé par le serveur vaut l'horodatage du DÉPLOIEMENT (vérifié en
 *      direct le 8 déc. 2026 : Last-Modified + ETag partagent le même
 *      timestamp, Cache-Control: max-age=600). C'est donc bien la date de
 *      la version en ligne, pas la date de dernière retouche du contenu.
 *   3. Aucune des deux : le bandeau affiche seulement « Version en ligne »,
 *      sans date. Aucune date n'est jamais inventée.
 *
 * Pourquoi PAS l'API GitHub (commits / pages/builds) : elle exige de
 * connaître owner/repo pour chacun des 16 sites, elle est limitée à
 * 60 requêtes/h sans authentification (partagées par IP), elle ajoute une
 * dépendance réseau + de la latence à chaque chargement, et l'endpoint
 * /pages/builds exige une authentification. Une date affichée ne doit pas
 * dépendre d'un service tiers qui peut répondre 403/429 ou être lent.
 * Pourquoi PAS une requête HEAD sur Last-Modified : document.lastModified
 * expose déjà cette même valeur, sans requête supplémentaire.
 *
 * Format affiché : « Dernière mise à jour : JJ/MM/AAAA HH:MM
 * (heure de Toronto) · Version X » — français (fr-CA), fuseau
 * America/Toronto, heure d'hiver (UTC-5) comme d'été (UTC-4) gérée par
 * Intl. La version n'est affichée que si elle est connue (version.json
 * ou configuration) ; le commit court (7 car.) l'est aussi, s'il est connu.
 *
 * Robustesse : tout est enveloppé en try/catch ; une date invalide, trop
 * ancienne (avant la fondation de The Fame Corporation, août 2017) ou trop
 * dans le futur (+1 h, tolérance d'horloge) est rejetée et on passe à la
 * source suivante. Aucun innerHTML (textContent seulement : le contenu de
 * version.json ne peut pas injecter de HTML). Aucune dépendance, aucun
 * appel réseau obligatoire : si version.json est absent, le bandeau
 * s'affiche quand même avec document.lastModified.
 *
 * Usage (1 balise, avant </body>) :
 *   <script src="assets/js/fame-version.js"></script>
 * Configuration optionnelle (avant ou sur la balise) :
 *   <script>window.FAME_VERSION = { version: "1.4.2", site: "famesoftware" };</script>
 *   <script src="assets/js/fame-version.js" data-version="1.4.2" data-site="famesoftware"></script>
 * Placement libre : si un élément #fame-version-banner existe déjà dans la
 * page, le module le remplit au lieu de créer un bandeau en bas de page.
 * API exposée (navigateur + Node) : window.FameVersion / module.exports.
 *
 * LIMITE HONNÊTE : document.lastModified date le fichier index.html tel
 * que servi, c'est-à-dire le déploiement — pas la dernière retouche de
 * chaque fichier du site. Et GitHub Pages met en cache 10 min
 * (Cache-Control: max-age=600) : après un push, la date affichée peut
 * rester l'ancienne jusqu'à 10 min (navigateur + CDN).
 */
(function (root) {
  "use strict";

  var MODULE_VERSION = "1.0.0";
  var TIME_ZONE = "America/Toronto";
  /* The Fame Corporation est fondée en août 2017 : rien avant n'est plausible. */
  var MIN_PLAUSIBLE_MS = Date.UTC(2017, 7, 1);
  /* Tolérance d'horloge : une date > 1 h dans le futur est rejetée. */
  var FUTURE_TOLERANCE_MS = 60 * 60 * 1000;
  var BANNER_ID = "fame-version-banner";
  var FETCH_TIMEOUT_MS = 3000;
  /* Champs acceptés dans version.json, par ordre de priorité. */
  var VERSION_JSON_DATE_FIELDS = ["updatedAt", "deployedAt", "buildTime", "date", "lastModified"];

  /* ------------------------------------------------------------------ */
  /* Utilitaires purs (testables en Node, sans DOM)                      */
  /* ------------------------------------------------------------------ */

  function pad2(n) {
    return (n < 10 ? "0" : "") + n;
  }

  function isValidDate(d) {
    return d instanceof Date && !isNaN(d.getTime());
  }

  /** Une date n'est plausible que si elle est dans [août 2017, maintenant + 1 h]. */
  function isPlausible(d, nowMs) {
    if (!isValidDate(d)) return false;
    var t = d.getTime();
    var now = typeof nowMs === "number" ? nowMs : Date.now();
    return t >= MIN_PLAUSIBLE_MS && t <= now + FUTURE_TOLERANCE_MS;
  }

  /**
   * Convertit une valeur quelconque en Date valide et plausible, sinon null.
   * Accepte : Date, nombre (ms depuis l'époque ; secondes si < 1e12),
   * chaîne ISO 8601, RFC 1123 (« Mon, 07 Dec 2026 04:56:51 GMT », format
   * de l'en-tête Last-Modified) ou format document.lastModified
   * (« 12/07/2026 04:56:51 » selon le navigateur).
   */
  function parseCandidate(value, nowMs) {
    var d = null;
    try {
      if (value instanceof Date) {
        d = value;
      } else if (typeof value === "number" && isFinite(value)) {
        d = new Date(value < 1e12 ? value * 1000 : value);
      } else if (typeof value === "string") {
        var s = value.replace(/^\s+|\s+$/g, "");
        if (s === "") return null;
        d = new Date(s);
      } else {
        return null;
      }
    } catch (e) {
      return null;
    }
    return isPlausible(d, nowMs) ? d : null;
  }

  /**
   * Formate une date en « JJ/MM/AAAA HH:MM » (heure de Toronto).
   * Retourne null si la date est invalide. Les parties sont extraites via
   * Intl.DateTimeFormat.formatToParts (fuseau America/Toronto) pour que
   * l'ordre JJ/MM/AAAA soit garanti quel que soit l'ordre fr-CA par défaut
   * (AAAA-MM-JJ). Repli manuel (heure locale du navigateur, approximatif)
   * si Intl est indisponible.
   */
  function formatToronto(value) {
    var d = parseCandidate(value);
    if (!d) return null;
    try {
      if (typeof Intl !== "undefined" && Intl.DateTimeFormat) {
        var fmt = new Intl.DateTimeFormat("fr-CA", {
          timeZone: TIME_ZONE,
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
          hourCycle: "h23"
        });
        var parts = {};
        var list = fmt.formatToParts ? fmt.formatToParts(d) : null;
        if (list) {
          for (var i = 0; i < list.length; i++) {
            if (list[i].type !== "literal") parts[list[i].type] = list[i].value;
          }
          /* Certains moteurs renvoient hour = "24" à minuit avec h23. */
          var hour = parts.hour === "24" ? "00" : parts.hour;
          if (parts.year && parts.month && parts.day && hour && parts.minute) {
            return parts.day + "/" + parts.month + "/" + parts.year + " " + hour + ":" + parts.minute;
          }
        }
      }
    } catch (e) {
      /* Repli ci-dessous. */
    }
    return pad2(d.getDate()) + "/" + pad2(d.getMonth() + 1) + "/" + d.getFullYear() +
      " " + pad2(d.getHours()) + ":" + pad2(d.getMinutes());
  }

  /**
   * Choisit la date de version : version.json d'abord, puis lastModified.
   * opts = { versionJson: object|null, lastModified: string|Date|null, nowMs?: number }
   * Retourne { date: Date|null, source: "version.json" | "lastModified" | "none" }.
   */
  function pickVersionDate(opts) {
    opts = opts || {};
    var nowMs = opts.nowMs;
    var json = opts.versionJson;
    if (json && typeof json === "object") {
      for (var i = 0; i < VERSION_JSON_DATE_FIELDS.length; i++) {
        var d = parseCandidate(json[VERSION_JSON_DATE_FIELDS[i]], nowMs);
        if (d) return { date: d, source: "version.json" };
      }
    }
    var fallback = parseCandidate(opts.lastModified, nowMs);
    if (fallback) return { date: fallback, source: "lastModified" };
    return { date: null, source: "none" };
  }

  /** Version / commit affichés : version.json d'abord, puis la config. */
  function resolveVersion(versionJson, config) {
    config = config || {};
    var version = null;
    var commit = null;
    if (versionJson && typeof versionJson === "object") {
      if (typeof versionJson.version === "string" && versionJson.version !== "") version = versionJson.version;
      if (typeof versionJson.commit === "string" && versionJson.commit !== "") commit = versionJson.commit.slice(0, 7);
    }
    if (!version && typeof config.version === "string" && config.version !== "") version = config.version;
    if (!commit && typeof config.commit === "string" && config.commit !== "") commit = config.commit.slice(0, 7);
    return { version: version, commit: commit };
  }

  /**
   * Texte du bandeau. Sans date : exactement « Version en ligne »,
   * sans date inventée et sans numéro de version inventé.
   */
  function buildBannerText(date, version, commit) {
    var formatted = formatToronto(date);
    if (!formatted) return "Version en ligne";
    var text = "Dernière mise à jour : " + formatted + " (heure de Toronto)";
    if (version) text += " · Version " + version;
    if (commit) text += " · " + commit;
    return text;
  }

  /* ------------------------------------------------------------------ */
  /* DOM : création / mise à jour du bandeau (ne lève jamais)            */
  /* ------------------------------------------------------------------ */

  var BANNER_STYLE =
    "display:block;text-align:center;font-size:12px;line-height:1.6;" +
    "color:#9aa3b2;background:#0a0e1a;border-top:1px solid #e10600;" +
    "padding:10px 12px;margin:0;font-family:inherit;";

  /**
   * Crée ou met à jour le bandeau. doc = document (injectable pour tests).
   * data = { date, version, commit }. Retourne l'élément, ou null.
   * Si #fame-version-banner existe déjà, il est rempli (placement libre) ;
   * sinon un <p> est ajouté en bas de <body>. Les placeholders
   * [data-fame-updated] / [data-fame-version] sont remplis aussi, s'il y en a.
   */
  function render(doc, data) {
    try {
      if (!doc || typeof doc.createElement !== "function") return null;
      var text = buildBannerText(data && data.date, data && data.version, data && data.commit);
      var el = null;
      if (typeof doc.getElementById === "function") el = doc.getElementById(BANNER_ID);
      if (!el) {
        el = doc.createElement("p");
        el.id = BANNER_ID;
        try { el.setAttribute("role", "contentinfo"); } catch (e) {}
        try { el.setAttribute("aria-label", "Version en ligne"); } catch (e) {}
        el.style.cssText = BANNER_STYLE;
        var body = doc.body;
        if (body && typeof body.appendChild === "function") body.appendChild(el);
        else if (typeof doc.appendChild === "function") doc.appendChild(el);
        else return null;
      }
      el.textContent = text; /* textContent, jamais innerHTML. */
      if (typeof doc.querySelectorAll === "function") {
        var formatted = formatToronto(data && data.date);
        var updated = doc.querySelectorAll("[data-fame-updated]");
        for (var i = 0; i < updated.length; i++) updated[i].textContent = formatted || "";
        var versioned = doc.querySelectorAll("[data-fame-version]");
        for (var j = 0; j < versioned.length; j++) versioned[j].textContent = (data && data.version) || "";
      }
      return el;
    } catch (e) {
      return null;
    }
  }

  /* ------------------------------------------------------------------ */
  /* Initialisation navigateur                                           */
  /* ------------------------------------------------------------------ */

  function readConfig(doc) {
    var config = {};
    try {
      if (root.FAME_VERSION && typeof root.FAME_VERSION === "object") {
        var c = root.FAME_VERSION;
        if (typeof c.version === "string") config.version = c.version;
        if (typeof c.commit === "string") config.commit = c.commit;
        if (typeof c.site === "string") config.site = c.site;
        if (typeof c.versionFile === "string") config.versionFile = c.versionFile;
      }
      var script = null;
      if (doc) {
        if (doc.currentScript) script = doc.currentScript;
        else if (typeof doc.querySelector === "function") script = doc.querySelector("script[src*='fame-version.js']");
      }
      if (script) {
        if (script.getAttribute) {
          var dv = script.getAttribute("data-version");
          var ds = script.getAttribute("data-site");
          var df = script.getAttribute("data-version-file");
          if (dv && !config.version) config.version = dv;
          if (ds && !config.site) config.site = ds;
          if (df && !config.versionFile) config.versionFile = df;
        }
        if (script.src && !config.versionFile) config._scriptSrc = script.src;
      }
    } catch (e) {}
    return config;
  }

  /** URL de version.json : config, sinon à côté de ce script, sinon assets/js/version.json. */
  function versionJsonUrl(config) {
    if (config.versionFile) return config.versionFile;
    if (config._scriptSrc) {
      var src = config._scriptSrc.split("?")[0].split("#")[0];
      var slash = src.lastIndexOf("/");
      if (slash >= 0) return src.slice(0, slash + 1) + "version.json";
    }
    return "assets/js/version.json";
  }

  function fetchVersionJson(url) {
    if (typeof fetch !== "function") return Promise.resolve(null);
    var controller = null;
    var timeoutId = null;
    try {
      if (typeof AbortController !== "undefined") {
        controller = new AbortController();
        timeoutId = setTimeout(function () { try { controller.abort(); } catch (e) {} }, FETCH_TIMEOUT_MS);
      }
    } catch (e) {}
    var options = { cache: "no-store" };
    if (controller) options.signal = controller.signal;
    return fetch(url, options).then(function (res) {
      if (timeoutId) clearTimeout(timeoutId);
      if (!res || !res.ok) return null;
      return res.json();
    }).then(function (json) {
      return (json && typeof json === "object") ? json : null;
    }).catch(function () {
      if (timeoutId) clearTimeout(timeoutId);
      return null;
    });
  }

  function init() {
    try {
      if (root.__fameVersionInit) return;
      root.__fameVersionInit = true;
      var doc = root.document;
      if (!doc) return;
      var config = readConfig(doc);
      var lastModified = null;
      try { lastModified = doc.lastModified || null; } catch (e) {}

      /* 1er affichage immédiat avec document.lastModified (aucune attente réseau). */
      var first = pickVersionDate({ versionJson: null, lastModified: lastModified });
      var firstVersion = resolveVersion(null, config);
      render(doc, { date: first.date, version: firstVersion.version, commit: firstVersion.commit });

      /* 2e passe : version.json (prioritaire) si fetch disponible ; sinon on garde l'affichage. */
      if (typeof fetch === "function") {
        fetchVersionJson(versionJsonUrl(config)).then(function (json) {
          if (!json) return;
          var picked = pickVersionDate({ versionJson: json, lastModified: lastModified });
          var resolved = resolveVersion(json, config);
          render(doc, { date: picked.date, version: resolved.version, commit: resolved.commit });
        }).catch(function () { /* on garde l'affichage lastModified : jamais de casse. */ });
      }
    } catch (e) {
      /* Le bandeau ne doit jamais casser la page. */
    }
  }

  var api = {
    VERSION: MODULE_VERSION,
    TIME_ZONE: TIME_ZONE,
    formatToronto: formatToronto,
    parseCandidate: parseCandidate,
    isPlausible: isPlausible,
    pickVersionDate: pickVersionDate,
    resolveVersion: resolveVersion,
    buildBannerText: buildBannerText,
    render: render,
    init: init
  };

  root.FameVersion = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;

  /* Auto-démarrage navigateur uniquement (pas en Node : pas de document). */
  try {
    if (typeof document !== "undefined" && document) {
      if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", init);
      } else {
        init();
      }
    }
  } catch (e) {}
})(typeof globalThis !== "undefined" ? globalThis : this);
