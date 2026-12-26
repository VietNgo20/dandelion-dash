/* Music and effects through Web Audio, with a plain <audio> fallback when files cannot be fetched (file://). */
(function () {
'use strict';
const LOOP = 60.952381, LEAD = 0.05;
DD.Audio = function (names, settings) {
  const A = this, buf = {}; let ctx = null, music = null, musicGain, sfxGain, el = null;
  A.unlock = () => {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    ctx = new AC(); musicGain = ctx.createGain(); sfxGain = ctx.createGain(); musicGain.connect(ctx.destination); sfxGain.connect(ctx.destination); A.apply();
    for (const n of names) fetch(`audio/${n}.mp3`).then(r => { if (!r.ok) throw 0; return r.arrayBuffer(); }).then(b => ctx.decodeAudioData(b)).then(b => { buf[n] = b; if (n === 'music') startMusic(); })
      .catch(() => { if (n === 'music') { el = new window.Audio('audio/music.mp3'); el.loop = true; el.volume = settings.music * 0.5; el.play().catch(() => {}); } else buf[n] = null; });
  };
  function startMusic() { if (music) return; music = ctx.createBufferSource(); music.buffer = buf.music; music.loop = true; music.loopStart = LEAD; music.loopEnd = LEAD + LOOP; music.connect(musicGain); music.start(); }
  A.apply = () => { if (ctx) { musicGain.gain.setTargetAtTime(settings.music * 0.55 * (A.duck || 1), ctx.currentTime, 0.12); sfxGain.gain.value = settings.sfx; } if (el) el.volume = settings.music * 0.5; };
  A.setDuck = v => { A.duck = v; A.apply(); };
  A.tempo = v => { if (music && Math.abs(music.playbackRate.value - v) > 0.004) music.playbackRate.setTargetAtTime(v, ctx.currentTime, 0.6); };      // the tune hurries along with you
  A.play = (n, rate = 1, vol = 1) => {
    if (!ctx || !settings.sfx) return;
    if (buf[n]) { const s = ctx.createBufferSource(), g = ctx.createGain(); s.buffer = buf[n]; s.playbackRate.value = rate; g.gain.value = vol; s.connect(g); g.connect(sfxGain); s.start(); }
    else if (buf[n] === null) { const e = new window.Audio(`audio/${n}.mp3`); e.volume = settings.sfx * vol; e.play().catch(() => {}); }
  };
  A.suspend = v => { if (ctx) v ? ctx.suspend() : ctx.resume(); };
};
})();
