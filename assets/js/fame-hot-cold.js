/* fame-hot-cold.js v1.0.0 — Separation chaud/froid + dedup (chantier A/3, 8 dec. 2026)
 *
 * CHAUD (ce qui s'affiche, servi vite, compresse, dedup) :
 *   GitHub Pages + R2 — HTML, JS, CSS, JSON, images WebP/JPG, audio Opus/MP3,
 *   video WebM/MP4. Un meme contenu (meme hash) n'existe qu'UNE fois :
 *   le manifeste du site donne l'URL canonique, les autres copies sont des
 *   alias a supprimer (voir hot-cold-manifest.json).
 *
 * FROID (originaux, archives, sauvegardes — jamais affiches) :
 *   Google Drive — originaux WAV/FLAC, PSD/TIFF, ZIP d'archives, .bak,
 *   sauvegardes. Jamais dans GitHub Pages ni dans R2.
 *
 * Sans backend (routes /api/.../media en 404) : tout fonctionne en local —
 * classification, recherche de doublon dans le manifeste, decision
 * d'envoi. Rien n'est simule : sans R2, l'envoi reste local comme avant.
 *
 * Cle de dedup : le SHA git du blob (SHA-1 de "blob <taille>\\0" + contenu),
 * le meme que l'inventaire distant — pas besoin de telecharger les blobs
 * pour comparer. Le SHA-256 reste disponible pour les nouveaux envois.
 */
(function (global) {
  'use strict';

  var VERSION = '1.0.0';

  /* Extensions / motifs FROID : jamais servis aux visiteurs. */
  var COLD_EXTS = ['.zip', '.bak', '.orig', '.wav', '.flac', '.psd',
    '.tif', '.tiff', '.aif', '.aiff', '.7z', '.rar', '.tar', '.gz'];
  var COLD_DIRS = ['/originaux/', '/originals/', '/archives/', '/archive/',
    '/backup/', '/backups/', '/sauvegarde/', '/sauvegardes/', '/cold/'];
  /* Extensions CHAUD : servies aux visiteurs (compressees, dedup). */
  var HOT_EXTS = ['.html', '.js', '.css', '.json', '.webp', '.jpg', '.jpeg',
    '.png', '.svg', '.ico', '.mp3', '.opus', '.ogg', '.webm', '.mp4',
    '.m4a', '.gif', '.avif'];

  function extOf(path) {
    var p = String(path || '').toLowerCase();
    var i = p.lastIndexOf('.');
    return i >= 0 ? p.slice(i) : '';
  }

  function isColdPath(path) {
    var p = '/' + String(path || '').toLowerCase().replace(/^\/+/, '');
    for (var i = 0; i < COLD_DIRS.length; i++) {
      if (p.indexOf(COLD_DIRS[i]) !== -1) return true;
    }
    return COLD_EXTS.indexOf(extOf(p)) !== -1;
  }

  /* Classification chaud/froid d'un fichier.
   * Retour : { tier: 'hot'|'cold', kind, reason, action }
   *  kind : media | code | page | donnees | playlist-nano | archive-zip |
   *         original-froid | autre
   *  action : 'pages-r2' (chaud) | 'drive' (froid) */
  function classify(path, sizeBytes) {
    var p = String(path || '');
    var ext = extOf(p);
    var size = typeof sizeBytes === 'number' ? sizeBytes : -1;
    var kind = 'autre';
    if (/\.nano\.json$/i.test(p)) kind = 'playlist-nano';
    else if (ext === '.zip') kind = 'archive-zip';
    else if (['.mp3', '.opus', '.ogg', '.webm', '.mp4', '.m4a', '.jpg',
      '.jpeg', '.png', '.webp', '.gif', '.svg', '.avif'].indexOf(ext) !== -1) kind = 'media';
    else if (ext === '.js' || ext === '.css') kind = 'code';
    else if (ext === '.html') kind = 'page';
    else if (ext === '.json') kind = 'donnees';
    else if (isColdPath(p)) kind = 'original-froid';
    if (isColdPath(p)) {
      return { tier: 'cold', kind: kind,
        reason: 'Original / archive / sauvegarde : jamais affiche, Drive uniquement.',
        action: 'drive' };
    }
    if (HOT_EXTS.indexOf(ext) !== -1 || kind === 'playlist-nano') {
      return { tier: 'hot', kind: kind,
        reason: 'Affiche aux visiteurs : Pages/R2, compresse, dedup.',
        action: 'pages-r2' };
    }
    return { tier: 'hot', kind: kind,
      reason: 'Fichier de site sans regle froide : garde en chaud par defaut.',
      action: 'pages-r2' };
  }

  /* SHA-1 git d'un blob : sha1("blob <len>\\0" + contenu).
   * Meme valeur que `git hash-object` et que le SHA du manifeste. */
  function sha1Hex(bytes) {
    if (!global.crypto || !global.crypto.subtle) {
      return Promise.reject(new Error('crypto.subtle indisponible'));
    }
    var head = new TextEncoder().encode('blob ' + bytes.byteLength + '\0');
    var all = new Uint8Array(head.length + bytes.byteLength);
    all.set(head, 0);
    all.set(new Uint8Array(bytes), head.length);
    return global.crypto.subtle.digest('SHA-1', all).then(function (buf) {
      return Array.prototype.map.call(new Uint8Array(buf), function (b) {
        return ('0' + b.toString(16)).slice(-2);
      }).join('');
    });
  }

  function sha256Hex(bytes) {
    if (!global.crypto || !global.crypto.subtle) {
      return Promise.reject(new Error('crypto.subtle indisponible'));
    }
    return global.crypto.subtle.digest('SHA-256', bytes).then(function (buf) {
      return Array.prototype.map.call(new Uint8Array(buf), function (b) {
        return ('0' + b.toString(16)).slice(-2);
      }).join('');
    });
  }

  /* Registre de dedup construit depuis un manifeste hot-cold-manifest.json.
   * manifest = { hot: [{path, sha, size, url}], cold: [...],
   *              duplicates: [{sha, size, keep, remove: [...]}] } */
  function Registry(manifest) {
    this.manifest = manifest || { hot: [], cold: [], duplicates: [] };
    this.bySha = {};
    var hot = this.manifest.hot || [];
    for (var i = 0; i < hot.length; i++) {
      if (hot[i] && hot[i].sha && !this.bySha[hot[i].sha]) {
        this.bySha[hot[i].sha] = hot[i];
      }
    }
    this.duplicates = this.manifest.duplicates || [];
  }
  Registry.prototype.findBySha = function (sha) {
    return this.bySha[String(sha || '').toLowerCase()] || null;
  };
  Registry.prototype.canonicalUrl = function (sha, fallbackUrl) {
    var e = this.findBySha(sha);
    return e ? e.url : (fallbackUrl || null);
  };
  Registry.prototype.wasteBytes = function () {
    var w = 0;
    for (var i = 0; i < this.duplicates.length; i++) {
      w += (this.duplicates[i].size || 0) *
        Math.max(0, ((this.duplicates[i].remove || []).length));
    }
    return w;
  };
  Registry.prototype.totals = function () {
    function sum(list) {
      var n = 0, files = 0;
      for (var i = 0; i < (list || []).length; i++) {
        n += list[i].size || 0; files++;
      }
      return { files: files, bytes: n };
    }
    return { hot: sum(this.manifest.hot), cold: sum(this.manifest.cold),
      duplicates: this.duplicates.length, wasteBytes: this.wasteBytes() };
  };

  /* Decision avant envoi d'un fichier utilisateur (XchanGe / OMEGA AI).
   * Entree : { name, size, sha1?, sha256? } ; registry : Registry (ou null).
   * Sortie : { decision: 'reuse'|'upload-hot'|'cold-drive'|'upload-local',
   *            url?, reason }
   *  - reuse : contenu deja en ligne (meme SHA) -> aucune re-ecriture,
   *    on reutilise l'URL canonique. Aucun octet supplementaire stocke.
   *  - cold-drive : original/archive -> Drive, jamais R2/Pages.
   *  - upload-hot : nouveau contenu chaud -> R2 (ou repli local si R2 404).
   *  Sans registry (manifeste non charge) : jamais de faux 'reuse'. */
  function decideUpload(file, registry) {
    var name = (file && file.name) || '';
    var c = classify(name, file && file.size);
    if (c.tier === 'cold') {
      return { decision: 'cold-drive', reason: c.reason };
    }
    if (registry) {
      var sha = file && (file.sha1 || file.sha256);
      if (sha) {
        var hit = registry.findBySha(sha);
        if (hit) {
          return { decision: 'reuse', url: hit.url,
            reason: 'Contenu deja en ligne (' + hit.path + ') : URL canonique reutilisee, 0 octet stocke.' };
        }
      }
    }
    return { decision: 'upload-hot', reason: c.reason };
  }

  /* Comptabilite stockage : chaud (R2 10 Go gratuits) vs froid (Drive). */
  function storageSummary(manifests) {
    var hot = 0, cold = 0, waste = 0, files = 0;
    (manifests || []).forEach(function (m) {
      var r = new Registry(m);
      var t = r.totals();
      hot += t.hot.bytes; cold += t.cold.bytes; waste += t.wasteBytes;
      files += t.hot.files + t.cold.files;
    });
    var R2_FREE = 10 * 1024 * 1024 * 1024;
    return { sites: (manifests || []).length, files: files,
      hotBytes: hot, coldBytes: cold, wasteBytes: waste,
      r2FreeBytes: R2_FREE, r2UsedPct: +(100 * hot / R2_FREE).toFixed(2),
      r2HeadroomBytes: R2_FREE - hot };
  }

  function loadManifest(url) {
    return fetch(url, { cache: 'no-store' }).then(function (res) {
      if (!res.ok) throw new Error('Manifeste indisponible (' + res.status + ')');
      return res.json();
    }).then(function (m) { return new Registry(m); });
  }

  var FameHotCold = {
    version: VERSION,
    classify: classify,
    isColdPath: isColdPath,
    sha1Hex: sha1Hex,
    sha256Hex: sha256Hex,
    Registry: Registry,
    decideUpload: decideUpload,
    storageSummary: storageSummary,
    loadManifest: loadManifest
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = FameHotCold;
  global.FameHotCold = FameHotCold;
})(typeof window !== 'undefined' ? window : globalThis);
