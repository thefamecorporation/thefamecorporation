/*! fame-login-float.js v1.0.0 — connexion flottante partagée (staging, 2026-12-06).
 *
 * Exigence Steve : AUCUNE boîte de connexion dans la page — menu de connexion
 * seul visible ; e-mail + mot de passe puis double PIN pour activer l'accès,
 * le tout en fenêtres flottantes auto-activées.
 *
 * Ce module ORCHESTRE les fenêtres flottantes déjà construites par
 * fame-pin.js v1.2.0 (modale de connexion unifiée + modale de vérification
 * des 2 PIN) — il ne les duplique pas et ne modifie pas fame-pin.js :
 *  - étape 1 : e-mail + mot de passe (modale de connexion, route existante
 *    POST /api/accounts/login ; création de compte : POST /api/accounts/create) ;
 *  - étape 2 : après succès du facteur 1, la fenêtre flottante double PIN
 *    s'ouvre TOUTE SEULE (PIN 1 + PIN 2, 4 chiffres chacun, différents, ou
 *    empreinte digitale) — POST /api/pin/verify (PIN existants) ou
 *    POST /api/pin/set (premiers PIN) — pour activer l'accès ;
 *  - PIN 1 ≠ PIN 2 imposé côté client AVANT tout envoi (la vérification
 *    serveur rejette aussi pin_must_differ à la définition) ;
 *  - verrouillage SERVEUR respecté et affiché (pinLockDurationMs, v1.3.39 :
 *    5 échecs → 5 min, 7 → 15 min, 10+ → 60 min) — le client ne fait
 *    qu'afficher le locked_until renvoyé par le serveur (GET /api/pin/status) ;
 *  - aucun secret en clair, jamais dans le code, jamais dans le chat ;
 *    mots de passe et PIN effacés après envoi (c'est fame-pin.js qui envoie).
 *
 * Ancres vides conservées dans index.html (sans champ ni formulaire) :
 *  - <div id="fame-pin" hidden> : FamePin.init() sort en early-return sans
 *    elle ; avec elle, tous les éléments sont null mais le code est gardé
 *    (vérifié ligne par ligne : setStatus, refreshUI, buildModal…).
 *  - <div id="fame-webauthn" hidden style="display:none!important"> : sans
 *    elle, FameWebAuthn.login() planterait (I null) et webauthnReady()
 *    masquerait l'empreinte ; display:none!important gagne sur le
 *    n.hidden=false posé par FameWebAuthn.init() — la boîte reste invisible.
 * Le menu (<nav id="fame-login-menu">) garde les ids fame-login-open-btn,
 * fame-login-logout-btn et fame-login-status câblés par wireLoginSection() :
 * Connexion visible quand déconnecté, Déconnexion visible quand connecté —
 * la Déconnexion est le SEUL moyen de se déconnecter (jamais automatique).
 *
 * ES5, sans dépendance externe. Auto-démarrage sur DOMContentLoaded.
 * Charge : window.FameLoginFloat = { version, init, openStep1, openStep2,
 *   refreshLockState }.
 */
(function (global) {
  "use strict";

  var VERSION = "1.0.0";
  var PRIMARY = "https://fame-server.thastevefame.workers.dev";
  var PIN_STATUS_URL = "/api/pin/status";

  /* Verrouillage serveur (fame-server v1.3.39, pinLockDurationMs) —
     rappelé ici pour l'affichage uniquement ; le serveur applique. */
  var LOCKOUT_STEPS = [
    { failures: 5, minutes: 5 },
    { failures: 7, minutes: 15 },
    { failures: 10, minutes: 60 }
  ];

  var app = "";
  var lockTimer = null;
  var lockUntilMs = 0;

  function $(id) {
    return document.getElementById(id);
  }

  function pinApi() {
    try { return global.FamePin || null; } catch (e) { return null; }
  }

  function trim(s) {
    return String(s == null ? "" : s).replace(/^\s+|\s+$/g, "");
  }

  function isPin4(s) {
    return /^\d{4}$/.test(s || "");
  }

  /* Lit un groupe de 4 cases PIN (data-fame-pin-group="mv1", "mv2",
     "lm-new1", "lm-new2"…) dans la fenêtre flottante. */
  function readGroup(name) {
    var v = "";
    try {
      var group = document.querySelector('[data-fame-pin-group="' + name + '"]');
      if (!group) return "";
      var inputs = group.querySelectorAll("input.fame-pin-box");
      for (var i = 0; i < inputs.length; i++) v += inputs[i].value || "";
    } catch (e) { /* groupe absent : chaîne vide */ }
    return v;
  }

  function setModalPinStatus(msg) {
    var st = $("fame-pin-modal-status");
    if (st) {
      st.textContent = msg;
      st.className = "fame-pin-status error";
    }
  }

  function setLoginModalStatus(msg) {
    var st = $("fame-login-modal-status");
    if (st) {
      st.textContent = msg;
      st.className = "fame-login-status error";
    }
  }

  function setMenuStatus(msg, isError) {
    var st = $("fame-login-status");
    if (st) {
      st.textContent = msg || "";
      if (isError) st.setAttribute("data-error", "1");
      else st.removeAttribute("data-error");
    }
  }

  /* ---------- étape 1 : e-mail + mot de passe (fenêtre flottante) ---------- */
  function openStep1() {
    var pin = pinApi();
    if (!pin || typeof pin.openLoginBox !== "function") {
      setMenuStatus("Connexion indisponible : module PIN non chargé.", true);
      return false;
    }
    return !!pin.openLoginBox();
  }

  /* ---------- étape 2 : double PIN (fenêtre flottante) ---------- */
  function openStep2() {
    var pin = pinApi();
    if (!pin || typeof pin.openPinBox !== "function") return false;
    return !!pin.openPinBox();
  }

  /* Après succès du facteur 1, la fenêtre double PIN s'ouvre toute seule. */
  function onLogin(ev) {
    var detail = (ev && ev.detail) || {};
    var pinSet = !!detail.pin_set;
    refreshLockState();
    if (pinSet) {
      /* Compte avec PIN : activation de l'accès par les 2 PIN. */
      setTimeout(function () {
        var pin = pinApi();
        if (pin && typeof pin.closeLoginBox === "function") pin.closeLoginBox(false);
        openStep2();
      }, 150);
    }
    /* Sans PIN : la modale de connexion affiche déjà la vue de définition
       des PIN (doSetPinsModal) ; l'événement fame-pin:pins-set ouvre
       ensuite l'étape 2 (voir onPinsSet). */
  }

  function onPinsSet() {
    refreshLockState();
    setTimeout(function () {
      var pin = pinApi();
      if (pin && typeof pin.closeLoginBox === "function") pin.closeLoginBox(false);
      openStep2();
    }, 150);
  }

  function onVerified() {
    setMenuStatus("Accès activé — double PIN vérifiés.");
    refreshLockState();
  }

  function onLogout() {
    stopLockCountdown();
    setMenuStatus("Non connecté.");
  }

  /* ---------- PIN 1 ≠ PIN 2 imposé avant tout envoi ---------- */
  function guardPinVerifyClick(ev) {
    var t = ev.target || ev.srcElement;
    if (!t || !t.closest) return;
    var verifyBtn = t.closest("#fame-pin-modal-verify-btn");
    if (verifyBtn) {
      var pin1 = readGroup("mv1");
      var pin2 = readGroup("mv2");
      if (isPin4(pin1) && isPin4(pin2) && pin1 === pin2) {
        if (ev.preventDefault) ev.preventDefault();
        if (ev.stopPropagation) ev.stopPropagation();
        if (ev.stopImmediatePropagation) ev.stopImmediatePropagation();
        setModalPinStatus("Les deux PIN doivent être différents. Choisissez un PIN 2 différent du PIN 1.");
        return;
      }
      /* Tentative envoyée : réafficher l'état de verrouillage éventuel. */
      setTimeout(refreshLockState, 900);
      return;
    }
    var setPinsBtn = t.closest("#fame-login-setpins-submit");
    if (setPinsBtn) {
      /* Défense en profondeur (doSetPinsModal le vérifie déjà) : */
      var n1 = readGroup("lm-new1");
      var n2 = readGroup("lm-new2");
      if (isPin4(n1) && isPin4(n2) && n1 === n2) {
        if (ev.preventDefault) ev.preventDefault();
        if (ev.stopPropagation) ev.stopPropagation();
        if (ev.stopImmediatePropagation) ev.stopImmediatePropagation();
        setLoginModalStatus("Les deux PIN doivent être différents. Choisissez un PIN 2 différent du PIN 1.");
      }
      return;
    }
    /* Les liens #fame-pin (ex. « Aller à la connexion » de BU) ouvrent
       la fenêtre flottante au lieu de défiler vers une ancre vide. */
    var anchor = t.closest('a[href="#fame-pin"]');
    if (anchor) {
      if (ev.preventDefault) ev.preventDefault();
      openStep1();
    }
  }

  /* ---------- verrouillage : affichage du locked_until serveur ---------- */
  function fmtCountdown(ms) {
    var s = Math.max(0, Math.ceil(ms / 1000));
    var m = Math.floor(s / 60);
    var r = s % 60;
    return (m > 0 ? m + " min " : "") + (r < 10 ? "0" : "") + r + " s";
  }

  function stopLockCountdown() {
    if (lockTimer) { clearInterval(lockTimer); lockTimer = null; }
    lockUntilMs = 0;
    var btn = $("fame-login-open-btn");
    if (btn) btn.disabled = false;
  }

  function startLockCountdown(untilIso) {
    var until = Date.parse(untilIso);
    if (!until || isNaN(until)) return;
    lockUntilMs = until;
    var btn = $("fame-login-open-btn");
    if (btn) btn.disabled = true;
    var tick = function () {
      var left = lockUntilMs - Date.now();
      if (left <= 0) {
        stopLockCountdown();
        setMenuStatus("Verrouillage terminé — vous pouvez réessayer.");
        refreshLockState();
        return;
      }
      setMenuStatus("Compte verrouillé — réessayez dans " + fmtCountdown(left) + ".", true);
    };
    tick();
    stopLockCountdownTimerOnly();
    lockTimer = setInterval(tick, 1000);
  }

  function stopLockCountdownTimerOnly() {
    if (lockTimer) { clearInterval(lockTimer); lockTimer = null; }
  }

  function refreshLockState() {
    var pin = pinApi();
    if (!pin || typeof pin.isLoggedIn !== "function" || !pin.isLoggedIn()) {
      stopLockCountdown();
      return;
    }
    var email = "";
    try { email = pin.getEmail ? pin.getEmail() || "" : ""; } catch (e) { email = ""; }
    if (!email) return;
    var headers = {};
    try { headers = pin.authHeaders ? pin.authHeaders() : {}; } catch (e) { headers = {}; }
    var url = PRIMARY + PIN_STATUS_URL + "?email=" + encodeURIComponent(email);
    var doFetch = function (u) {
      return global.fetch(u, { method: "GET", headers: headers }).then(function (r) {
        return r.json().catch(function () { return null; }).then(function (d) {
          return { ok: r.ok, status: r.status, data: d };
        });
      });
    };
    doFetch(url).then(function (res) {
      if (!res || !res.ok || !res.data) return;
      if (res.data.locked && res.data.locked_until) {
        startLockCountdown(res.data.locked_until);
      } else {
        stopLockCountdown();
      }
    }).catch(function () { /* état indisponible : on garde l'état local */ });
  }

  /* ---------- empreinte digitale dans la fenêtre double PIN ---------- */
  function injectFingerprintButton() {
    try {
      if (!global.FameWebAuthn || typeof global.FameWebAuthn.login !== "function") return;
      if ($("fame-login-float-wa-btn")) return;
      var actions = document.querySelector("#fame-pin-modal-overlay .fame-pin-modal-actions");
      if (!actions) return;
      var btn = document.createElement("button");
      btn.id = "fame-login-float-wa-btn";
      btn.type = "button";
      btn.className = "fame-pin-btn";
      btn.textContent = "Empreinte digitale";
      btn.addEventListener("click", function () {
        try {
          var r = global.FameWebAuthn.login();
          if (r && typeof r.then === "function") {
            r.catch(function () { /* le module empreinte affiche l'erreur */ });
          }
        } catch (e) { /* le module empreinte affiche l'erreur */ }
      });
      actions.appendChild(btn);
    } catch (e) { /* optionnel */ }
  }

  function onWebAuthnLogin() {
    var pin = pinApi();
    if (pin && typeof pin.closePinBox === "function") pin.closePinBox();
    setMenuStatus("Connecté par empreinte digitale.");
  }

  /* ---------- montage ---------- */
  function init(options) {
    app = (options && options.app) || "";
    if (!app) {
      try {
        var s = document.currentScript;
        if (s) app = s.getAttribute("data-app") || "";
      } catch (e) { /* data-app absent */ }
    }
    document.addEventListener("fame-pin:login", onLogin);
    document.addEventListener("fame-pin:pins-set", onPinsSet);
    document.addEventListener("fame-pin:verified", onVerified);
    document.addEventListener("fame-pin:logout", onLogout);
    document.addEventListener("fame-webauthn:login", onWebAuthnLogin);
    /* Capture : intercepte le clic AVANT le vérifieur de fame-pin.js. */
    document.addEventListener("click", guardPinVerifyClick, true);
    /* Bouton empreinte dans la modale PIN dès qu'elle apparaît. */
    if (typeof MutationObserver !== "undefined" && document.body) {
      var obs = new MutationObserver(function () { injectFingerprintButton(); });
      try { obs.observe(document.body, { childList: true, subtree: true }); } catch (e) { /* sans observation */ }
    }
    injectFingerprintButton();
    refreshLockState();
  }

  function autoInit() {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", function () { init(); });
    } else {
      init();
    }
  }

  global.FameLoginFloat = {
    version: VERSION,
    init: init,
    openStep1: openStep1,
    openStep2: openStep2,
    refreshLockState: refreshLockState,
    lockoutSteps: LOCKOUT_STEPS
  };

  autoInit();
})(typeof window !== "undefined" ? window : this);
