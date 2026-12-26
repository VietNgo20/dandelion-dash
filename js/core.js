/* Game rules only: no drawing, no sound. Runs in the browser and in Node (see tools/test_fairness.js).
   World units: x in lanes (-1, 0, 1), y up, z = metres along the road. */
(function (root) {
'use strict';
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;

function Rng(seed) {
  let s = seed >>> 0 || 1;
  const next = () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return { next, range: (a, b) => a + (b - a) * next(), int: n => Math.floor(next() * n), chance: p => next() < p };
}

/* Obstacle kinds. top: must be above this height to clear it; slide: ducking clears it; half: half-width in lanes. */
const KIND = {
  low:     { top: 0.5, half: 0.52 },
  hole:    { top: 0.12, half: 0.42, fall: true },
  high:    { top: 1.85, half: 0.55, slide: true },
  full:    { top: 1.75, half: 0.55 },
  grumble: { top: 1.75, half: 0.55 },
  thistle: { top: 0.62, half: 0.5 },
  roller:  { top: 0.62, half: 0.5 },               // rolls towards you during a stampede
  acorn:   { top: 1.75, half: 0.55 },              // drops from the sky during an acorn storm
  cart:    { top: 1.75, half: 0.55 },              // a loaded mine cart rolling towards you
};
const DEPTH = 0.35;

/* Rows always leave one "safe" lane that moves at most one lane per row and never needs more than one action.
   style is the random event the row belongs to, if any. */
function PatternGenerator(cfg, rng) {
  let safe = 1, n = 0, sinceBreather = 0;
  this.at = lane => { safe = lane; };                              // carry on from this lane after a hand-made stretch
  this.next = (d, style) => {
    n++; sinceBreather++;
    const cells = [null, null, null], from = safe, sides = () => [0, 1, 2].filter(l => l !== safe);
    if (rng.chance(style === 'mailRush' ? 0.8 : 0.55 + 0.27 * d)) safe = clamp(safe + (rng.chance(0.5) ? 1 : -1), 0, 2);
    const done = thistle => ({ cells, safe, from, action: cells[safe], thistle: thistle || null });

    if (style === 'coinRain') return done();
    if (style === 'mailRush') {                                    // the lane with the letters stays clear
      for (const l of sides()) if (rng.chance(0.55 + 0.3 * d)) cells[l] = rng.chance(0.7) ? 'full' : 'low';
      return done();
    }
    if (style === 'acornStorm') {
      for (const l of sides()) if (rng.chance(0.82)) cells[l] = 'acorn';
      if (rng.chance(0.22 + 0.3 * d)) cells[safe] = rng.chance(0.5) ? 'low' : 'high';
      return done();
    }
    if (style === 'stampede') {
      const wall = rng.chance(0.34 + 0.3 * d);                     // a full line of thistles: jump it
      for (const l of sides()) if (wall || rng.chance(0.8)) cells[l] = 'roller';
      if (wall || rng.chance(0.3)) cells[safe] = 'roller';
      return done();
    }

    if (style === 'mine') {
      for (const l of sides()) { const r = rng.next(); if (r < 0.42) cells[l] = 'cart'; else if (r < 0.72) cells[l] = 'full'; else if (r < 0.9) cells[l] = rng.chance(0.5) ? 'low' : 'high'; }
      if (rng.chance(0.5 + 0.3 * d)) { const r = rng.next(); cells[safe] = r < 0.45 ? 'low' : r < 0.85 ? 'high' : 'hole'; }
      return done();
    }

    if (sinceBreather >= 9 && rng.chance(0.4)) { sinceBreather = 0; return done(); }
    let thistle = null;
    if (d > 0.07 && rng.chance(0.12 + 0.12 * d)) {                 // rolls between two lanes: both count as jumpable
      const a = safe === 0 ? 0 : safe === 2 ? 1 : rng.int(2);
      thistle = [a, a + 1]; cells[a] = cells[a + 1] = 'thistle';
    } else if (n > 1 && rng.chance(0.5 + 0.3 * d)) {
      const r = rng.next();
      cells[safe] = r < 0.42 ? 'low' : r < 0.76 ? 'high' : 'hole';
    }
    let blocked = 0;
    for (const l of [0, 1, 2]) {
      if (l === safe || cells[l]) continue;
      const r = rng.next(), pFull = 0.46 + 0.3 * d;
      if (r < pFull) { cells[l] = d > 0.12 && rng.chance(0.28) ? 'grumble' : 'full'; blocked++; }
      else if (r < pFull + 0.2) cells[l] = rng.chance(0.5) ? 'low' : 'high';
      else if (r < pFull + 0.27) cells[l] = 'hole';
    }
    if (!blocked && !cells[safe] && !cells.some(Boolean)) cells[(safe + 1 + rng.int(2)) % 3] = 'full';
    return done(thistle);
  };
}

/* Decides which random event comes next and which stretch of road it covers. */
function EventPlanner(cfg, rng, speedAt, levelAt) {            // levelAt(z): how hard the game will be when you get to z
  let lastId = null;
  this.plan = (from, gap) => {
    let z0 = from + gap; const L = cfg.areaLength, level = levelAt(z0);
    let list = cfg.events.filter(e => e.id !== lastId && level >= e.fromLevel); if (!list.length) list = cfg.events.slice(0, 1);
    let n = rng.next() * list.reduce((a, e) => a + e.weight, 0), ev = list[0];
    for (const e of list) { ev = e; if ((n -= e.weight) <= 0) break; }
    const length = z => speedAt(levelAt(z)) * ev.seconds * (ev.id === 'chase' ? cfg.chaseSpeed : 1);
    if (z0 % L < 18) z0 = Math.floor(z0 / L) * L + 18;             // never straddle the gate to a new area
    if (z0 % L + length(z0) > L - 14) z0 = (Math.floor(z0 / L) + 1) * L + 18;
    lastId = ev.id;
    return { ...ev, z0, z1: z0 + length(z0), total: 0, got: 0, started: false };
  };
}

/* A stretch of raised path. levels[lane][row] is 0 (road), 1 (low deck) or 2 (high deck). Every rise is a ramp, so running into a deck
   from the front always takes you up it, and coming off a deck is never fatal. Every lane can be finished on jumps and rolls alone,
   except that a road lane may be blocked while the road lane right beside it is open. */
function deckLayout(K, rng, d) {
  const n = K.rowsMin + rng.int(K.rowsMax - K.rowsMin + 1), side = rng.int(2) * 2, shape = rng.next();
  const lanes = shape < 0.3 ? [rng.int(3)] : shape < 0.7 ? [side, 1] : [0, 2], levels = [0, 1, 2].map(() => Array(n).fill(0));
  for (const l of lanes) {
    const from = 1 + rng.int(2), to = n - 2 - rng.int(2), top = l !== 1 && rng.chance(0.35 + 0.35 * d) ? 2 : 1, stairs = top === 2 && rng.chance(0.6);     // the middle lane stays low so it never hides the others
    for (let i = from; i <= to; i++) levels[l][i] = stairs && i < from + 2 ? 1 : top;
    if (to - from >= 4 && rng.chance(K.dipChance)) levels[l][from + 2 + rng.int(to - from - 3)] = 0;       // down to the road and up again
  }
  return { n, lanes, levels };
}

function Game(cfg, seed) {
  const rng = Rng(seed), gen = new PatternGenerator(cfg, rng);
  const g = this, K = cfg.course, DECK = [0, K.decks.low, K.decks.high];
  Object.assign(g, {
    state: 'run', time: 0, dist: 0, speed: cfg.startSpeed, coins: 0, foods: 0, bonus: 0, events: [],
    obstacles: [], items: [], rows: [], decks: [], rowCount: 0, area: 0, event: null, mine: null, tickets: 0, gems: 0, floor: 0,
    p: { lane: 1, x: 0, fromX: 0, laneT: 1, y: 0, base: 0, airT: -1, slideT: 0, invuln: 0, buffer: 0, shield: false, glide: 0, magnet: 0, boost: 0, falling: 0 },
  });
  let nextRow = cfg.firstRowDistance, lastRow = { z: 0, safe: 1 }, sincePower = 4, uid = 0, zones = [], turn = 0, nextMark = cfg.milestone, topped = false;
  const emit = (type, data) => g.events.push({ type, ...data });
  /* Difficulty depends only on how long you have been running: it climbs evenly from 0 to 1 over rampSeconds, then stays there.
     Which area you are in, power-ups and events make no difference to it. */
  g.difficulty = () => clamp(g.time / cfg.rampSeconds, 0, 1);
  g.score = () => Math.floor(g.dist) + g.coins * cfg.coinScore + g.bonus;
  g.areaAt = z => Math.floor(Math.max(0, z) / cfg.areaLength) % cfg.areas.length;
  const speedAt = d => lerp(cfg.startSpeed, cfg.maxSpeed, d);
  // The road is laid out ahead of you, so a row at z gets the difficulty you will have on reaching it.
  const ramp = cfg.rampSeconds, accel = (cfg.maxSpeed - cfg.startSpeed) / ramp, rampEnd = (cfg.startSpeed + cfg.maxSpeed) / 2 * ramp;
  const metresBy = t => t < ramp ? cfg.startSpeed * t + accel * t * t / 2 : rampEnd + cfg.maxSpeed * (t - ramp);
  const secondsTo = m => m < rampEnd ? (Math.sqrt(cfg.startSpeed * cfg.startSpeed + 2 * accel * m) - cfg.startSpeed) / accel : ramp + (m - rampEnd) / cfg.maxSpeed;
  const levelAt = z => clamp(secondsTo(metresBy(g.time) + Math.max(0, z - g.dist)) / ramp, 0, 1);
  const jumpTimeAt = d => lerp(cfg.jumpTime, cfg.jumpTimeEnd, d);
  g.jumpTime = () => jumpTimeAt(g.difficulty());
  const planner = new EventPlanner(cfg, rng, speedAt, levelAt);
  /* What comes next on the road, in a fixed rotation: raised paths, a random event, raised paths, a way down into the mine, an event... */
  function schedule(from, gap) {
    const type = K.plan.order[turn++ % K.plan.order.length], d = levelAt(from), wait = gap === undefined ? rng.range(K.plan.gapMin, K.plan.gapMax) * lerp(1, 1.7, d) : gap;
    if (type === 'event') return { type, ...planner.plan(from, wait) };
    let z0 = from + wait; const L = cfg.areaLength, len = speedAt(d) * rowTime(d) * (type === 'decks' ? K.decks.rowsMax + 1 : 5);
    if (z0 % L < 18 && z0 > L) z0 = Math.floor(z0 / L) * L + 18;
    if (z0 % L + len > L - 14) z0 = (Math.floor(z0 / L) + 1) * L + 18;             // never across the gate to a new area
    return { type, z0 };
  }
  const rowTime = d => lerp(cfg.rowGapStart, cfg.rowGapEnd, d);
  let plan = schedule(0, K.plan.firstAfter);
  g.forceEvent = id => { const e = cfg.events.find(x => x.id === id); plan = { type: 'event', ...e, z0: nextRow, z1: nextRow + speedAt(levelAt(nextRow)) * e.seconds, total: 0, got: 0, started: false }; zones = [plan]; };  // for testing
  g.force = type => { plan = { type, z0: nextRow }; };                                    // for testing: 'decks' or 'mouth'
  const jumpArc = t => 4 * cfg.jumpHeight * t * (1 - t);

  /* How high the path is in a lane. */
  g.heightAt = (lane, z) => { for (const s of g.decks) if (s.lane === lane && z >= s.z0 && z < s.z1) return s.a + (s.b - s.a) * (z - s.z0) / (s.z1 - s.z0); return 0; };
  const laneOf = x => clamp(Math.round(x + 1), 0, 2);
  const under = z => !!g.mine && z < g.mine.z1;
  g.placeAt = z => under(z) ? cfg.areas.length : g.areaAt(z);                             // the mine counts as one more area after the last

  function addItem(kind, x, y, z, extra) { const h = g.heightAt(laneOf(x), z); g.items.push({ id: uid++, kind, x, y: y + h, h, z, ...extra }); }
  function addRow(row, z) {
    row.z = z; g.rowCount++; const area = g.placeAt(z);
    row.cells.forEach((k, l) => {
      if (!k || (k === 'thistle' && l !== row.thistle[0])) return;
      const o = { id: uid++, kind: k, lane: l, x: l - 1, y: g.heightAt(l, z), z, area, row, dead: false };
      if (k === 'thistle') { o.x = l - 0.5; o.base = l - 0.5; o.phase = rng.range(0, 6.28); }
      g.obstacles.push(o);
    });
    g.rows.push(row);
  }
  const JUMPED = ['low', 'hole', 'thistle', 'roller'];
  function coinRow(x, z, action, v, d) {
    const half = v * jumpTimeAt(d) / 2, step = 1.55;               // coins trace the jump you need
    for (let i = -2; i <= 2; i++) addItem('coin', x, (JUMPED.includes(action) ? jumpArc(clamp(0.5 + i * step / (2 * half), 0, 1)) : 0) + 0.3, z + i * step);
  }
  const clear = (safe, from) => ({ cells: [null, null, null], safe, from, action: null, thistle: null });

  // ----- raised paths -----
  function buildDecks() {
    const d0 = levelAt(nextRow), S = deckLayout(K.decks, rng, d0), zs = [nextRow], L = S.levels;
    for (let i = 1; i <= S.n; i++) { const d = levelAt(zs[i - 1]); zs.push(zs[i - 1] + speedAt(d) * rowTime(d)); }
    const seg = (lane, z0, z1, a, b) => g.decks.push({ lane, x: lane - 1, z0, z1, a, b, area: g.placeAt(z0) }), fell = [0, 1, 2].map(() => []);
    for (const l of S.lanes) {
      let at = null;                                               // where the current flat piece began
      for (let i = 0; i < S.n - 1; i++) {
        const a = DECK[L[l][i]], b = DECK[L[l][i + 1]], gap = zs[i + 1] - zs[i], r0 = zs[i] + gap * 0.28, r1 = zs[i] + gap * 0.72; if (a === b) continue;
        if (a > 0) seg(l, at, r0, a, a);
        if (b > a) { seg(l, r0, r1, a, b); at = r1; }
        else { fell[l][i + 1] = true; if (rng.chance(K.decks.rampDownChance)) { seg(l, r0, r1, a, b); at = r1; } else at = r0; }
      }
    }
    const path = S.lanes[rng.int(S.lanes.length)]; let from = lastRow.safe, open = rng.int(3);
    for (let i = 0; i < S.n; i++) {
      const d = levelAt(zs[i]), v = speedAt(d), row = clear(i ? path : from + Math.sign(path - from) * (Math.abs(path - from) > 1 ? 1 : 0), from), quiet = i === 0 || i === S.n - 1; row.deck = true; row.levels = L.map(q => q[i]);
      if (!quiet) for (const l of [0, 1, 2]) if (!fell[l][i] && rng.chance(0.42 + 0.3 * d)) { const r = rng.next(); row.cells[l] = r < 0.46 ? 'low' : r < 0.88 || L[l][i] ? 'high' : 'hole'; }
      if (!quiet) for (const [a, b] of [[0, 1], [1, 2]]) {         // two road lanes side by side: one of them may be shut
        if ([i - 1, i, i + 1].some(q => L[a][q] || L[b][q])) continue;
        if (open !== a && open !== b || rng.chance(0.5)) open = rng.chance(0.5) ? a : b; if (path === a || path === b) open = path;
        if (rng.chance(0.45 + 0.35 * d)) row.cells[open === a ? b : a] = 'full';
        break;
      }
      row.action = row.cells[row.safe]; addRow(row, zs[i]);
      if (!quiet) for (const l of [0, 1, 2]) if (row.cells[l] !== 'full' && rng.chance(l === path ? 0.9 : L[l][i] ? 0.6 : 0.25)) coinRow(l - 1, zs[i], row.cells[l], v, d);
      const mid = (zs[i] + zs[i + 1]) / 2; sincePower++;
      if (i && L[path][i] === 2 && L[path][i + 1] === 2 && rng.chance(0.4)) addItem(['bun', 'tart', 'pear'][rng.int(3)], path - 1, 0.36, mid);
      else if (i > 1 && L[path][i] && L[path][i] === L[path][i + 1] && sincePower >= cfg.powerUpEveryRows) { sincePower = 0; addItem(['glide', 'magnet', 'shield', 'boost'][rng.int(4)], path - 1, 0.42, mid); }
      from = row.safe; lastRow = row;
    }
    gen.at(path); nextRow = zs[S.n];
  }

  // ----- the way down, the mine and the way out -----
  function buildMouth() {
    const lane = rng.int(3), other = lane === 1 ? (rng.chance(0.5) ? 0 : 2) : 1, d = levelAt(nextRow), gap = speedAt(d) * rowTime(d);
    for (let i = 0; i < 4; i++) {
      const row = clear(i ? other : lastRow.safe === lane ? other : lastRow.safe + Math.sign(other - lastRow.safe), lastRow.safe); if (Math.abs(row.safe - lastRow.safe) > 1) row.safe = 1;
      if (i === 2) { row.mouth = lane; g.obstacles.push({ id: uid++, kind: 'mouth', lane, x: lane - 1, y: 0, z: nextRow, area: g.areaAt(nextRow), row, dead: false }); }
      addRow(row, nextRow);
      if (i === 1 || i === 2) for (let k = 0; k < 5; k++) addItem('coin', lane - 1, 0.3, nextRow - gap * 0.5 + k * gap * 0.09);
      lastRow = row; nextRow += gap;
    }
    gen.at(lastRow.safe);
  }
  function enterMine(o) {
    const len = metresBy(g.time + K.mine.seconds) - metresBy(g.time);
    g.obstacles.length = g.items.length = g.rows.length = g.decks.length = 0; zones = []; g.event = null;
    g.mine = { z0: g.dist, z1: Infinity, end: g.dist + len, stage: 0 };
    p.lane = o.lane; p.x = p.fromX = o.lane - 1; p.laneT = 1; p.slideT = 0; p.y = 2.4; p.airT = 0.5; p.base = p.y - cfg.jumpHeight; p.invuln = Math.max(p.invuln, 0.6);
    lastRow = clear(o.lane, o.lane); lastRow.z = g.dist; gen.at(o.lane); nextRow = g.dist + g.speed * 1.5; plan = { type: 'mineDecks', z0: g.dist + len * 0.36 };
    emit('enterMine');
  }
  function buildExit() {                                           // a last jump for the prize, then daylight
    const lane = lastRow.safe, d = levelAt(nextRow), v = speedAt(d), gap = v * rowTime(d); let row = clear(lane, lane);
    row.cells = ['low', 'low', 'low']; row.action = 'low'; addRow(row, nextRow);
    for (const l of [0, 1, 2]) if (l === lane && !g.mine.paid && !g.tickets) addItem('ticket', l - 1, cfg.jumpHeight + 0.3, nextRow); else addItem('gem', l - 1, cfg.jumpHeight + 0.3, nextRow);
    nextRow += gap; row = clear(lane, lane); addRow(row, nextRow); coinRow(lane - 1, nextRow, null, v, d);
    g.mine.z1 = nextRow + gap * 0.7; nextRow = g.mine.z1 + gap * 0.9;
    row = clear(lane, lane); addRow(row, nextRow); lastRow = row; nextRow += gap; gen.at(lane);
    turn = Math.max(turn, K.plan.order.indexOf('mouth') + 1); plan = schedule(nextRow);
  }
  function build() {
    const { type } = plan;
    if (type === 'decks') { buildDecks(); plan = schedule(nextRow); }
    else if (type === 'mouth') { buildMouth(); plan = schedule(nextRow); }
    else if (type === 'mineDecks') { buildDecks(); plan = { type: 'exit', z0: Math.max(g.mine.end - speedAt(levelAt(nextRow)) * 1.6, nextRow + 30) }; }
    else buildExit();
  }

  function spawnRow() {
    if (plan.type === 'event' && nextRow >= plan.z1) plan = schedule(plan.z1);
    if (plan.type !== 'event' && nextRow >= plan.z0) { build(); return; }
    const z = nextRow, below = under(z), d = Math.min(1, levelAt(z) + (below ? K.mine.harder : 0));
    const ev = plan.type === 'event' && z >= plan.z0 ? plan : null, style = below ? 'mine' : ev && ev.id;
    if (ev && !zones.includes(ev)) zones.push(ev);
    const v = speedAt(levelAt(z)) * (style === 'chase' ? cfg.chaseSpeed : 1);
    const gap = v * rowTime(levelAt(z)) * (style === 'acornStorm' || style === 'stampede' ? 0.93 : 1), row = gen.next(d, style);
    // Keep obstacles clear of the gate that marks a new area.
    const intoArea = z % cfg.areaLength, nearGate = !below && z > cfg.areaLength * 0.5 && (intoArea < 7 || intoArea > cfg.areaLength - 7);
    if (nearGate) { row.cells = [null, null, null]; row.action = null; row.thistle = null; }
    addRow(row, z);

    const x = row.safe - 1;
    if (style === 'coinRain') {
      for (const l of [0, 1, 2]) if (l === row.safe || rng.chance(0.45)) for (let i = 0; i < 4; i++) addItem('coin', l - 1, 0.3, z + i * gap / 4, { fall: true });
    } else if (style === 'mailRush') {                             // letters mark the exact route from the last row to this one
      const start = Math.max(lastRow.z, ev.z0 - 1);
      for (let j = 1; j <= 4; j++) { addItem('letter', (j <= 2 ? lastRow.safe : row.safe) - 1, 0.4, start + (z - start) * j / 4, { ev }); ev.total++; }
    } else if (JUMPED.includes(row.action) || rng.chance(below ? 0.9 : 0.55)) coinRow(x, z, row.action, v, levelAt(z));
    const mid = z + gap / 2;
    sincePower++;
    if (below && rng.chance(0.55)) addItem('gem', x, 0.4, mid);
    else if (style !== 'coinRain' && style !== 'mailRush') {
      if (sincePower >= cfg.powerUpEveryRows && rng.chance(0.4)) {
        sincePower = 0; addItem(['glide', 'magnet', 'shield', 'boost'][rng.int(4)], x, 0.42, mid);
      } else if (rng.chance(0.16)) addItem(rng.chance(0.08) ? 'seed' : ['bun', 'tart', 'pear'][rng.int(3)], x, 0.36, mid);
    }
    lastRow = row; nextRow += gap;
  }

  /* Where Pim's mail cart is on the road: it drives the safe route. */
  g.routeX = z => {
    let i = g.rows.findIndex(r => r.z >= z); if (i < 1) return (i === 0 ? g.rows[0].safe : 1) - 1;
    const a = g.rows[i - 1], b = g.rows[i], t = clamp(((z - a.z) / (b.z - a.z) - 0.35) / 0.3, 0, 1);
    return lerp(a.safe, b.safe, t * t * (3 - 2 * t)) - 1;
  };

  function runEvents() {
    for (const e of zones) {
      if (!e.started && g.dist >= e.z0 - g.speed * 1.1) { e.started = true; g.event = e; emit('event', { ev: e }); }
      if (e.started && g.dist >= e.z1) {
        const won = e.id !== 'mailRush' || e.got >= e.total * 0.75;
        e.over = true; if (g.event === e) g.event = null; if (won) g.bonus += e.bonus; emit('eventEnd', { ev: e, won });
      }
    }
    zones = zones.filter(e => !e.over);
  }
  g.inEvent = id => !!g.event && g.event.id === id && g.dist >= g.event.z0;

  function skyCoins() {                                          // a weaving ribbon to follow while gliding
    const len = g.speed * (cfg.glideTime - 1.1); let lane = g.p.lane - 1, target = lane, x = lane;
    for (let z = 0, i = 0; z < len; z += 1.7, i++) {
      if (i % 7 === 6) target = clamp(target + (rng.chance(0.5) ? 1 : -1), -1, 1);
      x += clamp(target - x, -0.3, 0.3); addItem('coin', x, cfg.glideHeight + 0.25, g.dist + g.speed * 0.8 + z);
    }
  }

  // ----- player input -----
  const p = g.p;
  g.move = dir => {
    if (g.state !== 'run') return;
    const l = clamp(p.lane + dir, 0, 2);
    if (l === p.lane) return;
    p.lane = l; p.fromX = p.x; p.laneT = 0; emit('lane', { dir });
  };
  g.jump = () => {
    if (g.state !== 'run' || p.glide > 0) return;
    if (p.airT >= 0) { p.buffer = 0.16; return; }
    p.slideT = 0; p.airT = 0; p.base = p.y; emit('jump');
  };
  g.slide = () => {
    if (g.state !== 'run' || p.glide > 0) return;
    if (p.airT >= 0) p.airT = Math.max(p.airT, 0.8);             // quick drop straight into a roll
    p.slideT = cfg.slideTime + (p.airT >= 0 ? 0.12 : 0); emit('slide');
  };

  function collect(it) {
    if (it.kind === 'coin') g.coins++;
    else if (it.kind === 'gem') { g.coins += K.mine.gemCoins; g.gems++; }
    else if (it.kind === 'ticket') g.tickets++;
    else if (it.kind === 'seed') { g.coins += cfg.seedCoins; g.bonus += cfg.seedScore; g.foods++; }
    else if (it.kind === 'glide') { p.glide = cfg.glideTime; p.airT = -1; p.slideT = 0; if (!g.mine) skyCoins(); }
    else if (it.kind === 'magnet') p.magnet = cfg.magnetTime;
    else if (it.kind === 'shield') p.shield = true;
    else if (it.kind === 'boost') p.boost = cfg.boostTime;
    else if (it.kind === 'letter') { g.bonus += cfg.letterScore; it.ev.got++; }
    else { g.bonus += cfg.foodScore; g.foods++; }
    emit('collect', { kind: it.kind, x: it.x, y: it.y, z: it.z });
  }

  function hits(o) {
    if (p.glide > 0) return false;                               // picking up a glide lifts you clear, even right in front of something
    const k = KIND[o.kind], y = p.y - o.y;                        // height above whatever the obstacle stands on
    if (Math.abs(p.x - o.x) > k.half || y >= k.top || y < -0.5) return false;
    return !(k.slide && p.slideT > 0 && y < 0.35);
  }

  g.step = dt => {
    g.time += dt;
    if (g.state === 'dying') { p.falling += dt; if (p.falling > 1.15) { g.state = 'over'; emit('over'); } return; }
    if (g.state !== 'run') return;
    runEvents();
    g.speed = speedAt(g.difficulty()) * (p.boost > 0 ? cfg.boostMultiplier : 1) * (g.inEvent('chase') ? cfg.chaseSpeed : 1);
    if (!topped && g.time >= ramp) { topped = true; emit('topSpeed'); }
    if (g.dist >= nextMark) { emit('milestone', { metres: nextMark }); nextMark += cfg.milestone; }
    const prev = g.dist; g.dist += g.speed * dt;
    while (nextRow < g.dist + cfg.viewDistance) spawnRow();

    if (p.laneT < 1) { p.laneT = Math.min(1, p.laneT + dt / (cfg.laneChangeTime * g.jumpTime() / cfg.jumpTime)); const t = p.laneT, x = lerp(p.fromX, p.lane - 1, t * (2 - t)), was = laneOf(p.x), to = laneOf(x);
      if (to !== was && p.glide <= 0 && g.heightAt(to, g.dist) > p.y + K.decks.step) { p.lane = was; p.fromX = p.x; p.laneT = 0; emit('bump', { dir: Math.sign(to - was) }); }      // the side of a deck: you bounce back into your lane
      else p.x = x;
    }
    p.buffer = Math.max(0, p.buffer - dt); p.invuln = Math.max(0, p.invuln - dt);
    if (p.slideT > 0 && (p.slideT -= dt) <= 0) { p.slideT = 0; emit('slideEnd'); }
    if (p.magnet > 0) p.magnet = Math.max(0, p.magnet - dt);
    if (p.boost > 0 && (p.boost -= dt) <= 0) { p.boost = 0; p.invuln = Math.max(p.invuln, 0.9); emit('powerEnd', { kind: 'boost' }); }
    const floor = g.floor = g.heightAt(laneOf(p.x), g.dist), fall = () => { p.airT = 0.5; p.base = p.y - cfg.jumpHeight; };       // from the top of a jump
    if (p.glide > 0) {
      p.glide -= dt; p.y = lerp(p.y, Math.max(cfg.glideHeight, floor + 0.55), 1 - Math.exp(-dt * 7));
      if (p.glide <= 0) { p.glide = 0; fall(); p.invuln = Math.max(p.invuln, 1.1); emit('powerEnd', { kind: 'glide' }); }
    } else if (p.airT >= 0) {
      p.airT += dt / g.jumpTime(); const y = p.base + jumpArc(p.airT);
      if (y <= floor && p.airT > 0.5) { p.airT = -1; p.y = floor; emit('land'); if (p.buffer > 0) { p.buffer = 0; g.jump(); } }
      else { if (y < floor) p.base += floor - y; p.y = Math.max(y, floor); }                 // jumping while running up a ramp
    } else if (floor < p.y - 0.42) { fall(); emit('drop'); }                                  // ran off the edge
    else p.y = floor > p.y ? Math.min(floor, p.y + (g.speed * 0.4 + 6) * dt) : Math.max(floor, p.y - (g.speed * 0.4 + 6) * dt);

    for (const o of g.obstacles) {
      if (o.kind === 'thistle') o.x = o.base + Math.sin(g.time * 2.2 + o.phase) * 0.5;
      if (o.kind === 'acorn' && !o.landed && o.z - g.dist < g.speed * 0.5) { o.landed = true; emit('thud', { x: o.x, z: o.z }); }
      if (o.kind === 'mouth') {
        if (!o.told && o.z - g.dist < g.speed * K.mine.warnSeconds) { o.told = true; emit('mouth', { lane: o.lane }); }
        if (!o.dead && prev < o.z && g.dist >= o.z && p.glide <= 0 && laneOf(p.x) === o.lane) { enterMine(o); return; }
        continue;
      }
      if (o.dead || o.z - DEPTH > g.dist || o.z + DEPTH < prev || !hits(o)) continue;
      if (p.boost > 0) { o.dead = true; emit('smash', { x: o.x, z: o.z, kind: o.kind }); continue; }
      if (p.invuln > 0) continue;
      if (p.shield) { p.shield = false; p.invuln = 1.1; o.dead = true; emit('shieldBreak', { x: o.x, z: o.z, kind: o.kind }); continue; }
      g.state = 'dying'; p.falling = 0; g.cause = o.kind; emit('hit', { fall: !!KIND[o.kind].fall, x: o.x, z: o.z, kind: o.kind });
      return;
    }
    const cy = p.y + 0.35;
    for (const it of g.items) {
      const dz = it.z - g.dist;
      if (p.magnet > 0 && (it.kind === 'coin' || it.kind === 'letter') && dz < 9 && dz > -1) {
        const k = 1 - Math.exp(-dt * 11); it.x = lerp(it.x, p.x, k); it.y = lerp(it.y, cy, k); it.z = lerp(it.z, g.dist + 0.2, k * 0.6);
      }
      if (Math.abs(it.z - g.dist) < 0.65 && Math.abs(it.x - p.x) < 0.55 && Math.abs(it.y - cy) < 0.75) { it.gone = true; collect(it); }
    }
    const behind = g.dist - 3;
    g.items = g.items.filter(i => !i.gone && i.z > behind);
    g.obstacles = g.obstacles.filter(o => !o.dead && o.z > behind);
    g.rows = g.rows.filter(r => r.z > behind);
    g.decks = g.decks.filter(s => s.z1 > g.dist - 5);
    if (g.mine && g.dist >= g.mine.z1) { g.mine = null; g.bonus += K.mine.bonus; p.slideT = 0; if (p.glide <= 0) { p.airT = 0; p.base = p.y; } emit('leaveMine', { bonus: K.mine.bonus }); }
    const a = Math.floor(g.dist / cfg.areaLength);
    if (a !== g.area && !g.mine) { g.area = a; emit('area', { index: a % cfg.areas.length }); }
  };
}

root.DD = Object.assign(root.DD || {}, { Rng, Game, PatternGenerator, EventPlanner, KIND, clamp, lerp });
if (typeof module !== 'undefined') module.exports = root.DD;
})(typeof window !== 'undefined' ? window : globalThis);
