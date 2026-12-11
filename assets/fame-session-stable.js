/* fame-session-stable.js v1.0.0 — sessions stables (Steve, 2026-12-11).
   Heartbeat keepalive discret, reprise apres veille/reseau, gate de
   connexion jamais reaffiche pendant un upload actif, upload par
   morceaux avec retry borne + backoff et etat conserve.
   Aucun code/PIN stocke : seul le jeton de session existant est lu. */
(function () {
  'use strict';
  var API = 'https://fame-server.thastevefame.workers.dev';
  var SESSION_KEY = 'fame-login-session';
  var uploadsActifs = 0;
  var gateDiffere = [];

  function token() { try { return localStorage.getItem(SESSION_KEY) || ''; } catch (e) { return ''; } }

  function keepalive() {
    var t = token(); if (!t) return Promise.resolve(null);
    return fetch(API + '/api/session/keepalive', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Login-Session': t }, body: '{}'
    }).then(function (r) { return r.json().catch(function () { return null; }); })
      .catch(function () { return null; }); // reseau coupe : on reessaiera, rien n'est annule
  }

  // Gate differe pendant upload : si une session existe et qu'un
  // transfert est actif, l'ecran de blocage ne reapparait pas.
  function surveillerGate() {
    if (!window.MutationObserver) return;
    var obs = new MutationObserver(function () {
      if (!uploadsActifs || !token()) return;
      document.querySelectorAll('[data-fame-gate], #fame-pin-overlay, .fame-login-gate').forEach(function (el) {
        if (el.style.display !== 'none') { gateDiffere.push(el); el.style.display = 'none'; }
      });
    });
    obs.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class'] });
  }
  function restaurerGate() {
    gateDiffere.forEach(function (el) { el.style.display = ''; });
    gateDiffere = [];
  }

  // Upload par morceaux reprenable : sendChunk(i) -> Promise.
  // Retry borne (5) avec backoff, keepalive avant chaque reprise,
  // etat conserve dans l'objet retourne (reprendre = rappeler avec startAt).
  function uploadChunks(total, sendChunk, startAt) {
    uploadsActifs++;
    var i = startAt || 0;
    function etape() {
      if (i >= total) { uploadsActifs--; if (!uploadsActifs) restaurerGate(); return Promise.resolve({ done: true, next: i }); }
      var essai = 0;
      function tenter() {
        return keepalive().then(function () { return sendChunk(i); }).then(function () {
          i++; return etape();
        }).catch(function (e) {
          essai++;
          if (essai > 5) { uploadsActifs--; if (!uploadsActifs) restaurerGate(); return { done: false, next: i, error: String(e && e.message || e) }; }
          var delai = Math.min(30000, 1000 * Math.pow(2, essai));
          return new Promise(function (res) { setTimeout(res, delai); }).then(tenter);
        });
      }
      return tenter();
    }
    return etape();
  }

  window.FameSessionStable = {
    keepalive: keepalive,
    uploadChunks: uploadChunks,
    beginUpload: function () { uploadsActifs++; },
    endUpload: function () { uploadsActifs = Math.max(0, uploadsActifs - 1); if (!uploadsActifs) restaurerGate(); },
    uploadsActifs: function () { return uploadsActifs; }
  };

  keepalive();
  setInterval(keepalive, 5 * 60 * 1000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) keepalive(); });
  window.addEventListener('online', keepalive);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', surveillerGate);
  else surveillerGate();
})();
