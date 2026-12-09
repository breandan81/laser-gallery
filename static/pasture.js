// Pasture Patrol: flying saucers raid a moonlit meadow for Holsteins. A saucer picks a cow, hovers
// over it and lifts it up its tractor beam; shoot it down before the cow reaches it and the cow
// drops back to the grass. Scouts are small and quick; every fourth wave a mothership comes for two
// cows at once and takes a lot of hits. Lose the whole herd and it's over. The ray gun's battery
// recharges by itself, so there's no reloading, only not running it flat. Saucers are judged where
// they were when you fired (lagMs before the shot arrived), like the ducks in Marsh Flight.
// Now and then (from wave 2) a bison wanders in and joins the herd: it's twice as heavy, so a beam
// takes twice as long to lift it.
'use strict';

const pastureArt = (() => {
  const load = (name) => { const im = new Image(); im.src = '/static/art/pasture/' + name; return im; };
  const art = {};
  for (const n of ['cow_stand', 'cow_graze', 'cow_lifted', 'bison_stand', 'bison_graze', 'bison_lifted', 'ufo_saucer', 'ufo_scout', 'ufo_mother', 'beam', 'boom', 'zap']) art[n] = load(n + '.png');
  art.bg = load('bg.jpg');
  return art;
})();

const PASTURE = {
  ground: [0.76, 0.88],   // where cows' feet go (fraction of height): back of the meadow to the front
  cowH: [0.12, 0.17],     // a standing cow's height at the back and the front (fraction of height)
  sky: [0.1, 0.42],       // where saucers cruise
  herd: ['Bessie', 'Daisy', 'Clover', 'Buttercup', 'Moonpie', 'Marigold'],
  bison: { names: ['Big Earl', 'Thunder', 'Tank', 'Boulder'], chance: 0.35, from: 2, size: 1.3, heavy: 2, saved: 300 },
  cells: 8,               // ray gun battery
  recharge: 2.5,          // cells a second, once you stop firing for a moment
  kinds: {                // w: width (fraction of screen width); speed: screen widths a second
    saucer: { img: 'ufo_saucer', w: 0.1, speed: 0.16, hp: 1, lift: 1, points: 150 },
    scout: { img: 'ufo_scout', w: 0.075, speed: 0.27, hp: 1, lift: 0.75, points: 250 },
    mother: { img: 'ufo_mother', w: 0.3, speed: 0.06, hp: 12, lift: 1.4, points: 2000, beams: [-0.07, 0.07] },
  },
};

function pasturePatrol() {
  const art = pastureArt, P = PASTURE;
  const ready = (im) => im && im.complete && im.naturalWidth > 0;
  const loaded = () => Object.values(art).every(ready);
  const rand = (a, b) => a + Math.random() * (b - a);
  const lerp = (a, b, k) => a + (b - a) * k;

  let wave = 1, score = 0, charge = P.cells, lastFire = 0, phase = 'loading', phaseT = 0, last = 0, banner = '';
  let cows = [], ufos = [], toSpawn = [], spawnT = 0, nextMoo = 4, shake = 0;
  const effects = [], popups = [];

  function setPhase(p, text) { phase = p; phaseT = 0; banner = text || ''; }

  // ---- the herd (positions: x fraction of width, y = feet, fraction of height)
  const depth = (y) => (y - P.ground[0]) / (P.ground[1] - P.ground[0]);
  const cowH = (y) => lerp(P.cowH[0], P.cowH[1], depth(y)) * H;
  function newHerd() {
    cows = P.herd.map((name, i) => ({ name, bison: false, x: 0.1 + (i + rand(0.1, 0.9)) * 0.8 / P.herd.length, y: rand(P.ground[0], P.ground[1]),
      dir: Math.random() < 0.5 ? -1 : 1, state: 'graze', t: rand(0, 4), lift: 0, ufo: null, bob: rand(0, 6) }));
  }
  // a bison trots in from one side and joins the herd (one at a time)
  function bisonArrives() {
    const B = P.bison, fromLeft = Math.random() < 0.5, used = cows.map((c) => c.name);
    const name = B.names.find((n) => !used.includes(n)) || B.names[0];
    cows.push({ name, bison: true, x: fromLeft ? -0.08 : 1.08, y: rand(P.ground[0], P.ground[1]), dir: fromLeft ? 1 : -1,
      state: 'walk', tx: fromLeft ? rand(0.15, 0.4) : rand(0.6, 0.85), ty: rand(P.ground[0], P.ground[1]), t: 0, lift: 0, ufo: null, bob: rand(0, 6) });
    popups.push({ x: (fromLeft ? 0.2 : 0.8) * W, y: H * 0.6, text: 'A bison! ' + name + ' joins the herd', t: performance.now() });
    later(300, sfx.bellow);
  }
  const art3 = (c) => (c.bison ? { stand: art.bison_stand, graze: art.bison_graze, lifted: art.bison_lifted } : { stand: art.cow_stand, graze: art.cow_graze, lifted: art.cow_lifted });
  const onGround = (c) => c.state === 'graze' || c.state === 'walk' || c.state === 'dazed';
  const herdLeft = () => cows.filter((c) => c.state !== 'gone').length;

  function updateCow(c, dt) {
    c.t += dt;
    if (c.state === 'graze' && c.t > 0) {
      c.state = 'walk'; c.tx = Math.min(0.94, Math.max(0.06, c.x + rand(-0.25, 0.25)));
      c.ty = rand(P.ground[0], P.ground[1]); c.dir = c.tx < c.x ? -1 : 1;
    } else if (c.state === 'walk') {
      const dx = c.tx - c.x, dy = c.ty - c.y, d = Math.hypot(dx, dy * H / W), v = (c.bison && (c.x < 0.05 || c.x > 0.95) ? 0.06 : 0.025) * dt;
      if (d < v) { c.state = 'graze'; c.t = -rand(2, 6); } else { c.x += dx / d * v; c.y += dy / d * v * W / H; }
    } else if (c.state === 'dazed' && c.t > 1.4) { c.state = 'graze'; c.t = -rand(1, 3); }
    else if (c.state === 'drop') {
      c.vy += 2.2 * dt; c.liftY += c.vy * dt;
      if (c.liftY >= c.y) { c.state = 'dazed'; c.t = 0; c.lift = 0; sfx.thunk(); later(250, c.bison ? sfx.bellow : sfx.moo); }
    }
  }

  // ---- saucers (x, y: centre; fraction of width / height)
  function spawn(kind) {
    const k = P.kinds[kind], fromLeft = Math.random() < 0.5;
    const u = { kind, k, x: kind === 'mother' ? rand(0.35, 0.65) : fromLeft ? -k.w : 1 + k.w, y: kind === 'mother' ? -0.25 : rand(P.sky[0], P.sky[1] * 0.7),
      hp: k.hp, state: 'enter', t: 0, stateT: 0, cows: [], hum: null, tilt: 0, hist: [], wob: rand(0, 6),
      speed: k.speed * (1 + 0.08 * (wave - 1)), cruiseFor: rand(1.2, 3) * (kind === 'scout' ? 0.6 : 1) * Math.max(0.5, 1 - 0.05 * (wave - 1)) };
    u.wx = rand(0.15, 0.85); u.wy = kind === 'mother' ? 0.2 : rand(P.sky[0], P.sky[1]);
    ufos.push(u);
    sfx.ufoArrive();
  }
  const heavy = (c) => (c.bison ? P.bison.heavy : 1);
  const liftTime = (u) => Math.max(2.2, 4.2 - 0.2 * (wave - 1)) * u.k.lift;
  const hoverY = (c) => Math.max(P.sky[0] + 0.06, c.y - 0.4);

  function steer(u, tx, ty, dt, speed) { // move toward (tx, ty) at up to speed; true when there
    const dx = tx - u.x, dy = (ty - u.y) * H / W, d = Math.hypot(dx, dy), v = speed * dt;
    const vx = d > 1e-6 ? dx / d * Math.min(v, d) : 0;
    u.tilt = lerp(u.tilt, Math.max(-0.35, Math.min(0.35, (vx / Math.max(dt, 1e-3)) * 1.2)), Math.min(1, dt * 6));
    if (d <= v) { u.x = tx; u.y = ty; return true; }
    u.x += vx; u.y += dy / d * v * W / H;
    return false;
  }

  function pickCows(u) {
    const free = cows.filter((c) => onGround(c) && c.x > 0.05 && c.x < 0.95 && !ufos.some((o) => o.cows.includes(c)));
    if (!free.length) return [];
    free.sort((a, b) => Math.abs(a.x - u.x) - Math.abs(b.x - u.x));
    return free.slice(0, u.k.beams ? 2 : 1);
  }
  // where a saucer's beam(s) come down, in screen fractions
  const beamXs = (u) => (u.k.beams || [0]).map((o) => u.x + o);

  function startBeam(u) {
    u.state = 'beam'; u.stateT = 0;
    u.hum = sfx.beam(liftTime(u) * Math.max(...u.cows.map(heavy)));
    u.cows.forEach((c, i) => { c.state = 'lifted'; c.lift = 0; c.liftY = c.y; c.ufo = u; c.beamI = i; });
    later(300, u.cows.some((c) => c.bison) ? sfx.bellow : sfx.mooScared);
  }
  function stopBeam(u) { if (u.hum) { u.hum.stop(); u.hum = null; } }

  function updateUfo(u, dt, now) {
    u.t += dt; u.stateT += dt;
    if (u.state === 'enter' || u.state === 'cruise') {
      if (steer(u, u.wx, u.wy, dt, u.speed)) {
        u.wx = rand(0.12, 0.88); u.wy = u.kind === 'mother' ? rand(0.15, 0.25) : rand(P.sky[0], P.sky[1]);
        u.state = 'cruise';
      }
      if (u.state === 'cruise' && u.stateT > u.cruiseFor) {
        u.cows = pickCows(u);
        if (u.cows.length) { u.state = 'approach'; u.stateT = 0; }
      }
    } else if (u.state === 'approach') {
      if (u.cows.some((c) => !onGround(c))) { u.state = 'cruise'; u.cows = []; u.stateT = 0; } // (taken by another)
      else {
        const offs = u.k.beams || [0];
        const cx = u.cows.reduce((s, c, i) => s + c.x - offs[i], 0) / u.cows.length;
        const cy = Math.min(...u.cows.map(hoverY));
        if (steer(u, Math.min(0.92, Math.max(0.08, cx)), cy, dt, u.speed * 1.2)) startBeam(u);
      }
    } else if (u.state === 'beam') {
      u.tilt = lerp(u.tilt, 0, Math.min(1, dt * 4));
      const xs = beamXs(u);
      for (const c of u.cows) {
        if (c.state !== 'lifted' || c.ufo !== u) continue;
        c.lift = Math.min(1, c.lift + dt / (liftTime(u) * heavy(c)));
        c.x = lerp(c.x, xs[c.beamI], Math.min(1, dt * 3));
        if (c.lift >= 1) cowTaken(c, u);
      }
      u.cows = u.cows.filter((c) => c.state === 'lifted' && c.ufo === u);
      if (!u.cows.length) {
        stopBeam(u);
        if (u.kind === 'mother') { u.state = 'cruise'; u.stateT = 0; u.cruiseFor = 1.5; }
        else { u.state = 'escape'; u.stateT = 0; sfx.ufoEscape(); }
      }
    } else if (u.state === 'escape') {
      u.y -= 0.9 * dt; u.x += Math.sign(u.x - 0.5 || 1) * 0.15 * dt;
      if (u.y < -0.3) u.state = 'gone';
    } else if (u.state === 'fall') {
      u.vy += 1.4 * dt; u.y += u.vy * dt; u.x += u.vx * dt; u.spin += dt * 9;
      if (u.y > (u.kind === 'mother' ? 0.55 : 0.72) || u.stateT > 1.6) { u.state = 'gone'; explode(u.x, u.y, u.k.w * 2.2); }
    }
    const bob = u.state === 'fall' ? 0 : Math.sin(u.t * 2.6 + u.wob) * 0.008;
    u.drawY = u.y + bob;
    u.hist.push({ t: now, x: u.x, y: u.drawY, live: u.state !== 'fall' && u.state !== 'gone' && u.state !== 'escape' });
    if (u.hist.length > 90) u.hist.shift();
  }

  function cowTaken(c, u) {
    c.state = 'gone'; c.ufo = null;
    popups.push({ x: u.x * W, y: u.y * H, text: c.name + ' was taken!', t: performance.now(), sad: true });
    if (u.kind === 'mother') sfx.ufoEscape();
  }

  function explode(x, y, size) {
    effects.push({ im: art.boom, x, y, size, t: performance.now(), dur: 700 });
    shake = Math.max(shake, size > 0.4 ? 0.5 : 0.25);
    sfx.boom();
  }

  function shootDown(u) {
    stopBeam(u);
    for (const c of u.cows) {
      if (c.state === 'lifted' && c.ufo === u) {
        c.state = 'drop'; c.vy = 0; c.ufo = null;
        const pts = c.bison ? P.bison.saved : 100;
        score += pts;
        popups.push({ x: c.x * W, y: lerp(c.y, u.y, c.lift) * H, text: 'Saved ' + c.name + '! +' + pts, t: performance.now() });
        later(150, sfx.rescue);
      }
    }
    u.cows = [];
    u.state = 'fall'; u.stateT = 0; u.vy = -0.1; u.vx = u.tilt * 0.2; u.spin = 0;
    score += u.k.points;
    popups.push({ x: u.x * W, y: u.y * H, text: String(u.k.points), t: performance.now() });
    sfx.ufoHit();
    if (u.kind === 'mother') { explode(u.x, u.y, 0.25); later(400, () => explode(u.x + 0.06, u.y + 0.03, 0.3)); }
  }

  // ---- waves
  function startWave() {
    const n = 3 + wave;
    toSpawn = [];
    if (wave % 4 === 0) { toSpawn.push('mother'); for (let i = 0; i < wave / 4; i++) toSpawn.push('scout'); }
    else for (let i = 0; i < n; i++) toSpawn.push(Math.random() < Math.min(0.5, 0.1 * (wave - 1)) ? 'scout' : 'saucer');
    spawnT = 0;
    setPhase('fight');
    if (wave >= P.bison.from && !cows.some((c) => c.bison && c.state !== 'gone') && Math.random() < P.bison.chance) later(rand(1500, 5000), () => { if (phase === 'fight') bisonArrives(); });
  }
  const spawnGap = () => Math.max(0.9, 2.5 - 0.15 * (wave - 1));
  const maxActive = () => Math.min(5, 2 + Math.floor(wave / 2));
  const active = () => ufos.filter((u) => u.state !== 'gone' && u.state !== 'fall' && u.state !== 'escape').length;

  function update(dt, now) {
    phaseT += dt;
    if (phase === 'loading') { if (loaded()) { newHerd(); setPhase('intro', 'Wave 1'); } return; }
    cows.forEach((c) => updateCow(c, dt));
    ufos.forEach((u) => updateUfo(u, dt, now));
    ufos = ufos.filter((u) => u.state !== 'gone');
    if (now / 1000 - lastFire > 0.25 && charge < P.cells) {
      const was = Math.floor(charge);
      charge = Math.min(P.cells, charge + P.recharge * dt);
      if (charge === P.cells && was < P.cells) sfx.charged();
    }
    shake = Math.max(0, shake - dt * 1.5);
    nextMoo -= dt;
    if (nextMoo < 0) { nextMoo = rand(6, 14); if (cows.some(onGround)) sfx.moo(); }

    if (phase === 'intro' && phaseT > 2) startWave();
    else if (phase === 'fight') {
      spawnT -= dt;
      if (toSpawn.length && spawnT <= 0 && active() < maxActive()) { spawn(toSpawn.shift()); spawnT = spawnGap(); }
      if (!herdLeft()) { ufos.forEach(stopBeam); setPhase('over'); sfx.gameOver(); }
      else if (!toSpawn.length && !ufos.length && !cows.some((c) => c.state === 'drop')) {
        const bonus = 100 * herdLeft();
        score += bonus;
        setPhase('clear', 'Wave ' + wave + ' clear! +' + bonus);
        sfx.roundClear();
      }
    } else if (phase === 'clear' && phaseT > 2.6) { wave += 1; setPhase('intro', 'Wave ' + wave + (wave % 4 === 0 ? ': mothership!' : '')); if (wave % 4 === 0) sfx.alarm(); }
    for (let i = popups.length - 1; i >= 0; i--) if (now - popups[i].t > 1400) popups.splice(i, 1);
    for (let i = effects.length - 1; i >= 0; i--) if (now - effects[i].t > effects[i].dur) effects.splice(i, 1);
  }

  function where(u, t) {
    for (let i = u.hist.length - 1; i >= 0; i--) if (u.hist[i].t <= t) return u.hist[i];
    return u.hist[0];
  }

  // ---- drawing
  function cowImage(c) {
    const a = art3(c);
    if (c.state === 'lifted' || c.state === 'drop') return a.lifted;
    if (c.state === 'graze' && Math.sin(c.t * 0.9 + c.bob) > -0.3) return a.graze;
    return a.stand;
  }
  // a cow's drawn rectangle (screen px): feet on the ground, or partway up a beam
  function cowRect(c) {
    const im = cowImage(c), h = cowH(c.y) * (c.bison ? P.bison.size : 1) * (im === art3(c).lifted ? 270 / 240 : 1), w = h * im.naturalWidth / im.naturalHeight;
    let feet = c.y * H, k = 1;
    if (c.state === 'lifted') {
      const top = c.ufo ? c.ufo.drawY * H + P.kinds[c.ufo.kind].w * W * 0.1 : feet - H * 0.4;
      const e = c.lift * c.lift * (3 - 2 * c.lift);
      feet = lerp(c.y * H, top + h * 0.4, e); k = 1 - 0.55 * e;
    } else if (c.state === 'drop') feet = c.liftY * H;
    const step = c.state === 'walk' ? Math.abs(Math.sin(c.t * 6 + c.bob)) * H * 0.004 : 0;
    return { im, x: c.x * W - w * k / 2, y: feet - h * k - step, w: w * k, h: h * k };
  }
  function drawCow(c) {
    const r = cowRect(c);
    ctx.save();
    ctx.translate(r.x + r.w / 2, r.y + r.h / 2);
    if (c.state === 'lifted' || c.state === 'drop') ctx.rotate(Math.sin(c.t * 3 + c.bob) * 0.18);
    ctx.scale(c.dir, 1);
    ctx.drawImage(r.im, -r.w / 2, -r.h / 2, r.w, r.h);
    ctx.restore();
  }

  function ufoSize(u) { const im = art[u.k.img], w = u.k.w * W; return { im, w, h: w * im.naturalHeight / im.naturalWidth }; }
  function drawBeams(now) {
    for (const u of ufos) {
      if (u.state !== 'beam') continue;
      const { h } = ufoSize(u), top = u.drawY * H + h * 0.25;
      u.cows.forEach((c, i) => {
        const x = beamXs(u)[i] * W, bottom = c.y * H + H * 0.01, bw = cowH(c.y) * 1.9 * (c.bison ? P.bison.size : 1);
        ctx.globalAlpha = 0.75 + 0.2 * Math.sin(now / 90 + i);
        ctx.drawImage(art.beam, x - bw / 2, top, bw, bottom - top);
      });
      ctx.globalAlpha = 1;
    }
  }
  function drawUfo(u) {
    const { im, w, h } = ufoSize(u);
    ctx.save();
    ctx.translate(u.x * W, u.drawY * H);
    ctx.rotate(u.state === 'fall' ? Math.sin(u.spin) * 0.6 + u.spin * 0.15 : u.tilt);
    ctx.drawImage(im, -w / 2, -h / 2, w, h);
    ctx.restore();
    if (u.kind === 'mother' && u.state !== 'fall') { // its armour
      const bw = w * 0.5, x = u.x * W - bw / 2, y = u.drawY * H - h / 2 - H * 0.03;
      ctx.fillStyle = 'rgba(8, 20, 34, 0.7)'; ctx.fillRect(x, y, bw, H * 0.014);
      ctx.fillStyle = '#7ee0ff'; ctx.fillRect(x, y, bw * u.hp / u.k.hp, H * 0.014);
    }
  }
  function drawEffects(now) {
    for (const e of effects) {
      const k = (now - e.t) / e.dur, s = e.size * W * (0.5 + k * 0.8);
      ctx.globalAlpha = Math.max(0, 1 - k * k);
      ctx.drawImage(e.im, e.x * W - s / 2, e.y * H - s / 2, s, s);
    }
    ctx.globalAlpha = 1;
  }

  function drawHud() {
    const y = H * 0.94, s = H * 0.03;
    ctx.fillStyle = 'rgba(8, 20, 34, 0.72)';
    roundRect(W * 0.02, H * 0.895, W * 0.96, H * 0.09, 12); ctx.fill();
    text('WAVE ' + wave, W * 0.04, y, s * 1.2, C.text, 'left', '800');
    const ih = s * 1.7, iw = ih * art.cow_stand.naturalWidth / art.cow_stand.naturalHeight;
    cows.forEach((c, i) => {
      const icon = art3(c).stand, w = ih * icon.naturalWidth / icon.naturalHeight;
      ctx.globalAlpha = c.state === 'gone' ? 0.2 : 1;
      ctx.drawImage(icon, W * 0.17 + i * iw * 1.1 + (iw - w) / 2, y - ih / 2, w, ih);
    });
    ctx.globalAlpha = 1;
    const bx = W * 0.56;
    text('RAY', bx - s * 0.6, y, s, C.dim, 'right', '700');
    for (let i = 0; i < P.cells; i++) {
      const full = Math.min(1, Math.max(0, charge - i));
      ctx.fillStyle = 'rgba(255,255,255,0.15)';
      ctx.fillRect(bx + i * s * 0.95, y - s * 0.7, s * 0.7, s * 1.4);
      if (full > 0) { ctx.fillStyle = full >= 1 ? '#5ff0e0' : '#2a8f88'; ctx.fillRect(bx + i * s * 0.95, y + s * 0.7 - s * 1.4 * full, s * 0.7, s * 1.4 * full); }
    }
    text(String(score).padStart(6, '0'), W * 0.955, y, s * 1.3, C.text, 'right', '800');
  }

  return {
    enter() { last = 0; startTheremin(); },
    exit() { stopTheremin(); ufos.forEach(stopBeam); },
    buttons: () => (phase === 'over'
      ? [btn('Again', 0.4, 0.66, 0.18, 0.1, () => go(pasturePatrol())), btn('Menu', 0.6, 0.66, 0.18, 0.1, () => go(menuScene))]
      : []),
    shot(x, y, lagMs) {
      if (phase === 'loading' || phase === 'over') return;
      if (charge < 1) { sfx.fizzle(); return; }
      charge -= 1; lastFire = performance.now() / 1000; sfx.pew();
      effects.push({ im: art.zap, x: x / W, y: y / H, size: 0.05, t: performance.now(), dur: 160 });
      const t = performance.now() - lagMs, slack = 0.015 * W;
      for (const u of ufos) {
        const p = where(u, t);
        if (!p || !p.live) continue;
        const { w, h } = ufoSize(u);
        const dx = (x - p.x * W) / (w / 2 + slack), dy = (y - p.y * H) / (h / 2 + slack);
        if (dx * dx + dy * dy > 1) continue;
        u.hp -= 1;
        if (u.hp <= 0) shootDown(u);
        else { sfx.ufoClang(); score += 50; effects.push({ im: art.boom, x: x / W, y: y / H, size: 0.06, t: performance.now(), dur: 300 }); }
        return;
      }
      for (const c of cows) { // don't shoot the cows
        if (c.state === 'gone') continue;
        const r = cowRect(c);
        const u = c.dir > 0 ? (x - r.x) / r.w : 1 - (x - r.x) / r.w;
        if (alphaAt(r.im, u, (y - r.y) / r.h) < 0.5) continue;
        score = Math.max(0, score - 25);
        popups.push({ x, y, text: 'Hey! -25', t: performance.now(), sad: true });
        sfx.mooCross();
        return;
      }
    },
    draw(now) {
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
      last = now;
      update(dt, now);
      const sh = shake * H * 0.012;
      backdrop(art.bg.src, Math.sin(now / 23) * sh, Math.cos(now / 29) * sh, 1.02);
      if (phase === 'loading') { text('Loading…', W / 2, H * 0.45, H * 0.05, C.text, 'center', '800'); return; }
      drawBeams(now);
      cows.filter((c) => onGround(c)).sort((a, b) => a.y - b.y).forEach(drawCow);
      cows.filter((c) => c.state === 'lifted' || c.state === 'drop').forEach(drawCow);
      ufos.forEach(drawUfo);
      drawEffects(now);
      for (const p of popups) {
        ctx.globalAlpha = Math.max(0, 1 - (now - p.t) / 1400);
        text(p.text, p.x, p.y - H * 0.06 - (now - p.t) * 0.04, H * 0.04, p.sad ? '#ffb0a0' : '#fff8d8', 'center', '800');
        ctx.globalAlpha = 1;
      }
      drawHud();
      if (banner && phase !== 'over') {
        ctx.fillStyle = 'rgba(8, 20, 34, 0.6)';
        roundRect(W * 0.3, H * 0.36, W * 0.4, H * 0.12, 14); ctx.fill();
        text(banner, W / 2, H * 0.42, H * 0.055, C.text, 'center', '800');
      }
      if (phase === 'over') {
        ctx.fillStyle = C.panel;
        roundRect(W * 0.3, H * 0.2, W * 0.4, H * 0.56, 18); ctx.fill();
        text('The herd is gone!', W / 2, H * 0.3, H * 0.065, C.text, 'center', '800');
        text(score + ' points', W / 2, H * 0.42, H * 0.06, '#e8c35a', 'center', '800');
        text('Held out until wave ' + wave, W / 2, H * 0.51, H * 0.03, C.dim);
      }
    },
    debug: () => ({ phase, wave, score, charge, loaded: loaded(),
      cows: cows.map((c) => Object.assign({ name: c.name, bison: c.bison, state: c.state, lift: c.lift }, c.state === 'gone' ? {} : cowRect(c))),
      ufos: ufos.map((u) => ({ kind: u.kind, state: u.state, hp: u.hp, x: u.x * W, y: u.drawY * H, cows: u.cows.map((c) => c.name) })) }),
    _bison(only) { bisonArrives(); if (only) cows.forEach((c) => { if (!c.bison) c.state = 'gone'; }); },   // (tests: only = the cows are gone, so the next saucer comes for it)
    _wave(n) { wave = n; ufos.forEach(stopBeam); ufos = []; toSpawn = []; setPhase('intro', 'Wave ' + n); },
  };
}
