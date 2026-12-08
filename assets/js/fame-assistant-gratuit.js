/* Fame Software — Assistants AI gratuits, sur les 16 sites, en background
   (v2.2, 8 déc. 2026 — décision de Steve : des assistants AI gratuits sur
   les 16 sites, en background, pour aider à accomplir toutes les tâches
   des options de l'écosystème complet.)
   MOTEURS GRATUITS UNIQUEMENT, sans clé, sans compte, sans dépense :
   1. OMEGA AI ask — POST https://fame-server.thastevefame.workers.dev/api/omega/ask
      (Workers AI, déjà en direct, aucune clé dans le navigateur).
   2. LibreTranslate public — traduction FR/EN gratuite, sans clé
      (déjà utilisé par xchange-auto-translate.js).
   3. Wikipédia (REST API) — résumés gratuits, sans clé.
   4. Wikidata SPARQL — données structurées gratuites, sans clé.
   5. DuckDuckGo Instant Answer — réponses courtes gratuites, sans clé.
   6. Résumeur local — résumé extractif hors ligne, aucun service.
   Aucun secret, aucun paiement, aucune donnée privée envoyée : seuls le
   texte de la tâche et la question sont envoyés aux services publics.
   En background : demarrer(siteSlug, file, routeur, {intervalleMs}) lance
   un minuteur qui prend les tâches de ce site et les enrichit avec les
   moteurs gratuits. Sans onglet ouvert, rien ne tourne côté client : le
   vrai background 24/7 exige le Worker + D1 (Kit1, spec-serveur-autogestion.md).
   Navigateur : window.FameAssistantsGratuits ; Node : require('./assistants-gratuits.js').
   Sous Node, fetch est injecté (options.fetch) pour pouvoir tester sans réseau. */
(function (global) {
  "use strict";

  var SERVEUR_OMEGA = "https://fame-server.thastevefame.workers.dev";
  var ASK_URL = SERVEUR_OMEGA + "/api/omega/ask";
  var LIBRETRANSLATE = ["https://libretranslate.de/translate", "https://translate.terraprint.co/translate", "https://lt.vern.cc/translate"];
  var WIKIPEDIA_URL = "https://fr.wikipedia.org/api/rest_v1/page/summary/";
  var DUCKDUCKGO_URL = "https://api.duckduckgo.com/?format=json&no_html=1&skip_disambig=1&q=";
  var WIKIDATA_URL = "https://query.wikidata.org/sparql?format=json&query=";

  var MOTEURS = [
    { id: "omega-ask", gratuit: true, cle: false, usage: "Dialogue, résumé, raisonnement (conducteur OMEGA AI)" },
    { id: "libretranslate", gratuit: true, cle: false, usage: "Traduction FR/EN des posts et des descriptions" },
    { id: "wikipedia", gratuit: true, cle: false, usage: "Recherche en ligne : résumés d'articles" },
    { id: "wikidata", gratuit: true, cle: false, usage: "Recherche structurée : dates, professions, descriptions" },
    { id: "duckduckgo", gratuit: true, cle: false, usage: "Recherche en ligne : réponses courtes" },
    { id: "resumeur-local", gratuit: true, cle: false, usage: "Résumé extractif hors ligne, aucune donnée envoyée" }
  ];

  /* Un assistant par site : même moteurs gratuits, spécialité propre. */
  var SPECIALITES = {
    "famesoftware": "Comparer les 6 applications et donner leurs prix exacts",
    "thefamecorporation": "Présenter le groupe et arbitrer la cohérence des prix et des chiffres",
    "r3rproduction": "Annoncer les sorties du label et tenir le catalogue MP3",
    "stevefame": "Raconter Steve Fame, gérer le booking et les spectacles",
    "relay": "Recevoir et diffuser les messages et les publications",
    "omega-ai": "Conducteur : classer, router, suivre et synthétiser",
    "marketpulse": "Lire les cours et encadrer les ordres avec leurs limites",
    "business-ultimum": "Tenir devis, factures, clients et projets",
    "bunkers-os-zeta": "Recherche en ligne sécurisée et vérification des sources",
    "wb1": "Suivre les comptes et les dépôts, sans être une banque",
    "famestyle": "Tenir la discographie et les chiffres de Fame Style",
    "chikas": "Tenir l'EP FUSION PURE et l'univers de Chikas",
    "elpadredelacornus": "Tenir l'album Zone du Gourou",
    "kingcognacbear": "Tenir les 2 singles de King Cognac Bear",
    "ftn": "Tenir les 3 albums et la formation de F.T.N.",
    "xchange": "Badges, identifiants vérifiés, fil par badge, traduction FR/EN"
  };

  function assistantPourSite(siteSlug) {
    if (!SPECIALITES[siteSlug]) return null;
    return { site: siteSlug, specialite: SPECIALITES[siteSlug],
      moteurs: MOTEURS.map(function (m) { return m.id; }), gratuit: true, background: true };
  }

  function listAssistants() { return Object.keys(SPECIALITES).map(assistantPourSite); }

  /* --- Helpers purs (testables sans réseau) --- */
  function urlWikipedia(sujet) { return WIKIPEDIA_URL + encodeURIComponent(sujet); }
  function urlDuckDuckGo(requete) { return DUCKDUCKGO_URL + encodeURIComponent(requete); }
  function urlWikidata(sparql) { return WIKIDATA_URL + encodeURIComponent(sparql); }

  /* Résumé extractif local : les 3 premières phrases significatives
     (plus de 40 caractères), sans envoyer aucune donnée. */
  function resumerLocal(texte, maxPhrases) {
    if (!texte) return "";
    maxPhrases = maxPhrases || 3;
    var phrases = texte.split(/(?<=[.!?])\s+/).filter(function (p) { return p.trim().length > 40; });
    return phrases.slice(0, maxPhrases).join(" ");
  }

  /* --- Moteurs gratuits (fetch injectable, pour Node et pour les tests) --- */
  function creerMoteurs(fetchImpl) {
    var fetchFn = fetchImpl || (typeof fetch !== "undefined" ? fetch : null);
    function appeler(url, options) {
      if (!fetchFn) return Promise.reject(new Error("fetch indisponible dans cet environnement"));
      return fetchFn(url, options).then(function (r) {
        if (!r.ok) throw new Error("Service gratuit indisponible (" + r.status + ") : " + url);
        return r.json();
      });
    }
    return {
      /* OMEGA AI : dialogue et raisonnement, sans clé. */
      demanderOmega: function (question, contexte) {
        return appeler(ASK_URL, { method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ prompt: question, context: contexte || "" }) });
      },
      /* Wikipédia : résumé gratuit d'un sujet. */
      rechercherWikipedia: function (sujet) {
        return appeler(urlWikipedia(sujet)).then(function (j) {
          return { titre: j.title, resume: j.extract || "", url: (j.content_urls && j.content_urls.desktop && j.content_urls.desktop.page) || "" };
        });
      },
      /* DuckDuckGo : réponse courte gratuite. */
      rechercherDuckDuckGo: function (requete) {
        return appeler(urlDuckDuckGo(requete)).then(function (j) {
          return { reponse: j.AbstractText || "", source: j.AbstractURL || "", sujets: (j.RelatedTopics || []).slice(0, 5).map(function (t) { return t.Text; }) };
        });
      },
      /* LibreTranslate : traduction gratuite, sans clé (repli sur 3 serveurs). */
      traduire: function (texte, cible) {
        var corps = JSON.stringify({ q: texte, source: "auto", target: cible, format: "text" });
        var essais = LIBRETRANSLATE.slice();
        function essayer() {
          var url = essais.shift();
          if (!url) return Promise.reject(new Error("Traduction gratuite indisponible pour le moment — le texte original reste affiché"));
          return appeler(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: corps })
            .then(function (j) { return j.translatedText; })
            .catch(function () { return essayer(); });
        }
        return essayer();
      },
      resumerLocal: resumerLocal
    };
  }

  /* --- Enrichissement d'une tâche par l'assistant gratuit du site ---
     Selon le type, l'assistant choisit le moteur gratuit adapté et ajoute
     le résultat à tache.sorties, sans jamais inventer un fichier généré. */
  function enrichirTache(moteurs, tache) {
    if (tache.type === "recherche-en-ligne" || tache.type === "verification-source") {
      return moteurs.rechercherWikipedia(tache.objet || tache.titre).then(function (r) {
        return "Recherche Wikipédia — " + r.titre + " : " + r.resume + (r.url ? " (" + r.url + ")" : "");
      }).catch(function () {
        return moteurs.rechercherDuckDuckGo(tache.objet || tache.titre).then(function (r) {
          return "Recherche DuckDuckGo : " + (r.reponse || "aucune réponse courte") + (r.source ? " (" + r.source + ")" : "");
        });
      });
    }
    if (tache.type === "traduction-xchange") {
      var cible = /anglais|english/i.test(tache.objet || "") ? "en" : "fr";
      return moteurs.traduire(tache.objet || tache.titre, cible).then(function (trad) {
        return "Traduction automatique (" + cible + ") : " + trad + " — l'original reste affiché.";
      });
    }
    if (tache.type === "synthese-rapport" || tache.type === "question-generale") {
      return moteurs.demanderOmega(tache.objet || tache.titre, tache.site).then(function (r) {
        return "Réponse OMEGA AI : " + (r.answer || r.response || JSON.stringify(r)).slice(0, 2000);
      });
    }
    return Promise.resolve(null); /* type sans enrichissement gratuit : le site exécute seul */
  }

  /* --- Background : un minuteur par site ---
     demarrer(site, file, routeur, {intervalleMs, fetch}) : toutes les
     `intervalleMs` (défaut 60 s), le site prend sa prochaine tâche, l'enrichit
     avec les moteurs gratuits, puis l'exécute. Retourne { arreter }. */
  function demarrer(siteSlug, file, routeur, options) {
    options = options || {};
    var intervalle = options.intervalleMs || 60000;
    var moteurs = creerMoteurs(options.fetch);
    var assistant = assistantPourSite(siteSlug);
    if (!assistant) throw new Error("Site inconnu : " + siteSlug);
    var timer = setInterval(function () {
      var resume = file.tick([siteSlug], routeur);
      resume.details.forEach(function (d) {
        if (d.etat !== "fait") return;
        var t = file.trouver(d.id);
        if (!t) return;
        enrichirTache(moteurs, t).then(function (enrichi) {
          if (enrichi) { t.sorties = (t.sorties || "") + "\n[Assistant gratuit] " + enrichi; }
        }).catch(function () { /* enrichissement gratuit indisponible : la tâche reste faite */ });
      });
    }, intervalle);
    if (typeof timer.unref === "function") timer.unref();
    return { assistant: assistant, intervalleMs: intervalle,
      arreter: function () { clearInterval(timer); } };
  }

  var api = { MOTEURS: MOTEURS, SPECIALITES: SPECIALITES,
    assistantPourSite: assistantPourSite, listAssistants: listAssistants,
    urlWikipedia: urlWikipedia, urlDuckDuckGo: urlDuckDuckGo, urlWikidata: urlWikidata,
    resumerLocal: resumerLocal, creerMoteurs: creerMoteurs,
    enrichirTache: enrichirTache, demarrer: demarrer,
    ASK_URL: ASK_URL, LIBRETRANSLATE: LIBRETRANSLATE };

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  global.FameAssistantsGratuits = api;
})(typeof window !== "undefined" ? window : globalThis);
