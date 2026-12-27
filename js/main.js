/* Glue: loading, input, screens, saving, and turning game events into sound, particles and expressions. */
{
const $ = id => document.getElementById(id), cfg = DD.config, KEY = 'dandelion-dash-v1';
const save = Object.assign({ best: 0, bestDist: 0, coins: 0, music: 0.8, sfx: 0.9, seenHint: false }, (() => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } })());
const store = () => { try { localStorage.setItem(KEY, JSON.stringify(save)); } catch { /* private mode: play without saving */ } };
const art = {}, audio = new DD.Audio(DD.soundList, save), meta = new DD.Meta(save, DD.meta);
let R, shop, questT = 0, game, screen = 'load', last = 0, acc = 0, moodT = 0, mood = '', chain = 0, chainT = 0, stepAt = 0, countdown = 0, beat = false;
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const fmt = n => Math.floor(n).toLocaleString('en-US');

function show(name) {
  screen = name; document.body.dataset.screen = name;
  for (const s of document.querySelectorAll('.screen')) s.hidden = s.id !== 'scr-' + name;
  $('hud').hidden = !(name === 'play' || name === 'pause'); audio.setDuck(name === 'pause' ? 0.35 : 1);
  const f = document.querySelector(`#scr-${name} .main`); if (f) f.focus({ preventScroll: true });
}
function setMood(m, t = 1.1) { if (mood !== m) { mood = m; $('face').src = `art/face_${m}.png`; } moodT = t; }
function toast(text, sub) { const t = $('toast'); t.innerHTML = ''; const b = document.createElement('b'); b.textContent = text; t.append(b); if (sub) { const s = document.createElement('span'); s.textContent = sub; t.append(s); } t.classList.remove('go'); void t.offsetWidth; t.classList.add('go'); }

function newDay() { const n = meta.roll(); store(); return n; }
function toMenu() { const late = newDay(); game = new DD.Game(cfg, 11); R.reset(0, 21); R.setMenuMood(null); $('best').textContent = fmt(save.best); $('bank').textContent = fmt(save.coins); audio.tempo(1); R.setStage(''); shop.dress(); shop.counts(); show('menu'); if (late) toastMenu(late); }
function toastMenu(n) { const s = $('say'); s.textContent = `Rewards from ${n} finished quest${n > 1 ? 's' : ''} were added for you`; s.hidden = false; setTimeout(() => { s.hidden = true; }, 3200); }
function start() {
  const seed = (Date.now() ^ (Math.random() * 1e9)) >>> 0; newDay(); meta.startRun(); questT = 0; $('say').hidden = true; game = new DD.Game(cfg, seed); R.reset(0, seed); acc = 0; beat = false; chain = 0; stepAt = 0; mood = ''; setMood('normal', 0);
  $('powers').innerHTML = ''; $('event').hidden = true; show('play'); toast(cfg.areas[0].title, 'Best ' + fmt(save.best));
  $('hint').hidden = save.seenHint; if (!save.seenHint) setTimeout(() => { $('hint').hidden = true; save.seenHint = true; store(); }, 5200);
}
function pause() { if (screen === 'play' && game.state === 'run') { syncSliders(); show('pause'); } }
function resume() { if (screen === 'pause') { countdown = 0.6; show('play'); } }
function over() {
  const s = game.score(), best = s > save.best; if (game.tickets) meta.state.tickets += game.tickets; save.best = Math.max(save.best, s); save.bestDist = Math.max(save.bestDist, Math.floor(game.dist)); save.coins += game.coins; meta.endRun(); store();
  $('o-title').textContent = best ? 'New best run!' : ['So close!', 'Ready for a rematch?', 'That one hurt'][Math.floor(Math.random() * 3)];
  $('o-score').textContent = fmt(s); $('o-best').textContent = fmt(save.best);
  $('o-coins').textContent = fmt(game.coins); $('o-dist').textContent = fmt(game.dist); $('o-food').textContent = fmt(game.foods);
  audio.tempo(1); audio.play(best ? 'best' : 'over'); show('over');
  R.portrait($('o-face'), `koro_${best ? 'proud' : 'hit'}_0`); shop.counts();
  const ready = meta.ready() + meta.passReady(), b = $('o-quests'); b.hidden = !ready; b.textContent = ready > 1 ? `Collect ${ready} rewards` : 'Collect your reward';
}
function syncSliders() { for (const e of document.querySelectorAll('input[data-set]')) e.value = Math.round(save[e.dataset.set] * 100); }

const POWER = { glide: ['Dandelion glide', 'glideTime'], magnet: ['Coin magnet', 'magnetTime'], shield: ['Acorn shield'], boost: ['Pepper boost', 'boostTime'] }, RIDE = cfg.course.ride;
const COUNTS = { jump: 'jumps', slide: 'rolls', dive: 'rolls', area: 'gates', stomp: 'smashes', ride: 'rides', bounce: 'lifts', draft: 'lifts', leaveMine: 'mines' };
function tally(e) {                                                // what the quests keep track of
  if (COUNTS[e.type]) meta.count(COUNTS[e.type]);
  if (e.type === 'stomp') meta.best('combo', e.chain);
  if (e.type === 'eventEnd' && e.won) { meta.count('events'); if (e.ev.own) meta.count('tests'); }
  else if (e.type === 'smash' && e.kind === 'crack') meta.count('smashes');
  else if (e.type === 'collect') { if (e.kind === 'coin') meta.count('coins'); else if (e.kind === 'gem') meta.count('coins', cfg.course.mine.gemCoins); else if (e.kind === 'ticket') return; else if (e.kind === 'seed') { meta.count('coins', cfg.seedCoins); meta.count('snacks'); } else if (POWER[e.kind]) meta.count('powers'); else if (e.kind !== 'letter' && e.kind !== 'stamp') meta.count('snacks'); }
}
function shards(e) { R.burst('fx_shard', e.x, (e.y || 0) + 0.35, 0.1, 9, { sx: 6, up: 5, g: 9, ttl: 0.7, k: 0.24 }); R.burst('fx_spark', e.x, (e.y || 0) + 0.4, 0.1, 6, { sx: 4, up: 4, ttl: 0.5, k: 0.22 }); }
function handle(e) {
  const p = game.p; tally(e);
  if (e.type === 'jump') { audio.play('jump'); R.squash(-0.16); R.burst('fx_puff', p.x, p.y + 0.05, 0, 5, { sx: 2.4, up: 1, g: 1, ttl: 0.4, k: 0.24 }); }
  else if (e.type === 'land') { audio.play('land', 1, 0.8); R.squash(0.24); R.burst('fx_puff', p.x, p.y + 0.05, 0, 6, { sx: 3.4, up: 0.8, g: 1, ttl: 0.42, k: 0.26 }); }
  else if (e.type === 'slide') { audio.play('slide'); R.burst('fx_puff', p.x, p.y + 0.05, 0, 6, { sx: 3, up: 0.8, g: 1, ttl: 0.5, k: 0.26 }); }
  else if (e.type === 'dive') audio.play('dive');
  else if (e.type === 'slam') { audio.play('stomp', 1.15, 0.7); R.squash(0.34); R.shake(5); R.burst('fx_puff', p.x, p.y + 0.05, 0, 10, { sx: 5, up: 1, g: 1, ttl: 0.45, k: 0.3 }); }
  else if (e.type === 'stomp') {
    audio.play('stomp', 1, 0.8); audio.play('crack', 1 + Math.min(e.chain - 1, 7) * 0.07); R.squash(0.34); R.shake(8); setMood('proud', 1.2); shards(e); save.smashed = (save.smashed || 0) + 1;
    if (e.whole) { toast('Perfect line!', '+' + cfg.course.stomp.chainBonus); audio.play('fanfare', 1.15, 0.6); } else if (e.chain > 2) toast(`Smash x${e.chain}`);
  }
  else if (e.type === 'target') { if ((save.smashed || 0) < 5) toast('Yellow target!', 'Jump, then swipe down'); }
  else if (e.type === 'bounce') { audio.play('bounce', e.strong ? 1.18 : 1); R.squash(-0.28); setMood('happy', 1.4); R.burst('fx_puff', e.x, 0.2, 0, 8, { sx: 4, up: 2, g: 2, ttl: 0.45, k: 0.28 }); if (e.strong) toast('Super bounce!'); }
  else if (e.type === 'draft') { audio.play('draft'); setMood('happy', 1.4); R.burst('fx_leaf', e.x, 0.3, 0, 8, { sx: 3, up: 5, g: 1, ttl: 0.8, k: 0.2 }); }
  else if (e.type === 'gustSoon') { audio.play('gust', 1, 0.7); R.wind(e.dir, 2.1); toast(e.dir > 0 ? 'Wind to the right' : 'Wind to the left', 'Roll to hold your lane'); }
  else if (e.type === 'gust') { audio.play('gust', 1.25); R.shake(e.held ? 2 : 6); setMood(e.held ? 'proud' : 'scared', 1.2); }
  else if (e.type === 'puff') audio.play('puff', 0.9 + Math.random() * 0.2, 0.6);
  else if (e.type === 'rideReady') { audio.play('ready'); toast('Pim is ready!', matchMedia('(pointer: coarse)').matches ? 'Tap twice to call' : 'Tap twice or press E'); }
  else if (e.type === 'ride') { audio.play('ride'); toast('Pim express!', 'Score x2'); setMood('proud', 2.2); R.squash(-0.2); R.burst('fx_spark', p.x, 0.6, 0, 14, { sx: 5, up: 4, ttl: 0.7, k: 0.26 }); }
  else if (e.type === 'rideBreak') { audio.play('shield'); audio.play('smash', 1.1, 0.7); R.shake(10); setMood('scared', 1.4); toast('Pim took the hit!'); R.burst('fx_puff', p.x, 0.5, 0, 12, { sx: 6, up: 4, ttl: 0.6, k: 0.32 }); }
  else if (e.type === 'lane') audio.play('lane', 0.95 + Math.random() * 0.15);
  else if (e.type === 'collect') {
    if (e.kind === 'coin') { chain = chainT > 0 ? Math.min(chain + 1, 12) : 0; chainT = 0.45; audio.play('coin', 1 + chain * 0.035, 0.8); R.burst('fx_spark', e.x, e.y + 0.1, 0.1, 4, { sx: 2.6, up: 2.4, ttl: 0.4, k: 0.17 }); $('coins').parentNode.classList.remove('pop'); void $('coins').offsetWidth; $('coins').parentNode.classList.add('pop'); }
    else if (e.kind === 'letter') { chain = chainT > 0 ? Math.min(chain + 1, 12) : 0; chainT = 0.7; audio.play('letter', 1 + chain * 0.03, 0.8); R.burst('fx_heart', e.x, e.y + 0.3, 0.1, 2, { sx: 2, up: 2.2, g: 3, ttl: 0.5, k: 0.16 }); }
    else if (e.kind === 'stamp') { audio.play('letter', 1.5, 0.55); R.burst('fx_spark', e.x, e.y + 0.1, 0.1, 3, { sx: 2.4, up: 2.4, ttl: 0.4, k: 0.16 }); }
    else if (e.kind === 'gem') { chain = chainT > 0 ? Math.min(chain + 1, 12) : 0; chainT = 0.7; audio.play('letter', 1.25 + chain * 0.03, 0.8); R.burst('fx_spark', e.x, e.y + 0.1, 0.1, 7, { sx: 3.4, up: 3, ttl: 0.5, k: 0.22 }); }
    else if (e.kind === 'ticket') { audio.play('reveal'); setMood('happy', 2); toast('Capsule ticket!', 'Yours when the run ends'); R.burst('fx_spark', e.x, e.y + 0.2, 0, 16, { sx: 5, up: 4, ttl: 0.8, k: 0.28 }); }
    else if (POWER[e.kind]) { audio.play('power'); if (e.kind === 'glide') audio.play('glide'); toast(POWER[e.kind][0]); setMood(e.kind === 'boost' ? 'proud' : 'happy', 1.8); R.burst('fx_spark', e.x, e.y + 0.2, 0, 14, { sx: 5, up: 4, ttl: 0.7, k: 0.26 }); if (e.kind === 'glide') R.burst('fx_seed', e.x, 1, 0, 12, { sx: 5, up: 2.5, g: 0.6, ttl: 1.4, k: 0.24 }); }
    else { audio.play('food'); setMood('happy', 1.4); R.react('koro_collect', 0.45); R.burst('fx_heart', p.x, 1.2, 0, 4, { sx: 2, up: 2, g: 2, ttl: 0.8, k: 0.22 }); toast(e.kind === 'seed' ? 'Golden seed!' : { bun: 'Honey bun', tart: 'Berry tart', pear: 'Dewy pear' }[e.kind], '+' + (e.kind === 'seed' ? cfg.seedScore : cfg.foodScore)); }
  } else if (e.type === 'smash') { if (e.kind === 'crack') shards(e); audio.play('smash'); R.shake(8); R.burst('fx_puff', e.x, 0.5, 0.2, 10, { sx: 6, up: 4, ttl: 0.5, k: 0.34 }); setMood('proud'); }
  else if (e.type === 'shieldBreak') { audio.play('shield'); audio.play('smash', 1.2, 0.6); R.shake(9); setMood('scared', 1.3); R.burst('fx_leaf', p.x, 0.7, 0, 14, { sx: 6, up: 4, ttl: 0.8, k: 0.22 }); }
  else if (e.type === 'hit') { audio.play(e.fall ? 'fall' : 'hit'); if (e.kind === 'water') { audio.play('puff', 0.8); R.burst('fx_drop', p.x, 0.2, 0, 16, { sx: 4, up: 5, base: 1, g: 9, ttl: 0.7, k: 0.2 }); } R.shake(e.fall ? 4 : 16); setMood(e.fall ? 'scared' : 'annoyed', 9); if (navigator.vibrate) try { navigator.vibrate(60); } catch { /* not allowed */ } if (!e.fall) R.burst('fx_puff', p.x, 0.4, 0, 9, { sx: 5, up: 3, ttl: 0.5, k: 0.32 }); }
  else if (e.type === 'event') { audio.play(e.ev.id === 'chase' ? 'rumble' : 'event'); toast(e.ev.title, e.ev.hint); setMood({ coinRain: 'happy', mailRush: 'happy' }[e.ev.id] || 'scared', 2); if (e.ev.id === 'chase') R.shake(14); }
  else if (e.type === 'eventEnd') { if (e.won && e.ev.bonus) { toast({ mailRush: 'Delivered!', chase: 'Got away!' }[e.ev.id] || 'Made it!', '+' + e.ev.bonus); audio.play('best', 1.15, 0.5); setMood('proud', 2); R.burst('fx_spark', p.x, 1, 0, 12, { sx: 5, up: 4, ttl: 0.7, k: 0.26 }); } }
  else if (e.type === 'thud') { audio.play('thud', 0.95 + Math.random() * 0.15, 0.8); R.shake(5); R.burst('fx_puff', e.x, 0.1, e.z - game.dist, 7, { sx: 4, up: 2, g: 3, ttl: 0.5, k: 0.36 }); }
  else if (e.type === 'milestone') { audio.play('mile'); toast(fmt(e.metres) + ' m', 'Keep going'); setMood('proud', 1.6); }
  else if (e.type === 'topSpeed') { audio.play('mile', 1.12); toast('Top speed!', 'It will not get any faster'); setMood('proud', 2); }
  else if (e.type === 'area') { R.areaChanged(e.index); audio.play('gate'); toast(cfg.areas[e.index].title); setMood('happy', 1.6); }
  else if (e.type === 'bump') { audio.play('thud', 1.5, 0.5); R.shake(4); R.burst('fx_puff', p.x + e.dir * 0.4, p.y + 0.5, 0, 4, { sx: 2, up: 1, g: 2, ttl: 0.35, k: 0.22 }); }
  else if (e.type === 'mouth') { audio.play('event', 0.85); toast('Crystal Mine', ['Left lane', 'Middle lane', 'Right lane'][e.lane] + ' to go down'); }
  else if (e.type === 'enterMine') { R.setUnder(game.mine, game.dist); audio.play('gate', 0.7); audio.play('rumble', 1.3, 0.6); toast('Crystal Mine', 'Find the way out'); setMood('scared', 1.6); }
  else if (e.type === 'leaveMine') { R.setUnder(null, game.dist); audio.play('gate', 1.1); toast('Daylight!', '+' + e.bonus); setMood('happy', 2); R.burst('fx_spark', p.x, 0.8, 0, 14, { sx: 5, up: 4, ttl: 0.7, k: 0.26 }); }
  else if (e.type === 'over') over();
}

function hud() {
  const p = game.p; $('score').textContent = fmt(game.score()); $('dist').textContent = fmt(game.dist) + ' m'; $('coins').textContent = fmt(game.coins);
  for (const k in POWER) {
    let el = $('pw-' + k); const v = k === 'shield' ? (p.shield ? 1 : 0) : p[k] / cfg[POWER[k][1]];
    if (v > 0 && !el) { el = document.createElement('div'); el.id = 'pw-' + k; el.className = 'pw'; el.innerHTML = `<img src="art/icon_${k}.png" alt="${POWER[k][0]}"><i></i>`; $('powers').append(el); }
    if (el) { if (v <= 0) el.remove(); else el.style.setProperty('--v', v); }
  }
  const b = $('b-ride'), full = p.charge >= RIDE.need, on = p.ride > 0; b.style.setProperty('--v', on ? p.ride / RIDE.seconds : p.charge / RIDE.need); b.classList.toggle('ready', full && !on); b.classList.toggle('on', on); b.disabled = !full || on; $('ride-x').hidden = !on;
  const ev = game.event, box = $('event');
  box.hidden = !ev; if (ev) { $('ev-name').textContent = ev.title.replace(/!$/, ''); $('ev-info').textContent = ev.id === 'mailRush' ? `${ev.got} / ${ev.total}` : ev.bonus ? '+' + ev.bonus : ''; box.style.setProperty('--left', DD.clamp((ev.z1 - game.dist) / (ev.z1 - ev.z0), 0, 1)); }
  audio.tempo(DD.lerp(1, 1.12, DD.clamp((game.speed - cfg.startSpeed) / (cfg.maxSpeed - cfg.startSpeed), 0, 1)));
}

const STEP = 1 / 120;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000 || 0); last = now;
  if (screen !== 'load' && !frame.hold) tick(dt);
}
function tick(dt) {
  const live = screen === 'play';
  if (live) {
    if (countdown > 0) countdown -= dt;
    else {
      acc += dt; while (acc >= STEP) { game.step(STEP); acc -= STEP; }
      const ev = game.events.splice(0); ev.forEach(handle);
      const p = game.p; chainT -= dt; if ((moodT -= dt) < 0 && game.state === 'run') setMood('normal', 0);
      if (game.state === 'run' && p.airT < 0 && p.glide <= 0 && p.slideT <= 0 && game.dist > stepAt) { stepAt = game.dist + 1.86; audio.play('step', 0.92 + Math.random() * 0.16, 0.5); if (Math.random() < 0.5) R.burst('fx_puff', p.x, p.y + 0.03, -0.1, 1, { sx: 1, up: 0.5, g: 0.5, ttl: 0.35, k: 0.17 }); }
      if (!beat && save.best > 0 && game.state === 'run' && game.score() > save.best) { beat = true; toast('New best!', 'Keep going'); setMood('proud', 2.4); audio.play('gate'); }
      meta.travelled(game.dist); if ((questT -= dt) < 0) { questT = 0.5; const q = game.state === 'run' && meta.justDone(); if (q) { toast('Quest done!', q.text); audio.play('claim'); setMood('proud', 2); questT = 2; } }
      hud();
    }
    if (screen === 'play') R.frame(game, dt, false);
  } else if (['menu', 'settings', 'capsules', 'wardrobe', 'quests'].includes(screen)) { R.frame(game, dt, true); shop.tick(dt, screen); }
  else if (screen === 'over') R.frame(game, dt, false);
}

// ----- input: a swipe fires as soon as it is long enough. One touch changes lane once at most, however far or whichever way it goes on;
// lift the finger to change lane again. Jumping or rolling can still follow in the same touch. -----
let touch = null;
addEventListener('pointerdown', e => { audio.unlock(); if (screen === 'play' && !e.target.closest('button')) touch = { id: e.pointerId, x: e.clientX, y: e.clientY, dir: '', moved: false, x0: e.clientX, y0: e.clientY, at: e.timeStamp }; });
addEventListener('pointermove', e => {
  if (!touch || e.pointerId !== touch.id || screen !== 'play') return;
  const dx = e.clientX - touch.x, dy = e.clientY - touch.y, side = Math.abs(dx) > Math.abs(dy);
  const dir = side ? 'side' : dy < 0 ? 'up' : 'down';
  if (Math.max(Math.abs(dx), Math.abs(dy)) < (!side && dir === touch.dir ? 130 : 26)) return;      // jumping twice in one touch needs a long drag
  if (!side) dy < 0 ? game.jump() : game.slide();
  else if (!touch.moved) { touch.moved = true; game.move(Math.sign(dx)); }
  touch.x = e.clientX; touch.y = e.clientY; if (!side) touch.dir = dir;
});
/* Two quick taps in about the same place call Pim. A swipe never counts as a tap. */
let tap = null;
addEventListener('pointerup', e => {
  if (!touch || e.pointerId !== touch.id || screen !== 'play') return;
  const still = !touch.moved && !touch.dir && Math.hypot(e.clientX - touch.x0, e.clientY - touch.y0) < 22 && e.timeStamp - touch.at < 260;
  if (still && tap && e.timeStamp - tap.at < 340 && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 90) { tap = null; game.ride(); } else tap = still ? { x: e.clientX, y: e.clientY, at: e.timeStamp } : null;
});
for (const t of ['pointerup', 'pointercancel']) addEventListener(t, e => { if (touch && e.pointerId === touch.id) touch = null; });
addEventListener('keydown', e => {
  audio.unlock(); if (e.target.matches('input')) return;
  const k = e.key.toLowerCase();
  if (screen === 'play') {
    if (e.repeat) return;
    const act = { arrowleft: () => game.move(-1), a: () => game.move(-1), arrowright: () => game.move(1), d: () => game.move(1), arrowup: game.jump, w: game.jump, ' ': game.jump, arrowdown: game.slide, s: game.slide, e: game.ride, escape: pause, p: pause }[k];
    if (act) { e.preventDefault(); act(); }
  } else if (screen === 'pause' && (k === 'escape' || k === 'p')) resume();
});
const click = (id, fn) => $(id).addEventListener('click', () => { audio.unlock(); audio.play('button'); fn(); });
click('b-play', start); click('b-settings', () => { syncSliders(); show('settings'); }); click('b-back', toMenu); click('b-pause', pause); click('b-resume', resume);
$('b-ride').addEventListener('click', () => { audio.unlock(); if (screen === 'play') game.ride(); $('b-ride').blur(); });
click('b-restart', () => { bank(); start(); }); click('b-menu', () => { bank(); toMenu(); }); click('b-retry', start); click('b-menu2', toMenu);
function bank() { save.coins += game.coins; meta.state.tickets += game.tickets; save.best = Math.max(save.best, game.score()); meta.travelled(game.dist); meta.endRun(); store(); }       // leaving mid-run still keeps what was collected
for (const e of document.querySelectorAll('input[data-set]')) e.addEventListener('input', () => { save[e.dataset.set] = e.value / 100; audio.unlock(); audio.apply(); store(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); audio.suspend(document.hidden); });
addEventListener('resize', () => R && R.resize());

// ----- loading -----
const cut = window.createImageBitmap ? (im, x, y, w, h) => createImageBitmap(im, x, y, w, h)
  : (im, x, y, w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(im, -x, -y); return c; };
let done = 0;
const sheets = Array.from({ length: DD.sheetCount }, (_, i) => new Promise((ok, bad) => { const im = new Image(); im.onload = () => { $('bar').style.width = (++done / DD.sheetCount * 90) + '%'; ok(im); }; im.onerror = () => bad('the artwork'); im.src = `art/sheet_${i}.png`; }));
Promise.all(sheets)
  .then(ims => Promise.all(Object.entries(DD.sprites).map(async ([n, [i, x, y, w, h]]) => { art[n] = await cut(ims[i], x, y, w, h); })))
  .then(() => { R = new DD.Renderer($('view'), art, cfg); R.resize(); R.setReduced(reduced.matches); reduced.addEventListener('change', e => R.setReduced(e.matches)); shop = new DD.Shop({ meta, save, store, audio, show, renderer: () => R, onBack: toMenu }); toMenu(); DD.debug = { meta, shop, toMenu, store, get game() { return game; }, start, R, show, save, art, hold: v => { frame.hold = v; }, advance: (sec, each) => { for (let t = 0; t < sec; t += 1 / 60) { if (each) each(game); tick(1 / 60); } } }; })
  .catch(n => { console.error(n); $('load-text').textContent = 'The artwork did not load. Reload the page to try again.'; });
requestAnimationFrame(frame);
}
