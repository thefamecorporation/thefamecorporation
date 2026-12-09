/* fame-cache.js — Cache client + regroupement des vérifications serveur (v1.0.0, 8 déc. 2026).
 *
 * Chantier 1/3 — Cache et regroupement (Phase 1, après Phase 0.1/0.2 du 8 déc. 2026 :
 * sondage PIN 60 s -> 5 min / sur activité). Objectif : réduire encore les requêtes
 * vers le Worker Cloudflare https://fame-server.thastevefame.workers.dev
 * (plafond gratuit 100 000 req/jour), gratuitement, côté client uniquement.
 *
 * Ce que fait ce module :
 * 1. CACHE avec TTL (mémoire seulement, jamais localStorage / sessionStorage) :
 *    - GET /api/pin/status .......... TTL 10 min (clé par courriel)
 *    - GET /api/health, /api/omega/capabilities, /api/apps/status .. TTL 10 min
 *    - GET /api/visitors/summary ... TTL 10 min
 *    Seules les réponses OK sont mises en cache ; un échec (réseau, 401, 404,
 *    500) n'est JAMAIS mis en cache — la vérification suivante repart au
 *    serveur, pour ne pas retarder la détection d'une panne ni d'une
 *    révocation de session.
 * 2. DÉDUPLICATION des requêtes en vol : plusieurs appelants qui demandent la
 *    même ressource au même moment partagent UNE SEULE promesse réseau
 *    (ex. le gate et FamePin qui vérifient /api/pin/status à la connexion).
 * 3. REGROUPEMENT : getServerStatus() lance santé + capacités + liste des
 *    applications en UNE SEULE fois et partage le résultat entre tous les
 *    modules (panneaux Multi-connecteurs, XchanGe, sonde FamePin) — au lieu
 *    de 3 requêtes par module et par cycle.
 * 4. INVALIDATION sur changement d'état : les événements fame-pin:login,
 *    fame-pin:logout, fame-pin:verified et fame-pin:pins-set effacent le
 *    cache du statut PIN. Toute vérification MANUELLE (bouton « Revérifier »,
 *    « Se reconnecter », clic « Vérifier » des panneaux) force une lecture
 *    fraîche (force=true) et ignore le cache.
 * 5. DÉGRADATION GRACIEUSE : si ce fichier n'est pas chargé, chaque module
 *    utilise son appel direct d'avant (comportement inchangé) — le cache
 *    n'est jamais un point de défaillance unique.
 *
 * Sécurité / limites honnêtes :
 * - Aucun jeton, mot de passe, PIN ni identifiant n'est stocké ici : seules
 *   les RÉPONSES (rôle, pin_set, version, listes) vivent en mémoire, et la
 *   clé du statut PIN ne contient que le courriel, jamais le jeton.
 * - Le cache retarde la détection d'une révocation de session côté serveur :
 *   au plus 10 min tant que l'onglet reste ouvert sans action manuelle
 *   (avant : 5 min, Phase 0.1). Toute action manuelle force une vérification
 *   fraîche ; la déconnexion automatique après 1 h sans utilisation et le
 *   verrou « une seule connexion par compte » (localStorage) sont inchangés.
 * - Le gate reste un verrouillage CÔTÉ CLIENT seulement (voir les gates) :
 *   ce module ne change rien à cela.
 * - Les écritures (POST /api/accounts/*, /api/pin/*, /api/omega/ask,
 *   /api/visitors/track) ne passent JAMAIS par ce cache.
 *
 * Utilisation (charger AVANT fame-pin.js et avant le gate de l'application) :
 *   <script src="assets/fame-cache.js" defer></script>
 *   FameCache.getPinStatus(email, headers, force)      -> Promise {ok,status,data}
 *   FameCache.getServerStatus(fetcher, paths, force)   -> Promise [health, caps, apps]
 *   FameCache.getVisitorsSummary(fetcher)              -> Promise data|null
 *   FameCache.get(key, fetcher, ttlMs, opts)           -> Promise (primitif générique)
 *   FameCache.invalidatePinStatus() / invalidateAll()  -> void
 *   FameCache.stats()                                  -> {hits, misses, deduped, network, entries}
 */
(function (global) {
  "use strict";

  var VERSION = "1.0.0";
  var SERVER = "https://fame-server.thastevefame.workers.dev";
  var TTL_PIN_MS = 10 * 60 * 1000;       // statut PIN : 10 min
  var TTL_STATUS_MS = 10 * 60 * 1000;    // santé / capacités / applications : 10 min
  var TTL_VISITORS_MS = 10 * 60 * 1000;  // résumé visiteurs : 10 min
  var STATUS_PATHS = ["/api/health", "/api/omega/capabilities", "/api/apps/status"];

  var cache = {};    // clé -> { at: ms, data: any }
  var inflight = {}; // clé -> Promise (requête en vol, partagée)
  var stats = { hits: 0, misses: 0, deduped: 0, network: 0 };

  function now() { return Date.now(); }

  /* Une réponse est mise en cache seulement si elle est utilisable :
     non nulle ET (sans champ ok, ou ok === true). Un 401 / 404 / 500 ou
     une panne réseau n'est jamais mis en cache. */
  function cacheable(res) {
    return res != null && res.ok !== false;
  }

  function invalidate(key) {
    if (key) { delete cache[key]; delete inflight[key]; }
  }
  function invalidatePrefix(prefix) {
    var k;
    for (k in cache) { if (cache.hasOwnProperty(k) && k.indexOf(prefix) === 0) delete cache[k]; }
    for (k in inflight) { if (inflight.hasOwnProperty(k) && k.indexOf(prefix) === 0) delete inflight[k]; }
  }
  function invalidatePinStatus() { invalidatePrefix("pin-status:"); }
  function invalidateAll() {
    cache = {};
    inflight = {};
  }

  /* Primitif générique : renvoie la valeur en cache si elle est fraîche,
     sinon lance fetcher() (une seule fois même si plusieurs appelants
     demandent la même clé au même moment) et met le résultat en cache
     s'il est utilisable. opts.force ignore le cache en lecture (mais
     l'écrit quand même, pour les appelants suivants). */
  function get(key, fetcher, ttlMs, opts) {
    opts = opts || {};
    var entry = cache[key];
    if (!opts.force && entry && (now() - entry.at) < ttlMs) {
      stats.hits++;
      return Promise.resolve(entry.data);
    }
    if (inflight[key]) {
      stats.deduped++;
      return inflight[key];
    }
    stats.misses++;
    stats.network++;
    var p = Promise.resolve()
      .then(function () { return fetcher(); })
      .then(function (res) {
        delete inflight[key];
        if (cacheable(res)) cache[key] = { at: now(), data: res };
        return res;
      })
      .catch(function (err) {
        delete inflight[key];
        throw err;
      });
    inflight[key] = p;
    return p;
  }

  function defaultPinStatusFetch(email, headers, fetcher) {
    if (typeof fetcher === "function") return fetcher();
    if (typeof global.fetch !== "function") return Promise.reject(new Error("fetch indisponible"));
    return global.fetch(SERVER + "/api/pin/status?email=" + encodeURIComponent(email), { headers: headers })
      .then(function (r) {
        return r.json().catch(function () { return null; }).then(function (d) {
          return { ok: r.ok, status: r.status, data: d };
        });
      });
  }

  /* GET /api/pin/status (rôle, pin_set, verrouillage) — partagé entre le
     gate de l'application et FamePin.refreshStatus(). force=true pour les
     vérifications manuelles. fetcher optionnel : FamePin y passe son
     apiJSON (avec bascule principal -> secours) au lieu du fetch direct. */
  function getPinStatus(email, headers, force, fetcher) {
    var key = "pin-status:" + String(email || "").trim().toLowerCase();
    return get(key, function () { return defaultPinStatusFetch(email, headers, fetcher); },
      TTL_PIN_MS, { force: !!force });
  }

  /* Statut serveur groupé : santé + capacités OMEGA AI + applications, en
     une seule fois, partagé entre les modules. paths : sous-ensemble des
     chemins (ordre préservé dans le tableau renvoyé) ; par défaut les 3.
     fetcher(path) -> Promise valeur | null (ex. fetchServerJSON, fetchJSON). */
  function getServerStatus(fetcher, paths, force) {
    paths = (paths && paths.length) ? paths : STATUS_PATHS;
    return Promise.all(paths.map(function (p) {
      return get("server-status:" + p, function () { return fetcher(p); }, TTL_STATUS_MS, { force: !!force });
    }));
  }

  /* GET /api/visitors/summary — partagé entre les rendus du tableau de bord
     OMEGA AI. fetcher() -> Promise données | null. */
  function getVisitorsSummary(fetcher) {
    return get("visitors-summary", fetcher, TTL_VISITORS_MS);
  }

  function statsSnapshot() {
    var n = 0, k;
    for (k in cache) { if (cache.hasOwnProperty(k)) n++; }
    return { hits: stats.hits, misses: stats.misses, deduped: stats.deduped, network: stats.network, entries: n };
  }

  /* Invalidation automatique sur changement d'état du compte : la
     vérification suivante repart au serveur (et les vérifications
     manuelles forcent de toute façon une lecture fraîche). */
  function wireInvalidation() {
    if (typeof global.document === "undefined" || !global.document.addEventListener) return;
    ["fame-pin:login", "fame-pin:logout", "fame-pin:verified", "fame-pin:pins-set"].forEach(function (ev) {
      global.document.addEventListener(ev, function () { invalidatePinStatus(); });
    });
  }
  try { wireInvalidation(); } catch (e) { /* sans document : pas d'écoute */ }

  var api = {
    version: VERSION,
    SERVER: SERVER,
    TTL_PIN_MS: TTL_PIN_MS,
    TTL_STATUS_MS: TTL_STATUS_MS,
    TTL_VISITORS_MS: TTL_VISITORS_MS,
    get: get,
    getPinStatus: getPinStatus,
    getServerStatus: getServerStatus,
    getVisitorsSummary: getVisitorsSummary,
    invalidate: invalidate,
    invalidatePrefix: invalidatePrefix,
    invalidatePinStatus: invalidatePinStatus,
    invalidateAll: invalidateAll,
    stats: statsSnapshot,
    /* Test uniquement : vide le cache, les requêtes en vol et les compteurs. */
    _reset: function () { cache = {}; inflight = {}; stats = { hits: 0, misses: 0, deduped: 0, network: 0 }; }
  };

  global.FameCache = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
