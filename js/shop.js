/* The capsule, wardrobe and quest screens. The rules are in meta.js; this only shows them and passes clicks on. */
(function () {
'use strict';
DD.Shop = function ({ meta, save, store, audio, show, renderer, onBack }) {
  const T = this, M = DD.meta, $ = id => document.getElementById(id), fmt = n => Math.floor(n).toLocaleString('en-US'), calm = matchMedia('(prefers-reduced-motion: reduce)');
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; };
  const icon = { coins: 'coin_0', tickets: 'page_ticket', shards: 'page_shard' }, cap = w => w[0].toUpperCase() + w.slice(1);
  let slot = 'hat', picked = null, page = 'quests', busy = false, sayT = 0, clock = 0;

  const say = text => { const s = $('say'); s.textContent = text; s.hidden = true; void s.offsetWidth; s.hidden = false; clearTimeout(sayT); sayT = setTimeout(() => { s.hidden = true; }, 2200); };
  const prize = r => [r.coins && `${fmt(r.coins)} coins`, r.tickets && `${r.tickets} ticket${r.tickets > 1 ? 's' : ''}`, r.shards && `${r.shards} shards`, r.xp && `${r.xp} XP`, r.item && meta.item(r.item).name].filter(Boolean);
  const press = (e, fn, sound = 'button') => e.addEventListener('click', () => { audio.unlock(); if (sound) audio.play(sound); fn(); });
  const setDot = (d, n) => { d.hidden = !n; d.textContent = n; };
  function counts() {
    const v = { coins: save.coins, tickets: meta.state.tickets, shards: meta.state.shards };
    for (const e of document.querySelectorAll('[data-show]')) e.textContent = fmt(v[e.dataset.show]);
    setDot($('d-capsules'), meta.complete() ? 0 : meta.state.tickets); setDot($('d-quests'), meta.ready() + meta.passReady());
    setDot($('pages').children[0].lastChild, meta.ready()); setDot($('pages').children[1].lastChild, meta.passReady());
  }
  T.counts = counts;
  const changed = () => { store(); counts(); };

  // ----- capsules -----
  function capsules() {
    const all = meta.complete();
    for (const n of [1, 10]) { const c = meta.cost(n), kind = c.tickets ? 'tickets' : 'coins', b = $('draw' + n); b.disabled = busy || !meta.canDraw(n); b.innerHTML = `Open ${n}<span><img src="art/${icon[kind]}.png" alt="${kind}">${fmt(c[kind])}</span>`; }
    const o = M.gacha.odds, sum = meta.rarities.reduce((a, r) => a + o[r], 0);
    $('odds').innerHTML = all ? 'You have every piece. Nothing left to open!' : `<div>${meta.rarities.map(r => `<span data-r="${r}"><b>${cap(r)}</b> ${+(o[r] / sum * 100).toFixed(1)}%</span>`).join('')}</div>Legendary guaranteed within ${meta.untilSure()} more`;
    counts();
  }
  let pods = [], timers = [], last = null;
  function open(n) {
    if (busy) return; const got = meta.draw(n); if (!got) return; store(); busy = true; capsules();
    audio.play('crank'); const m = $('machine'); m.classList.remove('go'); void m.offsetWidth; m.classList.add('go');
    setTimeout(() => {
      const box = $('pods'); box.innerHTML = ''; box.className = n === 1 ? 'one' : ''; $('reveal').hidden = false; $('b-nice').textContent = 'Open'; $('b-wear').hidden = true; last = n === 1 ? got[0] : null;
      pods = got.map((g, i) => { const p = el('div', 'pod', `<img src="art/page_cap_${g.item.rarity}.png" alt="${g.item.rarity} capsule">`); p.dataset.r = g.item.rarity; p.firstChild.style.animationDelay = i * 0.05 + 's'; box.append(p); return { p, g, open: false }; });
      timers = pods.map((q, i) => setTimeout(() => reveal(q), calm.matches ? 0 : n === 1 ? 1450 : 900 + i * 230)); $('b-nice').focus({ preventScroll: true });
    }, calm.matches ? 0 : 860);
  }
  function reveal(q) {
    if (q.open) return; q.open = true; const { p, g } = q, r = g.item.rarity;
    p.innerHTML = `<canvas></canvas><b>${g.item.name}</b><small>${g.isNew ? cap(r) : `+${g.shards} shards`}</small>${g.isNew ? '<em>New</em>' : ''}`; p.classList.add('open'); renderer().thumb(p.firstChild, g.item);
    audio.play(r === 'legendary' ? 'fanfare' : r === 'epic' ? 'reveal' : 'claim', 1, pods.length > 1 && r !== 'legendary' ? 0.6 : 1);
    if (pods.every(k => k.open)) { $('b-nice').textContent = 'Nice!'; $('b-wear').hidden = !last || meta.state.worn[g.item.slot] === g.item.id; }
  }
  function closeReveal() { if (pods.some(q => !q.open)) { timers.forEach(clearTimeout); pods.forEach(reveal); return; } $('reveal').hidden = true; busy = false; capsules(); $('draw1').focus({ preventScroll: true }); }
  press($('draw1'), () => open(1)); press($('draw10'), () => open(10)); press($('b-nice'), closeReveal);
  press($('b-wear'), () => { const i = last.item; if (meta.state.worn[i.slot] !== i.id) meta.wear(i.id); closeReveal(); dress(); changed(); slot = i.slot; picked = i.id; T.open('wardrobe'); });
  $('pods').addEventListener('click', () => { if (pods.some(q => !q.open)) closeReveal(); });

  // ----- wardrobe -----
  const dress = () => renderer().setLook(meta.look()); T.dress = dress;
  function wardrobe() {
    for (const b of $('slots').children) b.setAttribute('aria-selected', b.dataset.slot === slot);
    renderer().setStage(slot === 'trail' ? 'trail' : 'turn');
    const list = meta.items.filter(i => i.slot === slot), grid = $('grid'); grid.innerHTML = '';
    if (!list.some(i => i.id === picked)) picked = meta.state.worn[slot] || null;
    for (const i of list) {
      const own = meta.owns(i.id), b = el('button', 'piece' + (own ? '' : ' no'), `<canvas></canvas>${i.name}${own ? '' : '<img src="art/page_lock.png" alt="Locked">'}`); b.dataset.r = i.rarity; b.dataset.id = i.id; b.setAttribute('aria-pressed', meta.state.worn[slot] === i.id); grid.append(b); renderer().thumb(b.firstChild, i);
      press(b, () => { picked = i.id; if (own) { meta.wear(i.id); changed(); } preview(i, own); wardrobe(); const again = grid.querySelector(`[data-id="${i.id}"]`); if (again) again.focus({ preventScroll: true }); });
    }
    about(); counts();
  }
  function preview(i, own) { const look = meta.look(); if (!own) look[i.slot] = i; renderer().setLook(look); }      // locked pieces can be tried on here
  function about() {
    const box = $('about'), i = picked && meta.item(picked); box.innerHTML = ''; delete box.dataset.r;
    if (!i) { box.append(el('div', '', '<span>Tap a piece to put it on. Tap locked pieces to try them.</span>')); return; }
    const own = meta.owns(i.id), on = meta.state.worn[i.slot] === i.id; box.dataset.r = i.rarity;
    box.append(el('div', '', `<b>${i.name}</b><span>${cap(i.rarity)}${own ? on ? ', wearing it' : '' : i.passOnly ? ', from the reward pass' : ', trying it on'}</span>`));
    if (own) return;
    if (i.passOnly) { const b = el('button', 'small', `Level ${Object.keys(M.pass.special).find(k => M.pass.special[k].item === i.id)}`); press(b, () => { page = 'pass'; T.open('quests'); }); box.append(b); return; }
    const b = el('button', 'small', `Make <img src="art/page_shard.png" alt="shards"> ${fmt(meta.craftCost(i.id))}`); b.disabled = !meta.canCraft(i.id);
    press(b, () => { if (!meta.craft(i.id)) return; if (meta.state.worn[i.slot] !== i.id) meta.wear(i.id); audio.play('reveal'); dress(); changed(); wardrobe(); say(`${i.name} is yours!`); }, null); box.append(b);
  }
  for (const b of $('slots').children) press(b, () => { slot = b.dataset.slot; picked = null; dress(); wardrobe(); $('grid').parentNode.scrollTop = 0; });

  // ----- quests and pass -----
  const left = ms => { const m = Math.max(1, Math.ceil(ms / 60000)), d = Math.floor(m / 1440), h = Math.floor(m % 1440 / 60); return d ? `${d}d ${h}h` : h ? `${h}h ${m % 60}m` : `${m}m`; };
  function questList(set, title) {
    const f = document.createDocumentFragment(); f.append(el('div', 'head', `<h3>${title}</h3><span data-left="${set}">New ones in ${left(meta.untilReset(set))}</span>`));
    for (const q of meta.state[set].list) {
      const v = meta.quest(q), row = el('div', 'quest' + (v.claimed ? ' got' : ''), `<p>${v.text}</p><div class="meter" style="--v:${v.have / v.goal}"><i></i></div><div class="prize">${prize(v.reward).map(t => `<span>${t}</span>`).join('')}</div>`), side = el('div', 'side');
      if (v.claimed) side.textContent = 'Collected'; else if (!v.done) side.textContent = `${fmt(v.have)} / ${fmt(v.goal)}`;
      else { const b = el('button', 'small', 'Collect'); press(b, () => { const got = meta.claim(q); if (!got) return; changed(); quests(); say((got.bonus ? 'All three done! ' : '') + '+' + prize(got).join(', +')); }, 'claim'); side.append(b); }
      row.append(side); f.append(row);
    }
    return f;
  }
  function quests() {
    for (const b of $('pages').children) b.setAttribute('aria-selected', b.dataset.page === page);
    const box = $('page'); box.innerHTML = '';
    if (page === 'quests') { box.append(questList('day', 'Today')); box.append(el('p', 'note', meta.state.day.bonus ? 'Bonus ticket collected. Well run!' : `Collect all three for a bonus ticket.`)); box.append(questList('week', 'This week')); }
    else pass(box);
    counts();
  }
  function pass(box) {
    const n = meta.level(), max = M.pass.levels, ready = meta.passReady();
    box.append(el('div', 'lvl', `<strong>Level ${n}</strong><div class="meter" style="--v:${meta.levelXp() / M.pass.xpPerLevel}"><i></i></div><span>${meta.levelXp()} / ${M.pass.xpPerLevel} XP</span>`));
    const b = el('button', 'small', ready ? `Collect ${ready} reward${ready > 1 ? 's' : ''}` : 'Finish quests to earn XP'); b.id = 'claimpass'; b.disabled = !ready;
    press(b, () => { const s = meta.claimPass(); changed(); quests(); say(s.items.length ? `New: ${s.items.map(i => meta.item(i).name).join(' and ')}!` : '+' + prize(s).join(', +')); audio.play(s.items.length ? 'fanfare' : 'claim'); }, null); box.append(b);
    const track = el('div'); track.id = 'track'; const to = Math.max(max, n + 1);
    for (let i = 1; i <= Math.min(to, max); i++) {
      const r = meta.rewardAt(i), k = ['coins', 'tickets', 'shards'].find(x => r[x]), it = r.item && meta.item(r.item), s = el('div', 'step' + (it ? ' item' : '') + (i <= meta.state.claimed ? ' done' : i <= n ? ' ready' : ''), `<small>Level ${i}</small>${it ? '<canvas></canvas>' + it.name : `<img src="art/${icon[k]}.png" alt="${k}">${fmt(r[k])}`}`); track.append(s); if (it) requestAnimationFrame(() => renderer().thumb(s.querySelector('canvas'), it));
    }
    box.append(track); box.append(el('p', 'note', `The pass is free and never ends. Past level ${max}, every level gives ${prize(M.pass.beyond).join(' and ')}.`));
    const next = track.children[Math.min(meta.state.claimed, max - 1)]; requestAnimationFrame(() => { if (page === 'pass' && next && meta.state.claimed > 6) box.scrollTop = next.offsetTop - box.offsetTop - 160; });
  }
  for (const b of $('pages').children) press(b, () => { page = b.dataset.page; quests(); $('page').scrollTop = 0; });

  const fill = { capsules, wardrobe, quests };
  T.open = name => { $('say').hidden = true; if (name !== 'wardrobe') renderer().setStage('empty'); show(name); fill[name](); };
  T.openQuests = () => { page = meta.ready() || !meta.passReady() ? 'quests' : 'pass'; T.open('quests'); };
  T.back = () => { if (!$('reveal').hidden) { closeReveal(); return; } if (busy) return; picked = null; renderer().setStage(''); dress(); onBack(); };
  T.tick = (dt, screen) => { if (screen !== 'quests' || (clock += dt) < 20) return; clock = 0; if (meta.roll()) store(); for (const e of document.querySelectorAll('[data-left]')) e.textContent = `New ones in ${left(meta.untilReset(e.dataset.left))}`; };
  press($('b-capsules'), () => T.open('capsules')); press($('b-wardrobe'), () => T.open('wardrobe')); press($('b-quests'), T.openQuests); press($('o-quests'), T.openQuests);
  for (const b of document.querySelectorAll('.back')) press(b, T.back);
  addEventListener('keydown', e => { if (e.key === 'Escape' && fill[document.body.dataset.screen]) T.back(); });
};
})();
