/* ==========================================================================
   Fame Software — Compression avant envoi, toujours (partagée, 16 sites)
   v2.0.0 (8 déc. 2026, Steve — chantier B/3)
   Pipeline client unique, branché aux feuilles de publication/envoi des
   7 applications et aux pages d'upload quand elles existent, avec le gain
   affiché avant/après à chaque envoi.
   Moteur repris de xchange-compression.js v1.1.0 (XchanGe), généralisé.
   - Analyse d'abord : type, taille, dimensions (image/vidéo), durée
     (vidéo/audio), qualité estimée et taille compressée estimée —
     affichée AVANT l'envoi, avec le gain avant/après
     (« 4,2 Mo → 0,6 Mo -86 % »).
   - Images : redimensionnées + recompressées (WebP si le navigateur le
     supporte, sinon JPEG). Post 1600 px max q0.80, photo de profil
     512 px q0.82, couverture 1600 px q0.80, pièce jointe 1920 px
     q0.80 (standard kit2-compress).
   - Vidéos : ré-encodées (canvas + MediaRecorder) 1280x720 max,
     2,5 Mb/s vidéo + 128 kb/s audio, WebM VP9/Opus (VP8 en repli).
   - Audios : ré-encodés Opus 96 kb/s (WebM) ; note vocale 64 kb/s.
   - Lots : plusieurs fichiers compressés puis regroupés en un seul ZIP
     (deflate quand le navigateur le permet, sinon stocké) —
     compressBatch() / createZip().
   - AUCUN PLAFOND D'ENVOI : la compression ne refuse JAMAIS un fichier
     pour sa taille. Règle live OMEGA AI « téléversements sans limite de
     taille » inchangée ; le plafond de 2 Mo reste en attente de décision
     de Steve et n'est appliqué nulle part ici.
   - L'ORIGINAL N'EST JAMAIS STOCKÉ : ni sur l'écosystème, ni sur
     Google Drive (seule la version réduite part, via backupCompressed).
     On ne grossit jamais un fichier : si la version réduite est plus
     lourde que l'original, on garde l'original. Les petits fichiers déjà
     optimisés ne sont pas retouchés.
   - Sans les API navigateur nécessaires (vieux navigateur, Node) :
     l'original est renvoyé tel quel avec reason "non-supporte" — l'envoi
     n'est jamais bloqué par la compression.
   - Règles OAuth Drive inchangées (drive.file, jeton en mémoire
     seulement, comptes désignés) : ce module ne touche pas à Drive.
   Aucun secret, aucune donnée envoyée : tout se fait sur l'appareil.
   ========================================================================== */
(function () {
  "use strict";

  var VERSION = "2.0.0";
  var PRESETS = {
    post:  { maxPx: 1600, quality: 0.80, skipUnderBytes: 200 * 1024 },
    photo: { maxPx: 512,  quality: 0.82, skipUnderBytes: 150 * 1024 },
    cover: { maxPx: 1600, quality: 0.80, skipUnderBytes: 200 * 1024 },
    story: { maxPx: 1080, quality: 0.80, skipUnderBytes: 200 * 1024 },
    attachment: { maxPx: 1920, quality: 0.80, skipUnderBytes: 200 * 1024 }
  };
  var VIDEO_MAX_W = 1280;
  var VIDEO_MAX_H = 720;
  var VIDEO_BITRATE = 2500000;   /* 2,5 Mb/s : ~19 Mo par minute */
  var VIDEO_AUDIO_BITRATE = 128000;
  var AUDIO_BITRATE = 96000;     /* Opus 96 kb/s : ~0,7 Mo par minute */
  var AUDIO_NOTE_BITRATE = 64000; /* Note vocale Opus 64 kb/s */
  var MAX_VIDEO_BYTES_R2 = 100 * 1024 * 1024;

  var _webpSupported = null; /* Promise<bool> | null */

  function formatBytes(n) {
    n = Number(n) || 0;
    if (n < 1024) return n + " o";
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + " Ko";
    if (n < 1024 * 1024 * 1024) return (n / (1024 * 1024)).toFixed(1) + " Mo";
    return (n / (1024 * 1024 * 1024)).toFixed(2) + " Go";
  }
  /* Dimensions cibles : on ne dépasse jamais maxPx sur le plus grand
     côté, proportions gardées, jamais d'agrandissement. */
  function targetDimensions(w, h, maxPx) {
    w = Math.max(1, Number(w) || 1);
    h = Math.max(1, Number(h) || 1);
    var scale = Math.min(1, maxPx / Math.max(w, h));
    return { width: Math.max(1, Math.round(w * scale)),
      height: Math.max(1, Math.round(h * scale)), scale: scale };
  }
  function newName(name, ext) {
    var base = String(name || "media").replace(/\.[A-Za-z0-9]{2,5}$/, "");
    if (!base) base = "media";
    return base + "." + ext;
  }
  function typeOfFile(file) {
    var t = String((file && file.type) || "");
    if (/^image\//.test(t)) return "image";
    if (/^video\//.test(t)) return "video";
    if (/^audio\//.test(t)) return "audio";
    return "other";
  }

  /* --- Analyse avant envoi (v1.1.0) : type, taille, dimensions, durée,
     qualité estimée et taille compressée estimée. Lecture des métadonnées
     seulement (Image / <video> / <audio> en preload="metadata") : le
     fichier n'est jamais décodé en entier pour l'analyse. `probe` sert
     aux tests (dimensions / durée injectées, sans navigateur). --- */
  function formatDuration(seconds) {
    var s = Math.max(0, Math.round(Number(seconds) || 0));
    if (s < 60) return s + " s";
    var m = Math.floor(s / 60);
    var r = s % 60;
    if (m < 60) return m + " min " + (r < 10 ? "0" : "") + r + " s";
    var h = Math.floor(m / 60);
    return h + " h " + (m % 60) + " min";
  }
  function qualityLabel(kind, presetName) {
    if (kind === "image") {
      var p = PRESETS[presetName] || PRESETS.post;
      return "bonne (WebP/JPEG q" + p.quality.toFixed(2) + ", " + p.maxPx + " px max)";
    }
    if (kind === "video") return "bonne (720p max, 2,5 Mb/s + 128 kb/s audio)";
    if (kind === "audio") return "bonne (Opus 96 kb/s)";
    return "inchangee (type non compresse)";
  }
  function estimateCompressedBytes(a) {
    if (!a) return 0;
    if (a.kind === "image") {
      var dims = targetDimensions(a.width || 0, a.height || 0,
        (PRESETS[a.preset] || PRESETS.post).maxPx);
      /* WebP q0.80 : ~0,18 octet par pixel en moyenne (photo). */
      return Math.max(20 * 1024, Math.round(dims.width * dims.height * 0.18));
    }
    if (a.kind === "video" && a.duration) {
      return Math.round(a.duration * (VIDEO_BITRATE + VIDEO_AUDIO_BITRATE) / 8);
    }
    if (a.kind === "audio" && a.duration) {
      return Math.round(a.duration * AUDIO_BITRATE / 8);
    }
    return a.size || 0;
  }
  function gainLine(beforeBytes, afterBytes) {
    var b = Number(beforeBytes) || 0;
    var a = Number(afterBytes) || 0;
    var pct = b > 0 ? Math.round((1 - a / b) * 100) : 0;
    return formatBytes(b) + " → " + formatBytes(a) + " (-" + pct + " %)";
  }
  function analysisLine(a, lang) {
    if (!a) return "";
    var en = lang === "en";
    var parts = [];
    parts.push(en ? "File" : "Fichier");
    parts.push((a.name || "media") + " (" + a.kind + ", " + formatBytes(a.size) + ")");
    if (a.width && a.height) parts.push(a.width + "×" + a.height + " px");
    if (a.duration) parts.push((en ? "duration " : "durée ") + formatDuration(a.duration));
    parts.push((en ? "quality: " : "qualité : ") + a.quality);
    if (a.estimatedBytes && a.estimatedBytes < a.size) {
      parts.push((en ? "estimated after compression: " : "estimé après compression : ") +
        formatBytes(a.estimatedBytes) + " (" + gainLine(a.size, a.estimatedBytes) + ")");
    }
    return parts.join(" — ");
  }
  function baseAnalysis(file, presetName) {
    var kind = typeOfFile(file);
    var a = { name: (file && file.name) || "media",
      kind: kind, mime: (file && file.type) || "",
      size: (file && file.size) || 0,
      width: null, height: null, duration: null,
      preset: presetName || "post", quality: qualityLabel(kind, presetName),
      estimatedBytes: 0 };
    a.sizeLabel = formatBytes(a.size);
    a.estimatedBytes = estimateCompressedBytes(a);
    a.estimatedLabel = formatBytes(a.estimatedBytes);
    return a;
  }
  function probeMedia(file, kind) {
    return new Promise(function (resolve) {
      var url = null;
      var done = function (info) {
        if (url) { try { URL.revokeObjectURL(url); } catch (e) {} }
        resolve(info || {});
      };
      var guard = setTimeout(function () { done({}); }, 15000);
      try { url = URL.createObjectURL(file); } catch (e) { clearTimeout(guard); done({}); return; }
      if (kind === "image") {
        loadImage(file).then(function (img) {
          clearTimeout(guard);
          done({ width: img.width, height: img.height });
        }).catch(function () { clearTimeout(guard); done({}); });
        return;
      }
      var tag = kind === "video" ? "video" : "audio";
      var el;
      try { el = document.createElement(tag); } catch (e) { clearTimeout(guard); done({}); return; }
      el.preload = "metadata";
      el.onloadedmetadata = function () {
        clearTimeout(guard);
        var info = { duration: el.duration || null };
        if (kind === "video") { info.width = el.videoWidth || null; info.height = el.videoHeight || null; }
        done(info);
      };
      el.onerror = function () { clearTimeout(guard); done({}); };
      el.src = url;
    });
  }
  function analyzeFile(file, probe) {
    var presetName = (probe && probe.preset) || "post";
    var a = baseAnalysis(file, presetName);
    /* `probe` avec dimensions / durée (tests) : pas de sondage navigateur.
       `probe` avec preset seul : on sonde quand même les métadonnées. */
    if (probe && (probe.width || probe.height || probe.duration)) {
      if (probe.width) a.width = probe.width;
      if (probe.height) a.height = probe.height;
      if (probe.duration) a.duration = probe.duration;
      a.estimatedBytes = estimateCompressedBytes(a);
      a.estimatedLabel = formatBytes(a.estimatedBytes);
      return Promise.resolve(a);
    }
    if (typeof document === "undefined" || !file || a.kind === "other") {
      return Promise.resolve(a);
    }
    return probeMedia(file, a.kind).then(function (info) {
      if (info.width) a.width = info.width;
      if (info.height) a.height = info.height;
      if (info.duration) a.duration = info.duration;
      a.estimatedBytes = estimateCompressedBytes(a);
      a.estimatedLabel = formatBytes(a.estimatedBytes);
      return a;
    });
  }

  function result(blob, name, type, originalBytes, compressed, reason) {
    var cb = (blob && blob.size != null) ? blob.size : originalBytes;
    var saved = originalBytes > 0 ? Math.round((1 - cb / originalBytes) * 100) : 0;
    return { blob: blob, name: name, type: type,
      mime: (blob && blob.type) || "", originalBytes: originalBytes,
      compressedBytes: cb, savedPct: saved, compressed: !!compressed,
      reason: reason || (compressed ? "ok" : "inchange") };
  }
  function originalResult(file, reason) {
    return result(file, file ? file.name : "media", typeOfFile(file),
      file ? file.size : 0, false, reason || "inchange");
  }

  /* --- Détection des capacités (navigateur seulement). --- */
  function supportsCanvas() {
    try {
      return typeof document !== "undefined" &&
        !!document.createElement("canvas").getContext;
    } catch (e) { return false; }
  }
  function supportsWebP() {
    if (_webpSupported) return _webpSupported;
    if (!supportsCanvas()) {
      _webpSupported = Promise.resolve(false);
      return _webpSupported;
    }
    try {
      var c = document.createElement("canvas");
      _webpSupported = Promise.resolve(
        c.toDataURL("image/webp").indexOf("data:image/webp") === 0);
    } catch (e) {
      _webpSupported = Promise.resolve(false);
    }
    return _webpSupported;
  }
  function pickVideoMime() {
    if (typeof MediaRecorder === "undefined" ||
        !MediaRecorder.isTypeSupported) return "";
    var candidates = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus",
      "video/webm;codecs=vp9", "video/webm"];
    for (var i = 0; i < candidates.length; i++) {
      try { if (MediaRecorder.isTypeSupported(candidates[i])) return candidates[i]; } catch (e) {}
    }
    return "";
  }
  function pickAudioMime() {
    if (typeof MediaRecorder === "undefined" ||
        !MediaRecorder.isTypeSupported) return "";
    var candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus"];
    for (var i = 0; i < candidates.length; i++) {
      try { if (MediaRecorder.isTypeSupported(candidates[i])) return candidates[i]; } catch (e) {}
    }
    return "";
  }

  /* --- Images : redimensionnement + WebP/JPEG. --- */
  function loadImage(blob) {
    return new Promise(function (resolve, reject) {
      if (typeof Image === "undefined" || typeof FileReader === "undefined") {
        reject(new Error("non-supporte"));
        return;
      }
      var reader = new FileReader();
      reader.onerror = function () { reject(new Error("lecture-impossible")); };
      reader.onload = function () {
        var img = new Image();
        img.onerror = function () { reject(new Error("image-invalide")); };
        img.onload = function () { resolve(img); };
        img.src = reader.result;
      };
      reader.readAsDataURL(blob);
    });
  }
  function canvasToBlob(canvas, mime, quality) {
    return new Promise(function (resolve) {
      if (canvas.toBlob) {
        canvas.toBlob(function (b) { resolve(b); }, mime, quality);
        return;
      }
      try {
        var dataUrl = canvas.toDataURL(mime, quality);
        var parts = dataUrl.split(",");
        var bin = typeof atob !== "undefined" ? atob(parts[1]) : "";
        var u8 = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
        resolve(new Blob([u8], { type: mime }));
      } catch (e) { resolve(null); }
    });
  }
  function compressImage(blob, presetName) {
    var preset = PRESETS[presetName] || PRESETS.post;
    var originalBytes = blob ? blob.size : 0;
    if (!blob || !/^image\//.test(blob.type || "")) {
      return Promise.resolve(originalResult(blob, "pas-une-image"));
    }
    if (!supportsCanvas()) return Promise.resolve(originalResult(blob, "non-supporte"));
    return supportsWebP().then(function (webp) {
      return loadImage(blob).then(function (img) {
        var dims = targetDimensions(img.width, img.height, preset.maxPx);
        if (dims.scale === 1 && originalBytes <= preset.skipUnderBytes &&
            /^(image\/jpeg|image\/webp)$/.test(blob.type)) {
          return originalResult(blob, "deja-optimise");
        }
        var canvas = document.createElement("canvas");
        canvas.width = dims.width;
        canvas.height = dims.height;
        canvas.getContext("2d").drawImage(img, 0, 0, dims.width, dims.height);
        var mime = webp ? "image/webp" : "image/jpeg";
        var ext = webp ? "webp" : "jpg";
        return canvasToBlob(canvas, mime, preset.quality).then(function (out) {
          if (!out || out.size >= originalBytes) {
            return originalResult(blob, "pas-plus-petit");
          }
          return result(out, newName(blob.name, ext), "image",
            originalBytes, true, "ok");
        });
      });
    }).catch(function () { return originalResult(blob, "non-supporte"); });
  }

  /* --- Vidéos : ré-encodage 720p max, 2,5 Mb/s (canvas + MediaRecorder). --- */
  function supportsVideoRecompress() {
    try {
      return supportsCanvas() && typeof MediaRecorder !== "undefined" &&
        typeof document !== "undefined" &&
        !!document.createElement("canvas").captureStream &&
        typeof URL !== "undefined" && !!URL.createObjectURL;
    } catch (e) { return false; }
  }
  function compressVideo(file) {
    var originalBytes = file ? file.size : 0;
    if (!file || !/^video\//.test(file.type || "")) {
      return Promise.resolve(originalResult(file, "pas-une-video"));
    }
    if (!supportsVideoRecompress()) return Promise.resolve(originalResult(file, "non-supporte"));
    return new Promise(function (resolve) {
      var url = null;
      var settled = false;
      var done = function (r) {
        if (settled) return;
        settled = true;
        if (url) { try { URL.revokeObjectURL(url); } catch (e) {} }
        resolve(r);
      };
      try {
        url = URL.createObjectURL(file);
      } catch (e) { done(originalResult(file, "non-supporte")); return; }
      var video = document.createElement("video");
      video.muted = true;
      video.playsInline = true;
      video.preload = "auto";
      video.src = url;
      var guard = setTimeout(function () { done(originalResult(file, "delai-depasse")); }, 600000);
      video.onerror = function () { clearTimeout(guard); done(originalResult(file, "video-invalide")); };
      video.onloadedmetadata = function () {
        var dims = targetDimensions(video.videoWidth, video.videoHeight, VIDEO_MAX_W);
        if (dims.height > VIDEO_MAX_H) {
          dims = targetDimensions(video.videoWidth, video.videoHeight,
            Math.floor(VIDEO_MAX_H * video.videoWidth / Math.max(1, video.videoHeight)));
        }
        var canvas = document.createElement("canvas");
        canvas.width = dims.width;
        canvas.height = dims.height;
        var ctx = canvas.getContext("2d");
        var stream;
        try {
          stream = canvas.captureStream(30);
        } catch (e) { clearTimeout(guard); done(originalResult(file, "non-supporte")); return; }
        var audioCtx = null;
        try {
          var AC = window.AudioContext || window.webkitAudioContext;
          if (AC) {
            audioCtx = new AC();
            var srcNode = audioCtx.createMediaElementSource(video);
            var dest = audioCtx.createMediaStreamDestination();
            srcNode.connect(dest);
            dest.stream.getAudioTracks().forEach(function (tr) { stream.addTrack(tr); });
          }
        } catch (e) { /* vidéo sans piste audio utilisable : on continue muet */ }
        var mime = pickVideoMime();
        var rec;
        try {
          rec = mime
            ? new MediaRecorder(stream, { mimeType: mime,
                videoBitsPerSecond: VIDEO_BITRATE,
                audioBitsPerSecond: VIDEO_AUDIO_BITRATE })
            : new MediaRecorder(stream, { videoBitsPerSecond: VIDEO_BITRATE,
                audioBitsPerSecond: VIDEO_AUDIO_BITRATE });
        } catch (e) { clearTimeout(guard); done(originalResult(file, "non-supporte")); return; }
        var chunks = [];
        rec.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
        rec.onerror = function () { clearTimeout(guard); done(originalResult(file, "enregistrement-impossible")); };
        rec.onstop = function () {
          clearTimeout(guard);
          if (audioCtx) { try { audioCtx.close(); } catch (e) {} }
          var blob = new Blob(chunks, { type: rec.mimeType || "video/webm" });
          if (!blob.size || blob.size >= originalBytes) {
            done(originalResult(file, "pas-plus-petit"));
            return;
          }
          done(result(blob, newName(file.name, "webm"), "video",
            originalBytes, true, "ok"));
        };
        var drawTimer = null;
        var draw = function () {
          try { ctx.drawImage(video, 0, 0, dims.width, dims.height); } catch (e) {}
        };
        if (video.requestVideoFrameCallback) {
          var tick = function () {
            draw();
            if (!video.ended) { try { video.requestVideoFrameCallback(tick); } catch (e) {} }
          };
          try { video.requestVideoFrameCallback(tick); } catch (e) {}
        } else {
          drawTimer = setInterval(function () {
            if (video.ended) { clearInterval(drawTimer); return; }
            draw();
          }, 33);
        }
        video.onended = function () {
          if (drawTimer) clearInterval(drawTimer);
          try { rec.stop(); } catch (e) { done(originalResult(file, "enregistrement-impossible")); }
        };
        try {
          rec.start(500);
          var play = video.play();
          if (play && play.catch) play.catch(function () { done(originalResult(file, "lecture-impossible")); });
        } catch (e) { clearTimeout(guard); done(originalResult(file, "non-supporte")); }
      };
    });
  }

  /* --- Audios : ré-encodage Opus 96 kb/s (Web Audio + MediaRecorder). --- */
  function compressAudio(file, bitrate) {
    var originalBytes = file ? file.size : 0;
    if (!file || !/^audio\//.test(file.type || "")) {
      return Promise.resolve(originalResult(file, "pas-un-audio"));
    }
    var AC = (typeof window !== "undefined") &&
      (window.AudioContext || window.webkitAudioContext);
    if (!AC || typeof MediaRecorder === "undefined" ||
        typeof file.arrayBuffer !== "function") {
      return Promise.resolve(originalResult(file, "non-supporte"));
    }
    var audioCtx;
    try { audioCtx = new AC(); } catch (e) {
      return Promise.resolve(originalResult(file, "non-supporte"));
    }
    return file.arrayBuffer().then(function (buf) {
      return audioCtx.decodeAudioData(buf);
    }).then(function (audioBuf) {
      return new Promise(function (resolve) {
        var settled = false;
        var done = function (r) {
          if (settled) return;
          settled = true;
          try { audioCtx.close(); } catch (e) {}
          resolve(r);
        };
        var guard = setTimeout(function () { done(originalResult(file, "delai-depasse")); },
          Math.min(600000, audioBuf.duration * 1000 + 15000));
        var src = audioCtx.createBufferSource();
        src.buffer = audioBuf;
        var dest = audioCtx.createMediaStreamDestination();
        src.connect(dest);
        var mime = pickAudioMime();
        var rec;
        try {
          rec = mime
            ? new MediaRecorder(dest.stream, { mimeType: mime, audioBitsPerSecond: bitrate || AUDIO_BITRATE })
            : new MediaRecorder(dest.stream, { audioBitsPerSecond: bitrate || AUDIO_BITRATE });
        } catch (e) { clearTimeout(guard); done(originalResult(file, "non-supporte")); return; }
        var chunks = [];
        rec.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
        rec.onerror = function () { clearTimeout(guard); done(originalResult(file, "enregistrement-impossible")); };
        rec.onstop = function () {
          clearTimeout(guard);
          var blob = new Blob(chunks, { type: rec.mimeType || "audio/webm" });
          if (!blob.size || blob.size >= originalBytes) {
            done(originalResult(file, "pas-plus-petit"));
            return;
          }
          done(result(blob, newName(file.name, "webm"), "audio",
            originalBytes, true, "ok"));
        };
        src.onended = function () { try { rec.stop(); } catch (e) { done(originalResult(file, "enregistrement-impossible")); } };
        try {
          rec.start(500);
          src.start();
        } catch (e) { clearTimeout(guard); done(originalResult(file, "non-supporte")); }
      });
    }).catch(function () {
      try { audioCtx.close(); } catch (e) {}
      return originalResult(file, "non-supporte");
    });
  }

  /* --- Point d'entrée : analyse d'abord, puis compresse selon le type,
     jamais bloquant. Le résultat porte son analyse (avant) pour afficher
     le gain avant/après. --- */
  function compress(file, kind) {
    if (!file) return Promise.resolve(originalResult(file, "fichier-vide"));
    var t = typeOfFile(file);
    var run;
    if (t === "image") run = compressImage(file, kind || "post");
    else if (t === "video") run = compressVideo(file);
    else if (t === "audio") run = compressAudio(file,
      (kind === "audio-note") ? AUDIO_NOTE_BITRATE : AUDIO_BITRATE);
    else run = Promise.resolve(originalResult(file, "type-non-pris-en-charge"));
    return analyzeFile(file, { preset: kind || "post" }).then(function (a) {
      return run.then(function (r) {
        r.analysis = a;
        /* Estimation affinée après coup : la taille réelle compressée. */
        r.gain = gainLine(r.originalBytes, r.compressedBytes);
        return r;
      });
    }).catch(function () { return run; });
  }


  /* --- ZIP pour les lots (v2.0.0) : ZIP minimal, sans dépendance. ---------
     Deflate via CompressionStream ("deflate-raw") quand le navigateur le
     permet, sinon entrées stockées (ZIP toujours valide). CRC-32
     standard. En Node (tests), CompressionStream est absent : les
     entrées sont stockées, le ZIP reste lisible (vérifié par zlib). --- */
  var _crcTable = null;
  function crc32(buf) {
    if (!_crcTable) {
      _crcTable = new Uint32Array(256);
      for (var n = 0; n < 256; n++) {
        var c = n;
        for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
        _crcTable[n] = c >>> 0;
      }
    }
    var crc = 0xFFFFFFFF;
    for (var i = 0; i < buf.length; i++) crc = _crcTable[(crc ^ buf[i]) & 0xFF] ^ (crc >>> 8);
    return (crc ^ 0xFFFFFFFF) >>> 0;
  }
  function dosDateTime(date) {
    var d = date || new Date();
    var time = ((d.getHours() & 31) << 11) | ((d.getMinutes() & 63) << 5) |
      ((Math.floor(d.getSeconds() / 2)) & 31);
    var day = (((d.getFullYear() - 1980) & 127) << 9) |
      (((d.getMonth() + 1) & 15) << 5) | (d.getDate() & 31);
    return { time: time, date: day };
  }
  function toBytes(data) {
    /* ArrayBuffer.isView (et non instanceof) : fonctionne aussi entre
       realms (tests Node) et pour les Buffer. */
    if (typeof ArrayBuffer !== "undefined" && ArrayBuffer.isView &&
        ArrayBuffer.isView(data)) {
      return Promise.resolve(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
    }
    if (typeof ArrayBuffer !== "undefined" && data instanceof ArrayBuffer) {
      return Promise.resolve(new Uint8Array(data));
    }
    if (data && typeof data.arrayBuffer === "function" &&
        typeof data.size === "number") {
      return data.arrayBuffer().then(function (b) { return new Uint8Array(b); });
    }
    if (typeof Blob !== "undefined" && data instanceof Blob) {
      if (typeof data.arrayBuffer === "function") {
        return data.arrayBuffer().then(function (b) { return new Uint8Array(b); });
      }
      return new Promise(function (resolve, reject) {
        var r = new FileReader();
        r.onload = function () { resolve(new Uint8Array(r.result)); };
        r.onerror = function () { reject(new Error("lecture-impossible")); };
        r.readAsArrayBuffer(data);
      });
    }
    if (typeof data === "string") {
      if (typeof TextEncoder !== "undefined") return Promise.resolve(new TextEncoder().encode(data));
      var u8 = new Uint8Array(data.length);
      for (var i = 0; i < data.length; i++) u8[i] = data.charCodeAt(i) & 0xFF;
      return Promise.resolve(u8);
    }
    return Promise.reject(new Error("donnee-zip-invalide"));
  }
  function deflateRaw(bytes) {
    if (typeof CompressionStream === "undefined") return Promise.resolve(null);
    try {
      var cs = new CompressionStream("deflate-raw");
      var writer = cs.writable.getWriter();
      var reader = cs.readable.getReader();
      var chunks = [];
      var pump = (function () {
        function next() {
          return reader.read().then(function (r) {
            if (r.done) return chunks;
            chunks.push(r.value);
            return next();
          });
        }
        return next();
      })();
      var input = (typeof Blob !== "undefined")
        ? new Blob([bytes]).stream()
        : null;
      var write;
      if (input && typeof input.getReader === "function") {
        write = input.pipeTo(cs.writable);
      } else {
        write = writer.write(bytes).then(function () { return writer.close(); });
      }
      return Promise.all([write, pump]).then(function (res) {
        var parts = res[1];
        var total = 0;
        parts.forEach(function (p) { total += p.length; });
        var out = new Uint8Array(total);
        var off = 0;
        parts.forEach(function (p) { out.set(p, off); off += p.length; });
        return out;
      }).catch(function () { return null; });
    } catch (e) { return Promise.resolve(null); }
  }
  function createZip(entries, options) {
    var opts = options || {};
    var list = (entries || []).filter(function (e) { return e && e.name && e.data != null; });
    if (!list.length) return Promise.reject(new Error("zip-vide"));
    var useDeflate = opts.deflate !== false;
    var prepared = list.map(function (e) { return toBytes(e.data).then(function (b) { return { name: String(e.name), bytes: b }; }); });
    return Promise.all(prepared).then(function (items) {
      var jobs = items.map(function (it) {
        if (!useDeflate) return Promise.resolve({ item: it, data: it.bytes, method: 0 });
        return deflateRaw(it.bytes).then(function (def) {
          if (def && def.length < it.bytes.length) return { item: it, data: def, method: 8 };
          return { item: it, data: it.bytes, method: 0 };
        });
      });
      return Promise.all(jobs);
    }).then(function (jobs) {
      var dt = dosDateTime(new Date());
      var localParts = [];
      var centralParts = [];
      var offset = 0;
      var totalSize = 0;
      jobs.forEach(function (job) {
        var nameBytes = (typeof TextEncoder !== "undefined")
          ? new TextEncoder().encode(job.item.name)
          : (function (s) { var u = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) u[i] = s.charCodeAt(i) & 0xFF; return u; })(job.item.name);
        var crc = crc32(job.item.bytes);
        var lh = new DataView(new ArrayBuffer(30));
        lh.setUint32(0, 0x04034b50, true);
        lh.setUint16(4, 20, true);
        lh.setUint16(6, 0x0800, true); /* UTF-8 */
        lh.setUint16(8, job.method, true);
        lh.setUint16(10, dt.time, true);
        lh.setUint16(12, dt.date, true);
        lh.setUint32(14, crc, true);
        lh.setUint32(18, job.data.length, true);
        lh.setUint32(22, job.item.bytes.length, true);
        lh.setUint16(26, nameBytes.length, true);
        lh.setUint16(28, 0, true);
        var local = new Uint8Array(30 + nameBytes.length + job.data.length);
        local.set(new Uint8Array(lh.buffer), 0);
        local.set(nameBytes, 30);
        local.set(job.data, 30 + nameBytes.length);
        localParts.push(local);
        var ch = new DataView(new ArrayBuffer(46));
        ch.setUint32(0, 0x02014b50, true);
        ch.setUint16(4, 20, true);
        ch.setUint16(6, 20, true);
        ch.setUint16(8, 0x0800, true);
        ch.setUint16(10, job.method, true);
        ch.setUint16(12, dt.time, true);
        ch.setUint16(14, dt.date, true);
        ch.setUint32(16, crc, true);
        ch.setUint32(20, job.data.length, true);
        ch.setUint32(24, job.item.bytes.length, true);
        ch.setUint16(28, nameBytes.length, true);
        ch.setUint16(30, 0, true);
        ch.setUint16(32, 0, true);
        ch.setUint16(34, 0, true);
        ch.setUint16(36, 0, true);
        ch.setUint32(38, 0, true);
        ch.setUint32(42, offset, true);
        var central = new Uint8Array(46 + nameBytes.length);
        central.set(new Uint8Array(ch.buffer), 0);
        central.set(nameBytes, 46);
        centralParts.push(central);
        offset += local.length;
        totalSize += local.length + central.length;
      });
      var centralSize = 0;
      centralParts.forEach(function (p) { centralSize += p.length; });
      var eocd = new DataView(new ArrayBuffer(22));
      eocd.setUint32(0, 0x06054b50, true);
      eocd.setUint16(4, 0, true);
      eocd.setUint16(6, 0, true);
      eocd.setUint16(8, jobs.length, true);
      eocd.setUint16(10, jobs.length, true);
      eocd.setUint32(12, centralSize, true);
      eocd.setUint32(16, offset, true);
      eocd.setUint16(20, 0, true);
      var bytes = new Uint8Array(totalSize + 22);
      var off = 0;
      localParts.concat(centralParts).forEach(function (p) { bytes.set(p, off); off += p.length; });
      bytes.set(new Uint8Array(eocd.buffer), off);
      var blob = null;
      if (typeof Blob !== "undefined") {
        try { blob = new Blob([bytes], { type: "application/zip" }); } catch (e) { blob = null; }
      }
      return { bytes: bytes, blob: blob, size: bytes.length, entries: jobs.length };
    });
  }

  /* --- Lot : compresse chaque fichier, puis ZIP si >= 2 fichiers. -------
     Jamais bloquant : un fichier non compressible part tel quel dans le
     lot ; si le ZIP échoue, les fichiers compressés sont quand même
     renvoyés (zip: null). --- */
  function compressBatch(files, preset, options) {
    var list = Array.prototype.slice.call(files || []);
    var opts = options || {};
    var chain = Promise.resolve([]);
    list.forEach(function (f) {
      chain = chain.then(function (acc) {
        return compress(f, preset).then(function (r) { acc.push(r); return acc; });
      });
    });
    return chain.then(function (results) {
      var orig = 0, comp = 0;
      results.forEach(function (r) { orig += (r.originalBytes || 0); comp += (r.compressedBytes || 0); });
      var out = { results: results, originalBytes: orig, compressedBytes: comp,
        gain: gainLine(orig, comp), zip: null, zipName: null,
        zippedBytes: 0, zipGain: null };
      if (opts.zip === false || results.length < 2) return out;
      var zipName = opts.zipName || "fichiers-compresses.zip";
      var entries = results.map(function (r) { return { name: r.name, data: r.blob }; });
      return createZip(entries, opts).then(function (z) {
        out.zip = z.blob || z.bytes;
        out.zipName = zipName;
        out.zippedBytes = z.size;
        out.zipGain = gainLine(orig, z.size);
        return out;
      }).catch(function () { return out; });
    });
  }

  /* --- Badge de gain avant/après, affiché à chaque envoi (FR/EN). --- */
  function gainBadge(beforeBytes, afterBytes, lang) {
    var en = lang === "en";
    return "<span class=\"fame-gain\">" + (en ? "Compression: " : "Compression : ") +
      gainLine(beforeBytes, afterBytes) + "</span>";
  }

  /* --- Branchement d'un <input type="file"> : analyse à la sélection,
     compression immédiate, gain réel affiché, fichiers compressés remis
     dans l'input (DataTransfer) pour que le formulaire envoie la version
     réduite. Jamais bloquant : sans DataTransfer ou sans API, l'original
     part tel quel. --- */
  function wireFileInput(input, opts) {
    if (!input || typeof document === "undefined") return null;
    var o = opts || {};
    var preset = o.preset || input.getAttribute("data-preset") || "attachment";
    var statusEl = o.statusEl || null;
    if (!statusEl) {
      statusEl = document.createElement("div");
      statusEl.className = "fame-compress-status";
      if (input.parentNode) input.parentNode.insertBefore(statusEl, input.nextSibling);
    }
    var show = function (html) { try { statusEl.innerHTML = html; } catch (e) {} };
    input.addEventListener("change", function () {
      var files = Array.prototype.slice.call(input.files || []);
      if (!files.length) return;
      var totalOrig = 0;
      files.forEach(function (f) { totalOrig += (f.size || 0); });
      show("<span class=\"fame-gain\">" + "Analyse… " + formatBytes(totalOrig) + "</span>");
      var analyses = files.map(function (f) {
        return analyzeFile(f, { preset: preset }).catch(function () { return null; });
      });
      Promise.all(analyses).then(function (list) {
        var lines = [];
        list.forEach(function (a) { if (a) lines.push(analysisLine(a)); });
        if (lines.length) show(lines.join("<br>"));
      });
      var compressions = files.map(function (f) {
        return compress(f, preset).catch(function () { return originalResult(f, "non-supporte"); });
      });
      Promise.all(compressions).then(function (results) {
        var totalComp = 0, saved = 0;
        var outFiles = [];
        results.forEach(function (r, i) {
          totalComp += (r.compressedBytes || 0);
          if (r.compressed) saved++;
          var blob = r.blob || files[i];
          try {
            var F = (typeof File !== "undefined") ? File : null;
            outFiles.push(F ? new F([blob], r.name || files[i].name, { type: blob.type || files[i].type }) : blob);
          } catch (e) { outFiles.push(blob); }
        });
        show(gainBadge(totalOrig, totalComp) +
          (saved ? " — " + saved + "/" + results.length + " fichier(s) réduit(s)." : " — déjà optimisé."));
        try {
          if (typeof DataTransfer !== "undefined") {
            var dt = new DataTransfer();
            outFiles.forEach(function (f) { dt.items.add(f); });
            input.files = dt.files;
          }
        } catch (e) { /* l'original reste dans l'input : envoi non bloqué */ }
        input.__fameCompressed = results;
      });
    });
    return { input: input, statusEl: statusEl, preset: preset };
  }

  /* --- Branchement automatique : tout <input type="file"> de la page,
     sauf ceux qui ont data-fame-compress="off" et ceux d'OMEGA AI
     (omegaSimple*, branchement dédié dans omega-chat-simple.js) et de
     XchanGe (branchement dédié dans xchange-publier.js /
     xchange-profile-edit.js / xchange-stories.js). Les champs créés
     dynamiquement après le chargement ne sont pas repris ici. --- */
  function autoWire() {
    if (typeof document === "undefined") return 0;
    var inputs = document.querySelectorAll("input[type=file]");
    var n = 0;
    for (var i = 0; i < inputs.length; i++) {
      var input = inputs[i];
      if (input.__fameCompressWired) continue;
      if (input.getAttribute("data-fame-compress") === "off") continue;
      if ((input.id || "").indexOf("omegaSimple") === 0) continue;
      if (input.closest && input.closest("[data-fame-compress-off]")) continue;
      input.__fameCompressWired = true;
      wireFileInput(input, {});
      n++;
    }
    return n;
  }
  if (typeof document !== "undefined") {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", autoWire);
    } else { autoWire(); }
  }

  var api = {
    VERSION: VERSION,
    PRESETS: PRESETS,
    VIDEO_MAX_W: VIDEO_MAX_W,
    VIDEO_MAX_H: VIDEO_MAX_H,
    VIDEO_BITRATE: VIDEO_BITRATE,
    AUDIO_BITRATE: AUDIO_BITRATE,
    AUDIO_NOTE_BITRATE: AUDIO_NOTE_BITRATE,
    MAX_VIDEO_BYTES_R2: MAX_VIDEO_BYTES_R2,
    compress: compress,
    compressImage: compressImage,
    compressVideo: compressVideo,
    compressAudio: compressAudio,
    compressAlways: compress,
    compressBatch: compressBatch,
    createZip: createZip,
    crc32: crc32,
    gainBadge: gainBadge,
    wireFileInput: wireFileInput,
    autoWire: autoWire,
    analyzeFile: analyzeFile,
    estimateCompressedBytes: estimateCompressedBytes,
    formatDuration: formatDuration,
    qualityLabel: qualityLabel,
    analysisLine: analysisLine,
    gainLine: gainLine,
    targetDimensions: targetDimensions,
    formatBytes: formatBytes,
    typeOfFile: typeOfFile,
    newName: newName,
    supportsCanvas: supportsCanvas,
    supportsVideoRecompress: supportsVideoRecompress
  };

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (typeof window !== "undefined") window.FameCompression = api;
})();
