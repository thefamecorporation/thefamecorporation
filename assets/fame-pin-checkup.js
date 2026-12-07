/*! fame-pin-checkup.js v1.0.0 — check-up double PIN à moments variables (staging, 2026-12-06).
 *
 * Exigence Steve : des vérifications de double PIN qui reviennent de façon
 * VARIABLE (à des moments imprévisibles, pas à intervalle fixe) pour assurer
 * plus de sécurité — la fenêtre de re-vérification pop up TOUTE SEULE en
 * fenêtre flottante au moment variable tiré, avec le message clair de
 * pourquoi elle s'ouvre.
 *
 * Ce que fait ce module (client seulement, aucune route serveur nouvelle) :
 *  - tirage ALÉATOIRE du prochain check-up : délai tiré entre 7 et 25 minutes
 *    (crypto.getRandomValues quand disponible, sinon Math.random), re-tiré
 *    après chaque check-up — JAMAIS d'intervalle fixe, jamais prévisible ;
 *    enchaînement par setTimeout ré-armé (pas de setInterval) ;
 *  - au moment tiré, la fenêtre flottante double PIN (FamePin.openPinBox,
 *    la boîte de fame-pin.js v1.1.0) s'ouvre AUTOMATIQUEMENT, sans clic —
 *    avec le message clair de la raison, écrit dans le statut de la boîte
 *    (« Vérification de sécurité — … ») ; jamais intégrée dans la page,
 *    jamais en chat ;
 *  - toujours avant toute action sensible : beforeSensitive(label) force un
 *    check-up immédiat (fenêtre flottante auto-ouverte) et rend une
 *    promesse — true si les deux PIN sont vérifiés, false sinon (annulation,
 *    verrouillage, non connecté). Les actions sensibles existantes utilisent
 *    déjà FamePin.elevate() ; ce module ajoute la couche variable par-dessus ;
 *  - en cas d'ÉCHEC : le verrouillage SERVEUR existant s'applique
 *    (5 échecs → 5 min, 7 → 15 min, 10+ → 60 min — pinLockDurationMs,
 *    v1.3.39 ; la boîte affiche le compte à rebours) ;
 *  - en cas de SUCCÈS : la session CONTINUE — ce n'est pas une déconnexion
 *    (nouvelle session élevée 15 min, événement fame-pin:verified) ; le
 *    prochain délai variable est tiré ;
 *  - le check-up ne s'ouvre jamais quand : non connecté, PIN non définis,
 *    compte verrouillé, une fenêtre est déjà ouverte, la page est cachée
 *    (il attend alors le retour visible), ou la page vient de charger
 *    (premier tirage après le chargement, jamais immédiat).
 *
 * PIN 1 + PIN 2, 4 chiffres chacun, différents (règle imposée par
 * fame-login-float.js avant envoi + par le serveur).
 * ES5, sans dépendance externe. Auto-démarrage sur DOMContentLoaded.
 * Charge : window.FamePinCheckup = { version, init, beforeSensitive,
 *   nextCheckInMs, armNow }.
 */
(function (global) {
  "use strict";

  var VERSION = "1.0.0";
  /* Délai variable entre deux check-up : 7 à 25 minutes, tiré à chaque fois. */
  var MIN_DELAY_MS = 7 * 60 * 1000;
  var MAX_DELAY_MS = 25 * 60 * 1000;

  var timer = null;
  var nextAt = 0;
  var lastVerifiedAt = 0;
  var pendingResolvers = [];

  function pinApi() {
    try { return global.FamePin || null; } catch (e) { return null; }
  }

  function randomDelayMs() {
    var span = MAX_DELAY_MS - MIN_DELAY_MS;
    var r = 0;
    try {
      if (global.crypto && global.crypto.getRandomValues) {
        var buf = new Uint32Array(1);
        global.crypto.getRandomValues(buf);
        r = buf[0] / 4294967296;
      } else {
        r = Math.random();
      }
    } catch (e) {
      r = Math.random();
    }
    return MIN_DELAY_MS + Math.floor(r * span);
  }

  function modalOpen() {
    var m = document.getElementById("fame-pin-modal-overlay");
    if (m && !m.hidden) return true;
    var l = document.getElementById("fame-login-modal-overlay");
    if (l && !l.hidden) return true;
    return false;
  }

  function setPinModalNote(msg) {
    var st = document.getElementById("fame-pin-modal-status");
    if (st) {
      st.textContent = msg;
      st.className = "fame-pin-status";
    }
  }

  function armTimer(delayMs) {
    if (timer) { clearTimeout(timer); timer = null; }
    var d = (typeof delayMs === "number" && delayMs > 0) ? delayMs : randomDelayMs();
    nextAt = Date.now() + d;
    timer = setTimeout(function () {
      timer = null;
      runCheckup("contrôle de sécurité aléatoire");
    }, d);
  }

  /* Ouvre la fenêtre flottante double PIN toute seule, avec la raison. */
  function runCheckup(reason) {
    var pin = pinApi();
    if (!pin) { armTimer(); return false; }
    var loggedIn = false;
    try { loggedIn = pin.isLoggedIn(); } catch (e) { loggedIn = false; }
    if (!loggedIn) { armTimer(); return false; }
    if (document.hidden) {
      /* Page cachée : reporter au prochain tirage, sans ouvrir. */
      armTimer();
      return false;
    }
    if (modalOpen()) {
      /* Une fenêtre est déjà ouverte : reporter au prochain tirage. */
      armTimer();
      return false;
    }
    var opened = false;
    try { opened = !!pin.openPinBox(); } catch (e) { opened = false; }
    if (!opened) {
      /* Pas de PIN définis (ou session expirée) : rien à vérifier. */
      armTimer();
      return false;
    }
    setPinModalNote("Vérification de sécurité — confirmez vos deux PIN pour continuer. Raison : " + reason + ".");
    /* Le prochain délai est tiré au succès (fame-pin:verified) ou à la
       fermeture sans succès — jamais d'intervalle fixe. */
    return true;
  }

  function resolvePending(ok) {
    var list = pendingResolvers;
    pendingResolvers = [];
    for (var i = 0; i < list.length; i++) {
      try { list[i](ok); } catch (e) { /* promesse abandonnée */ }
    }
  }

  /* Avant une action sensible : check-up immédiat, fenêtre auto-ouverte. */
  function beforeSensitive(label) {
    var pin = pinApi();
    if (!pin) return Promise.resolve(false);
    var loggedIn = false;
    try { loggedIn = pin.isLoggedIn(); } catch (e) { loggedIn = false; }
    if (!loggedIn) return Promise.resolve(false);
    /* Vérification toute fraîche (< 60 s) : pas de double contrôle. */
    if (lastVerifiedAt && Date.now() - lastVerifiedAt < 60 * 1000) {
      return Promise.resolve(true);
    }
    return new Promise(function (resolve) {
      pendingResolvers.push(resolve);
      var opened = runCheckup("avant « " + (label || "action sensible") + " »");
      if (!opened) resolvePending(false);
    });
  }

  function onVerified() {
    lastVerifiedAt = Date.now();
    resolvePending(true);
    armTimer();
  }

  function onModalClosed() {
    /* Fermeture sans succès : le check-up reste dû — prochain tirage. */
    if (pendingResolvers.length) resolvePending(false);
    if (timer === null) armTimer();
  }

  function onLogin() {
    /* Nouvelle connexion : premier check-up tiré à partir de maintenant. */
    armTimer();
  }

  function onLogout() {
    if (timer) { clearTimeout(timer); timer = null; }
    nextAt = 0;
    resolvePending(false);
  }

  function init() {
    document.addEventListener("fame-pin:verified", onVerified);
    document.addEventListener("fame-pin:login", onLogin);
    document.addEventListener("fame-pin:logout", onLogout);
    /* Fermeture de la boîte PIN (bouton Fermer / Échap / clic dehors) :
       fame-pin.js ne dispatche pas d'événement — on observe la boîte. */
    if (typeof MutationObserver !== "undefined" && document.body) {
      var obs = new MutationObserver(function () {
        var m = document.getElementById("fame-pin-modal-overlay");
        if (m && m.hidden) onModalClosed();
      });
      try { obs.observe(document.body, { attributes: true, subtree: true, attributeFilter: ["hidden"] }); } catch (e) { /* sans observation */ }
    }
    /* Premier tirage après le chargement — jamais immédiat. */
    armTimer();
  }

  function autoInit() {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", init);
    } else {
      init();
    }
  }

  global.FamePinCheckup = {
    version: VERSION,
    init: init,
    beforeSensitive: beforeSensitive,
    nextCheckInMs: function () { return nextAt ? Math.max(0, nextAt - Date.now()) : 0; },
    armNow: function () { runCheckup("contrôle manuel"); }
  };

  autoInit();
})(typeof window !== "undefined" ? window : this);
