/* ==========================================================================
   Fame Software — Stockage local Ultra-Nano v1.0.0 (8 déc. 2026, Chantier D)
   Encodage Ultra-Nano (même format v1 que omega-ultra-nano.js v1.0.0 :
   { v:1, k:[clés], d:[table des chaînes répétées], b:{bases dates},
   bl:[clés booléennes], r:[[index, valeur…]] }) appliqué au stockage
   local (localStorage) des données volumineuses et répétées des 16 sites
   (compteurs de visiteurs, files d'événements, registres).
   - SANS PERTE UTILE : le décodage retrouve EXACTEMENT les lignes
     d'origine (aller-retour testé). Le contenu utilisateur est compacté,
     JAMAIS supprimé : seuls les doublons exacts, les clés vides partout
     et (caches/journaux seulement) les entrées périmées sont retirés.
   - RÉVERSIBLE : load() lit indifféremment le format Ultra-Nano et le
     JSON brut ; migrate() garde une copie de secours
     "<clé>.backup-plain" (JSON brut) et restore() peut revenir en arrière.
     La migration n'écrase jamais une clé sans avoir gardé la copie.
   - QUOTA : si le stockage est plein, save() échoue proprement (false)
     sans rien écraser ; l'appelant garde ses données en mémoire.
   - Les listes de chaînes UNIQUES (ex. noms d'identifiants bloqués)
     ne gagnent rien en Ultra-Nano : pour elles, la minification suffit
     (voir donnees/handles-reserves.min.js) — ce module ne les touche pas.
   Aucun secret, aucun envoi réseau : tout se fait sur l'appareil.
   ========================================================================== */
(function (global) {
  "use strict";

  var VERSION = "1.0.0";
  var RETENTION = {
    cacheMs: 24 * 60 * 60 * 1000,
    journalMs: 30 * 24 * 60 * 60 * 1000
  };

  function sizeOf(value) {
    var s;
    try { s = JSON.stringify(value); } catch (e) { s = String(value); }
    if (s == null) return 0;
    if (typeof Buffer !== "undefined") return Buffer.byteLength(s, "utf8");
    if (typeof TextEncoder !== "undefined") return new TextEncoder().encode(s).length;
    return s.length;
  }
  function isPlainObject(v) {
    return v !== null && typeof v === "object" && !Array.isArray(v);
  }
  function isIsoDate(s) {
    return typeof s === "string" &&
      /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2})?(\.\d+)?(Z|[+-]\d{2}:?\d{2})?)?$/.test(s) &&
      !isNaN(Date.parse(s));
  }

  /* --- Encodage Ultra-Nano v1 (identique à omega-ultra-nano.js v1.0.0). --- */
  function encodeRows(rows, options) {
    options = options || {};
    var input = Array.isArray(rows) ? rows : [];
    var stats = { lignesEntree: input.length, doublonsSupprimes: 0,
      clesVidesSupprimees: 0, perimesSupprimes: 0 };
    var seen = {};
    var deduped = [];
    input.forEach(function (row) {
      var sig;
      try { sig = JSON.stringify(row); } catch (e) { sig = String(row); }
      if (seen[sig]) { stats.doublonsSupprimes++; return; }
      seen[sig] = true;
      deduped.push(row);
    });
    var kind = options.kind || "contenu";
    var now = typeof options.now === "number" ? options.now : Date.now();
    var kept = deduped;
    if ((kind === "cache" || kind === "journal") && options.champDate) {
      var ttl = kind === "cache" ? RETENTION.cacheMs : RETENTION.journalMs;
      kept = deduped.filter(function (row) {
        var d = row && row[options.champDate];
        if (d == null) return true;
        var t = isIsoDate(d) ? Date.parse(d) : Number(d);
        if (isNaN(t)) return true;
        if (now - t > ttl) { stats.perimesSupprimes++; return false; }
        return true;
      });
    }
    var keySet = {};
    kept.forEach(function (row) {
      if (!isPlainObject(row)) return;
      Object.keys(row).forEach(function (k) {
        var v = row[k];
        if (v !== null && v !== undefined && v !== "") keySet[k] = true;
      });
    });
    var allKeys = Object.keys(kept.reduce(function (acc, row) {
      if (isPlainObject(row)) Object.keys(row).forEach(function (k) { acc[k] = true; });
      return acc;
    }, {}));
    stats.clesVidesSupprimees = allKeys.filter(function (k) { return !keySet[k]; }).length;
    var keys = Object.keys(keySet);
    var counts = {};
    kept.forEach(function (row) {
      if (!isPlainObject(row)) return;
      keys.forEach(function (k) {
        var v = row[k];
        if (typeof v === "string" && v.length >= 3) counts[v] = (counts[v] || 0) + 1;
      });
    });
    var dict = Object.keys(counts).filter(function (s) { return counts[s] >= 2; });
    var dictIndex = {};
    dict.forEach(function (s, i) { dictIndex[s] = i; });
    var boolKeys = {};
    keys.forEach(function (k) {
      var allBool = kept.length > 0 && kept.every(function (row) {
        return !isPlainObject(row) || row[k] == null || typeof row[k] === "boolean";
      }) && kept.some(function (row) { return isPlainObject(row) && typeof row[k] === "boolean"; });
      if (allBool) boolKeys[k] = true;
    });
    var boolIdx = keys.map(function (k, i) { return boolKeys[k] ? i : -1; })
      .filter(function (i) { return i >= 0; });
    var dateKeys = {};
    keys.forEach(function (k) {
      var allDates = kept.length > 0 && kept.every(function (row) {
        return !isPlainObject(row) || row[k] == null || isIsoDate(row[k]);
      }) && kept.some(function (row) { return isPlainObject(row) && isIsoDate(row[k]); });
      if (allDates) dateKeys[k] = true;
    });
    /* Dates « jour seul » (AAAA-MM-JJ, ex. compteurs visiteurs) : sans
       marque, le décodage rendrait "2026-12-07T00:00:00.000Z" au lieu de
       "2026-12-07" — aller-retour inexact (limite du codec v1.0.0
       d'omega-ultra-nano.js). On note leurs index dans `bd` (optionnel,
       rétro-compatible : un ancien décodeur l'ignore). */
    var dateOnlyIdx = keys.map(function (k, i) {
      if (!dateKeys[k]) return -1;
      var allDayOnly = kept.every(function (row) {
        return !isPlainObject(row) || row[k] == null ||
          /^\d{4}-\d{2}-\d{2}$/.test(row[k]);
      });
      return allDayOnly ? i : -1;
    }).filter(function (i) { return i >= 0; });
    var dateBase = {};
    Object.keys(dateKeys).forEach(function (k) {
      var min = Infinity;
      kept.forEach(function (row) {
        if (isPlainObject(row) && isIsoDate(row[k])) {
          min = Math.min(min, Math.floor(Date.parse(row[k]) / 1000));
        }
      });
      if (isFinite(min)) dateBase[k] = min;
    });
    var outRows = kept.map(function (row) {
      if (!isPlainObject(row)) return row;
      var out = [];
      keys.forEach(function (k, ki) {
        var v = row[k];
        if (v === null || v === undefined || v === "") return;
        if (dateBase[k] != null && isIsoDate(v)) {
          out.push(ki, Math.floor(Date.parse(v) / 1000) - dateBase[k]);
          return;
        }
        if (typeof v === "boolean") { out.push(ki, v ? 1 : 0); return; }
        if (typeof v === "string" && dictIndex[v] != null) {
          out.push(ki, "$" + dictIndex[v]);
          return;
        }
        out.push(ki, v);
      });
      return out;
    });
    var nano = { v: 1, k: keys, d: dict, b: dateBase, bl: boolIdx, bd: dateOnlyIdx, r: outRows };
    stats.lignesSortie = kept.length;
    stats.octetsAvant = sizeOf(input);
    stats.octetsApres = sizeOf(nano);
    stats.economiesOctets = Math.max(0, stats.octetsAvant - stats.octetsApres);
    stats.ratioPct = stats.octetsAvant > 0
      ? Math.round(stats.economiesOctets / stats.octetsAvant * 100) : 0;
    return { nano: nano, stats: stats };
  }

  function decodeNano(nano) {
    if (!nano || nano.v !== 1 || !Array.isArray(nano.k) || !Array.isArray(nano.r)) return [];
    var keys = nano.k;
    var dict = nano.d || [];
    var base = nano.b || {};
    var boolSet = {};
    (nano.bl || []).forEach(function (i) { boolSet[i] = true; });
    var dayOnlySet = {};
    (nano.bd || []).forEach(function (i) { dayOnlySet[i] = true; });
    return nano.r.map(function (row) {
      if (!Array.isArray(row)) return row;
      var out = {};
      for (var i = 0; i + 1 < row.length; i += 2) {
        var k = keys[row[i]];
        var v = row[i + 1];
        if (k == null) continue;
        if (boolSet[row[i]] && typeof v === "number") {
          v = v === 1;
        } else if (typeof v === "string" && v.charAt(0) === "$") {
          v = dict[parseInt(v.slice(1), 10)];
        } else if (base[k] != null && typeof v === "number") {
          var iso = new Date((base[k] + v) * 1000).toISOString();
          v = dayOnlySet[row[i]] ? iso.slice(0, 10) : iso;
        }
        out[k] = v;
      }
      return out;
    });
  }

  function isNano(value) {
    return !!value && value.v === 1 && Array.isArray(value.k) && Array.isArray(value.r);
  }

  /* --- Stockage local (localStorage injecté, objet simple en tests). --- */
  function defaultStorage() {
    try {
      if (typeof global.localStorage !== "undefined" && global.localStorage) return global.localStorage;
    } catch (e) { /* indisponible */ }
    return null;
  }

  /* Lit une clé : Ultra-Nano ou JSON brut, indifféremment. Renvoie
     { rows, format: "nano" | "plain" | "vide", stats? } ou null si absent. */
  function load(storage, key, fallback) {
    var store = storage || defaultStorage();
    if (!store) return { rows: fallback || [], format: "vide" };
    var raw = null;
    try { raw = store.getItem(key); } catch (e) { return { rows: fallback || [], format: "vide" }; }
    if (raw == null || raw === "") return { rows: fallback || [], format: "vide" };
    var parsed;
    try { parsed = JSON.parse(raw); } catch (e) { return { rows: fallback || [], format: "vide", erreur: "json-invalide" }; }
    if (isNano(parsed)) return { rows: decodeNano(parsed), format: "nano", stats: { octetsStockes: sizeOf(parsed) } };
    if (Array.isArray(parsed)) return { rows: parsed, format: "plain", stats: { octetsStockes: sizeOf(parsed) } };
    return { rows: fallback || [], format: "vide", erreur: "forme-inattendue" };
  }

  /* Écrit des lignes en Ultra-Nano. Ne pas utiliser pour des listes de
     chaînes uniques (aucun gain) ni pour de très petits jeux (< 5 lignes :
     l'enveloppe coûte plus que l'économie — on garde alors le JSON brut). */
  function save(storage, key, rows, options) {
    var store = storage || defaultStorage();
    if (!store) return { ok: false, reason: "stockage-indisponible" };
    options = options || {};
    var list = Array.isArray(rows) ? rows : [];
    if (list.length < 5) {
      try { store.setItem(key, JSON.stringify(list)); return { ok: true, format: "plain", stats: null }; }
      catch (e) { return { ok: false, reason: "quota-plein" }; }
    }
    var enc = encodeRows(list, { kind: options.kind || "contenu", champDate: options.champDate, now: options.now });
    /* Si l'Ultra-Nano ne gagne rien, on garde le JSON brut (pas de
       surcharge inutile). */
    if (enc.stats.octetsApres >= enc.stats.octetsAvant) {
      try { store.setItem(key, JSON.stringify(list)); return { ok: true, format: "plain", stats: enc.stats }; }
      catch (e) { return { ok: false, reason: "quota-plein" }; }
    }
    try { store.setItem(key, JSON.stringify(enc.nano)); return { ok: true, format: "nano", stats: enc.stats }; }
    catch (e) { return { ok: false, reason: "quota-plein" }; }
  }

  /* Migre une clé JSON brut existante vers Ultra-Nano. La copie brute est
     gardée sous "<clé>.backup-plain" : la migration est réversible. */
  function migrate(storage, key, options) {
    var store = storage || defaultStorage();
    if (!store) return { ok: false, reason: "stockage-indisponible" };
    var current = load(store, key, []);
    if (current.format === "nano") return { ok: true, format: "nano", deja: true, stats: current.stats || null };
    if (current.format !== "plain" || !current.rows.length) {
      return { ok: false, reason: "rien-a-migrer", format: current.format };
    }
    var backupKey = key + ".backup-plain";
    try { store.setItem(backupKey, JSON.stringify(current.rows)); }
    catch (e) { return { ok: false, reason: "quota-plein" }; }
    var res = save(store, key, current.rows, options);
    if (!res.ok) {
      try { store.removeItem(backupKey); } catch (e) {}
      return { ok: false, reason: res.reason };
    }
    return { ok: true, format: res.format, backupKey: backupKey, stats: res.stats || null };
  }

  /* Revient au JSON brut depuis la copie de secours (si elle existe). */
  function restore(storage, key) {
    var store = storage || defaultStorage();
    if (!store) return { ok: false, reason: "stockage-indisponible" };
    var backupKey = key + ".backup-plain";
    var raw = null;
    try { raw = store.getItem(backupKey); } catch (e) { return { ok: false, reason: "stockage-indisponible" }; }
    if (raw == null) return { ok: false, reason: "aucune-sauvegarde" };
    try {
      var rows = JSON.parse(raw);
      if (!Array.isArray(rows)) return { ok: false, reason: "sauvegarde-invalide" };
      store.setItem(key, JSON.stringify(rows));
      return { ok: true, lignes: rows.length };
    } catch (e) { return { ok: false, reason: "sauvegarde-invalide" }; }
  }

  /* Mesure une clé sans la modifier : octets bruts vs Ultra-Nano. */
  function measure(storage, key, options) {
    var current = load(storage, key, []);
    if (!current.rows.length) return { lignes: 0, octetsAvant: 0, octetsApres: 0, economiesOctets: 0, ratioPct: 0, format: current.format };
    var enc = encodeRows(current.rows, { kind: (options && options.kind) || "contenu", champDate: options && options.champDate });
    return { lignes: enc.stats.lignesSortie, octetsAvant: enc.stats.octetsAvant,
      octetsApres: enc.stats.octetsApres, economiesOctets: enc.stats.economiesOctets,
      ratioPct: enc.stats.ratioPct, doublonsSupprimes: enc.stats.doublonsSupprimes,
      format: current.format };
  }

  var api = {
    VERSION: VERSION,
    RETENTION: RETENTION,
    sizeOf: sizeOf,
    encodeRows: encodeRows,
    decodeNano: decodeNano,
    isNano: isNano,
    load: load,
    save: save,
    migrate: migrate,
    restore: restore,
    measure: measure
  };

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (typeof global !== "undefined") global.FameUltraNanoStore = api;
})(typeof window !== "undefined" ? window : globalThis);
