// Marsh Flight: ducks rise out of the marsh in pairs and you get three shells per pair.
// The dog shows off what you hit and laughs at what got away. Ten ducks a round; hit
// enough to go on, and every round they fly faster. Moving targets are judged where
// they were when you fired (lagMs before the shot arrived), not where they are now.
// Shoot the dog and it gets angry with you.
//
// Every 8 rounds, two specials (marsh_special.js): round 4, 12, 20... is a boss, an emu that
// runs about the marsh and charges at you; round 8, 16, 24... is a ghost round, where the
// ghosts of the ducks you've bagged come back and you wrangle them with a held stream.
'use strict';

const marshArt = (() => {
  const load = (name) => { const im = new Image(); im.src = '/static/art/marsh/' + name; return im; };
  const art = { bg: load('bg.jpg'), dogLaugh: load('dog_laugh.png'), dogAngry: load('dog_angry.png'),
    dogHolding: [null, load('dog_holding_one.png'), load('dog_holding.png')], // by ducks hit
    fly: [], hit: null, fall: null };
  // duck sprites are optional (drawn by hand until they exist); sprites.json says what's there
  fetch('/static/art/marsh/sprites.json').then((r) => r.json()).then((m) => {
    for (let i = 0; i < (m.duck_fly || 0); i++) art.fly.push(load('duck_fly-' + i + '.png'));
    if (m.duck_hit) art.hit = load('duck_hit.png');
    if (m.duck_fall) art.fall = load('duck_fall.png');
  }).catch(() => {});
  return art;
})();

// alpha of an image at a fractional position (u, v in 0..1), for hit tests on a sprite's outline
const alphaMaps = new Map();
function alphaAt(im, u, v) {
  if (u < 0 || u >= 1 || v < 0 || v >= 1) return 0;
  let m = alphaMaps.get(im);
  if (!m) {
    const c = document.createElement('canvas');
    c.width = im.naturalWidth || im.width; c.height = im.naturalHeight || im.height; // (Image or ImageBitmap)
    const g = c.getContext('2d');
    g.drawImage(im, 0, 0);
    m = { w: c.width, h: c.height, data: g.getImageData(0, 0, c.width, c.height).data };
    alphaMaps.set(im, m);
  }
  return m.data[(Math.floor(v * m.h) * m.w + Math.floor(u * m.w)) * 4 + 3] / 255;
}

const MARSH = {
  field: 0.665,   // where the marsh meets the tree line in bg.jpg, as a fraction of height
  duckW: 0.085,   // duck width as a fraction of screen width
  shells: 3,
  perRound: 10,
};

function marshFlight(opts) {
  opts = opts || {};
  const art = marshArt;
  const ready = (im) => im && im.complete && im.naturalWidth > 0;
  // positions are in "u": 1u = screen width on both axes, so speeds are the same either way
  const fieldU = () => (MARSH.field * H) / W;
  const topU = () => (0.06 * H) / W;

  let round = opts.round || 1, bagged = opts.bagged || 0, special = null, score = 0, shells = MARSH.shells, tally = [], ducks = [];
  let phase = 'intro', phaseT = 0, last = 0, banner = '', dog = null;
  const popups = [];

  const need = () => Math.min(9, 6 + Math.floor((round - 1) / 2));
  const speed = () => 0.17 * (1 + 0.13 * (round - 1));
  const fleeAfter = () => Math.max(4, 7 - 0.4 * (round - 1));

  function setPhase(p, text) { phase = p; phaseT = 0; banner = text || ''; }
  const kind = () => (round % 8 === 4 ? 'emu' : round % 8 === 0 ? 'ghost' : 'ducks');
  const introText = () => (kind() === 'emu' ? 'Round ' + round + ': BOSS!' : kind() === 'ghost' ? 'Round ' + round + ': GHOSTS!' : 'Round ' + round);
  // what the special rounds need from this one
  const host = {
    get round() { return round; }, get bagged() { return bagged; },
    addScore(n) { score += n; }, popup(x, y, t) { popups.push({ x, y, text: t, t: performance.now() }); },
    drawBackground, ready, art,
    done(won, text) { special = null; if (won === 'lost') { setPhase('over'); sfx.gameOver(); } else setPhase('roundEnd', text); },
  };

  function newDuck(x) {
    const s = speed();
    return { x, y: fieldU() + 0.04, vx: (Math.random() < 0.5 ? -1 : 1) * s * 0.4, vy: -s, speed: s,
      state: 'fly', t: 0, turnAt: 0.7 + Math.random() * 0.5, stateT: 0, hist: [], hitThisWave: false,
      nextQuack: 0.8 + Math.random() * 1.5 };
  }

  function startWave() {
    shells = MARSH.shells;
    ducks = [newDuck(0.2 + Math.random() * 0.25), newDuck(0.55 + Math.random() * 0.25)];
    sfx.pump();
    later(350, () => { sfx.flutter(8); sfx.quack(); });
    setPhase('wave');
  }

  function turn(d) {
    let a = (Math.random() * 2 - 1) * Math.PI;
    if (d.y > fieldU() - 0.12) a = -Math.PI / 2 + (Math.random() * 2 - 1) * 1.1; // too low: head up
    d.vx = Math.cos(a) * d.speed; d.vy = Math.sin(a) * d.speed;
    d.turnAt = d.t + 0.45 + Math.random() * 0.9;
  }

  function updateDuck(d, dt, now) {
    d.t += dt; d.stateT += dt;
    if (d.state === 'fly') {
      if (d.t > d.turnAt) turn(d);
      if (d.t > d.nextQuack) { sfx.quack(); d.nextQuack = d.t + 1.4 + Math.random() * 2.2; }
      d.x += d.vx * dt; d.y += d.vy * dt;
      if (d.x < 0.04) d.vx = Math.abs(d.vx);
      if (d.x > 0.96) d.vx = -Math.abs(d.vx);
      if (d.y < topU()) d.vy = Math.abs(d.vy);
      if (d.t > 1 && d.y > fieldU() - 0.06) d.vy = -Math.abs(d.vy);
    } else if (d.state === 'flee') {
      d.y -= d.speed * 1.8 * dt; d.x += d.vx * 0.3 * dt;
      if (d.y < -0.1) d.state = 'gone';
    } else if (d.state === 'hit') {
      if (d.stateT > 0.45) { d.state = 'fall'; d.stateT = 0; d.vy = 0.1; sfx.whistle(); }
    } else if (d.state === 'fall') {
      d.vy += 1.2 * dt; d.y += d.vy * dt;
      if (d.y > fieldU() + 0.05) { d.state = 'down'; sfx.land(); }
    }
    d.hist.push({ t: now, x: d.x, y: d.y, live: d.state === 'fly' || d.state === 'flee' });
    if (d.hist.length > 90) d.hist.shift();
  }

  function where(d, t) {
    for (let i = d.hist.length - 1; i >= 0; i--) if (d.hist[i].t <= t) return d.hist[i];
    return d.hist[0];
  }

  function endWave() {
    const hits = ducks.filter((d) => d.hitThisWave);
    ducks.forEach((d) => tally.push(d.hitThisWave));
    const x = hits.length ? hits[hits.length - 1].x : 0.5;
    const happy = hits.length > 0;
    // the laugh runs ~3.3 s, so the dog stays up for it
    dog = { x: Math.min(0.85, Math.max(0.15, x)), hits: hits.length, happy, t: 0, dur: happy ? 2 : 3.6 };
    sfx.rustle();
    later(250, () => { if (dog && !dog.angry) dog.voice = happy ? sfx.proud() : sfx.laugh(); });
    setPhase('dog');
  }

  function endRound() {
    const hits = tally.filter(Boolean).length;
    if (hits < need()) { setPhase('over'); sfx.gameOver(); return; }
    let text = 'Round ' + round + ' clear!';
    if (hits === MARSH.perRound) { score += 5000; text = 'Perfect round! +5000'; sfx.perfect(); } else sfx.roundClear();
    setPhase('roundEnd', text);
  }

  function update(dt, now) {
    phaseT += dt;
    ducks.forEach((d) => updateDuck(d, dt, now));
    if (phase === 'intro' && phaseT < dt * 1.5) sfx.roundStart();
    if (phase === 'intro' && phaseT > (kind() === 'ducks' ? 2 : 3.2)) {
      if (kind() === 'ducks') startWave();
      else { special = kind() === 'emu' ? emuRound(host) : ghostRound(host); setPhase('special'); }
    } else if (phase === 'special') special.update(dt, now);
    else if (phase === 'wave') {
      const flying = ducks.filter((d) => d.state === 'fly');
      if (flying.length && (phaseT > fleeAfter() || (shells === 0 && phaseT > 0.6 && flying.length))) {
        flying.forEach((d) => { d.state = 'flee'; d.vx = d.vx || 0.05; });
        sfx.flutter(12); sfx.quack(); banner = 'Fly away!';
      }
      if (ducks.every((d) => d.state === 'down' || d.state === 'gone')) endWave();
    } else if (phase === 'dog') {
      dog.t += dt;
      if (phaseT > dog.dur) {
        dog = null; banner = '';
        if (tally.length >= MARSH.perRound) endRound(); else startWave();
      }
    } else if (phase === 'roundEnd' && phaseT > 2.5) {
      round += 1; tally = []; ducks = [];
      setPhase('intro', introText());
    }
    for (let i = popups.length - 1; i >= 0; i--) if (now - popups[i].t > 1000) popups.splice(i, 1);
  }

  // ---- drawing
  function drawDuck(d, now) {
    const w = MARSH.duckW * W, x = d.x * W, y = d.y * W, dir = d.vx < 0 ? -1 : 1;
    const flap = Math.floor(now / 90) % 4;
    const falling = d.state === 'fall' || d.state === 'down';
    let im = null;
    if (d.state === 'hit') im = art.hit;
    else if (falling) im = art.fall || art.hit; // no falling art: tip the hit pose head-down
    else if (art.fly.length) im = art.fly[flap % art.fly.length];
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(dir, 1);
    if (falling && !art.fall && ready(im)) ctx.rotate(Math.PI / 2 + Math.sin(d.stateT * 18) * 0.25);
    if (ready(im)) {
      const h = (w * im.naturalHeight) / im.naturalWidth;
      ctx.drawImage(im, -w / 2, -h / 2, w, h);
    } else {
      placeholderDuck(w, d.state, flap);
    }
    ctx.restore();
  }

  function placeholderDuck(w, state, flap) {
    if (state === 'fall' || state === 'down') ctx.rotate(Math.PI / 2);
    ctx.fillStyle = '#7a5a3a';
    ctx.beginPath(); ctx.ellipse(0, 0, w * 0.32, w * 0.15, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#2f7a4c';
    ctx.beginPath(); ctx.arc(w * 0.3, -w * 0.1, w * 0.1, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#f2b632';
    ctx.beginPath(); ctx.moveTo(w * 0.38, -w * 0.12); ctx.lineTo(w * 0.5, -w * 0.08); ctx.lineTo(w * 0.38, -w * 0.05); ctx.fill();
    const lift = state === 'hit' ? -1 : [-0.9, -0.3, 0.4, -0.3][flap];
    ctx.fillStyle = '#5b4630';
    ctx.beginPath(); ctx.ellipse(-w * 0.04, lift * w * 0.12, w * 0.2, w * 0.07, lift * 0.5, 0, Math.PI * 2); ctx.fill();
  }

  function dogImage() {
    return dog.angry ? art.dogAngry : dog.happy ? art.dogHolding[Math.min(dog.hits, 2)] : art.dogLaugh;
  }

  // where the dog is drawn: it rises out of the marsh, then sinks back
  function dogRect() {
    const im = dogImage();
    if (!ready(im)) return null;
    const h = H * 0.34, w = (h * im.naturalWidth) / im.naturalHeight;
    const k = dog.t < 0.35 ? dog.t / 0.35 : dog.t > dog.dur - 0.35 ? Math.max(0, (dog.dur - dog.t) / 0.35) : 1;
    const shake = dog.angry ? Math.sin(dog.t * 60) * W * 0.004 : 0;
    const bob = dog.angry || dog.happy ? 0 : Math.sin(dog.t * 22) * H * 0.006;
    return { im, x: dog.x * W - w / 2 + shake, y: MARSH.field * H + 0.06 * H - k * h * 0.8 + bob, w, h };
  }

  function drawDog() {
    const r = dogRect();
    if (r) ctx.drawImage(r.im, r.x, r.y, r.w, r.h);
  }

  // a shot on the visible dog (its outline, above the grass) makes it angry
  function shootDog(x, y) {
    const r = dogRect();
    if (!r || dog.angry || y > MARSH.field * H) return false;
    if (alphaAt(r.im, (x - r.x) / r.w, (y - r.y) / r.h) < 0.5) return false;
    if (dog.voice) dog.voice.stop();
    dog.angry = true;
    dog.t = Math.max(dog.t, 0.35);                       // fully up, and stays up for the telling-off
    dog.dur = dog.t + 2.6;
    later(120, () => { dog.voice = sfx.badHoomin(); });
    return true;
  }

  function drawBackground(foregroundOnly) {
    const bg = art.bg;
    if (!ready(bg)) { if (!foregroundOnly) { ctx.fillStyle = '#9fd0ec'; ctx.fillRect(0, 0, W, H); } return; }
    if (!foregroundOnly) { ctx.drawImage(bg, 0, 0, W, H); return; }
    const sy = MARSH.field * bg.naturalHeight;
    ctx.drawImage(bg, 0, sy, bg.naturalWidth, bg.naturalHeight - sy, 0, MARSH.field * H, W, H * (1 - MARSH.field));
  }

  function drawHud() {
    const y = H * 0.94, s = H * 0.03;
    ctx.fillStyle = 'rgba(8, 20, 34, 0.72)';
    roundRect(W * 0.02, H * 0.895, W * 0.96, H * 0.09, 12); ctx.fill();
    text('R' + round, W * 0.05, y, s * 1.3, C.text, 'left', '800');
    for (let i = 0; i < MARSH.shells; i++) { // shells
      ctx.fillStyle = i < shells ? '#e8c35a' : 'rgba(255,255,255,0.15)';
      roundRect(W * 0.1 + i * s * 1.1, y - s * 0.8, s * 0.6, s * 1.6, 3); ctx.fill();
    }
    for (let i = 0; i < MARSH.perRound; i++) { // tally: gold = hit, grey = missed, outline = to come
      const cx = W * 0.3 + i * s * 1.6, r = s * 0.55;
      ctx.beginPath(); ctx.arc(cx, y, r, 0, Math.PI * 2);
      if (i < tally.length) { ctx.fillStyle = tally[i] ? '#e8c35a' : '#56657a'; ctx.fill(); }
      else { ctx.lineWidth = 2; ctx.strokeStyle = i === need() - 1 ? C.accent : '#8aa0bd'; ctx.stroke(); }
    }
    text('need ' + need(), W * 0.3 + MARSH.perRound * s * 1.6, y, s, C.dim, 'left');
    text(String(score).padStart(6, '0'), W * 0.955, y, s * 1.3, C.text, 'right', '800');
  }

  return {
    enter() { setPhase('intro', introText()); last = 0; startAmbience(); },
    exit() { stopAmbience(); if (special) special.exit(); },
    buttons: () => (phase === 'over'
      ? [btn('Again', 0.4, 0.66, 0.18, 0.1, () => go(marshFlight())), btn('Menu', 0.6, 0.66, 0.18, 0.1, () => go(menuScene)),
        // practice the special rounds without playing up to them
        btn('Emu boss', 0.4, 0.84, 0.18, 0.08, () => go(marshFlight({ round: 4, bagged: Math.max(bagged, 20) }))),
        btn('Ghosts', 0.6, 0.84, 0.18, 0.08, () => go(marshFlight({ round: 8, bagged: Math.max(bagged, 12) })))]
      : []),
    beam(x, y, lagMs) { if (phase === 'special') special.beam(x, y, lagMs); },
    shot(x, y, lagMs) {
      if (phase === 'special') { special.shot(x, y, lagMs); return; }
      if (phase === 'dog' && dog) { sfx.bang(); shootDog(x, y); return; } // free shots while the dog is up
      if (phase !== 'wave') return;
      if (shells === 0) { sfx.empty(); return; }
      shells -= 1; sfx.bang();
      const t = performance.now() - lagMs, w = MARSH.duckW;
      for (const d of ducks) {
        if (d.state !== 'fly' && d.state !== 'flee') continue;
        const p = where(d, t);
        if (!p || !p.live) continue;
        const dx = (x / W - p.x) / (w * 0.6), dy = (y / W - p.y) / (w * 0.45); // generous ellipse
        if (dx * dx + dy * dy <= 1) {
          d.state = 'hit'; d.stateT = 0; d.hitThisWave = true; bagged += 1;
          const pts = 500 + 100 * (round - 1);
          score += pts; sfx.squawk();
          popups.push({ x: d.x * W, y: d.y * W, text: String(pts), t: performance.now() });
          return;
        }
      }
    },
    draw(now) {
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
      last = now;
      update(dt, now);
      if (phase === 'special') special.draw(now);
      else {
        drawBackground(false);
        ducks.forEach((d) => drawDuck(d, now));
        if (dog) drawDog();
        drawBackground(true);
      }
      for (const p of popups) {
        ctx.globalAlpha = 1 - (now - p.t) / 1000;
        text(p.text, p.x, p.y - H * 0.05 - (now - p.t) * 0.05, H * 0.045, '#fff8d8', 'center', '800');
        ctx.globalAlpha = 1;
      }
      if (phase === 'special') special.hud(score); else drawHud();
      if (banner && phase !== 'over') {
        ctx.fillStyle = 'rgba(8, 20, 34, 0.6)';
        roundRect(W * 0.32, H * 0.36, W * 0.36, H * 0.12, 14); ctx.fill();
        text(banner, W / 2, H * 0.42, H * 0.06, C.text, 'center', '800');
      }
      if (phase === 'over') {
        ctx.fillStyle = C.panel;
        roundRect(W * 0.3, H * 0.2, W * 0.4, H * 0.56, 18); ctx.fill();
        text('Game over', W / 2, H * 0.3, H * 0.07, C.text, 'center', '800');
        text(score + ' points', W / 2, H * 0.42, H * 0.06, '#e8c35a', 'center', '800');
        if (kind() === 'emu') text('The emu won. Reached round ' + round, W / 2, H * 0.51, H * 0.03, C.dim);
        else text('Reached round ' + round + ' · hit ' + tally.filter(Boolean).length + ' of ' + MARSH.perRound + ', needed ' + need(),
          W / 2, H * 0.51, H * 0.03, C.dim);
      }
    },
    debug: () => ({ phase, round, bagged, kind: kind(), special: special && special.debug(), shells, score, tally: tally.slice(), ducks: ducks.map((d) => ({ x: d.x * W, y: d.y * W, state: d.state })),
      dog: dog && Object.assign({ angry: !!dog.angry }, dogRect()) }),
  };
}
