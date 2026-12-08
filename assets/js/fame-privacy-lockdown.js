/* fame-privacy-lockdown.js — Verrouillage vie privée, portails vitrines v1.0.0 (2026-12-08).
 * Ordre de Steve (2026-12-08) : le blocage d'accès aux informations personnelles
 * et le chiffrement ultra s'appliquent aux 16 sites, pas seulement aux 7 applications.
 * Ce module couvre UN portail vitrine — Fame Software, The Fame Corporation ou
 * R3R Production — portail gratuit, sans boîte de connexion, sans compte utilisateur.
 * Même module que les 7 applications, adapté aux portails sans compte : ici il n'y
 * a AUCUN compte connecté, donc AUCUNE donnée personnelle n'est jamais lisible,
 * pour personne — pas même le compte créateur de Steve.
 *
 * RÈGLE DE PORTÉE — écrite noir sur blanc :
 * - BLOQUÉ : aucune collecte, aucun affichage, aucune exportation de données
 *   personnelles (courriel, mot de passe, téléphone, localisation, messages)
 *   sur ces portails ; aucun accès administrateur ni créateur à des données
 *   personnelles, même le compte créateur de Steve. Il n'y a pas de compte
 *   sur un portail vitrine : rien n'est « à moi », donc rien de personnel
 *   n'est visible.
 * - CHIFFREMENT : toute donnée compilée locale (compteurs de visiteurs
 *   anonymes, file d'envoi, identifiant anonyme) est chiffrée — AES-256-GCM,
 *   rien en clair ; aucune donnée personnelle n'est compilée.
 * - RESTE VISIBLE : contenu public du portail (présentation, artistes, liens
 *   publics, adresse publique du siège, courriel public de soutien).
 * - RESTE POSSIBLE : statistiques agrégées anonymes, sans identification
 *   (totaux de pages vues / visiteurs uniques par jour, déchiffrés en
 *   mémoire seulement, jamais réécrits en clair).
 *
 * - Garde anti-collecte : toute soumission de formulaire contenant un champ
 *   personnel (courriel, mot de passe, téléphone, localisation) ou une
 *   valeur qui ressemble à une donnée personnelle (adresse courriel,
 *   numéro de téléphone) est bloquée avant tout envoi, le champ est vidé,
 *   la tentative est journalisée. Cela couvre les formulaires d'inscription
 *   bêta par courriel présents sur Fame Software : leur envoi (mailto avec
 *   le courriel du visiteur) ne part jamais tant que ce module est chargé.
 * - Masquage : tout élément marqué data-fame-private est masqué dans le DOM.
 * - Refus d'export : toute tentative d'exporter des données personnelles
 *   est refusée avant tout envoi / téléchargement (garde API + garde réseau
 *   sur fetch / XHR / sendBeacon).
 * - Journalisation locale : chaque tentative refusée est journalisée en
 *   local SANS contenu privé (action + horodatage seulement, jamais
 *   d'adresse, de valeur ou d'identifiant).
 * - Révocation : efface les copies locales de données personnelles
 *   (clés et valeurs qui ressemblent à des données personnelles) et
 *   scelle les compteurs anonymes (chiffrés, plus rien en clair).
 *
 * LIMITE HONNÊTE : protection côté client uniquement. Elle ne remplace pas
 * l'application côté serveur (Kit1) : le serveur doit aussi refuser ces
 * accès. Un client modifié ou un appel direct à l'API peut contourner ce
 * module ; seul le serveur peut rendre le blocage réel pour tout le monde.
 * La clé AES-256 est générée par navigateur et conservée dans ce même
 * navigateur (localStorage) : le chiffrement protège les données au repos
 * contre toute lecture en clair (inspection, copie, fuite accidentelle),
 * pas contre un navigateur déjà compromis. Ce module ne lit, ne stocke
 * et n'envoie JAMAIS de mot de passe ni de PIN.
 */
(function () {
  "use strict";
  var VERSION = "1.0.0";
  var ALG = "AES-256-GCM";
  var PORTALS = ["famesoftware", "thefamecorporation", "r3rproduction"];
  var MASK = "[masqué — vie privée]";
  var LOG_KEY = "fame-privacy-denied-log";
  var LOG_MAX = 100;
  var KEY_LS = "fame-privacy-key-v1";
  /* Clés FameVisitors (compteurs anonymes) : scellées sous "<clé>.enc". */
  var VISITOR_KEYS = ["fame-visitors-v1", "fame-visitors-queue-v1", "fame-visitor-id-v1"];
  var MAX_QUEUE = 500;

  /* Champs personnels bloqués. Le nom / identifiant PUBLIC et le contenu
     public du portail n'y figurent pas : ils restent visibles. */
  var PRIVATE_FIELDS = [
    "email", "courriel", "password", "motdepasse", "mot_de_passe",
    "pin", "pin1", "pin2", "phone", "telephone", "tel",
    "device", "appareil", "imei", "serial",
    "location", "localisation", "adresse", "address",
    "birthdate", "date_naissance", "naissance",
    "payment", "paiement", "card", "carte", "iban", "paypal",
    "files", "fichiers", "documents", "messages", "historique",
    "stats", "statistiques", "profil_prive", "private_profile"
  ];
  var PUBLIC_FIELDS = ["nom_public", "public_name", "identifiant_public", "public_id", "username", "display_name", "handle"];
  /* Adresse publique du siège et courriel public de soutien : contenu public
     du portail, affichés volontairement — pas des données personnelles
     d'un visiteur. Ils ne sont jamais collectés ni exportés par ce module. */

  var EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
  var PHONE_RE = /\+?\d[\d\s().-]{7,}\d/;

  function norm(v) { return String(v == null ? "" : v).trim().toLowerCase(); }
  function squish(v) { return norm(v).replace(/[^a-z0-9]/g, ""); }
  function isPrivateField(name) {
    var n = squish(name);
    for (var i = 0; i < PRIVATE_FIELDS.length; i++) {
      if (n === squish(PRIVATE_FIELDS[i])) return true;
    }
    return false;
  }
  function isPublicField(name) {
    var n = squish(name);
    for (var i = 0; i < PUBLIC_FIELDS.length; i++) {
      if (n === squish(PUBLIC_FIELDS[i])) return true;
    }
    return false;
  }
  /* Champ qui ressemble à un champ personnel : le nom / l'id CONTIENT un
     jeton privé (ex. « beta-email-relay ») ou le type est personnel. */
  function fieldLooksPrivate(name, type) {
    var t = norm(type);
    if (t === "email" || t === "password" || t === "tel") return true;
    var n = squish(name);
    if (!n) return false;
    for (var i = 0; i < PRIVATE_FIELDS.length; i++) {
      if (n.indexOf(squish(PRIVATE_FIELDS[i])) !== -1) return true;
    }
    return false;
  }
  function containsPersonalData(value) {
    var v = String(value == null ? "" : value);
    if (EMAIL_RE.test(v)) return true;
    if (PHONE_RE.test(v)) {
      var digits = v.replace(/\D/g, "");
      if (digits.length >= 10 && digits.length <= 15) return true;
    }
    return false;
  }

  /* Portail courant : surcharge explicite, puis chemin de page. Sans
     compte et sans portail reconnu : « portail-vitrine ». */
  var _testPortal = null;
  function detectPortal() {
    if (_testPortal) return _testPortal;
    try {
      if (typeof window !== "undefined") {
        if (window.FAME_PRIVACY_PORTAL && PORTALS.indexOf(window.FAME_PRIVACY_PORTAL) !== -1) return window.FAME_PRIVACY_PORTAL;
        var p = (window.location && window.location.pathname ? window.location.pathname : "").toLowerCase();
        for (var i = 0; i < PORTALS.length; i++) {
          if (p.indexOf("/" + PORTALS[i]) !== -1) return PORTALS[i];
        }
      }
    } catch (e) {}
    return "portail-vitrine";
  }

  /* Portails sans compte : currentUser() est toujours vide, isOwn() est
     toujours faux. canView() refuse donc tout champ personnel, pour
     tout le monde — y compris le compte créateur de Steve. */
  function currentUser() { return ""; }
  function isOwn(owner) { return false; }
  function canView(owner, field) {
    if (isPublicField(field)) return true; // nom / identifiant public
    if (!isPrivateField(field)) return true; // champ non personnel
    return false; // portail sans compte : aucune donnée personnelle visible
  }

  /* ---------- journal local des tentatives refusées (sans contenu privé) ---------- */
  function _store() {
    try {
      if (typeof window !== "undefined" && window.localStorage) return window.localStorage;
      if (typeof globalThis !== "undefined" && globalThis.localStorage) return globalThis.localStorage;
    } catch (e) {}
    return null;
  }
  function logDenied(action) {
    var entry = { ts: new Date().toISOString(), app: detectPortal(), action: String(action || "acces-refuse"), cible: "aucun-compte" };
    try {
      var s = _store(); if (!s) return entry;
      var log = [];
      try { log = JSON.parse(s.getItem(LOG_KEY) || "[]"); if (!Array.isArray(log)) log = []; } catch (e) { log = []; }
      log.push(entry);
      while (log.length > LOG_MAX) log.shift();
      s.setItem(LOG_KEY, JSON.stringify(log));
    } catch (e) {}
    return entry;
  }
  function getDeniedLog() {
    try {
      var s = _store(); if (!s) return [];
      var log = JSON.parse(s.getItem(LOG_KEY) || "[]");
      return Array.isArray(log) ? log : [];
    } catch (e) { return []; }
  }

  /* ---------- masquage ---------- */
  function maskValue() { return MASK; }
  function scrubObject(obj, owner) {
    if (obj == null || typeof obj !== "object") return obj;
    if (Array.isArray(obj)) return obj.map(function (v) { return scrubObject(v, owner); });
    var out = {};
    Object.keys(obj).forEach(function (k) {
      var v = obj[k];
      if (isPrivateField(k) && !isOwn(owner)) { out[k] = MASK; return; }
      out[k] = (v && typeof v === "object") ? scrubObject(v, owner) : v;
    });
    return out;
  }
  function scrubElement(el) {
    if (!el || !el.getAttribute) return false;
    var field = el.getAttribute("data-fame-private-field") || el.getAttribute("data-fame-field") || "";
    var isPrivateEl = el.hasAttribute("data-fame-private") || isPrivateField(field);
    if (!isPrivateEl) return false;
    if (el.tagName === "INPUT" || el.tagName === "TEXTAREA") el.value = "";
    else el.textContent = MASK;
    el.setAttribute("data-fame-masked", "1");
    logDenied("affichage-masque:" + (field ? norm(field).replace(/[^a-z0-9-]/g, "") : "champ-prive"));
    return true;
  }
  function scrubDocument(doc) {
    doc = doc || (typeof document !== "undefined" ? document : null);
    if (!doc || !doc.querySelectorAll) return 0;
    var n = 0;
    var els = doc.querySelectorAll("[data-fame-private], [data-fame-private-field]");
    for (var i = 0; i < els.length; i++) if (scrubElement(els[i])) n++;
    return n;
  }

  /* ---------- refus d'export / de lecture ---------- */
  function guardExport(owner, kind) {
    /* Sur un portail sans compte, il n'y a pas de « mes données » :
       tout export de données personnelles est refusé. */
    logDenied("export-refuse:" + (kind ? norm(kind).replace(/[^a-z0-9-]/g, "") : "donnees-personnelles"));
    return { allowed: false, reason: "Export refusé : ce portail ne collecte aucune donnée personnelle, même pour le compte créateur." };
  }
  function guardRead(owner, field) {
    if (canView(owner, field)) return { allowed: true };
    logDenied("lecture-refusee:" + (field ? norm(field).replace(/[^a-z0-9-]/g, "") : "champ-prive"));
    return { allowed: false, reason: "Accès refusé : aucune donnée personnelle sur ce portail." };
  }

  /* ---------- garde anti-collecte (formulaires) ---------- */
  function collectInputs(form) {
    if (!form) return [];
    try {
      if (form.querySelectorAll) {
        var list = form.querySelectorAll("input, textarea, select");
        var out = [];
        for (var i = 0; i < list.length; i++) out.push(list[i]);
        return out;
      }
      if (form.elements) {
        var els = form.elements, arr = [];
        for (var j = 0; j < els.length; j++) arr.push(els[j]);
        return arr;
      }
    } catch (e) {}
    return [];
  }
  /* Renvoie la raison du blocage, ou null si le formulaire ne collecte rien. */
  function formCollectsPersonal(form) {
    var inputs = collectInputs(form);
    for (var i = 0; i < inputs.length; i++) {
      var inp = inputs[i];
      var name = "";
      try { name = inp.name || inp.id || inp.getAttribute("aria-label") || ""; } catch (e) {}
      var type = "";
      try { type = inp.type || ""; } catch (e) {}
      if (fieldLooksPrivate(name, type)) return { reason: "champ-prive", field: squish(name) || norm(type) || "champ" };
    }
    for (var j = 0; j < inputs.length; j++) {
      var val = "";
      try { val = inputs[j].value || ""; } catch (e) {}
      if (val && containsPersonalData(val)) return { reason: "valeur-personnelle", field: "texte-libre" };
    }
    return null;
  }
  function clearPrivateInputs(form) {
    var inputs = collectInputs(form);
    inputs.forEach(function (inp) {
      var name = "";
      try { name = inp.name || inp.id || ""; } catch (e) {}
      var type = "";
      try { type = inp.type || ""; } catch (e) {}
      var val = "";
      try { val = inp.value || ""; } catch (e) {}
      if (fieldLooksPrivate(name, type) || (val && containsPersonalData(val))) {
        try { inp.value = ""; } catch (e) {}
      }
    });
  }
  function tagForms(doc) {
    doc = doc || (typeof document !== "undefined" ? document : null);
    if (!doc || !doc.querySelectorAll) return 0;
    var n = 0;
    var forms = doc.querySelectorAll("form");
    for (var i = 0; i < forms.length; i++) {
      if (formCollectsPersonal(forms[i])) {
        try { forms[i].setAttribute("data-fame-collection-blocked", "1"); n++; } catch (e) {}
      }
    }
    return n;
  }
  /* Garde de soumission : en phase de capture, avant tout gestionnaire
     inline (onsubmit) ou attaché. Bloque, vide, journalise. */
  function handleSubmitEvent(e) {
    if (!e || !e.target) return false;
    var hit = null;
    try { hit = formCollectsPersonal(e.target); } catch (err) { hit = null; }
    if (!hit) return false;
    try { if (e.preventDefault) e.preventDefault(); } catch (err) {}
    try { if (e.stopImmediatePropagation) e.stopImmediatePropagation(); } catch (err) {}
    try { if (e.stopPropagation) e.stopPropagation(); } catch (err) {}
    try { clearPrivateInputs(e.target); } catch (err) {}
    logDenied("collecte-bloquee:" + hit.reason);
    return true;
  }

  /* ---------- garde réseau : aucun envoi de données personnelles ---------- */
  function installNetworkGuard() {
    if (typeof window === "undefined") return;
    function bodyHasPersonalData(body) {
      return typeof body === "string" && containsPersonalData(body);
    }
    try {
      if (window.fetch) {
        var origFetch = window.fetch.bind(window);
        window.fetch = function (url, opts) {
          try {
            if (opts && bodyHasPersonalData(opts.body)) {
              logDenied("export-refuse:reseau");
              return Promise.reject(new Error("Export refusé : données personnelles bloquées sur ce portail."));
            }
          } catch (e) {}
          return origFetch(url, opts);
        };
      }
    } catch (e) {}
    try {
      if (window.XMLHttpRequest) {
        var origSend = window.XMLHttpRequest.prototype.send;
        window.XMLHttpRequest.prototype.send = function (body) {
          if (bodyHasPersonalData(body)) {
            logDenied("export-refuse:reseau");
            throw new Error("Export refusé : données personnelles bloquées sur ce portail.");
          }
          return origSend.call(this, body);
        };
      }
    } catch (e) {}
    try {
      if (window.navigator && window.navigator.sendBeacon) {
        var origBeacon = window.navigator.sendBeacon.bind(window.navigator);
        window.navigator.sendBeacon = function (url, data) {
          if (bodyHasPersonalData(data)) {
            logDenied("export-refuse:reseau");
            return false;
          }
          return origBeacon(url, data);
        };
      }
    } catch (e) {}
  }

  /* ---------- chiffrement AES-256-GCM des données compilées locales ---------- */
  function subtleCrypto() {
    try {
      if (typeof globalThis !== "undefined" && globalThis.crypto && globalThis.crypto.subtle) return globalThis.crypto.subtle;
      if (typeof window !== "undefined" && window.crypto && window.crypto.subtle) return window.crypto.subtle;
    } catch (e) {}
    return null;
  }
  function randomValues(arr) {
    try {
      if (typeof globalThis !== "undefined" && globalThis.crypto && globalThis.crypto.getRandomValues) { globalThis.crypto.getRandomValues(arr); return arr; }
      if (typeof window !== "undefined" && window.crypto && window.crypto.getRandomValues) { window.crypto.getRandomValues(arr); return arr; }
    } catch (e) {}
    for (var i = 0; i < arr.length; i++) arr[i] = Math.floor(Math.random() * 256);
    return arr;
  }
  function b64encode(bytes) {
    if (typeof Buffer !== "undefined") return Buffer.from(bytes).toString("base64");
    var s = "";
    for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s);
  }
  function b64decode(b64) {
    if (typeof Buffer !== "undefined") return new Uint8Array(Buffer.from(b64, "base64"));
    var s = atob(b64);
    var out = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }
  var _key = null;
  function getKey() {
    var s = subtleCrypto();
    if (!s) return Promise.reject(new Error("crypto-indisponible"));
    if (_key) return Promise.resolve(_key);
    var store = _store();
    var raw = null;
    try { raw = store ? store.getItem(KEY_LS) : null; } catch (e) {}
    var p = Promise.resolve(null);
    if (raw) {
      p = s.importKey("jwk", JSON.parse(raw), { name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]).catch(function () { return null; });
    }
    return p.then(function (k) {
      if (k) { _key = k; return _key; }
      return s.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]).then(function (nk) {
        _key = nk;
        return s.exportKey("jwk", nk).then(function (jwk) {
          try { if (store) store.setItem(KEY_LS, JSON.stringify(jwk)); } catch (e) {}
          return _key;
        });
      });
    });
  }
  function encryptJSON(obj) {
    var s = subtleCrypto();
    if (!s) return Promise.reject(new Error("crypto-indisponible"));
    return getKey().then(function (key) {
      var iv = randomValues(new Uint8Array(12));
      var data = new TextEncoder().encode(JSON.stringify(obj));
      return s.encrypt({ name: "AES-GCM", iv: iv }, key, data).then(function (ct) {
        return { alg: ALG, iv: b64encode(iv), ct: b64encode(new Uint8Array(ct)) };
      });
    });
  }
  function decryptJSON(env) {
    if (!env || env.alg !== ALG || !env.iv || !env.ct) return Promise.reject(new Error("enveloppe-invalide"));
    var s = subtleCrypto();
    if (!s) return Promise.reject(new Error("crypto-indisponible"));
    return getKey().then(function (key) {
      return s.decrypt({ name: "AES-GCM", iv: b64decode(env.iv) }, key, b64decode(env.ct)).then(function (pt) {
        return JSON.parse(new TextDecoder().decode(pt));
      });
    });
  }
  function looksSealed(raw) {
    try {
      var o = typeof raw === "string" ? JSON.parse(raw) : raw;
      return !!(o && o.alg === ALG && o.iv && o.ct);
    } catch (e) { return false; }
  }
  function mergeVisitorData(oldData, newData) {
    var out = (oldData && typeof oldData === "object") ? oldData : {};
    if (!newData || typeof newData !== "object") return out;
    Object.keys(newData).forEach(function (site) {
      if (!out[site]) out[site] = {};
      var days = newData[site];
      if (!days || typeof days !== "object") return;
      Object.keys(days).forEach(function (d) {
        if (!out[site][d]) out[site][d] = { views: 0, unique: false };
        out[site][d].views = (out[site][d].views || 0) + (days[d].views || 0);
        out[site][d].unique = !!(out[site][d].unique || days[d].unique);
      });
    });
    return out;
  }
  /* Scelle les compteurs anonymes : fusionne l'historique déjà scellé
     avec les compteurs en clair du jour, chiffre le tout (AES-256-GCM),
     stocke sous "<clé>.enc", efface le clair. Rien ne reste en clair. */
  function sealCompiledData() {
    var store = _store();
    if (!store) return Promise.resolve({ sealed: [], mergedViews: 0, error: "stockage-indisponible" });
    if (!subtleCrypto()) return Promise.resolve({ sealed: [], mergedViews: 0, error: "crypto-indisponible" });
    var sealed = [];
    var mergedViews = 0;
    var chain = Promise.resolve();
    VISITOR_KEYS.forEach(function (k) {
      chain = chain.then(function () {
        var encK = k + ".enc";
        var plain = null, envRaw = null;
        try { plain = store.getItem(k); } catch (e) {}
        try { envRaw = store.getItem(encK); } catch (e) {}
        var cur = null, old = null;
        if (plain) { try { cur = JSON.parse(plain); } catch (e) { cur = plain; } }
        var p = Promise.resolve(null);
        if (envRaw && looksSealed(envRaw)) {
          p = decryptJSON(JSON.parse(envRaw)).catch(function () { return null; });
        }
        return p.then(function (dec) {
          old = dec;
          var merged;
          if (k === "fame-visitors-v1") merged = mergeVisitorData(old, cur);
          else if (k === "fame-visitors-queue-v1") {
            var a = Array.isArray(old) ? old : [];
            var b = Array.isArray(cur) ? cur : [];
            merged = a.concat(b).slice(-MAX_QUEUE);
          } else {
            merged = (typeof cur === "string" && cur) ? cur : ((typeof old === "string" && old) ? old : cur);
          }
          var empty = merged == null || (typeof merged === "object" && Object.keys(merged).length === 0) || merged === "";
          if (empty) {
            if (plain) { try { store.removeItem(k); } catch (e) {} }
            return;
          }
          if (k === "fame-visitors-v1") {
            Object.keys(merged).forEach(function (site) {
              Object.keys(merged[site]).forEach(function (d) { mergedViews += merged[site][d].views || 0; });
            });
          }
          return encryptJSON(merged).then(function (env) {
            try { store.setItem(encK, JSON.stringify(env)); } catch (e) {}
            if (plain) { try { store.removeItem(k); } catch (e) {} }
            sealed.push(k);
          });
        });
      });
    });
    return chain.then(function () { return { sealed: sealed, mergedViews: mergedViews }; })
      .catch(function () { return { sealed: sealed, mergedViews: mergedViews, error: "scellement-impossible" }; });
  }
  /* Statistiques agrégées anonymes, déchiffrées en mémoire seulement. */
  function getSealedStats() {
    var store = _store();
    if (!store) return Promise.resolve(null);
    var raw = null;
    try { raw = store.getItem("fame-visitors-v1.enc"); } catch (e) {}
    if (!raw || !looksSealed(raw)) return Promise.resolve({ views: 0, uniques: 0, days: 0, sites: [] });
    return decryptJSON(JSON.parse(raw)).then(function (data) {
      var views = 0, uniques = 0, days = 0, sites = [];
      Object.keys(data || {}).forEach(function (site) {
        sites.push(site);
        Object.keys(data[site]).forEach(function (d) {
          days++;
          views += data[site][d].views || 0;
          if (data[site][d].unique) uniques++;
        });
      });
      return { views: views, uniques: uniques, days: days, sites: sites };
    }).catch(function () { return { views: 0, uniques: 0, days: 0, sites: [], error: "lecture-impossible" }; });
  }

  /* ---------- révocation : efface les copies locales de données personnelles ---------- */
  var OWN_KEYS = [LOG_KEY, KEY_LS];
  var OTHER_KEY_RE = /(autrui|other|others|_others|users-list|liste-utilisateurs|cache-utilisateurs|user-cache|beta-email)/i;
  function revoke() {
    var removed = [];
    var stores = [];
    try { if (typeof window !== "undefined") stores = [window.localStorage, window.sessionStorage]; } catch (e) {}
    if (!stores.length || !stores[0]) {
      try { if (typeof globalThis !== "undefined" && globalThis.localStorage) stores = [globalThis.localStorage]; } catch (e) {}
    }
    stores.forEach(function (store) {
      if (!store) return;
      var keys = [];
      try { for (var i = 0; i < store.length; i++) keys.push(store.key(i)); } catch (e) {}
      keys.forEach(function (k) {
        if (!k || OWN_KEYS.indexOf(k) !== -1) return;
        if (VISITOR_KEYS.indexOf(k) !== -1) return; // compteurs anonymes : scellés, pas supprimés
        if (/\.enc$/.test(k)) return; // enveloppes chiffrées conservées
        var val = null;
        try { val = store.getItem(k); } catch (e) {}
        var personal = OTHER_KEY_RE.test(k) || (val && containsPersonalData(val));
        if (personal) { try { store.removeItem(k); removed.push(k); } catch (e) {} }
      });
    });
    try { if (typeof document !== "undefined") scrubDocument(document); } catch (e) {}
    /* Scelle les compteurs anonymes en arrière-plan (rien en clair après). */
    try { sealCompiledData().catch(function () {}); } catch (e) {}
    return { removed: removed, count: removed.length };
  }

  var api = {
    version: VERSION, alg: ALG,
    app: detectPortal(),
    PRIVATE_FIELDS: PRIVATE_FIELDS.slice(), PUBLIC_FIELDS: PUBLIC_FIELDS.slice(),
    MASK: MASK,
    currentUser: currentUser, isOwn: isOwn, canView: canView,
    isPrivateField: isPrivateField, isPublicField: isPublicField,
    fieldLooksPrivate: fieldLooksPrivate, containsPersonalData: containsPersonalData,
    formCollectsPersonal: formCollectsPersonal, handleSubmitEvent: handleSubmitEvent,
    tagForms: tagForms,
    maskValue: maskValue, scrubObject: scrubObject,
    scrubElement: scrubElement, scrubDocument: scrubDocument,
    guardExport: guardExport, guardRead: guardRead,
    logDenied: logDenied, getDeniedLog: getDeniedLog, revoke: revoke,
    encryptJSON: encryptJSON, decryptJSON: decryptJSON, looksSealed: looksSealed,
    sealCompiledData: sealCompiledData, getSealedStats: getSealedStats,
    /* Test uniquement : fixer le portail sans URL. */
    _setTestPortal: function (slug) { _testPortal = PORTALS.indexOf(slug) !== -1 ? slug : null; },
    scope: "BLOQUÉ: aucune collecte, aucun affichage, aucune exportation de données personnelles (courriel, mot de passe, téléphone, localisation, messages) sur ces portails ; aucun accès administrateur ni créateur aux données personnelles, même le compte créateur de Steve. CHIFFREMENT: données compilées locales chiffrées AES-256-GCM, rien en clair ; aucune donnée personnelle compilée. RESTE VISIBLE: contenu public du portail (présentation, artistes, liens publics). RESTE POSSIBLE: statistiques agrégées anonymes, sans identification."
  };

  if (typeof window !== "undefined") {
    window.FamePrivacyLockdown = api;
    var boot = function () {
      try { scrubDocument(document); } catch (e) {}
      try { tagForms(document); } catch (e) {}
      try { document.addEventListener("submit", handleSubmitEvent, true); } catch (e) {}
      try { installNetworkGuard(); } catch (e) {}
      try {
        if (typeof MutationObserver !== "undefined" && document.body) {
          var obs = new MutationObserver(function (muts) {
            muts.forEach(function (m) {
              for (var i = 0; i < m.addedNodes.length; i++) {
                var n = m.addedNodes[i];
                if (n && n.nodeType === 1) {
                  if (n.hasAttribute && (n.hasAttribute("data-fame-private") || n.hasAttribute("data-fame-private-field"))) scrubElement(n);
                  if (n.tagName === "FORM" && formCollectsPersonal(n)) {
                    try { n.setAttribute("data-fame-collection-blocked", "1"); } catch (e2) {}
                  }
                  if (n.querySelectorAll) {
                    var els = n.querySelectorAll("[data-fame-private], [data-fame-private-field]");
                    for (var j = 0; j < els.length; j++) scrubElement(els[j]);
                    var forms = n.querySelectorAll("form");
                    for (var k = 0; k < forms.length; k++) {
                      if (formCollectsPersonal(forms[k])) {
                        try { forms[k].setAttribute("data-fame-collection-blocked", "1"); } catch (e3) {}
                      }
                    }
                  }
                }
              }
            });
          });
          obs.observe(document.body, { childList: true, subtree: true });
        }
      } catch (e) {}
      /* Scelle les compteurs anonymes après l'enregistrement de la page
         vue par FameVisitors (chargé avant ce module) ; re-scelle à la
         fermeture de la page. Ne bloque jamais la page en cas d'échec. */
      try { sealCompiledData().catch(function () {}); } catch (e) {}
      try {
        if (window.addEventListener) {
          window.addEventListener("pagehide", function () { try { sealCompiledData().catch(function () {}); } catch (e2) {} });
        }
      } catch (e) {}
    };
    if (typeof document !== "undefined" && document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
    else boot();
  }
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})();
