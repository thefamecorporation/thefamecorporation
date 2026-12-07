/* fame-pin.js — double vérification par PIN (2e facteur)
 * Module client partagé des 6 applications Fame Software + 4 portails + 5 portails artistes (v1.2.0).
 *
 * v1.1.1 (2026-12-05, demande Steve 10:24 EST) : suppression du doublon
 * de vérification — la saisie des PIN 1 + PIN 2 ne se fait PLUS QUE dans
 * la boîte flottante (modale) : les champs v1/v2, le clavier et le bouton
 * « Vérifier mes PIN » de la section ont été retirés des pages (la
 * section ne garde qu'un bouton « Ouvrir la boîte de vérification » et
 * le bouton « PIN oubliés ? »). verifyPins() accepte désormais les PIN
 * en arguments (appel direct depuis la modale) ; le repli lecture v1/v2
 * est conservé pour compatibilité avec une ancienne page.
 *
 * v1.2.0 (2026-12-05, demande Steve 13:50-13:51 + 14:04 EST) : boîte
 * flottante UNIFIÉE de connexion (une seule modale, comme la boîte PIN
 * v1.1.0) — connexion / inscription / double PIN / empreinte / bêta /
 * VIP / Passer. Auto-ouverture à l'ouverture de la page si non connecté
 * et non skippé (sessionStorage fame-login-skipped-v1) ; la section
 * « Connexion » (#fame-connexion, état + bouton) rouvre la boîte.
 * GROS BOUTONS pour chaque option (>= 56 px, >= 17 px, pleine largeur).
 * Pont PIN <-> WebAuthn : écoute de 'fame-webauthn:login' (état +
 * événement 'fame-login:webauthn') ; l'empreinte n'est proposée que si
 * FameWebAuthn est chargé ET que la section #fame-webauthn existe.
 * VIP honnête : AUCUNE route /api/vip côté serveur, aucun compte VIP
 * n'existe — l'option affiche « VIP bientôt disponible », sans appel
 * réseau, sans code, sans simulation d'accès. Bêta : renvoie vers les
 * formulaires bêta existants du portail Fame Software (signupBeta /
 * mailto) ; AUCUN compteur en direct inventé (le « 6/100 » du portail
 * est une valeur éditoriale figée : 5 IA + Steve, 4 déc. 2026).
 * La vérification des PIN reste déléguée à la boîte PIN existante
 * (openModal) : une seule interface de saisie des PIN (v1.1.1).
 * La définition des PIN depuis la boîte de connexion (premier
 * paramétrage, sans PIN existant) passe par /api/pin/set, comme la
 * section ; la modification de PIN existants reste dans la section.
 *
 * v1.1.0 (2026-12-03, demande Steve 23:18 EST) : boîte flottante de
 * vérification des 2 PIN — la saisie des PIN 1 + PIN 2 se fait dans une
 * modale centrée (position fixed, mobile) qui s'ouvre sur demande
 * (bouton flottant, bouton de la section, ou automatiquement quand une
 * action sensible exige les PIN via elevate()). La modale réutilise la
 * logique de vérification existante (mêmes appels /api/pin/verify, mêmes
 * sessions, mêmes verrouillages). La section reste le point d'entrée et
 * affiche les mêmes messages ; la modale les reflète (statut + compte à
 * rebours de verrouillage).
 *
 * Modèle retenu (spécification Steve 2026-12-03 18:16 EST, implémentée
 * côté serveur en v1.3.19 — code local ~/workspace/fame-server/src/index.js,
 * lignes ~3778-4460, lu le 2026-12-03 ~18:40 EST ; live toujours v1.3.15) :
 *   - PREMIER FACTEUR : compte email + mot de passe (POST /api/accounts/create,
 *     POST /api/accounts/login -> session 15 min, en-tête X-Login-Session).
 *   - DEUXIÈME FACTEUR : DEUX PIN différents de 4 chiffres exactement
 *     (PIN 1 puis PIN 2, dans l'ordre, soumis ensemble ; jamais deux fois
 *     le même — refusé côté serveur 400 pin_must_differ) OU empreinte
 *     digitale enregistrée (WebAuthn v1.3.15 — LIMITE v1.3.19 : l'empreinte
 *     n'est pas encore branchée sur les comptes email, seulement sur les
 *     comptes WB1 / 'admin' ; le chemin PIN 1 + PIN 2, lui, est complet).
 *   - PORTÉE : tous les comptes clients (rôle 'client'), owner / Steve
 *     (rôle 'owner') et VIP (rôle 'vip'). Rôle 'client' : inscription
 *     libre ; 'owner' / 'vip' : créés par l'admin (X-Admin-Token).
 *
 * Contrat serveur VÉRIFIÉ sur le code local v1.3.19 (pas sur le live,
 * qui est en v1.3.15 et ne connaît pas ces routes) :
 *   POST /api/accounts/create {email, password, role?} -> 201
 *       {account_id, email, role, pin_set:false, message}
 *   POST /api/accounts/login  {email, password} -> 200
 *       {token, account_id, email, role, pin_set, expires_at,
 *        expires_in_seconds:900, message} (session 15 min)
 *   POST /api/pin/set    {email, pin1, pin2, current_pin1?, current_pin2?}
 *       + X-Login-Session (propre session) ou X-Admin-Token
 *       -> 201 (création) / 200 (modification)
 *       {pin_set, pin1_set, pin2_set, email, role, created, message}
 *   POST /api/pin/verify {email, pin1, pin2} + X-Login-Session (propre
 *       session seulement — le jeton admin ne vérifie pas les PIN d'autrui)
 *       -> 200 {token, account_id, email, role, expires_at,
 *       expires_in_seconds:900, bound_to:'login-session', message}
 *       (jeton de session élevée 15 min, en-tête X-Pin-Session, lié à la
 *       session de connexion : il tombe avec elle)
 *   POST /api/pin/reset  {email} + X-Admin-Token (admin seul)
 *       -> 200 {reset:true, email, role, message}
 *   GET  /api/pin/status?email=... + X-Login-Session ou X-Admin-Token
 *       -> 200 {email, role, pin_set, pin1_set, pin2_set, locked,
 *       locked_until, failed_attempts}
 * Verrouillage (compteur PARTAGÉ connexion + PIN, par compte) : 5 échecs
 * -> 5 min, 7 -> 15 min, 10 et plus -> 60 min ; pendant le verrouillage,
 * 429 account_locked (en-tête retry-after). Un succès remet le compteur
 * à zéro. Plafond global : 30 appels / IP / 10 min.
 * Erreurs : invalid_email / invalid_password (mot de passe >= 8 car.) /
 * invalid_pin (chaque PIN exactement 4 chiffres) / pin_must_differ /
 * invalid_current_pin / invalid_credentials (401 générique, sans dire
 * si le courriel existe) / account_not_found (404) / pin_not_found (404)
 * / account_exists (409) / account_locked (429).
 *
 * Écarts avec le design v2 (design-pin.md § 10, contrat « proposé ») :
 * le client suit le SERVEUR, pas la proposition — /api/auth/* n'existe
 * pas (c'est /api/accounts/*), pas de /api/pin/step-up (la vérification
 * émet directement la session élevée 15 min), pas de DELETE /api/pin,
 * pas de /api/pin/reset/begin|finish (réinitialisation admin directe),
 * pas de /api/pin/unlock, pas de règles anti-PIN-faibles côté serveur
 * (seuls « 4 chiffres » et « PIN 1 ≠ PIN 2 » sont imposés), pas de
 * champs pin*_confirm côté serveur (la confirmation est vérifiée côté
 * client avant l'envoi). Voir implementation-client-pin.md § 2.
 *
 * Sécurité côté client (principe absolu) : aucun mot de passe ni PIN
 * n'est stocké, journalisé ni renvoyé — seuls les jetons de session
 * (15 min) vivent en sessionStorage. Les PIN / mots de passe ne vivent
 * qu'en mémoire le temps de l'envoi, puis les variables et les champs
 * sont effacés. Transmission en HTTPS, corps JSON uniquement, jamais
 * dans l'URL. Les PIN ne sont jamais affichés en clair (type=password,
 * masquage immédiat, pas d'aperçu fugace).
 *
 * Utilisation : charger ce fichier APRES assets/fame-webauthn.js (ou
 * seul sur les portails), puis :
 *   <script>window.FamePin && FamePin.init({app:"wb1"});</script>
 * La section #fame-pin est toujours affichée (jamais de formulaire
 * mort) : sans compte, elle propose la création de compte (email +
 * mot de passe) ; sans serveur PIN (live v1.3.15), elle l'indique
 * clairement et désactive les envois.
 */
(function (global) {
  "use strict";

  var PRIMARY = "https://fame-server.thastevefame.workers.dev";
  var LOGIN_KEY = "fame-pin-login-token";
  var LOGIN_EMAIL_KEY = "fame-pin-login-email";
  var LOGIN_EXP_KEY = "fame-pin-login-expires";
  var STEPUP_KEY = "fame-pin-stepup-token";
  var STEPUP_EXP_KEY = "fame-pin-stepup-expires";
  var DEFAULT_TIMEOUT_MS = 10000;

  /* ---------- i18n : français par défaut, anglais si <html lang="en"> ---------- */
  var STR = {
    fr: {
      checking: "Vérification de la disponibilité de la double vérification…",
      notEnabled: "La double vérification par PIN n'est pas encore activée sur le serveur (version en ligne antérieure à la v1.3.19). Vos comptes et votre connexion actuelle restent disponibles — réessayez après la mise à jour du serveur.",
      serverUnreachable: "Impossible de joindre le serveur. Vérifiez votre connexion, puis réessayez.",
      retry: "Réessayer",
      loggedInAs: "Connecté : ",
      logout: "Se déconnecter",
      invalidEmail: "Indiquez un courriel valide.",
      passwordShort: "Le mot de passe doit contenir au moins 8 caractères.",
      passwordMismatch: "La confirmation du mot de passe ne correspond pas.",
      pinIncomplete: "Saisissez les 4 chiffres de chaque PIN.",
      pin1ConfirmMismatch: "La confirmation du PIN 1 ne correspond pas à la première saisie.",
      pin2ConfirmMismatch: "La confirmation du PIN 2 ne correspond pas à la première saisie.",
      pinsMustDiffer: "Les deux PIN doivent être différents : le PIN 1 et le PIN 2 ne peuvent pas être identiques.",
      currentPinsRequired: "Des PIN existent déjà : indiquez vos PIN actuels (PIN 1 et PIN 2) pour les modifier.",
      accountCreated: "Compte créé. Connectez-vous, puis définissez vos deux PIN.",
      accountExists: "Un compte existe déjà pour ce courriel — connectez-vous.",
      loginOkNoPin: "Connexion réussie. Définissez vos deux PIN (PIN 1 puis PIN 2, différents) avant toute action sensible.",
      loginOkPin: "Connexion réussie. Vérifiez vos deux PIN pour les actions sensibles.",
      loginFail: "Courriel ou mot de passe incorrect.",
      pinsSet: "PIN 1 et PIN 2 définis (différents). Double vérification active.",
      pinsChanged: "PIN 1 et PIN 2 modifiés (PIN 1 ≠ PIN 2).",
      pinVerified: "PIN 1 et PIN 2 vérifiés (double vérification réussie). Session élevée : 15 minutes.",
      pinWrong: "PIN incorrect.",
      pinWrongAttempts: "PIN incorrect. Essai(s) restant(s) avant verrouillage : ",
      resetOk: "PIN réinitialisés (PIN 1 et PIN 2 supprimés). Le titulaire peut redéfinir ses PIN après connexion.",
      resetNeedsAdmin: "Seul l'administrateur (Steve) peut réinitialiser les PIN. Contactez-le par votre canal habituel : il réinitialisera vos PIN, puis vous pourrez en définir de nouveaux après connexion.",
      lockedUntil: "Compte verrouillé jusqu'à ",
      lockedRetryIn: "Réessayez dans ",
      loggedOut: "Déconnecté. Votre session de connexion et votre session élevée sont fermées sur cet appareil.",
      elevatePrompt: "Vérifiez vos deux PIN pour autoriser cette action sensible.",
      elevateOk: "Vérification réussie — l'action sensible peut continuer.",
      elevateCancelled: "Vérification annulée : l'action sensible n'a pas été autorisée.",
      networkError: "Impossible de joindre le serveur. Vérifiez votre connexion et réessayez.",
      genericError: "Une erreur est survenue. Réessayez.",
      showToken: "Afficher le jeton",
      hideToken: "Masquer le jeton",
      modalTitle: "Vérifiez vos deux PIN",
      modalNote: "Saisissez votre PIN 1 puis votre PIN 2 (4 chiffres chacun). Après 5 échecs, le compte est verrouillé 5 minutes.",
      modalVerify: "Vérifier mes PIN",
      modalClose: "Fermer",
      openFloating: "Ouvrir la boîte de vérification",
      floatingVerify: "Vérifier mes PIN",
      loginTitle: "Connexion",
      loginLede: "Connectez-vous à votre compte Fame Software, créez-en un, ou passez sans vous connecter.",
      loginMenuLogin: "Se connecter",
      loginMenuSignup: "Créer un compte",
      loginMenuFingerprint: "Se connecter par empreinte",
      loginMenuVerifyPin: "Vérifier mes PIN",
      loginMenuBeta: "Devenir bêta-testeur",
      loginMenuVip: "Entrer VIP",
      loginMenuSkip: "Passer",
      loginClose: "Fermer",
      loginBack: "Retour",
      loginSubmit: "Se connecter",
      loginSignupSubmit: "Créer mon compte",
      loginEmail: "Courriel",
      loginPassword: "Mot de passe (8 caractères minimum)",
      loginPasswordCurrent: "Mot de passe",
      loginPasswordConfirm: "Confirmer le mot de passe",
      loginFingerprintHint: "Suivez les instructions d'empreinte sur votre appareil…",
      loginFingerprintUnavailable: "L'empreinte n'est pas disponible sur ce site pour le moment : connectez-vous avec votre courriel et votre mot de passe.",
      loginVipSoon: "VIP bientôt disponible — aucun compte VIP n'existe encore côté serveur. Les comptes VIP sont créés par Steve (administrateur) ; revenez quand l'accès VIP sera ouvert.",
      loginBetaNote: "L'inscription bêta se fait sur le portail Fame Software.",
      loginSectionTitle: "Connexion",
      loginSectionLoggedOut: "Vous n'êtes pas connecté.",
      loginSectionOpen: "Ouvrir la boîte de connexion",
      loginSectionFingerprint: "Session par empreinte active sur cet appareil.",
      loginSetPinsTitle: "Définir mes deux PIN",
      loginSetPinsLede: "Choisissez deux PIN différents de 4 chiffres : ils protègent vos actions sensibles.",
      loginSetPinsSubmit: "Définir mes deux PIN",
      loginLater: "Plus tard",
      loginSkipNote: "Vous pouvez passer sans vous connecter : la boîte ne s'ouvrira plus pendant cette visite. La section « Connexion » ci-dessous permet de la rouvrir à tout moment."
    },
    en: {
      checking: "Checking whether two-factor PIN verification is available…",
      notEnabled: "Two-factor PIN verification is not enabled on the server yet (live version is older than v1.3.19). Your accounts and current login still work — please try again after the server update.",
      serverUnreachable: "Cannot reach the server. Check your connection, then try again.",
      retry: "Try again",
      loggedInAs: "Signed in as: ",
      logout: "Sign out",
      invalidEmail: "Enter a valid email address.",
      passwordShort: "The password must be at least 8 characters long.",
      passwordMismatch: "The password confirmation does not match.",
      pinIncomplete: "Enter all 4 digits of each PIN.",
      pin1ConfirmMismatch: "The PIN 1 confirmation does not match the first entry.",
      pin2ConfirmMismatch: "The PIN 2 confirmation does not match the first entry.",
      pinsMustDiffer: "The two PINs must be different: PIN 1 and PIN 2 cannot be identical.",
      currentPinsRequired: "PINs already exist: enter your current PINs (PIN 1 and PIN 2) to change them.",
      accountCreated: "Account created. Sign in, then set your two PINs.",
      accountExists: "An account already exists for this email — please sign in.",
      loginOkNoPin: "Signed in. Set your two PINs (PIN 1 then PIN 2, different) before any sensitive action.",
      loginOkPin: "Signed in. Verify your two PINs for sensitive actions.",
      loginFail: "Incorrect email or password.",
      pinsSet: "PIN 1 and PIN 2 set (different). Two-factor verification is active.",
      pinsChanged: "PIN 1 and PIN 2 changed (PIN 1 ≠ PIN 2).",
      pinVerified: "PIN 1 and PIN 2 verified (two-factor verification passed). Elevated session: 15 minutes.",
      pinWrong: "Incorrect PIN.",
      pinWrongAttempts: "Incorrect PIN. Attempts left before lockout: ",
      resetOk: "PINs reset (PIN 1 and PIN 2 deleted). The account holder can set new PINs after signing in.",
      resetNeedsAdmin: "Only the administrator (Steve) can reset PINs. Contact him through your usual channel: he will reset your PINs, then you can set new ones after signing in.",
      lockedUntil: "Account locked until ",
      lockedRetryIn: "Try again in ",
      loggedOut: "Signed out. Your login session and elevated session are closed on this device.",
      elevatePrompt: "Verify your two PINs to allow this sensitive action.",
      elevateOk: "Verification passed — the sensitive action may proceed.",
      elevateCancelled: "Verification cancelled: the sensitive action was not allowed.",
      networkError: "Cannot reach the server. Check your connection and try again.",
      genericError: "An error occurred. Please try again.",
      showToken: "Show token",
      hideToken: "Hide token",
      modalTitle: "Verify your two PINs",
      modalNote: "Enter your PIN 1 then your PIN 2 (4 digits each). After 5 failures, the account is locked for 5 minutes.",
      modalVerify: "Verify my PINs",
      modalClose: "Close",
      openFloating: "Open the verification box",
      floatingVerify: "Verify my PINs",
      loginTitle: "Sign in",
      loginLede: "Sign in to your Fame Software account, create one, or continue without signing in.",
      loginMenuLogin: "Sign in",
      loginMenuSignup: "Create an account",
      loginMenuFingerprint: "Sign in with fingerprint",
      loginMenuVerifyPin: "Verify my PINs",
      loginMenuBeta: "Become a beta tester",
      loginMenuVip: "Enter VIP",
      loginMenuSkip: "Skip",
      loginClose: "Close",
      loginBack: "Back",
      loginSubmit: "Sign in",
      loginSignupSubmit: "Create my account",
      loginEmail: "Email",
      loginPassword: "Password (at least 8 characters)",
      loginPasswordCurrent: "Password",
      loginPasswordConfirm: "Confirm password",
      loginFingerprintHint: "Follow the fingerprint instructions on your device…",
      loginFingerprintUnavailable: "Fingerprint is not available on this site yet: please sign in with your email and password.",
      loginVipSoon: "VIP coming soon — no VIP account exists on the server yet. VIP accounts are created by Steve (administrator); come back when VIP access opens.",
      loginBetaNote: "Beta sign-up happens on the Fame Software portal.",
      loginSectionTitle: "Sign in",
      loginSectionLoggedOut: "You are not signed in.",
      loginSectionOpen: "Open the sign-in box",
      loginSectionFingerprint: "Fingerprint session active on this device.",
      loginSetPinsTitle: "Set my two PINs",
      loginSetPinsLede: "Choose two different 4-digit PINs: they protect your sensitive actions.",
      loginSetPinsSubmit: "Set my two PINs",
      loginLater: "Later",
      loginSkipNote: "You can skip without signing in: the box will not open again during this visit. The “Sign in” section below reopens it at any time."
    }
  };
  function lang() {
    try {
      return (document.documentElement && document.documentElement.lang === "en") ? "en" : "fr";
    } catch (e) { return "fr"; }
  }
  function t(key) { return (STR[lang()] && STR[lang()][key]) || STR.fr[key] || key; }

  /* ---------- utilitaires ---------- */
  function trim(s) { return String(s == null ? "" : s).replace(/^\s+|\s+$/g, ""); }
  function isEmail(s) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s); }
  function isPin(s) { return /^\d{4}$/.test(s); }
  function store(key, value) {
    try {
      if (value) sessionStorage.setItem(key, value);
      else sessionStorage.removeItem(key);
    } catch (e) { /* stockage indisponible : mémoire seulement */ }
    mem[key] = value || "";
  }
  var mem = {};
  function readStored(key) {
    if (mem[key]) return mem[key];
    try { return sessionStorage.getItem(key) || ""; } catch (e) { return ""; }
  }
  function wipe(value) { return ""; } // les secrets ne sont jamais conservés

  /* ---------- appels serveur (via Fame.fetchRaw quand dispo, comme WebAuthn) ---------- */
  function api(path, opts) {
    opts = opts || {};
    var headers = { "Content-Type": "application/json" };
    var auth = authHeaders();
    for (var k in auth) headers[k] = auth[k];
    if (opts.headers) for (var k2 in opts.headers) headers[k2] = opts.headers[k2];
    var body = opts.body != null ? JSON.stringify(opts.body) : undefined;
    if (global.Fame && typeof global.Fame.fetchRaw === "function") {
      return global.Fame.fetchRaw(path, {
        method: opts.method || "GET",
        headers: headers,
        body: body,
        timeoutMs: opts.timeoutMs || DEFAULT_TIMEOUT_MS
      }).then(function (out) { return out.response; });
    }
    var ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, opts.timeoutMs || DEFAULT_TIMEOUT_MS) : null;
    return fetch(PRIMARY + path, {
      method: opts.method || "GET",
      headers: headers,
      body: body,
      signal: ctrl ? ctrl.signal : undefined
    }).then(function (r) { if (timer) clearTimeout(timer); return r; });
  }
  function apiJSON(path, opts) {
    return api(path, opts).then(function (r) {
      return r.json().catch(function () { return null; }).then(function (data) {
        return { status: r.status, ok: r.ok, data: data, headers: r.headers };
      });
    });
  }
  function serverError(res, fallback) {
    var e = new Error((res.data && (res.data.message || res.data.error)) || fallback);
    e.status = res.status;
    e.code = res.data && res.data.error;
    if (res.data && res.data.message) e.serverMessage = res.data.message;
    if (res.data) {
      if (res.data.locked_until) e.lockedUntil = res.data.locked_until;
      if (typeof res.data.failed_attempts === "number") e.failedAttempts = res.data.failed_attempts;
    }
    return e;
  }
  function errMessage(err, context) {
    if (err && err.serverMessage) return err.serverMessage;
    if (err && err.status === 404) {
      return "La double vérification par PIN n'est pas encore activée sur le serveur. Réessayez après la mise à jour du serveur.";
    }
    if (err && err.status === 429) {
      return "Trop de tentatives échouées : le compte est verrouillé. Réessayez plus tard.";
    }
    if (err && err.status) {
      return "Le serveur a répondu par une erreur (HTTP " + err.status + "). Réessayez dans un instant.";
    }
    if (err && (err.name === "TypeError" || err.message === "network")) {
      return t("networkError");
    }
    if (err && err.message) return err.message;
    return t("genericError") + " (" + (context || "PIN") + ")";
  }

  /* ---------- sessions (jetons seulement, jamais de secret) ---------- */
  var externalAuth = null;
  function setExternalAuth(a) {
    externalAuth = a || null;
    refreshResetVisibility();
  }
  function authHeaders() {
    var h = {};
    var lt = readStored(LOGIN_KEY);
    if (lt) h["X-Login-Session"] = lt;
    var st = readStored(STEPUP_KEY);
    if (st) h["X-Pin-Session"] = st;
    if (externalAuth && externalAuth.adminToken) h["X-Admin-Token"] = externalAuth.adminToken;
    return h;
  }
  function getEmail() { return readStored(LOGIN_EMAIL_KEY); }
  function isLoggedIn() {
    var exp = Number(readStored(LOGIN_EXP_KEY) || 0);
    if (readStored(LOGIN_KEY) && (!exp || Date.now() < exp)) return true;
    if (readStored(LOGIN_KEY) && exp && Date.now() >= exp) logoutLocal();
    return false;
  }
  function isElevated() {
    var exp = Number(readStored(STEPUP_EXP_KEY) || 0);
    if (readStored(STEPUP_KEY) && (!exp || Date.now() < exp)) return true;
    if (readStored(STEPUP_KEY) && exp && Date.now() >= exp) {
      store(STEPUP_KEY, ""); store(STEPUP_EXP_KEY, "");
    }
    return false;
  }
  function logoutLocal() {
    store(LOGIN_KEY, ""); store(LOGIN_EMAIL_KEY, ""); store(LOGIN_EXP_KEY, "");
    store(STEPUP_KEY, ""); store(STEPUP_EXP_KEY, "");
  }

  /* ---------- état ---------- */
  var cfg = { app: "", portal: false };
  var els = {};
  var enabled = null; // null = en cours de vérification, true/false ensuite
  var pinSet = false;
  var lockedUntil = null;
  var elevateResolver = null;
  var countdownTimer = null;

  /* ---------- boîte flottante (v1.1.0) ---------- */
  var modalEls = null;      // {overlay, dialog, status, verifyBtn, closeBtn, trigger}
  var modalOpen = false;
  var modalFromElevate = false;
  var modalVerifying = false;

  function setModalStatus(msg, isError) {
    if (modalEls && modalEls.status) {
      modalEls.status.textContent = msg || "";
      modalEls.status.className = "fame-pin-status" + (isError ? " error" : "");
    }
  }

  function setStatus(msg, isError) {
    if (els.status) {
      els.status.textContent = msg || "";
      els.status.className = "fame-pin-status" + (isError ? " error" : "");
    }
    // La boîte flottante reflète exactement les messages de la section.
    if (modalEls) setModalStatus(msg, isError);
    if (modalOpen && msg === t("pinVerified")) {
      // Vérification réussie (par la boîte) : la boîte se referme, la
      // session élevée est active.
      modalVerifying = false;
      closeModal(false);
    } else if (modalOpen && modalVerifying && isError) {
      // Échec de vérification : on vide les cases de la boîte et on
      // remet le focus au début.
      modalVerifying = false;
      clearGroup("mv1"); clearGroup("mv2");
      focusFirstBox("mv1");
    }
  }
  function setBusy(busy) {
    [els.createAccountBtn, els.loginBtn, els.setBtn, els.verifyBtn, els.resetBtn, els.elevateBtn].forEach(function (b) {
      if (b) b.disabled = !!busy || enabled === false;
    });
    if (modalEls && modalEls.verifyBtn) modalEls.verifyBtn.disabled = !!busy || enabled === false || !!lockedUntil;
  }

  /* ---------- groupes de 4 cases PIN ---------- */
  function groupInputs(name) {
    var group = document.querySelector('[data-fame-pin-group="' + name + '"]');
    if (!group) return [];
    var inputs = group.querySelectorAll("input.fame-pin-box");
    var out = [];
    for (var i = 0; i < inputs.length; i++) out.push(inputs[i]);
    return out;
  }
  function readGroup(name) {
    var v = "";
    groupInputs(name).forEach(function (inp) { v += inp.value; });
    return v;
  }
  function clearGroup(name) {
    groupInputs(name).forEach(function (inp) { inp.value = ""; });
  }
  function clearPanelGroups(panel) {
    if (!panel) return;
    var groups = panel.querySelectorAll("[data-fame-pin-group]");
    for (var i = 0; i < groups.length; i++) {
      clearGroup(groups[i].getAttribute("data-fame-pin-group"));
    }
  }
  function focusFirstBox(name) {
    var inputs = groupInputs(name);
    if (inputs.length) inputs[0].focus();
  }
  function wireGroup(name) {
    var inputs = groupInputs(name);
    inputs.forEach(function (inp, idx) {
      inp.addEventListener("input", function () {
        var v = inp.value.replace(/\D/g, "");
        inp.value = v.slice(-1);
        if (v && idx + 1 < inputs.length) inputs[idx + 1].focus();
      });
      inp.addEventListener("keydown", function (ev) {
        if (ev.key === "Backspace" && !inp.value && idx > 0) {
          ev.preventDefault();
          inputs[idx - 1].focus();
          inputs[idx - 1].value = "";
        }
        if (ev.key === "ArrowLeft" && idx > 0) inputs[idx - 1].focus();
        if (ev.key === "ArrowRight" && idx + 1 < inputs.length) inputs[idx + 1].focus();
      });
      inp.addEventListener("paste", function (ev) {
        var text = "";
        try { text = (ev.clipboardData || window.clipboardData).getData("text") || ""; } catch (e) { text = ""; }
        var digits = text.replace(/\D/g, "");
        if (!digits) return;
        ev.preventDefault();
        // Coller 4 chiffres remplit le groupe ; coller 8 chiffres remplit
        // les deux groupes du panneau (PIN 1 puis PIN 2).
        var panel = inp.closest("[data-fame-pin-panel]");
        if (digits.length >= 8 && panel) {
          var groups = panel.querySelectorAll("[data-fame-pin-group]");
          var g1 = groups[0] ? groupInputs(groups[0].getAttribute("data-fame-pin-group")) : [];
          var g2 = groups[1] ? groupInputs(groups[1].getAttribute("data-fame-pin-group")) : [];
          for (var i = 0; i < 4; i++) {
            if (g1[i]) g1[i].value = digits[i] || "";
            if (g2[i]) g2[i].value = digits[i + 4] || "";
          }
          if (g2[3]) g2[3].focus();
          return;
        }
        for (var j = 0; j < inputs.length; j++) inputs[j].value = digits[j] || "";
        var last = Math.min(digits.length, inputs.length) - 1;
        if (inputs[last]) inputs[last].focus();
      });
      inp.addEventListener("focus", function () { inp.select(); });
    });
  }
  function wireKeypad(containerId, panelEl) {
    var container = document.getElementById(containerId);
    if (!container || !panelEl) return;
    var keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "C", "0", "⌫"];
    keys.forEach(function (key) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "fame-pin-key";
      btn.textContent = key;
      btn.setAttribute("aria-label", key === "⌫" ? "Effacer un chiffre" : key === "C" ? "Tout effacer" : "Chiffre " + key);
      btn.addEventListener("click", function () {
        var boxes = panelEl.querySelectorAll("input.fame-pin-box");
        if (key === "C") { clearPanelGroups(panelEl); focusFirstBoxInPanel(panelEl); return; }
        if (key === "⌫") {
          for (var i = boxes.length - 1; i >= 0; i--) {
            if (boxes[i].value) { boxes[i].value = ""; boxes[i].focus(); return; }
          }
          return;
        }
        var active = document.activeElement;
        var target = null;
        if (active && active.classList && active.classList.contains("fame-pin-box") && panelEl.contains(active)) {
          target = active;
        } else {
          for (var j = 0; j < boxes.length; j++) {
            if (!boxes[j].value) { target = boxes[j]; break; }
          }
        }
        if (!target) return;
        target.value = key;
        var all = Array.prototype.slice.call(boxes);
        var idx = all.indexOf(target);
        if (idx >= 0 && idx + 1 < all.length) all[idx + 1].focus();
      });
      container.appendChild(btn);
    });
  }
  function focusFirstBoxInPanel(panel) {
    if (!panel) return;
    var first = panel.querySelector("input.fame-pin-box");
    if (first) first.focus();
  }

  /* ---------- verrouillage : compte à rebours ---------- */
  function showLock(lockedUntilIso) {
    lockedUntil = lockedUntilIso || null;
    if (els.lockedPanel) els.lockedPanel.hidden = !lockedUntil;
    if (els.verifyPanel && lockedUntil) els.verifyPanel.hidden = true;
    if (els.createPanel && lockedUntil) els.createPanel.hidden = true;
    // La boîte flottante reste affichable pendant le verrouillage :
    // son bouton de vérification est désactivé et son statut affiche
    // le même compte à rebours que la section.
    if (modalEls && modalEls.verifyBtn) modalEls.verifyBtn.disabled = !!lockedUntil;
    startCountdown();
  }
  function hideLock() {
    lockedUntil = null;
    if (els.lockedPanel) els.lockedPanel.hidden = true;
    if (modalEls && modalEls.verifyBtn) modalEls.verifyBtn.disabled = false;
    stopCountdown();
  }
  function startCountdown() {
    stopCountdown();
    var tick = function () {
      if (!lockedUntil || !els.countdown) { stopCountdown(); return; }
      var ms = new Date(lockedUntil).getTime() - Date.now();
      if (ms <= 0) {
        stopCountdown();
        hideLock();
        setStatus("");
        refreshStatus();
        return;
      }
      var total = Math.ceil(ms / 1000);
      var min = Math.floor(total / 60);
      var sec = total % 60;
      els.countdown.textContent = (min > 0 ? min + " min " : "") + sec + " s";
      // Même compte à rebours dans la boîte flottante, quand elle est ouverte.
      if (modalOpen) {
        var until = "";
        try { until = new Date(lockedUntil).toLocaleTimeString(lang() === "en" ? "en-CA" : "fr-CA", { hour: "2-digit", minute: "2-digit" }); } catch (e) { until = ""; }
        setModalStatus(t("lockedUntil") + until + " — " + t("lockedRetryIn") + els.countdown.textContent + ".", true);
      }
    };
    tick();
    countdownTimer = setInterval(tick, 1000);
  }
  function stopCountdown() {
    if (countdownTimer) { clearInterval(countdownTimer); countdownTimer = null; }
  }

  /* ---------- affichage selon l'état ---------- */
  function refreshUI() {
    var loggedIn = isLoggedIn();
    if (els.serverNote) els.serverNote.hidden = enabled !== false;
    if (els.accountPanel) els.accountPanel.hidden = loggedIn || enabled === false;
    if (els.formsPanel) els.formsPanel.hidden = !loggedIn;
    if (els.loggedInLine) {
      els.loggedInLine.hidden = !loggedIn;
      if (loggedIn && els.currentEmail) els.currentEmail.textContent = getEmail();
    }
    if (loggedIn) {
      if (els.createPanel) els.createPanel.hidden = pinSet || !!lockedUntil;
      if (els.currentPinsBlock) els.currentPinsBlock.hidden = !pinSet;
      if (els.verifyPanel) els.verifyPanel.hidden = !pinSet || !!lockedUntil;
      if (els.elevateBlock) els.elevateBlock.hidden = !pinSet;
    }
    refreshResetVisibility();
    setBusy(false);
    refreshTrigger();
    refreshLoginSection();
  }
  function refreshResetVisibility() {
    var admin = !!(externalAuth && externalAuth.adminToken);
    if (els.resetAdminBlock) els.resetAdminBlock.hidden = !admin;
    if (els.resetHint) els.resetHint.hidden = admin;
  }

  /* ---------- flux : compte ---------- */
  function createAccount() {
    var email = trim(els.emailNew ? els.emailNew.value : "");
    var password = els.passwordNew ? els.passwordNew.value : "";
    var confirm = els.passwordConfirm ? els.passwordConfirm.value : "";
    if (!isEmail(email)) { setStatus(t("invalidEmail"), true); if (els.emailNew) els.emailNew.focus(); return; }
    if (password.length < 8) { setStatus(t("passwordShort"), true); if (els.passwordNew) els.passwordNew.focus(); return; }
    if (password !== confirm) { setStatus(t("passwordMismatch"), true); if (els.passwordConfirm) els.passwordConfirm.focus(); return; }
    setBusy(true);
    setStatus("");
    apiJSON("/api/accounts/create", { method: "POST", body: { email: email, password: password } })
      .then(function (res) {
        password = wipe(password); confirm = wipe(confirm);
        if (els.passwordNew) els.passwordNew.value = "";
        if (els.passwordConfirm) els.passwordConfirm.value = "";
        if (!res.ok || !res.data) throw serverError(res, "Création du compte impossible.");
        setStatus(t("accountCreated"));
        if (els.email) els.email.value = email;
        if (els.password) els.password.focus();
      })
      .catch(function (err) {
        password = wipe(password); confirm = wipe(confirm);
        if (els.passwordNew) els.passwordNew.value = "";
        if (els.passwordConfirm) els.passwordConfirm.value = "";
        if (err && err.status === 409) setStatus(t("accountExists"), true);
        else if (err && err.code === "invalid_password") setStatus(t("passwordShort"), true);
        else if (err && err.code === "invalid_email") setStatus(t("invalidEmail"), true);
        else setStatus(errMessage(err, "création de compte"), true);
      })
      .then(function () { setBusy(false); });
  }

  function login() {
    var email = trim(els.email ? els.email.value : "");
    var password = els.password ? els.password.value : "";
    if (!isEmail(email)) { setStatus(t("invalidEmail"), true); if (els.email) els.email.focus(); return; }
    if (!password) { setStatus(t("loginFail"), true); if (els.password) els.password.focus(); return; }
    setBusy(true);
    setStatus("");
    apiJSON("/api/accounts/login", { method: "POST", body: { email: email, password: password } })
      .then(function (res) {
        password = wipe(password);
        if (els.password) els.password.value = "";
        if (!res.ok || !res.data) throw serverError(res, "Connexion impossible.");
        var token = res.data.token || "";
        if (!token) throw new Error("Le serveur n'a pas renvoyé de jeton de session.");
        store(LOGIN_KEY, token);
        store(LOGIN_EMAIL_KEY, res.data.email || email);
        var exp = res.data.expires_at ? new Date(res.data.expires_at).getTime() : Date.now() + 15 * 60 * 1000;
        store(LOGIN_EXP_KEY, String(exp));
        store(STEPUP_KEY, ""); store(STEPUP_EXP_KEY, "");
        pinSet = !!res.data.pin_set;
        hideLock();
        setStatus(pinSet ? t("loginOkPin") : t("loginOkNoPin"));
        refreshUI();
        if (!pinSet) focusFirstBox("new1");
        else refreshStatus();
        try {
          document.dispatchEvent(new CustomEvent("fame-pin:login", {
            detail: { app: cfg.app, email: res.data.email || email, role: res.data.role || null, pin_set: pinSet }
          }));
        } catch (e) { /* anciens navigateurs */ }
      })
      .catch(function (err) {
        password = wipe(password);
        if (els.password) els.password.value = "";
        if (err && err.status === 429) {
          if (err.lockedUntil) showLock(err.lockedUntil);
          setStatus(errMessage(err, "connexion"), true);
        } else if (err && err.status === 401) {
          /* Le serveur renvoie 401 (et non 429) sur l'échec qui
             DÉCLENCHE le verrouillage, avec locked_until : l'écran
             de verrouillage doit apparaître dès cet échec. */
          if (err.lockedUntil) { showLock(err.lockedUntil); setStatus(errMessage(err, "connexion"), true); }
          else setStatus(t("loginFail"), true);
        } else setStatus(errMessage(err, "connexion"), true);
      })
      .then(function () { setBusy(false); });
  }

  function logout() {
    if (modalOpen) closeModal(false);
    logoutLocal();
    pinSet = false;
    hideLock();
    if (els.resetPanel) els.resetPanel.hidden = true;
    clearPanelGroups(els.createPanel);
    clearPanelGroups(els.verifyPanel);
    setStatus(t("loggedOut"));
    refreshUI();
    try {
      document.dispatchEvent(new CustomEvent("fame-pin:logout", { detail: { app: cfg.app } }));
    } catch (e) { /* anciens navigateurs */ }
  }

  /* ---------- flux : PIN ---------- */
  function setPins() {
    var email = getEmail();
    if (!email) { setStatus(t("loginFail"), true); return; }
    var pin1 = readGroup("new1");
    var pin1c = readGroup("new1c");
    var pin2 = readGroup("new2");
    var pin2c = readGroup("new2c");
    if (!isPin(pin1) || !isPin(pin1c) || !isPin(pin2) || !isPin(pin2c)) {
      setStatus(t("pinIncomplete"), true);
      return;
    }
    if (pin1 !== pin1c) { setStatus(t("pin1ConfirmMismatch"), true); clearGroup("new1c"); focusFirstBox("new1c"); return; }
    if (pin2 !== pin2c) { setStatus(t("pin2ConfirmMismatch"), true); clearGroup("new2c"); focusFirstBox("new2c"); return; }
    if (pin1 === pin2) { setStatus(t("pinsMustDiffer"), true); clearGroup("new2"); clearGroup("new2c"); focusFirstBox("new2"); return; }
    var body = { email: email, pin1: pin1, pin2: pin2 };
    var changing = pinSet;
    if (changing) {
      var cur1 = readGroup("cur1");
      var cur2 = readGroup("cur2");
      if (!isPin(cur1) || !isPin(cur2)) { setStatus(t("currentPinsRequired"), true); return; }
      body.current_pin1 = cur1;
      body.current_pin2 = cur2;
    }
    setBusy(true);
    setStatus("");
    apiJSON("/api/pin/set", { method: "POST", body: body })
      .then(function (res) {
        pin1 = wipe(pin1); pin1c = wipe(pin1c); pin2 = wipe(pin2); pin2c = wipe(pin2c);
        body.current_pin1 = body.current_pin1 ? wipe(body.current_pin1) : undefined;
        body.current_pin2 = body.current_pin2 ? wipe(body.current_pin2) : undefined;
        clearPanelGroups(els.createPanel);
        if (!res.ok || !res.data) throw serverError(res, "Définition des PIN impossible.");
        var created = res.data.created !== false && !changing;
        pinSet = true;
        hideLock();
        setStatus(created ? t("pinsSet") : t("pinsChanged"));
        refreshUI();
        // v1.1.1 : après définition des PIN, proposer la boîte de
        // vérification (la section n'a plus de cases v1/v2).
        var openModalBtn = document.getElementById("fame-pin-open-modal-btn");
        if (openModalBtn) openModalBtn.focus();
        try {
          document.dispatchEvent(new CustomEvent("fame-pin:pins-set", {
            detail: { app: cfg.app, email: email, created: created }
          }));
        } catch (e) { /* anciens navigateurs */ }
      })
      .catch(function (err) {
        pin1 = wipe(pin1); pin1c = wipe(pin1c); pin2 = wipe(pin2); pin2c = wipe(pin2c);
        if (err && err.lockedUntil) showLock(err.lockedUntil);
        if (err && err.code === "pin_must_differ") setStatus(t("pinsMustDiffer"), true);
        else if (err && err.code === "invalid_pin") setStatus(t("pinIncomplete"), true);
        else if (err && err.code === "invalid_current_pin") setStatus("Les PIN actuels sont incorrects.", true);
        else if (err && err.code === "invalid_request") setStatus(t("currentPinsRequired"), true);
        else if (err && err.status === 429 && err.lockedUntil) { setStatus(errMessage(err, "définition des PIN"), true); }
        else setStatus(errMessage(err, "définition des PIN"), true);
        clearPanelGroups(els.createPanel);
      })
      .then(function () { setBusy(false); });
  }

  // v1.1.1 : la vérification ne se fait plus que dans la boîte flottante.
  // verifyPins accepte les PIN en arguments (appel direct depuis la
  // modale) ; sans arguments, repli sur les groupes v1/v2 de la section
  // (compatibilité avec une ancienne page qui les aurait encore).
  function verifyPins(pin1, pin2) {
    var email = getEmail();
    if (!email) { setStatus(t("loginFail"), true); return; }
    if (pin1 === undefined || pin2 === undefined) {
      pin1 = readGroup("v1");
      pin2 = readGroup("v2");
    }
    if (!isPin(pin1) || !isPin(pin2)) {
      setStatus(t("pinIncomplete"), true);
      return;
    }
    setBusy(true);
    setStatus("");
    apiJSON("/api/pin/verify", { method: "POST", body: { email: email, pin1: pin1, pin2: pin2 } })
      .then(function (res) {
        pin1 = wipe(pin1); pin2 = wipe(pin2);
        clearPanelGroups(els.verifyPanel);
        if (!res.ok || !res.data) throw serverError(res, "Vérification des PIN impossible.");
        var token = res.data.token || "";
        if (!token) throw new Error("Le serveur n'a pas renvoyé de jeton de session élevée.");
        store(STEPUP_KEY, token);
        var exp = res.data.expires_at ? new Date(res.data.expires_at).getTime() : Date.now() + 15 * 60 * 1000;
        store(STEPUP_EXP_KEY, String(exp));
        hideLock();
        setStatus(t("pinVerified"));
        if (elevateResolver) {
          var resolve = elevateResolver;
          elevateResolver = null;
          if (els.verifyCancel) els.verifyCancel.hidden = true;
          resolve(true);
        }
        try {
          document.dispatchEvent(new CustomEvent("fame-pin:verified", {
            detail: { app: cfg.app, email: email, role: res.data.role || null, expires_at: res.data.expires_at || null }
          }));
        } catch (e) { /* anciens navigateurs */ }
      })
      .catch(function (err) {
        pin1 = wipe(pin1); pin2 = wipe(pin2);
        clearPanelGroups(els.verifyPanel);
        focusFirstBox("v1");
        if (err && err.status === 429) {
          if (err.lockedUntil) showLock(err.lockedUntil);
          setStatus(errMessage(err, "vérification des PIN"), true);
        } else if (err && err.status === 401) {
          /* 401 avec locked_until = l'échec qui DÉCLENCHE le
             verrouillage (le 429 ne vient qu'aux tentatives suivantes). */
          if (err.lockedUntil) {
            showLock(err.lockedUntil);
            setStatus(errMessage(err, "vérification des PIN"), true);
          } else if (typeof err.failedAttempts === "number") {
            var remaining = Math.max(0, 5 - err.failedAttempts);
            setStatus(t("pinWrong") + (remaining > 0 ? " " + t("pinWrongAttempts") + remaining + "." : ""), true);
          } else {
            setStatus(t("pinWrong"), true);
          }
        } else if (err && err.status === 404) {
          pinSet = false;
          refreshUI();
          setStatus("Aucun PIN défini pour ce compte : définissez vos deux PIN d'abord.", true);
          focusFirstBox("new1");
        } else {
          setStatus(errMessage(err, "vérification des PIN"), true);
        }
      })
      .then(function () { setBusy(false); });
  }

  function resetPins() {
    var email = trim(els.resetEmail && els.resetEmail.value ? els.resetEmail.value : getEmail());
    if (!isEmail(email)) { setStatus(t("invalidEmail"), true); if (els.resetEmail) els.resetEmail.focus(); return; }
    setBusy(true);
    setStatus("");
    apiJSON("/api/pin/reset", { method: "POST", body: { email: email } })
      .then(function (res) {
        if (!res.ok || !res.data) throw serverError(res, "Réinitialisation impossible.");
        setStatus(t("resetOk"));
        pinSet = false;
        refreshUI();
      })
      .catch(function (err) {
        if (err && err.status === 404) setStatus("Aucun PIN défini pour ce compte : rien à réinitialiser.", true);
        else setStatus(errMessage(err, "réinitialisation"), true);
      })
      .then(function () { setBusy(false); });
  }

  function refreshStatus() {
    var email = getEmail();
    if (!email || !isLoggedIn()) return;
    apiJSON("/api/pin/status?email=" + encodeURIComponent(email), { method: "GET" })
      .then(function (res) {
        if (!res.ok || !res.data) {
          if (res.status === 401) { logoutLocal(); pinSet = false; refreshUI(); setStatus(t("loginFail"), true); }
          else if (res.status === 404) { pinSet = false; refreshUI(); }
          return;
        }
        pinSet = !!res.data.pin_set;
        if (res.data.locked && res.data.locked_until) showLock(res.data.locked_until);
        else hideLock();
        refreshUI();
      })
      .catch(function () { /* état indisponible : on garde l'état local */ });
  }

  /* ---------- élévation (step-up) pour une action sensible ---------- */
  function elevate(actionLabel) {
    if (!isLoggedIn()) {
      setStatus(t("loginFail"), true);
      return Promise.resolve(false);
    }
    if (!pinSet) {
      setStatus("Définissez d'abord vos deux PIN.", true);
      focusFirstBox("new1");
      return Promise.resolve(false);
    }
    if (isElevated()) return Promise.resolve(true);
    setStatus(t("elevatePrompt"));
    if (els.verifyPanel) els.verifyPanel.hidden = false;
    if (els.verifyCancel) els.verifyCancel.hidden = false;
    focusFirstBox("v1");
    // v1.1.0 : la boîte flottante s'ouvre d'elle-même quand une action
    // sensible exige les PIN (la section reste visible en repli).
    openModal(true);
    return new Promise(function (resolve) {
      elevateResolver = resolve;
    });
  }
  function cancelElevate() {
    if (elevateResolver) {
      var resolve = elevateResolver;
      elevateResolver = null;
      if (els.verifyCancel) els.verifyCancel.hidden = true;
      setStatus(t("elevateCancelled"), true);
      resolve(false);
    }
  }

  /* ---------- disponibilité serveur (sonde /api/health) ---------- */
  function probeServer() {
    setStatus(t("checking"));
    apiJSON("/api/health", { method: "GET" })
      .then(function (res) {
        if (res.ok && res.data && res.data.pin_enabled === true) {
          enabled = true;
          setStatus("");
        } else if (res.ok && res.data && typeof res.data.version === "string") {
          enabled = false;
          setStatus(t("notEnabled"), true);
        } else {
          enabled = false;
          setStatus(t("serverUnreachable"), true);
        }
        refreshUI();
        if (enabled && isLoggedIn()) refreshStatus();
      })
      .catch(function () {
        enabled = false;
        setStatus(t("serverUnreachable"), true);
        refreshUI();
      });
  }

  /* ---------- boîte flottante de vérification des 2 PIN (v1.1.0) ---------- */
  function modalBoxHTML(label, n) {
    var boxes = "";
    for (var i = 1; i <= 4; i++) {
      boxes += '<input class="fame-pin-box" type="password" inputmode="numeric" autocomplete="off" autocorrect="off" maxlength="1" pattern="[0-9]*" aria-label="' + label + ", chiffre " + i + ' sur 4">';
    }
    return '<p class="fame-pin-group-label">' + label + '</p>' +
      '<div class="fame-pin-group" role="group" aria-label="' + label + '" data-fame-pin-group="mv' + n + '">' + boxes + "</div>";
  }

  function applyModalLabels() {
    if (!modalEls) return;
    var title = document.getElementById("fame-pin-modal-title");
    if (title) title.textContent = t("modalTitle");
    var note = modalEls.dialog ? modalEls.dialog.querySelector(".fame-pin-note") : null;
    if (note) note.textContent = t("modalNote");
    if (modalEls.verifyBtn) modalEls.verifyBtn.textContent = t("modalVerify");
    if (modalEls.closeBtn) modalEls.closeBtn.textContent = t("modalClose");
    if (modalEls.trigger) modalEls.trigger.textContent = t("floatingVerify");
    if (modalEls.sectionBtn) modalEls.sectionBtn.textContent = t("openFloating");
  }

  function refreshTrigger() {
    if (!modalEls || !modalEls.trigger) return;
    modalEls.trigger.hidden = modalOpen || !isLoggedIn() || !pinSet || enabled === false;
  }

  function buildModal() {
    if (modalEls || !document.body) return;
    // CSS de la boîte (couleurs explicites : fond blanc, texte noir —
    // lisible sur les applis sombres comme claires, et sur mobile).
    if (!document.getElementById("fame-pin-modal-style")) {
      var style = document.createElement("style");
      style.id = "fame-pin-modal-style";
      style.textContent =
        "#fame-pin-modal-overlay{position:fixed;inset:0;background:rgba(0,0,0,.55);z-index:9990;display:flex;align-items:center;justify-content:center;padding:16px;box-sizing:border-box}" +
        "#fame-pin-modal-overlay[hidden]{display:none!important}" +
        ".fame-pin-modal{background:#fff;color:#111;border-radius:16px;max-width:360px;width:100%;padding:20px;box-sizing:border-box;box-shadow:0 12px 40px rgba(0,0,0,.35);max-height:calc(100vh - 32px);overflow-y:auto}" +
        ".fame-pin-modal h3{margin:0 0 6px;font-size:1.05rem}" +
        ".fame-pin-modal .fame-pin-note{margin:0 0 12px}" +
        ".fame-pin-modal .fame-pin-status{margin:10px 0 0}" +
        ".fame-pin-modal .fame-pin-status.error{color:#b3261e}" +
        ".fame-pin-modal-actions{display:flex;gap:8px;margin-top:14px;flex-wrap:wrap}" +
        "#fame-pin-modal-open{position:fixed;right:16px;bottom:16px;z-index:9980;padding:12px 18px;border-radius:999px;border:1px solid #111;background:#111;color:#fff;font:inherit;font-weight:700;cursor:pointer;box-shadow:0 4px 16px rgba(0,0,0,.3)}" +
        "#fame-pin-modal-open[hidden]{display:none!important}";
      document.head.appendChild(style);
    }
    var overlay = document.createElement("div");
    overlay.id = "fame-pin-modal-overlay";
    overlay.hidden = true;
    overlay.innerHTML =
      '<div class="fame-pin-modal" role="dialog" aria-modal="true" aria-labelledby="fame-pin-modal-title" data-fame-pin-panel="modal">' +
      '<h3 id="fame-pin-modal-title">' + t("modalTitle") + "</h3>" +
      '<p class="fame-pin-note">' + t("modalNote") + "</p>" +
      modalBoxHTML("PIN 1", 1) +
      modalBoxHTML("PIN 2", 2) +
      '<p class="fame-pin-status" id="fame-pin-modal-status" aria-live="polite"></p>' +
      '<div class="fame-pin-modal-actions">' +
      '<button class="fame-pin-btn fame-pin-btn-primary" type="button" id="fame-pin-modal-verify-btn">' + t("modalVerify") + "</button>" +
      '<button class="fame-pin-btn" type="button" id="fame-pin-modal-close-btn">' + t("modalClose") + "</button>" +
      "</div></div>";
    document.body.appendChild(overlay);
    var trigger = document.createElement("button");
    trigger.id = "fame-pin-modal-open";
    trigger.type = "button";
    trigger.hidden = true;
    trigger.textContent = t("floatingVerify");
    trigger.addEventListener("click", function () { openModal(false); });
    document.body.appendChild(trigger);
    modalEls = {
      overlay: overlay,
      dialog: overlay.firstElementChild || overlay.firstChild,
      status: document.getElementById("fame-pin-modal-status"),
      verifyBtn: document.getElementById("fame-pin-modal-verify-btn"),
      closeBtn: document.getElementById("fame-pin-modal-close-btn"),
      trigger: trigger,
      sectionBtn: null
    };
    wireGroup("mv1");
    wireGroup("mv2");
    modalEls.verifyBtn.addEventListener("click", modalVerify);
    modalEls.closeBtn.addEventListener("click", function () { closeModal(true); });
    overlay.addEventListener("click", function (ev) {
      if (ev.target === overlay) closeModal(true);
    });
    document.addEventListener("keydown", function (ev) {
      if (ev.key === "Escape" && modalOpen) closeModal(true);
    });
    if (els.status) setModalStatus(els.status.textContent, els.status.className.indexOf("error") >= 0);
  }

  function openModal(fromElevate) {
    if (!modalEls) return false;
    if (!isLoggedIn()) { setStatus(t("loginFail"), true); return false; }
    if (!pinSet) {
      setStatus("Définissez d'abord vos deux PIN.", true);
      return false;
    }
    applyModalLabels();
    modalFromElevate = !!fromElevate;
    modalVerifying = false;
    clearGroup("mv1"); clearGroup("mv2");
    if (els.status) setModalStatus(els.status.textContent, els.status.className.indexOf("error") >= 0);
    modalEls.overlay.hidden = false;
    modalOpen = true;
    if (modalEls.trigger) modalEls.trigger.hidden = true;
    if (modalEls.verifyBtn) modalEls.verifyBtn.disabled = !!lockedUntil;
    focusFirstBox("mv1");
    return true;
  }

  function closeModal(cancel) {
    if (!modalEls || !modalOpen) return;
    modalOpen = false;
    modalVerifying = false;
    clearGroup("mv1"); clearGroup("mv2");
    setModalStatus("");
    modalEls.overlay.hidden = true;
    refreshTrigger();
    if (cancel && elevateResolver) cancelElevate();
  }

  function modalVerify() {
    if (!modalEls || !modalOpen) return;
    var pin1 = readGroup("mv1");
    var pin2 = readGroup("mv2");
    if (!isPin(pin1) || !isPin(pin2)) {
      setModalStatus(t("pinIncomplete"), true);
      var boxes = groupInputs("mv1").concat(groupInputs("mv2"));
      for (var i = 0; i < boxes.length; i++) {
        if (!boxes[i].value) { boxes[i].focus(); return; }
      }
      focusFirstBox("mv1");
      return;
    }
    // v1.1.1 : la boîte est la seule interface de vérification — on
    // vérifie directement avec ses 8 chiffres (plus de copie vers les
    // groupes v1/v2 de la section, supprimés des pages).
    modalVerifying = true;
    verifyPins(pin1, pin2);
    pin1 = wipe(pin1); pin2 = wipe(pin2);
  }


  /* ---------- boîte flottante de connexion unifiée (v1.2.0) ----------
     Voir l'en-tête v1.2.0. Règles : mots de passe / PIN jamais stockés,
     jamais affichés en clair, effacés après envoi ; jetons de session
     (15 min) en sessionStorage seulement, comme le reste du fichier. */
  var LOGIN_SKIP_KEY = "fame-login-skipped-v1";
  var BETA_URL = "https://thefamecorporation.github.io/famesoftware#beta-relay";
  var loginEls = null;
  var loginOpen = false;
  var loginView = "menu";
  var loginAutoOpened = false;
  var loginBridgeWired = false;
  var loginSkippedMem = false;

  function loginSkipped() {
    try { return sessionStorage.getItem(LOGIN_SKIP_KEY) === "1"; } catch (e) { return loginSkippedMem; }
  }
  function setLoginSkipped() {
    loginSkippedMem = true;
    try { sessionStorage.setItem(LOGIN_SKIP_KEY, "1"); } catch (e) { /* stockage indisponible */ }
  }
  function waLoggedIn() {
    try { return !!(global.FameWebAuthn && typeof global.FameWebAuthn.isLoggedIn === "function" && global.FameWebAuthn.isLoggedIn()); } catch (e) { return false; }
  }
  function webauthnReady() {
    try { return !!(global.FameWebAuthn && typeof global.FameWebAuthn.login === "function" && document.getElementById("fame-webauthn")); } catch (e) { return false; }
  }

  function ensureLoginStyle() {
    if (!document.head || document.getElementById("fame-login-style")) return;
    var style = document.createElement("style");
    style.id = "fame-login-style";
    style.textContent =
      ".fame-login[hidden]{display:none!important}" +
      ".fame-login{border:1px solid var(--line,#ccc);border-radius:12px;padding:16px 18px;margin:16px 0;background:var(--panel,#fff);color:var(--ink,#111)}" +
      ".fame-login-title{font-size:1.05rem;margin:0 0 8px}" +
      ".fame-login-status{margin:0 0 12px;font-size:.92rem;color:var(--muted,#555)}" +
      ".fame-login-actions{display:flex;flex-wrap:wrap;gap:8px}" +
      ".fame-wa[hidden]{display:none!important} .fame-wa{border:1px solid var(--line,#ccc);border-radius:12px;padding:16px 18px;margin:16px 0;background:var(--panel,#fff);color:var(--ink,#111)} .fame-wa-title{font-size:1.05rem;margin:0 0 8px} .fame-wa-lede{margin:0 0 12px;font-size:.92rem;color:var(--muted,#555)} .fame-wa-actions{display:flex;flex-wrap:wrap;gap:8px} .fame-wa-btn{appearance:none;padding:10px 16px;border:1px solid var(--line,#ccc);border-radius:999px;background:var(--panel,#fff);color:var(--ink,#111);font:inherit;font-weight:700;font-size:.92rem;cursor:pointer} .fame-wa-btn-primary{background:var(--ink,#111);color:var(--bg,#fff);border-color:var(--ink,#111)} .fame-wa-btn:disabled{opacity:.55;cursor:wait} .fame-wa-btn-small{padding:6px 12px;font-size:.85rem} .fame-wa-register{margin-top:14px;padding-top:12px;border-top:1px solid var(--line,#ccc)} .fame-wa-label{display:block;font-size:.85rem;font-weight:700;margin-bottom:6px} .fame-wa-input{display:block;width:100%;max-width:320px;padding:9px 12px;margin-bottom:10px;border:1px solid var(--line,#ccc);border-radius:8px;background:var(--panel,#fff);color:var(--ink,#111);font:inherit} .fame-wa-note{font-size:.85rem;color:var(--muted,#555);margin:8px 0 0} .fame-wa-status{margin:12px 0 0;font-size:.92rem} .fame-wa-status.error{color:#b3261e} .fame-wa-manage{margin-top:14px;padding-top:12px;border-top:1px solid var(--line,#ccc)} .fame-wa-subtitle{font-size:.95rem;margin:0 0 8px} .fame-wa-list{list-style:none;margin:0;padding:0;display:grid;gap:8px} .fame-wa-cred{display:flex;justify-content:space-between;align-items:center;gap:10px;font-size:.9rem} .fame-wa-list-status{font-size:.9rem;color:var(--muted,#555);margin:0 0 8px}" +
      "#fame-login-modal-overlay{position:fixed;inset:0;background:rgba(0,0,0,.55);z-index:9990;display:flex;align-items:center;justify-content:center;padding:16px;box-sizing:border-box}" +
      "#fame-login-modal-overlay[hidden]{display:none!important}" +
      ".fame-login-modal{background:#fff;color:#111;border-radius:16px;max-width:420px;width:100%;padding:20px;box-sizing:border-box;box-shadow:0 12px 40px rgba(0,0,0,.35);max-height:calc(100vh - 32px);overflow-y:auto}" +
      ".fame-login-modal h3{margin:0 0 6px;font-size:1.15rem}" +
      ".fame-login-modal .fame-login-lede{margin:0 0 14px;font-size:.95rem;color:#444}" +
      ".fame-login-bigbtn{display:block;width:100%;min-height:56px;padding:14px 22px;margin:0 0 10px;border-radius:14px;border:1px solid #111;background:#fff;color:#111;font:inherit;font-size:17px;font-weight:700;cursor:pointer;box-sizing:border-box;text-align:center}" +
      ".fame-login-bigbtn-primary{background:#111;color:#fff}" +
      ".fame-login-bigbtn:disabled{opacity:.55;cursor:wait}" +
      ".fame-login-label{display:block;font-size:.9rem;font-weight:700;margin:12px 0 6px}" +
      ".fame-login-input{display:block;width:100%;min-height:52px;padding:12px 14px;margin-bottom:10px;border:1px solid #ccc;border-radius:10px;background:#fff;color:#111;font:inherit;font-size:16px;box-sizing:border-box}" +
      ".fame-login-modal .fame-login-status{margin:12px 0 0;font-size:.95rem}" +
      ".fame-login-modal .fame-login-status.error{color:#b3261e}" +
      ".fame-login-note{margin:12px 0 0;font-size:.85rem;color:#555}" +
      ".fame-login-modal .fame-pin-group{display:flex;gap:6px;margin-bottom:10px}" +
      ".fame-login-modal .fame-pin-box{width:44px;height:52px;text-align:center;font-size:1.3rem;padding:6px 0;border:1px solid #ccc;border-radius:8px;background:#fff;color:#111;font:inherit}" +
      ".fame-login-modal .fame-pin-group-label{font-size:.85rem;font-weight:700;margin:10px 0 6px}";
    document.head.appendChild(style);
  }

  function loginPinGroupHTML(label, name) {
    var boxes = "";
    for (var i = 1; i <= 4; i++) {
      boxes += '<input class="fame-pin-box" type="password" inputmode="numeric" autocomplete="off" autocorrect="off" maxlength="1" pattern="[0-9]*" aria-label="' + label + ", chiffre " + i + ' sur 4">';
    }
    return '<p class="fame-pin-group-label">' + label + '</p>' +
      '<div class="fame-pin-group" role="group" aria-label="' + label + '" data-fame-pin-group="' + name + '">' + boxes + "</div>";
  }

  function setLoginStatus(msg, isError) {
    if (loginEls && loginEls.status) {
      loginEls.status.textContent = msg || "";
      loginEls.status.className = "fame-login-status" + (isError ? " error" : "");
    }
  }

  function showLoginView(name) {
    loginView = name;
    if (!loginEls) return;
    var views = ["menu", "login", "signup", "pins", "vip"];
    views.forEach(function (v) {
      var el = document.getElementById("fame-login-view-" + v);
      if (el) el.hidden = (v !== name);
    });
    if (name === "menu") {
      var waBtn = document.getElementById("fame-login-btn-wa");
      if (waBtn) waBtn.hidden = !webauthnReady();
      var pinBtn = document.getElementById("fame-login-btn-pin");
      if (pinBtn) pinBtn.hidden = !(isLoggedIn() && pinSet);
    }
    if (name === "login") {
      var em = document.getElementById("fame-login-email");
      if (em) em.focus();
    }
  }

  function applyLoginLabels() {
    if (!loginEls) return;
    var setText = function (id, key) {
      var el = document.getElementById(id);
      if (el) el.textContent = t(key);
    };
    setText("fame-login-modal-title", "loginTitle");
    setText("fame-login-modal-lede", "loginLede");
    setText("fame-login-btn-login", "loginMenuLogin");
    setText("fame-login-btn-signup", "loginMenuSignup");
    setText("fame-login-btn-wa", "loginMenuFingerprint");
    setText("fame-login-btn-pin", "loginMenuVerifyPin");
    setText("fame-login-btn-beta", "loginMenuBeta");
    setText("fame-login-btn-vip", "loginMenuVip");
    setText("fame-login-btn-skip", "loginMenuSkip");
    setText("fame-login-submit", "loginSubmit");
    setText("fame-login-signup-submit", "loginSignupSubmit");
    setText("fame-login-setpins-submit", "loginSetPinsSubmit");
    setText("fame-login-close-btn", "loginClose");
    setText("fame-login-vip-text", "loginVipSoon");
    setText("fame-login-skip-note", "loginSkipNote");
    var backs = loginEls.dialog ? loginEls.dialog.querySelectorAll("[data-fame-login-back]") : [];
    for (var i = 0; i < backs.length; i++) backs[i].textContent = t("loginBack");
    var labels = loginEls.dialog ? loginEls.dialog.querySelectorAll(".fame-login-label") : [];
    var labelKeys = ["loginEmail", "loginPasswordCurrent", "loginEmail", "loginPassword", "loginPasswordConfirm"];
    for (var j = 0; j < labels.length && j < labelKeys.length; j++) labels[j].textContent = t(labelKeys[j]);
  }

  function buildLoginModal() {
    if (loginEls || !document.body) return;
    ensureLoginStyle();
    var overlay = document.createElement("div");
    overlay.id = "fame-login-modal-overlay";
    overlay.hidden = true;
    overlay.innerHTML =
      '<div class="fame-login-modal" role="dialog" aria-modal="true" aria-labelledby="fame-login-modal-title">' +
      '<h3 id="fame-login-modal-title">' + t("loginTitle") + "</h3>" +
      '<p class="fame-login-lede" id="fame-login-modal-lede">' + t("loginLede") + "</p>" +
      '<div id="fame-login-view-menu">' +
      '<button class="fame-login-bigbtn fame-login-bigbtn-primary" type="button" id="fame-login-btn-login">' + t("loginMenuLogin") + "</button>" +
      '<button class="fame-login-bigbtn" type="button" id="fame-login-btn-signup">' + t("loginMenuSignup") + "</button>" +
      '<button class="fame-login-bigbtn" type="button" id="fame-login-btn-wa">' + t("loginMenuFingerprint") + "</button>" +
      '<button class="fame-login-bigbtn" type="button" id="fame-login-btn-pin">' + t("loginMenuVerifyPin") + "</button>" +
      '<button class="fame-login-bigbtn" type="button" id="fame-login-btn-beta">' + t("loginMenuBeta") + "</button>" +
      '<button class="fame-login-bigbtn" type="button" id="fame-login-btn-vip">' + t("loginMenuVip") + "</button>" +
      '<button class="fame-login-bigbtn" type="button" id="fame-login-btn-skip">' + t("loginMenuSkip") + "</button>" +
      '<p class="fame-login-note" id="fame-login-skip-note">' + t("loginSkipNote") + "</p>" +
      "</div>" +
      '<div id="fame-login-view-login" hidden>' +
      '<label class="fame-login-label" for="fame-login-email">' + t("loginEmail") + "</label>" +
      '<input class="fame-login-input" id="fame-login-email" type="email" autocomplete="email" placeholder="vous@exemple.ca">' +
      '<label class="fame-login-label" for="fame-login-password">' + t("loginPasswordCurrent") + "</label>" +
      '<input class="fame-login-input" id="fame-login-password" type="password" autocomplete="current-password">' +
      '<button class="fame-login-bigbtn fame-login-bigbtn-primary" type="button" id="fame-login-submit">' + t("loginSubmit") + "</button>" +
      '<button class="fame-login-bigbtn" type="button" data-fame-login-back>' + t("loginBack") + "</button>" +
      "</div>" +
      '<div id="fame-login-view-signup" hidden>' +
      '<label class="fame-login-label" for="fame-login-email-new">' + t("loginEmail") + "</label>" +
      '<input class="fame-login-input" id="fame-login-email-new" type="email" autocomplete="email" placeholder="vous@exemple.ca">' +
      '<label class="fame-login-label" for="fame-login-password-new">' + t("loginPassword") + "</label>" +
      '<input class="fame-login-input" id="fame-login-password-new" type="password" autocomplete="new-password">' +
      '<label class="fame-login-label" for="fame-login-password-confirm">' + t("loginPasswordConfirm") + "</label>" +
      '<input class="fame-login-input" id="fame-login-password-confirm" type="password" autocomplete="new-password">' +
      '<button class="fame-login-bigbtn fame-login-bigbtn-primary" type="button" id="fame-login-signup-submit">' + t("loginSignupSubmit") + "</button>" +
      '<button class="fame-login-bigbtn" type="button" data-fame-login-back>' + t("loginBack") + "</button>" +
      "</div>" +
      '<div id="fame-login-view-pins" hidden>' +
      '<p class="fame-login-lede">' + t("loginSetPinsLede") + "</p>" +
      loginPinGroupHTML("PIN 1", "lm-new1") +
      loginPinGroupHTML("Confirmer le PIN 1", "lm-new1c") +
      loginPinGroupHTML("PIN 2", "lm-new2") +
      loginPinGroupHTML("Confirmer le PIN 2", "lm-new2c") +
      '<button class="fame-login-bigbtn fame-login-bigbtn-primary" type="button" id="fame-login-setpins-submit">' + t("loginSetPinsSubmit") + "</button>" +
      '<button class="fame-login-bigbtn" type="button" id="fame-login-later-btn">' + t("loginLater") + "</button>" +
      "</div>" +
      '<div id="fame-login-view-vip" hidden>' +
      '<p class="fame-login-lede" id="fame-login-vip-text">' + t("loginVipSoon") + "</p>" +
      '<button class="fame-login-bigbtn" type="button" data-fame-login-back>' + t("loginBack") + "</button>" +
      "</div>" +
      '<p class="fame-login-status" id="fame-login-modal-status" aria-live="polite"></p>' +
      '<button class="fame-login-bigbtn" type="button" id="fame-login-close-btn">' + t("loginClose") + "</button>" +
      "</div>";
    document.body.appendChild(overlay);
    loginEls = {
      overlay: overlay,
      dialog: overlay.firstElementChild || overlay.firstChild,
      status: document.getElementById("fame-login-modal-status")
    };
    ["lm-new1", "lm-new1c", "lm-new2", "lm-new2c"].forEach(wireGroup);
    var on = function (id, fn) {
      var el = document.getElementById(id);
      if (el) el.addEventListener("click", fn);
    };
    on("fame-login-btn-login", function () { setLoginStatus(""); showLoginView("login"); });
    on("fame-login-btn-signup", function () { setLoginStatus(""); showLoginView("signup"); });
    on("fame-login-btn-wa", loginWithFingerprint);
    on("fame-login-btn-pin", function () { closeLoginBox(false); openModal(false); });
    on("fame-login-btn-beta", openBeta);
    on("fame-login-btn-vip", function () { setLoginStatus(""); showLoginView("vip"); });
    on("fame-login-btn-skip", function () { closeLoginBox(true); });
    on("fame-login-submit", doLoginModal);
    on("fame-login-signup-submit", doSignupModal);
    on("fame-login-setpins-submit", doSetPinsModal);
    on("fame-login-later-btn", function () { showLoginView("menu"); });
    on("fame-login-close-btn", function () { closeLoginBox(true); });
    var backs = loginEls.dialog ? loginEls.dialog.querySelectorAll("[data-fame-login-back]") : [];
    for (var i = 0; i < backs.length; i++) {
      backs[i].addEventListener("click", function () { setLoginStatus(""); showLoginView("menu"); });
    }
    var pw = document.getElementById("fame-login-password");
    if (pw) pw.addEventListener("keydown", function (ev) { if (ev.key === "Enter") { ev.preventDefault(); doLoginModal(); } });
    var pwNew = document.getElementById("fame-login-password-new");
    if (pwNew) pwNew.addEventListener("keydown", function (ev) { if (ev.key === "Enter") { ev.preventDefault(); doSignupModal(); } });
    overlay.addEventListener("click", function (ev) { if (ev.target === overlay) closeLoginBox(true); });
    document.addEventListener("keydown", function (ev) { if (ev.key === "Escape" && loginOpen) closeLoginBox(true); });
  }

  function openLoginBox() {
    if (!document.body) return false;
    buildLoginModal();
    if (!loginEls) return false;
    applyLoginLabels();
    setLoginStatus("");
    showLoginView("menu");
    loginEls.overlay.hidden = false;
    loginOpen = true;
    var first = document.getElementById("fame-login-btn-login");
    if (first) first.focus();
    return true;
  }

  function closeLoginBox(cancel) {
    if (!loginEls || !loginOpen) return;
    loginOpen = false;
    var pw = document.getElementById("fame-login-password");
    if (pw) pw.value = "";
    var pwNew = document.getElementById("fame-login-password-new");
    if (pwNew) pwNew.value = "";
    var pwConf = document.getElementById("fame-login-password-confirm");
    if (pwConf) pwConf.value = "";
    ["lm-new1", "lm-new1c", "lm-new2", "lm-new2c"].forEach(clearGroup);
    setLoginStatus("");
    loginEls.overlay.hidden = true;
    if (cancel) setLoginSkipped();
    refreshLoginSection();
  }

  function scheduleLoginAutoOpen() {
    setTimeout(function () {
      if (loginAutoOpened) return;
      loginAutoOpened = true;
      if (!isLoggedIn() && !waLoggedIn() && !loginSkipped() && !modalOpen) openLoginBox();
    }, 900);
  }

  function loginWithFingerprint() {
    if (!webauthnReady()) { setLoginStatus(t("loginFingerprintUnavailable"), true); return; }
    setLoginStatus(t("loginFingerprintHint"));
    try {
      var r = global.FameWebAuthn.login();
      if (r && typeof r.then === "function") {
        r.catch(function (err) { setLoginStatus(errMessage(err, "empreinte"), true); });
      }
    } catch (err) { setLoginStatus(errMessage(err, "empreinte"), true); }
  }

  function openBeta() {
    closeLoginBox(false);
    var target = document.getElementById("beta-relay");
    if (target && target.scrollIntoView) { target.scrollIntoView({ block: "start" }); return; }
    try { window.open(BETA_URL, "_blank", "noopener"); } catch (e) { window.location.href = BETA_URL; }
  }

  function doLoginModal() {
    var emailEl = document.getElementById("fame-login-email");
    var pwEl = document.getElementById("fame-login-password");
    var submitBtn = document.getElementById("fame-login-submit");
    var email = trim(emailEl ? emailEl.value : "");
    var password = pwEl ? pwEl.value : "";
    if (!isEmail(email)) { setLoginStatus(t("invalidEmail"), true); if (emailEl) emailEl.focus(); return; }
    if (!password) { setLoginStatus(t("loginFail"), true); if (pwEl) pwEl.focus(); return; }
    if (submitBtn) submitBtn.disabled = true;
    setLoginStatus("");
    apiJSON("/api/accounts/login", { method: "POST", body: { email: email, password: password } })
      .then(function (res) {
        password = wipe(password);
        if (pwEl) pwEl.value = "";
        if (!res.ok || !res.data) throw serverError(res, "Connexion impossible.");
        var token = res.data.token || "";
        if (!token) throw new Error("Le serveur n'a pas renvoyé de jeton de session.");
        store(LOGIN_KEY, token);
        store(LOGIN_EMAIL_KEY, res.data.email || email);
        var exp = res.data.expires_at ? new Date(res.data.expires_at).getTime() : Date.now() + 15 * 60 * 1000;
        store(LOGIN_EXP_KEY, String(exp));
        store(STEPUP_KEY, ""); store(STEPUP_EXP_KEY, "");
        pinSet = !!res.data.pin_set;
        hideLock();
        setStatus(pinSet ? t("loginOkPin") : t("loginOkNoPin"));
        setLoginStatus(pinSet ? t("loginOkPin") : t("loginOkNoPin"));
        refreshUI();
        refreshLoginSection();
        if (!pinSet) showLoginView("pins");
        else showLoginView("menu");
        try {
          document.dispatchEvent(new CustomEvent("fame-pin:login", {
            detail: { app: cfg.app, email: res.data.email || email, role: res.data.role || null, pin_set: pinSet }
          }));
        } catch (e) { /* anciens navigateurs */ }
      })
      .catch(function (err) {
        password = wipe(password);
        if (pwEl) pwEl.value = "";
        if (err && err.status === 429) {
          if (err.lockedUntil) showLock(err.lockedUntil);
          setLoginStatus(errMessage(err, "connexion"), true);
        } else if (err && err.status === 401) {
          if (err.lockedUntil) { showLock(err.lockedUntil); setLoginStatus(errMessage(err, "connexion"), true); }
          else setLoginStatus(t("loginFail"), true);
        } else setLoginStatus(errMessage(err, "connexion"), true);
      })
      .then(function () { if (submitBtn) submitBtn.disabled = false; });
  }

  function doSignupModal() {
    var emailEl = document.getElementById("fame-login-email-new");
    var pwEl = document.getElementById("fame-login-password-new");
    var cfEl = document.getElementById("fame-login-password-confirm");
    var submitBtn = document.getElementById("fame-login-signup-submit");
    var email = trim(emailEl ? emailEl.value : "");
    var password = pwEl ? pwEl.value : "";
    var confirm = cfEl ? cfEl.value : "";
    if (!isEmail(email)) { setLoginStatus(t("invalidEmail"), true); if (emailEl) emailEl.focus(); return; }
    if (password.length < 8) { setLoginStatus(t("passwordShort"), true); if (pwEl) pwEl.focus(); return; }
    if (password !== confirm) { setLoginStatus(t("passwordMismatch"), true); if (cfEl) cfEl.focus(); return; }
    if (submitBtn) submitBtn.disabled = true;
    setLoginStatus("");
    apiJSON("/api/accounts/create", { method: "POST", body: { email: email, password: password } })
      .then(function (res) {
        password = wipe(password); confirm = wipe(confirm);
        if (pwEl) pwEl.value = "";
        if (cfEl) cfEl.value = "";
        if (!res.ok || !res.data) throw serverError(res, "Création du compte impossible.");
        setLoginStatus(t("accountCreated"));
        var loginEmail = document.getElementById("fame-login-email");
        if (loginEmail) loginEmail.value = email;
        showLoginView("login");
        var loginPw = document.getElementById("fame-login-password");
        if (loginPw) loginPw.focus();
      })
      .catch(function (err) {
        password = wipe(password); confirm = wipe(confirm);
        if (pwEl) pwEl.value = "";
        if (cfEl) cfEl.value = "";
        if (err && err.status === 409) setLoginStatus(t("accountExists"), true);
        else if (err && err.code === "invalid_password") setLoginStatus(t("passwordShort"), true);
        else if (err && err.code === "invalid_email") setLoginStatus(t("invalidEmail"), true);
        else setLoginStatus(errMessage(err, "création de compte"), true);
      })
      .then(function () { if (submitBtn) submitBtn.disabled = false; });
  }

  // Premier paramétrage des PIN depuis la boîte (compte sans PIN).
  // La MODIFICATION de PIN existants reste dans la section #fame-pin.
  function doSetPinsModal() {
    var email = getEmail();
    if (!email) { setLoginStatus(t("loginFail"), true); return; }
    if (pinSet) { setLoginStatus(t("loginOkPin")); showLoginView("menu"); return; }
    var pin1 = readGroup("lm-new1");
    var pin1c = readGroup("lm-new1c");
    var pin2 = readGroup("lm-new2");
    var pin2c = readGroup("lm-new2c");
    if (!isPin(pin1) || !isPin(pin1c) || !isPin(pin2) || !isPin(pin2c)) {
      setLoginStatus(t("pinIncomplete"), true);
      return;
    }
    if (pin1 !== pin1c) { setLoginStatus(t("pin1ConfirmMismatch"), true); clearGroup("lm-new1c"); focusFirstBox("lm-new1c"); return; }
    if (pin2 !== pin2c) { setLoginStatus(t("pin2ConfirmMismatch"), true); clearGroup("lm-new2c"); focusFirstBox("lm-new2c"); return; }
    if (pin1 === pin2) { setLoginStatus(t("pinsMustDiffer"), true); clearGroup("lm-new2"); clearGroup("lm-new2c"); focusFirstBox("lm-new2"); return; }
    var submitBtn = document.getElementById("fame-login-setpins-submit");
    if (submitBtn) submitBtn.disabled = true;
    setLoginStatus("");
    apiJSON("/api/pin/set", { method: "POST", body: { email: email, pin1: pin1, pin2: pin2 } })
      .then(function (res) {
        pin1 = wipe(pin1); pin1c = wipe(pin1c); pin2 = wipe(pin2); pin2c = wipe(pin2c);
        ["lm-new1", "lm-new1c", "lm-new2", "lm-new2c"].forEach(clearGroup);
        if (!res.ok || !res.data) throw serverError(res, "Définition des PIN impossible.");
        pinSet = true;
        hideLock();
        setStatus(t("pinsSet"));
        setLoginStatus(t("pinsSet"));
        refreshUI();
        refreshLoginSection();
        showLoginView("menu");
        try {
          document.dispatchEvent(new CustomEvent("fame-pin:pins-set", {
            detail: { app: cfg.app, email: email, created: true }
          }));
        } catch (e) { /* anciens navigateurs */ }
      })
      .catch(function (err) {
        pin1 = wipe(pin1); pin1c = wipe(pin1c); pin2 = wipe(pin2); pin2c = wipe(pin2c);
        if (err && err.lockedUntil) showLock(err.lockedUntil);
        if (err && err.code === "pin_must_differ") setLoginStatus(t("pinsMustDiffer"), true);
        else if (err && err.code === "invalid_pin") setLoginStatus(t("pinIncomplete"), true);
        else setLoginStatus(errMessage(err, "définition des PIN"), true);
        ["lm-new1", "lm-new1c", "lm-new2", "lm-new2c"].forEach(clearGroup);
      })
      .then(function () { if (submitBtn) submitBtn.disabled = false; });
  }

  /* ---------- section « Connexion » (#fame-connexion) ---------- */
  function refreshLoginSection() {
    var st = document.getElementById("fame-login-status");
    var openBtn = document.getElementById("fame-login-open-btn");
    var logoutBtn = document.getElementById("fame-login-logout-btn");
    var loggedIn = false;
    try { loggedIn = isLoggedIn(); } catch (e) { loggedIn = false; }
    var waOnly = !loggedIn && waLoggedIn();
    if (st) {
      st.textContent = loggedIn ? (t("loggedInAs") + getEmail()) :
        waOnly ? t("loginSectionFingerprint") : t("loginSectionLoggedOut");
    }
    if (openBtn) openBtn.hidden = loggedIn || waOnly;
    if (logoutBtn) logoutBtn.hidden = !(loggedIn || waOnly);
  }

  function wireLoginSection() {
    var openBtn = document.getElementById("fame-login-open-btn");
    if (openBtn) openBtn.addEventListener("click", function () { openLoginBox(); });
    var logoutBtn = document.getElementById("fame-login-logout-btn");
    if (logoutBtn) logoutBtn.addEventListener("click", function () {
      try {
        if (waLoggedIn() && global.FameWebAuthn && typeof global.FameWebAuthn.logout === "function") global.FameWebAuthn.logout();
      } catch (e) { /* la déconnexion PIN suit de toute façon */ }
      logout();
      refreshLoginSection();
    });
    refreshLoginSection();
  }

  /* ---------- pont PIN <-> WebAuthn (v1.2.0) ----------
     Avant v1.2.0 : fame-pin.js ne mentionnait jamais FameWebAuthn et
     personne n'écoutait 'fame-webauthn:login'. Le pont câblé ici est un
     pont d'ÉTAT : sur connexion par empreinte, la section Connexion et
     la boîte se mettent à jour et l'événement 'fame-login:webauthn' est
     émis. Il n'y a PAS de fusion de sessions : aucun endpoint serveur
     n'échange une session empreinte contre une session email, et
     l'empreinte reste branchée côté serveur sur les comptes WB1 /
     'admin' (limite v1.3.19 déjà notée en en-tête). */
  function wireWebAuthnBridge() {
    if (loginBridgeWired) return;
    loginBridgeWired = true;
    document.addEventListener("fame-webauthn:login", function () {
      refreshLoginSection();
      if (loginOpen) { setLoginStatus(t("loginSectionFingerprint")); showLoginView("menu"); }
      try {
        document.dispatchEvent(new CustomEvent("fame-login:webauthn", { detail: { app: cfg.app } }));
      } catch (e) { /* anciens navigateurs */ }
    });
    document.addEventListener("fame-pin:login", function () { refreshLoginSection(); });
    document.addEventListener("fame-pin:logout", function () { refreshLoginSection(); });
  }

  /* ---------- jeton WB1 : proposition masqué par défaut (staging) ----------
     Le bouton #wb1-token-toggle (ajouté dans wb1/index.html) bascule le
     champ jeton entre masqué et visible. La révélation gardée par
     re-vérification PIN (design § 12) attend le pont comptes email <->
     dossiers WB1, absent de v1.3.19 : en attendant, la bascule simple
     est la proposition en staging, à valider par Steve (D7). */
  function wireWb1TokenToggle() {
    var toggle = document.getElementById("wb1-token-toggle");
    var tokenInput = document.getElementById("wb1-token");
    if (!toggle || !tokenInput) return;
    toggle.addEventListener("click", function () {
      var shown = tokenInput.type === "text";
      tokenInput.type = shown ? "password" : "text";
      toggle.setAttribute("aria-pressed", shown ? "false" : "true");
      toggle.textContent = shown ? t("showToken") : t("hideToken");
      tokenInput.focus();
    });
  }

  /* ---------- montage ---------- */
  function init(options) {
    cfg = {
      app: (options && options.app) || "",
      portal: !!(options && options.portal)
    };
    var section = document.getElementById("fame-pin");
    if (!section) return;
    els = {
      status: document.getElementById("fame-pin-status"),
      serverNote: document.getElementById("fame-pin-server-note"),
      serverRetry: document.getElementById("fame-pin-server-retry"),
      accountPanel: document.getElementById("fame-pin-account"),
      formsPanel: document.getElementById("fame-pin-forms"),
      loggedInLine: document.getElementById("fame-pin-logged-in"),
      currentEmail: document.getElementById("fame-pin-current-email"),
      emailNew: document.getElementById("fame-pin-email-new"),
      passwordNew: document.getElementById("fame-pin-password-new"),
      passwordConfirm: document.getElementById("fame-pin-password-confirm"),
      createAccountBtn: document.getElementById("fame-pin-create-account-btn"),
      email: document.getElementById("fame-pin-email"),
      password: document.getElementById("fame-pin-password"),
      loginBtn: document.getElementById("fame-pin-login-btn"),
      logoutBtn: document.getElementById("fame-pin-logout-btn"),
      createPanel: document.getElementById("fame-pin-create"),
      currentPinsBlock: document.getElementById("fame-pin-current-pins"),
      setBtn: document.getElementById("fame-pin-set-btn"),
      verifyPanel: document.getElementById("fame-pin-verify"),
      verifyBtn: document.getElementById("fame-pin-verify-btn"),
      verifyCancel: document.getElementById("fame-pin-verify-cancel"),
      forgotBtn: document.getElementById("fame-pin-forgot-btn"),
      lockedPanel: document.getElementById("fame-pin-locked"),
      countdown: document.getElementById("fame-pin-countdown"),
      resetPanel: document.getElementById("fame-pin-reset"),
      resetAdminBlock: document.getElementById("fame-pin-reset-admin"),
      resetHint: document.getElementById("fame-pin-reset-hint"),
      resetEmail: document.getElementById("fame-pin-reset-email"),
      resetBtn: document.getElementById("fame-pin-reset-btn"),
      elevateBlock: document.getElementById("fame-pin-elevate"),
      elevateBtn: document.getElementById("fame-pin-elevate-btn")
    };
    // v1.1.1 : plus de groupes v1/v2 dans la section (vérification dans
    // la boîte uniquement) — on ne branche que les groupes restants.
    ["new1", "new1c", "new2", "new2c", "cur1", "cur2"].forEach(wireGroup);
    wireKeypad("fame-pin-keypad-create", els.createPanel);
    wireKeypad("fame-pin-keypad-verify", els.verifyPanel);
    // v1.1.1 : le bouton d'ouverture est désormais statique dans la
    // section (un seul exemplaire) ; on ne le crée en JS que s'il manque.
    buildModal();
    var staticOpenBtn = document.getElementById("fame-pin-open-modal-btn");
    if (staticOpenBtn) {
      modalEls.sectionBtn = staticOpenBtn;
      staticOpenBtn.addEventListener("click", function () { openModal(false); });
    } else if (els.verifyPanel && modalEls) {
      var openBtn = document.createElement("button");
      openBtn.id = "fame-pin-open-modal-btn";
      openBtn.type = "button";
      openBtn.className = "fame-pin-btn";
      openBtn.textContent = t("openFloating");
      openBtn.addEventListener("click", function () { openModal(false); });
      var actions = els.verifyPanel.querySelector(".fame-pin-actions");
      if (actions) actions.appendChild(openBtn);
      else els.verifyPanel.appendChild(openBtn);
      modalEls.sectionBtn = openBtn;
    }
    if (els.createAccountBtn) els.createAccountBtn.addEventListener("click", createAccount);
    if (els.loginBtn) els.loginBtn.addEventListener("click", login);
    if (els.logoutBtn) els.logoutBtn.addEventListener("click", logout);
    if (els.setBtn) els.setBtn.addEventListener("click", setPins);
    if (els.verifyBtn) els.verifyBtn.addEventListener("click", verifyPins);
    if (els.verifyCancel) els.verifyCancel.addEventListener("click", cancelElevate);
    if (els.resetBtn) els.resetBtn.addEventListener("click", resetPins);
    if (els.forgotBtn) els.forgotBtn.addEventListener("click", function () {
      if (els.resetPanel) els.resetPanel.hidden = false;
      if (els.resetHint) setStatus(t("resetNeedsAdmin"));
      if (els.resetEmail && getEmail()) els.resetEmail.value = getEmail();
      if (els.resetPanel) els.resetPanel.scrollIntoView({ block: "nearest" });
    });
    if (els.elevateBtn) els.elevateBtn.addEventListener("click", function () {
      elevate("action sensible").then(function (ok) {
        if (ok) setStatus(t("elevateOk"));
      });
    });
    if (els.serverRetry) els.serverRetry.addEventListener("click", function () {
      enabled = null;
      probeServer();
    });
    if (els.password) els.password.addEventListener("keydown", function (ev) {
      if (ev.key === "Enter") { ev.preventDefault(); login(); }
    });
    if (els.passwordNew) els.passwordNew.addEventListener("keydown", function (ev) {
      if (ev.key === "Enter") { ev.preventDefault(); createAccount(); }
    });
    wireWb1TokenToggle();
    buildLoginModal();
    wireLoginSection();
    wireWebAuthnBridge();
    scheduleLoginAutoOpen();
    if (!isLoggedIn()) { logoutLocal(); }
    refreshUI();
    probeServer();
  }

  global.FamePin = {
    version: "1.2.0",
    init: init,
    openPinBox: openModal,
    closePinBox: closeModal,
    openLoginBox: openLoginBox,
    closeLoginBox: closeLoginBox,
    createAccount: createAccount,
    login: login,
    logout: logout,
    setPins: setPins,
    verifyPins: verifyPins,
    resetPins: resetPins,
    refreshStatus: refreshStatus,
    elevate: elevate,
    setExternalAuth: setExternalAuth,
    getEmail: getEmail,
    isLoggedIn: isLoggedIn,
    isElevated: isElevated,
    getStepUpToken: function () { return isElevated() ? readStored(STEPUP_KEY) : ""; },
    authHeaders: authHeaders
  };
})(window);
