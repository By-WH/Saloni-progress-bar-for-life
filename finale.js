/* Saloni's Progress Bar: effects engine and the finale.
   Everything here is drawn in code. Exposes window.SalFX for app.js. */
(function () {
  'use strict';

  var TAU = Math.PI * 2;
  var calm = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  var $ = function (id) { return document.getElementById(id); };
  function rnd(a, b) { return a + Math.random() * (b - a); }
  function pick(a) { return a[(Math.random() * a.length) | 0]; }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function inOut(t) { t = clamp(t, 0, 1); return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }
  function outCubic(t) { t = clamp(t, 0, 1); return 1 - Math.pow(1 - t, 3); }
  function outBack(t) { t = clamp(t, 0, 1); var c = 1.70158; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); }
  function cr(a, b, c, d, t) { return 0.5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t * t * t); }
  function pathAt(P, s) {
    s = clamp(s, 0, 1);
    var n = P.length - 1, f = s * n, i = Math.min(Math.floor(f), n - 1), t = f - i;
    var p0 = P[Math.max(i - 1, 0)], p1 = P[i], p2 = P[i + 1], p3 = P[Math.min(i + 2, n)];
    return { x: cr(p0[0], p1[0], p2[0], p3[0], t), y: cr(p0[1], p1[1], p2[1], p3[1], t) };
  }
  function turn(a, b, k) { var d = Math.atan2(Math.sin(b - a), Math.cos(b - a)); return a + d * clamp(k, 0, 1); }

  /* ---------- Canvases and the frame loop ---------- */
  var fxCv = $('fx'), fx = fxCv.getContext('2d');
  var bgCv = $('sky'), bg = bgCv.getContext('2d');
  var W = 0, H = 0, raf = 0, last = 0, clock = 0, Q = 1;
  var parts = [], flies = [], flocks = [], ribbons = [], gliders = [];
  var F = null;   // the running finale, or null

  function size() {
    var d = Math.min(window.devicePixelRatio || 1, 2), d2 = Math.min(d, 1.5);
    W = window.innerWidth; H = window.innerHeight;
    fxCv.width = Math.round(W * d); fxCv.height = Math.round(H * d); fx.setTransform(d, 0, 0, d, 0, 0);
    bgCv.width = Math.round(W * d2); bgCv.height = Math.round(H * d2); bg.setTransform(d2, 0, 0, d2, 0, 0);
    Q = W < 600 ? 0.8 : 1;
    if (F) layout();
  }
  window.addEventListener('resize', size);
  size();

  function kick() { if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); } }
  var slowN = 0, slowSum = 0;
  function frame(now) {
    var dt = Math.min((now - last) / 1000, 0.05); last = now;
    clock += dt;
    slowSum += dt; if (++slowN >= 45) { if (slowSum / slowN > 0.026) Q = Math.max(0.4, Q * 0.8); slowN = 0; slowSum = 0; }

    var i;
    for (i = ribbons.length - 1; i >= 0; i--) if (!stepRibbon(ribbons[i], dt)) ribbons.splice(i, 1);
    for (i = flocks.length - 1; i >= 0; i--) if (!stepFlock(flocks[i], dt)) flocks.splice(i, 1);
    for (i = gliders.length - 1; i >= 0; i--) { gliders[i].s += dt / gliders[i].dur; if (gliders[i].s > 1.02) gliders.splice(i, 1); }

    fx.clearRect(0, 0, W, H);
    if (F) finaleFrame(dt);
    for (i = 0; i < ribbons.length; i++) if (ribbons[i].on === 'fx') drawRibbon(fx, ribbons[i]);
    for (i = 0; i < flocks.length; i++) if (flocks[i].on === 'fx') drawFlock(fx, flocks[i]);
    for (i = parts.length - 1; i >= 0; i--) {
      var p = parts[i];
      p.age += dt;
      if (p.age >= p.life || p.dead) { parts.splice(i, 1); if (p.end && !p.dead) p.end(p); continue; }
      drawPart(p, dt);
    }
    for (i = flies.length - 1; i >= 0; i--) {
      var b = flies[i];
      stepFly(b, dt);
      if (b.gone) { flies.splice(i, 1); continue; }
      drawButterfly(fx, b.x, b.y, b.ang, b.span, b.flap, b.design, b.alpha, F ? '#5A3A5E' : '#2A1330');
    }
    // raf stays set for the whole frame, so anything spawned mid-frame can't start a second loop.
    raf = (F || parts.length || flies.length || flocks.length || ribbons.length || gliders.length) ? requestAnimationFrame(frame) : 0;
  }

  /* ---------- A gentle wind everything rides ---------- */
  function wind(x, y) {
    return 0.9 * Math.sin(x * 0.0045 + clock * 0.35) * Math.cos(y * 0.0052 - clock * 0.22) + 0.5 * Math.sin((x + y) * 0.0023 + clock * 0.17);
  }

  /* ---------- Sprites, painted once ---------- */
  var S = null;
  var WING_PAL = [
    ['#FF6F9F', '#FFD6E4', '#7A1846'],
    ['#FFAA2B', '#FFE7A8', '#6B3410'],
    ['#A77BEA', '#EEE2FF', '#3E2378'],
    ['#2FBBD0', '#C4F6F1', '#0E4A63'],
    ['#FF8466', '#FFF1E6', '#8A2F2A']
  ];
  var FLOWER_PAL = [
    ['#FFC2D6', '#FF5C93', '#FFC857'],
    ['#FFF6F0', '#FFB0C6', '#FFC857'],
    ['#FFD3B8', '#FF7E5F', '#FFE08A'],
    ['#E9DAFF', '#A77BEA', '#FFD36E']
  ];
  var PETAL_PAL = [['#FFD6E4', '#FF6F9F'], ['#FFF4EE', '#FFB0C6'], ['#FFE0CC', '#FF8E72'], ['#FFE9B0', '#FFC857']];

  function canvas(w, h, k) {
    var c = document.createElement('canvas');
    c.width = Math.ceil(w * k); c.height = Math.ceil(h * k);
    var x = c.getContext('2d'); x.scale(k, k);
    return { c: c, x: x };
  }
  function wingPath(x, s, oy, fore) {
    x.beginPath();
    if (fore) {
      x.moveTo(0, oy);
      x.bezierCurveTo(s * 0.25, oy - s * 0.55, s * 0.75, oy - s * 0.72, s * 0.96, oy - s * 0.5);
      x.bezierCurveTo(s * 1.0, oy - s * 0.25, s * 0.75, oy - s * 0.02, s * 0.5, oy + s * 0.04);
      x.bezierCurveTo(s * 0.3, oy + s * 0.06, s * 0.1, oy + s * 0.03, 0, oy);
    } else {
      x.moveTo(0, oy + s * 0.02);
      x.bezierCurveTo(s * 0.3, oy, s * 0.66, oy + s * 0.08, s * 0.7, oy + s * 0.3);
      x.bezierCurveTo(s * 0.72, oy + s * 0.52, s * 0.45, oy + s * 0.66, s * 0.3, oy + s * 0.56);
      x.bezierCurveTo(s * 0.16, oy + s * 0.42, s * 0.05, oy + s * 0.22, 0, oy + s * 0.02);
    }
    x.closePath();
  }
  function makeWing(pal) {
    var s = 64, w = s * 1.04, h = s * 1.46, oy = s * 0.76, o = canvas(w, h, 3), x = o.x, i, a, rr;
    [false, true].forEach(function (fore) {
      x.save();
      wingPath(x, s, oy, fore);
      var g = x.createRadialGradient(0, oy, s * 0.04, 0, oy, s * (fore ? 1.02 : 0.74));
      g.addColorStop(0, pal[1]); g.addColorStop(0.5, pal[0]); g.addColorStop(1, pal[0]);
      x.fillStyle = g; x.fill(); x.clip();
      wingPath(x, s, oy, fore); x.strokeStyle = pal[2]; x.lineWidth = s * 0.14; x.stroke();
      x.strokeStyle = pal[2]; x.globalAlpha = 0.3; x.lineWidth = 0.9;
      for (i = 0; i < 6; i++) {
        a = fore ? -1.15 + i * 0.22 : 0.15 + i * 0.2;
        x.beginPath(); x.moveTo(0, oy); x.lineTo(Math.cos(a) * s * 1.1, oy + Math.sin(a) * s * 1.1); x.stroke();
      }
      x.globalAlpha = 0.95; x.fillStyle = pal[1];
      for (i = 0; i < 5; i++) {
        a = fore ? -0.92 + i * 0.19 : 0.34 + i * 0.22;
        rr = fore ? s * (0.8 + 0.2 * Math.sin((i + 0.6) * 0.75)) : s * (0.56 + 0.08 * Math.sin(i * 0.9));
        x.beginPath(); x.arc(Math.cos(a) * rr, oy + Math.sin(a) * rr, s * 0.024, 0, TAU); x.fill();
      }
      x.restore();
    });
    return { img: o.c, w: w, h: h, oy: oy, s: s };
  }
  function makeFlower(pal, n) {
    var s = 72, o = canvas(s, s, 3), x = o.x, i, layer;
    x.translate(s / 2, s / 2);
    for (layer = 0; layer < 2; layer++) {
      var L = layer ? 0.66 : 1;
      for (i = 0; i < n; i++) {
        x.save(); x.rotate(i * TAU / n + (layer ? Math.PI / n : 0));
        var g = x.createLinearGradient(0, 0, 0, -s * 0.47 * L);
        g.addColorStop(0, pal[1]); g.addColorStop(1, pal[0]);
        x.fillStyle = g; x.beginPath(); x.moveTo(0, 0);
        x.bezierCurveTo(s * 0.17 * L, -s * 0.1 * L, s * 0.21 * L, -s * 0.4 * L, 0, -s * 0.47 * L);
        x.bezierCurveTo(-s * 0.21 * L, -s * 0.4 * L, -s * 0.17 * L, -s * 0.1 * L, 0, 0);
        x.fill();
        x.strokeStyle = pal[1]; x.globalAlpha = 0.35; x.lineWidth = 0.7; x.stroke();
        x.restore();
      }
    }
    x.fillStyle = pal[2]; x.beginPath(); x.arc(0, 0, s * 0.085, 0, TAU); x.fill();
    x.fillStyle = '#FFF6DC';
    for (i = 0; i < 6; i++) { x.beginPath(); x.arc(Math.cos(i * TAU / 6) * s * 0.05, Math.sin(i * TAU / 6) * s * 0.05, s * 0.014, 0, TAU); x.fill(); }
    return o.c;
  }
  function makeLeaf() {
    var s = 44, o = canvas(s, s * 0.7, 3), x = o.x, m = s * 0.35;
    var g = x.createLinearGradient(0, 0, s, 0); g.addColorStop(0, '#3F8F6E'); g.addColorStop(1, '#9BDDB4');
    x.fillStyle = g; x.beginPath(); x.moveTo(0, m);
    x.quadraticCurveTo(s * 0.5, m - s * 0.36, s, m); x.quadraticCurveTo(s * 0.5, m + s * 0.36, 0, m); x.fill();
    x.strokeStyle = 'rgba(20,70,50,0.45)'; x.lineWidth = 0.8; x.beginPath(); x.moveTo(0, m); x.lineTo(s * 0.92, m); x.stroke();
    return { img: o.c, w: s, h: s * 0.7 };
  }
  function makePetal(pal) {
    var s = 26, o = canvas(s, s, 3), x = o.x;
    var g = x.createLinearGradient(0, s / 2, s, s / 2); g.addColorStop(0, pal[1]); g.addColorStop(1, pal[0]);
    x.fillStyle = g; x.beginPath(); x.moveTo(s * 0.04, s * 0.5);
    x.bezierCurveTo(s * 0.3, s * 0.05, s * 0.85, s * 0.12, s * 0.97, s * 0.5);
    x.bezierCurveTo(s * 0.85, s * 0.88, s * 0.3, s * 0.95, s * 0.04, s * 0.5); x.fill();
    return o.c;
  }
  function sprites() {
    if (S) return S;
    S = {
      wings: WING_PAL.map(makeWing),
      flowers: FLOWER_PAL.map(function (p, i) { return makeFlower(p, i % 2 ? 6 : 5); }),
      petals: PETAL_PAL.map(makePetal),
      leaf: makeLeaf(),
      icons: {}
    };
    return S;
  }
  function drawButterfly(ctx, x, y, ang, span, flap, design, alpha, body) {
    var sp = sprites().wings[design % 5], k = span / (2 * sp.s), s = sp.s * k;
    ctx.save(); ctx.translate(x, y); ctx.rotate(ang + Math.PI / 2); ctx.globalAlpha = alpha == null ? 1 : alpha;
    for (var side = -1; side <= 1; side += 2) {
      ctx.save(); ctx.scale(side * flap, 1); ctx.drawImage(sp.img, 0, -sp.oy * k, sp.w * k, sp.h * k); ctx.restore();
    }
    ctx.fillStyle = body; ctx.beginPath(); ctx.ellipse(0, s * 0.08, Math.max(1, s * 0.05), s * 0.36, 0, 0, TAU); ctx.fill();
    ctx.strokeStyle = body; ctx.lineWidth = Math.max(0.8, s * 0.02); ctx.lineCap = 'round'; ctx.beginPath();
    ctx.moveTo(0, -s * 0.24); ctx.quadraticCurveTo(-s * 0.1, -s * 0.44, -s * 0.17, -s * 0.5);
    ctx.moveTo(0, -s * 0.24); ctx.quadraticCurveTo(s * 0.1, -s * 0.44, s * 0.17, -s * 0.5); ctx.stroke();
    ctx.restore();
  }
  function icon(design) {
    var s = sprites(); design = design % 5;
    if (!s.icons[design]) {
      var o = canvas(72, 72, 2);
      drawButterfly(o.x, 36, 38, -Math.PI / 2, 60, 1, design, 1, '#2A1330');
      s.icons[design] = o.c.toDataURL('image/png');
    }
    return s.icons[design];
  }
  function paintButterfly(ctx, x, y, span, design, body) { drawButterfly(ctx, x, y, -Math.PI / 2, span, 1, design, 1, body || '#2A1330'); }

  /* ---------- Small particles ---------- */
  var PAGE = ['#D62A66', '#FF6F9F', '#F5A623', '#FFC857', '#8E5BD6', '#2FB6A3'];
  var NIGHT = ['#FFC857', '#FF6F9F', '#FFF1F6', '#FF9A76', '#C9A0FF'];
  var lastFont = '';
  function drawPart(p, dt) {
    var k = p.age / p.life, a, ang, s;
    if (p.k === 'c') {                       // confetti
      p.vy += 1100 * dt; p.vx *= 1 - 1.6 * dt; p.vy *= 1 - 0.8 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
      fx.save(); fx.globalAlpha = 1 - k * k * k;
      fx.translate(p.x, p.y); fx.rotate(p.rot); fx.scale(1, Math.cos(p.age * p.flip));
      fx.fillStyle = p.color; fx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      fx.restore();
    } else if (p.k === 's') {                // firefly
      p.x += Math.sin(p.age * p.f + p.ph) * 14 * dt; p.y += p.vy * dt;
      a = Math.sin(Math.PI * k) * (0.55 + 0.45 * Math.sin(p.age * p.tw));
      fx.save(); fx.globalCompositeOperation = 'lighter'; fx.fillStyle = p.color;
      fx.globalAlpha = a * 0.18; fx.beginPath(); fx.arc(p.x, p.y, p.r * 4, 0, TAU); fx.fill();
      fx.globalAlpha = a; fx.beginPath(); fx.arc(p.x, p.y, p.r, 0, TAU); fx.fill();
      fx.restore();
    } else if (p.k === 'r') {                // rocket
      p.x += p.vx * dt; p.y += p.vy * dt;
      fx.save(); fx.globalCompositeOperation = 'lighter'; fx.strokeStyle = '#FFE3A3';
      fx.globalAlpha = 0.9; fx.lineWidth = 2; fx.lineCap = 'round';
      fx.beginPath(); fx.moveTo(p.x, p.y); fx.lineTo(p.x - p.vx * 0.05, p.y - p.vy * 0.05); fx.stroke();
      fx.restore();
    } else if (p.k === 'f') {                // ember
      var drag = Math.pow(p.drag || 0.12, dt);
      p.vx *= drag; p.vy = p.vy * drag + (p.g == null ? 60 : p.g) * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      a = (1 - k * k) * (k > 0.7 ? 0.6 + 0.4 * Math.sin(p.age * 40) : 1);
      fx.save(); fx.globalCompositeOperation = 'lighter'; fx.strokeStyle = p.color;
      fx.globalAlpha = Math.max(a, 0); fx.lineWidth = p.r; fx.lineCap = 'round';
      fx.beginPath(); fx.moveTo(p.x, p.y); fx.lineTo(p.x - p.vx * 0.045, p.y - p.vy * 0.045 - 0.5); fx.stroke();
      fx.restore();
    } else if (p.k === 'p' || p.k === 'g') { // petal or letter, carried on the wind
      ang = p.fall ? Math.PI / 2 + wind(p.x, p.y) * 0.6 : wind(p.x, p.y) * 0.75 + p.bias;
      p.x += Math.cos(ang) * p.spd * dt; p.y += Math.sin(ang) * p.spd * dt + (p.fall ? 0 : 18 * dt);
      p.rot += p.vr * dt;
      if (p.x > W + 60 || p.y > H + 60 || p.y < -80) p.dead = true;
      a = Math.min(1, p.age * 3) * Math.min(1, (p.life - p.age) * 2);
      fx.save(); fx.globalAlpha = a * (p.al || 1); fx.translate(p.x, p.y); fx.rotate(p.rot);
      if (p.k === 'p') {
        s = p.size; fx.scale(1, 0.35 + 0.65 * Math.abs(Math.cos(p.age * p.flip)));
        fx.drawImage(p.img, -s / 2, -s / 2, s, s);
      } else {
        var f = '800 ' + p.size + 'px "Bricolage Grotesque", "Avenir Next", sans-serif';
        if (f !== lastFont) { fx.font = f; lastFont = f; } else fx.font = f;
        fx.textAlign = 'center'; fx.textBaseline = 'middle'; fx.fillStyle = p.color; fx.fillText(p.ch, 0, 0);
      }
      fx.restore();
    } else if (p.k === 'h') {                // heart
      p.y += p.vy * dt; p.x += Math.sin(p.age * p.f + p.ph) * 26 * dt;
      s = p.size;
      fx.save(); fx.globalAlpha = Math.min(1, p.age * 2) * 0.9;
      fx.translate(p.x, p.y); fx.rotate(Math.sin(p.age * p.f * 0.8 + p.ph) * 0.35);
      fx.fillStyle = p.color; fx.beginPath();
      fx.moveTo(0, s * 0.38);
      fx.bezierCurveTo(-s * 0.62, -s * 0.05, -s * 0.36, -s * 0.58, 0, -s * 0.2);
      fx.bezierCurveTo(s * 0.36, -s * 0.58, s * 0.62, -s * 0.05, 0, s * 0.38);
      fx.fill(); fx.restore();
    }
  }
  function confetti(x, y, n) {
    if (calm) return;
    for (var i = 0; i < n; i++) {
      var ang = rnd(-Math.PI, 0) * 0.9 - 0.15, sp = rnd(180, 520);
      parts.push({ k: 'c', x: x, y: y, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, rot: rnd(0, 6.28), vr: rnd(-9, 9),
        flip: rnd(6, 14), w: rnd(5, 9), h: rnd(8, 13), color: pick(PAGE), age: 0, life: rnd(1.1, 1.7) });
    }
    kick();
  }
  function firefly() {
    parts.push({ k: 's', x: rnd(0, W), y: H + 8, vy: -rnd(28, 75), f: rnd(0.6, 1.6), ph: rnd(0, 6.28), tw: rnd(3, 7),
      r: rnd(0.9, 2.3), color: Math.random() < 0.75 ? '#FFC857' : '#FF9FBF', age: 0, life: rnd(5, 9) });
  }
  function glitter(x, y, n, spread, color) {
    for (var i = 0; i < n; i++) {
      var a = rnd(0, TAU), sp = rnd(10, spread);
      parts.push({ k: 'f', x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, r: rnd(1, 2.2), g: 90, drag: 0.2,
        color: color || pick(['#FFC857', '#FFE9B0', '#FF9FBF']), age: 0, life: rnd(0.5, 1.1) });
    }
  }
  function burst(x, y, n) {
    var a = pick(NIGHT), b = pick(NIGHT), power = rnd(230, 330) * Math.min(1, W / 520 + 0.35);
    n = Math.round(n * Q);
    for (var i = 0; i < n; i++) {
      var ang = rnd(0, TAU), sp = power * (i % 3 === 0 ? rnd(0.3, 0.55) : rnd(0.8, 1));
      parts.push({ k: 'f', x: x, y: y, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, r: rnd(1.6, 2.8),
        color: i % 3 === 0 ? b : a, age: 0, life: rnd(1.2, 1.9) });
    }
  }
  function rocket(xf, yf) {
    if (calm) return;
    var x0 = W * xf + rnd(-30, 30), y1 = H * yf, T = rnd(0.7, 0.95);
    parts.push({ k: 'r', x: x0, y: H + 10, vx: rnd(-25, 25), vy: (y1 - H - 10) / T, age: 0, life: T,
      end: function (p) { burst(p.x, p.y, 84); } });
  }
  function petal(fall, x, y) {
    parts.push({ k: 'p', fall: !!fall, x: x == null ? (fall ? rnd(0, W) : -30) : x, y: y == null ? (fall ? -30 : rnd(-0.1 * H, 0.95 * H)) : y,
      spd: fall ? rnd(50, 110) : rnd(240, 430), bias: rnd(-0.15, 0.2), rot: rnd(0, TAU), vr: rnd(-3, 3), flip: rnd(2, 6),
      size: rnd(12, 24), img: pick(sprites().petals), age: 0, life: fall ? 16 : 7 });
  }
  function letter(ch, x, y, big) {
    parts.push({ k: 'g', ch: ch, x: x, y: y, spd: rnd(170, 330), bias: rnd(-0.5, 0.35), rot: rnd(-0.4, 0.4), vr: rnd(-2.2, 2.2),
      size: Math.round(rnd(big * 0.35, big * 0.95) / 6) * 6, color: pick(['#FFC857', '#FFC857', '#FFE9B0', '#FF9FBF']), al: 0.95, age: 0, life: 6 });
  }

  /* ---------- Butterflies ---------- */
  function addFly(o) {
    var b = { x: o.x, y: o.y, vx: 0, vy: -60, ang: -Math.PI / 2, design: o.design || 0, span: o.span || 44,
      phase: rnd(0, TAU), hz: rnd(10, 14), flap: 1, mode: o.mode || 'leave', seed: rnd(0, 100), speed: o.speed || 170,
      agility: rnd(2.4, 3.6), alpha: 0, tx: o.x, ty: o.y, tT: 0, oa: rnd(0, TAU), ospd: (Math.random() < 0.5 ? -1 : 1) * rnd(0.7, 1.15),
      orad: o.orad || 150, px: 0, py: 0, landed: false, idx: o.idx || 0 };
    flies.push(b); kick();
    return b;
  }
  function stepFly(b, dt) {
    var tx, ty, d, dx, dy;
    b.alpha = Math.min(1, b.alpha + dt * 2.5);
    if (calm) { b.flap = 0.85; return; }
    if (b.mode === 'leave') { tx = b.x + Math.sin(clock * 1.3 + b.seed) * 140; ty = -120; if (b.y < -60) b.gone = true; }
    else if (b.mode === 'orbit' && F) {
      b.oa += b.ospd * dt; var rr = b.orad * (1 + 0.14 * Math.sin(clock * 0.9 + b.seed));
      tx = F.cx + Math.cos(b.oa) * rr; ty = F.cy + Math.sin(b.oa) * rr * 0.94;
    } else if (b.mode === 'roam') {
      b.tT -= dt;
      if (b.tT <= 0 || Math.hypot(b.tx - b.x, b.ty - b.y) < 50) { b.tx = rnd(0.06, 0.94) * W; b.ty = rnd(0.06, 0.9) * H; b.tT = rnd(1.5, 3.2); }
      tx = b.tx; ty = b.ty;
    } else { tx = b.px; ty = b.py; }           // perch
    dx = tx - b.x; dy = ty - b.y; d = Math.hypot(dx, dy) || 1;
    if (b.mode === 'perch' && !b.landed && d < 5) { b.landed = true; b.x = tx; b.y = ty; b.vx = b.vy = 0; }
    if (b.landed) {
      b.phase += dt * 1.6;
      b.flap = 0.5 + 0.5 * Math.abs(Math.sin(b.phase + b.seed));
      b.ang = turn(b.ang, -Math.PI / 2 + Math.sin(b.seed) * 0.5, dt * 5);
      if (b.mode === 'perch' && Math.random() < dt * 0.045) { b.landed = false; b.vy = -90; b.vx = rnd(-90, 90); }
      return;
    }
    b.phase += b.hz * dt;
    var sp = b.speed * (b.mode === 'perch' ? clamp(d / 70, 0.25, 1) : 1), wob = Math.sin(clock * 5 + b.seed * 7) * (b.mode === 'perch' ? clamp(d / 120, 0, 1) : 1);
    var wantX = dx / d * sp + (-dy / d) * wob * 46, wantY = dy / d * sp + (dx / d) * wob * 46 - Math.abs(Math.sin(b.phase)) * 12;
    var k = Math.min(1, dt * b.agility);
    b.vx += (wantX - b.vx) * k; b.vy += (wantY - b.vy) * k;
    b.x += b.vx * dt; b.y += b.vy * dt;
    b.flap = 0.12 + 0.88 * Math.abs(Math.cos(b.phase));
    b.ang = turn(b.ang, Math.atan2(b.vy, b.vx), dt * 6);
  }

  /* ---------- Flocks (small birds that move as one body) ---------- */
  function addFlock(o) {
    var birds = [], n = Math.max(5, Math.round(o.n * Q));
    for (var i = 0; i < n; i++) birds.push({ lag: rnd(0, o.lag || 0.07), orad: rnd(8, o.spread || 70), orot: rnd(-1.2, 1.2), oph: rnd(0, TAU),
      x: 0, y: 0, vx: 0, vy: 0, ph: rnd(0, TAU), hz: rnd(9, 13), size: rnd(o.size * 0.7, o.size * 1.25), init: false });
    flocks.push({ P: o.path, dur: o.dur, s: 0, birds: birds, on: o.on, color: o.color, glow: !!o.glow, maxLag: o.lag || 0.07 });
    kick();
  }
  function stepFlock(fl, dt) {
    fl.s += dt / fl.dur;
    for (var i = 0; i < fl.birds.length; i++) {
      var b = fl.birds[i], p = pathAt(fl.P, fl.s - b.lag), a = clock * b.orot + b.oph;
      var tx = p.x + Math.cos(a) * b.orad, ty = p.y + Math.sin(a) * b.orad * 0.7;
      if (!b.init) { b.x = tx; b.y = ty; b.init = true; }
      b.vx += ((tx - b.x) * 14 - b.vx * 5) * dt; b.vy += ((ty - b.y) * 14 - b.vy * 5) * dt;
      b.x += b.vx * dt; b.y += b.vy * dt; b.ph += b.hz * dt;
    }
    return fl.s < 1 + fl.maxLag + 0.05;
  }
  function drawFlock(ctx, fl) {
    ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = fl.color;
    if (fl.glow) ctx.globalCompositeOperation = 'lighter';
    for (var i = 0; i < fl.birds.length; i++) {
      var b = fl.birds[i], s = b.size, wy = 0.3 + 0.7 * Math.abs(Math.cos(b.ph));
      ctx.save(); ctx.translate(b.x, b.y); ctx.rotate(Math.atan2(b.vy, b.vx));
      ctx.beginPath(); ctx.moveTo(-s * 0.3, -s * wy); ctx.quadraticCurveTo(s * 0.2, -s * wy * 0.4, s * 0.12, 0);
      ctx.quadraticCurveTo(s * 0.2, s * wy * 0.4, -s * 0.3, s * wy);
      if (fl.glow) { ctx.globalAlpha = 0.16; ctx.lineWidth = s * 0.55; ctx.stroke(); }
      ctx.globalAlpha = 0.95; ctx.lineWidth = Math.max(1.3, s * 0.2); ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  }
  function accent() {
    try { return getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#D62A66'; } catch (e) { return '#D62A66'; }
  }
  function flyby() {
    if (calm) return;
    var y = Math.min(H * 0.3, 190);
    addFlock({ n: 11, size: 9, spread: 34, dur: 2.8, on: 'fx', color: accent(),
      path: [[-60, y + 70], [W * 0.25, y], [W * 0.6, y + 40], [W * 0.85, y - 30], [W + 80, y - 90]] });
  }

  /* ---------- Two large birds that glide through ---------- */
  function drawGlider(ctx, g) {
    var p = pathAt(g.P, g.s), q = pathAt(g.P, g.s + 0.01), ang = Math.atan2(q.y - p.y, q.x - p.x), s = g.size;
    var wy = 0.55 + 0.45 * Math.cos(clock * 3.1 + g.ph), fade = Math.min(1, g.s * 8) * Math.min(1, (1 - g.s) * 8);
    ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(ang); ctx.globalAlpha = 0.92 * clamp(fade, 0, 1);
    ctx.shadowColor = 'rgba(255,200,87,0.8)'; ctx.shadowBlur = 16;
    var gr = ctx.createLinearGradient(-s * 0.6, 0, s * 0.4, 0); gr.addColorStop(0, '#FFC857'); gr.addColorStop(1, '#FFF8EC');
    ctx.fillStyle = gr;
    for (var side = -1; side <= 1; side += 2) {
      ctx.beginPath(); ctx.moveTo(s * 0.16, 0);
      ctx.bezierCurveTo(s * 0.22, side * s * 0.34 * wy, s * 0.02, side * s * 0.7 * wy, -s * 0.3, side * s * 0.86 * wy);
      ctx.bezierCurveTo(-s * 0.16, side * s * 0.5 * wy, -s * 0.14, side * s * 0.2 * wy, -s * 0.12, 0);
      ctx.closePath(); ctx.fill();
    }
    ctx.beginPath(); ctx.ellipse(0, 0, s * 0.34, s * 0.075, 0, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.arc(s * 0.36, 0, s * 0.06, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.moveTo(-s * 0.28, 0); ctx.lineTo(-s * 0.66, -s * 0.11); ctx.lineTo(-s * 0.5, 0); ctx.lineTo(-s * 0.66, s * 0.11); ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  /* ---------- Ribbons of light ---------- */
  var GOLD = [255, 200, 87], ROSE = [255, 111, 159], LILAC = [201, 160, 255], CREAM = [255, 241, 220];
  function addRibbon(o) {
    var cols = [];
    for (var i = 0; i < 12; i++) {
      var t = i / 11;
      cols.push('rgba(' + Math.round(o.c1[0] + (o.c2[0] - o.c1[0]) * t) + ',' + Math.round(o.c1[1] + (o.c2[1] - o.c1[1]) * t) + ',' + Math.round(o.c1[2] + (o.c2[2] - o.c1[2]) * t) + ',');
    }
    ribbons.push({ on: o.on, x: o.x, y: o.y, speed: o.speed || 300, bias: o.bias || 0, width: o.width || 16, cols: cols, P: o.path, dur: o.dur || 3,
      age: 0, pts: [], max: o.max || 80, seed: rnd(0, 10), spark: !!o.spark });
    kick();
  }
  function stepRibbon(r, dt) {
    r.age += dt;
    var head = true;
    if (r.P) {
      if (r.age <= r.dur) { var p = pathAt(r.P, inOut(r.age / r.dur) * 0.999); r.x = p.x; r.y = p.y; } else head = false;
    } else {
      var a = wind(r.x, r.y) * 0.8 + r.bias;
      r.x += Math.cos(a) * r.speed * dt; r.y += Math.sin(a) * r.speed * dt + Math.sin(r.age * 2.2 + r.seed) * 26 * dt;
      if (r.x > W + 80 || r.x < -200 || r.age > 12) head = false;
    }
    var n = r.pts.length, lp = n ? r.pts[n - 1] : null;
    if (head) {
      if (!lp || Math.hypot(r.x - lp.x, r.y - lp.y) >= 7) { r.pts.push({ x: r.x, y: r.y }); if (r.spark && Math.random() < 0.5) glitter(r.x, r.y, 1, 40); }
      if (r.pts.length > r.max) r.pts.shift();
    } else { r.pts.shift(); r.pts.shift(); }
    return head || r.pts.length > 1;
  }
  function drawRibbon(ctx, r) {
    var n = r.pts.length; if (n < 3) return;
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';
    for (var pass = 0; pass < 2; pass++) {
      var wk = pass ? 0.32 : 1, al = pass ? 0.6 : 0.13;
      for (var i = 1; i < n; i++) {
        var t = i / (n - 1), w = r.width * Math.pow(Math.sin(Math.PI * t), 0.8) * wk;
        if (w < 0.4) continue;
        ctx.strokeStyle = r.cols[Math.min(11, (t * 12) | 0)] + al + ')'; ctx.lineWidth = w;
        ctx.beginPath(); ctx.moveTo(r.pts[i - 1].x, r.pts[i - 1].y); ctx.lineTo(r.pts[i].x, r.pts[i].y); ctx.stroke();
      }
    }
    ctx.restore();
  }

  /* ---------- Lace rosettes ---------- */
  function makeLace(R, n, rgb) {
    var o = canvas(R * 2 + 6, R * 2 + 6, Math.min(1.5, 1100 / (R * 2 + 6))), x = o.x, c = R + 3, j, th, rr, first;
    x.translate(c, c); x.lineWidth = 1; x.lineJoin = 'round';
    var bands = [[0.86, 0.12, 4, 0.5], [0.62, 0.1, 3, 0.4]];
    bands.forEach(function (b) {
      for (j = 0; j < b[2]; j++) {
        x.beginPath(); first = true;
        for (th = 0; th <= TAU + 0.02; th += 0.012) {
          rr = R * (b[0] + b[1] * Math.cos(n * th + j * TAU / b[2]));
          if (first) { x.moveTo(Math.cos(th) * rr, Math.sin(th) * rr); first = false; } else x.lineTo(Math.cos(th) * rr, Math.sin(th) * rr);
        }
        x.strokeStyle = 'rgba(' + rgb + ',' + b[3] + ')'; x.stroke();
      }
    });
    x.strokeStyle = 'rgba(' + rgb + ',0.45)';
    x.beginPath(); x.arc(0, 0, R * 0.995, 0, TAU); x.stroke();
    x.beginPath(); x.arc(0, 0, R * 0.5, 0, TAU); x.stroke();
    x.fillStyle = 'rgba(' + rgb + ',0.8)';
    for (j = 0; j < n * 2; j++) { th = j * TAU / (n * 2); x.beginPath(); x.arc(Math.cos(th) * R * 0.74, Math.sin(th) * R * 0.74, j % 2 ? 1.1 : 1.9, 0, TAU); x.fill(); }
    return o.c;
  }

  /* ---------- The finale ---------- */
  var REVEAL = ['fCount', 'fEvery', 'fLine1', 'fEyebrow', 'fLine2', 'fLine3', 'fSig', 'fActions', 'fShout'];
  function show(id) { $(id).classList.add('show'); }
  function hide(id) { $(id).classList.remove('show'); }

  function setText(o) {
    var n = o.total, t = o.text || {};
    $('fCount').textContent = n === 1 ? 'One change.' : n > 1 ? n + ' changes.' : 'Every change.';
    $('fEvery').textContent = n === 1 ? 'Done.' : n > 1 ? 'Every single one.' : 'Done.';
    $('fLine1').textContent = t.line1 || '';
    $('fLine2').textContent = t.line2 || '';
    $('fLine3').textContent = t.line3 || '';
    $('fName').textContent = o.name;
    $('fSig').textContent = t.from ? '— ' + t.from : '';
    $('fSig').hidden = !t.from;
    // A shout that ends in a run of one letter keeps two of them; the rest stream away.
    var raw = String(t.shout || '').trim(), m = raw.match(/(.)\1{2,}$/i), sh = $('fShout');
    var base = m ? raw.slice(0, raw.length - m[0].length + 2) : raw;
    sh.textContent = '';
    if (base) {
      sh.appendChild(document.createTextNode(base.slice(0, -1)));
      var tail = document.createElement('span'); tail.id = 'fTail'; tail.textContent = base.slice(-1); sh.appendChild(tail);
    }
    return m ? m[1].toUpperCase() : '';
  }

  function layout() {
    var ov = $('finale'), ink = $('fName'), name = ink.parentNode;
    var r = Math.min(W * 0.4, H * 0.215, 250);
    name.style.fontSize = '100px';
    var w100 = ink.getBoundingClientRect().width || 240;
    name.style.fontSize = clamp(100 * 1.46 * r / w100, 36, 240).toFixed(1) + 'px';
    var cy = Math.max(r + 66, (H - (2 * r + 36 + 210)) / 2 + r);
    ov.style.setProperty('--name-y', cy + 'px');
    ov.style.setProperty('--low-top', Math.round(cy + r + 36) + 'px');
    var rect = ink.getBoundingClientRect();
    F.cx = rect.left + rect.width / 2; F.cy = rect.top + rect.height / 2; F.r = r; F.rect = rect;
    // Lace rosettes sit on their own layers so the graphics chip turns them; nothing is redrawn per frame.
    var host = $('fLaces'); host.textContent = '';
    F.laces = [[0.8, 12, '255,200,87', 48, 0.5, 8.2], [1.78, 18, '255,150,180', -90, 0.38, 8.8], [2.75, 24, '255,200,87', 150, 0.24, 9.4]].map(function (c) {
      var R = r * c[0], d = document.createElement('div');
      d.className = 'f-lace' + (c[3] < 0 ? ' rev' : '');
      d.style.left = F.cx + 'px'; d.style.top = F.cy + 'px'; d.style.width = d.style.height = (R * 2 + 6) + 'px';
      d.style.setProperty('--al', c[4]); d.style.setProperty('--dur', Math.abs(c[3]) + 's');
      d.appendChild(makeLace(R, c[1], c[2])); host.appendChild(d);
      var on = F.T >= c[5]; if (on) d.classList.add('show');
      return { el: d, t0: c[5], on: on };
    });
    var nb = F.blooms.length, fs = Math.min(clamp(r * 0.24, 22, 50), TAU * r / nb * 0.95);
    F.blooms.forEach(function (b, i) {
      b.th = -Math.PI / 2 + i * TAU / nb; b.size = fs * (0.88 + 0.24 * ((i * 7) % 5) / 4);
      b.a = Math.abs(Math.atan2(Math.sin(b.th - Math.PI / 2), Math.cos(b.th - Math.PI / 2)));
      b.x = F.cx + Math.cos(b.th) * r; b.y = F.cy + Math.sin(b.th) * r;
    });
    for (var i = 0; i < flies.length; i++) { var bl = F.blooms[flies[i].idx % nb]; flies[i].px = bl.x; flies[i].py = bl.y - bl.size * 0.2; flies[i].orad = r * (1.12 + (flies[i].seed % 40) / 100); }
  }

  function play(o) {
    stop(true);
    sprites();
    var ov = $('finale'), glyph = setText(o), ink = $('fName');
    REVEAL.forEach(hide);
    $('sc1').classList.remove('gone');
    $('fSkip').hidden = false;
    $('fDawn').style.opacity = 0;
    ink.style.clipPath = calm ? 'none' : 'inset(-30% 100% -30% -5%)';
    ink.style.webkitClipPath = ink.style.clipPath;
    ink.style.opacity = calm ? 0 : 1;
    ov.hidden = false;
    document.documentElement.classList.add('locked');
    void ov.offsetWidth; ov.classList.add('on');
    try { ov.focus({ preventScroll: true }); } catch (e) {}

    var n = clamp(o.total || 6, 1, 40), blooms = [], designs = o.designs && o.designs.length ? o.designs : [0, 1, 2, 3, 4];
    for (var i = 0; i < n; i++) blooms.push({ sprite: i % 4, t0: null, sway: rnd(0, TAU) });
    var leaves = [];
    for (i = 0; i < 26; i++) leaves.push({ a: (i + 0.5) / 26 * Math.PI, dir: i % 2 ? 1 : -1, side: (i % 4 < 2) ? 1 : -1, len: rnd(0.8, 1.25) });
    var stars = [];
    for (i = 0; i < 80; i++) stars.push({ x: Math.random(), y: Math.random() * 0.75, r: rnd(0.5, 1.5), tw: rnd(0.6, 2.4), ph: rnd(0, TAU) });
    F = { T: 0, cues: [], ci: 0, o: o, n: n, designs: designs, glyph: glyph, blooms: blooms, leaves: leaves, stars: stars, laces: [],
      wreathT: null, write: null, dawnT: null, cx: W / 2, cy: H / 3, r: 120, rect: null,
      em: { fire: 10, fireA: 0, storm: 0, stormA: 0, fall: 0, fallA: 0, glyph: 0, glyphA: 0 } };
    layout();
    cues();
    kick();
  }

  function cues() {
    function at(t, fn) { F.cues.push({ t: t, fn: fn }); }
    var o = F.o, bar = o.bar, r, i;

    // 0-2s  Lift-off: the bar's light pours off and flows around the screen.
    if (!calm && bar) {
      at(0.05, function () {
        for (var k = 0; k < 26; k++) glitter(bar.left + bar.width * k / 25, bar.top + bar.height / 2, 2, 120);
        addRibbon({ on: 'fx', c1: ROSE, c2: GOLD, width: 20, dur: 3.6, max: 110, spark: true,
          path: [[bar.left, bar.top + bar.height / 2], [bar.left + bar.width, bar.top + bar.height / 2], [W * 0.95, H * 0.3], [W * 0.62, H * 0.74],
            [W * 0.08, H * 0.66], [W * 0.14, H * 0.22], [W * 0.7, H * 0.17], [W * 1.25, H * 0.06]] });
      });
    }
    // 2-6.4s  The count.
    at(2.0, function () { show('fCount'); ribbon(0.28, GOLD, ROSE); });
    at(2.7, function () { ribbon(0.66, LILAC, ROSE); });
    at(2.9, function () { show('fEvery'); });
    at(4.0, function () { show('fLine1'); ribbon(0.48, CREAM, GOLD); });
    at(6.4, function () { $('sc1').classList.add('gone'); });

    // 6.9-12s  Her name, the flock, the lace.
    at(6.7, function () { layout(); show('fEyebrow'); });
    at(6.9, function () {
      if (calm) { $('fName').style.opacity = 1; return; }
      F.write = { t0: F.T, dur: 2.6 };
      ribbon(0.2, GOLD, CREAM);
    });
    at(7.5, function () {
      if (calm) return;
      r = F.r;
      addFlock({ n: 44, size: W < 600 ? 10 : 14, spread: r * 0.5, lag: 0.08, dur: 6.2, on: 'bg', glow: true, color: 'rgb(255,232,196)',
        path: [[-0.15 * W, 0.86 * H], [0.22 * W, 0.6 * H], [F.cx - r * 1.5, F.cy + r * 0.3], [F.cx - r * 0.7, F.cy - r * 1.3], [F.cx + r * 0.9, F.cy - r * 1.2],
          [F.cx + r * 1.45, F.cy + r * 0.2], [F.cx + r * 0.4, F.cy + r * 1.35], [F.cx - r * 1.2, F.cy + r * 0.9], [F.cx - r * 1.3, F.cy - r * 0.7],
          [0.5 * W, 0.06 * H], [1.2 * W, -0.12 * H]] });
    });
    [[0.2, 0.16], [0.82, 0.12], [0.5, 0.08], [0.12, 0.3]].forEach(function (s, k) { at(8.4 + k * 0.85, function () { rocket(s[0], s[1]); }); });

    // 12-19s  The garden: wreath, one bloom per change, her butterflies, two gliders.
    at(12.0, function () { F.wreathT = F.T; });
    for (i = 0; i < F.n; i++) (function (i) {
      at(12.3 + i * Math.min(0.28, 3.4 / F.n), function () {
        var bl = F.blooms[i];
        if (calm) { var s = addFly({ x: bl.x, y: bl.y, mode: 'perch', design: F.designs[i % F.designs.length], span: flySpan(), idx: i }); s.px = bl.x; s.py = bl.y - bl.size * 0.2; s.x = s.px; s.y = s.py; s.alpha = 1; return; }
        var b = addFly({ x: rnd(0.1, 0.9) * W, y: H + 40, mode: 'orbit', design: F.designs[i % F.designs.length], span: flySpan(), speed: rnd(170, 220),
          orad: F.r * rnd(1.12, 1.5), idx: i });
        b.px = bl.x; b.py = bl.y - bl.size * 0.2;
      });
    })(i);
    at(12.6, function () { show('fLine2'); });
    at(13.2, function () {
      if (calm) return;
      r = F.r;
      var P = [[1.2 * W, 0.7 * H], [0.8 * W, 0.52 * H], [F.cx + r * 0.3, F.cy + r * 0.25], [F.cx - r * 0.9, F.cy - r * 0.5], [0.08 * W, 0.12 * H], [-0.25 * W, 0.0 * H]];
      gliders.push({ P: P, s: 0, dur: 6.4, size: W < 600 ? 74 : 108, ph: 0 });
      gliders.push({ P: P.map(function (p) { return [p[0] + 70, p[1] + 64]; }), s: -0.07, dur: 6.4, size: W < 600 ? 58 : 86, ph: 1.4 });
    });
    at(15.4, function () { show('fLine3'); });

    // 19-25s  Crescendo: fireworks, petal storm, dawn, and the shout.
    at(18.6, function () { hide('fLine2'); hide('fLine3'); });
    at(19.2, function () {
      show('fShout'); F.dawnT = F.T;
      if (calm) return;
      F.em.storm = 42; F.em.glyph = F.glyph ? 7 : 0;
      for (var k = 0; k < flies.length; k++) {
        var b = flies[k], dx = b.x - F.cx, dy = b.y - F.cy, d = Math.hypot(dx, dy) || 1;
        b.vx += dx / d * 620; b.vy += dy / d * 620; b.mode = 'roam'; b.landed = false; b.tT = 0; b.speed = rnd(210, 270);
      }
    });
    [[0.5, 0.12], [0.2, 0.2], [0.8, 0.2], [0.35, 0.08], [0.65, 0.08], [0.5, 0.26]].forEach(function (s, k) { at(19.2 + k * 0.13, function () { rocket(s[0], s[1]); }); });
    [[0.25, 0.16], [0.75, 0.14], [0.5, 0.1], [0.12, 0.26], [0.88, 0.24]].forEach(function (s, k) { at(21.4 + k * 0.4, function () { rocket(s[0], s[1]); }); });
    at(23.4, function () { F.em.storm = 0; });
    at(24.2, function () {
      F.em.glyph = 0;
      var sh = $('fShout').getBoundingClientRect();
      if (!calm && F.glyph && sh.width) for (var k = 0; k < 34; k++) letter(F.glyph, rnd(sh.left, sh.right), rnd(sh.top, sh.bottom), tailSize());
      hide('fShout');
    });

    // 25-28s  Settle into a card that stays alive.
    at(25.0, function () {
      show('fLine2'); show('fLine3'); F.em.fall = 2.2; F.em.fire = 5;
      for (var k = 0; k < flies.length; k++) flies[k].mode = 'perch';
    });
    at(26.2, function () { show('fSig'); });
    at(27.4, function () { show('fActions'); $('fSkip').hidden = true; });
    at(28.2, function () { try { $('fClose').focus({ preventScroll: true }); } catch (e) {} });
    F.cues.sort(function (a, b) { return a.t - b.t; });
  }
  function flySpan() { return clamp(F.r * 0.32, 34, 62) * rnd(0.85, 1.15); }
  function tailSize() { var t = $('fTail'); return t ? t.getBoundingClientRect().height * 0.8 || 48 : 48; }
  function ribbon(yf, c1, c2) {
    if (calm) return;
    addRibbon({ on: 'bg', x: -40, y: H * yf, c1: c1, c2: c2, speed: rnd(360, 460), width: rnd(14, 22), bias: rnd(-0.12, 0.12), max: 95 });
  }

  function finaleFrame(dt) {
    var i, e = F.em;
    F.T += dt;
    while (F.ci < F.cues.length && F.cues[F.ci].t <= F.T) F.cues[F.ci++].fn();
    if (!F) return;

    if (!calm) {
      e.fireA += e.fire * Q * dt; while (e.fireA >= 1) { firefly(); e.fireA--; }
      e.stormA += e.storm * Q * dt; while (e.stormA >= 1) { petal(false); e.stormA--; }
      e.fallA += e.fall * Q * dt; while (e.fallA >= 1) { petal(true); e.fallA--; }
      if (e.glyph) {
        e.glyphA += e.glyph * dt;
        var t = $('fTail');
        while (e.glyphA >= 1) { e.glyphA--; if (t) { var tr = t.getBoundingClientRect(); letter(F.glyph, tr.right - tr.width * 0.3, tr.top + tr.height * 0.5, tailSize()); } }
      }
    }

    // The pen that writes her name.
    if (F.write) {
      var p = inOut((F.T - F.write.t0) / F.write.dur), ink = $('fName'), rc = F.rect;
      ink.style.clipPath = ink.style.webkitClipPath = 'inset(-30% ' + ((1 - p) * 105 - 5).toFixed(2) + '% -30% -5%)';
      if (p < 1 && rc) {
        var px = rc.left + rc.width * p, py = rc.top + rc.height * (0.56 + 0.16 * Math.sin(p * 21));
        glitter(px, py, 2, 60);
        fx.save(); fx.globalCompositeOperation = 'lighter'; fx.fillStyle = '#FFE9B0';
        fx.globalAlpha = 0.25; fx.beginPath(); fx.arc(px, py, 16, 0, TAU); fx.fill();
        fx.globalAlpha = 1; fx.beginPath(); fx.arc(px, py, 3.2, 0, TAU); fx.fill(); fx.restore();
      } else if (p >= 1) F.write = null;
    }

    var dawn = F.dawnT == null ? 0 : inOut((F.T - F.dawnT) / 5.5);
    if (F.dawnT != null) $('fDawn').style.opacity = dawn.toFixed(3);

    // Background layer: stars, lace, ribbons, the flock, the gliders, the wreath.
    bg.clearRect(0, 0, W, H);
    var sa = Math.min(1, F.T / 2.5) * (1 - dawn * 0.85);
    bg.fillStyle = '#FFF4E0';
    for (i = 0; i < F.stars.length; i++) {
      var st = F.stars[i];
      bg.globalAlpha = sa * (0.35 + 0.65 * Math.abs(Math.sin(clock * st.tw + st.ph)));
      bg.beginPath(); bg.arc(st.x * W, st.y * H, st.r, 0, TAU); bg.fill();
    }
    bg.globalAlpha = 1;
    for (i = 0; i < F.laces.length; i++) { var L = F.laces[i]; if (!L.on && F.T >= L.t0) { L.on = true; L.el.classList.add('show'); } }
    for (i = 0; i < ribbons.length; i++) if (ribbons[i].on === 'bg') drawRibbon(bg, ribbons[i]);
    for (i = 0; i < flocks.length; i++) if (flocks[i].on === 'bg') drawFlock(bg, flocks[i]);
    for (i = 0; i < gliders.length; i++) if (gliders[i].s > 0) drawGlider(bg, gliders[i]);
    drawWreath();
  }

  function drawWreath() {
    if (F.wreathT == null) return;
    var g = calm ? 1 : inOut((F.T - F.wreathT) / 3.4), span = Math.PI * g, r = F.r, i, a, th, rr, lf = sprites().leaf;
    bg.save(); bg.lineCap = 'round';
    for (var strand = 0; strand < 2; strand++) {
      for (var dir = -1; dir <= 1; dir += 2) {
        bg.beginPath();
        for (a = 0; a <= span; a += 0.035) {
          th = Math.PI / 2 + dir * a; rr = r + (strand ? -1 : 1) * 4.5 * Math.sin(a * 9);
          if (a === 0) bg.moveTo(F.cx + Math.cos(th) * rr, F.cy + Math.sin(th) * rr); else bg.lineTo(F.cx + Math.cos(th) * rr, F.cy + Math.sin(th) * rr);
        }
        bg.strokeStyle = strand ? 'rgba(155,221,180,0.9)' : 'rgba(79,160,125,0.95)'; bg.lineWidth = strand ? 1.5 : 2.4; bg.stroke();
      }
    }
    var ls = clamp(r * 0.2, 18, 38);
    for (i = 0; i < F.leaves.length; i++) {
      var l = F.leaves[i]; if (l.a > span) continue;
      var sc = outBack((span - l.a) / 0.4) * l.len;
      th = Math.PI / 2 + l.dir * l.a;
      bg.save(); bg.translate(F.cx + Math.cos(th) * r, F.cy + Math.sin(th) * r);
      bg.rotate(th + l.dir * Math.PI / 2 - l.side * l.dir * 0.9 + Math.sin(clock * 0.9 + i) * 0.06);
      bg.drawImage(lf.img, 0, -ls * 0.35 * sc, ls * sc, ls * 0.7 * sc); bg.restore();
    }
    for (i = 0; i < F.blooms.length; i++) {
      var b = F.blooms[i];
      if (b.t0 == null) { if (b.a <= span + 0.001) { b.t0 = F.T; if (!calm) glitter(b.x, b.y, 7, 90); } else continue; }
      var bs = (calm ? 1 : outBack((F.T - b.t0) / 0.75)) * b.size;
      bg.save(); bg.translate(b.x, b.y); bg.rotate(Math.sin(clock * 0.8 + b.sway) * 0.14 + b.sway);
      bg.drawImage(sprites().flowers[b.sprite], -bs / 2, -bs / 2, bs, bs); bg.restore();
    }
    bg.restore();
  }

  function stop(silent) {
    if (!F) return;
    var o = F.o;
    F = null;
    parts.length = 0; flies.length = 0; flocks.length = 0; ribbons.length = 0; gliders.length = 0;
    fx.clearRect(0, 0, W, H);
    var ov = $('finale');
    $('fLaces').textContent = '';
    ov.classList.remove('on');
    document.documentElement.classList.remove('locked');
    if (silent) { ov.hidden = true; return; }
    setTimeout(function () { if (!F) ov.hidden = true; }, calm ? 0 : 1100);
    if (o && o.onClose) o.onClose();
  }
  $('fClose').addEventListener('click', function () { stop(); });
  $('fSkip').addEventListener('click', function () { stop(); });
  $('fReplay').addEventListener('click', function () { if (F) play(F.o); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && F) stop(); });
  try { if (document.fonts && document.fonts.load) { document.fonts.load('100px Sacramento'); document.fonts.load('800 40px "Bricolage Grotesque"'); } } catch (e) {}

  window.SalFX = {
    confetti: confetti,
    flyby: flyby,
    icon: icon,
    paintButterfly: paintButterfly,
    release: function (x, y, design) { if (!calm) addFly({ x: x, y: y, mode: 'leave', design: design, span: 40, speed: 190 }); },
    play: play,
    stop: stop,
    playing: function () { return !!F; },
    _seek: function (t) { if (F) F.T = t; }
  };
})();
