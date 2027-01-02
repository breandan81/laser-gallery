// Deer Season: shot-placement practice on whitetails and hogs. An animal wanders in and changes
// position every few seconds; take the shot when it's a good one, or let it walk. Every shot is
// judged by hunt_model.js (anatomy, bullet drop, flight time, penetration), then shown on the
// animal with its organs drawn in. The picture is to scale: at "1x" an animal is exactly the size it would look at that range; 3x and 6x are
// the same thing enlarged, distances and bullet drop included.
//
// It's also practice at knowing what you're looking at: does, button bucks and shed bucks look alike,
// and a spike taken on an antlerless hunt counts as a buck, so spikes are off limits throughout. The round view in the corner is a pair of binoculars.
//
// The laser sits below the scope, so up close it lands well under where the scope looks. Sight-in
// measures that gap (aim at a crosshair, shoot ten times, take the average) and every shot in
// here, buttons too, is moved by it. It's kept in the TV's browser, as fractions of the picture.
'use strict';

const HUNT = {
  screenIn: 96,      // width of the projected picture, inches
  distIn: 132,       // from the gun to the screen, inches (11 ft)
  eyeIn: 60,         // the hunter's eye above the ground
  count: 10,         // animals in a hunt
  sightShots: 10,
  bgs: [{ img: 'bg_woods', ground: 0.655 }, { img: 'bg_field', ground: 0.60 }],
  ranges: { close: ['25 to 75 yd', 25, 75], mid: ['50 to 150 yd', 50, 150], far: ['100 to 250 yd', 100, 250] },
  mph: 17.6,         // inches a second in one mph
};

const huntArt = (() => {
  const art = {};
  for (const b of HUNT.bgs) { const im = new Image(); im.src = `/static/art/hunt/${b.img}.jpg`; art[b.img] = im; }
  return art;
})();
function huntLoad(kinds) { // only what this hunt needs: there are eight animals' worth of pictures
  for (const k of kinds) for (const pose of Object.keys(HUNT_RIGS[k])) {
    if (huntArt[k + '_' + pose]) continue;
    const im = new Image(); im.src = `/static/art/hunt/${k}_${pose}.webp`; huntArt[k + '_' + pose] = im;
  }
}
const huntLoaded = () => Object.values(huntArt).every((im) => im.complete && im.naturalWidth);

// what can turn up, and which of them you're after; anything else that turns up is to be let go
const HUNT_GAMES = {
  antlerless: { name: 'antlerless whitetails', want: ['doe', 'button', 'shed'], mix: ['doe', 'doe', 'doe', 'button', 'shed', 'spike', 'spike', 'spike', 'deer'] },
  buck: { name: 'whitetail bucks', want: ['deer'], mix: ['deer', 'deer', 'deer', 'spike', 'spike', 'doe'] },
  whitetail: { name: 'any whitetail but spikes', want: ['deer', 'doe', 'button', 'shed'], mix: ['deer', 'deer', 'doe', 'doe', 'button', 'shed', 'spike', 'spike'] },
  fallow: { name: 'fallow deer', want: ['fallow'], mix: ['fallow'] },
  axis: { name: 'axis deer', want: ['axis'], mix: ['axis'] },
  hog: { name: 'hogs', want: ['hog'], mix: ['hog'] },
  all: { name: 'everything but spikes', want: ['deer', 'doe', 'button', 'shed', 'fallow', 'axis', 'hog'], mix: ['deer', 'doe', 'button', 'shed', 'spike', 'spike', 'fallow', 'axis', 'hog', 'hog'] },
};

// ---- settings and the scope offset, remembered on the TV
const huntStore = {
  get(key, fallback) { try { return Object.assign({}, fallback, JSON.parse(localStorage.getItem(key) || '{}')); } catch (e) { return Object.assign({}, fallback); } },
  set(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); } catch (e) { say('Could not save on this TV'); } },
};
const huntPrefs = huntStore.get('hunt.prefs', { rifle: '3030', game: 'antlerless', range: 'mid', zoom: 3 });
const huntScope = huntStore.get('hunt.scope', { x: 0, y: 0, set: false, on: true, group: 0 });
if (!HUNT_RIFLES[huntPrefs.rifle]) huntPrefs.rifle = '3030';
if (!HUNT_GAMES[huntPrefs.game]) huntPrefs.game = 'antlerless';
if (!HUNT.ranges[huntPrefs.range]) huntPrefs.range = 'mid';
const huntOffset = () => (huntScope.set && huntScope.on ? huntScope : { x: 0, y: 0 });
const huntInX = () => W / HUNT.screenIn;                 // screen px in one real inch on the wall
const huntGap = (o) => { // an offset in words: where the laser lands, seen from the crosshair
  const dx = -o.x * W / huntInX(), dy = -o.y * H / huntInX();
  return `${Math.abs(dy).toFixed(1)}" ${dy >= 0 ? 'low' : 'high'}, ${Math.abs(dx).toFixed(1)}" ${dx >= 0 ? 'right' : 'left'}`;
};

// ---------------------------------------------------------------- setup
function huntSetup() {
  const cycle = (key, list) => () => { huntPrefs[key] = list[(list.indexOf(huntPrefs[key]) + 1) % list.length]; huntStore.set('hunt.prefs', huntPrefs); };
  return {
    aimOffset: huntOffset,
    buttons: () => [
      btn('Rifle: ' + HUNT_RIFLES[huntPrefs.rifle].name, 0.27, 0.29, 0.4, 0.105, cycle('rifle', Object.keys(HUNT_RIFLES))),
      btn('Hunt: ' + HUNT_GAMES[huntPrefs.game].name, 0.27, 0.42, 0.4, 0.105, cycle('game', Object.keys(HUNT_GAMES))),
      btn('Range: ' + HUNT.ranges[huntPrefs.range][0], 0.27, 0.55, 0.4, 0.105, cycle('range', Object.keys(HUNT.ranges))),
      btn('Picture: ' + (huntPrefs.zoom === 1 ? 'life size' : huntPrefs.zoom + 'x'), 0.27, 0.68, 0.4, 0.105, cycle('zoom', [1, 3, 6])),
      btn('Start hunting', 0.73, 0.29, 0.4, 0.105, () => go(deerSeason())),
      btn('Sight in the scope', 0.73, 0.42, 0.4, 0.105, () => go(huntSightIn())),
    ].concat(huntScope.set ? [btn('Scope offset: ' + (huntScope.on ? 'on' : 'off'), 0.73, 0.55, 0.4, 0.105, () => { huntScope.on = !huntScope.on; huntStore.set('hunt.scope', huntScope); })] : [])
      .concat([btn('Menu', 0.73, 0.68, 0.4, 0.105, () => go(menuScene))]),
    draw() {
      text('DEER SEASON', W / 2, H * 0.14, H * 0.08, C.text, 'center', '800');
      const r = HUNT_RIFLES[huntPrefs.rifle];
      const path = [50, 100, 150, 200, 250].map((yd) => { const p = huntAt(r, yd).path; return `${yd} yd ${Math.abs(p) < 0.05 ? '0' : (p > 0 ? '+' : '\u2212') + Math.abs(p).toFixed(1)}"`; }).join('    ');
      text(`${r.name}, ${r.load}, zeroed at ${r.zero} yd`, W / 2, H * 0.79, H * 0.032, C.text);
      text('Bullet above or below your aim:    ' + path, W / 2, H * 0.84, H * 0.028, C.dim);
      const s = !huntScope.set ? 'Scope not sighted in: shots count exactly where the laser lands'
        : huntScope.on ? 'Scope sighted in: the laser lands ' + huntGap(huntScope) + ' of your aim' : 'Scope offset is off: shots count exactly where the laser lands';
      text(s, W / 2, H * 0.89, H * 0.03, huntScope.set ? C.dim : C.warn);
      const g = HUNT_GAMES[huntPrefs.game], others = Array.from(new Set(g.mix)).filter((k) => !g.want.includes(k)).map((k) => HUNT_KINDS[k].name.toLowerCase().replace('whitetail ', '') + 's');
      if (others.length) text('Do not shoot: ' + others.join(', '), W / 2, H * 0.95, H * 0.032, C.warn, 'center', '800');
    },
  };
}

// ---------------------------------------------------------------- sight in
// Raw laser hits go in; medians throw out flyers; the average of the rest is the offset. Then check
// shots show where the corrected shots land before it's saved.
function huntAverage(hits, target) { // hits, target in screen px -> {x, y (fractions), used, group (inches)}
  const med = (xs) => { const a = xs.slice().sort((p, q) => p - q), m = a.length >> 1; return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; };
  const mx = med(hits.map((h) => h.x)), my = med(hits.map((h) => h.y));
  const d = hits.map((h) => Math.hypot(h.x - mx, h.y - my)), limit = Math.max(0.75 * huntInX(), 3 * med(d));
  const used = hits.filter((h, i) => d[i] <= limit);
  const ax = used.reduce((s, h) => s + h.x, 0) / used.length, ay = used.reduce((s, h) => s + h.y, 0) / used.length;
  let group = 0;
  for (const a of used) for (const b of used) group = Math.max(group, Math.hypot(a.x - b.x, a.y - b.y));
  return { x: (target.x - ax) / W, y: (target.y - ay) / H, used, group: group / huntInX(), at: { x: ax, y: ay } };
}
function huntSightIn(back) { // back: the screen to return to
  const leave = () => go((back || huntSetup)());
  let hits = [], checks = [], result = null; // hits kept as fractions, so a resize can't bend them
  const target = () => ({ x: W / 2, y: H * 0.45 });
  const px = (list) => list.map((h) => ({ x: h.x * W, y: h.y * H }));
  const finish = () => { result = huntAverage(px(hits), target()); checks = []; sfx.done(); };
  return {
    aimOffset: () => (result ? result : { x: 0, y: 0 }), // while shooting the group: exactly where the laser lands
    buttons() {
      if (result) return [btn('Save', 0.28, 0.9, 0.2, 0.1, () => {
        Object.assign(huntScope, { x: result.x, y: result.y, group: result.group, set: true, on: true });
        huntStore.set('hunt.scope', huntScope); leave(); say('Scope sighted in');
      }), btn('Shoot again', 0.5, 0.9, 0.2, 0.1, () => go(huntSightIn(back))), btn('Cancel', 0.72, 0.9, 0.2, 0.1, leave)];
      return [btn('Cancel', 0.88, 0.9, 0.16, 0.1, leave)].concat(hits.length >= 5 ? [btn('That\u2019s enough', 0.12, 0.9, 0.18, 0.1, finish)] : []);
    },
    shot(x, y) {
      if (result) { checks.push({ x: x / W, y: y / H }); if (checks.length > 10) checks.shift(); sfx.hit(); return; }
      const t = target();
      if (Math.hypot(x - t.x, y - t.y) > 9 * huntInX()) { say('Too far from the crosshair: not counted'); sfx.click(); return; }
      hits.push({ x: x / W, y: y / H }); sfx.hit();
      if (hits.length >= HUNT.sightShots) finish();
    },
    draw() {
      const t = target(), u = huntInX(), R = 6 * u;
      // no pure white and nothing moving, so the camera sees the dot well; a thin bright cross to hold on
      ctx.fillStyle = '#26384f'; ctx.fillRect(t.x - R, t.y - R, 2 * R, 2 * R);
      ctx.strokeStyle = '#3d5472'; ctx.lineWidth = 1;
      for (let i = -6; i <= 6; i++) { ctx.beginPath(); ctx.moveTo(t.x + i * u, t.y - R); ctx.lineTo(t.x + i * u, t.y + R); ctx.moveTo(t.x - R, t.y + i * u); ctx.lineTo(t.x + R, t.y + i * u); ctx.stroke(); }
      ctx.strokeStyle = '#b8cbe6';
      ctx.lineWidth = Math.max(2, u * 0.08);
      ctx.beginPath(); ctx.moveTo(t.x - R, t.y); ctx.lineTo(t.x + R, t.y); ctx.moveTo(t.x, t.y - R); ctx.lineTo(t.x, t.y + R); ctx.stroke();
      ctx.beginPath(); ctx.arc(t.x, t.y, u, 0, Math.PI * 2); ctx.stroke();
      const dot = (h, r, col) => { ctx.beginPath(); ctx.arc(h.x * W, h.y * H, r, 0, Math.PI * 2); ctx.fillStyle = col; ctx.fill(); };
      if (!result) {
        for (const h of hits) dot(h, u * 0.12, '#5d7db0');
        text('Sight in the scope', W / 2, H * 0.13, H * 0.05, C.text, 'center', '800');
        text('Hold the scope\u2019s crosshair on the centre and shoot. The dots are where the laser lands.', W / 2, H * 0.83, H * 0.03, C.text);
        text(`Shot ${Math.min(hits.length + 1, HUNT.sightShots)} of ${HUNT.sightShots}`, W / 2, H * 0.9, H * 0.045, C.accent, 'center', '800');
        return;
      }
      for (const h of checks) dot(h, u * 0.14, C.accent);
      text('The laser lands ' + huntGap(result) + ' of your aim', W / 2, H * 0.13, H * 0.045, C.text, 'center', '800');
      const thrown = hits.length - result.used.length;
      const c = checks[checks.length - 1], off = c && Math.hypot(c.x * W - t.x, c.y * H - t.y) / u;
      text(`Group ${result.group.toFixed(1)}" across` + (thrown ? `, ${thrown} stray ${thrown > 1 ? 'shots' : 'shot'} left out` : '')
        + (c ? `.  Last check shot: ${off.toFixed(1)}" off` : '.  Shoot the centre again to check it, then save.'), W / 2, H * 0.81, H * 0.032, C.dim);
    },
    debug: () => ({ hits: hits.length, result: result && { x: result.x, y: result.y, group: result.group, used: result.used.length }, checks: checks.length }),
  };
}

// ---------------------------------------------------------------- the hunt
function deerSeason() {
  const rand = (a, b) => a + Math.random() * (b - a);
  const rifleKey = huntPrefs.rifle, rifle = HUNT_RIFLES[rifleKey], zoom = huntPrefs.zoom, game = HUNT_GAMES[huntPrefs.game];
  let phase = 'loading', phaseT = 0, last = 0, n = 0, a = null, bg = HUNT.bgs[0], shots = [], timers = [], note = null;
  const log = []; // one an animal: {result, species, pose, yd, shots, off}
  const soon = (ms, fn) => timers.push({ at: phaseT + ms / 1000, fn });
  const setPhase = (p) => { phase = p; phaseT = 0; timers = []; };

  // px on screen for an inch on the animal: the true angle at that range, thrown onto the wall, times the zoom
  const kindOf = () => HUNT_KINDS[a.species];
  const legal = () => game.want.includes(a.species);
  const inch = (yd) => zoom * HUNT.distIn / (yd * 36) * huntInX();
  const feetY = (yd) => Math.min(H * 0.9, bg.ground * H + HUNT.eyeIn * inch(yd));
  const art = (pose) => huntArt[a.species + '_' + pose];
  const rigOf = (pose) => HUNT_RIGS[a.species][pose];

  // what it does while you watch: at least one good chance most of the time, with worse ones around it
  function plan(species) {
    const isDeer = species !== 'hog', feed = isDeer ? 'graze' : 'root';
    if (isDeer && Math.random() < 0.12) return [['bedded', rand(8, 12)], ['alert', rand(3, 5)], ['walk', 99]];
    const good = ['broadside', 'broadside', feed, 'quarter_away', 'quarter_away'].concat(isDeer ? ['alert'] : []);
    const bad = ['quarter_to', 'quarter_to', 'facing', 'away'];
    const list = [pick(bad), pick(bad), Math.random() < 0.8 ? pick(good) : pick(bad)].concat(Math.random() < 0.5 ? [pick(good)] : []);
    for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
    const steps = list.filter((p, i) => p !== list[i - 1]).map((p) => [p, rand(4, 7)]);
    return [['walk', rand(1.5, 3)], ...steps, ['walk', 99]];
  }
  function next() {
    if (n >= HUNT.count) { setPhase('over'); sfx.done(); return; }
    n += 1; shots = [];
    const species = pick(game.mix);
    const [, lo, hi] = HUNT.ranges[huntPrefs.range];
    const yd = Math.round(rand(lo, hi)), dir = pick([1, -1]);
    bg = pick(HUNT.bgs);
    a = { species, yd, dir, x: rand(0.38, 0.62) * W, vx: 0, t: 0, hop: 0, pose: 'walk', plan: plan(species), step: -1, stepT: 0, state: 'calm', hist: [], prev: null, prevT: 0 };
    advance();
    if (a.pose === 'walk') a.x -= dir * a.plan[0][1] * 2.5 * HUNT.mph * inch(yd); // walks in to about there
    setPhase('watch');
  }
  function setPose(p) { if (p === a.pose) return; a.prev = a.pose; a.prevT = 0; a.pose = p; }
  function advance() {
    a.step += 1; a.stepT = 0;
    if (a.step >= a.plan.length) return;
    setPose(a.plan[a.step][0]);
    a.vx = a.pose === 'walk' ? a.dir * 2.5 * HUNT.mph * inch(a.yd) : 0;
  }
  const HALF = () => 45 * inch(a.yd); // from the chest to clear of either end
  const gone = () => a.x < -HALF() || a.x > W + HALF();
  function bolt() {
    if (a.state === 'run' || a.state === 'down') return;
    a.state = 'run'; setPose('run');
    a.vx = a.dir * (a.species === 'hog' ? 14 : 18) * (a.pace || 1) * HUNT.mph * inch(a.yd);
  }
  function drop() { a.state = 'down'; setPose('down'); a.vx = 0; a.fell = (a.fell || 0) + 1; }
  function die() { drop(); a.alive = false; soon(2500, finish); } // (long enough to wonder whether it needs another)
  // down but alive: stunned, it gets up again after a few seconds; with its back broken it can't
  function fall(id) {
    drop(); a.alive = true; a.upIn = id === 'stunned' ? rand(4, 6.5) : 8;
    const mine = a.fell;
    soon(a.upIn * 1000, () => {
      if (!a.alive || a.fell !== mine) return;
      if (id !== 'stunned') { finish(); return; }
      a.alive = false; a.state = 'calm'; limp(0.6); bolt(); // groggy
    });
  }
  function limp(k) { // a broken leg or shoulder: slower from now on
    const was = a.pace || 1; a.pace = Math.min(was, k);
    if (a.state === 'run') a.vx *= a.pace / was;
  }
  // one that is down but alive kicks now and then, more as it comes round: how far it is tipped, in radians
  function kick() {
    if (!a.alive) return 0;
    const t = a.prevT, on = Math.sin(t * 2.6) > 0.2 - 0.9 * t / a.upIn;
    return on ? 0.022 * Math.sin(t * 17) : 0;
  }

  function update(dt, now) {
    phaseT += dt;
    const due = timers.filter((t) => phaseT >= t.at);
    timers = timers.filter((t) => phaseT < t.at);
    due.forEach((t) => t.fn());
    if (phase === 'loading') { if (huntLoaded()) next(); return; }
    if (phase !== 'watch' && phase !== 'after') return;
    a.t += dt; a.stepT += dt; a.prevT += dt;
    a.x += a.vx * dt;
    a.hop = a.pose === 'run' ? Math.abs(Math.sin(a.t * 8)) * 7 * inch(a.yd) : a.pose === 'walk' ? Math.abs(Math.sin(a.t * 5)) * 0.5 * inch(a.yd) : 0;
    if (a.state === 'calm' && a.plan[a.step] && a.stepT > a.plan[a.step][1]) advance();
    a.hist.push({ t: now, x: a.x, hop: a.hop, pose: a.pose, vx: a.vx, live: a.state !== 'down' || !!a.alive });
    if (a.hist.length > 90) a.hist.shift();
    if (phase === 'watch' && gone()) finish();
  }
  function finish() {
    const best = ['kill', 'injured', 'miss'].find((r) => shots.some((s) => s.result === r)) || 'pass';
    const first = shots[0];
    log.push({ result: best, legal: legal(), species: a.species, yd: a.yd, shots: shots.length, off: first && first.off ? Math.hypot(...first.off) : null, first: first ? first.result : null });
    if (shots.length && !legal()) sfx.gameOver();
    else if (best === 'kill' && shots.length === 1) sfx.ding(); else if (best === 'injured') sfx.hurt();
    setPhase('review');
  }

  // the Let it go button: a wrong animal goes straight to the next one; one you could have taken gets the usual screen
  function letGo() {
    if (phase !== 'watch' || shots.length) return;
    const right = !legal(), what = kindOf().name.toLowerCase();
    finish();
    if (right) { note = { text: `Right, that was a ${what}`, t: performance.now() }; next(); }
  }
  function drawNote() {
    if (!note) return;
    const age = performance.now() - note.t;
    if (age > 3000) { note = null; return; }
    ctx.globalAlpha = Math.min(1, (3000 - age) / 400);
    panel(W * 0.3, H * 0.12, W * 0.4, H * 0.085);
    text(note.text, W / 2, H * 0.163, H * 0.04, TONE.kill, 'center', '800');
    ctx.globalAlpha = 1;
  }

  // where a sprite pixel is on screen, and back
  function place(pose, x, hop) {
    const im = art(pose), rig = rigOf(pose), k = inch(a.yd) * kindOf().size / rig.s;
    return { im, rig, k, x, top: feetY(a.yd) - hop - im.naturalHeight * k };
  }
  function fire(x, y, lagMs) {
    if (phase !== 'watch') return;
    if (Math.hypot(x - GLASS.x * W, y - GLASS.y * H) < GLASS.r * H) { say('That\u2019s the binoculars'); return; }
    sfx.rifle(rifleKey); later(350, () => sfx.huntCycle(rifleKey));
    const when = performance.now() - lagMs;
    let h = a.hist[0];
    for (let i = a.hist.length - 1; i >= 0; i--) if (a.hist[i].t <= when) { h = a.hist[i]; break; }
    if (!h || !h.live) return; // already down
    const b = huntAt(rifle, a.yd), px = inch(a.yd);
    const p = place(h.pose, h.x + h.vx * b.t, h.hop); // the bullet takes b.t to get there
    const toSprite = (sy) => [p.rig.c[0] + a.dir * (x - p.x) / p.k, (sy - p.top) / p.k];
    const held = toSprite(y), hit = toSprite(y - b.path * px);
    const u = hit[0] / p.im.naturalWidth, v = hit[1] / p.im.naturalHeight;
    const solid = u >= 0 && u < 1 && v >= 0 && v < 1 && alphaAt(p.im, u, v) >= 0.5;
    const r = huntJudge(a.species, h.pose, hit[0], hit[1], solid, a.dir < 0, rifle, a.yd);
    shots.push(Object.assign(r, { pose: h.pose, held, hit, path: b.path, tof: b.t, lead: Math.abs(h.vx) * b.t / px }));
    const heard = 1000 * (b.t + a.yd * 3 / 1125); // the hit's sound comes back at the speed of sound
    later(heard, r.result === 'miss' ? sfx.huntDirt : sfx.huntThump);
    soon(1000 * b.t, () => {
      if (a.state === 'down') { if (a.alive && r.result === 'kill') die(); return; }
      if (r.id === 'stunned' || r.id === 'lumbar') { fall(r.id); return; }
      if (r.drops) { die(); return; }
      if (r.id === 'shoulder' || r.id === 'leg') limp(0.5);
      if (r.result === 'miss' && a.state === 'calm' && Math.random() < 0.3) { // didn't know where it came from
        a.plan = [[a.species !== 'hog' ? 'alert' : 'broadside', rand(1.5, 3)], ['walk', 99]]; a.step = -1; advance(); return;
      }
      if (a.state === 'calm') { if (a.species !== 'hog') sfx.huntSnort(); bolt(); }
      if (r.result === 'kill') soon(rand(900, 1500), () => { if (a.state !== 'down' || a.alive) die(); }); // a death run, cut short to stay in the picture
    });
  }

  // ---- drawing
  function drawSprite(pose, x, hop, alpha) {
    const p = place(pose, x, hop);
    ctx.save();
    ctx.globalAlpha = alpha; ctx.imageSmoothingQuality = 'high';
    ctx.translate(x, p.top + p.im.naturalHeight * p.k); ctx.scale(a.dir * p.k, p.k);
    if (pose === 'down') ctx.rotate(kick());
    ctx.drawImage(p.im, -p.rig.c[0], -p.im.naturalHeight);
    ctx.restore();
  }
  // the binoculars: the animal's front end, big enough to tell what it is
  const GLASS = { x: 0.125, y: 0.235, r: 0.2 };
  function drawGlass() {
    const cx = GLASS.x * W, cy = GLASS.y * H, r = GLASS.r * H, rig = rigOf(a.pose), im = art(a.pose);
    if (a.x < -HALF() * 0.4 || a.x > W + HALF() * 0.4) return;
    const k = r / 21 * kindOf().size / rig.s, f = rig.brain || rig.c; // 42 inches across, on the head
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fillStyle = bg.img === 'bg_field' ? '#4a4238' : '#4c5040'; ctx.fill(); ctx.clip();
    ctx.translate(cx, cy); ctx.scale(a.dir * k, k);
    if (a.pose === 'down') ctx.rotate(kick() * 2);
    ctx.drawImage(im, -f[0], -f[1] - (a.pose === 'graze' || a.pose === 'root' ? 0 : -20 / k * r / 200));
    ctx.restore();
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.lineWidth = Math.max(4, H * 0.01); ctx.strokeStyle = '#10151c'; ctx.stroke();
  }
  function panel(x, y, w, h, alpha) { ctx.fillStyle = `rgba(8, 20, 34, ${alpha || 0.72})`; roundRect(x, y, w, h, 12); ctx.fill(); }
  function drawHud() {
    panel(W * 0.02, H * 0.925, W * 0.96, H * 0.065);
    const y = H * 0.958, s = H * 0.032;
    text(`Animal ${n} of ${HUNT.count}`, W * 0.04, y, s, C.text, 'left', '800');
    text(`Range ${a.yd} yd`, W * 0.32, y, s, C.accent, 'center', '800');
    text('Hunting ' + game.name + ', ' + rifle.name, W * 0.59, y, s * 0.85, C.dim);
    text('Clean kills ' + log.filter((l) => l.legal && l.first === 'kill').length, W * 0.96, y, s, C.text, 'right', '800');
  }
  const TONE = { kill: '#7ee08a', injured: C.warn, miss: '#9fc4ff', pass: C.dim };
  const HEAD = { kill: 'KILL', injured: 'INJURED', miss: 'MISS' };
  function drawShot(s, x0, y0, w, h) { // the animal with its insides drawn in, and where the bullet went
    const im = art(s.pose), rig = rigOf(s.pose), body = HUNT_BODY[a.species];
    const k = Math.min(w / im.naturalWidth, h / im.naturalHeight) * 0.94, m = a.dir < 0;
    const ox = x0 + w / 2, oy = y0 + (h - im.naturalHeight * k) / 2;
    const S = ([px, py]) => [ox + a.dir * (px - im.naturalWidth / 2) * k, oy + py * k];
    ctx.save(); ctx.globalAlpha = 0.75; ctx.translate(ox, oy); ctx.scale(a.dir * k, k); ctx.drawImage(im, -im.naturalWidth / 2, 0); ctx.restore();
    const ang = rig.yaw * Math.PI / 180, COL = { gut: '#8aa050', liver: '#a07850', lungL: '#8fc8ff', lungR: '#8fc8ff', heart: '#ff8fa8' };
    const ring = (p, r, col) => { ctx.beginPath(); ctx.arc(...S(p), r * rig.s * k, 0, Math.PI * 2); ctx.globalAlpha = 0.9; ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.stroke(); ctx.globalAlpha = 1; };
    const head = huntHead(rifle, a.yd, kindOf().size);
    if (rig.brain && (s.pose === 'down' || ['brain', 'skull', 'stunned', 'jaw'].includes(s.id))) { ring(rig.brain, head.skull, TONE.kill); if (s.pose !== 'down') ring(rig.brain, head.stun, C.warn); }
    if (s.pose === 'down') ring(rig.chest, 4.5, TONE.kill);
    else for (const name of Object.keys(COL)) for (const e of body.organs[name]) {
      const [cx, cy] = S(huntProject(rig, e.c, m));
      ctx.beginPath(); ctx.ellipse(cx, cy, Math.hypot(e.r[0] * Math.cos(ang), e.r[2] * Math.sin(ang)) * rig.s * k, e.r[1] * rig.s * k, 0, 0, Math.PI * 2);
      ctx.globalAlpha = 0.35; ctx.fillStyle = COL[name]; ctx.fill(); ctx.globalAlpha = 0.9; ctx.strokeStyle = COL[name]; ctx.lineWidth = 2; ctx.stroke();
    }
    ctx.globalAlpha = 0.8; ctx.strokeStyle = '#e8e8d8'; ctx.lineWidth = Math.max(2, 1.2 * rig.s * k);
    ctx.beginPath();
    const line = (s.pose === 'down' ? [] : body.spine.slice().reverse().map((p) => S(huntProject(rig, p, m)))).concat(rig.neck.map(S));
    line.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); ctx.stroke();
    ctx.globalAlpha = 1;
    const cross = (p, r, col, lw) => { ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.beginPath(); ctx.moveTo(p[0] - r, p[1]); ctx.lineTo(p[0] + r, p[1]); ctx.moveTo(p[0], p[1] - r); ctx.lineTo(p[0], p[1] + r); ctx.stroke(); };
    const aim = huntAim(a.species, s.pose);
    if (aim) cross(S(aim), H * 0.022, '#3ee0d0', 3);
    const inside = (p) => [Math.max(x0 + 8, Math.min(x0 + w - 8, p[0])), Math.max(y0 + 8, Math.min(y0 + h - 8, p[1]))];
    const hit = inside(S(s.hit)), r = Math.max(5, H * 0.009);
    ctx.beginPath(); ctx.arc(hit[0], hit[1], r, 0, Math.PI * 2); ctx.fillStyle = '#10151c'; ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = TONE[s.result]; ctx.stroke();
  }
  function words(str, x, y, width, size, color) { // wrapped, left-aligned; returns the next y
    let line = '';
    font(size, '600');
    for (const word of str.split(' ')) {
      if (line && ctx.measureText(line + ' ' + word).width > width) { text(line, x, y, size, color, 'left'); y += size * 1.3; line = word; font(size, '600'); }
      else line = line ? line + ' ' + word : word;
    }
    if (line) { text(line, x, y, size, color, 'left'); y += size * 1.3; }
    return y;
  }
  function advice(s) {
    const rig = rigOf(s.pose), out = [];
    if (s.off) {
      const [f, u] = s.off, part = [];
      if (Math.abs(u) >= 0.5) part.push(`${Math.abs(u).toFixed(1)}" ${u > 0 ? 'above' : 'below'}`);
      if (Math.abs(f) >= 0.5) part.push(`${Math.abs(f).toFixed(1)}" ${f > 0 ? 'in front of' : 'behind'}`);
      out.push(part.length ? 'It hit ' + part.join(' and ') + ' the best spot (the green cross).' : 'Right on the best spot.');
    }
    if (['skull', 'stunned', 'jaw'].includes(s.id) && s.pose !== 'down') out.push('Green ring: a hit there kills. Yellow ring: it is only stunned. Outside it: a face wound, and it runs.');
    if (s.pose === 'down') out.push('If one that is down still moves, shoot again. A wasted cartridge costs less than a lost animal.');
    else if (rig.shot === 'none') out.push(s.pose === 'run' ? 'A running animal is not a shot to take, except to finish one that is hurt.' : 'There is no good shot from behind. Wait for it to turn.');
    else if (rig.shot === 'poor') out.push('Facing you, the way into the vitals is only a few inches wide. Better to wait.');
    else if (s.pose === 'quarter_to') out.push('Quartering toward you, the near shoulder covers the vitals. Better to wait for it to turn.');
    else if (s.pose === 'quarter_away') out.push('Quartering away: aim further back than usual, for the far shoulder.');
    if (Math.abs(s.path) >= 2) out.push(`At ${a.yd} yards the bullet was ${Math.abs(s.path).toFixed(0)}" ${s.path < 0 ? 'below' : 'above'} your aim.`);
    if (s.lead >= 2) out.push(`It moved ${s.lead.toFixed(0)}" while the bullet was in the air.`);
    if (s.result !== 'miss' && s.energy < 1000) out.push(`Only ${Math.round(s.energy / 10) * 10} ft-lb left at this range; 1,000 is the usual minimum for deer.`);
    return out;
  }
  function drawReview() {
    ctx.fillStyle = 'rgba(8, 20, 34, 0.86)'; ctx.fillRect(0, 0, W, H);
    const name = kindOf().name, low = name.toLowerCase(), ok = legal(), tell = kindOf().tell;
    if (!shots.length) {
      text(ok ? 'It walked away' : 'Right to let it go', W / 2, H * 0.17, H * 0.075, ok ? C.text : TONE.kill, 'center', '800');
      text(!ok ? `That was a ${low}.` : a.passedGood ? `A ${low}, and you had a good chance at it.` : `A ${low}. It never gave a good shot, so letting it go was right.`, W / 2, H * 0.25, H * 0.036, C.text);
      const im = art('broadside'), k = Math.min(W * 0.4 / im.naturalWidth, H * 0.44 / im.naturalHeight);
      ctx.drawImage(im, W / 2 - im.naturalWidth * k / 2, H * 0.31, im.naturalWidth * k, im.naturalHeight * k);
      if (tell) text('How to tell: ' + tell, W / 2, H * 0.81, H * 0.032, C.dim);
      return;
    }
    const show = shots.slice(-3), many = show.length > 1, l = log[log.length - 1];
    const main = shots.find((s) => s.result === l.result) || shots[0];
    if (ok) text(HEAD[l.result] + (l.result === 'miss' ? '' : ': ' + main.title.toLowerCase()), W / 2, H * 0.13, H * 0.075, TONE[l.result], 'center', '800');
    else text(`WRONG ANIMAL: that was a ${low}`, W / 2, H * 0.13, H * 0.07, C.warn, 'center', '800');
    text(`${name}, ${HUNT_POSE_NAMES[main.pose]}, ${a.yd} yards, ${rifle.name}` + (shots.length > 1 ? `, ${shots.length} shots` : ''), W / 2, H * 0.205, H * 0.03, C.dim);
    if (!many) {
      drawShot(main, W * 0.03, H * 0.24, W * 0.54, H * 0.6);
      let y = H * 0.31;
      if (!ok) {
        text(HEAD[main.result] + (main.result === 'miss' ? '' : ': ' + main.title.toLowerCase()), W * 0.6, y, H * 0.036, TONE[main.result], 'left', '800'); y += H * 0.06;
        if (tell) y = words('How to tell: ' + tell, W * 0.6, y, W * 0.36, H * 0.034, C.text) + H * 0.02;
      }
      if (main.note) y = words(main.note, W * 0.6, y, W * 0.36, H * 0.036, C.text) + H * 0.02;
      for (const t of advice(main).slice(0, ok ? 5 : 2)) y = words(t, W * 0.6, y, W * 0.36, H * 0.03, C.dim) + H * 0.015;
    } else {
      show.forEach((s, i) => {
        const w = W * 0.94 / show.length, x = W * 0.03 + i * w;
        drawShot(s, x + 6, H * 0.24, w - 12, H * 0.42);
        text(`Shot ${shots.length - show.length + i + 1}: ${s.title}`, x + w / 2, H * 0.69, H * 0.032, TONE[s.result], 'center', '800');
      });
      let y = H * 0.745;
      for (const t of [ok ? main.note : 'How to tell: ' + (tell || '')].concat(advice(main)).filter(Boolean).slice(0, 2)) y = words(t, W * 0.06, y, W * 0.88, H * 0.028, C.dim);
    }
  }
  function drawOver() {
    ctx.fillStyle = 'rgba(8, 20, 34, 0.86)'; ctx.fillRect(0, 0, W, H);
    const right = log.filter((l) => l.legal), c = (r) => right.filter((l) => l.result === r).length;
    const clean = right.filter((l) => l.first === 'kill').length, shot = right.filter((l) => l.shots).length;
    const wrong = log.filter((l) => !l.legal && l.shots), spared = log.filter((l) => !l.legal && !l.shots).length;
    text('End of the season', W / 2, H * 0.16, H * 0.075, C.text, 'center', '800');
    text(clean + (clean === 1 ? ' clean one-shot kill' : ' clean one-shot kills'), W / 2, H * 0.3, H * 0.065, TONE.kill, 'center', '800');
    [['Killed after a second shot or more', c('kill') - clean, C.text], ['Injured and got away', c('injured'), TONE.injured], ['Missed', c('miss'), TONE.miss], ['Let walk', c('pass'), C.dim],
      ['Wrong animals shot at', wrong.length, wrong.length ? C.warn : TONE.kill], ['Wrong animals rightly let go', spared, C.dim]]
      .forEach(([t, v, col], i) => { text(t, W * 0.33, H * (0.375 + i * 0.052), H * 0.034, C.text, 'left'); text(String(v), W * 0.67, H * (0.375 + i * 0.052), H * 0.038, col, 'right', '800'); });
    const offs = log.filter((l) => l.off != null).map((l) => l.off);
    if (shot) text(`First shot a clean kill ${Math.round(100 * clean / shot)}% of the time` + (offs.length ? `, on average ${(offs.reduce((x, y) => x + y, 0) / offs.length).toFixed(1)}" from the best spot` : ''), W / 2, H * 0.715, H * 0.034, C.dim);
  }

  return {
    aimOffset: huntOffset,
    enter() { last = 0; huntLoad(new Set(game.mix)); },
    buttons() {
      if (phase === 'watch' && !shots.length) return [btn('Let it go', 0.88, 0.09, 0.2, 0.11, letGo)];
      if (phase === 'review') return [btn(n >= HUNT.count ? 'Results' : 'Next', 0.5, 0.91, 0.24, 0.11, next)];
      if (phase === 'over') return [btn('Hunt again', 0.37, 0.82, 0.22, 0.11, () => go(deerSeason())), btn('Change setup', 0.63, 0.82, 0.22, 0.11, () => go(huntSetup()))];
      return [];
    },
    shot: fire,
    draw(now) {
      const dt = last ? Math.min(0.05, Math.max(0, (now - last) / 1000)) : 0;
      last = now;
      update(dt, now);
      backdrop(huntArt[bg.img].src);
      if (phase === 'loading') { text('Loading\u2026', W / 2, H * 0.45, H * 0.05, C.text, 'center', '800'); return; }
      if (phase === 'review') { drawReview(); return; }
      if (phase === 'over') { drawOver(); drawNote(); return; }
      const fade = a.prev && a.state !== 'run' ? Math.min(1, a.prevT / 0.18) : 1;
      if (fade < 1) drawSprite(a.prev, a.x, 0, 1 - fade * fade);
      drawSprite(a.pose, a.x, a.hop, Math.max(0.05, fade));
      if (!a.passedGood && a.state === 'calm' && a.stepT > 1.5 && rigOf(a.pose).shot === 'good') a.passedGood = true;
      drawGlass(); drawHud(); drawNote();
    },
    debug: () => ({ phase, n, bg: bg.img, shots: shots.map((s) => ({ result: s.result, id: s.id, pose: s.pose, off: s.off, hit: s.hit, path: s.path, lead: s.lead })), log,
      a: a && { species: a.species, legal: legal(), pose: a.pose, state: a.state, alive: !!a.alive, pace: a.pace || 1, yd: a.yd, x: a.x, dir: a.dir, inch: inch(a.yd) } }),
    // tests: put this animal here, holding this pose; and where a sprite pixel is on screen now
    _set(o) { huntLoad([o.species || a.species]); Object.assign(a, { species: o.species || a.species, yd: o.yd || a.yd, dir: o.dir || a.dir, x: W / 2, plan: [[o.pose, 999]], step: -1, state: 'calm', alive: false, pace: 1, hist: [], prev: null }); a.pose = null; advance(); a.prev = null; },
    _at(px, py) { const p = place(a.pose, a.x, a.hop); return [p.x + a.dir * (px - p.rig.c[0]) * p.k, p.top + py * p.k]; },
  };
}
