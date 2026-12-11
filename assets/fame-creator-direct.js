/* fame-creator-direct.js — STAGING v1.3.75 (17e element)
   Acces direct appareil createur : Protocol Bunker v4 = 17e element
   de l'ecosysteme (16 sites + Bunker v4). Master creator supreme,
   gratuit, appareil reconnu, sans password / double PIN / identifiant
   apres l'enrolement unique du cellulaire de Steve.

   Aucun code stocke cote client, aucun secret : seul un marqueur
   local "appareil createur enrole ici" (pas une preuve) declenche la
   tentative ; la preuve est l'assertion WebAuthn signee par
   l'appareil, verifiee par le serveur. Sans marqueur ou en cas
   d'echec : rien ne change, la boite de connexion V5 normale reste. */
(function () {
  'use strict';
  var API = 'https://fame-server.thastevefame.workers.dev';
  var MARK = 'fame-creator-device-enrolled';
  var SESSION_KEY = 'fame-login-session';

  function b64urlToBuf(s) {
    s = s.replace(/-/g, '+').replace(/_/g, '/');
    while (s.length % 4) s += '=';
    var bin = atob(s), buf = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
    return buf.buffer;
  }
  function bufToB64url(buf) {
    var bytes = new Uint8Array(buf), bin = '';
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function post(path, body, headers) {
    return fetch(API + path, {
      method: 'POST',
      headers: Object.assign({ 'content-type': 'application/json' }, headers || {}),
      body: JSON.stringify(body || {}),
    }).then(function (r) { return r.json().then(function (d) { return { status: r.status, data: d }; }); });
  }
  function appSlug() {
    var p = location.pathname.replace(/^\/+|\/+$/g, '').split('/')[0];
    return p || 'web';
  }

  /* Enrolement unique : a appeler depuis une session createur deja
     connectee (premiere fois seulement, sur le cellulaire de Steve). */
  window.FameCreatorDirect = {
    enroll: function (loginToken) {
      if (!window.PublicKeyCredential) return Promise.reject(new Error('WebAuthn non disponible sur cet appareil.'));
      return post('/api/creator/device/register/begin', {}, { 'x-login-session': loginToken }).then(function (r) {
        if (r.status !== 200) throw new Error(r.data.message || 'Enrolement refuse.');
        var o = r.data;
        return navigator.credentials.create({ publicKey: {
          challenge: b64urlToBuf(o.challenge),
          rp: o.rp,
          user: { id: b64urlToBuf(o.user.id), name: o.user.name, displayName: o.user.displayName },
          pubKeyCredParams: o.pubKeyCredParams,
          authenticatorSelection: o.authenticatorSelection,
          timeout: o.timeout,
          attestation: o.attestation,
          excludeCredentials: (o.excludeCredentials || []).map(function (c) {
            return { type: c.type, id: b64urlToBuf(c.id), transports: c.transports };
          }),
        } });
      }).then(function (cred) {
        return post('/api/creator/device/register/finish', {
          label: 'Cellulaire createur',
          credential: {
            id: cred.id, rawId: bufToB64url(cred.rawId), type: cred.type,
            response: {
              attestationObject: bufToB64url(cred.response.attestationObject),
              clientDataJSON: bufToB64url(cred.response.clientDataJSON),
              transports: cred.response.getTransports ? cred.response.getTransports() : ['internal'],
            },
          },
        }, { 'x-login-session': loginToken });
      }).then(function (r) {
        if (r.status !== 201) throw new Error(r.data.message || 'Enrolement refuse.');
        try { localStorage.setItem(MARK, '1'); } catch (e) {}
        return r.data;
      });
    },

    /* Connexion directe silencieuse : empreinte de l'appareil seulement. */
    login: function () {
      if (!window.PublicKeyCredential) return Promise.resolve(null);
      return post('/api/creator/device/login/begin', { app: appSlug() }).then(function (r) {
        if (r.status !== 200) return null; // non enrole : boite V5 normale
        var o = r.data;
        return navigator.credentials.get({ publicKey: {
          challenge: b64urlToBuf(o.challenge),
          rpId: o.rpId,
          timeout: o.timeout,
          userVerification: o.userVerification,
          allowCredentials: (o.allowCredentials || []).map(function (c) {
            return { type: c.type, id: b64urlToBuf(c.id), transports: c.transports };
          }),
        } }).then(function (cred) {
          return post('/api/creator/device/login/finish', {
            app: appSlug(),
            device_id: (function () { try { return localStorage.getItem('fame-device-id') || ''; } catch (e) { return ''; } })(),
            assertion: {
              id: cred.id, rawId: bufToB64url(cred.rawId), type: cred.type,
              response: {
                authenticatorData: bufToB64url(cred.response.authenticatorData),
                clientDataJSON: bufToB64url(cred.response.clientDataJSON),
                signature: bufToB64url(cred.response.signature),
              },
            },
          });
        }).then(function (r2) {
          if (!r2 || r2.status !== 200 || !r2.data.token) return null;
          try {
            localStorage.setItem(SESSION_KEY, r2.data.token);
            localStorage.setItem(MARK, '1');
          } catch (e) {}
          document.dispatchEvent(new CustomEvent('fame-creator-direct', { detail: r2.data }));
          return r2.data;
        });
      }).catch(function () { return null; });
    },
  };

  /* Au chargement : seulement si cet appareil a deja ete enrole ici
     et qu'aucune session n'est active. Sinon, rien ne change. */
  document.addEventListener('DOMContentLoaded', function () {
    var enrolled = false, session = null;
    try { enrolled = localStorage.getItem(MARK) === '1'; session = localStorage.getItem(SESSION_KEY); } catch (e) {}
    if (enrolled && !session) window.FameCreatorDirect.login();
  });
})();
