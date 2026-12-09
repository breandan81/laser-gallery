// Pea Brains: zombies shamble across a backyard lawn toward you and you knock them flat with a pea
// shooter that fires giant peas. Peas fly a real arc (launched from your eye along the laser's
// line, then gravity), so a close zombie is point-and-shoot but a far one needs you to aim well
// above its head. The lawn is a 3D ground plane seen from standing height: x across, z away from
// you (metres), y up. Walkers take two peas (a head bonk takes one), runners are quick but go down
// to one, brutes soak up six. Any zombie that reaches you eats a brain; lose five and it's over.
// The pea hopper refills by itself. A pea hits whatever it passes through first, tested against
// the zombie's actual frame (alpha), so missing between the legs is a miss.
'use strict';

const LAWN_DIR = '/static/art/lawn/';
const lawnArt = (() => {
  const load = (name) => { const im = new Image(); im.src = LAWN_DIR + name; return im; };
  const art = { bg: load('bg.jpg'), pea: load('pea.png'), splat: load('splat.png'), chars: {}, total: 0, decoded: 0 };
  // frames decoded once into ImageBitmaps, as in Siege Breaker (the onn re-decodes plain images)
  for (const name of ['walker', 'runner', 'brute']) {
    fetch(LAWN_DIR + name + '.json').then((r) => r.json()).then((meta) => {
      const n = Object.values(meta.frames).reduce((a, f) => a + f.length, 0), frames = [];
      art.total += n;
      for (let i = 0; i < n; i++) {
        const im = load(name + '/' + i + '.webp');
        im._box = meta.boxes[i]; im._cw = meta.w;
        frames.push(im);
        im.onload = () => createImageBitmap(im).then((bmp) => {
          bmp._src = im.src; bmp._box = im._box; bmp._cw = im._cw;
          frames[i] = bmp; art.decoded++;
        }).catch(() => { art.decoded++; });
        im.onerror = () => { art.decoded++; };
      }
      art.chars[name] = { meta, frames };
    }).catch(() => {});
  }
  art.ready = () => Object.keys(art.chars).length === 3 && art.decoded >= art.total;
  return art;
})();

const LAWN = {
  eye: 1.2,          // m: your eye (and the pea's launch point) above the grass: crouched, so they loom
  horizon: 0.5,      // eye level on screen (fraction of height); bg.jpg's fence foot is at 0.6
  focal: 1.75,       // focal length, in screen heights: puts the fence (farZ) on bg.jpg's fence line
  farZ: 21,          // m: where zombies climb in, just this side of the fence
  reachZ: 2.0,       // m: close enough to eat your brains
  peaSpeed: 26,      // m/s
  gravity: 9.8,      // m/s²: at 21 m a pea has dropped ~3 m, at 8 m only ~45 cm
  peaR: 0.14,        // m: a giant pea
  hopper: 8,         // peas
  refill: 2,         // peas a second, once you stop firing for a moment
  brains: 5,
  kinds: {           // h: standing height (m); speed: m/s; head: top fraction of the height that's a bonk
    walker: { h: 1.8, speed: 1.3, hp: 2, points: 100, head: 0.17, wobble: 0.25 },
    runner: { h: 1.75, speed: 3.2, hp: 1, points: 150, head: 0.17, wobble: 0.1 },
    brute: { h: 2.3, speed: 0.9, hp: 6, points: 400, head: 0.15, wobble: 0.08 },
  },
};

function peaBrains() {
  const art = lawnArt, L = LAWN;
  const rand = (a, b) => a + Math.random() * (b - a);
  const lerp = (a, b, k) => a + (b - a) * k;
  const ready = (im) => im && (im instanceof ImageBitmap ? im.width > 0 : im.complete && im.naturalWidth > 0);
  const loaded = () => art.ready() && [art.bg, art.pea, art.splat].every(ready);

  let wave = 1, score = 0, brains = L.brains, peas = L.hopper, lastFire = 0, phase = 'loading', phaseT = 0, last = 0;
  let banner = '', zombies = [], shots = [], toSpawn = [], spawnT = 0, shake = 0, nextGroan = 3, waveT = 0;
  const splats = [], popups = [];
  function setPhase(p, text) { phase = p; phaseT = 0; banner = text || ''; }

  // ---- the view: metres to screen pixels
  const F = () => L.focal * H, HY = () => L.horizon * H;
  const sx = (x, z) => W / 2 + F() * x / z;
  const sy = (y, z) => HY() + F() * (L.eye - y) / z;

  // ---- zombies
  function spawn(kind) {
    const k = L.kinds[kind], half = (W / 2) / F() * L.farZ;
    const z = { kind, k, x0: rand(-0.75, 0.75) * half, z0: L.farZ, xe: rand(-0.6, 0.6), z: L.farZ, x: 0, hp: k.hp,
      state: 'walk', t: 0, age: rand(0, 3), stagger: 0, push: 0, ph: rand(0, 6), speed: k.speed * (1 + 0.05 * (wave - 1)) };
    z.x = z.x0;
    zombies.push(z);
    if (Math.random() < 0.5) later(rand(200, 900), () => sfx.groan(kind));
  }
  const alive = (z) => z.state === 'walk';
  // across: a straight line from where it climbed in toward you, swaying as it goes
  function xAt(z, dist, age) {
    const k = Math.max(0, Math.min(1, (z.z0 - dist) / (z.z0 - L.reachZ)));
    return lerp(z.x0, z.xe, k) + Math.sin(age * 1.4 + z.ph) * z.k.wobble * (1 - k * 0.7);
  }

  function updateZombie(z, dt) {
    z.t += dt; z.age += dt;
    if (z.state === 'walk') {
      if (z.stagger > 0) z.stagger -= dt;
      else z.z -= z.speed * dt;
      if (z.push > 0) { const p = Math.min(z.push, dt * 4); z.z += p; z.push -= p; } // knocked back by a pea
      z.x = xAt(z, z.z, z.age);
      if (z.z <= L.reachZ) {
        z.state = 'munch'; z.t = 0; brains -= 1; shake = 0.6;
        popups.push({ x: W / 2, y: H * 0.45, text: 'CHOMP! A brain gone', t: performance.now(), sad: true, big: true });
        sfx.chomp();
      }
    } else if (z.state === 'munch' && z.t > 0.9) z.state = 'gone';
    else if (z.state === 'fall') {
      const m = art.chars[z.kind].meta;
      if (z.t > m.frames.fall.length / m.fps + 1.6) z.state = 'gone';
    }
  }

  function frameOf(z) {
    const c = art.chars[z.kind];
    if (!c) return null;
    const m = c.meta, f = m.frames;
    if (z.state === 'fall') return c.frames[f.fall[Math.min(f.fall.length - 1, Math.floor(z.t * m.fps))]];
    const list = f.walk, n = list.length, rate = z.stagger > 0 ? 0 : z.speed / z.k.speed;
    const i = Math.floor(z.age * m.fps * rate) % Math.max(1, 2 * n - 2); // ping-pong: loops from mid-clip don't jump
    return c.frames[list[i < n ? i : 2 * n - 2 - i]];
  }
  // the character canvas's rect on screen (px); feet on the grass at z
  function zombieRect(z) {
    const m = art.chars[z.kind].meta, h = F() * z.k.h / z.z, k = h / m.stand, x = sx(z.x, z.z), feet = sy(0, z.z);
    return { x: x - m.anchorX * k, y: feet - m.feetY * k, w: m.w * k, h: m.h * k, feet, standH: h, ax: x };
  }
  const part = (im, r) => {
    const b = im && im._box;
    if (!b) return r;
    const k = r.w / im._cw;
    return { x: r.x + b[0] * k, y: r.y + b[1] * k, w: b[2] * k, h: b[3] * k };
  };
  function onFigure(z, x, y, slack) {
    const im = frameOf(z);
    if (!ready(im)) return false;
    const r = part(im, zombieRect(z));
    const on = (px, py) => alphaAt(im, (px - r.x) / r.w, (py - r.y) / r.h) > 0.4;
    if (on(x, y)) return true;
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      if (on(x + Math.cos(a) * slack, y + Math.sin(a) * slack)) return true;
    }
    return false;
  }

  function hitZombie(z, x, y) {
    const r = zombieRect(z), head = (y - (r.feet - r.standH)) / r.standH < z.k.head;
    z.hp -= head ? 2 : 1;
    splats.push({ screen: true, x, y, size: L.peaR * 3 * F() / z.z, t: performance.now(), dur: 380 });
    if (head) { sfx.bonk(); score += 50; popups.push({ x, y: y - H * 0.03, text: 'BONK! +50', t: performance.now() }); }
    else sfx.peaSplat();
    if (z.hp <= 0) {
      z.state = 'fall'; z.t = 0; score += z.k.points;
      popups.push({ x: r.ax, y: r.feet - r.standH * 0.3, text: String(z.k.points), t: performance.now() });
      later(120, () => sfx.zombieFall(z.kind));
    } else {
      z.stagger = 0.35; z.push += z.kind === 'brute' ? 0.3 : 0.8;
    }
  }

  // ---- peas
  function launch(x, y, lagMs) {
    const dx = (x - W / 2) / F(), dy = -(y - HY()) / F(), n = Math.hypot(dx, dy, 1);
    const p = { x: 0, y: L.eye, z: 0, vx: dx / n * L.peaSpeed, vy: dy / n * L.peaSpeed, vz: L.peaSpeed / n, live: true };
    shots.push(p);
    stepPea(p, Math.min(0.3, lagMs / 1000)); // it left the barrel when the camera saw the dot
  }
  function stepPea(p, dt) {
    const steps = Math.max(1, Math.ceil(dt / 0.008)), h = dt / steps;
    for (let s = 0; s < steps && p.live; s++) {
      const z0 = p.z, x0 = p.x, y0 = p.y;
      p.x += p.vx * h; p.z += p.vz * h; p.vy -= L.gravity * h; p.y += p.vy * h;
      // the first zombie it passed through this step (nearest first)
      const crossed = zombies.filter((z) => alive(z) && z.z > z0 && z.z <= p.z).sort((a, b) => a.z - b.z);
      for (const z of crossed) {
        const k = (z.z - z0) / (p.z - z0), px = lerp(x0, p.x, k), py = lerp(y0, p.y, k);
        if (py < 0) break;
        const X = sx(px, z.z), Y = sy(py, z.z);
        if (onFigure(z, X, Y, L.peaR * F() / z.z + W * 0.004)) { p.live = false; hitZombie(z, X, Y); break; }
      }
      if (!p.live) break;
      if (p.y <= 0) { // into the grass
        p.live = false;
        splats.push({ x: p.x, z: p.z, t: performance.now(), dur: 1500 });
        if (p.z < 14) sfx.peaThud();
      } else if (p.z > 60) p.live = false;
    }
  }

  // ---- waves
  function startWave() {
    toSpawn = [];
    const n = 5 + 2 * wave;
    for (let i = 0; i < n; i++) toSpawn.push(Math.random() < Math.min(0.35, 0.1 * (wave - 1)) ? 'runner' : 'walker');
    for (let i = 0; i < Math.floor((wave - 1) / 2); i++) toSpawn.splice(Math.floor(rand(1, toSpawn.length)), 0, 'brute');
    spawnT = 0.5; waveT = 0;
    setPhase('fight');
  }
  const spawnGap = () => Math.max(0.7, 2.4 - 0.18 * (wave - 1)) * rand(0.7, 1.3);
  const maxActive = () => Math.min(8, 3 + wave);

  function update(dt, now) {
    phaseT += dt; waveT += dt;
    if (phase === 'loading') { if (loaded()) setPhase('intro', 'Wave 1'); return; }
    zombies.forEach((z) => updateZombie(z, dt));
    zombies = zombies.filter((z) => z.state !== 'gone');
    shots.forEach((p) => stepPea(p, dt));
    shots = shots.filter((p) => p.live);
    if (now / 1000 - lastFire > 0.3 && peas < L.hopper) peas = Math.min(L.hopper, peas + L.refill * dt);
    shake = Math.max(0, shake - dt * 1.5);
    nextGroan -= dt;
    if (nextGroan < 0) { nextGroan = rand(3, 7); const z = zombies.filter(alive); if (z.length) sfx.groan(z[Math.floor(rand(0, z.length))].kind); }

    if (phase === 'intro' && phaseT > 2.2) startWave();
    else if (phase === 'fight') {
      spawnT -= dt;
      if (toSpawn.length && spawnT <= 0 && zombies.filter(alive).length < maxActive()) { spawn(toSpawn.shift()); spawnT = spawnGap(); }
      if (brains <= 0) { setPhase('over'); sfx.gameOver(); }
      else if (!toSpawn.length && !zombies.length) {
        const bonus = 50 * brains * wave;
        score += bonus;
        setPhase('clear', 'Wave ' + wave + ' cleared! +' + bonus);
        sfx.roundClear();
      }
    } else if (phase === 'clear' && phaseT > 2.6) { wave += 1; setPhase('intro', 'Wave ' + wave); }
    for (let i = popups.length - 1; i >= 0; i--) if (now - popups[i].t > 1400) popups.splice(i, 1);
    for (let i = splats.length - 1; i >= 0; i--) if (now - splats[i].t > splats[i].dur) splats.splice(i, 1);
  }

  // ---- drawing (effects are images, so the server's copy of the picture matches: see dlist.js)
  function drawZombie(z) {
    const im = frameOf(z);
    if (!ready(im)) return;
    const r = part(im, zombieRect(z));
    ctx.save();
    if (z.state === 'fall') { const m = art.chars[z.kind].meta; ctx.globalAlpha = Math.max(0, Math.min(1, (m.frames.fall.length / m.fps + 1.6 - z.t) / 0.6)); }
    if (z.state === 'munch') ctx.globalAlpha = Math.max(0, 1 - z.t / 0.9);
    ctx.drawImage(im, r.x, r.y, r.w, r.h);
    ctx.restore();
  }
  function drawPea(p) {
    if (p.z < 1.2) return;
    const d = 2 * L.peaR * F() / p.z * 1.2;
    ctx.globalAlpha = Math.min(1, (p.z - 1.2) / 1.5);
    ctx.drawImage(art.pea, sx(p.x, p.z) - d / 2, sy(p.y, p.z) - d / 2, d, d);
    ctx.globalAlpha = 1;
  }
  function drawGroundSplats(now) {
    for (const s of splats) {
      if (s.screen) continue;
      const w = 0.7 * F() / s.z, h = w * 0.3;
      ctx.globalAlpha = Math.max(0, 1 - (now - s.t) / s.dur) * 0.9;
      ctx.drawImage(art.splat, sx(s.x, s.z) - w / 2, sy(0, s.z) - h / 2, w, h);
    }
    ctx.globalAlpha = 1;
  }
  function drawHitSplats(now) {
    for (const s of splats) {
      if (!s.screen) continue;
      const k = (now - s.t) / s.dur, d = s.size * (0.6 + 0.6 * k);
      ctx.globalAlpha = Math.max(0, 1 - k * k);
      ctx.drawImage(art.splat, s.x - d / 2, s.y - d / 2, d, d);
    }
    ctx.globalAlpha = 1;
  }

  function drawHud() {
    const y = H * 0.94, s = H * 0.03;
    ctx.fillStyle = 'rgba(14, 10, 30, 0.72)';
    roundRect(W * 0.02, H * 0.895, W * 0.96, H * 0.09, 12); ctx.fill();
    text('WAVE ' + wave, W * 0.04, y, s * 1.2, C.text, 'left', '800');
    text('BRAINS', W * 0.2, y, s, C.dim, 'left', '700');
    for (let i = 0; i < L.brains; i++) {
      ctx.globalAlpha = i < brains ? 1 : 0.18;
      text('●', W * 0.29 + i * s * 1.3, y, s * 1.4, '#ffc6e4', 'center', '800');
    }
    ctx.globalAlpha = 1;
    const bx = W * 0.52, d = s * 1.15;
    text('PEAS', bx - s * 0.5, y, s, C.dim, 'right', '700');
    for (let i = 0; i < L.hopper; i++) {
      ctx.globalAlpha = peas >= i + 1 ? 1 : 0.15 + 0.5 * Math.max(0, peas - i);
      ctx.drawImage(art.pea, bx + i * d * 1.1, y - d / 2, d, d);
    }
    ctx.globalAlpha = 1;
    text(String(score).padStart(6, '0'), W * 0.955, y, s * 1.3, C.text, 'right', '800');
  }

  // where to aim to hit zombie i (for tests): solves the arc to where it will be when the pea arrives
  function aimAt(i, part) {
    const z = zombies.filter(alive)[i];
    if (!z) return null;
    const ty = z.k.h * (part === 'head' ? 1 - z.k.head / 2 : 0.55), v = L.peaSpeed, g = L.gravity;
    let zt = z.z, t = 0, dir = null;
    for (let it = 0; it < 5; it++) {
      zt = Math.max(L.reachZ, z.z - (z.stagger > 0 ? 0 : z.speed) * t);
      const x = xAt(z, zt, z.age + t), D = Math.hypot(x, zt), dy = ty - L.eye;
      const th = Math.atan((v * v - Math.sqrt(Math.max(0, v ** 4 - g * (g * D * D + 2 * dy * v * v)))) / (g * D));
      t = D / (v * Math.cos(th));
      dir = [x / D * Math.cos(th), Math.sin(th), zt / D * Math.cos(th)];
    }
    return { x: W / 2 + F() * dir[0] / dir[2], y: HY() - F() * dir[1] / dir[2] };
  }

  return {
    enter() { last = 0; startSpooky(); },
    exit() { stopSpooky(); },
    buttons: () => (phase === 'over'
      ? [btn('Again', 0.4, 0.66, 0.18, 0.1, () => go(peaBrains())), btn('Menu', 0.6, 0.66, 0.18, 0.1, () => go(menuScene))]
      : []),
    shot(x, y, lagMs) {
      if (phase === 'loading' || phase === 'over') return;
      if (peas < 1) { sfx.peaEmpty(); return; }
      peas -= 1; lastFire = performance.now() / 1000;
      sfx.peaShot();
      launch(x, y, lagMs);
    },
    draw(now) {
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
      last = now;
      update(dt, now);
      const sh = shake * H * 0.014;
      backdrop(art.bg.src, Math.sin(now / 23) * sh, Math.cos(now / 29) * sh, 1.03);
      if (phase === 'loading') { text('Loading…', W / 2, H * 0.45, H * 0.05, C.text, 'center', '800'); return; }
      drawGroundSplats(now);
      // far to near: zombies and peas in flight, so a pea passes in front of what it flew past
      const items = zombies.map((z) => ({ z: z.z, draw: () => drawZombie(z) }))
        .concat(shots.map((p) => ({ z: p.z, draw: () => drawPea(p) })));
      items.sort((a, b) => b.z - a.z).forEach((it) => it.draw());
      drawHitSplats(now);
      for (const p of popups) {
        ctx.globalAlpha = Math.max(0, 1 - (now - p.t) / 1400);
        text(p.text, p.x, p.y - H * 0.04 - (now - p.t) * 0.04, H * (p.big ? 0.06 : 0.04), p.sad ? '#ffc6e4' : '#f4ffd0', 'center', '800');
        ctx.globalAlpha = 1;
      }
      drawHud();
      if (wave === 1 && (phase === 'intro' || (phase === 'fight' && waveT < 9))) {
        ctx.fillStyle = 'rgba(14, 10, 30, 0.6)';
        roundRect(W * 0.2, H * 0.11, W * 0.6, H * 0.08, 12); ctx.fill();
        text('Giant peas drop: aim ABOVE the far zombies', W / 2, H * 0.15, H * 0.034, '#f4ffd0', 'center', '800');
      }
      if (banner && phase !== 'over') {
        ctx.fillStyle = 'rgba(14, 10, 30, 0.6)';
        roundRect(W * 0.3, H * 0.36, W * 0.4, H * 0.12, 14); ctx.fill();
        text(banner, W / 2, H * 0.42, H * 0.055, C.text, 'center', '800');
      }
      if (phase === 'over') {
        ctx.fillStyle = C.panel;
        roundRect(W * 0.3, H * 0.2, W * 0.4, H * 0.56, 18); ctx.fill();
        text('They ate your brains!', W / 2, H * 0.3, H * 0.06, C.text, 'center', '800');
        text(score + ' points', W / 2, H * 0.42, H * 0.06, '#e8c35a', 'center', '800');
        text('Held the lawn until wave ' + wave, W / 2, H * 0.51, H * 0.03, C.dim);
      }
    },
    debug: () => ({ phase, wave, score, brains, peas, loaded: loaded(), inFlight: shots.length,
      zombies: zombies.map((z) => Object.assign({ kind: z.kind, state: z.state, hp: z.hp, dist: z.z },
        art.chars[z.kind] ? (({ ax, feet, standH }) => ({ ax, feet, standH }))(zombieRect(z)) : {})) }),
    _aim: aimAt,
    _wave(n) { wave = n; zombies = []; shots = []; toSpawn = []; setPhase('intro', 'Wave ' + n); },
    _spawn(kind) { spawn(kind); },
    _solo(kind) { zombies = []; shots = []; toSpawn = []; setPhase('fight'); spawn(kind); }, // one zombie, nothing else coming
  };
}
