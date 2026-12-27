/* Draws the 2.5D world: an orthographic canvas with a hand-made perspective.
   Everything at distance z is scaled by D / (D + z) around the horizon. */
(function () {
'use strict';
const { lerp, clamp, Rng } = DD, PPU = 256, MENU_Z = 1.5;
const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const rgb = (a, b, t) => { const A = hex(a), B = hex(b); return `rgb(${A.map((v, i) => Math.round(v + (B[i] - v) * t)).join()})`; };

DD.Renderer = function (canvas, art, cfg) {
  const c = canvas.getContext('2d'), R = this, D = cfg.cameraDistance;
  let W = 0, H = 0, U = 0, dpr = 1, horizon = 0, ground = 0, bend = 0, camX = 0, camY = 0, shake = 0, scroll = 0;
  let fogAmt = 0, chaseAmt = 0, cartX = 0, cartAmt = 0, stars = [];
  let under = null, veil = 0, veilColor = '', dive = 0;             // under: the mine you are in, if any
  let rideAmt = 0, windT = 0, windDir = 0, props = [], propZ = 0, rng = Rng(5), parts = [], motes = [], last = { area: 0, prev: 0, t: 1 }, hero = {}, reduced = false;
  R.setReduced = v => { reduced = v; };
  R.resize = () => {
    dpr = Math.min(window.devicePixelRatio || 1, 2); W = canvas.clientWidth; H = canvas.clientHeight;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    U = Math.min(W / 3.75, H * 0.172); horizon = H * 0.37; ground = H * 0.81;
  };
  const S = z => D / (D + z);
  const PX = (x, z, s) => W / 2 + ((x - camX) * U + bend * z * z * 0.0042 * U) * s;
  const PY = (y, s) => horizon + (ground - horizon) * s - y * U * s + camY * s;
  const K = cfg.course, MINE = cfg.areas.length, NEAR = -3.4, places = [...cfg.areas, K.area];       // the mine is one more place after the last area
  const placeAt = z => under && z < under.z1 ? MINE : Math.floor(Math.max(0, z) / cfg.areaLength) % cfg.areas.length;
  R.project = (x, y, z) => { const s = S(z); return [PX(x, z, s), PY(y, s), s]; };

  R.reset = (dist, seed) => {
    rng = Rng(seed || 5); props = []; parts = []; wake = []; path = []; propZ = dist - 2; motes = [];
    const a = Math.floor(dist / cfg.areaLength) % cfg.areas.length; last = { area: a, prev: a, t: 1 };
    hero = { squash: 0, react: null, reactT: 0, stars: 0, lean: 0 }; fogAmt = chaseAmt = cartAmt = cartX = 0; under = null; veil = dive = rideAmt = windT = 0;
    stars = Array.from({ length: 34 }, () => [rng.next(), rng.next(), rng.range(0.8, 2.2), rng.next() * 6.28]);
    for (let i = 0; i < 15; i++) motes.push({ x: rng.next(), y: rng.next() * 0.8, s: rng.range(0.4, 1.1), p: rng.next() * 6.28 });
  };

  // ----- scenery -----
  function pick(list) { let n = rng.next() * list.reduce((a, p) => a + p.weight, 0); for (const p of list) if ((n -= p.weight) <= 0) return p; return list[0]; }
  function scenery(dist) {
    while (propZ < dist + cfg.viewDistance) {
      const area = places[placeAt(propZ)], below = area === K.area, into = propZ % cfg.areaLength;
      if (below && propZ % 52 < 2 && !(under.z1 - propZ < 14)) props.push({ s: 'mine_frame', x: 0, z: propZ, k: 0.98, gate: true });
      if (!below && propZ > 10 && into < 1.6 && !props.some(p => p.gate && Math.abs(p.z - propZ) < 9)) props.push({ s: 'gate', x: 0, z: propZ - into, k: 1.0, gate: true });
      for (const side of [-1, 1]) {
        const wet = side < 0 && area.waterTo > 0, past = wet ? area.waterTo + 0.35 - 2.3 : 0;      // left-hand scenery moves to the far bank
        const p = pick(area.props); props.push({ s: p.sprite, x: side * (past + rng.range(p.minX, p.maxX)), z: propZ + rng.range(0, 1), k: p.scale, flip: p.sprite.includes('lantern') || p.sprite === 'mine_lamp' ? side > 0 : rng.chance(0.3) && !p.sprite.includes('sign') });
        const q = pick(area.props.filter(e => e.maxX >= 5)); if (rng.chance(0.75)) props.push({ s: q.sprite, x: side * (past + q.maxX + rng.range(1, 15)), z: propZ + rng.range(0, 1), k: q.scale });
        if (rng.chance(0.75)) props.push({ s: area.id + (rng.chance(0.75) ? '_tuft' : '_pebble'), x: side * (wet ? area.waterTo + rng.range(0.1, 3) : rng.range(1.85, 6)), z: propZ + rng.range(0, 1.9), k: rng.range(0.5, 0.95), flip: rng.chance(0.5) });
        if (wet && into > 3 && into < cfg.areaLength - 5) {
          if (rng.chance(0.3)) props.push({ s: area.id + '_lily', x: -rng.range(area.waterFrom + 0.6, area.waterTo - 0.5), z: propZ + rng.range(0, 1.9), k: rng.range(0.7, 1), flat: true });
          if (rng.chance(0.3)) props.push({ s: area.id + '_rocks' + (rng.chance(0.5) ? '_b' : ''), x: -(area.waterTo + rng.range(-0.1, 0.2)), z: propZ + rng.range(0, 1.9), k: rng.range(0.5, 0.8), flat: true });
          if (rng.chance(0.4)) props.push({ s: area.id + '_pebble', x: -(area.waterFrom + rng.range(-0.15, 0.1)), z: propZ + rng.range(0, 1.9), k: rng.range(0.5, 0.8), flat: true });
        }
      }
      if (!below && rng.chance(0.075)) props.push({ s: 'npc_' + ['snail', 'toad', 'radish'][rng.int(3)], npc: true, x: (rng.chance(0.5) || area.waterTo > 0 ? 1 : -1) * rng.range(2.3, 2.7), z: propZ + 0.5, k: 1.05, p: rng.next() * 6 });
      propZ += 2;
    }
    if (props.length && props[0].z < dist - 4) props = props.filter(p => p.z > dist - 4);
  }

  // ----- drawing helpers -----
  function spr(name, x, y, w, o = {}) {                          // anchored bottom-centre unless o.mid
    const im = art[name]; if (!im) return;
    const h = w * im.height / im.width;
    if (x + w < -20 || x - w > W + 20) return;
    c.globalAlpha = o.a === undefined ? 1 : clamp(o.a, 0, 1);
    if (o.flip || o.rot || o.sy) {
      c.save(); c.translate(x, y); if (o.rot) c.rotate(o.rot); c.scale(o.flip ? -1 : 1, 1); if (o.sy) c.scale(2 - o.sy, o.sy);
      c.drawImage(im, -w / 2, o.mid ? -h / 2 : -h, w, h); c.restore();
    } else c.drawImage(im, x - w / 2, o.mid ? y - h / 2 : y - h, w, h);
    c.globalAlpha = 1;
  }
  function at(name, x, y, z, k, o = {}) { const s = S(z); spr(name, PX(x, z, s), PY(y, s), art[name].width / PPU * U * k * s, o); }
  /* The hero with whatever is being worn. Clothes are separate layers placed in the hero's own 300 x 320 space; meta.json says how far
     each pose moves them. Rolled up in a ball (or any pose without an entry) shows no clothes. */
  let look = {}; const M = DD.meta, own = DD.heroFit || { fit: {}, poses: M.poses };       // heroFit: measurements of a hero other than Koro
  R.setLook = v => { look = v || {}; wake = []; path = []; };
  function figure(g2, name, X, Y, u, o = {}, worn = look) {
    const im = art[name], pose = own.poses[name]; if (!im) return;
    g2.save(); g2.globalAlpha = o.a === undefined ? 1 : clamp(o.a, 0, 1); g2.translate(X, Y); if (o.rot) g2.rotate(o.rot); const sy = o.sy || 1; g2.scale(2 - sy, sy);
    const put = item => {
      const L = item && pose && M.layers[item.slot], pic = L && art[`${item.id}_${pose[0]}`]; if (!pic) return;
      const [fx, fy, fk] = (own.fit[item.id] || own.fit[item.slot] || {})[pose[0]] || [0, 0, 1];
      const k = L.scale * fk, cx = L.x + L.w / 2 - 150 + pose[1] + L.nudge[0] + fx, by = L.y + L.h - 320 + pose[2] + L.nudge[1] + fy;
      g2.drawImage(pic, (cx - L.w / 2 * k) * u, (by - L.h * k) * u, L.w * k * u, L.h * k * u);
    };
    const under = worn.outfit && worn.outfit.under && pose && pose[0] === 'f';
    if (under) put(worn.outfit);
    g2.drawImage(im, -im.width / 2 * u, -im.height * u, im.width * u, im.height * u);
    if (!under) put(worn.outfit); put(worn.hat); g2.restore(); g2.globalAlpha = 1;
  }
  function heroAt(name, x, y, z, k, o) { const s = S(z); figure(c, name, PX(x, z, s), PY(y, s), U * k * s / PPU, o); }
  const fit = (canvas, w, h) => { const q = Math.min(window.devicePixelRatio || 1, 2); canvas.width = w * q; canvas.height = h * q; const g2 = canvas.getContext('2d'); g2.scale(q, q); return g2; };
  R.portrait = (canvas, name) => { const w = canvas.clientWidth || 148, h = canvas.clientHeight || 158, g2 = fit(canvas, w, h), u = Math.min(w / 360, h / 372); figure(g2, name, w / 2, h - 2, u); };
  R.thumb = (canvas, item) => {                                    // one piece on its own, for the wardrobe and the capsules
    const w = canvas.clientWidth || 84, h = canvas.clientHeight || 84, g2 = fit(canvas, w, h);
    const pic = (im, x, y, s, r = 0) => { const k = s / Math.max(im.width, im.height); g2.save(); g2.translate(x, y); g2.rotate(r); g2.drawImage(im, -im.width * k / 2, -im.height * k / 2, im.width * k, im.height * k); g2.restore(); };
    if (item.slot !== 'trail') return pic(art[item.id + (item.slot === 'hat' || item.under ? '_f' : '_b')], w / 2, h / 2, Math.max(w, h) * (item.slot === 'hat' ? 1.12 : 1.3));
    const fx = item.fx;
    if (fx.ribbon) { const n = fx.ribbon.length, t = h * 0.5 / n; g2.lineCap = 'round'; g2.lineWidth = t + 0.6; fx.ribbon.forEach((col, i) => { g2.strokeStyle = col; g2.beginPath(); g2.moveTo(w * 0.1, h * 0.72 - i * t + t); g2.quadraticCurveTo(w * 0.5, h * 0.3 - i * t + t, w * 0.9, h * 0.62 - i * t + t); g2.stroke(); }); }
    [[0.34, 0.62, 0.46, -0.3], [0.7, 0.4, 0.38, 0.4], [0.28, 0.24, 0.28, 0.2]].forEach(([x, y, s, r], i) => pic(art[fx.sprites[i % fx.sprites.length]], w * x, h * y, w * s * (fx.ribbon ? 0.75 : 1), fx.spin ? r : 0));
  };

  // ----- running trails: small bits kicked up behind the heels, and a narrow ribbon along the path just run. M.trails scales them all -----
  const TR = Object.assign({ size: 1, spread: 1, lift: 1, life: 1, drift: 1, ribbon: 1, length: 1 }, M.trails), TAIL = 3.2 * TR.length;
  let wake = [], path = [], wakeT = 0, ribbonD = 0;
  function trail(dt, x, y, z0, speed, on) {
    const fx = look.trail && look.trail.fx; ribbonD += speed * dt;
    if (fx && fx.ribbon) { path.unshift([x, y, ribbonD, on]); while (path.length && ribbonD - path[path.length - 1][2] > TAIL) path.pop(); } else path.length = 0;
    if (fx && on && (wakeT -= dt) <= 0) {
      wakeT = fx.every * (reduced ? 2.5 : 1) * clamp(19 / Math.max(speed, 12), 0.7, 1.4);
      if (wake.length < 46) wake.push({ name: fx.sprites[Math.floor(Math.random() * fx.sprites.length)], x: x + (Math.random() - 0.5) * fx.spread * TR.spread, y: y + 0.05 + Math.random() * 0.4 * TR.lift, z: z0 - 0.08, vx: (Math.random() - 0.5) * fx.spread * 1.8 * TR.spread, vy: Math.random() * fx.up * TR.lift, g: fx.fall * TR.lift, vz: -(1.1 + Math.random() * 1.5) * TR.drift, life: 0, ttl: fx.ttl * (0.75 + Math.random() * 0.5) * TR.life, k: fx.size * (0.75 + Math.random() * 0.5) * TR.size, rot: fx.spin ? Math.random() * 6 : 0, spin: (Math.random() - 0.5) * 2 * fx.spin, tw: fx.twinkle });
    }
    wake = wake.filter(p => (p.life += dt) < p.ttl); for (const p of wake) { p.x += p.vx * dt; p.y = Math.max(0.05, p.y + p.vy * dt); p.vy -= p.g * dt; p.z += p.vz * dt; p.rot += p.spin * dt; }
  }
  function ribbon(z0) {
    const fx = look.trail && look.trail.fx; if (!fx || !fx.ribbon || path.length < 2) return;
    const n = fx.ribbon.length, w = 0.84 * TR.ribbon / n;
    for (let i = 0; i < path.length - 1; i++) {
      const [xa, ya, da, on] = path[i], [xb, yb, db] = path[i + 1], za = z0 - (ribbonD - da), zb = z0 - (ribbonD - db); if (!on || zb < -2.9) continue;
      const a = S(za), b = S(zb); c.globalAlpha = 0.8 * clamp(1 - (ribbonD - db) / TAIL, 0, 1);
      for (let k = 0; k < n; k++) { const l = (k - n / 2) * w, r = l + w + 0.006; c.fillStyle = fx.ribbon[k]; c.beginPath(); c.moveTo(PX(xa + l, za, a), PY(ya + 0.02, a)); c.lineTo(PX(xa + r, za, a), PY(ya + 0.02, a)); c.lineTo(PX(xb + r, zb, b), PY(yb + 0.02, b) + 0.7); c.lineTo(PX(xb + l, zb, b), PY(yb + 0.02, b) + 0.7); c.fill(); }
    }
    c.globalAlpha = 1;
  }
  function drawWake() { for (const p of wake) { const z = Math.max(-2.2, p.z), s = S(z), q = p.life / p.ttl; spr(p.name, PX(p.x, z, s), PY(p.y, s), U * p.k * s, { mid: true, rot: p.rot, a: Math.min(1, q * 8, (1 - q) * 2.4) * (p.tw ? 0.55 + 0.45 * Math.sin(p.life * 16 + p.k * 40) : 1) }); } }
  function shadow(x, y, z, w, floor = 0) { const s = S(z); spr('shadow', PX(x, z, s), PY(floor, s), U * w * s, { mid: true, a: 0.75 / (1 + y * 0.8) }); }       // y: height above the floor
  function strip(name, base, h, off, a) {
    const im = art[name], w = im.width * h / im.height; let x = -(((off % w) + w) % w);
    c.globalAlpha = a; for (; x < W; x += w - 0.5) c.drawImage(im, x, base - h, w, h); c.globalAlpha = 1;
  }
  function quad(x0, x1, z0, z1, fill) {
    const a = S(z0), b = S(z1); c.fillStyle = fill; c.beginPath();
    c.moveTo(PX(x0, z0, a), PY(0, a) + 0.6); c.lineTo(PX(x1, z0, a), PY(0, a) + 0.6); c.lineTo(PX(x1, z1, b), PY(0, b)); c.lineTo(PX(x0, z1, b), PY(0, b)); c.fill();
  }

  function backdrop(dt, dist) {
    const A = places[last.prev], B = places[last.area], t = last.t;
    const g = c.createLinearGradient(0, 0, 0, horizon + 30); g.addColorStop(0, rgb(A.skyTop, B.skyTop, t)); g.addColorStop(1, rgb(A.skyBottom, B.skyBottom, t));
    c.fillStyle = g; c.fillRect(0, 0, W, H);
    const night = 1 - lerp(A.cloudAlpha, B.cloudAlpha, t);
    if (last.area !== MINE && night > 0.3) { c.fillStyle = '#FFF6D0'; for (const [x, y, r, ph] of stars) { c.globalAlpha = night * (0.45 + 0.4 * Math.sin(R.clock * 1.6 + ph)); c.beginPath(); c.arc(x * W, y * horizon * 0.7, r, 0, 7); c.fill(); } c.globalAlpha = 1; }
    const cw = Math.max(170, W * 0.24);
    for (let i = 0; i < 7; i++) {
      const span = W + cw * 2, x = ((i * 0.37 * span + R.clock * (5 + i % 3 * 3) - scroll * 14 * (1 + i % 2)) % span + span) % span - cw;
      spr('cloud_' + i % 3, x, horizon * (0.34 + (i * 0.618 % 1) * 0.42), cw * (0.6 + (i % 3) * 0.25), { a: lerp(A.cloudAlpha, B.cloudAlpha, t) });
    }
    const fh = H * 0.2, mh = H * 0.118;
    if (t < 1) { strip('far_' + A.id, horizon + H * 0.03, fh, scroll * 60, 1); }
    strip('far_' + B.id, horizon + H * 0.03, fh, scroll * 60, t);
    if (t < 1) { strip('mid_' + A.id, horizon + H * 0.036, mh, scroll * 150, 1); }
    strip('mid_' + B.id, horizon + H * 0.036, mh, scroll * 150, t);
    if (last.area === MINE) { const h = Math.max(H * 0.17, 90); strip('ceil_mine', h * 0.92, h, scroll * 210, 1); }
  }

  function road(dist) {
    const step = 2, hw = cfg.roadHalfWidth, first = Math.floor((dist - 2.9) / step), lastI = Math.floor((dist + cfg.viewDistance) / step);
    for (let i = lastI; i >= first; i--) {
      const z0 = Math.max(-2.95, i * step - dist), z1 = (i + 1) * step - dist; if (z1 <= -2.95) continue;
      const A = under ? K.area : places[placeAt(i * step)], odd = (Math.floor(i / 2) & 1) === 0;
      const y0 = PY(0, S(z0)), y1 = PY(0, S(z1)); c.fillStyle = odd ? A.grassA : A.grassB; c.fillRect(0, y1, W, y0 - y1 + 1);
      if (A.waterTo > 0) brook(A, i, step, z0, z1);
      quad(-hw - 0.13, hw + 0.13, z0, z1, A.edge); quad(-hw, hw, z0, z1, odd ? A.pathA : A.pathB);
      if (A.rail) { if (z0 < 40) for (const x of [-1, 0, 1]) { const m = lerp(z0, z1, 0.3); quad(x - 0.33, x + 0.33, m, m + 0.42, A.sleeper); for (const q of [-0.22, 0.22]) quad(x + q - 0.022, x + q + 0.022, z0, z1, A.rail); } }
      else if (i % 2 === 0 && z0 < 46) for (const x of [-0.5, 0.5]) quad(x - 0.025, x + 0.025, z0, z1, A.lane);
    }
    const A = places[last.prev], B = places[last.area], y0 = PY(0, S(cfg.viewDistance)) - 2, y1 = PY(0, S(16)), [r, gr, b] = hex(rgb2hex(rgb(A.fog, B.fog, last.t)));
    const haze = c.createLinearGradient(0, y0, 0, y1); haze.addColorStop(0, `rgba(${r},${gr},${b},.62)`); haze.addColorStop(1, `rgba(${r},${gr},${b},0)`);
    c.fillStyle = haze; c.fillRect(0, y0, W, y1 - y0);           // distance softens towards the horizon
  }
  /* Raised paths: every 2 m slice is a little box with a top and whichever side faces the camera. Slices are sorted with the sprites. */
  function face(p, fill) { c.fillStyle = fill; c.beginPath(); c.moveTo(p[0], p[1]); c.lineTo(p[2], p[3]); c.lineTo(p[4], p[5]); c.lineTo(p[6], p[7]); c.fill(); }
  function deckSlices(g, dist, list) {
    for (const d of g.decks) {
      const from = Math.max(d.z0, dist + NEAR), to = Math.min(d.z1, dist + cfg.viewDistance), h = z => d.a + (d.b - d.a) * (z - d.z0) / (d.z1 - d.z0);
      for (let z = from; z < to - 0.001;) { const next = Math.min(to, (Math.floor(z / 2 + 0.0001) + 1) * 2); const e0 = z + 0.01, e1 = next - 0.01, bl = [g.heightAt(d.lane - 1, e0), g.heightAt(d.lane - 1, e1)], br = [g.heightAt(d.lane + 1, e0), g.heightAt(d.lane + 1, e1)];
        list.push([next - dist, 6, { d, bl, br, z0: z - dist, z1: next - dist, h0: h(z), h1: h(next), i: Math.floor(z / 2 + 0.0001), first: z === d.z0, end: next === d.z1 }]); z = next; }
    }
  }
  function drawDeck(e) {
    const { d, z0, z1, h0, h1 } = e, col = K.colors[places[d.area].id], a = S(z0), b = S(z1), odd = e.i & 1, ramp = d.a !== d.b;
    const L0 = PX(d.x - 0.5, z0, a), R0 = PX(d.x + 0.5, z0, a), L1 = PX(d.x - 0.5, z1, b), R1 = PX(d.x + 0.5, z1, b), t0 = PY(h0, a), t1 = PY(h1, b), line = Math.max(1, U * 0.034 * a);
    c.globalAlpha = clamp((cfg.viewDistance - z1) / 10, 0, 1); c.lineCap = 'round';
    const wall = (n, f, base, side) => {                           // n, f: screen x of the near and far edge; base: height of the path next door
      if (base[0] >= h0 && base[1] >= h1) return;
      const g0 = PY(Math.min(base[0], h0), a), g1 = PY(Math.min(base[1], h1), b);
      if (!base[0] && !base[1]) { const q = d.x + side * (0.5 + 0.16 * Math.min(1, h0)), v = d.x + side * (0.5 + 0.16 * Math.min(1, h1)); c.globalAlpha *= 0.2; face([n, g0, PX(q, z0, a), g0, PX(v, z1, b), g1, f, g1], '#2B1B3A'); c.globalAlpha = clamp((cfg.viewDistance - z1) / 10, 0, 1); }
      face([n, g0, n, t0, f, t1, f, g1], odd ? col[2] : col[3]);
      c.strokeStyle = col[4]; c.lineWidth = line; if (!(e.i % 2) && h0 > 0.2) { c.beginPath(); c.moveTo(n, g0); c.lineTo(n, t0); c.stroke(); }
      c.globalAlpha *= 0.45; c.lineWidth = line * 0.7; for (const q of [0.36, 0.7]) { c.beginPath(); c.moveTo(n, lerp(t0, g0, q)); c.lineTo(f, lerp(t1, g1, q)); c.stroke(); } c.globalAlpha = clamp((cfg.viewDistance - z1) / 10, 0, 1);
    };
    if (L1 < L0 - 0.3) wall(L0, L1, e.bl, -1); if (R1 > R0 + 0.3) wall(R0, R1, e.br, 1);
    face([L0, t0 + 0.6, R0, t0 + 0.6, R1, t1, L1, t1], ramp ? (odd ? col[0] : '#FFF1CF') : odd ? col[0] : col[1]);
    c.strokeStyle = col[4]; c.lineWidth = line; c.beginPath(); c.moveTo(L0, t0); c.lineTo(L1, t1); c.moveTo(R0, t0); c.lineTo(R1, t1); if (e.first && !ramp || ramp && e.first && h0 === 0) { c.moveTo(L0, t0); c.lineTo(R0, t0); } if (e.end && d.b >= d.a) { c.moveTo(L1, t1); c.lineTo(R1, t1); } c.stroke();
    if (ramp && z0 < 44) {                                         // arrows show which way it goes
      const up = d.b > d.a, m = (z0 + z1) / 2, k = 0.42, zt = up ? m + k : m - k, zb = up ? m - k : m + k, H_ = z => lerp(h0, h1, (z - z0) / (z1 - z0)), pt = (x, z) => { const q = S(z); return [PX(x, z, q), PY(H_(z), q)]; };
      c.strokeStyle = up ? '#3FA9A0' : '#E07B6A'; c.lineWidth = Math.max(1.5, U * 0.085 * a); c.lineJoin = 'round'; c.beginPath(); c.moveTo(...pt(d.x - 0.2, zb)); c.lineTo(...pt(d.x, zt)); c.lineTo(...pt(d.x + 0.2, zb)); c.stroke();
    }
    c.globalAlpha = 1;
  }
  const rgb2hex = v => '#' + v.match(/\d+/g).map(n => (+n).toString(16).padStart(2, '0')).join('');

  /* A winding stream on the left: bank, water, then a few drifting ripples. */
  function brook(A, i, step, z0, z1) {
    const L = cfg.areaLength, wob = (k, p) => Math.sin(k * 0.55 + p) * 0.16, open = k => clamp(Math.min(k * step % L, L - k * step % L) / 14, 0, 1);
    const near = i, far = i + 1, mid = (A.waterFrom + A.waterTo) / 2;
    const edge = (k, x, p) => -lerp(mid, x + wob(k, p), Math.max(0.02, open(k)));
    const band = (grow, fill) => {
      const a = S(z0), b = S(z1); c.fillStyle = fill; c.beginPath();
      c.moveTo(PX(edge(near, A.waterTo + grow, 1), z0, a), PY(0, a) + 0.8); c.lineTo(PX(edge(near, A.waterFrom - grow, 3), z0, a), PY(0, a) + 0.8);
      c.lineTo(PX(edge(far, A.waterFrom - grow, 3), z1, b), PY(0, b)); c.lineTo(PX(edge(far, A.waterTo + grow, 1), z1, b), PY(0, b)); c.fill();
    };
    band(0.16, A.bank); band(0, A.water);
    if (z0 > 40 || open(near) < 0.6) return;
    for (let k = 0; k < 2; k++) {
      const q = (i * 0.618 + k * 0.47 + R.clock * 0.09) % 1, x = -lerp(A.waterFrom + 0.3, A.waterTo - 0.75, (i * 0.381 + k * 0.53) % 1), z = lerp(z0, z1, q), s = S(z);
      c.globalAlpha = Math.sin(q * Math.PI) * 0.85; c.strokeStyle = A.waterLight; c.lineWidth = Math.max(1, U * 0.035 * s); c.lineCap = 'round'; c.beginPath();
      c.moveTo(PX(x - 0.42, z, s), PY(0, s)); c.quadraticCurveTo(PX(x - 0.1, z, s), PY(0.05, s), PX(x + 0.2, z, s), PY(0, s)); c.stroke(); c.globalAlpha = 1;
    }
  }

  // ----- particles (world space) -----
  R.burst = (name, x, y, z, n, o = {}) => {
    for (let i = 0; i < n && parts.length < 160; i++) parts.push({ name, x, y, z, vx: (Math.random() - 0.5) * (o.sx || 3), vy: Math.random() * (o.up || 3) + (o.base || 0.4), vz: o.vz || 0, g: o.g === undefined ? 7 : o.g, life: 0, ttl: (o.ttl || 0.6) * (0.7 + Math.random() * 0.6), k: (o.k || 0.2) * (0.7 + Math.random() * 0.6), rot: Math.random() * 6 });
  };
  R.react = (name, t) => { hero.react = name; hero.reactT = t; };
  R.shake = v => { if (!reduced) shake = Math.max(shake, v); };
  R.squash = v => { hero.squash = v; };
  R.wind = (dir, t) => { windDir = dir; windT = t; };               // streaks across the screen in the direction the gust will push
  R.areaChanged = i => { last = { area: i, prev: last.area, t: 0 }; };
  R.setUnder = (mine, dist) => {                                   // cut to the other world behind a short veil, with the camera sinking or rising
    under = mine; const i = placeAt(dist); last = { area: i, prev: i, t: 1 }; props = []; parts = []; wake = []; path = []; propZ = dist - 2; fogAmt = chaseAmt = cartAmt = 0;
    veil = 1; veilColor = mine ? '20,15,38' : '255,248,224'; dive = reduced ? 0 : mine ? 1 : -1;
  };
  R.clock = 0;

  function drawHero(g, dt) {
    const p = g.p, t = R.clock; hero.reactT -= dt; hero.squash *= Math.exp(-dt * 11);
    let name, o = { sy: 1 - hero.squash }, y = p.y, k = 1; const floor = g.floor;
    hero.lean = lerp(hero.lean, p.laneT < 1 ? (p.lane - 1 - p.x) * 0.24 : 0, 1 - Math.exp(-dt * 16)); o.rot = hero.lean;
    if (g.state !== 'run') {
      const f = p.falling;
      if (g.cause === 'hole' || g.cause === 'water') { name = 'koro_scared_0'; k = Math.max(0.05, 1 - f * 1.1); y = f < 0.25 ? 0.35 * Math.sin(f * 12.6) : -Math.max(0, f - 0.25) * 0.5; o.a = 1 - Math.max(0, f - 0.6) * 2.5; }
      else { name = 'koro_hit_0'; y = p.y + Math.max(0, Math.sin(Math.min(1, f * 2.6) * Math.PI) * 0.6); o.rot = Math.sin(f * 24) * 0.09 * Math.max(0, 1 - f); }
    } else if (p.glide > 0) { name = 'koro_glide_' + (Math.floor(t * 4) & 1); o.rot += Math.sin(t * 3) * 0.07; y += Math.sin(t * 4) * 0.06; }
    else if (p.slideT > 0 && p.y - floor < 0.4) name = 'koro_slide_' + (Math.floor(g.dist * 1.7) & 3);
    else if (p.airT >= 0) name = p.airT < 0.55 ? 'koro_jump_0' : 'koro_fall_0';
    else if (hero.reactT > 0 && hero.react) name = hero.react + '_' + (Math.floor(t * 9) & 1);
    else name = 'koro_run_' + (Math.floor(g.dist * 2.15) & 7);
    rideAmt = lerp(rideAmt, p.ride > 0 && p.glide <= 0 && g.state === 'run' ? 1 : 0, 1 - Math.exp(-dt * 14)); const on = rideAmt > 0.04, low = p.slideT > 0 && p.y - floor < 0.4;
    if (on && !low && p.airT < 0) name = 'koro_run_2';               // standing on Pim's shell rather than running
    trail(dt, p.x, Math.max(0, y), 0, g.speed, g.state === 'run'); ribbon(0);
    shadow(p.x, Math.max(0, y - floor), 0, 0.85 * k, floor);
    const blink = p.invuln > 0 && g.state === 'run' && p.boost <= 0 && Math.floor(t * 14) & 1; if (blink) o.a = 0.45;
    if (p.boost > 0) for (let i = 3; i > 0; i--) at(name, p.x - hero.lean * i * 0.2, y, i * 0.42, k, { a: 0.2 });
    if (p.glide > 0) at('puff_big', p.x + Math.sin(t * 3) * 0.05, y + 0.92, 0.01, 1.15, { rot: Math.sin(t * 3) * 0.09 });
    if (on) {
      const w = p.ride > 0 && p.ride < 2 && Math.floor(t * 9) & 1 ? 0.55 : 1, sy = low ? 0.72 : 1; heroAt(name, p.x, y + (low ? 0.42 : 0.72) * rideAmt + Math.sin(t * 15) * 0.015, 0, k * 0.94, o);
      at('pim_ride_' + (Math.floor(g.dist * 0.9) & 1), p.x, y - (1 - rideAmt) * 0.4, -0.02, 0.8 * (0.6 + 0.4 * rideAmt), { a: w * rideAmt * (o.a === undefined ? 1 : o.a), sy, rot: hero.lean * 0.7 });
    } else heroAt(name, p.x, y, 0, k, o);
    if (p.stomp) { c.strokeStyle = 'rgba(255,255,255,.85)'; c.lineCap = 'round'; c.lineWidth = Math.max(2, U * 0.05); for (const q of [-0.36, 0, 0.36]) { c.beginPath(); c.moveTo(PX(p.x + q, 0, 1), PY(y + 1.25, 1)); c.lineTo(PX(p.x + q, 0, 1), PY(y + 1.85 - Math.abs(q), 1)); c.stroke(); } }
    if (p.shield && g.state === 'run') { const s = PX(p.x, 0, 1); spr('fx_shield', s, PY(y + 0.58, 1), U * 1.5 * (1 + Math.sin(t * 5) * 0.03), { mid: true, a: 0.9 }); }
    if (p.magnet > 0 && g.state === 'run') { c.strokeStyle = 'rgba(247,140,170,.55)'; c.lineWidth = 3; for (let i = 0; i < 2; i++) { const q = (t * 1.1 + i / 2) % 1; c.globalAlpha = q; c.beginPath(); c.ellipse(PX(p.x, 0, 1), PY(floor + 0.05, 1), U * 1.5 * (1 - q), U * 0.45 * (1 - q), 0, 0, 7); c.stroke(); } c.globalAlpha = 1; }
    if (g.state !== 'run' && g.cause !== 'hole' && g.cause !== 'water') for (let i = 0; i < 4; i++) { const q = t * 5 + i * 1.57; spr('fx_spark', PX(p.x, 0, 1) + Math.cos(q) * U * 0.42, PY(y + 1.24, 1) + Math.sin(q) * U * 0.1, U * 0.2, { mid: true }); }
  }

  function drawObstacle(o, dist, speed) {
    if (o.kind === 'ford') return redRail(o, o.z - dist);
    if (o.kind === 'acorn') return drawAcorn(o, o.z - dist, speed);
    if (o.kind === 'mouth') return drawMouth(o, o.z - dist);
    const z = (o.kind === 'roller' || o.kind === 'cart') && o.z > dist ? (o.z - dist) * 1.7 : o.z - dist,      // rollers close in faster, but still arrive exactly on their row
      area = places[o.area].id, h = o.y, a = Math.min((cfg.viewDistance - z) / 10, z < -0.4 ? 1 + (z + 0.4) * 0.9 : 1), t = R.clock;
    if (a <= 0) return;
    if (o.kind === 'rootLow' || o.kind === 'rootHigh') {             // one arm for the whole row: it hovers, then picks a height well before you arrive
      if (o.row.cells.indexOf(o.kind) !== o.lane && o.lane !== 0) return; const low = o.kind === 'rootLow', q = clamp((z / speed - 0.75) / 0.35, 0, 1), up = clamp((38 - z) / 10, 0.05, 1);
      for (const x of [-1, 0, 1]) shadow(x, 0, z, 1.2, 0); const arm = low ? 'ob_root_low' : 'ob_root_high'; return at(art[arm + '_' + area] ? arm + '_' + area : arm, 0, low ? q * 0.55 : 0, z, 1, { a, sy: low ? up : up * (1 - q * 0.22 * (0.6 + 0.4 * Math.sin(t * 9))) });
    }
    if (o.kind === 'spore') {
      const open = o.open ? clamp((R.clock - (o.seen || (o.seen = R.clock))) / 0.28, 0, 1) : 0; shadow(o.x, 0, z, 1.0, 0); at('ob_spore', o.x, 0, z, 1, { a, rot: open ? 0 : Math.sin(t * 13 + o.id) * 0.02 });
      if (open) at('fx_spore', o.x, 0.62 + (1 - open) * 0.3, z - 0.02, 0.4 + open * 0.48 + Math.sin(t * 5 + o.id) * 0.02, { a: a * open * 0.93 }); return;
    }
    if (o.kind === 'crosser') {
      const s = S(z); if (z / speed > 0.35) spr('fx_warning', PX(o.lane - 1, z, s), PY(0, s), U * 1.02 * s * (1 + Math.sin(t * 12) * 0.05), { mid: true, a: Math.min(a, (3 - z / speed) * 1.5) });
      const moving = Math.abs(o.x - (o.lane - 1)) > 0.01; if (Math.abs(o.x) > 9) return; shadow(o.x, 0, z, 1.15, 0); const cr = 'ob_crosser_' + (moving ? Math.floor(t * 12) & 1 : 0); return at(art[cr + '_' + area] ? cr + '_' + area : cr, o.x, moving ? Math.abs(Math.sin(t * 15)) * 0.03 : 0, z, 0.98, { a, rot: moving ? -o.side * 0.05 : 0 });
    }
    if (o.kind === 'hole') return at('ob_hole', o.x, -0.12, z, 1, { a });
    shadow(o.x, 0, z, o.kind === 'thistle' || o.kind === 'roller' ? 0.8 : 1.1, h);
    if (o.kind === 'cart') return at('ob_cart_' + (Math.floor(t * 14 + o.id) & 1), o.x, Math.abs(Math.sin(t * 17 + o.id)) * 0.03, z, 1, { a });
    if (o.kind === 'roller') return at('ob_thistle_' + (Math.floor(t * 16 + o.id) & 3), o.x, Math.abs(Math.sin(t * 9 + o.id)) * 0.09, z, 0.92, { a, flip: o.id & 1 });
    if (o.kind === 'thistle') return at('ob_thistle_' + (Math.floor(t * 12) & 3), o.x, 0, z, 0.86, { a, rot: 0 });
    if (o.kind === 'grumble') { const up = clamp((26 - z) / 7, 0.12, 1), e = up + Math.sin(up * Math.PI) * 0.18; return at('ob_grumble_' + (Math.floor(t * 3) & 1), o.x, 0, z, 1.05, { a, sy: Math.min(1.12, e) }); }
    at(`ob_${o.kind}_${area}`, o.x, h, z, 1, { a });
    if (o.kind === 'crack' && z > 0.5 && z < (o.nth > 1 ? speed * 0.55 : 20)) {      // a bobbing arrow: come down here. In a line, only the next one has it
      const q = S(z), X = PX(o.x, z, q), Y = PY(h + 1.0 + Math.sin(t * 7) * 0.08, q), w = U * 0.2 * q; c.globalAlpha = Math.min(1, (20 - z) / 4); c.lineJoin = c.lineCap = 'round';
      for (const [lw, col] of [[0.17, '#5B3A3E'], [0.09, '#FFD766']]) { c.lineWidth = U * lw * q; c.strokeStyle = col; c.beginPath(); c.moveTo(X - w, Y - w * 0.7); c.lineTo(X, Y + w * 0.3); c.lineTo(X + w, Y - w * 0.7); c.stroke(); } c.globalAlpha = 1;
    }
  }
  function flat(x0, x1, z0, z1, fill, a) { const n = Math.max(z0, -2.9); if (z1 <= n) return; c.globalAlpha = clamp(a, 0, 1); quad(x0, x1, n, z1, fill); c.globalAlpha = 1; }
  /* The river over the road, in short slices so that it follows the bends. On the left it runs into the brook. */
  function drawRiver(w, dist) {
    const A = places[w.area], from = Math.max(w.z0 - dist, -2.9), to = Math.min(w.z1 - dist, cfg.viewDistance), left = -(A.waterFrom + 0.5), t = R.clock;
    const right = z => 2.02 + Math.sin(z * 0.42) * 0.12, fade = z => clamp((cfg.viewDistance - z) / 26, 0, 1);
    const shape = (z0, z1, grow, fill) => { const a = S(z0), b = S(z1); c.globalAlpha = fade(z1); c.fillStyle = fill; c.beginPath(); c.moveTo(PX(left, z0, a), PY(0, a) + 0.8); c.lineTo(PX(right(z0 + dist) + grow, z0, a), PY(0, a) + 0.8); c.lineTo(PX(right(z1 + dist) + grow, z1, b), PY(0, b)); c.lineTo(PX(left, z1, b), PY(0, b)); c.fill(); };
    const cuts = [from]; for (let q = Math.floor((from + dist) / 2 + 1) * 2 - dist; q < to; q += 2) if (q - cuts[cuts.length - 1] > 0.05) cuts.push(q); cuts.push(to);
    if (w.z1 - dist < cfg.viewDistance) shape(to, to + 0.3, 0.18, A.bank); if (w.z0 - dist > -2.6) shape(from - 0.3, from, 0.18, A.bank);
    for (let i = cuts.length - 2; i >= 0; i--) { shape(cuts[i], cuts[i + 1], 0.18, A.bank); shape(cuts[i], cuts[i + 1], 0, A.water); }
    c.strokeStyle = A.waterLight; c.lineCap = 'round';
    for (let i = Math.floor((from + dist) / 1.5); i * 1.5 - dist < Math.min(to, 44); i++) {                                  // ripples drifting downstream
      const z = i * 1.5 - dist + 0.6; if (z < from + 0.2 || z > to - 0.2) continue; const q = (i * 0.381 + t * 0.13) % 1, x = lerp(left + 0.3, 1.45, q), s = S(z);
      c.globalAlpha = Math.sin(q * Math.PI) * 0.9; c.lineWidth = Math.max(1, U * 0.038 * s); c.beginPath(); c.moveTo(PX(x, z, s), PY(0, s)); c.quadraticCurveTo(PX(x + 0.22, z, s), PY(0.06, s), PX(x + 0.45, z, s), PY(0, s)); c.stroke();
    }
    c.globalAlpha = 1;
  }
  /* A long raft: log sections roped together, each bobbing a little on its own. */
  function drawRaft(r, dist) {
    const A = places[cfg.areas.findIndex(q => q.waterTo > 0)], n = Math.max(1, Math.round((r.z1 - r.z0) / 2.6)), len = (r.z1 - r.z0) / n, W2 = 0.46;
    for (let i = n - 1; i >= 0; i--) {
      const z0 = Math.max(r.z0 + i * len + 0.09 - dist, -2.8), z1 = r.z0 + (i + 1) * len - 0.09 - dist; if (z1 <= -2.7 || z0 > cfg.viewDistance - 4) continue;
      const a = S(z0), b = S(z1), y = 0.03 + Math.sin(R.clock * 2.3 + i * 1.9 + r.id) * 0.018, L = x => [PX(r.x + x, z0, a), PY(y, a), PX(r.x + x, z1, b), PY(y, b)], [l0, t0, l1, t1] = L(-W2), [r0, , r1] = L(W2), g0 = PY(-0.1, a), line = Math.max(1, U * 0.034 * a);
      c.globalAlpha = clamp((cfg.viewDistance - z1) / 26, 0, 1); c.lineCap = c.lineJoin = 'round';
      c.strokeStyle = A.waterLight; c.lineWidth = line * 3.4; c.beginPath(); c.moveTo(l1, t1); c.lineTo(l0, g0); c.lineTo(r0, g0); c.lineTo(r1, t1); c.stroke();
      face([l0, g0, r0, g0, r0, t0, l0, t0], '#B87F4C');
      for (let k = 0; k < 4; k++) { const p0 = L(-W2 + k * W2 / 2), p1 = L(-W2 + (k + 1) * W2 / 2); face([p0[0], p0[1], p1[0], p1[1], p1[2], p1[3], p0[2], p0[3]], (k + i) % 2 ? '#DDA76C' : '#CE935A'); }
      c.strokeStyle = '#5C3E3A'; c.lineWidth = line; c.strokeRect(l0, t0, r0 - l0, g0 - t0); c.beginPath(); c.moveTo(l0, t0); c.lineTo(l1, t1); c.lineTo(r1, t1); c.lineTo(r0, t0); c.stroke();
      if (i === n - 1 && !r.rescue) { const za = lerp(z0, z1, Math.max(0, 1 - 0.8 / (z1 - z0))), q = S(za), e = [PX(r.x - W2, za, q), PY(y, q), PX(r.x + W2, za, q)]; face([e[0], e[1], e[2], e[1], r1, t1, l1, t1], '#FFD766'); c.beginPath(); c.moveTo(e[0], e[1]); c.lineTo(e[2], e[1]); c.stroke(); }      // yellow edge: jump from here
      if (z0 < 34) {
        c.globalAlpha *= 0.55; c.lineWidth = line * 0.7; c.beginPath(); for (const x of [-W2 / 2, 0, W2 / 2]) { const q = L(x); c.moveTo(q[0], q[1]); c.lineTo(q[2], q[3]); } c.stroke(); c.globalAlpha = 1;
        for (const q of [0.2, 0.8]) { const z = lerp(z0, z1, q), s = S(z), x0 = PX(r.x - W2, z, s), x1 = PX(r.x + W2, z, s), Y = PY(y + 0.015, s); c.strokeStyle = '#5C3E3A'; c.lineWidth = U * 0.1 * s; c.beginPath(); c.moveTo(x0, Y); c.lineTo(x1, Y); c.stroke(); c.strokeStyle = '#FFF6E6'; c.lineWidth = U * 0.055 * s; c.beginPath(); c.moveTo(x0, Y); c.lineTo(x1, Y); c.stroke(); }
      }
    }
    c.globalAlpha = 1;
  }
  function redRail(o, z) { const near = Math.max(1.2, z - 34); if (z > 60) return; const a = 0.3 + 0.22 * Math.sin(R.clock * 9); for (const q of [-0.22, 0.22]) flat(o.x + q - 0.055, o.x + q + 0.055, near, z + o.signal, '#E5493A', a + 0.3); flat(o.x - 0.46, o.x + 0.46, near, z + o.signal, '#E5493A', a * 0.55); }
  /* Things that carry you up: a spring cap and a column of wind. Both are teal, the colour that means "up" on the ramps. */
  function drawLift(L, dist) {
    const z = L.z - dist, t = R.clock, a = Math.min((cfg.viewDistance - z) / 10, z < -0.6 ? 1 + (z + 0.6) * 0.8 : 1); if (a <= 0 && L.kind === 'spring') return;
    if (L.kind === 'spring') { const q = L.hit ? clamp((R.clock - (L.seen || (L.seen = R.clock))) * 3, 0, 1) : 1, sy = 1 + (q < 1 ? Math.sin(q * 16) * 0.35 * (1 - q) : Math.sin(t * 4 + L.id) * 0.04); shadow(L.x, 0, z, 1.1, 0); return at('lift_spring', L.x, 0, z, 0.95, { a, sy }); }
    if (a > 0) at('lift_draft', L.x, -0.2, z, 0.95, { a });
    c.lineCap = 'round';
    for (let k = 0; k < 15; k++) {                                  // rings climbing the column, and leaves going round with them
      const q = (t * 0.75 + k * 0.0667) % 1, rz = lerp(z, L.z1 - dist, (k * 0.382) % 1); if (rz < -1.6 || rz > cfg.viewDistance - 8) continue;
      const s = S(rz), y = q * 2.6, w = U * (0.3 + 0.14 * q) * s, X = PX(L.x, rz, s), Y = PY(y, s); c.globalAlpha = Math.sin(q * Math.PI) * 0.85;
      c.strokeStyle = k % 3 ? '#FFFFFF' : '#58CFC0'; c.lineWidth = Math.max(1.2, U * 0.05 * s); c.beginPath(); c.ellipse(X, Y, w, w * 0.3, 0, 0.3 + q * 4, 3.9 + q * 4); c.stroke(); c.globalAlpha = 1;
      if (k % 5 === 0) spr('fx_leaf', X + Math.cos(t * 6 + k) * w, Y, U * 0.2 * s, { mid: true, rot: t * 5 + k, a: Math.sin(q * Math.PI) });
    }
  }
  /* The doorway down. A glowing path on the road leads into it, so it reads as somewhere to go. */
  function drawMouth(o, z) {
    const a = Math.min((cfg.viewDistance - z) / 10, z < -0.4 ? 1 + (z + 0.4) * 0.9 : 1); if (a <= 0) return;
    for (let k = 0; k < 4; k++) { const q = z - 1.2 - k * 1.7, w = S(q); if (q > -2 && q < 50) { c.globalAlpha = a * (0.35 + 0.45 * Math.max(0, Math.sin(R.clock * 7 + k * 1.3))); c.strokeStyle = '#3FB7BD'; c.lineWidth = Math.max(1.5, U * 0.1 * w); c.lineCap = c.lineJoin = 'round'; const v = S(q + 0.55); c.beginPath(); c.moveTo(PX(o.x - 0.24, q, w), PY(0.01, w)); c.lineTo(PX(o.x, q + 0.55, v), PY(0.01, v)); c.lineTo(PX(o.x + 0.24, q, w), PY(0.01, w)); c.stroke(); } } c.globalAlpha = 1;
    at('mine_mouth', o.x, 0, z, 0.86, { a });
  }
  /* A ring marks the spot first, then the acorn drops and sticks. It has always landed well before you get there. */
  function drawAcorn(o, z, speed) {
    const left = z / speed, s = S(z), a = Math.min((cfg.viewDistance - z) / 10, z < -0.4 ? 1 + (z + 0.4) * 0.9 : 1); if (a <= 0) return;
    if (left > 0.5) spr('fx_warning', PX(o.x, z, s), PY(0, s), U * 1.02 * s * (1 + Math.sin(R.clock * 12) * 0.05), { mid: true, a: Math.min(a, (2.4 - left) * 2) });
    const q = clamp((1.05 - left) / 0.5, 0, 1); if (q <= 0) return;
    const y = (1 - q * q) * 7; shadow(o.x, y, z, 1.05 * (0.4 + q * 0.6));
    at('ob_acorn', o.x, y, z, 1.02, { a, sy: q >= 1 ? 1 - 0.16 * Math.max(0, 1 - (0.55 - left) * 5) : 1.05 });
  }
  function drawItem(it, dist, speed) {
    const z = it.z - dist, t = R.clock, a = Math.min((cfg.viewDistance - z) / 10, z < 0 ? 1 + z : 1), s = S(z), bob = Math.sin(t * 4 + it.z) * 0.05; if (a <= 0) return;
    const drop = it.fall ? Math.pow(clamp(z / speed - 0.35 - (it.id * 0.37 % 1) * 0.35, 0, 1), 1.4) * 9 : 0;      // coin shower
    if (it.y - it.h < 1.8) shadow(it.x, it.y - it.h + drop, z, 0.4, it.h);
    const X = PX(it.x, z, s), Y = PY(it.y + bob + drop, s);
    if (it.kind === 'coin') spr('coin_' + (Math.floor(t * 8 + it.z * 0.6) & 3), X, Y, U * 0.42 * s, { mid: true, a });
    else if (cfgPower[it.kind]) spr('power_' + it.kind, X, Y, U * 0.86 * s * (1 + Math.sin(t * 6) * 0.05), { mid: true, a });
    else spr('food_' + it.kind, X, Y, U * (it.kind === 'ticket' ? 0.95 : it.kind === 'stamp' ? 0.52 : 0.62) * s, { mid: true, a, rot: Math.sin(t * 3 + it.z) * 0.15 });
  }
  const cfgPower = { glide: 1, magnet: 1, shield: 1, boost: 1 };

  R.frame = (g, dt, menu) => {
    const dist = g.dist, run = g.state === 'run'; R.clock += dt;
    const target = Math.sin(dist * 0.0061) * 0.75 + Math.sin(dist * 0.0137 + 2) * 0.45;
    bend = lerp(bend, menu ? 0.25 : target, 1 - Math.exp(-dt * 1.4)); if (run) scroll += bend * g.speed * dt * 0.02;
    camX = lerp(camX, g.p.x * 0.34, 1 - Math.exp(-dt * 7)); camY = lerp(camY, ((g.p.y - g.floor) * 0.26 + g.floor * 0.62) * U, 1 - Math.exp(-dt * 6));
    last.t = Math.min(1, last.t + dt / 1.5); shake *= Math.exp(-dt * 7);
    const ev = !menu && run && g.event ? g.event.id : '', ease = (v, on, k) => lerp(v, on ? 1 : 0, 1 - Math.exp(-dt * k));
    fogAmt = ease(fogAmt, ev === 'fog', 1.8); chaseAmt = ease(chaseAmt, ev === 'chase', 3.2); cartAmt = ease(cartAmt, ev === 'mailRush', 2.4);
    if (chaseAmt > 0.3 && run) R.shake(chaseAmt * (1.2 + 1.6 * Math.max(0, Math.sin(R.clock * 13))));
    c.setTransform(dpr, 0, 0, dpr, 0, 0); lift = lerp(lift, menu && stage && stage !== 'empty' ? 1 : 0, reduced ? 1 : 1 - Math.exp(-dt * 8)); if (!menu) lift = 0;
    if (lift > 0.002) c.translate(0, -H * 0.345 * lift);
    veil = Math.max(0, veil - dt * 1.5); dive *= Math.exp(-dt * 4.5); if (Math.abs(dive) > 0.004) c.translate(0, dive * H * 0.16);
    if (shake > 0.3) c.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
    scenery(dist); backdrop(dt, dist); road(dist);

    const list = [];
    const far = under ? Math.min(cfg.viewDistance, under.z1 - dist) : cfg.viewDistance;         // nothing shows beyond the way out
    for (const p of props) { const z = p.z - dist; if (z < far && z > -2.6) list.push([z, 0, p]); }
    if (under && under.z1 - dist < cfg.viewDistance) list.push([under.z1 - dist, 7, null]);
    if (!menu) {
      deckSlices(g, dist, list);
      for (const o of g.obstacles) if (o.z - dist < far) list.push([o.z - dist + ({ hole: 0.6, ford: 1.6 }[o.kind] || 0), 1, o]);
      for (const w of g.rivers) if (w.z0 - dist < cfg.viewDistance) list.push([w.z1 - dist + 1.3, 9, w]);
      for (const L of g.lifts) if (L.z - dist < far) list.push([Math.max(L.z - dist, Math.min(L.z1 - dist, 0.1)), 8, L]);
      for (const i of g.items) if (i.z - dist < far) list.push([i.z - dist, 2, i]);
    }
    list.push([menu ? MENU_Z : g.cause === 'hole' || g.cause === 'water' ? 0.35 : 0, 3, null]);
    const cartZ = 13 + (1 - cartAmt) * 60, fogZ = Math.max(24, g.speed * 1.15);
    if (cartAmt > 0.04 && !menu) { cartX = lerp(cartX, g.routeX(dist + cartZ), 1 - Math.exp(-dt * 14)); list.push([cartZ, 4, null]); }
    if (fogAmt > 0.02) list.push([fogZ, 5, null]);
    list.sort((a, b) => b[0] - a[0]);
    for (const [z, kind, e] of list) {
      if (kind === 0) {
        const a = Math.min((cfg.viewDistance - z) / 12, z < -1.2 ? 1 + (z + 1.2) * 0.9 : 1);
        if (e.npc) { const near = z < 14; at(e.s + '_' + (near ? Math.floor(R.clock * 6 + e.p) & 1 : 0), e.x, near ? Math.abs(Math.sin(R.clock * 6 + e.p)) * 0.12 : 0, z, e.k, { a, flip: e.x > 0 }); }
        else { if (e.k >= 1.4 && !e.flat) shadow(e.x, 0, z, art[e.s].width / PPU * e.k * 0.72); at(e.s, e.x, 0, z, e.k, { a, flip: e.flip }); }
      } else if (kind === 1) drawObstacle(e, dist, g.speed);
      else if (kind === 2) drawItem(e, dist, g.speed);
      else if (kind === 4) { shadow(cartX, 0, z, 1.2); at('ev_cart_' + (Math.floor(R.clock * 7) & 1), cartX, Math.abs(Math.sin(R.clock * 14)) * 0.05, z, 0.95, { rot: (g.routeX(dist + z + 2) - cartX) * 0.12 }); }
      else if (kind === 5) fogBank(z);
      else if (kind === 6) { if (e.z0 < far) drawDeck(e); }
      else if (kind === 9) { drawRiver(e, dist); for (const r of g.rafts) drawRaft(r, dist); }
      else if (kind === 8) drawLift(e, dist);
      else if (kind === 7) { const q = S(z), y1 = PY(0, q); c.globalAlpha = clamp((cfg.viewDistance - z) / 14, 0, 1); c.fillStyle = '#54497A'; c.fillRect(-20, y1 - U * 3.5 * q, W + 40, U * 3.5 * q); c.globalAlpha = 1; at('mine_exit', 0, 0, z, 1.02, { a: clamp((cfg.viewDistance - z) / 14, 0, 1) }); }
      else if (menu) drawMenuHero(dt); else drawHero(g, dt);
    }
    drawWake();
    parts = parts.filter(p => (p.life += dt) < p.ttl);
    for (const p of parts) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy -= p.g * dt; p.z += p.vz * dt; const q = p.life / p.ttl, z = Math.max(-2, p.z), s = S(z); spr(p.name, PX(p.x, z, s), PY(Math.max(0, p.y), s), U * p.k * s * (p.name === 'fx_puff' ? 0.6 + q : 1 - q * 0.4), { mid: true, a: (1 - q) * (p.name === 'fx_puff' ? 0.8 : 1), rot: p.name === 'fx_puff' ? 0 : p.rot + p.life * 3 }); }

    const amb = places[last.area].ambient;                    // drifting seeds, leaves or sparkles
    if (amb) for (const m of motes) {
      m.x -= dt * (0.02 + bend * 0.03) * m.s; m.y += dt * (run ? 0.035 : 0.018) * m.s; if (m.y > 1) { m.y = -0.05; m.x = Math.random(); } m.x = (m.x + 1) % 1;
      spr(amb, m.x * W + Math.sin(R.clock + m.p) * 16, m.y * H * 0.9, (20 * m.s + 6) * (last.area === MINE ? 0.8 : amb === 'fx_glow' ? 1.7 : 1), amb === 'fx_glow' ? { mid: true, a: (last.area === MINE ? 0.4 : 1) * (0.5 + 0.5 * Math.sin(R.clock * 2.2 + m.p * 3)) } : { mid: true, a: 0.75, rot: Math.sin(R.clock * 1.4 + m.p) * 0.5 });
    }
    const rush = !run || menu || reduced ? 0 : g.p.boost > 0 ? 1 : clamp((g.speed - 21) / 15, 0, 0.75);      // speed lines fade in as the run gets fast
    if (rush > 0.03) { c.strokeStyle = `rgba(255,255,255,${0.5 * rush})`; c.lineWidth = 3; c.lineCap = 'round'; for (let i = 0; i < 12; i++) { const a = i / 12 * 6.28 + R.clock * 3 % 0.5, r0 = Math.max(W, H) * (0.36 + (R.clock * 2 + i * 0.37) % 1 * 0.3); c.beginPath(); c.moveTo(W / 2 + Math.cos(a) * r0, H * 0.5 + Math.sin(a) * r0); c.lineTo(W / 2 + Math.cos(a) * (r0 + 60), H * 0.5 + Math.sin(a) * (r0 + 60)); c.stroke(); } }
    if (windT > 0 && run && !menu) {
      windT -= dt; const k = Math.min(1, windT * 3) * 0.8; c.lineCap = 'round';
      for (let i = 0; i < 13; i++) { const q = (R.clock * (1.5 + i % 3 * 0.35) + i * 0.29) % 1, x = windDir > 0 ? lerp(-0.3, 1.1, q) * W : lerp(1.3, -0.1, q) * W, y = H * (0.3 + (i * 0.618 % 1) * 0.55), l = W * 0.2 * windDir; c.globalAlpha = Math.sin(q * Math.PI) * k; c.strokeStyle = i % 4 ? '#FFFFFF' : '#58CFC0'; c.lineWidth = 3 + i % 3; c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + l * 0.5, y - 12, x + l, y); c.stroke(); if (i % 3 === 0) { c.globalAlpha = 1; spr('fx_leaf', x + l, y, U * 0.2, { mid: true, rot: R.clock * 7 + i, a: Math.sin(q * Math.PI) * k }); } }
      c.globalAlpha = 1;
    }
    foreground(dist);
    if (chaseAmt > 0.02 && !menu) {
      const w = Math.min(W * 1.02, U * 4.4), y = H + w * (0.5 - 0.31 * chaseAmt) + Math.sin(R.clock * 6.5) * w * 0.012, v = c.createRadialGradient(W / 2, H * 0.5, H * 0.3, W / 2, H * 0.5, H * 0.72);
      v.addColorStop(0, 'rgba(60,40,84,0)'); v.addColorStop(1, `rgba(60,40,84,${0.45 * chaseAmt})`); c.fillStyle = v; c.fillRect(-20, -20, W + 40, H + 40);
      spr('ev_chaser_' + (Math.floor(R.clock * 6.5 / Math.PI) & 1), W / 2 + Math.sin(R.clock * 3.2) * w * 0.03, y, w, {});
    }
    if (veil > 0.004) { c.fillStyle = `rgba(${veilColor},${Math.min(1, veil * 1.25)})`; c.fillRect(-20, -H * 0.3, W + 40, H * 1.6); }
  };
  /* Everything beyond z fades into mist; what you need to react to stays clear. */
  function fogBank(z) {
    const y0 = horizon - H * 0.2, y1 = PY(0, S(z)) + U * 0.25, k = fogAmt, [r, gr, b] = places[last.area].cloudAlpha < 0.5 ? [150, 146, 206] : [240, 244, 246];
    const f = c.createLinearGradient(0, y0, 0, y1); f.addColorStop(0, `rgba(${r},${gr},${b},0)`); f.addColorStop(0.35, `rgba(${r},${gr},${b},${0.88 * k})`); f.addColorStop(0.75, `rgba(${r},${gr},${b},${0.8 * k})`); f.addColorStop(1, `rgba(${r},${gr},${b},0)`);
    c.fillStyle = f; c.fillRect(0, y0, W, y1 - y0);
    for (let i = 0; i < 4; i++) { const w = Math.max(320, W * 0.7), x = ((i * 0.31 * (W + w) + R.clock * (16 + i * 7)) % (W + w)) - w / 2; spr('fx_fog', x, y1 - H * (0.02 + i % 2 * 0.05), w, { mid: true, a: 0.6 * k }); }
  }
  let menuMood = null, stage = '', lift = 0; R.setMenuMood = m => { menuMood = m; }; R.setStage = v => { stage = v; };
  function drawMenuHero(dt) {
    if (stage === 'empty') return;
    const t = R.clock, f = Math.floor(t * 3.2) % 14, k = 2.05;
    let name = 'koro_idle_' + (f === 13 ? 3 : f % 3);
    if (menuMood === 'happy') name = 'koro_celebrate_' + (Math.floor(t * 8) & 3); else if (menuMood) name = 'koro_' + menuMood + '_0';
    const running = stage === 'trail' || stage === 'turn' && t % 5.2 > 2.6; if (running) name = 'koro_run_' + (Math.floor(t * 24) & 7);
    trail(dt, 0, 0, MENU_Z, 13, running); ribbon(MENU_Z);
    shadow(0, 0, MENU_Z, 1.5); heroAt(name, 0, 0, MENU_Z, k, { sy: 1 + Math.sin(t * 3.2) * 0.012 });
  }
  function foreground(dist) {                                    // nearest layer: blades sweeping past the camera
    const id = places[last.area].foreground, w = Math.max(130, U * 1.7);
    for (let i = 0; i < 2; i++) { const side = i ? 1 : -1, q = (dist * 0.07 + i * 0.5) % 1, x = W / 2 + side * (W * 0.5 + w * (0.12 + q * 0.62)); spr(id, x, H + w * (0.2 + q * 0.4), w * (0.9 + q * 0.5), { a: Math.min(1, q * 5), flip: i === 0 }); }
  }
};
})();
