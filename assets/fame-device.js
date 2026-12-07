/*! fame-device.js v1.0.0 — reconnaissance d'appareil + session maintenue (staging, 2026-12-06).
 *
 * Exigence Steve : vérification des appareils comme sécurité renforcée —
 * rester toujours connecté à son compte tant que la page reste ouverte, ou
 * sur un appareil sécurisé par reconnaissance de l'appareil — à moins qu'il
 * se déconnecte lui-même.
 *
 * Ce que fait ce module (client seulement, aucune route serveur nouvelle) :
 *  - identifiant d'appareil généré localement (aléatoire, conservé en
 *    localStorage « fame-device-id-v1 ») et vérifié à chaque ouverture de
 *    page ; l'identifiant n'est JAMAIS envoyé au serveur dans cette version
 *    (aucune donnée d'appareil ne quitte le navigateur) ;
 *  - appareil RECONNU = un appareil sur lequel une vérification COMPLÈTE a
 *    déjà réussi (e-mail + mot de passe + double PIN vérifiés) : la
 *    confiance (« fame-device-trusted-v1 » : appareil + e-mail + date) est
 *    enregistrée seulement après avoir observé les deux événements
 *    fame-pin:login ET fame-pin:verified pour le même e-mail ;
 *  - appareil reconnu : session maintenue — ce module ne déconnecte JAMAIS
 *    par lui-même : aucun effacement de jeton, aucun logout automatique,
 *    aucune redirection ; l'état local (e-mail, confiance) est conservé ;
 *  - nouvel appareil : vérification complète exigée avant toute confiance —
 *    le module lève le « Passer » éventuel (sessionStorage
 *    fame-login-skipped-v1) pour que la fenêtre flottante de connexion
 *    s'ouvre d'elle-même, et affiche « Nouvel appareil — vérification
 *    complète requise » dans le menu ;
 *  - tant que la page reste ouverte : le module surveille l'expiration du
 *    jeton (15 min côté serveur) et prévient avant l'expiration — puis
 *    propose la re-vérification par fenêtre flottante (e-mail pré-rempli).
 *    LIMITE HONNÊTE : le jeton serveur expire après 15 minutes
 *    (LOGIN_SESSION_TTL_MS, v1.3.39) et AUCUNE route de prolongation
 *    n'existe côté serveur — ce module ne peut pas prolonger le jeton
 *    lui-même ; la re-vérification par fenêtre flottante est le seul
 *    prolongement possible aujourd'hui (voir proposition v1.3.40 dans le
 *    rapport : prolongation liée à l'appareil reconnu + enregistrement
 *    d'appareil côté serveur).
 *  - déconnexion : SEUL le bouton « Déconnexion » du menu coupe la session
 *    (FamePin.logout, déjà câblé) ; ce module écoute fame-pin:logout et
 *    révoque alors la confiance de l'appareil (la prochaine connexion sur
 *    cet appareil exigera de nouveau la vérification complète).
 *
 * Aucun mot de passe ni PIN n'est stocké ici (seulement l'e-mail déjà
 * affiché par le menu, et l'identifiant d'appareil aléatoire).
 * ES5, sans dépendance externe. Auto-démarrage sur DOMContentLoaded.
 * Charge : window.FameDevice = { version, init, deviceId, isTrusted,
 *   lastEmail }.
 */
(function (global) {
  "use strict";

  var VERSION = "1.0.0";
  var DEVICE_ID_KEY = "fame-device-id-v1";
  var TRUSTED_KEY = "fame-device-trusted-v1";
  var LOGIN_SKIP_KEY = "fame-login-skipped-v1";
  var WARN_BEFORE_MS = 3 * 60 * 1000;
  var CHECK_EVERY_MS = 60 * 1000;

  var deviceId = "";
  var trusted = null;
  var loginSeenEmail = "";
  var warned = false;
  var timer = null;

  function store(k, v) {
    try {
      if (v == null) localStorage.removeItem(k);
      else localStorage.setItem(k, v);
    } catch (e) { /* stockage indisponible */ }
  }

  function read(k) {
    try { return localStorage.getItem(k) || ""; } catch (e) { return ""; }
  }

  function sessionRead(k) {
    try { return sessionStorage.getItem(k) || ""; } catch (e) { return ""; }
  }

  function sessionStore(k, v) {
    try {
      if (v == null) sessionStorage.removeItem(k);
      else sessionStorage.setItem(k, v);
    } catch (e) { /* stockage indisponible */ }
  }

  function randomHex(n) {
    var out = "";
    var chars = "0123456789abcdef";
    try {
      if (global.crypto && global.crypto.getRandomValues) {
        var buf = new Uint8Array(n);
        global.crypto.getRandomValues(buf);
        for (var i = 0; i < buf.length; i++) out += chars[buf[i] % 16];
        return out;
      }
    } catch (e) { /* repli ci-dessous */ }
    for (var j = 0; j < n; j++) out += chars[Math.floor(Math.random() * 16)];
    return out;
  }

  function getOrCreateDeviceId() {
    var id = read(DEVICE_ID_KEY);
    if (!id) {
      id = "fame-" + randomHex(32);
      store(DEVICE_ID_KEY, id);
    }
    return id;
  }

  function loadTrusted() {
    try {
      var raw = read(TRUSTED_KEY);
      if (!raw) return null;
      var t = JSON.parse(raw);
      if (t && t.deviceId === deviceId && typeof t.email === "string" && t.email) return t;
    } catch (e) { /* confiance illisible */ }
    return null;
  }

  function saveTrusted(email) {
    trusted = { deviceId: deviceId, email: email, trustedAt: new Date().toISOString() };
    store(TRUSTED_KEY, JSON.stringify(trusted));
  }

  function revokeTrust() {
    trusted = null;
    store(TRUSTED_KEY, null);
  }

  function pinApi() {
    try { return global.FamePin || null; } catch (e) { return null; }
  }

  function setMenuNote(msg) {
    var st = document.getElementById("fame-login-status");
    if (st && (!st.getAttribute || !st.getAttribute("data-error"))) st.textContent = msg;
  }

  function isTrusted() {
    return !!trusted;
  }

  /* La confiance n'est accordée qu'après vérification COMPLÈTE :
     connexion (facteur 1) + double PIN vérifiés, même e-mail. */
  function onLogin(ev) {
    loginSeenEmail = (ev && ev.detail && ev.detail.email) || "";
  }

  function onVerified(ev) {
    var email = (ev && ev.detail && ev.detail.email) || loginSeenEmail || "";
    var pin = pinApi();
    if (!email && pin && pin.getEmail) {
      try { email = pin.getEmail() || ""; } catch (e) { email = ""; }
    }
    if (email) {
      saveTrusted(email);
      warned = false;
    }
  }

  function onPinsSet() {
    /* Premiers PIN définis : la vérification complète suivra (étape 2
       auto-ouverte) — la confiance n'est accordée qu'à fame-pin:verified. */
  }

  function onLogout() {
    /* Déconnexion manuelle de Steve : la confiance de l'appareil est
       révoquée pour cette session — la prochaine connexion exigera de
       nouveau la vérification complète. */
    revokeTrust();
    loginSeenEmail = "";
    warned = false;
  }

  /* Surveillance de l'expiration tant que la page reste ouverte :
     prévenir avant, jamais déconnecter. */
  function watchSession() {
    var pin = pinApi();
    if (!pin || typeof pin.isLoggedIn !== "function") return;
    var loggedIn = false;
    try { loggedIn = pin.isLoggedIn(); } catch (e) { loggedIn = false; }
    if (!loggedIn) return;
    var exp = 0;
    try { exp = Number(sessionRead("fame-pin-login-expires")) || 0; } catch (e) { exp = 0; }
    /* L'expiration est lue en sessionStorage (clé posée par fame-pin.js) ;
       si elle est absente, on ne devine rien. */
    if (!exp) return;
    var left = exp - Date.now();
    if (left <= WARN_BEFORE_MS && left > 0 && !warned) {
      warned = true;
      var email = "";
      try { email = pin.getEmail ? pin.getEmail() || "" : ""; } catch (e) { email = ""; }
      setMenuNote("Session bientôt expirée — touchez Connexion pour revérifier (e-mail pré-rempli).");
      if (!document.hidden) {
        var active = document.activeElement;
        var typing = active && (active.tagName === "INPUT" || active.tagName === "TEXTAREA");
        var modalOpen = !!document.getElementById("fame-pin-modal-overlay") && !document.getElementById("fame-pin-modal-overlay").hidden;
        var loginOpen = !!document.getElementById("fame-login-modal-overlay") && !document.getElementById("fame-login-modal-overlay").hidden;
        if (!typing && !modalOpen && !loginOpen && typeof pin.openLoginBox === "function") {
          try {
            var em = document.getElementById("fame-login-email");
            if (em && email) em.value = email;
          } catch (e) { /* pré-remplissage impossible */ }
          pin.openLoginBox();
        }
      }
    }
    if (left <= 0) warned = false;
  }

  function init() {
    deviceId = getOrCreateDeviceId();
    trusted = loadTrusted();
    document.addEventListener("fame-pin:login", onLogin);
    document.addEventListener("fame-pin:pins-set", onPinsSet);
    document.addEventListener("fame-pin:verified", onVerified);
    document.addEventListener("fame-pin:logout", onLogout);
    if (!trusted) {
      /* Nouvel appareil : vérification complète exigée — on lève le
         « Passer » éventuel pour que la fenêtre de connexion s'ouvre
         d'elle-même à l'ouverture de la page. */
      sessionStore(LOGIN_SKIP_KEY, null);
      setMenuNote("Nouvel appareil — vérification complète requise (e-mail + mot de passe + double PIN).");
    } else {
      setMenuNote("Appareil reconnu — session maintenue tant que vous ne vous déconnectez pas.");
    }
    if (timer) clearInterval(timer);
    timer = setInterval(watchSession, CHECK_EVERY_MS);
  }

  function autoInit() {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", init);
    } else {
      init();
    }
  }

  global.FameDevice = {
    version: VERSION,
    init: init,
    deviceId: function () { return deviceId || getOrCreateDeviceId(); },
    isTrusted: isTrusted,
    lastEmail: function () { return trusted ? trusted.email : ""; }
  };

  autoInit();
})(typeof window !== "undefined" ? window : this);
