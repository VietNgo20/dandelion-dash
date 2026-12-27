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
  crack:   { top: 0.6, half: 0.52, breaks: true },                 // the only thing a stomp smashes: it always has a yellow target on its lid
  hole:    { top: 0.12, half: 0.42, fall: true },
  high:    { top: 1.85, half: 0.55, slide: true },
  full:    { top: 1.75, half: 0.55 },
  grumble: { top: 1.75, half: 0.55 },
  thistle: { top: 0.62, half: 0.5 },
  roller:  { top: 0.62, half: 0.5 },             // rolls towards you during a stampede
  acorn:   { top: 1.75, half: 0.55 },              // drops from the sky during an acorn storm
  cart:    { top: 1.75, half: 0.55 },              // a loaded mine cart rolling towards you
  water:   { top: -9, half: 0, fall: true },       // the river: handled in step, not as an obstacle
  spore:   { top: 1.95, half: 0.55, slide: true }, // a cloud hanging at head height
  crosser: { top: 1.75, half: 0.55 },              // a barrow that rolls in from the side and stops in its lane
  rootLow: { top: 0.55, half: 0.55 },
  rootHigh:{ top: 1.9, half: 0.55, slide: true },
  ford:    { top: -9, half: 0 },                   // scenery: never hit
};
const DEPTH = 0.35;

/* Rows always leave one "safe" lane that moves at most one lane per row and never needs more than one action.
   style is the random event the row belongs to, if any. */
function PatternGenerator(cfg, rng) {
  let safe = 1, n = 0, sinceBreather = 0; const low = () => rng.chance(cfg.course.stomp.share) ? 'crack' : 'low';
  this.at = lane => { safe = lane; };                              // carry on from this lane after a hand-made stretch
  this.next = (d, style) => {
    n++; sinceBreather++;
    const cells = [null, null, null], from = safe, sides = () => [0, 1, 2].filter(l => l !== safe);
    if (rng.chance(style === 'mailRush' ? 0.8 : 0.55 + 0.27 * d)) safe = clamp(safe + (rng.chance(0.5) ? 1 : -1), 0, 2);
    const done = thistle => ({ cells, safe, from, action: cells[safe], thistle: thistle || null });

    if (style === 'coinRain') return done();
    if (style === 'mailRush') {                                    // the lane with the letters stays clear
      for (const l of sides()) if (rng.chance(0.55 + 0.3 * d)) cells[l] = rng.chance(0.7) ? 'full' : low();
      return done();
    }
    if (style === 'acornStorm') {
      for (const l of sides()) if (rng.chance(0.82)) cells[l] = 'acorn';
      if (rng.chance(0.22 + 0.3 * d)) cells[safe] = rng.chance(0.5) ? low() : 'high';
      return done();
    }
    if (style === 'stampede') {
      const wall = rng.chance(0.34 + 0.3 * d);                     // a full line of thistles: jump it
      for (const l of sides()) if (wall || rng.chance(0.8)) cells[l] = 'roller';
      if (wall || rng.chance(0.3)) cells[safe] = 'roller';
      return done();
    }

    if (style === 'mine') {
      for (const l of sides()) { const r = rng.next(); if (r < 0.42) cells[l] = 'cart'; else if (r < 0.72) cells[l] = 'full'; else if (r < 0.9) cells[l] = rng.chance(0.5) ? low() : 'high'; }
      if (rng.chance(0.5 + 0.3 * d)) { const r = rng.next(); cells[safe] = r < 0.45 ? low() : r < 0.85 ? 'high' : 'hole'; }
      return done();
    }

    if (sinceBreather >= 9 && rng.chance(0.4)) { sinceBreather = 0; return done(); }
    let thistle = null;
    if (d > 0.07 && rng.chance(0.12 + 0.12 * d)) {                 // rolls between two lanes: both count as jumpable
      const a = safe === 0 ? 0 : safe === 2 ? 1 : rng.int(2);
      thistle = [a, a + 1]; cells[a] = cells[a + 1] = 'thistle';
    } else if (n > 1 && rng.chance(0.5 + 0.3 * d)) {
      const r = rng.next();
      cells[safe] = r < 0.42 ? low() : r < 0.76 ? 'high' : 'hole';
    }
    let blocked = 0;
    for (const l of [0, 1, 2]) {
      if (l === safe || cells[l]) continue;
      const r = rng.next(), pFull = 0.46 + 0.3 * d;
      if (r < pFull) { cells[l] = d > 0.12 && rng.chance(0.28) ? 'grumble' : 'full'; blocked++; }
      else if (r < pFull + 0.2) cells[l] = rng.chance(0.5) ? low() : 'high';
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
    obstacles: [], items: [], rows: [], decks: [], lifts: [], gusts: [], rivers: [], rafts: [], stomps: 0, chain: 0, rides: 0, rowCount: 0, area: 0, event: null, mine: null, tickets: 0, gems: 0, floor: 0,
    p: { lane: 1, x: 0, fromX: 0, laneT: 1, y: 0, base: 0, airT: -1, slideT: 0, invuln: 0, buffer: 0, shield: false, glide: 0, magnet: 0, boost: 0, falling: 0, peak: cfg.jumpHeight, span: 1, stomp: false, slam: 0, charge: 0, ride: 0, draft: null, wet: 0 },
  });
  let nextRow = cfg.firstRowDistance, lastRow = { z: 0, safe: 1 }, sincePower = 4, uid = 0, zones = [], turn = 0, nextMark = cfg.milestone, topped = false, challenged = -1;
  const emit = (type, data) => g.events.push({ type, ...data });
  /* Difficulty depends only on how long you have been running: it climbs evenly from 0 to 1 over rampSeconds, then stays there.
     Which area you are in, power-ups and events make no difference to it. */
  g.difficulty = () => clamp(g.time / cfg.rampSeconds, 0, 1);
  g.score = () => Math.floor(g.dist + g.bonus) + g.coins * cfg.coinScore;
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
    const d = levelAt(from), into = from % cfg.areaLength, visit = Math.floor((from + K.plan.gapMin) / cfg.areaLength);
    const own = gap === undefined && visit !== challenged && (into > cfg.areaLength * 0.3 || rng.chance(0.4 + 0.5 * d));      // every area has a challenge of its own, once per visit
    const type = own ? 'area' : K.plan.order[turn++ % K.plan.order.length], wait = gap === undefined ? rng.range(K.plan.gapMin, K.plan.gapMax) * lerp(1, 1.7, d) : gap;
    if (type === 'event') return { type, ...planner.plan(from, wait) };
    let z0 = from + wait; const L = cfg.areaLength, wet = own && cfg.areas[g.areaAt(from + wait)].id === 'village', len = speedAt(d) * (wet ? hopTime(d) : rowTime(d)) * ({ decks: K.decks.rowsMax + 1, area: wet ? FORD.rows : (K.challenges[cfg.areas[g.areaAt(from + wait)].id] || {}).rows || 7, chain: 8 }[type] || 5);
    if (z0 % L < 18 && z0 > L) z0 = Math.floor(z0 / L) * L + 18;
    if (z0 % L + len > L - 14) z0 = (Math.floor(z0 / L) + 1) * L + 18;             // never across the gate to a new area
    if (own) challenged = Math.floor(z0 / L);
    return { type, z0 };
  }
  const rowTime = d => lerp(cfg.rowGapStart, cfg.rowGapEnd, d);
  const FORD = K.challenges.village, waterTime = d => jumpTimeAt(d) * FORD.water;             // rafts: seconds over open water, and from one gap to the next
  const hopTime = d => jumpTimeAt(d) + lerp(FORD.restStart, FORD.restEnd, d);                 // a whole jump, then a moment on the raft
  let plan = schedule(0, K.plan.firstAfter);
  g.forceEvent = id => { const e = cfg.events.find(x => x.id === id); plan = { type: 'event', ...e, z0: nextRow, z1: nextRow + speedAt(levelAt(nextRow)) * e.seconds, total: 0, got: 0, started: false }; zones = [plan]; };  // for testing
  g.force = type => { plan = { type, z0: nextRow }; };                                    // for testing: 'decks', 'mouth', 'lift', 'chain' or 'area'
  const jumpArc = (t, peak = cfg.jumpHeight) => 4 * peak * t * (1 - t), spanOf = peak => Math.sqrt(peak / cfg.jumpHeight);      // a higher jump takes longer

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
  const low = () => rng.chance(K.stomp.share) ? 'crack' : 'low', JUMPED = ['low', 'crack', 'hole', 'thistle', 'roller', 'rootLow'];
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
    const free = [0, 1, 2].map(() => []), spots = [];               // somewhere to get up onto a deck from the road next to it
    for (const l of [0, 1, 2]) for (let i = 1; i < S.n - 3; i++) if (![i, i + 1, i + 2].some(q => L[l][q] || fell[l][q]) && [l - 1, l + 1].some(m => L[m] && L[m][i + 1] && L[m][i + 2])) spots.push([l, i]);
    if (spots.length && rng.chance(K.lift.besideDecks)) { const [l, i] = spots[rng.int(spots.length)], gap = zs[i + 1] - zs[i]; for (const q of [i, i + 1, i + 2]) free[l][q] = true; addLift(rng.chance(0.5) ? 'spring' : 'draft', l, zs[i] + gap * 0.3, 0.7); }
    for (let i = 0; i < S.n; i++) {
      const d = levelAt(zs[i]), v = speedAt(d), row = clear(i ? path : from + Math.sign(path - from) * (Math.abs(path - from) > 1 ? 1 : 0), from), quiet = i === 0 || i === S.n - 1; row.deck = true; row.levels = L.map(q => q[i]);
      if (!quiet) for (const l of [0, 1, 2]) if (!fell[l][i] && rng.chance(0.42 + 0.3 * d)) { const r = rng.next(); row.cells[l] = r < 0.46 ? low() : r < 0.88 || L[l][i] ? 'high' : 'hole'; }
      if (!quiet) for (const [a, b] of [[0, 1], [1, 2]]) {         // two road lanes side by side: one of them may be shut
        if ([i - 1, i, i + 1].some(q => L[a][q] || L[b][q])) continue;
        if (open !== a && open !== b || rng.chance(0.5)) open = rng.chance(0.5) ? a : b; if (path === a || path === b) open = path;
        if (rng.chance(0.45 + 0.35 * d)) row.cells[open === a ? b : a] = 'full';
        break;
      }
      for (const l of [0, 1, 2]) if (free[l][i]) row.cells[l] = null;
      row.action = row.cells[row.safe]; addRow(row, zs[i]);
      if (!quiet) for (const l of [0, 1, 2]) if (row.cells[l] !== 'full' && rng.chance(l === path ? 0.9 : L[l][i] ? 0.6 : 0.25)) coinRow(l - 1, zs[i], row.cells[l], v, d);
      const mid = (zs[i] + zs[i + 1]) / 2; sincePower++;
      if (i && L[path][i] === 2 && L[path][i + 1] === 2 && rng.chance(0.4)) addItem(['bun', 'tart', 'pear'][rng.int(3)], path - 1, 0.36, mid);
      else if (i > 1 && L[path][i] && L[path][i] === L[path][i + 1] && sincePower >= cfg.powerUpEveryRows) { sincePower = 0; addItem(['glide', 'magnet', 'shield', 'boost'][rng.int(4)], path - 1, 0.42, mid); }
      else if (!quiet) stamp(path - 1, mid);
      from = row.safe; lastRow = row;
    }
    gen.at(path); nextRow = zs[S.n];
  }

  // ----- stamps that fill Pim's satchel, and the two ways up into the air -----
  function stamp(x, z) { if (rng.chance(K.ride.stampChance)) addItem('stamp', x, 0.4, z); }
  function addLift(kind, lane, z, seconds) {                       // coins show where it takes you
    const d = levelAt(z), v = speedAt(d), L = { id: uid++, kind, lane, x: lane - 1, z, z1: z, area: g.placeAt(z) }; g.lifts.push(L);
    if (kind === 'spring') { const peak = K.lift.bounce, len = v * jumpTimeAt(d) * spanOf(peak); for (let i = 1; i < 9; i++) addItem(i === 4 || i === 5 ? 'stamp' : 'coin', lane - 1, jumpArc(i / 9, peak) + 0.3, z + len * i / 9); }
    else { L.z1 = z + v * seconds; for (let q = z + v * 0.22, i = 0; q < L.z1; q += 1.9, i++) addItem(i % 4 === 3 ? 'stamp' : 'coin', lane - 1, K.lift.draftHeight + 0.3, q); }
  }
  /* n hand-made rows. make(i, from, d) gives { safe, cells }: safe is at most one lane from the last one. */
  function stretch(n, make) {
    const z0 = nextRow;
    for (let i = 0; i < n; i++) {
      const z = nextRow, d = Math.min(1, levelAt(z) + (under(z) ? K.mine.harder : 0)), v = speedAt(levelAt(z)), gap = v * rowTime(levelAt(z)), from = lastRow.safe, m = make(i, from, d, z, gap), row = clear(m.safe, from);
      if (m.cells) row.cells = m.cells; row.action = m.hop ? 'hole' : row.cells[row.safe]; row.hop = !!m.hop; addRow(row, z);
      if (!m.bare && rng.chance(m.hop ? 0.8 : 0.6)) coinRow(row.safe - 1, z, row.action, v, levelAt(z));
      if (!m.bare) stamp(row.safe - 1, z + (m.gap || gap) / 2);
      sincePower++; lastRow = row; nextRow += m.gap || gap;
    }
    gen.at(lastRow.safe); return z0;
  }
  const near = from => { const o = [from - 1, from, from + 1].filter(l => l >= 0 && l < 3); return o[rng.int(o.length)]; };
  const fillers = (safe, d) => [0, 1, 2].map(l => l === safe ? null : rng.chance(0.4 + 0.3 * d) ? 'full' : rng.chance(0.4) ? low() : null);
  function buildLift() {
    const kind = rng.chance(0.5) ? 'spring' : 'draft';
    stretch(kind === 'spring' ? 4 : 5, (i, from, d, z, gap) => { const safe = i ? from : near(from); if (i === 1) addLift(kind, safe, z, K.lift.draftSeconds); return { safe, cells: i ? fillers(safe, d) : null, bare: true }; });
  }

  /* A line of targets in one lane. Each stomp tosses you up just far enough to come down on the next one. You can also jump them one by one or go round. */
  function buildChain() {
    const at = nextRow, n = 4 + rng.int(2) + (levelAt(at) > 0.4 ? 1 : 0), t = l => lerp(K.stomp.chainStart, K.stomp.chainEnd, l); let lane = 1, open = 0;
    stretch(n + 2, (i, from, d, z) => {
      const l = levelAt(z); if (!i) { lane = near(from); open = lane === 1 ? rng.int(2) * 2 : 1; return { safe: lane, bare: true }; }
      if (i > n) return { safe: lane, bare: true };
      return { safe: lane, bare: true, gap: i < n ? speedAt(l) * t(l) : undefined, cells: [0, 1, 2].map(q => q === lane ? 'crack' : q !== open && rng.chance(0.3 + 0.3 * d) ? 'full' : null) };
    });
    const line = g.obstacles.filter(o => o.kind === 'crack' && o.z >= at && o.lane === lane && !o.dead).slice(-n);
    line.forEach((o, i) => { o.nth = i + 1; o.of = n; if (i === n - 1) return; const l = levelAt(o.z), gap = line[i + 1].z - o.z; o.hop = gap / speedAt(l) * K.stomp.chainHop; const s = o.hop / jumpTimeAt(l); for (let k = 1; k < 4; k++) addItem('coin', lane - 1, jumpArc(k / 4 / K.stomp.chainHop, cfg.jumpHeight * s * s) + 0.4, o.z + gap * k / 4); });
    return at;
  }

  // ----- one challenge for each area -----
  const scene = (kind, lane, z, extra) => { const o = { id: uid++, kind, lane, x: lane - 1, y: 0, z, area: g.placeAt(z), row: null, dead: false, ...extra }; g.obstacles.push(o); return o; };
  const CHALLENGE = {
    /* The brook swallows the road for the whole stretch. Short rafts float one after another with open water between them: land, then jump
       again. The next raft is in the same lane or the one beside it, so you can steer across while you are in the air. */
    ford() {
      const n = K.challenges.village.rows, S = [], last = n - 2;     // rows 1 to last are the gaps; row 0 and the final row are dry land
      const at = stretch(n, (i, from, d, z) => {
        const l = levelAt(z), v = speedAt(l), hop = i > 0 && i <= last;
        const safe = !hop || i === 1 || i === last ? from : i === 2 ? 1 : rng.chance(0.5 + 0.2 * d) ? near(from) : from;      // the second raft is in the middle, within reach of every lane
        S.push({ safe, from, z, w: v * waterTime(l), d }); return { safe, hop, gap: v * hopTime(l) };
      });
      const z0 = S[1].z - S[1].w / 2, z1 = S[last].z + S[last].w / 2, raft = (lane, i) => g.rafts.push({ id: uid++, lane, x: lane - 1, z0: S[i].z + S[i].w / 2, z1: S[i + 1].z - S[i + 1].w / 2 });
      g.rivers.push({ z0, z1, area: g.placeAt(z0) });
      for (let i = 1; i < last; i++) {
        if (i === 1) { for (const l of [0, 1, 2]) raft(l, i); continue; }
        raft(S[i].safe, i); const also = [0, 1, 2].filter(l => l !== S[i].safe && Math.abs(l - S[i].from) < 2 && (i + 1 === last || Math.abs(l - S[i + 1].safe) < 2));
        if (also.length && rng.chance(0.5 - 0.25 * S[i].d)) raft(also[rng.int(also.length)], i);         // sometimes a choice of two
      }
      return at;
    },
    spores() {
      return stretch(6, (i, from, d) => { if (i === 5) return { safe: from }; const safe = near(from); return { safe, cells: [0, 1, 2].map(l => { const q = rng.next(); return l === safe ? (q < 0.55 + 0.25 * d ? 'spore' : null) : q < 0.5 ? 'spore' : q < 0.72 + 0.2 * d ? 'full' : null; }) }; });
    },
    gusts() {                                                       // the wind moves you one lane over unless you are rolling
      let stay = 1, dir = 0;
      return stretch(7, (i, from, d, z) => {
        if (i % 3 === 1 && i < 6) { dir = from === 0 ? 1 : from === 2 ? -1 : rng.chance(0.5) ? 1 : -1; stay = from; g.gusts.push({ z, dir, area: g.placeAt(z) }); return { safe: from, bare: true }; }
        if (i % 3 === 2) { const safe = stay + dir, cells = [0, 1, 2].map(l => l === stay ? null : l === safe ? (rng.chance(0.25 + 0.35 * d) ? low() : null) : 'full'); return { safe, cells }; }
        const safe = near(from); return { safe, cells: i === 6 ? null : fillers(safe, d) };
      });
    },
    crossing() {
      return stretch(6, (i, from, d) => {
        if (i === 5) return { safe: from }; const safe = near(from), both = rng.chance(0.35 + 0.5 * d), one = [0, 1, 2].filter(l => l !== safe)[rng.int(2)];
        return { safe, cells: [0, 1, 2].map(l => l === safe ? (rng.chance(0.15 + 0.3 * d) ? low() : null) : both || l === one ? 'crosser' : null) };
      });
    },
    roots() {                                                       // one arm across the whole road: no way round it
      return stretch(6, (i, from, d) => { const k = rng.chance(0.5) ? 'rootLow' : 'rootHigh'; return i === 5 || i % 2 && !rng.chance(0.35 + 0.6 * d) ? { safe: near(from) } : { safe: from, cells: [k, k, k] }; });
    },
    drums() { const at = buildChain(); buildChain(); return at; },    // two lines of targets one after the other
    convoy() {                                                      // a string of carts takes a whole lane for a while
      let t = 1;
      return stretch(8, (i, from, d, z, gap) => {
        if (i % 4 === 0) { t = from === 1 ? rng.int(2) * 2 : rng.chance(0.5) ? 1 : 2 - from; return { safe: from }; }
        const lanes = [from - 1, from, from + 1].filter(l => l >= 0 && l < 3 && l !== t), safe = lanes[rng.int(lanes.length)], cells = fillers(safe, d * 0.6); cells[t] = 'cart'; if (rng.chance(0.2 + 0.3 * d)) cells[safe] = rng.chance(0.5) ? low() : 'high';
        if (i % 4 < 3) for (const q of [0.34, 0.67]) scene('cart', t, z + gap * q);
        if (i % 4 === 1) scene('ford', t, z, { signal: gap * 2 }); return { safe, cells };
      });
    },
  };
  function buildChallenge(at) {
    const c = K.challenges[at]; if (!c) return; const z0 = CHALLENGE[c.id](), z1 = lastRow.z - (lastRow.z - z0) * 0.1;
    zones.push({ ...c, seconds: 0, z0, z1, total: 0, got: 0, started: false, own: true });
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
    g.obstacles.length = g.items.length = g.rows.length = g.decks.length = g.lifts.length = g.gusts.length = g.rivers.length = g.rafts.length = 0; zones = []; g.event = null;
    g.mine = { z0: g.dist, z1: Infinity, end: g.dist + len, stage: 0 };
    p.lane = o.lane; p.x = p.fromX = o.lane - 1; p.laneT = 1; p.slideT = 0; p.y = 2.4; fall(); p.invuln = Math.max(p.invuln, 0.6);
    lastRow = clear(o.lane, o.lane); lastRow.z = g.dist; gen.at(o.lane); nextRow = g.dist + g.speed * 1.5; plan = { type: 'convoy', z0: g.dist + len * 0.14 };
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
    else if (type === 'lift') { buildLift(); plan = schedule(nextRow); }
    else if (type === 'chain') { buildChain(); plan = schedule(nextRow); }
    else if (type === 'area') { buildChallenge(cfg.areas[g.areaAt(nextRow)].id); plan = schedule(nextRow); }
    else if (type === 'convoy') { buildChallenge('mine'); plan = { type: 'mineDecks', z0: nextRow + 20 }; }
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
      else stamp(x, mid);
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
    if (g.state !== 'run' || p.glide > 0 || p.draft) return;
    if (p.airT >= 0) { p.buffer = 0.16; return; }
    p.slideT = 0; leap(cfg.jumpHeight, p.y); emit('jump');
  };
  g.slide = () => {
    if (g.state !== 'run' || p.glide > 0) return;
    if (p.draft) { p.draft.left = true; p.draft = null; fall(); }
    const air = p.airT >= 0; if (air) p.stomp = true;              // straight down into a roll, smashing a target underneath
    p.slideT = cfg.slideTime + (air ? 0.12 : 0); emit(air ? 'dive' : 'slide');
  };
  g.ride = () => {                                                 // Pim carries you: score counts double and one crash is forgiven
    if (g.state !== 'run' || p.charge < K.ride.need || p.ride > 0) return false;
    p.charge = 0; p.ride = K.ride.seconds; g.rides++; emit('ride'); return true;
  };
  function leap(peak, base) { p.airT = 0; p.peak = peak; p.span = spanOf(peak); p.base = base; p.stomp = false; }
  function fall() { p.airT = 0.5; p.peak = cfg.jumpHeight; p.span = 1; p.base = p.y - cfg.jumpHeight; }         // from the top of a jump
  function stomped(o) {
    const first = g.time - (p.stompedAt || -9) > 1.1; p.stompedAt = g.time; g.chain = first ? 1 : g.chain + 1; o.dead = true; g.stomps++;
    const whole = o.of && (p.inLine = o.nth === 1 ? 1 : (p.inLine || 0) + 1) === o.of && o.nth === o.of; if (whole) g.bonus += K.stomp.chainBonus;
    emit('stomp', { x: o.x, y: o.y, z: o.z, kind: o.kind, chain: g.chain, whole });
    for (let i = 0; i < K.stomp.coins; i++) addItem('coin', o.lane - 1, 0.3, g.dist + g.speed * (0.1 + i * 0.05), { pop: true });
    if (!o.hop) { p.slam = K.stomp.grace; return; }
    const s = o.hop / g.jumpTime(); p.slideT = p.slam = p.buffer = 0; leap(cfg.jumpHeight * s * s, o.y); p.lane = o.lane; p.fromX = p.x; p.laneT = 0;      // up again, and down on the next one
  }

  function collect(it) {
    if (it.kind === 'coin') g.coins++;
    else if (it.kind === 'gem') { g.coins += K.mine.gemCoins; g.gems++; }
    else if (it.kind === 'ticket') g.tickets++;
    else if (it.kind === 'seed') { g.coins += cfg.seedCoins; g.bonus += cfg.seedScore; g.foods++; }
    else if (it.kind === 'glide') { p.glide = cfg.glideTime; p.airT = -1; p.slideT = 0; p.stomp = false; p.draft = null; if (!g.mine) skyCoins(); }
    else if (it.kind === 'magnet') p.magnet = cfg.magnetTime;
    else if (it.kind === 'shield') p.shield = true;
    else if (it.kind === 'boost') p.boost = cfg.boostTime;
    else if (it.kind === 'stamp') { if (p.ride <= 0 && p.charge < K.ride.need && ++p.charge === K.ride.need) emit('rideReady'); }
    else if (it.kind === 'letter') { g.bonus += cfg.letterScore; it.ev.got++; }
    else { g.bonus += cfg.foodScore; g.foods++; }
    emit('collect', { kind: it.kind, x: it.x, y: it.y, z: it.z });
  }

  function hits(o) {
    if (p.glide > 0) return false;                               // picking up a glide lifts you clear, even right in front of something
    const k = KIND[o.kind], y = p.y - o.y;                        // height above whatever the obstacle stands on
    if (Math.abs(p.x - o.x) > k.half || y >= (k.breaks && p.stomp ? K.stomp.reach : k.top) || y < -0.5) return false;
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
    const prev = g.dist, raw = g.dist + g.bonus + g.coins * cfg.coinScore; g.dist += g.speed * dt;
    while (nextRow < g.dist + cfg.viewDistance) spawnRow();

    if (p.laneT < 1) { p.laneT = Math.min(1, p.laneT + dt / (cfg.laneChangeTime * g.jumpTime() / cfg.jumpTime)); const t = p.laneT, x = lerp(p.fromX, p.lane - 1, t * (2 - t)), was = laneOf(p.x), to = laneOf(x);
      if (to !== was && p.glide <= 0 && g.heightAt(to, g.dist) > p.y + K.decks.step) { p.lane = was; p.fromX = p.x; p.laneT = 0; emit('bump', { dir: Math.sign(to - was) }); }      // the side of a deck: you bounce back into your lane
      else p.x = x;
    }
    p.buffer = Math.max(0, p.buffer - dt); p.invuln = Math.max(0, p.invuln - dt);
    if (p.slideT > 0 && (p.slideT -= dt) <= 0) { p.slideT = 0; emit('slideEnd'); }
    p.slam = Math.max(0, p.slam - dt);
    if (p.ride > 0 && p.glide <= 0 && (p.ride -= dt) <= 0) { p.ride = 0; p.invuln = Math.max(p.invuln, 0.8); emit('powerEnd', { kind: 'ride' }); }
    for (const w of g.gusts) {
      if (!w.told && w.z - g.dist < g.speed * 1.5) { w.told = true; emit('gustSoon', { dir: w.dir }); }
      if (!w.done && g.dist >= w.z) { w.done = true; const held = p.slideT > 0 || p.glide > 0 || p.ride > 0; if (!held) { const l = clamp(p.lane + w.dir, 0, 2); if (l !== p.lane) { p.lane = l; p.fromX = p.x; p.laneT = 0; } } emit('gust', { dir: w.dir, held }); }
    }
    if (p.magnet > 0) p.magnet = Math.max(0, p.magnet - dt);
    if (p.boost > 0 && (p.boost -= dt) <= 0) { p.boost = 0; p.invuln = Math.max(p.invuln, 0.9); emit('powerEnd', { kind: 'boost' }); }
    const floor = g.floor = g.heightAt(laneOf(p.x), g.dist), land = () => { p.airT = -1; p.y = floor; if (p.stomp) { p.stomp = false; p.slam = Math.max(p.slam, K.stomp.grace); emit('slam'); } else emit('land'); if (p.buffer > 0) { p.buffer = 0; g.jump(); } };
    let draft = null;
    if (p.glide <= 0) for (const q of g.lifts) {
      if (q.lane !== laneOf(p.x)) continue;
      if (q.kind === 'draft') { if (g.dist >= q.z && g.dist < q.z1 && !q.left) draft = q; }
      else if (!q.used && g.dist >= q.z - 0.2 && prev < q.z + 0.6 && p.y - floor < 0.75) { q.used = true; const strong = p.stomp || p.slam > 0; p.slideT = p.slam = 0; p.buffer = 0; leap(strong ? K.lift.strongBounce : K.lift.bounce, floor); q.hit = g.time; emit('bounce', { x: q.x, z: q.z, strong }); }
    }
    if (draft && draft !== p.draft) { p.airT = -1; p.slideT = 0; p.stomp = false; emit('draft', { x: draft.x }); }
    p.draft = draft;
    if (p.glide > 0) {
      p.glide -= dt; p.y = lerp(p.y, Math.max(cfg.glideHeight, floor + 0.55), 1 - Math.exp(-dt * 7));
      if (p.glide <= 0) { p.glide = 0; fall(); p.invuln = Math.max(p.invuln, 1.1); emit('powerEnd', { kind: 'glide' }); }
    } else if (draft) p.y = lerp(p.y, floor + K.lift.draftHeight, 1 - Math.exp(-dt * 7));
    else if (p.stomp && p.airT >= 0) { p.y -= K.stomp.speed * dt; if (p.y <= floor) land(); }
    else if (p.airT >= 0) {
      p.airT += dt / (g.jumpTime() * p.span); const y = p.base + jumpArc(p.airT, p.peak);
      if (y <= floor && p.airT > 0.5) land();
      else { if (y < floor) p.base += floor - y; p.y = Math.max(y, floor); }                 // jumping while running up a ramp
    } else if (floor < p.y - 0.42) { fall(); emit('drop'); }                                  // ran off the edge
    else p.y = floor > p.y ? Math.min(floor, p.y + (g.speed * 0.4 + 6) * dt) : Math.max(floor, p.y - (g.speed * 0.4 + 6) * dt);

    const river = g.rivers.find(w => g.dist >= w.z0 && g.dist < w.z1);
    const wet = river && p.airT < 0 && !p.draft && p.glide <= 0 && p.boost <= 0 && p.invuln <= 0 && !g.rafts.some(r => g.dist > r.z0 - 0.5 && g.dist < r.z1 + 0.5 && Math.abs(r.x - p.x) < 0.62);
    p.wet = wet ? p.wet + dt : 0;
    if (p.wet > FORD.grace) {                                       // a jump pressed a moment too late still counts
      p.wet = 0;
      const at = { x: p.x, z: g.dist, kind: 'water' };
      if (p.ride <= 0 && !p.shield) { g.state = 'dying'; p.falling = 0; g.cause = 'water'; emit('hit', { fall: true, ...at }); return; }
      const lane = laneOf(p.x); g.rafts.push({ id: uid++, lane, x: lane - 1, z0: g.dist - 1, z1: river.z1 + 1, rescue: true });        // saved: you are tossed up and come down on a raft that lasts to the far bank
      p.lane = lane; p.fromX = p.x; p.laneT = 0; p.slideT = 0; leap(cfg.jumpHeight, 0); p.invuln = 1.1; if (p.ride > 0) { p.ride = 0; emit('rideBreak', at); } else { p.shield = false; emit('shieldBreak', at); }
    }
    for (const o of g.obstacles) {
      if (o.kind === 'thistle') o.x = o.base + Math.sin(g.time * 2.2 + o.phase) * 0.5;
      if (o.kind === 'crosser') { const s = o.lane === 1 ? (o.row.safe === 0 ? 1 : -1) : o.lane - 1; o.side = s; o.x = o.lane - 1 + s * Math.max(0, (o.z - g.dist) / g.speed - 0.5) * 2.6; }      // parked half a second before you get there
      if (o.kind === 'spore' && !o.open && o.z - g.dist < g.speed * 0.95) { o.open = g.time; emit('puff', { x: o.x, z: o.z }); }
      if (o.kind === 'acorn' && !o.landed && o.z - g.dist < g.speed * 0.5) { o.landed = true; emit('thud', { x: o.x, z: o.z }); }
      if (o.kind === 'mouth') {
        if (!o.told && o.z - g.dist < g.speed * K.mine.warnSeconds) { o.told = true; emit('mouth', { lane: o.lane }); }
        if (!o.dead && prev < o.z && g.dist >= o.z && p.glide <= 0 && laneOf(p.x) === o.lane) { enterMine(o); return; }
        continue;
      }
      if (o.kind === 'crack' && !o.told && o.z - g.dist < g.speed * 1.5) { o.told = true; if (o.lane === p.lane) emit('target', { x: o.x, z: o.z }); }
      if (o.dead || o.z - DEPTH > g.dist || o.z + DEPTH < prev || !hits(o)) continue;
      if (p.boost > 0) { o.dead = true; emit('smash', { x: o.x, z: o.z, kind: o.kind }); continue; }
      if ((p.stomp || p.slam > 0) && KIND[o.kind].breaks) { stomped(o); continue; }
      if (p.invuln > 0) continue;
      if (p.ride > 0) { p.ride = 0; p.invuln = 1.1; o.dead = true; emit('rideBreak', { x: o.x, z: o.z, kind: o.kind }); continue; }
      if (p.shield) { p.shield = false; p.invuln = 1.1; o.dead = true; emit('shieldBreak', { x: o.x, z: o.z, kind: o.kind }); continue; }
      g.state = 'dying'; p.falling = 0; g.cause = o.kind; emit('hit', { fall: !!KIND[o.kind].fall, x: o.x, z: o.z, kind: o.kind });
      return;
    }
    const cy = p.y + 0.35;
    for (const it of g.items) {
      const dz = it.z - g.dist;
      if (p.magnet > 0 && (it.kind === 'coin' || it.kind === 'letter' || it.kind === 'stamp') && dz < 9 && dz > -1) {
        const k = 1 - Math.exp(-dt * 11); it.x = lerp(it.x, p.x, k); it.y = lerp(it.y, cy, k); it.z = lerp(it.z, g.dist + 0.2, k * 0.6);
      }
      if (Math.abs(it.z - g.dist) < 0.65 && Math.abs(it.x - p.x) < 0.55 && Math.abs(it.y - cy) < 0.75) { it.gone = true; collect(it); }
    }
    const behind = g.dist - 3;
    g.items = g.items.filter(i => !i.gone && i.z > behind);
    g.obstacles = g.obstacles.filter(o => !o.dead && o.z > behind);
    g.rows = g.rows.filter(r => r.z > behind); g.lifts = g.lifts.filter(q => q.z1 > behind); g.gusts = g.gusts.filter(w => w.z > behind); g.rivers = g.rivers.filter(w => w.z1 > behind); g.rafts = g.rafts.filter(r => r.z1 > behind);
    g.decks = g.decks.filter(s => s.z1 > g.dist - 5);
    if (g.mine && g.dist >= g.mine.z1) { g.mine = null; g.bonus += K.mine.bonus; p.slideT = 0; if (p.glide <= 0) leap(cfg.jumpHeight, p.y); emit('leaveMine', { bonus: K.mine.bonus }); }
    if (p.ride > 0) g.bonus += Math.max(0, g.dist + g.bonus + g.coins * cfg.coinScore - raw);
    const a = Math.floor(g.dist / cfg.areaLength);
    if (a !== g.area && !g.mine) { g.area = a; emit('area', { index: a % cfg.areas.length }); }
  };
}

root.DD = Object.assign(root.DD || {}, { Rng, Game, PatternGenerator, EventPlanner, KIND, clamp, lerp });
if (typeof module !== 'undefined') module.exports = root.DD;
})(typeof window !== 'undefined' ? window : globalThis);
