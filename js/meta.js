/* Everything that carries over between runs: capsules, the wardrobe, quests and the reward pass.
   Pure rules with no drawing, so tools/test_meta.js can check them. All numbers come from meta.json. Nothing here costs real money. */
(function (root) {
'use strict';
const pad = n => String(n).padStart(2, '0');
const dayKey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;                    // the player's own midnight
const weekKey = d => dayKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() - (d.getDay() + 6) % 7));     // the Monday of that week
const hash = s => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
const RARITIES = ['common', 'rare', 'epic', 'legendary'], STATS = ['metres', 'coins', 'jumps', 'rolls', 'events', 'powers', 'snacks', 'gates', 'smashes', 'rides', 'lifts', 'mines', 'tests', 'longest', 'combo'], BEST = ['longest', 'combo'];      // BEST: the best single run counts, not the total

root.DD.Meta = function (save, M, { now = () => new Date(), random = Math.random } = {}) {
  const T = this, s = save.meta = Object.assign({ own: {}, worn: {}, tickets: M.gacha.startTickets, shards: 0, dry: 0, pulls: 0, day: { key: '', list: [], bonus: false }, week: { key: '', list: [] }, xp: 0, claimed: 0 }, save.meta);
  const byId = Object.fromEntries(M.items.map(i => [i.id, i])), pool = M.items.filter(i => !i.passOnly), defs = { day: M.quests.daily, week: M.quests.weekly };
  let run = {}; const fresh = () => { run = Object.fromEntries(STATS.map(k => [k, 0])); }; fresh();
  T.state = s; T.item = id => byId[id]; T.items = M.items; T.rarities = RARITIES;

  function give(r) {
    if (r.coins) save.coins += r.coins; if (r.tickets) s.tickets += r.tickets; if (r.shards) s.shards += r.shards; if (r.xp) s.xp += r.xp;
    if (r.item) s.own[r.item] = 1;
    return r;
  }

  // ----- capsules -----
  T.owns = id => !!s.own[id];
  T.complete = () => pool.every(i => s.own[i.id]);
  T.untilSure = () => M.gacha.pity - s.dry;                       // draws left before a legendary is certain
  T.cost = n => n === 1 ? (s.tickets >= 1 ? { tickets: 1 } : { coins: M.gacha.price }) : s.tickets >= 10 ? { tickets: 10 } : { coins: M.gacha.priceTen };
  T.canDraw = n => { const c = T.cost(n); return !T.complete() && (c.tickets ? s.tickets >= c.tickets : save.coins >= c.coins); };
  function drawOne() {
    s.pulls++; s.dry++;
    let kind = 'common';
    if (s.dry >= M.gacha.pity) kind = 'legendary';
    else { let n = random() * RARITIES.reduce((a, r) => a + M.gacha.odds[r], 0); for (const r of RARITIES) { kind = r; if ((n -= M.gacha.odds[r]) < 0) break; } }
    if (kind === 'legendary') s.dry = 0;
    const list = pool.filter(i => i.rarity === kind), item = list[Math.floor(random() * list.length)], isNew = !s.own[item.id];
    const shards = isNew ? 0 : M.gacha.shardsForRepeat[kind];
    if (isNew) s.own[item.id] = 1; else s.shards += shards;
    return { item, isNew, shards };
  }
  T.draw = n => {
    if (!T.canDraw(n)) return null;
    const c = T.cost(n); if (c.tickets) s.tickets -= c.tickets; else save.coins -= c.coins;
    return Array.from({ length: n }, drawOne);
  };
  T.craftCost = id => M.gacha.craftCost[byId[id].rarity];
  T.canCraft = id => !!byId[id] && !byId[id].passOnly && !s.own[id] && s.shards >= T.craftCost(id);
  T.craft = id => { if (!T.canCraft(id)) return false; s.shards -= T.craftCost(id); s.own[id] = 1; return true; };

  // ----- wardrobe -----
  T.wear = id => { const i = byId[id]; if (!i || !s.own[id]) return false; if (s.worn[i.slot] === id) delete s.worn[i.slot]; else s.worn[i.slot] = id; return true; };
  T.look = () => { const o = {}; for (const k in s.worn) if (byId[s.worn[k]] && s.own[s.worn[k]]) o[k] = byId[s.worn[k]]; return o; };

  // ----- quests -----
  const need = q => defs[q.set].find(d => d.id === q.id);
  function choose(set, key, n, skip = []) {                          // the first one always comes from the newer moves
    const rng = root.DD.Rng(hash(set + key)), left = defs[set].filter(d => !skip.includes(d.id)), list = [], first = left.filter(d => d.fresh);
    if (n > 0 && first.length) { const d = first[rng.int(first.length)]; left.splice(left.indexOf(d), 1); list.push({ set, id: d.id, have: 0, claimed: false }); }
    while (list.length < n && left.length) list.push({ set, id: left.splice(rng.int(left.length), 1)[0].id, have: 0, claimed: false });
    return list;
  }
  const amount = q => { const d = need(q); return Math.min(d.goal, BEST.includes(d.stat) ? Math.max(q.have, run[d.stat]) : q.have + run[d.stat]); };
  T.quest = q => { const d = need(q), have = Math.floor(amount(q)); return { text: d.text.replace('{n}', d.goal.toLocaleString('en-US')), goal: d.goal, have, done: have >= d.goal, claimed: q.claimed, reward: M.quests[q.set === 'day' ? 'dailyReward' : 'weeklyReward'] }; };
  function settle(set) {                                           // new day or week: hand over anything finished but not collected
    let n = 0; for (const q of s[set].list) if (need(q) && !q.claimed && T.quest(q).done) { T.claim(q); n++; } return n;
  }
  /* Starts a new day or week when the date has moved forward. Winding the clock back never does anything. Returns how many rewards were handed over. */
  T.roll = () => {
    const d = now(), dk = dayKey(d), wk = weekKey(d); let paid = 0;
    if (dk > s.day.key) { paid += settle('day'); s.day = { key: dk, list: choose('day', dk, M.quests.perDay), bonus: false }; }
    if (wk > s.week.key) { paid += settle('week'); s.week = { key: wk, list: choose('week', wk, M.quests.perWeek) }; }
    if (s.questVersion !== M.quests.version) {                       // the list of quests was updated: finished ones are paid, started ones stay, untouched ones are drawn again, and a set without a fresh one gets one extra
      for (const set of ['day', 'week']) { paid += settle(set); const keep = s[set].list.filter(q => need(q) && (q.claimed || q.have > 0)); s[set].list = keep.concat(choose(set, s[set].key + 'v' + M.quests.version, Math.max(M.quests[set === 'day' ? 'perDay' : 'perWeek'] - keep.length, keep.some(q => need(q).fresh) ? 0 : 1), keep.map(q => q.id))); }
      s.questVersion = M.quests.version;
    }
    for (const set of ['day', 'week']) s[set].list = s[set].list.filter(need);                                 // a quest removed from meta.json
    return paid;
  };
  T.claim = q => {
    const v = T.quest(q); if (!v.done || q.claimed) return null;
    q.claimed = true; const got = { ...give(v.reward) };
    if (q.set === 'day' && !s.day.bonus && s.day.list.every(k => k.claimed)) { s.day.bonus = true; give(M.quests.allDailyReward); got.tickets = (got.tickets || 0) + M.quests.allDailyReward.tickets; got.bonus = true; }
    return got;
  };
  T.untilReset = set => { const d = now(), e = new Date(d.getFullYear(), d.getMonth(), d.getDate() + (set === 'day' ? 1 : 7 - (d.getDay() + 6) % 7)); return e - d; };
  T.ready = () => [...s.day.list, ...s.week.list].filter(q => !q.claimed && T.quest(q).done).length;

  // ----- what happens during a run -----
  T.startRun = fresh;
  T.count = (stat, n = 1) => { run[stat] += n; };
  T.best = (stat, n) => { run[stat] = Math.max(run[stat], n); };
  T.travelled = m => { run.metres = run.longest = m; };
  T.justDone = () => { for (const q of [...s.day.list, ...s.week.list]) if (!q.told && !q.claimed && T.quest(q).done) { q.told = true; return T.quest(q); } return null; };
  T.endRun = () => { for (const q of [...s.day.list, ...s.week.list]) q.have = amount(q); fresh(); };

  // ----- reward pass: one free track, no season and no end date -----
  const per = M.pass.xpPerLevel;
  T.level = () => Math.floor(s.xp / per);
  T.levelXp = () => s.xp % per;
  T.rewardAt = n => n > M.pass.levels ? M.pass.beyond : M.pass.special[n] || M.pass.cycle[(n - 1) % M.pass.cycle.length];
  T.passReady = () => T.level() - s.claimed;
  T.claimPass = () => {
    const sum = { coins: 0, tickets: 0, shards: 0, items: [], levels: 0 };
    while (s.claimed < T.level()) { const r = give(T.rewardAt(++s.claimed)); sum.levels++; for (const k of ['coins', 'tickets', 'shards']) sum[k] += r[k] || 0; if (r.item) sum.items.push(r.item); }
    return sum;
  };
};
if (typeof module !== 'undefined') module.exports = root.DD;
})(typeof window !== 'undefined' ? window : globalThis);
