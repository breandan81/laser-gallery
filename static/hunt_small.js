// Small Game: rabbits and squirrels with a .22, the quick and simple side of Deer Season (hunt.js).
// Rabbits hop about on the grass; squirrels forage, sit on the log and climb the two oaks. A hit in
// the head or chest is clean and the next one turns up at once; anywhere else on the animal shows
// where to aim instead. Uses the scope offset from Deer Season only if this screen says so, so it
// can be played with a plain laser gun without changing the scope's settings.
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

function smallSetup() {
  const keep = () => huntStore.set('hunt.prefs', huntPrefs);
  return {
    aimOffset: smallOffset,
    buttons: () => [btn('Start', 0.5, 0.36, 0.44, 0.13, () => go(smallGame())),
      btn('Size: ' + { 3: 'small (harder)', 6: 'normal', 9: 'big (easier)' }[smallZoom()], 0.5, 0.51, 0.44, 0.11, () => { huntPrefs.smallZoom = { 3: 6, 6: 9, 9: 3 }[smallZoom()]; keep(); }),
    ].concat(huntScope.set ? [btn('Gun: ' + (huntPrefs.smallScope !== false ? 'with the scope' : 'plain laser'), 0.5, 0.64, 0.44, 0.11, () => { huntPrefs.smallScope = huntPrefs.smallScope === false; keep(); })]
      : [btn('Sight in a scope', 0.5, 0.64, 0.44, 0.11, () => go(huntSightIn(smallSetup)))])
      .concat([btn('Menu', 0.5, 0.77, 0.44, 0.11, () => go(menuScene))]),
    draw() {
      text('SMALL GAME', W / 2, H * 0.18, H * 0.09, C.text, 'center', '800');
      text('Rabbits and squirrels. Aim for the head, or just behind the front leg.', W / 2, H * 0.89, H * 0.034, C.dim);
    },
  };
}

function smallGame() {
  const rand = (a, b) => a + Math.random() * (b - a), zoom = smallZoom();
  let phase = 'loading', last = 0, n = 0, a = null, shots = [], note = null, wait = null;
  const log = [], art = {};
  for (const [k, rigs] of Object.entries(SMALL_RIGS)) for (const pose of Object.keys(rigs)) { const im = new Image(); im.src = `/static/art/hunt/${k}_${pose}.webp`; art[k + '_' + pose] = im; }
  const NAME = { rabbit: 'Rabbit', squirrel: 'Squirrel' };
  const inch = (yd) => zoom * HUNT.distIn / (yd * 36) * huntInX();
  const say1 = (t, color) => { note = { t, color, at: performance.now() }; };

  // a visit: steps of [pose, seconds, sideways, upward] (speeds in screen widths and heights a second)
  function next() {
    if (n >= SMALL.count) { phase = 'over'; sfx.done(); return; }
    n += 1; shots = []; wait = null;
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
    a.i = -1; step(); phase = 'watch';
    if (kind === 'squirrel') sfx.squirrel();
  }
  function step() {
    a.i += 1; a.st = 0;
    const s = a.steps[a.i]; if (!s) return;
    a.pose = s[0]; a.vx = a.dir * s[2] * W; a.vy = -s[3] * H;
  }
  function bolt() {
    if (a.state !== 'calm') return;
    a.state = 'bolt';
    if (a.where === 'tree') { a.vy = -0.6 * H; a.vx = 0; } else { a.pose = 'run'; a.vx = a.dir * 0.55 * W; a.vy = 0; }
  }
  function visitOver() {
    const got = shots.find((s) => s.clean), hurt = shots.find((s) => s.what === 'hurt');
    log.push(got ? 'clean' : hurt ? 'hurt' : shots.length ? 'miss' : 'away');
    if (hurt && !got) { phase = 'review'; sfx.hurt(); return; }
    if (!got) say1(shots.length ? 'Missed: it got away' : 'It ran off', C.text);
    next();
  }
  function update(dt, now) {
    if (phase === 'loading') { if (Object.values(art).every((im) => im.complete && im.naturalWidth)) next(); return; }
    if (phase !== 'watch') return;
    a.t += dt; a.st += dt; a.x += a.vx * dt; a.y += a.vy * dt;
    if (a.state === 'calm' && a.st > a.steps[a.i][1]) step();
    a.hop = a.pose === 'run' ? Math.abs(Math.sin(a.t * 9)) * 2.5 * inch(a.yd) : 0;
    if (a.state === 'down' && a.y < a.ground) { a.vy += 2.2 * H * dt; if (a.y + a.vy * dt >= a.ground) { a.y = a.ground; a.vy = 0; sfx.huntDirt(); } }
    a.hist.push({ t: now, x: a.x, y: a.y - a.hop, pose: a.pose, dir: a.dir, vx: a.vx, live: a.state !== 'down' });
    if (a.hist.length > 90) a.hist.shift();
    if (wait && (wait.left -= dt) <= 0) { visitOver(); return; }
    if (a.state !== 'down' && (a.x < -0.14 * W || a.x > 1.14 * W || a.y < -0.02 * H)) visitOver();
  }
  function fire(x, y, lagMs) {
    if (phase !== 'watch') return;
    sfx.rimfire();
    const when = performance.now() - lagMs;
    let h = a.hist[0];
    for (let i = a.hist.length - 1; i >= 0; i--) if (a.hist[i].t <= when) { h = a.hist[i]; break; }
    if (!h || !h.live) return;
    const b = huntAt(SMALL_RIFLE, a.yd), rig = SMALL_RIGS[a.kind][h.pose], im = art[a.kind + '_' + h.pose], k = inch(a.yd) / rig.s;
    const hit = [rig.x + h.dir * (x - h.x) / k, im.naturalHeight - (h.y - (y - b.path * inch(a.yd))) / k];
    const u = hit[0] / im.naturalWidth, v = hit[1] / im.naturalHeight;
    const what = smallJudge(a.kind, h.pose, hit[0], hit[1], u >= 0 && u < 1 && v >= 0 && v < 1 && alphaAt(im, u, v) >= 0.5);
    const clean = what === 'head' || what === 'chest';
    shots.push({ what, clean, hit, pose: h.pose, dir: h.dir });
    if (clean) {
      sfx.huntThump(); sfx.ding();
      say1(NAME[a.kind] + '! Clean hit', '#7ee08a');
      a.state = 'down'; a.pose = 'down'; a.vx = 0; a.vy = 0; wait = { left: 1.5 };
    } else {
      if (what === 'miss') sfx.huntDirt(); else sfx.huntThump();
      if (what === 'fur') say1(a.kind === 'rabbit' ? 'Just an ear' : 'Just the tail', C.text);
      bolt();
    }
  }
  function sprite(pose, x, y, dir, k) {
    const im = art[a.kind + '_' + pose];
    ctx.save(); ctx.imageSmoothingQuality = 'high'; ctx.translate(x, y); ctx.scale(dir * k, k);
    ctx.drawImage(im, -SMALL_RIGS[a.kind][pose].x, -im.naturalHeight); ctx.restore();
  }
  function drawReview() {
    ctx.fillStyle = 'rgba(8, 20, 34, 0.86)'; ctx.fillRect(0, 0, W, H);
    const s = shots.find((q) => q.what === 'hurt'), rig = SMALL_RIGS[a.kind][s.pose], im = art[a.kind + '_' + s.pose];
    text('Only hurt it', W / 2, H * 0.16, H * 0.08, C.warn, 'center', '800');
    text('Aim inside a green circle for a clean hit', W / 2, H * 0.25, H * 0.04, C.text);
    const k = Math.min(W * 0.5 / im.naturalWidth, H * 0.48 / im.naturalHeight), x0 = W / 2 - s.dir * (im.naturalWidth / 2 - rig.x) * k, y0 = H * 0.8;
    sprite(s.pose, x0, y0, s.dir, k);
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
      sprite(a.pose, a.x, a.y - a.hop, a.dir, inch(a.yd) / SMALL_RIGS[a.kind][a.pose].s);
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
    _set(o) { Object.assign(a, { kind: o.kind, where: o.where || 'grass', yd: 27, dir: o.dir || 1, x: W / 2, y: (o.y || 0.8) * H, ground: 0.8 * H, state: 'calm', hist: [], steps: [[o.pose, 999, 0, 0]], i: -1 }); step(); },
    _hold(p) { const rig = SMALL_RIGS[a.kind][a.pose], k = inch(a.yd) / rig.s; return [a.x + a.dir * (p[0] - rig.x) * k, a.y - a.hop - (art[a.kind + '_' + a.pose].naturalHeight - p[1]) * k + huntAt(SMALL_RIFLE, a.yd).path * inch(a.yd)]; },
  };
}
