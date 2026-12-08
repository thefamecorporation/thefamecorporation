/* fame-portails-applications.js — section unique « Nos portails et applications » (v1.0.0, 7 déc. 2026).
 *
 * COPIE CANONIQUE : ~/workspace/fame-software/portails-applications/assets/js/fame-portails-applications.js
 * Déployée telle quelle dans assets/js/ de chaque site (16 sites).
 *
 * But (demande de Steve, 7 déc. 2026) : chaque page affiche UNE SEULE section
 * « Nos portails et applications », en bas des sections de la page, avec la
 * liste complète des 16 sites — chaque nom lié une seule fois à son adresse
 * exacte et à jour — et aucune autre copie de cette même liste sur la page.
 *
 * Ce que fait le module, au chargement (une seule fois, tout en try/catch) :
 *  1. Il choisit LA section portails de la page (#nos-portails-applications,
 *     #nos-portails, #portails, ou la première <section> titrée « Nos portails »),
 *     ou il en crée une s'il n'y en a pas.
 *  2. Il retitre cette section « Nos portails et applications » (FR/EN selon
 *     <html lang>), corrige le texte périmé « neuf portails » en « seize sites »,
 *     et reconstruit sa liste avec exactement les 16 liens du registre SITES16,
 *     chacun une seule fois. Le reste du contenu de la section (cartes, textes)
 *     n'est pas touché.
 *  3. Il déplace cette section en bas des sections de la page (fin de <main>,
 *     sinon juste avant <footer>).
 *  4. Il supprime les autres copies de la même liste dans le corps de la page
 *     (.portals-bar, .portal-links, .eco-links, sections « Nos portails »
 *     supplémentaires). Les menus de navigation (panneau latéral, barre de
 *     navigation) sont conservés : ce sont des menus, pas la section.
 *  5. Il réécrit les anciennes adresses vers les adresses à jour (Steve Fame
 *     -> r3rproduction.github.io/stevefame/, XchanGe ->
 *     thefamecorporation.github.io/xchange/).
 *
 * Adresses à jour (7 déc. 2026) : Steve Fame est en ligne sur
 * r3rproduction.github.io/stevefame/ (200). XchanGe est liée vers sa nouvelle
 * adresse thefamecorporation.github.io/xchange/ — qui répond encore 404 tant
 * que GitHub Pages n'est pas activé sur thefamecorporation/xchange (à faire
 * par navigateur) ; l'ancienne adresse r3rproduction.github.io/xchange/
 * reste en ligne jusque-là.
 * Aucune donnée inventée : noms et adresses repris du registre SITES16
 * (même registre que fame-panels.js v1.3.1).
 */
(function () {
  "use strict";

  var SITES16 = [
    { name: "Fame Software", url: "https://thefamecorporation.github.io/famesoftware/" },
    { name: "The Fame Corporation", url: "https://thefamecorporation.github.io/thefamecorporation/" },
    { name: "R3R Production", url: "https://thefamecorporation.github.io/r3rproduction/" },
    { name: "Steve Fame", url: "https://r3rproduction.github.io/stevefame/" },
    { name: "Fame Style", url: "https://r3rproduction.github.io/famestyle/" },
    { name: "Chikas", url: "https://r3rproduction.github.io/chikas/" },
    { name: "El-Padré de la Cornus", url: "https://r3rproduction.github.io/elpadredelacornus/" },
    { name: "King Cognac Bear", url: "https://r3rproduction.github.io/kingcognacbear/" },
    { name: "F.T.N.", url: "https://r3rproduction.github.io/ftn/" },
    { name: "Relay", url: "https://thefamecorporation.github.io/relay/" },
    { name: "OMEGA AI", url: "https://thefamecorporation.github.io/omega-ai/" },
    { name: "MarketPulse", url: "https://thefamecorporation.github.io/marketpulse/" },
    { name: "Business Ultimum", url: "https://thefamecorporation.github.io/business-ultimum/" },
    { name: "Bunkers OS Zeta", url: "https://thefamecorporation.github.io/bunkers-os-zeta/" },
    { name: "WB1", url: "https://thefamecorporation.github.io/wb1/" },
    { name: "XchanGe", url: "https://thefamecorporation.github.io/xchange/" }
  ];

  /* Anciennes adresses -> adresses à jour (avec et sans barre oblique finale). */
  var OLD_URLS = {
    "https://thefamecorporation.github.io/stevefame/": SITES16[3].url,
    "https://thefamecorporation.github.io/stevefame": SITES16[3].url,
    "https://r3rproduction.github.io/xchange/": SITES16[15].url,
    "https://r3rproduction.github.io/xchange": SITES16[15].url
  };

  function lang() {
    try { return document.documentElement.lang === "en" ? "en" : "fr"; } catch (e) { return "fr"; }
  }
  function t(fr, en) { return lang() === "en" ? en : fr; }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function $(sel, root) { try { return (root || document).querySelector(sel); } catch (e) { return null; } }
  function $all(sel, root) {
    try { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); } catch (e) { return []; }
  }

  /* Nombre d'adresses du registre (anciennes comprises) présentes dans les liens d'un élément.
     Comparaison sans barre oblique finale, et par suffixe de chemin (les liens
     relatifs ../artiste/ des portails artistes comptent aussi). */
  function normUrl(h) {
    h = String(h || "").replace(/\/+$/, "");
    var i = h.indexOf("#");
    if (i !== -1) h = h.slice(0, i);
    return h;
  }
  function siteLinkCount(el) {
    if (!el) return 0;
    var hrefs = {};
    $all("a[href]", el).forEach(function (a) {
      var h = a.getAttribute("href") || "";
      if (OLD_URLS[h]) h = OLD_URLS[h];
      hrefs[normUrl(h)] = true;
    });
    var n = 0;
    SITES16.forEach(function (s) {
      var nu = normUrl(s.url);
      var seg = nu.slice(nu.lastIndexOf("/"));
      var hit = false;
      Object.keys(hrefs).forEach(function (h) {
        if (h === nu || h.slice(-seg.length) === seg) hit = true;
      });
      if (hit) n++;
    });
    return n;
  }
  function headingIsPortails(el) {
    if (!el) return false;
    var h = el.querySelector("h2, h3");
    if (!h) return false;
    var txt = (h.textContent || "").replace(/^\s+|\s+$/g, "").toLowerCase();
    return txt.indexOf("nos portails") === 0 || txt.indexOf("our portals") === 0;
  }

  function buildListHTML() {
    var html = "";
    SITES16.forEach(function (s) {
      html += '<li><a href="' + esc(s.url) + '">' + esc(s.name) + "</a></li>";
    });
    return html;
  }

  function fixIntroText(sec) {
    $all("p, div", sec).forEach(function (el) {
      var txt = el.textContent || "";
      if (txt.indexOf("neuf portails") !== -1 || txt.indexOf("Nine portals") !== -1 ||
          txt.indexOf("nine portals") !== -1) {
        var fr = "Les seize sites de l'écosystème Fame Software, tous reliés entre eux.";
        var en = "The sixteen sites of the Fame Software ecosystem, all linked to each other.";
        if (el.getAttribute("data-fr") != null) el.setAttribute("data-fr", fr);
        if (el.getAttribute("data-en") != null) el.setAttribute("data-en", en);
        /* Ne réécrire que les paragraphes d'introduction courts, pas les cartes. */
        if (el.children.length === 0 && txt.length < 120) el.textContent = t(fr, en);
      }
    });
  }

  function convertSection(sec) {
    sec.setAttribute("data-fpa", "v1.0.0");
    if (!sec.getAttribute("id")) sec.setAttribute("id", "nos-portails-applications");
    var head = sec.querySelector("h2, h3");
    if (!head) {
      head = document.createElement("h2");
      sec.insertBefore(head, sec.firstChild);
    }
    head.setAttribute("data-fr", "Nos portails et applications");
    head.setAttribute("data-en", "Our portals and applications");
    head.textContent = t("Nos portails et applications", "Our portals and applications");
    fixIntroText(sec);
    /* La liste : première <ul>/<ol> de la section, reconstruite avec les 16 liens.
       Les autres listes de la section qui reprennent les portails sont supprimées. */
    var lists = $all("ul, ol", sec);
    var list = lists.length ? lists[0] : null;
    if (!list) {
      list = document.createElement("ul");
      list.className = "portails-applications-liste";
      sec.appendChild(list);
    }
    list.innerHTML = buildListHTML();
    list.setAttribute("data-fpa-list", "16");
    lists.slice(1).forEach(function (other) {
      if (siteLinkCount(other) >= 4 && other !== list) {
        try { other.parentNode.removeChild(other); } catch (e) {}
      }
    });
    return sec;
  }

  function findCanonical() {
    var sec = $("section#nos-portails-applications") || $("#nos-portails-applications") ||
      $("section#nos-portails") || $("#nos-portails") ||
      $("section#portails") || $("#portails");
    if (sec) return sec;
    var sections = $all("section");
    for (var i = 0; i < sections.length; i++) {
      if (headingIsPortails(sections[i])) return sections[i];
    }
    return null;
  }

  function createSection() {
    var sec = document.createElement("section");
    sec.setAttribute("id", "nos-portails-applications");
    sec.setAttribute("class", "portails-applications");
    sec.setAttribute("aria-labelledby", "nos-portails-applications-titre");
    var head = document.createElement("h2");
    head.setAttribute("id", "nos-portails-applications-titre");
    sec.appendChild(head);
    var p = document.createElement("p");
    p.textContent = t("Les seize sites de l'écosystème Fame Software, tous reliés entre eux.",
      "The sixteen sites of the Fame Software ecosystem, all linked to each other.");
    sec.appendChild(p);
    return sec;
  }

  function moveToBottom(sec) {
    try {
      var main = $("main");
      if (main) { main.appendChild(sec); return; }
      var footer = $("footer");
      if (footer && footer.parentNode) { footer.parentNode.insertBefore(sec, footer); return; }
      document.body.appendChild(sec);
    } catch (e) {}
  }

  function removeDuplicates(canonical) {
    /* Autres copies de la même liste dans le corps de la page (barre du haut,
       paragraphe de liens, pied de page). Les <nav> ne sont pas touchés. */
    $all(".portals-bar, .portal-links, .eco-links").forEach(function (el) {
      if (el === canonical) return;
      try { el.parentNode.removeChild(el); } catch (e) {}
    });
    $all("section").forEach(function (sec) {
      if (sec === canonical) return;
      if (headingIsPortails(sec) && siteLinkCount(sec) >= 4) {
        try { sec.parentNode.removeChild(sec); } catch (e) {}
      }
    });
  }

  function fixOldLinks() {
    $all("a[href]").forEach(function (a) {
      var h = a.getAttribute("href");
      if (h && OLD_URLS[h]) a.setAttribute("href", OLD_URLS[h]);
    });
  }

  function run() {
    try {
      var sec = findCanonical();
      if (!sec) sec = createSection();
      convertSection(sec);
      moveToBottom(sec);
      removeDuplicates(sec);
      fixOldLinks();
    } catch (e) { /* la page reste utilisable sans la section unifiée */ }
  }

  try {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", run);
    } else {
      run();
    }
  } catch (e) {}

  /* Exposé pour tests locaux uniquement (navigateur : window.FamePortailsApplications). */
  try {
    window.FamePortailsApplications = {
      version: "1.0.0",
      sites16: SITES16,
      run: run
    };
  } catch (e) {}
})();
