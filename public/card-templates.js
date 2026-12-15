/**
 * FinalSnap Kartenvorlagen (card-templates.js)
 * Gestaltet von Claude, 05.12.2026.
 *
 * Zeichnet Tischaufsteller, QR-Karte und Poster direkt im Browser (Canvas).
 * Jede Vorlage hat eigenen Hintergrund, eigene Verzierung und eigene Typografie.
 * Der echte QR-Code steht immer dunkel auf weißem Feld, damit er zuverlässig scannt.
 * Es werden keine Daten an andere Dienste übertragen.
 */
(function () {
  'use strict';

  var FORMATS = { tent: [1600, 1141], card: [1020, 1414], poster: [1000, 1403] };

  /* ---------- kleine Zeichenhilfen ---------- */
  function seeded(seed) { var a = seed >>> 0; return function () { a = (a + 0x6D2B79F5) >>> 0; var t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  function hexRgb(hex) { var v = String(hex || '#000000').replace('#', ''); return [0, 2, 4].map(function (i) { return parseInt(v.slice(i, i + 2), 16) || 0; }); }
  function rgba(hex, a) { var c = hexRgb(hex); return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a + ')'; }
  function mix(hex, other, t) { var a = hexRgb(hex), b = hexRgb(other); return '#' + a.map(function (v, i) { return Math.round(v + (b[i] - v) * t).toString(16).padStart(2, '0'); }).join(''); }
  function roundRect(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
  function wrapLines(ctx, text, maxWidth, maxLines) {
    var words = String(text || '').split(/\s+/).filter(Boolean), lines = [], line = '';
    words.forEach(function (word) { var test = line ? line + ' ' + word : word; if (ctx.measureText(test).width > maxWidth && line) { lines.push(line); line = word; } else line = test; });
    if (line) lines.push(line);
    if (lines.length > maxLines) { lines.length = maxLines; lines[maxLines - 1] = lines[maxLines - 1].replace(/\s*\S*$/, '') + '…'; }
    return lines;
  }
  function spaced(ctx, px) { if ('letterSpacing' in ctx) ctx.letterSpacing = px + 'px'; }
  function coverImage(ctx, img, x, y, w, h) {
    var s = Math.max(w / img.width, h / img.height), iw = img.width * s, ih = img.height * s;
    ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip(); ctx.drawImage(img, x + (w - iw) / 2, y + (h - ih) / 2, iw, ih); ctx.restore();
  }
  function leaf(ctx, x, y, len, angle, color) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(angle); ctx.fillStyle = color; ctx.beginPath();
    ctx.moveTo(0, 0); ctx.quadraticCurveTo(len * .5, -len * .32, len, 0); ctx.quadraticCurveTo(len * .5, len * .32, 0, 0); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = Math.max(1, len * .025); ctx.beginPath(); ctx.moveTo(len * .08, 0); ctx.lineTo(len * .85, 0); ctx.stroke(); ctx.restore();
  }
  function sprig(ctx, x, y, len, angle, colorA, colorB, u) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(angle);
    ctx.strokeStyle = colorB; ctx.lineWidth = .45 * u; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(len * .5, -len * .12, len, 0); ctx.stroke();
    for (var i = 1; i <= 6; i++) { var t = i / 7, px = len * t, py = -len * .12 * 4 * t * (1 - t) * .5, size = len * (.34 - t * .18); leaf(ctx, px, py, size, (i % 2 ? -1 : 1) * .75 - .1, i % 2 ? colorA : colorB); }
    leaf(ctx, len, 0, len * .16, 0, colorA); ctx.restore();
  }
  function snowflake(ctx, x, y, r, color, lw) {
    ctx.save(); ctx.translate(x, y); ctx.strokeStyle = color; ctx.lineWidth = lw; ctx.lineCap = 'round';
    for (var i = 0; i < 6; i++) { ctx.rotate(Math.PI / 3); ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -r); ctx.moveTo(0, -r * .55); ctx.lineTo(-r * .22, -r * .75); ctx.moveTo(0, -r * .55); ctx.lineTo(r * .22, -r * .75); ctx.stroke(); }
    ctx.restore();
  }
  function star(ctx, x, y, r, color) { ctx.save(); ctx.fillStyle = color; ctx.beginPath(); for (var i = 0; i < 8; i++) { var a = i * Math.PI / 4, rr = i % 2 ? r * .28 : r; ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); } ctx.closePath(); ctx.fill(); ctx.restore(); }
  function decoCorner(ctx, x, y, sx, sy, s, color, lw) {
    ctx.save(); ctx.translate(x, y); ctx.scale(sx, sy); ctx.strokeStyle = color; ctx.lineWidth = lw;
    ctx.beginPath(); ctx.moveTo(0, s); ctx.lineTo(0, 0); ctx.lineTo(s, 0); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(s * .18, s * .7); ctx.lineTo(s * .18, s * .18); ctx.lineTo(s * .7, s * .18); ctx.stroke();
    for (var i = 0; i < 5; i++) { var a = i * Math.PI / 8; ctx.beginPath(); ctx.moveTo(s * .18, s * .18); ctx.lineTo(s * .18 + Math.cos(a) * s * .42, s * .18 + Math.sin(a) * s * .42); ctx.stroke(); }
    ctx.restore();
  }
  function ornament(ctx, cx, y, width, color, u) {
    ctx.save(); ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = .22 * u;
    ctx.beginPath(); ctx.moveTo(cx - width / 2, y); ctx.lineTo(cx - 1.6 * u, y); ctx.moveTo(cx + 1.6 * u, y); ctx.lineTo(cx + width / 2, y); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cx, y - 1 * u); ctx.lineTo(cx + 1 * u, y); ctx.lineTo(cx, y + 1 * u); ctx.lineTo(cx - 1 * u, y); ctx.closePath(); ctx.fill(); ctx.restore();
  }

  /* ---------- Vorlagen ----------
   * bg(ctx, P, d)      Hintergrund und Verzierung; P = {x,y,w,h,u}
   * ink / soft / kick  Farben für Titel, Fließtext, kleine Zeile
   * start              Beginn des Textblocks (Anteil der Höhe)
   */
  var T = {};

  T.verlauf = {
    name: 'Farbverlauf', sub: 'Weich & farbig', accent: '#e99a69', theme: 'afterglow', mood: 'romantic', font: 'classic',
    ink: '#ffffff', soft: 'rgba(255,255,255,.9)', kick: 'rgba(255,255,255,.85)', start: .17,
    bg: function (ctx, P, d, img) {
      var g = ctx.createLinearGradient(P.x, P.y, P.x + P.w, P.y + P.h); g.addColorStop(0, d.accent); g.addColorStop(1, mix(d.accent, '#1b1720', .78));
      ctx.fillStyle = g; ctx.fillRect(P.x, P.y, P.w, P.h);
      if (img) { ctx.save(); ctx.globalAlpha = .43; coverImage(ctx, img, P.x, P.y, P.w, P.h); ctx.restore(); }
      ctx.fillStyle = 'rgba(21,20,22,.42)'; ctx.fillRect(P.x, P.y, P.w, P.h);
    }
  };

  T.klassik = {
    name: 'Klassisch', sub: 'Creme & Gold', accent: '#b8975a', theme: 'garden', mood: 'elegant', font: 'palatino',
    ink: '#2d2a26', soft: '#5a534a', kick: null, start: .2, ornament: true,
    bg: function (ctx, P, d) {
      ctx.fillStyle = '#fbf7ef'; ctx.fillRect(P.x, P.y, P.w, P.h);
      var m = P.u * 4.5; ctx.strokeStyle = d.accent; ctx.lineWidth = P.u * .45; ctx.strokeRect(P.x + m, P.y + m, P.w - 2 * m, P.h - 2 * m);
      m += P.u * 1.3; ctx.lineWidth = P.u * .18; ctx.strokeRect(P.x + m, P.y + m, P.w - 2 * m, P.h - 2 * m);
      [[0, 0, 1, 1], [1, 0, -1, 1], [0, 1, 1, -1], [1, 1, -1, -1]].forEach(function (c) { star(ctx, P.x + m + (c[0] ? P.w - 2 * m : 0), P.y + m + (c[1] ? P.h - 2 * m : 0), P.u * 1.6, d.accent); });
    }
  };

  T.botanik = {
    name: 'Botanisch', sub: 'Salbei & Blätter', accent: '#7f9a6c', theme: 'garden', mood: 'natural', font: 'palatino',
    ink: '#2f3a2c', soft: '#56614f', kick: null, start: .22,
    bg: function (ctx, P, d) {
      ctx.fillStyle = '#f6f4ec'; ctx.fillRect(P.x, P.y, P.w, P.h);
      var a = d.accent, b = mix(d.accent, '#26301f', .35), u = P.u;
      sprig(ctx, P.x - u * 3, P.y + u * 14, P.w * .56, -.42, rgba(a, .95), rgba(b, .95), u * 1.5);
      sprig(ctx, P.x + u * 4, P.y - u * 3, P.w * .44, .62, rgba(a, .6), rgba(b, .65), u * 1.3);
      sprig(ctx, P.x - u * 4, P.y + u * 30, P.w * .3, -.05, rgba(a, .45), rgba(b, .5), u);
      sprig(ctx, P.x + P.w + u * 3, P.y + P.h - u * 14, P.w * .56, Math.PI - .42, rgba(a, .95), rgba(b, .95), u * 1.5);
      sprig(ctx, P.x + P.w - u * 4, P.y + P.h + u * 3, P.w * .44, Math.PI + .62, rgba(a, .6), rgba(b, .65), u * 1.3);
      sprig(ctx, P.x + P.w + u * 4, P.y + P.h - u * 30, P.w * .3, Math.PI - .05, rgba(a, .45), rgba(b, .5), u);
    }
  };

  T.minimal = {
    name: 'Modern', sub: 'Klar & reduziert', accent: '#111111', theme: 'midnight', mood: 'modern', font: 'modern',
    ink: '#111111', soft: '#4b4b4b', kick: null, start: .2, titleWeight: 800, titleScale: 1.08, upperTitle: false,
    bg: function (ctx, P, d) {
      ctx.fillStyle = '#ffffff'; ctx.fillRect(P.x, P.y, P.w, P.h);
      ctx.fillStyle = d.accent; ctx.fillRect(P.x, P.y, P.w, P.h * .022);
      ctx.fillRect(P.x + P.w / 2 - P.u * 5, P.y + P.h * .13, P.u * 10, P.u * .7);
    }
  };

  T.nacht = {
    name: 'Nachtblau & Gold', sub: 'Festlich & edel', accent: '#d3ad63', theme: 'midnight', mood: 'elegant', font: 'palatino',
    ink: '#ffffff', soft: 'rgba(255,255,255,.82)', kick: null, start: .2,
    bg: function (ctx, P, d) {
      var g = ctx.createLinearGradient(P.x, P.y, P.x, P.y + P.h); g.addColorStop(0, '#1a2747'); g.addColorStop(1, '#0c1426');
      ctx.fillStyle = g; ctx.fillRect(P.x, P.y, P.w, P.h);
      var r = seeded(7), i; for (i = 0; i < 40; i++) { ctx.fillStyle = rgba(d.accent, .15 + r() * .5); ctx.beginPath(); ctx.arc(P.x + r() * P.w, P.y + r() * P.h, P.u * (.12 + r() * .3), 0, 7); ctx.fill(); }
      var m = P.u * 5, s = P.u * 13, lw = P.u * .3;
      decoCorner(ctx, P.x + m, P.y + m, 1, 1, s, d.accent, lw); decoCorner(ctx, P.x + P.w - m, P.y + m, -1, 1, s, d.accent, lw);
      decoCorner(ctx, P.x + m, P.y + P.h - m, 1, -1, s, d.accent, lw); decoCorner(ctx, P.x + P.w - m, P.y + P.h - m, -1, -1, s, d.accent, lw);
    }
  };

  T.boho = {
    name: 'Boho', sub: 'Terrakotta & Bogen', accent: '#c9714c', theme: 'afterglow', mood: 'natural', font: 'classic',
    ink: '#4a2e22', soft: '#6e5245', kick: null, start: .2,
    bg: function (ctx, P, d) {
      ctx.fillStyle = '#efe2d3'; ctx.fillRect(P.x, P.y, P.w, P.h);
      var u = P.u, aw = P.w * .78, ax = P.x + (P.w - aw) / 2, ay = P.y + P.h * .07, ah = P.h * .86;
      ctx.fillStyle = '#f9f3ea'; ctx.beginPath(); ctx.moveTo(ax, ay + aw / 2); ctx.arc(ax + aw / 2, ay + aw / 2, aw / 2, Math.PI, 0); ctx.lineTo(ax + aw, ay + ah); ctx.lineTo(ax, ay + ah); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = rgba(d.accent, .7); ctx.lineWidth = u * .35; ctx.stroke();
      [[P.x + u * 7, P.y + P.h - u * 2], [P.x + P.w - u * 7, P.y + u * 2]].forEach(function (c, i) {
        for (var k = 0; k < 3; k++) { ctx.strokeStyle = rgba(k % 2 ? mix(d.accent, '#e9b48a', .5) : d.accent, .75); ctx.lineWidth = u * 1.1; ctx.beginPath(); ctx.arc(c[0], c[1], u * (3 + k * 2), i ? 0 : Math.PI, i ? Math.PI : 2 * Math.PI); ctx.stroke(); }
      });
    }
  };

  T.aquarell = {
    name: 'Aquarell', sub: 'Zart & romantisch', accent: '#e3a3b4', theme: 'afterglow', mood: 'romantic', font: 'classic',
    ink: '#4b3a40', soft: '#6d5a60', kick: null, start: .21, italicTitle: true,
    bg: function (ctx, P, d) {
      ctx.fillStyle = '#fffdfb'; ctx.fillRect(P.x, P.y, P.w, P.h);
      var r = seeded(11), spots = [[0, 0], [1, 0], [0, 1], [1, 1], [.15, .5], [.9, .55]];
      spots.forEach(function (s, i) {
        var cx = P.x + s[0] * P.w + (r() - .5) * P.w * .1, cy = P.y + s[1] * P.h + (r() - .5) * P.h * .08, rad = P.w * (i > 3 ? .16 : .34 + r() * .1);
        var col = i % 2 ? mix(d.accent, '#f4c7a1', .45) : d.accent, g = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
        g.addColorStop(0, rgba(col, i > 3 ? .22 : .55)); g.addColorStop(.6, rgba(col, i > 3 ? .1 : .25)); g.addColorStop(1, rgba(col, 0));
        ctx.fillStyle = g; ctx.fillRect(P.x, P.y, P.w, P.h);
      });
    }
  };

  T.konfetti = {
    name: 'Party', sub: 'Bunt & fröhlich', accent: '#ff5d8f', theme: 'afterglow', mood: 'playful', font: 'relaxed',
    ink: '#1f1d2b', soft: '#4a4757', kick: null, start: .21, titleWeight: 800,
    bg: function (ctx, P, d) {
      ctx.fillStyle = '#fff8ec'; ctx.fillRect(P.x, P.y, P.w, P.h);
      var r = seeded(3), cols = [d.accent, '#ffc83d', '#38c6d9', '#7a6cf0', '#3ccf8e'], i;
      for (i = 0; i < 170; i++) {
        var px = P.x + r() * P.w, py = P.y + r() * P.h, inCenter = Math.abs(px - (P.x + P.w / 2)) < P.w * .34 && py > P.y + P.h * .14 && py < P.y + P.h * .88;
        if (inCenter) continue;
        ctx.save(); ctx.translate(px, py); ctx.rotate(r() * Math.PI); ctx.fillStyle = cols[i % cols.length];
        if (i % 3 === 0) { ctx.beginPath(); ctx.arc(0, 0, P.u * (.9 + r() * .9), 0, 7); ctx.fill(); } else ctx.fillRect(-P.u * 1.4, -P.u * .5, P.u * 2.8, P.u * 1);
        ctx.restore();
      }
    }
  };

  T.winter = {
    name: 'Winterzauber', sub: 'Tannengrün & Schnee', accent: '#e6c77a', theme: 'garden', mood: 'elegant', font: 'palatino',
    ink: '#ffffff', soft: 'rgba(255,255,255,.85)', kick: null, start: .21,
    bg: function (ctx, P, d) {
      var g = ctx.createLinearGradient(P.x, P.y, P.x, P.y + P.h); g.addColorStop(0, '#24473a'); g.addColorStop(1, '#122a21');
      ctx.fillStyle = g; ctx.fillRect(P.x, P.y, P.w, P.h);
      var r = seeded(5), i;
      for (i = 0; i < 26; i++) { var px = P.x + r() * P.w, py = P.y + r() * P.h; if (Math.abs(px - (P.x + P.w / 2)) < P.w * .3 && py > P.y + P.h * .15 && py < P.y + P.h * .88) continue; snowflake(ctx, px, py, P.u * (1 + r() * 2.2), 'rgba(255,255,255,' + (.35 + r() * .45) + ')', P.u * .22); }
      for (i = 0; i < 60; i++) { ctx.fillStyle = 'rgba(255,255,255,' + (.2 + r() * .5) + ')'; ctx.beginPath(); ctx.arc(P.x + r() * P.w, P.y + r() * P.h, P.u * (.15 + r() * .3), 0, 7); ctx.fill(); }
      ctx.strokeStyle = rgba(d.accent, .8); ctx.lineWidth = P.u * .25; var m = P.u * 4; roundRect(ctx, P.x + m, P.y + m, P.w - 2 * m, P.h - 2 * m, P.u * 3); ctx.stroke();
    }
  };

  T.foto = {
    name: 'Mit eurem Foto', sub: 'Foto oben, Text darunter', accent: '#c58b5c', theme: 'afterglow', mood: 'romantic', font: 'classic',
    ink: '#2b2622', soft: '#5d554e', kick: null, regionTop: .41, compact: true, needsPhoto: true,
    bg: function (ctx, P, d, img) {
      ctx.fillStyle = '#fbf8f3'; ctx.fillRect(P.x, P.y, P.w, P.h);
      var ph = P.h * .38;
      if (img) coverImage(ctx, img, P.x, P.y, P.w, ph);
      else {
        var g = ctx.createLinearGradient(P.x, P.y, P.x + P.w, P.y + ph); g.addColorStop(0, d.accent); g.addColorStop(1, mix(d.accent, '#2b2622', .55)); ctx.fillStyle = g; ctx.fillRect(P.x, P.y, P.w, ph);
        ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.textAlign = 'center'; ctx.font = '600 ' + (P.u * 3) + 'px Arial'; ctx.fillText('Hier erscheint euer Foto', P.x + P.w / 2, P.y + ph / 2 + P.u);
      }
      ctx.fillStyle = d.accent; ctx.fillRect(P.x, P.y + ph, P.w, P.u * .8);
    }
  };

  var ORDER = ['klassik', 'botanik', 'minimal', 'nacht', 'boho', 'aquarell', 'konfetti', 'winter', 'foto', 'verlauf'];

  /* ---------- gemeinsame Gestaltung von Text und QR ---------- */
  var FRAMED = { klassik: 1, nacht: 1, winter: 1 };
  function drawPanel(ctx, P, d, assets, back) {
    var t = T[d.template] || T.verlauf, u = P.u, cx = P.x + P.w / 2;
    var ownArt = d.customArtwork && assets.image;
    if (!ownArt) t.bg(ctx, P, d, assets.image);
    if (back) { ctx.save(); ctx.translate(cx, P.y + P.h / 2); ctx.rotate(Math.PI); ctx.translate(-cx, -(P.y + P.h / 2)); }
    // Eigenes Design wird auf der Rückseite mitgedreht, damit es nach dem Falten richtig herum steht
    if (ownArt) coverImage(ctx, assets.image, P.x, P.y, P.w, P.h);
    ctx.textAlign = 'center'; ctx.textBaseline = 'top';

    if (d.customArtwork) {
      var q0 = P.w * (d.format === 'poster' ? .26 : .32);
      var pos = d.qrPosition === 'lowerRight' ? [P.x + P.w * .75, P.y + P.h * .76] : d.qrPosition === 'lowerCenter' ? [cx, P.y + P.h * .76] : [cx, P.y + P.h * .64];
      // „none“: Der QR-Code ist schon im eigenen Design enthalten
      if (d.qrPosition !== 'none') qrBox(ctx, d, assets, pos[0] - q0 / 2, pos[1] - q0 / 2, q0, u, false);
      if (back) ctx.restore();
      return;
    }

    var kickColor = t.kick || d.accent;
    if (d.template === 'minimal') kickColor = '#111111';
    if (d.template === 'klassik' || d.template === 'aquarell' || d.template === 'boho') kickColor = mix(d.accent, '#000000', .25);
    var framed = !!FRAMED[d.template];
    var regionTop = P.y + P.h * (t.regionTop || .1), regionBottom = P.y + P.h * (d.template === 'klassik' ? .9 : .92);
    var kicker = String(back ? (d.backKicker || 'TEILT EURE MOMENTE') : (d.kicker || d.occasionLabel || '')).toUpperCase();
    var invite = back ? (d.backInvite || 'Scannen, Fotos teilen und feiern.') : (d.invite || 'Macht mit und ladet eure Fotos in unser gemeinsames Album.');
    var kSize = 2.3 * u, tSize = (P.w / P.h > .8 ? 7 : 8) * u * (t.titleScale || 1) * (t.compact ? .85 : 1), dSize = 2 * u, iSize = 3.1 * u, cSize = 2 * u;
    var titleFont = (t.italicTitle ? 'italic ' : '') + (t.titleWeight || 500) + ' ' + tSize + 'px ' + d.fontFamily;
    // Titel: erste Zeile groß, weitere Zeilen (z. B. ein Motto) etwas kleiner
    var titleParts = String(d.title || '').split('\n').map(function (l) { return l.trim(); }).filter(Boolean);
    var subSize = tSize * .55, subFont = (t.italicTitle ? 'italic ' : '') + (t.titleWeight || 500) + ' ' + subSize + 'px ' + d.fontFamily;
    ctx.font = titleFont; var titleLines = wrapLines(ctx, titleParts[0] || '', P.w * .76, 2).map(function (l) { return { text: l, font: titleFont, h: tSize * 1.08 }; });
    ctx.font = subFont;
    titleParts.slice(1).forEach(function (part) { wrapLines(ctx, part, P.w * .76, 2).forEach(function (l) { if (titleLines.length < 4) titleLines.push({ text: l, font: subFont, h: subSize * 1.25 }); }); });
    var titleH = titleLines.reduce(function (sum, l, i) { return sum + l.h + (i > 0 && l.font !== titleLines[i - 1].font ? l.h * .15 : 0); }, 0);
    ctx.font = 'italic ' + iSize + 'px ' + d.fontFamily; var inviteLines = wrapLines(ctx, invite, P.w * .7, 2);
    var gap = P.h * (t.compact ? .028 : .036);

    // Höhe des Textblocks, damit QR-Größe und senkrechte Mitte stimmen
    var textH = kSize + gap * .9 + titleH + gap * .6 + (t.ornament ? P.h * .03 : 0) + (d.date ? dSize + gap : 0) + inviteLines.length * iSize * 1.3 + gap * (framed ? 1.5 : 1.1);
    var capH = gap * .9 + cSize;
    var want = P.w * (d.format === 'poster' ? .27 : .33), pad = want * .06;
    var qr = Math.max(P.w * .24, Math.min(want, regionBottom - regionTop - textH - capH - pad * 2));
    pad = qr * .06;
    var total = textH + qr + pad * 2 + capH, y = regionTop + Math.max(0, (regionBottom - regionTop - total) / 2);

    ctx.fillStyle = kickColor; ctx.font = '700 ' + kSize + 'px Arial'; spaced(ctx, .5 * u); ctx.fillText(kicker, cx, y, P.w * .8); spaced(ctx, 0);
    y += kSize + gap * .9;
    ctx.fillStyle = t.ink;
    titleLines.forEach(function (line, i) { if (i > 0 && line.font !== titleLines[i - 1].font) y += line.h * .15; ctx.font = line.font; ctx.fillText(line.text, cx, y, P.w * .8); y += line.h; });
    y += gap * .6;
    if (t.ornament) { ornament(ctx, cx, y + P.h * .01, P.w * .3, d.accent, u); y += P.h * .03; }
    if (d.date) { ctx.fillStyle = t.soft; ctx.font = '600 ' + dSize + 'px Arial'; spaced(ctx, .35 * u); ctx.fillText(d.date.toUpperCase(), cx, y); spaced(ctx, 0); y += dSize + gap; }
    ctx.fillStyle = t.soft; ctx.font = 'italic ' + iSize + 'px ' + d.fontFamily;
    inviteLines.forEach(function (line, i) { ctx.fillText(line, cx, y + i * iSize * 1.3, P.w * .76); });
    y += inviteLines.length * iSize * 1.3 + gap * (framed ? 1.5 : 1.1);

    qrBox(ctx, d, assets, cx - qr / 2, y + pad, qr, u, framed);
    y += qr + pad * 2 + gap * .9;
    ctx.fillStyle = t.soft; ctx.font = '600 ' + cSize + 'px Arial'; ctx.fillText('Scannen · Fotos teilen · ohne App', cx, y, P.w * .86);

    ctx.globalAlpha = .55; ctx.font = '700 ' + (1.5 * u) + 'px Arial'; spaced(ctx, .4 * u);
    ctx.fillText('FINALSNAP', cx, P.y + P.h * (d.template === 'klassik' ? .915 : .95)); spaced(ctx, 0); ctx.globalAlpha = 1;
    if (back) ctx.restore();
  }

  // QR-Code: immer dunkel auf weißem Feld, mindestens 3 × 3 cm im Druck
  function qrBox(ctx, d, assets, qx, qy, qr, u, framed) {
    var pad = qr * .06;
    ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.18)'; ctx.shadowBlur = u * 2; ctx.fillStyle = '#ffffff'; roundRect(ctx, qx - pad, qy - pad, qr + 2 * pad, qr + 2 * pad, u * 1.4); ctx.fill(); ctx.restore();
    if (framed) { ctx.strokeStyle = d.accent; ctx.lineWidth = u * .3; roundRect(ctx, qx - pad * 2, qy - pad * 2, qr + pad * 4, qr + pad * 4, u * 1.9); ctx.stroke(); }
    if (assets.qr) { ctx.imageSmoothingEnabled = false; ctx.drawImage(assets.qr, qx + 2, qy + 2, qr - 4, qr - 4); ctx.imageSmoothingEnabled = true; }
  }

  function render(data, assets, size) {
    var dims = FORMATS[data.format] || FORMATS.card, scale = size ? size / dims[0] : 1;
    var canvas = document.createElement('canvas'); canvas.width = Math.round(dims[0] * scale); canvas.height = Math.round(dims[1] * scale);
    var ctx = canvas.getContext('2d'); ctx.scale(scale, scale);
    var panels = data.format === 'tent' ? [[0, 0, dims[0] / 2, dims[1], true], [dims[0] / 2, 0, dims[0] / 2, dims[1], false]] : [[0, 0, dims[0], dims[1], false]];
    panels.forEach(function (p) { ctx.save(); ctx.beginPath(); ctx.rect(p[0], p[1], p[2], p[3]); ctx.clip(); drawPanel(ctx, { x: p[0], y: p[1], w: p[2], h: p[3], u: p[2] / 100 }, data, assets || {}, p[4]); ctx.restore(); });
    if (data.format === 'tent') { ctx.save(); ctx.setLineDash([12, 12]); ctx.strokeStyle = 'rgba(128,128,128,.35)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(dims[0] / 2, 0); ctx.lineTo(dims[0] / 2, dims[1]); ctx.stroke(); ctx.restore(); }
    return canvas;
  }

  window.fsCardTemplates = {
    order: ORDER,
    get: function (id) { return T[id] || T.verlauf; },
    has: function (id) { return !!T[id]; },
    render: render,
    formats: FORMATS
  };
})();
