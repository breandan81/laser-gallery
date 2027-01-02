// Small Game: rabbits and squirrels with a .22, the quick and simple side of Deer Season (hunt.js).
// Rabbits hop about on the grass; squirrels forage, sit on the log and climb the two oaks. A hit in
// the head or chest is clean and the next one turns up at once; anywhere else on the animal shows
// where to aim instead. Uses the scope offset from Deer Season only if this screen says so, so it can
// be played with a plain laser gun without changing the scope's settings.
// Machine gun mode (smallSwarm): a minute of them all at once; hold the laser on to keep firing.
'use strict';

const SMALL_RIFLE = { name: '.22 LR', load: '40 gr', grains: 40, v: [1255, 1017, 915, 830], pen: 10, zero: 25, sight: 1.5 };
// Sprite pixels: s = pixels an inch; x = the middle of the body; head, chest = [x, y, r];
// fur = boxes that are only ears or tail: a hit there does no harm
const SMALL_RIGS = {
  rabbit: {
    sit: { s: 37, x: 260, head: [430, 142, 50], chest: [350, 252, 64], fur: [[335, 0, 418, 92]] },
    feed: { s: 37, x: 260, head: [452, 148, 50], chest: [352, 155, 62], fur: [[310, 0, 395, 55]] },
    stand: { s: 37, x: 120, head: [172, 106, 48], chest: [135, 232, 56], fur: [[90, 0, 155, 68]] },
    run: { s: 37, x: 340, head: [542, 118, 48], chest: [468, 205, 58], fur: [[465, 0, 520, 78]] },
    down: { s: 37, x: 350 },
  },
  squirrel: {
    sit: { s: 42, x: 300, head: [452, 95, 48], chest: [335, 208, 56], fur: [[0, 0, 145, 464], [145, 0, 255, 135]] },
    ground: { s: 41, x: 470, head: [682, 135, 46], chest: [572, 118, 52], fur: [[0, 0, 305, 231]] },
    climb: { s: 33, x: 127, head: [127, 52, 38], chest: [127, 140, 44], fur: [[0, 335, 255, 585]] },
    run: { s: 38, x: 450, head: [668, 100, 42], chest: [588, 140, 50], fur: [[0, 0, 300, 135]] },
    down: { s: 38, x: 450 },
  },
};
const SMALL = {
  count: 10,
  bg: '/static/art/hunt/bg_small.jpg',
  // places in the picture (fractions of it): y is where the feet go, yd sets the size and bullet path
  grass: [{ x: [0.2, 0.8], y: 0.87, yd: 20 }, { x: [0.33, 0.66], y: 0.78, yd: 27 }],
  log: { x: [0.46, 0.56], y: 0.611, yd: 45 },
  trees: [{ x: 0.262, y: 0.765, yd: 30 }, { x: 0.735, y: 0.73, yd: 35 }],
};
// what a hit at a sprite pixel does
function smallJudge(kind, pose, px, py, solid) {
  const r = SMALL_RIGS[kind][pose], near = (c) => Math.hypot(px - c[0], py - c[1]) <= c[2];
  if (!solid) return 'miss';
  if (near(r.head)) return 'head';
  if (near(r.chest)) return 'chest';
  return r.fur.some(([x0, y0, x1, y1]) => px >= x0 && px <= x1 && py >= y0 && py <= y1) ? 'fur' : 'hurt';
}
const smallOffset = () => (huntScope.set && huntPrefs.smallScope !== false ? huntScope : { x: 0, y: 0 });
const smallZoom = () => huntPrefs.smallZoom || 6;

const smallPlay = () => (huntPrefs.smallGun === 'mg' ? smallSwarm() : smallGame());

function smallSetup() {
  const keep = () => huntStore.set('hunt.prefs', huntPrefs);
  return {
    aimOffset: smallOffset,
    buttons: () => [btn('Start', 0.5, 0.33, 0.44, 0.12, () => go(smallPlay())),
      btn('Gun: ' + (huntPrefs.smallGun === 'mg' ? 'machine gun' : '.22 rifle'), 0.5, 0.46, 0.44, 0.105, () => { huntPrefs.smallGun = huntPrefs.smallGun === 'mg' ? '22' : 'mg'; keep(); }),
      btn('Size: ' + { 3: 'small (harder)', 6: 'normal', 9: 'big (easier)' }[smallZoom()], 0.5, 0.58, 0.44, 0.105, () => { huntPrefs.smallZoom = { 3: 6, 6: 9, 9: 3 }[smallZoom()]; keep(); }),
    ].concat(huntScope.set ? [btn('Aim: ' + (huntPrefs.smallScope !== false ? 'with the scope' : 'plain laser'), 0.5, 0.7, 0.44, 0.105, () => { huntPrefs.smallScope = huntPrefs.smallScope === false; keep(); })]
      : [btn('Sight in a scope', 0.5, 0.7, 0.44, 0.105, () => go(huntSightIn(smallSetup)))])
      .concat([btn('Menu', 0.5, 0.82, 0.44, 0.105, () => go(menuScene))]),
    draw() {
      text('SMALL GAME', W / 2, H * 0.18, H * 0.09, C.text, 'center', '800');
      const best = (huntPrefs.smallBest || {})[smallZoom()];
      text(huntPrefs.smallGun === 'mg' ? 'One minute, as many as you can. Hold the trigger to keep firing.' + (best ? `  Best: ${best}` : '')
        : 'Rabbits and squirrels. Aim for the head, or just behind the front leg.', W / 2, H * 0.92, H * 0.034, C.dim);
    },
  };
}

// ---- an animal's visit, in either mode
const smallArt = () => {
  const art = {};
  for (const [k, rigs] of Object.entries(SMALL_RIGS)) for (const pose of Object.keys(rigs)) { const im = new Image(); im.src = `/static/art/hunt/${k}_${pose}.webp`; art[k + '_' + pose] = im; }
  return art;
};
const smallReady = (art) => Object.values(art).every((im) => im.complete && im.naturalWidth);
const smallInch = (yd) => smallZoom() * HUNT.distIn / (yd * 36) * huntInX(); // screen px to an inch on the animal
// steps of [pose, seconds, sideways, upward] (speeds in screen widths and heights a second)
function smallVisit() {
  const rand = (a, b) => a + Math.random() * (b - a);
  let a = null;
  const kind = Math.random() < 0.5 ? 'rabbit' : 'squirrel', dir = pick([1, -1]);
  const where = kind === 'rabbit' ? 'grass' : pick(['tree', 'tree', 'log', 'grass']);
  const still = kind === 'rabbit' ? ['sit', 'feed', 'stand'] : ['sit', 'ground'];
  a = { kind, dir, where, pose: null, vx: 0, vy: 0, t: 0, state: 'calm', hist: [], hop: 0 };
  if (where === 'tree') {
    const s = pick(SMALL.trees);
    Object.assign(a, { yd: s.yd, x: (s.x + rand(-0.015, 0.015)) * W, y: s.y * H, ground: s.y * H });
    a.steps = [['climb', rand(0.9, 1.4), 0, 0.22], ['climb', rand(3, 4.5), 0, 0], ['climb', 0.5, 0, 0.2], ['climb', rand(2.5, 4), 0, 0], ['climb', 99, 0, 0.3]];
  } else {
    const s = where === 'log' ? SMALL.log : pick(SMALL.grass), x = rand(...s.x), run = where === 'log' ? 0.12 : 0.28;
    const mid = where === 'log' ? 0.15 : rand(0.3, 0.6);
    // (on the log it pops up and sits; on the grass it runs in from the nearer side)
    Object.assign(a, { yd: s.yd, y: s.y * H, ground: s.y * H });
    if (where === 'log') {
      a.x = x * W;
      a.steps = [['sit', rand(3, 4.5), 0, 0], ['ground', rand(2.5, 4), 0, 0], ['sit', rand(2, 3.5), 0, 0], ['run', 99, 0.3, 0]];
    } else {
      a.dir = x < 0.5 ? 1 : -1;
      const from = a.dir > 0 ? -0.1 : 1.1;
      a.x = from * W;
      a.steps = [['run', Math.abs(x - from) / run, run, 0], [pick(still), rand(3, 4.5), 0, 0], ['run', mid, 0.2, 0], [pick(still), rand(3, 4.5), 0, 0], ['run', 99, 0.35, 0]];
    }
  }
  a.i = -1; smallStep(a);
  return a;
}
function smallStep(a) {
  a.i += 1; a.st = 0;
  const s = a.steps[a.i]; if (!s) return;
  a.pose = s[0]; a.vx = a.dir * s[2] * W; a.vy = -s[3] * H;
}
function smallBolt(a) {
  if (a.state !== 'calm') return;
  a.state = 'bolt';
  if (a.where === 'tree') { a.vy = -0.6 * H; a.vx = 0; } else { a.pose = 'run'; a.vx = a.dir * 0.55 * W; a.vy = 0; }
}
function smallDown(a) { a.state = 'down'; a.pose = 'down'; a.vx = 0; a.vy = 0; a.downFor = 0; }
function smallMove(a, dt, now) {
  a.t += dt; a.st += dt; a.x += a.vx * dt; a.y += a.vy * dt;
  if (a.state === 'calm' && a.st > a.steps[a.i][1]) smallStep(a);
  a.hop = a.pose === 'run' ? Math.abs(Math.sin(a.t * 9)) * 2.5 * smallInch(a.yd) : 0;
  if (a.state === 'down') {
    a.downFor += dt;
    if (a.y < a.ground) { a.vy += 2.2 * H * dt; if (a.y + a.vy * dt >= a.ground) { a.y = a.ground; a.vy = 0; sfx.huntDirt(); } }
  }
  a.hist.push({ t: now, x: a.x, y: a.y - a.hop, pose: a.pose, dir: a.dir, vx: a.vx, live: a.state !== 'down' });
  if (a.hist.length > 90) a.hist.shift();
}
const smallGone = (a) => a.state !== 'down' && (a.x < -0.14 * W || a.x > 1.14 * W || a.y < -0.02 * H);
// what a shot aimed at (x, y), fired at time `when`, does to it; null if it was already down
function smallHit(art, a, x, y, when) {
  let h = a.hist[0];
  for (let i = a.hist.length - 1; i >= 0; i--) if (a.hist[i].t <= when) { h = a.hist[i]; break; }
  if (!h || !h.live) return null;
  const inch = smallInch(a.yd), rig = SMALL_RIGS[a.kind][h.pose], im = art[a.kind + '_' + h.pose], k = inch / rig.s;
  const hit = [rig.x + h.dir * (x - h.x) / k, im.naturalHeight - (h.y - (y - huntAt(SMALL_RIFLE, a.yd).path * inch)) / k];
  const u = hit[0] / im.naturalWidth, v = hit[1] / im.naturalHeight;
  return { what: smallJudge(a.kind, h.pose, hit[0], hit[1], u >= 0 && u < 1 && v >= 0 && v < 1 && alphaAt(im, u, v) >= 0.5), hit, pose: h.pose, dir: h.dir };
}
function smallSprite(art, kind, pose, x, y, dir, k) {
  const im = art[kind + '_' + pose];
  ctx.save(); ctx.imageSmoothingQuality = 'high'; ctx.translate(x, y); ctx.scale(dir * k, k);
  ctx.drawImage(im, -SMALL_RIGS[kind][pose].x, -im.naturalHeight); ctx.restore();
}
const smallDraw = (art, a) => smallSprite(art, a.kind, a.pose, a.x, a.y - a.hop, a.dir, smallInch(a.yd) / SMALL_RIGS[a.kind][a.pose].s);

function smallGame() {
  let phase = 'loading', last = 0, n = 0, a = null, shots = [], note = null, wait = null;
  const log = [], art = smallArt();
  const NAME = { rabbit: 'Rabbit', squirrel: 'Squirrel' };
  const say1 = (t, color) => { note = { t, color, at: performance.now() }; };

  function next() {
    if (n >= SMALL.count) { phase = 'over'; sfx.done(); return; }
    n += 1; shots = []; wait = null;
    a = smallVisit(); phase = 'watch';
    if (a.kind === 'squirrel') sfx.squirrel();
  }
  function visitOver() {
    const got = shots.find((s) => s.clean), hurt = shots.find((s) => s.what === 'hurt');
    log.push(got ? 'clean' : hurt ? 'hurt' : shots.length ? 'miss' : 'away');
    if (hurt && !got) { phase = 'review'; sfx.hurt(); return; }
    if (!got) say1(shots.length ? 'Missed: it got away' : 'It ran off', C.text);
    next();
  }
  function update(dt, now) {
    if (phase === 'loading') { if (smallReady(art)) next(); return; }
    if (phase !== 'watch') return;
    smallMove(a, dt, now);
    if (wait && (wait.left -= dt) <= 0) { visitOver(); return; }
    if (smallGone(a)) visitOver();
  }
  function fire(x, y, lagMs) {
    if (phase !== 'watch') return;
    sfx.rimfire();
    const r = smallHit(art, a, x, y, performance.now() - lagMs);
    if (!r) return;
    const { what } = r;
    const clean = what === 'head' || what === 'chest';
    shots.push(Object.assign(r, { clean }));
    if (clean) {
      sfx.huntThump(); sfx.ding();
      say1(NAME[a.kind] + '! Clean hit', '#7ee08a');
      smallDown(a); wait = { left: 1.5 };
    } else {
      if (what === 'miss') sfx.huntDirt(); else sfx.huntThump();
      if (what === 'fur') say1(a.kind === 'rabbit' ? 'Just an ear' : 'Just the tail', C.text);
      smallBolt(a);
    }
  }
  function drawReview() {
    ctx.fillStyle = 'rgba(8, 20, 34, 0.86)'; ctx.fillRect(0, 0, W, H);
    const s = shots.find((q) => q.what === 'hurt'), rig = SMALL_RIGS[a.kind][s.pose], im = art[a.kind + '_' + s.pose];
    text('Only hurt it', W / 2, H * 0.16, H * 0.08, C.warn, 'center', '800');
    text('Aim inside a green circle for a clean hit', W / 2, H * 0.25, H * 0.04, C.text);
    const k = Math.min(W * 0.5 / im.naturalWidth, H * 0.48 / im.naturalHeight), x0 = W / 2 - s.dir * (im.naturalWidth / 2 - rig.x) * k, y0 = H * 0.8;
    smallSprite(art, a.kind, s.pose, x0, y0, s.dir, k);
    const at = (p) => [x0 + s.dir * (p[0] - rig.x) * k, y0 - (im.naturalHeight - p[1]) * k];
    for (const c of [rig.head, rig.chest]) { ctx.beginPath(); ctx.arc(...at(c), c[2] * k, 0, Math.PI * 2); ctx.lineWidth = 4; ctx.strokeStyle = '#7ee08a'; ctx.stroke(); }
    ctx.beginPath(); ctx.arc(...at(s.hit), H * 0.011, 0, Math.PI * 2); ctx.fillStyle = '#10151c'; ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = C.warn; ctx.stroke();
  }
  return {
    aimOffset: smallOffset,
    enter() { last = 0; },
    buttons() {
      if (phase === 'review') return [btn(n >= SMALL.count ? 'Results' : 'Next', 0.5, 0.91, 0.24, 0.11, next)];
      if (phase === 'over') return [btn('Go again', 0.37, 0.82, 0.22, 0.11, () => go(smallGame())), btn('Menu', 0.63, 0.82, 0.22, 0.11, () => go(menuScene))];
      return [];
    },
    shot: fire,
    draw(now) {
      const dt = last ? Math.min(0.05, Math.max(0, (now - last) / 1000)) : 0;
      last = now;
      update(dt, now);
      backdrop(SMALL.bg);
      const c = (r) => log.filter((l) => l === r).length;
      if (phase === 'loading') { text('Loading\u2026', W / 2, H * 0.45, H * 0.05, C.text, 'center', '800'); return; }
      if (phase === 'review') { drawReview(); return; }
      if (phase === 'over') {
        ctx.fillStyle = 'rgba(8, 20, 34, 0.86)'; ctx.fillRect(0, 0, W, H);
        text(c('clean') >= 9 ? 'Sharpshooter!' : c('clean') >= 6 ? 'Great shooting!' : 'Good hunt!', W / 2, H * 0.2, H * 0.09, C.text, 'center', '800');
        text(`${c('clean')} of ${SMALL.count} clean hits`, W / 2, H * 0.36, H * 0.075, '#7ee08a', 'center', '800');
        [['Only hurt', c('hurt')], ['Missed', c('miss')], ['Ran off before a shot', c('away')]].forEach(([t, v], i) => {
          text(t, W * 0.36, H * (0.49 + i * 0.07), H * 0.042, C.text, 'left'); text(String(v), W * 0.64, H * (0.49 + i * 0.07), H * 0.046, C.text, 'right', '800'); });
        return;
      }
      smallDraw(art, a);
      if (note) {
        const age = performance.now() - note.at;
        if (age > 1800) note = null;
        else {
          ctx.globalAlpha = Math.min(1, (1800 - age) / 400);
          ctx.fillStyle = 'rgba(8, 20, 34, 0.72)'; roundRect(W * 0.3, H * 0.11, W * 0.4, H * 0.1, 12); ctx.fill();
          text(note.t, W / 2, H * 0.161, H * 0.048, note.color, 'center', '800'); ctx.globalAlpha = 1;
        }
      }
      ctx.fillStyle = 'rgba(8, 20, 34, 0.72)'; roundRect(W * 0.02, H * 0.925, W * 0.96, H * 0.065, 12); ctx.fill();
      text(`${Math.min(n, SMALL.count)} of ${SMALL.count}`, W * 0.04, H * 0.958, H * 0.036, C.text, 'left', '800');
      text('Clean hits ' + (c('clean') + (shots.some((s) => s.clean) ? 1 : 0)), W * 0.96, H * 0.958, H * 0.036, '#7ee08a', 'right', '800');
    },
    debug: () => ({ phase, n, log, shots: shots.map((s) => ({ what: s.what, pose: s.pose })), a: a && { kind: a.kind, pose: a.pose, state: a.state, where: a.where, x: a.x, y: a.y, ground: a.ground, yd: a.yd } }),
    // tests: this animal, holding this pose, here; and where to hold to hit a sprite pixel
    _set(o) { Object.assign(a, { kind: o.kind, where: o.where || 'grass', yd: 27, dir: o.dir || 1, x: W / 2, y: (o.y || 0.8) * H, ground: 0.8 * H, state: 'calm', hist: [], steps: [[o.pose, 999, 0, 0]], i: -1 }); smallStep(a); },
    _hold(p) { const rig = SMALL_RIGS[a.kind][a.pose], k = smallInch(a.yd) / rig.s; return [a.x + a.dir * (p[0] - rig.x) * k, a.y - a.hop - (art[a.kind + '_' + a.pose].naturalHeight - p[1]) * k + huntAt(SMALL_RIFLE, a.yd).path * smallInch(a.yd)]; },
  };
}

// ---------------------------------------------------------------- machine gun
// Any hit on the body counts here. A laser held on keeps firing; a gun that only flashes once a
// pull gets a short burst instead.
const SWARM = { secs: 60, rate: 11, spread: 0.006, burst: 4, most: [5, 9] }; // rounds a second, scatter (of W), rounds a pull, animals at once (start, end)
function smallSwarm() {
  const art = smallArt();
  let phase = 'loading', last = 0, left = SWARM.secs, herd = [], spawnT = 0, fired = 0, lastRound = 0, burst = null, puffs = [], pops = [], best = false, beeped = 0;
  const got = { rabbit: 0, squirrel: 0 }, total = () => got.rabbit + got.squirrel;
  function spawn() {
    let a = smallVisit();
    const taken = (v) => v.where !== 'grass' && herd.some((o) => o.where === v.where && o.yd === v.yd && o.state !== 'down');
    while (taken(a)) a = smallVisit(); // one to a tree, one on the log
    a.steps.forEach((s) => { if (s[1] < 90 && !s[2] && !s[3]) s[1] *= 0.6; }); // they don't hang about
    herd.push(a);
    if (a.kind === 'squirrel' && Math.random() < 0.4) sfx.squirrel();
  }
  function round(x, y, when) {
    lastRound = performance.now(); fired += 1; sfx.mgun();
    x += (Math.random() - 0.5) * 2 * SWARM.spread * W; y += (Math.random() - 0.5) * 2 * SWARM.spread * W;
    puffs.push({ x, y, t: lastRound }); if (puffs.length > 24) puffs.shift();
    for (const a of herd.slice().sort((p, q) => p.yd - q.yd)) { // nearest first
      const r = smallHit(art, a, x, y, when);
      if (!r) continue;
      if (r.what !== 'miss' && r.what !== 'fur') {
        got[a.kind] += 1; smallDown(a); sfx.huntThump();
        pops.push({ x: a.x, y: a.y - 9 * smallInch(a.yd), t: lastRound });
        return;
      }
      if (Math.hypot(x - a.x, y - a.y) < 0.08 * W && Math.random() < 0.25) smallBolt(a);
    }
  }
  function update(dt, now) {
    if (phase === 'loading') { if (smallReady(art)) { phase = 'play'; for (let i = 0; i < 3; i++) spawn(); sfx.roundStart(); } return; }
    if (phase !== 'play') return;
    left -= dt; spawnT -= dt;
    if (left <= 5 && Math.ceil(left) !== beeped && left > 0) { beeped = Math.ceil(left); sfx.tick(); }
    if (left <= 0) {
      phase = 'over'; burst = null; sfx.done();
      const all = huntPrefs.smallBest || {};
      if (total() > (all[smallZoom()] || 0)) { best = true; huntPrefs.smallBest = Object.assign({}, all, { [smallZoom()]: total() }); huntStore.set('hunt.prefs', huntPrefs); }
      return;
    }
    const most = SWARM.most[0] + (SWARM.most[1] - SWARM.most[0]) * (1 - left / SWARM.secs);
    if (spawnT <= 0 && herd.filter((a) => a.state !== 'down').length < most) { spawn(); spawnT = 0.35; }
    herd.forEach((a) => smallMove(a, dt, now));
    herd = herd.filter((a) => !smallGone(a) && !(a.state === 'down' && a.downFor > 1.3));
    if (burst && performance.now() - lastRound >= 1000 / SWARM.rate) {
      const b = burst; if (--b.left <= 0) burst = null;
      round(b.x, b.y, performance.now() - b.lag);
    }
  }
  return {
    aimOffset: smallOffset,
    enter() { last = 0; },
    buttons: () => (phase === 'over' ? [btn('Go again', 0.37, 0.82, 0.22, 0.11, () => go(smallSwarm())), btn('Menu', 0.63, 0.82, 0.22, 0.11, () => go(menuScene))] : []),
    shot(x, y, lagMs) {
      if (phase !== 'play') return;
      burst = { left: SWARM.burst - 1, x, y, lag: lagMs };
      round(x, y, performance.now() - lagMs);
    },
    beam(x, y, lagMs) {
      if (phase !== 'play') return;
      burst = null; // the laser is being held on: it says where every round goes
      if (performance.now() - lastRound >= 1000 / SWARM.rate) round(x, y, performance.now() - lagMs);
    },
    draw(now) {
      const dt = last ? Math.min(0.05, Math.max(0, (now - last) / 1000)) : 0;
      last = now;
      update(dt, now);
      backdrop(SMALL.bg);
      if (phase === 'loading') { text('Loading\u2026', W / 2, H * 0.45, H * 0.05, C.text, 'center', '800'); return; }
      if (phase === 'over') {
        ctx.fillStyle = 'rgba(8, 20, 34, 0.86)'; ctx.fillRect(0, 0, W, H);
        text('Time!', W / 2, H * 0.2, H * 0.09, C.text, 'center', '800');
        text(String(total()), W / 2, H * 0.38, H * 0.16, '#7ee08a', 'center', '800');
        text(`${got.rabbit} rabbit${got.rabbit === 1 ? '' : 's'} and ${got.squirrel} squirrel${got.squirrel === 1 ? '' : 's'}`, W / 2, H * 0.53, H * 0.05, C.text);
        text(best ? 'New best!' : `Best: ${(huntPrefs.smallBest || {})[smallZoom()] || 0}`, W / 2, H * 0.62, H * 0.05, best ? C.accent : C.dim, 'center', '800');
        text(`${fired} rounds fired`, W / 2, H * 0.7, H * 0.036, C.dim);
        return;
      }
      herd.slice().sort((p, q) => q.yd - p.yd).forEach((a) => smallDraw(art, a));
      const t = performance.now();
      puffs = puffs.filter((p) => t - p.t < 260); pops = pops.filter((p) => t - p.t < 700);
      for (const p of puffs) { const k = (t - p.t) / 260; ctx.globalAlpha = 0.6 * (1 - k); ctx.beginPath(); ctx.arc(p.x, p.y, H * (0.006 + 0.014 * k), 0, Math.PI * 2); ctx.fillStyle = '#a89c86'; ctx.fill(); }
      for (const p of pops) { const k = (t - p.t) / 700; ctx.globalAlpha = 1 - k; text('+1', p.x, p.y - k * H * 0.05, H * 0.05, '#7ee08a', 'center', '800'); }
      ctx.globalAlpha = 1;
      ctx.fillStyle = 'rgba(8, 20, 34, 0.72)'; roundRect(W * 0.02, H * 0.925, W * 0.96, H * 0.065, 12); ctx.fill();
      text(`${Math.max(0, Math.ceil(left))} seconds`, W * 0.04, H * 0.958, H * 0.038, left < 10 ? C.warn : C.text, 'left', '800');
      text('Got ' + total(), W * 0.96, H * 0.958, H * 0.04, '#7ee08a', 'right', '800');
    },
    debug: () => ({ phase, left, fired, got: total(), herd: herd.map((a) => ({ kind: a.kind, pose: a.pose, state: a.state, x: a.x, y: a.y - a.hop - 4 * smallInch(a.yd), vx: a.vx })) }),
    _left(s) { left = s; },
  };
}
