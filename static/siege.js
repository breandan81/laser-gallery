// Siege Breaker: a 90s-style light-gun shooter with digitised (photoreal, video-cut) actors. Thugs
// in balaclavas have taken over a beach resort; they pop up from cover, shout, lock on (the
// shrinking ring) and fire unless you drop them first. Don't hit the hostages. Red barrels explode,
// power-ups drop from thugs, the pistol holds six rounds (shoot Reload), and the rooftop has a boss.
// Seven stages: lobby, pool deck, roof (boss), beach, kitchen, parking garage, marina (the boss
// again, tougher). Game over offers a Continue from the stage you reached. Moving things are judged where they were when you fired
// (lagMs ago), as in Marsh Flight.
// Effects that appear suddenly are either large (the camera ignores big blobs) or low in red
// (the camera only watches the red channel), so they can't pass for a laser shot. The actors'
// frames never include a muzzle flash for the same reason (art/make_photo_chars.py).
'use strict';

const SIEGE_DIR = '/static/art/siege/photo/';
const siegeArt = (() => {
  const load = (name) => { const im = new Image(); im.src = SIEGE_DIR + name; return im; };
  const art = { bg: {}, barrel: load('barrel.png'), crates: load('crates.png'), chars: {}, total: 0, decoded: 0 };
  for (const bg of ['lobby', 'pool', 'roof', 'beach', 'kitchen', 'garage', 'marina']) art.bg[bg] = load('bg_' + bg + '.jpg');
  // each character: frames cut from video, placed on one canvas with the feet at (anchorX, feetY);
  // each frame is stored cropped to its box on that canvas (and smaller). Every frame is decoded
  // once up front into an ImageBitmap that stays unpacked: drawing straight from the files made the
  // onn decode them over and over (~6 fps)
  for (const name of ['thug1', 'thug2', 'thug3', 'boss', 'hostage_f', 'hostage_f2', 'hostage_m']) {
    fetch(SIEGE_DIR + name + '.json').then((r) => r.json()).then((meta) => {
      const n = Object.values(meta.frames).reduce((a, f) => a + f.length, 0), frames = [];
      art.total += n;
      for (let i = 0; i < n; i++) {
        const im = load(name + '/' + i + '.webp');
        im._box = meta.boxes && meta.boxes[i]; im._cw = meta.w;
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
  art.ready = () => Object.keys(art.chars).length === 7 && art.decoded >= art.total;
  return art;
})();

const THUGS = ['thug1', 'thug2', 'thug3'];
const HOSTAGES = ['hostage_f', 'hostage_f2', 'hostage_m'];
const GROAN_FALL = 20, GROAN_FOR = 13.2, GROAN_SIZE = 0.5; // the clip's camera zooms in ~2x as he falls: undone over the fall // a shot hostage with a 'hurt' clip lies there going "ow... sssss..." (the sound is 12.7 s)
const FACING = { hostage_f: -1, hostage_f2: -1, hostage_m: 1 }; // which way each one runs in their clip (the women look back over their shoulders)
const VOICES = { // static/sfx/siege_*.mp3 (art/make_siege_sfx.py)
  thug1: { taunt: 'siegeThug1Taunt', yell: 'siegeThug1Yell' }, thug2: { taunt: 'siegeThug2Taunt', yell: 'siegeThug2Yell' },
  thug3: { taunt: 'siegeThug3Taunt', yell: 'siegeThug3Yell' },
  hostage_f: { help: 'siegeHfHelp', please: 'siegeHfPlease', thanks: 'siegeHfThanks' },
  hostage_f2: { help: 'siegeHf2Help', please: 'siegeHf2Please', thanks: 'siegeHf2Thanks' },
  hostage_m: { help: 'siegeHmHelp', please: 'siegeHmPlease', thanks: 'siegeHmThanks' },
};

// Positions are fractions of the screen: x of W, y ("feet": where a figure stands) of H, h = a
// standing figure's height as a fraction of H. Cover spots either hide behind something in the
// background (clip = the top of it) or behind a prop (prop = its index); 'from' spots slide in
// from the screen edge; the rest are out in the open (the thug steps out: fades in).
const SIEGE = {
  lives: 5, mag: 6,
  // hearts you're topped up to as each stage starts (it gets harder, so you get more)
  stageLives: [5, 5, 6, 6, 7, 7, 8],
  stages: [
    { name: 'The Lobby', bg: 'lobby', quota: 12, maxActive: 2, windup: 3.2, gap: [0.5, 1.5], runners: 2, shields: 1,
      props: [{ kind: 'crates', x: 0.78, feet: 0.98, h: 0.3 }, { kind: 'barrel', x: 0.6, feet: 0.82, h: 0.17 },
        { kind: 'barrel', x: 0.1, feet: 0.97, h: 0.22 }],
      spots: [{ x: 0.24, feet: 0.57, h: 0.3, clip: 0.455 }, { x: 0.42, feet: 0.57, h: 0.3, clip: 0.455 },
        { x: 0.78, h: 0.5, prop: 0 }, { x: 0.6, h: 0.36, prop: 1 }, { x: 0.07, feet: 1.04, h: 0.64, from: 'left' },
        { x: 0.93, feet: 1.04, h: 0.64, from: 'right' }, { x: 0.68, feet: 0.6, h: 0.27 }],
      run: { feet: 0.88, h: 0.4 } },
    { name: 'The Pool Deck', bg: 'pool', quota: 16, maxActive: 3, windup: 2.6, gap: [0.4, 1.2], runners: 3, shields: 2,
      props: [{ kind: 'crates', x: 0.8, feet: 0.99, h: 0.3 }, { kind: 'barrel', x: 0.37, feet: 0.66, h: 0.12 },
        { kind: 'crates', x: 0.53, feet: 0.73, h: 0.16 }, { kind: 'barrel', x: 0.95, feet: 0.97, h: 0.22 }],
      spots: [{ x: 0.86, feet: 0.67, h: 0.3, clip: 0.575 }, { x: 0.95, feet: 0.67, h: 0.3, clip: 0.575 },
        { x: 0.8, h: 0.5, prop: 0 }, { x: 0.53, h: 0.3, prop: 2 }, { x: 0.71, feet: 0.74, h: 0.36, clip: 0.69 },
        { x: 0.5, feet: 0.6, h: 0.2 }, { x: 0.63, feet: 0.6, h: 0.2 }, { x: 0.07, feet: 0.62, h: 0.24 },
        { x: 0.93, feet: 1.04, h: 0.64, from: 'right' }],
      run: { feet: 0.7, h: 0.3 } },
    { name: 'The Rooftop', bg: 'roof', quota: 10, maxActive: 2, windup: 2.3, gap: [0.6, 1.4], runners: 1, shields: 1, boss: true,
      props: [{ kind: 'crates', x: 0.1, feet: 0.99, h: 0.32 }, { kind: 'crates', x: 0.4, feet: 0.8, h: 0.22 },
        { kind: 'barrel', x: 0.62, feet: 0.7, h: 0.15 }, { kind: 'barrel', x: 0.85, feet: 0.97, h: 0.24 }],
      spots: [{ x: 0.07, feet: 0.62, h: 0.3, clip: 0.53 }, { x: 0.2, feet: 0.63, h: 0.3, clip: 0.55 },
        { x: 0.55, feet: 0.58, h: 0.2 }, { x: 0.75, feet: 0.6, h: 0.21 }, { x: 0.1, h: 0.52, prop: 0 },
        { x: 0.4, h: 0.36, prop: 1 }, { x: 0.93, feet: 1.04, h: 0.64, from: 'right' }],
      run: { feet: 0.75, h: 0.34 },
      bossSpots: [{ x: 0.5, feet: 0.86, h: 0.58 }, { x: 0.33, feet: 0.82, h: 0.54 }, { x: 0.68, feet: 0.82, h: 0.54 }] },
    // the boss got away: after him through the resort
    { name: 'The Beach', bg: 'beach', quota: 16, maxActive: 3, windup: 2.4, gap: [0.4, 1.2], runners: 3, shields: 2,
      props: [{ kind: 'crates', x: 0.3, feet: 0.99, h: 0.3 }, { kind: 'barrel', x: 0.72, feet: 0.95, h: 0.2 }],
      spots: [{ x: 0.17, feet: 0.48, h: 0.26, clip: 0.35 }, { x: 0.6, feet: 0.7, h: 0.24, clip: 0.66 },
        { x: 0.81, feet: 0.71, h: 0.24, clip: 0.625 }, { x: 0.42, feet: 0.73, h: 0.27 }, { x: 0.92, feet: 0.8, h: 0.33 },
        { x: 0.3, h: 0.5, prop: 0 }, { x: 0.72, h: 0.4, prop: 1 }, { x: 0.07, feet: 1.04, h: 0.64, from: 'left' }],
      run: { feet: 0.82, h: 0.36 } },
    { name: 'The Kitchen', bg: 'kitchen', quota: 18, maxActive: 3, windup: 2.25, gap: [0.4, 1.1], runners: 3, shields: 2,
      props: [{ kind: 'barrel', x: 0.74, feet: 0.94, h: 0.2 }],
      spots: [{ x: 0.3, feet: 0.73, h: 0.34, clip: 0.635 }, { x: 0.55, feet: 0.73, h: 0.34, clip: 0.635 },
        { x: 0.37, feet: 0.6, h: 0.24 }, { x: 0.6, feet: 0.61, h: 0.2, clip: 0.535 }, { x: 0.86, feet: 0.86, h: 0.46 },
        { x: 0.74, h: 0.4, prop: 0 }, { x: 0.07, feet: 1.04, h: 0.64, from: 'left' }],
      run: { feet: 0.97, h: 0.44 } },
    { name: 'The Parking Garage', bg: 'garage', quota: 20, maxActive: 3, windup: 2.1, gap: [0.35, 1.0], runners: 3, shields: 2,
      props: [{ kind: 'barrel', x: 0.36, feet: 0.9, h: 0.21 }, { kind: 'crates', x: 0.6, feet: 0.98, h: 0.28 }],
      spots: [{ x: 0.25, feet: 0.67, h: 0.3, clip: 0.53 }, { x: 0.61, feet: 0.61, h: 0.22, clip: 0.5 },
        { x: 0.76, feet: 0.63, h: 0.27, clip: 0.44 }, { x: 0.46, feet: 0.57, h: 0.2 }, { x: 0.5, feet: 0.74, h: 0.36 },
        { x: 0.36, h: 0.42, prop: 0 }, { x: 0.6, h: 0.48, prop: 1 }, { x: 0.93, feet: 1.04, h: 0.64, from: 'right' }],
      run: { feet: 0.8, h: 0.38 } },
    { name: 'The Marina', bg: 'marina', quota: 12, maxActive: 3, windup: 2.0, gap: [0.5, 1.2], runners: 2, shields: 2, boss: true, bossHp: 45,
      props: [{ kind: 'barrel', x: 0.6, feet: 0.77, h: 0.17 }, { kind: 'crates', x: 0.9, feet: 0.99, h: 0.3 }],
      spots: [{ x: 0.08, feet: 0.75, h: 0.36, clip: 0.61 }, { x: 0.2, feet: 0.79, h: 0.36, clip: 0.69 },
        { x: 0.68, feet: 0.46, h: 0.15, clip: 0.42 }, { x: 0.31, feet: 0.56, h: 0.17 }, { x: 0.79, feet: 0.73, h: 0.3 },
        { x: 0.6, h: 0.34, prop: 0 }, { x: 0.9, h: 0.5, prop: 1 }],
      run: { feet: 0.86, h: 0.38 },
      bossSpots: [{ x: 0.5, feet: 0.9, h: 0.58 }, { x: 0.33, feet: 0.86, h: 0.54 }, { x: 0.7, feet: 0.86, h: 0.54 }] },
  ],
};

const POWERUPS = {
  shotgun: { label: 'SHOTGUN', letter: 'S', color: '#2f7de1', weight: 3 },
  grenade: { label: 'GRENADES', letter: 'G', color: '#3a9a4a', weight: 2 },
  medkit: { label: '+1 LIFE', letter: '+', color: '#e8f1ff', weight: 2 },
  armor: { label: 'ARMOUR', letter: 'A', color: '#7a5ccc', weight: 2 },
  mgun: { label: 'MACHINE GUN', letter: 'M', color: '#d9822b', weight: 3 },
};
const MGUN = { rounds: 80, rate: 11, spread: 0.008 }; // rounds per pickup, per second while held, jitter (of W)

function siegeBreaker(startAt) {
  const art = siegeArt;
  const ready = (im) => im && (im instanceof ImageBitmap ? im.width > 0 : im.complete && im.naturalWidth > 0);
  // a frame's own rect: frames are stored cropped to their box on the character's canvas (r)
  const part = (im, r, flip) => {
    const b = im && im._box;
    if (!b) return r;
    const k = r.w / im._cw;
    return { x: flip ? r.x + r.w - (b[0] + b[2]) * k : r.x + b[0] * k, y: r.y + b[1] * k, w: b[2] * k, h: b[3] * k };
  };
  const rand = (a, b) => a + Math.random() * (b - a);
  const pickOf = (list) => list[Math.floor(Math.random() * list.length)];

  let stageNo = 0, stage = null, phase = 'intro', phaseT = 0, last = 0, banner = '', sub = '';
  let lives = SIEGE.lives, armor = 0, score = 0, mag = SIEGE.mag;
  let weapon = 'pistol', special = 0;               // shotgun shells / grenades / machine-gun rounds left
  let mgunAt = 0, impacts = [];                     // machine gun: last round's time, bullet puffs
  let ents = [], props = [], powerups = [], booms = [], popups = [];
  let kills = 0, spawnAt = 0, runnersLeft = 0, shieldsLeft = 0, nextRunner = 0;
  let shots = 0, hits = 0, rescued = 0, hurtFlash = 0, shake = 0, boss = null, voiceUntil = 0, firstThug = false;

  // voices: important lines always play; chatter (taunts, pleading) only when nobody else is talking
  function voice(name, chatter) {
    const now = performance.now();
    if (!name || (chatter && now < voiceUntil)) return;
    const src = sfx.voice(name);
    if (src) voiceUntil = now + src.buffer.duration * 1000 + 300;
  }

  function hurtHostage(e, msg) {
    if (e.state === 'hurt' || e.state === 'groan') return;
    e.rescue = false; loseLife(msg);
    const c = art.chars[e.char];
    if (c && c.meta.frames.hurt) { e.state = 'groan'; e.t = 0; voice('siegeHmHurt'); } // he goes down and stays down
    else { e.state = 'hurt'; sfx.scream(); } // she flees, flashing
  }

  function reload() {
    if (mag === 0) sfx.empty();
    sfx.reload(mag === 0 ? 0.15 : 0);
    mag = SIEGE.mag;
    popups.push({ x: W * 0.16, y: H * 0.86, text: 'RELOADED', t: performance.now(), color: '#e8c35a' });
  }

  function setPhase(p, text, small) { phase = p; phaseT = 0; banner = text || ''; sub = small || ''; }

  function startStage(n) {
    stageNo = n; stage = SIEGE.stages[n];
    props = stage.props.map((p) => Object.assign({ alive: true }, p));
    ents = []; powerups = []; booms = []; kills = 0; boss = null;
    runnersLeft = stage.runners; shieldsLeft = stage.shields; nextRunner = rand(4, 9);
    spawnAt = 1;
    setPhase('intro', 'STAGE ' + (n + 1), stage.name.toUpperCase());
    const top = SIEGE.stageLives[n] || SIEGE.lives;
    if (lives < top) {
      const add = top - lives; lives = top;
      if (n > 0) later(900, () => { popups.push({ x: W / 2, y: H * 0.62, text: '+' + add + (add > 1 ? ' HEARTS' : ' HEART'), t: performance.now(), color: '#ff8fa0', big: true, life: 2000 }); sfx.powerup(); });
    }
    sfx.roundStart();
  }

  // ---- actors: a character's current frame and where it's drawn
  function pingPong(c, list, t, rate) { // so loops cut from the middle of a clip don't jump
    const n = list.length, k = Math.floor(t * c.meta.fps * (rate || 1)) % Math.max(1, 2 * n - 2);
    return c.frames[list[k < n ? k : 2 * n - 2 - k]];
  }
  function frameOf(e) {
    const c = art.chars[e.char];
    if (!c) return null;
    const m = c.meta, f = m.frames;
    if (e.state === 'down') return c.frames[f.fall[Math.min(f.fall.length - 1, Math.floor(e.t * m.fps))]];
    if (e.state === 'groan') { // drops (the clip's first GROAN_FALL frames), then rocks on the floor
      const i = Math.floor(e.t * m.fps);
      return i < GROAN_FALL ? c.frames[f.hurt[i]] : pingPong(c, f.hurt.slice(GROAN_FALL), e.t - GROAN_FALL / m.fps);
    }
    if (e.kind === 'hostage') return pingPong(c, f.run, e.age, 1.1);
    if (e.kind === 'boss' && e.flinchAt != null && f.flinch) {
      const i = Math.floor((e.age - e.flinchAt) * m.fps * 1.4);
      if (i < 10) return c.frames[f.flinch[Math.min(i, f.flinch.length - 1)]];
    }
    if (e.firedAt != null && f.fire) {
      const i = Math.floor((e.age - e.firedAt) * m.fps * 0.8);
      if (i < f.fire.length) return c.frames[f.fire[i]];
    }
    return pingPong(c, f.idle || f.scared, e.age, 0.8);
  }
  function scaredFrame(char, age) {
    const c = art.chars[char];
    return c ? pingPong(c, c.meta.frames.scared, age, 0.8) : null;
  }
  function actorRect(char, x, feet, h, lift) {
    const c = art.chars[char];
    if (!c) return { x: x * W - h * H * 0.25, y: (feet - h + (lift || 0)) * H, w: h * H * 0.5, h: h * H };
    const m = c.meta, k = (h * H) / m.stand;
    return { x: x * W - m.anchorX * k, y: (feet + (lift || 0)) * H - m.feetY * k, w: m.w * k, h: m.h * k };
  }
  // the screen x of a rect's anchor (the figure's centre line)
  function anchorX(char, r) {
    const c = art.chars[char];
    return c ? r.x + c.meta.anchorX * (r.w / c.meta.w) : r.x + r.w / 2;
  }

  // ---- geometry
  function spotFeet(s) { return s.prop != null ? props[s.prop].feet - 0.012 : s.feet; }
  function coverTop(s) { // the line a figure hides below
    if (s.clip != null) return s.clip;
    if (s.prop != null) { const p = props[s.prop]; return p.alive ? p.feet - p.h * 0.92 : null; }
    return null;
  }
  function clipLine(s) { // nothing of the figure is drawn below this
    if (s.clip != null) return s.clip;
    if (s.prop != null && props[s.prop].alive) return props[s.prop].feet;
    return null;
  }
  const propIm = (p) => (p.kind === 'barrel' ? art.barrel : art.crates);
  function propRect(p) {
    const im = propIm(p), ph = p.h * H, pw = ready(im) ? (ph * im.naturalWidth) / im.naturalHeight : ph * 0.7;
    return { x: p.x * W - pw / 2, y: p.feet * H - ph, w: pw, h: ph };
  }

  // ---- spawning
  function freeSpots() {
    const used = new Set(ents.filter((e) => e.spot).map((e) => e.spot));
    return stage.spots.filter((s) => !used.has(s) && (s.prop == null || props[s.prop].alive));
  }
  function newThug(s, shield) {
    const top = coverTop(s), feet = spotFeet(s);
    // hidden: pushed down until the head is under the cover; side spots slide in from off screen;
    // out in the open, he steps out (fades in)
    const hide = top != null ? Math.max(0, top - (feet - s.h) + 0.02) : 0;
    const e = { kind: shield ? 'shield' : 'thug', char: shield ? 'thug2' : pickOf(THUGS), spot: s, x: s.x, feet, h: s.h,
      hide, lift: hide, slide: 0, slideK: 0, fade: top == null && !s.from ? 0 : 1, state: 'enter', t: 0, age: rand(0, 3),
      windup: stage.windup * rand(0.9, 1.15), fired: 0, beeps: 0, hist: [] };
    if (!firstThug && !shield) { // the game's first gunman: extra slow, with a hint about the ring
      firstThug = true; e.windup *= 1.6;
      later(500, () => popups.push({ x: W / 2, y: H * 0.66, text: 'SHOOT HIM BEFORE THE RING CLOSES!', t: performance.now(), color: '#9ff3ff', big: true, life: 3000 }));
    }
    if (s.from) { e.slide = s.from === 'left' ? -1 : 1; e.slideK = 1; }
    if (shield) {
      e.hostage = pickOf(HOSTAGES);
      e.side = s.x > 0.5 ? -1 : 1; // he stands on the side away from the screen edge
      later(400, () => voice(VOICES[e.hostage].please, true));
    } else if (Math.random() < 0.4) later(200, () => voice(VOICES[e.char].taunt, true));
    ents.push(e);
    return e;
  }
  function newRunner(fromLeft, char, x, feet, h) {
    const r = stage.run, e = { kind: 'hostage', char: char || pickOf(HOSTAGES), x: x != null ? x : fromLeft ? -0.1 : 1.1,
      feet: feet || r.feet, h: h || r.h, dir: fromLeft ? 1 : -1, speed: rand(0.2, 0.27), state: 'run', t: 0, age: 0, hist: [] };
    ents.push(e);
    return e;
  }
  function spawnBoss() {
    const s = stage.bossSpots[0];
    boss = { kind: 'boss', char: 'boss', x: s.x, feet: s.feet, h: s.h, hp: stage.bossHp || 30, maxHp: stage.bossHp || 30, state: 'enter', t: 0, age: 0,
      lift: 0.7, windup: 2, beeps: 0, hist: [] };
    ents.push(boss);
    sfx.alarm();
    later(1300, () => voice('siegeBossLine'));
  }

  function update(dt, now) {
    phaseT += dt;
    hurtFlash = Math.max(0, hurtFlash - dt * 2.5); shake = Math.max(0, shake - dt);
    if (phase === 'intro' && !art.ready() && phaseT < 30) { sub = 'LOADING ' + Math.round((100 * art.decoded) / Math.max(1, art.total)) + '%'; phaseT = Math.min(phaseT, 0.5); }
    if (phase === 'intro' && phaseT > 2.4) { setPhase('fight'); if (stage.boss) spawnBoss(); }
    if (phase === 'fight') {
      const active = ents.filter((e) => (e.kind === 'thug' || e.kind === 'shield') && e.state !== 'down').length;
      spawnAt -= dt;
      if (spawnAt <= 0 && active < stage.maxActive + (boss ? -1 : 0) && kills + active < stage.quota) {
        const free = freeSpots();
        if (free.length) {
          const s = pickOf(free);
          // a thug holding a hostage needs to be out in the open (a cover would hide her)
          const shield = shieldsLeft > 0 && !s.from && s.clip == null && s.prop == null && Math.random() < 0.45;
          if (shield) shieldsLeft--;
          newThug(s, shield);
        }
        spawnAt = rand(...stage.gap);
      }
      nextRunner -= dt;
      if (nextRunner <= 0 && runnersLeft > 0 && !ents.some((e) => e.kind === 'hostage' && e.state !== 'groan')) {
        runnersLeft--; nextRunner = rand(6, 12);
        const h = newRunner(Math.random() < 0.5);
        voice(VOICES[h.char].help);
      }
      const fightersLeft = ents.some((e) => e.kind !== 'hostage' && e.state !== 'gone');
      if (stage.boss ? boss && boss.state === 'gone' && !fightersLeft : kills >= stage.quota && !fightersLeft) stageClear();
    }
    if (phase === 'clear' && phaseT > 4) {
      if (stageNo + 1 < SIEGE.stages.length) startStage(stageNo + 1);
      else { setPhase('win'); sfx.perfect(); }
    }
    for (const e of ents) updateEnt(e, dt, now);
    ents = ents.filter((e) => e.state !== 'gone');
    for (const p of powerups) p.t += dt;
    powerups = powerups.filter((p) => p.t < 5);
    for (const b of booms) b.t += dt;
    booms = booms.filter((b) => b.t < 1.2);
    for (let i = popups.length - 1; i >= 0; i--) if (now - popups[i].t > (popups[i].life || 1100)) popups.splice(i, 1);
  }

  function updateEnt(e, dt, now) {
    e.t += dt; e.age += dt;
    if (e.kind === 'thug' || e.kind === 'shield') {
      if (e.state === 'enter') {
        const k = Math.min(1, e.t / 0.35);
        e.lift = e.hide * (1 - k);
        if (e.slide) e.slideK = 1 - k;
        e.fade = Math.max(e.fade, k);
        if (k >= 1) { e.state = 'aim'; e.t = 0; }
      } else if (e.state === 'aim') {
        warnBeeps(e);
        if (phase === 'fight' && e.t >= e.windup) {
          fireAt(e); e.fired++; e.t = 0; e.beeps = 0; e.windup = stage.windup * rand(0.8, 1);
          if (e.fired >= (e.kind === 'shield' ? 3 : 2)) { e.state = 'leave'; e.t = 0; }
        }
      } else if (e.state === 'leave') {
        const k = Math.min(1, e.t / 0.35);
        e.lift = e.hide * k;
        if (e.slide) e.slideK = k;
        if (!e.hide && !e.slide) e.fade = 1 - k;
        if (k >= 1) e.state = 'gone';
      } else if (e.state === 'down' && e.t > 3.2) e.state = 'gone';
    } else if (e.kind === 'hostage' && e.state === 'groan') {
      if (e.t > GROAN_FOR) e.state = 'gone';
    } else if (e.kind === 'hostage') {
      e.x += e.dir * e.speed * (e.state === 'hurt' ? 1.5 : 1) * dt;
      if (e.x < -0.2 || e.x > 1.2) {
        if (e.rescue) { score += 1000; rescued++; }
        e.state = 'gone';
      }
    } else if (e.kind === 'boss') updateBoss(e, dt);
    e.im = frameOf(e);
    if (e.kind === 'shield') e.herIm = scaredFrame(e.hostage, e.age);
    e.hist.push({ t: now, ...entRect(e), live: shootable(e) });
    if (e.hist.length > 40) e.hist.shift();
  }

  function updateBoss(b, dt) {
    if (b.state === 'aim') warnBeeps(b);
    if (b.state === 'enter') {
      b.lift = Math.max(0, 0.7 - b.t * 0.6);
      if (b.lift === 0) { b.state = 'aim'; b.t = 0; }
    } else if (b.state === 'aim') {
      if (phase === 'fight' && b.t >= b.windup) {
        fireAt(b); b.t = 0; b.beeps = 0; b.burst = (b.burst || 0) + 1;
        if (b.burst >= 2) { // two bursts, then move to another spot
          b.burst = 0; b.state = 'move'; b.t = 0;
          b.from = { x: b.x, feet: b.feet, h: b.h }; b.target = pickOf(stage.bossSpots.filter((s) => Math.abs(s.x - b.x) > 0.05));
          if (Math.random() < 0.5) voice('siegeBossRoar', true);
        }
      }
    } else if (b.state === 'move') {
      const k = Math.min(1, b.t / 0.9), s = k * k * (3 - 2 * k);
      b.x = b.from.x + (b.target.x - b.from.x) * s; b.feet = b.from.feet + (b.target.feet - b.from.feet) * s;
      b.h = b.from.h + (b.target.h - b.from.h) * s;
      if (k >= 1) { b.state = 'aim'; b.t = 0; b.beeps = 0; b.windup = Math.max(1.2, 2 * (0.5 + 0.5 * b.hp / b.maxHp)); }
    } else if (b.state === 'down' && b.t > 4.2) b.state = 'gone';
  }

  const shootable = (e) => e.state !== 'down' && e.state !== 'gone' && e.state !== 'groan'; // (shots go past a groaning hostage)

  // where an entity is drawn now (for a shield, the hostage in front; he's shieldThugRect)
  function entRect(e) {
    const h = e.state === 'groan' ? e.h * (1 - (1 - GROAN_SIZE) * Math.min(1, e.t * 12 / GROAN_FALL)) : e.h;
    const r = actorRect(e.kind === 'shield' ? e.hostage : e.char, e.x, e.feet, h, e.lift);
    if (e.slideK) r.x += e.slide * r.w * 0.9 * e.slideK;
    return r;
  }
  function shieldThugRect(e) { // he stands just behind her, to one side
    return actorRect('thug2', e.x + (e.side * e.h * 0.2 * H) / W, e.feet - 0.01, e.h * 1.02);
  }
  function thugX(e) { // the screen x of the thug's centre line (the one holding a hostage stands aside)
    if (e.kind === 'shield') return anchorX('thug2', shieldThugRect(e));
    return e.x * W + (e.slideK ? e.slide * entRect(e).w * 0.9 * e.slideK : 0);
  }

  // ---- getting shot at
  // three quickening beeps in the last second before someone fires
  function warnBeeps(e) {
    if (phase !== 'fight') return;
    const left = e.windup - e.t, at = [0.9, 0.5, 0.2];
    if (e.beeps < 3 && left <= at[e.beeps]) { e.beeps++; sfx.lockBeep(e.beeps); }
  }
  function fireAt(e) {
    if (e.kind === 'boss') sfx.bossBurst(); else sfx.burst();
    e.flash = 0.18; e.firedAt = e.age;
    if (phase !== 'fight') return;
    if (armor > 0) { armor--; sfx.ricochet(); popups.push({ x: W / 2, y: H * 0.5, text: 'ARMOUR!', t: performance.now(), color: '#b9a8ff' }); return; }
    lives--; hurtFlash = 1; shake = 0.35; sfx.hurt();
    if (lives <= 0) { setPhase('over'); sfx.gameOver(); return; }
    breather(e);
  }
  // after a hit, everyone else still aiming waits a moment longer, so hits don't come back to back
  function breather(shooter) {
    for (const o of ents) {
      if (o === shooter || o.state !== 'aim') continue;
      if (o.windup - o.t < 2) { o.t = Math.max(0, o.windup - 2); o.beeps = 0; }
    }
  }

  function loseLife(text) {
    lives--; hurtFlash = 1; shake = 0.3; sfx.hurt();
    popups.push({ x: W / 2, y: H * 0.42, text, t: performance.now(), color: '#ffe066', big: true });
    if (lives <= 0) { setPhase('over'); sfx.gameOver(); }
  }

  // ---- shooting
  // is (x, y) on the figure? `slack` (px) forgives a near miss: the photo figures are slim, and a
  // hand-held laser plus calibration is only good to a centimetre or two (hostages get none)
  function alphaIn(im, r, x, y, flip, slack) {
    if (!ready(im)) return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h ? 1 : -1;
    r = part(im, r, flip);
    const on = (px, py) => {
      let u = (px - r.x) / r.w; const v = (py - r.y) / r.h;
      if (flip) u = 1 - u;
      return alphaAt(im, u, v) > 0.4;
    };
    if (on(x, y)) return 1;
    for (let i = 0; slack && i < 8; i++) {
      const a = (i * Math.PI) / 4;
      if (on(x + Math.cos(a) * slack, y + Math.sin(a) * slack)) return 1;
    }
    return -1;
  }
  const SLACK = () => W * 0.014;
  function pastRect(e, t) {
    for (let i = e.hist.length - 1; i >= 0; i--) if (e.hist[i].t <= t) return e.hist[i];
    return e.hist[0] || null;
  }
  // how far down a standing figure a point is: 0 = top of the head, 1 = feet (for headshots)
  const heightOn = (e, y) => (y - (e.feet - e.h + (e.lift || 0)) * H) / (e.h * H);

  // what a shot at (x, y) as of time t lands on, front to back: {what, e, v (height on the figure)}
  function hitTest(x, y, t) {
    for (const p of powerups) if (Math.hypot(x - p.x * W, y - p.y * H) < W * 0.042) return { what: 'powerup', p };
    const things = [];
    for (const e of ents) {
      const r = pastRect(e, t);
      if (!r || !r.live || !shootable(e)) continue;
      things.push({ e, r, depth: e.feet });
    }
    props.forEach((p) => { if (p.alive) things.push({ prop: p, r: propRect(p), depth: p.feet }); });
    things.sort((a, b) => b.depth - a.depth);
    for (const th of things) {
      if (th.prop) {
        if (alphaIn(propIm(th.prop), th.r, x, y, false, th.prop.kind === 'barrel' ? SLACK() : 0) >= 0) return { what: th.prop.kind, p: th.prop };
        continue;
      }
      const e = th.e, cl = e.spot ? clipLine(e.spot) : null;
      if (cl != null && y > cl * H) continue;
      if (e.kind === 'shield') {
        if (alphaIn(e.herIm, th.r, x, y) >= 0) return { what: 'hostage', e };
        if (alphaIn(e.im, shieldThugRect(e), x, y, false, SLACK() * 0.5) >= 0) return { what: 'thug', e, v: heightOn(e, y) };
        continue;
      }
      const flip = e.kind === 'hostage' && e.dir !== FACING[e.char];
      if (alphaIn(e.im, th.r, x, y, flip, e.kind === 'hostage' ? 0 : SLACK()) >= 0) return { what: e.kind, e, v: heightOn(e, y) };
    }
    return null;
  }

  function dropThug(e, how) {
    if (e.state === 'down') return;
    const x = thugX(e);
    e.state = 'down'; e.t = 0; kills++; hits++;
    const pts = how === 'head' ? 200 : how === 'boom' ? 150 : 100;
    score += pts;
    popups.push({ x, y: (e.feet - e.h) * H, text: how === 'head' ? 'HEADSHOT ' + pts : String(pts), t: performance.now() });
    voice(VOICES[e.char].yell);
    if (e.kind === 'shield') { // he falls where he stood; she runs for it
      const her = e.hostage, side = e.side;
      e.kind = 'thug'; e.x = x / W; e.feet -= 0.01; e.h *= 1.02;
      if (how !== 'boom') {
        const h = newRunner(side > 0, her, e.x - side * 0.12, e.feet + 0.01, e.h / 1.02);
        h.dir = -side; h.rescue = true;
        popups.push({ x: h.x * W, y: (e.feet - e.h) * H, text: 'RESCUED +1000', t: performance.now(), color: '#7fffd4' });
        sfx.rescue(); later(300, () => voice(VOICES[her].thanks));
      }
    } else if (Math.random() < 0.2) dropPowerup(x, (e.feet - e.h * 0.6) * H);
  }

  function dropPowerup(px, py) {
    const bag = [];
    Object.keys(POWERUPS).forEach((k) => { for (let i = 0; i < POWERUPS[k].weight; i++) bag.push(k); });
    powerups.push({ type: pickOf(bag), x: px / W, y: Math.max(0.15, Math.min(0.8, py / H)), t: 0 });
  }

  function hitBoss(dmg) {
    if (!boss || boss.state === 'down' || boss.state === 'enter') return;
    boss.hp -= dmg; boss.flinchAt = boss.age; hits++;
    sfx.thugHit();
    if (performance.now() > (boss.gruntAt || 0)) { voice('siegeBossGrunt'); boss.gruntAt = performance.now() + 900; }
    if (boss.hp <= 0) {
      boss.state = 'down'; boss.t = 0; score += 5000; kills = Math.max(kills, stage.quota);
      voice('siegeBossFall');
      popups.push({ x: boss.x * W, y: H * 0.3, text: 'BOSS DOWN +5000', t: performance.now(), color: '#7fffd4', big: true });
      later(900, () => boom(boss.x * W + W * 0.08, (boss.feet - 0.05) * H, 0.12)); // his ammo belt goes up
    }
  }

  function boom(x, y, r) {
    booms.push({ x, y, r: r * W, t: 0 });
    shake = Math.max(shake, 0.45); sfx.boom();
    for (const e of ents) {
      if (!shootable(e)) continue;
      // distance to the figure's body (its centre line, from head to feet)
      const fx = e.kind === 'hostage' ? e.x * W : e.kind === 'boss' ? e.x * W : thugX(e);
      const top = (e.feet - e.h + (e.lift || 0)) * H, bottom = (e.feet + (e.lift || 0)) * H;
      if (Math.hypot(fx - x, Math.max(top, Math.min(y, bottom)) - y) > r * W + e.h * H * 0.12) continue;
      if (e.kind === 'thug' || e.kind === 'shield') {
        if (e.kind === 'shield') loseLife('HOSTAGE HURT!'); // caught in the blast too
        dropThug(e, 'boom');
      } else if (e.kind === 'hostage') hurtHostage(e, 'HOSTAGE HURT!');
      else if (e.kind === 'boss') hitBoss(6);
    }
    for (const p of props) {
      if (p.alive && p.kind === 'barrel' && Math.hypot(p.x * W - x, (p.feet - p.h / 2) * H - y) < r * W * 1.3) {
        later(160, () => explodeBarrel(p));
      }
    }
  }
  function explodeBarrel(p) {
    if (!p.alive) return;
    p.alive = false;
    boom(p.x * W, (p.feet - p.h * 0.5) * H, 0.17);
  }

  function takePowerup(p) {
    powerups.splice(powerups.indexOf(p), 1);
    const d = POWERUPS[p.type];
    sfx.powerup();
    popups.push({ x: p.x * W, y: p.y * H, text: d.label, t: performance.now(), color: '#7fffd4', big: true });
    if (p.type === 'shotgun') { weapon = 'shotgun'; special = 10; }
    else if (p.type === 'grenade') { weapon = 'grenade'; special = 3; }
    else if (p.type === 'medkit') lives = Math.min((SIEGE.stageLives[stageNo] || SIEGE.lives) + 2, lives + 1);
    else if (p.type === 'armor') armor = Math.min(3, armor + 2);
    else if (p.type === 'mgun') {
      weapon = 'mgun'; special = MGUN.rounds; mgunAt = 0;
      popups.push({ x: p.x * W, y: p.y * H + H * 0.07, text: 'HOLD THE TRIGGER!', t: performance.now(), color: '#ffd08a' });
    }
  }

  function mgunRound(x, y, t) {
    if (special <= 0) return;
    mgunAt = performance.now();
    special--; shots++; sfx.mgun();
    const s = W * MGUN.spread, px = x + (Math.random() - 0.5) * 2 * s, py = y + (Math.random() - 0.5) * 2 * s;
    bullet(px, py, t);
    impacts.push({ x: px, y: py, t: performance.now() });
    shake = Math.max(shake, 0.12);
    if (special <= 0) { weapon = 'pistol'; mag = SIEGE.mag; popups.push({ x: W * 0.16, y: H * 0.86, text: 'BACK TO THE PISTOL', t: performance.now(), color: '#e8c35a' }); }
  }

  // one bullet at (x, y): returns true if it hit something that matters
  function bullet(x, y, t) {
    const h = hitTest(x, y, t);
    if (!h) return false;
    if (h.what === 'powerup') { takePowerup(h.p); return true; }
    if (h.what === 'barrel') { explodeBarrel(h.p); hits++; return true; }
    if (h.what === 'crates') { sfx.thunk(); return false; }
    if (h.what === 'hostage') {
      const e = h.e;
      if (e.kind === 'shield') { loseLife('DON’T SHOOT HOSTAGES!'); sfx.scream(); return false; }
      hurtHostage(e, 'DON’T SHOOT HOSTAGES!');
      return false;
    }
    if (h.what === 'thug') { dropThug(h.e, h.v < 0.16 ? 'head' : 'body'); return true; }
    if (h.what === 'boss') { hitBoss(h.v < 0.14 ? 2 : 1); return true; }
    return false;
  }

  // ---- drawing
  function drawFigure(im, r, flip, alpha) {
    if (!ready(im)) { ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(r.x + r.w * 0.3, r.y, r.w * 0.4, r.h); return; }
    r = part(im, r, flip);
    ctx.save();
    if (alpha != null) ctx.globalAlpha *= alpha;
    if (flip) { ctx.translate(r.x + r.w, r.y); ctx.scale(-1, 1); ctx.drawImage(im, 0, 0, r.w, r.h); }
    else ctx.drawImage(im, r.x, r.y, r.w, r.h);
    ctx.restore();
  }

  function drawEnt(e) {
    const r = entRect(e);
    ctx.save();
    const cl = e.spot ? clipLine(e.spot) : null;
    if (cl != null) { ctx.beginPath(); ctx.rect(0, 0, W, cl * H); ctx.clip(); }
    if (e.kind === 'hostage') {
      drawFigure(e.im, r, e.dir !== FACING[e.char], e.state === 'hurt' ? 0.55 + 0.45 * Math.abs(Math.sin(e.t * 20))
        : e.state === 'groan' ? Math.min(1, (GROAN_FOR - e.t) / 0.8) : 1);
    } else if (e.kind === 'shield') {
      ctx.globalAlpha = e.fade;
      drawFigure(e.im, shieldThugRect(e), false);
      drawFigure(e.herIm, r, false);
    } else {
      const fall = e.kind === 'boss' ? 4.2 : 3.2; // the fall plays out, he lies there, then fades
      drawFigure(e.im, r, false, e.state === 'down' ? Math.max(0, Math.min(1, (fall - e.t) / 0.6)) : e.fade == null ? 1 : e.fade);
    }
    ctx.restore();
    if (e.state === 'aim') drawLockOn(e);
    if (e.flash > 0) { // muzzle flash: big and soft, so the camera can't take it for the laser
      e.flash -= 1 / 60;
      const gx = e.kind === 'boss' ? e.x * W : thugX(e);
      const gy = (e.feet - e.h * (e.kind === 'boss' ? 0.48 : 0.72) + (e.lift || 0)) * H;
      const g = ctx.createRadialGradient(gx, gy, 0, gx, gy, W * 0.05);
      g.addColorStop(0, 'rgba(255, 250, 210, 0.95)'); g.addColorStop(0.4, 'rgba(255, 200, 60, 0.7)'); g.addColorStop(1, 'rgba(255, 160, 0, 0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(gx, gy, W * 0.05, 0, Math.PI * 2); ctx.fill();
    }
  }

  // the lock-on ring: shrinks onto the thug's head as he gets ready to fire. Cyan (no red), so
  // the camera never sees it.
  function drawLockOn(e) {
    const hx = e.kind === 'boss' ? e.x * W : thugX(e), hy = (e.feet - e.h * 0.92 + (e.lift || 0)) * H;
    const k = Math.min(1, e.t / e.windup), rad = W * (0.085 - 0.06 * k) * Math.min(1.2, e.h / 0.35);
    const blink = k > 0.75 && Math.floor(e.t * 12) % 2;
    ctx.lineWidth = 3 + 3 * k; ctx.strokeStyle = blink ? '#ffffff' : '#00e5ff';
    ctx.globalAlpha = blink ? 0.35 : 0.9;
    ctx.beginPath(); ctx.arc(hx, hy, rad, 0, Math.PI * 2); ctx.stroke();
    for (let i = 0; i < 4; i++) { // ticks
      const a = (i * Math.PI) / 2 + e.t * 2;
      ctx.beginPath(); ctx.moveTo(hx + Math.cos(a) * rad * 0.7, hy + Math.sin(a) * rad * 0.7);
      ctx.lineTo(hx + Math.cos(a) * rad * 1.15, hy + Math.sin(a) * rad * 1.15); ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  function drawBooms() {
    for (const b of booms) {
      const k = b.t / 1.2, r = b.r * (0.4 + 0.8 * Math.min(1, b.t / 0.25));
      ctx.globalAlpha = Math.max(0, 1 - k);
      const g = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, r);
      g.addColorStop(0, '#fffbe0'); g.addColorStop(0.35, '#ffd23a'); g.addColorStop(0.7, '#ff7a1a'); g.addColorStop(1, 'rgba(90, 40, 20, 0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(b.x, b.y, r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(40, 36, 34, ' + 0.6 * Math.max(0, 1 - k) + ')'; // smoke rising
      for (let i = 0; i < 5; i++) {
        const a = i * 1.26, sr = r * 0.45 * (0.6 + k);
        ctx.beginPath(); ctx.arc(b.x + Math.cos(a) * r * 0.5, b.y - r * 0.3 * k - Math.sin(a) * r * 0.3, sr, 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
  }

  function drawImpacts() { // machine-gun bullet puffs: small, soft, pale (the camera mustn't take them for a dot)
    const now = performance.now();
    impacts = impacts.filter((p) => now - p.t < 350);
    for (const p of impacts) {
      const k = (now - p.t) / 350, r = H * (0.008 + 0.02 * k);
      ctx.globalAlpha = 0.55 * (1 - k);
      ctx.fillStyle = '#d8d0c0'; ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawPowerups() {
    for (const p of powerups) {
      const d = POWERUPS[p.type], x = p.x * W, y = p.y * H + Math.sin(p.t * 5) * H * 0.01, r = W * 0.035;
      ctx.globalAlpha = p.t > 4 ? (Math.floor(p.t * 10) % 2 ? 0.3 : 1) : 1; // blink before it goes
      ctx.fillStyle = d.color; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
      ctx.lineWidth = 4; ctx.strokeStyle = '#0b1a2e'; ctx.stroke();
      text(d.letter, x, y + r * 0.05, r * 1.1, p.type === 'medkit' ? '#1d7a3a' : '#e8f1ff', 'center', '900');
      text(d.label, x, y + r * 1.45, r * 0.42, '#bff', 'center', '800');
      ctx.globalAlpha = 1;
    }
  }

  function heart(x, y, s, full) {
    ctx.beginPath();
    ctx.moveTo(x, y + s * 0.35);
    ctx.bezierCurveTo(x - s * 0.6, y - s * 0.1, x - s * 0.3, y - s * 0.6, x, y - s * 0.2);
    ctx.bezierCurveTo(x + s * 0.3, y - s * 0.6, x + s * 0.6, y - s * 0.1, x, y + s * 0.35);
    ctx.fillStyle = full ? '#e8435a' : 'rgba(255,255,255,0.15)'; ctx.fill();
  }

  function drawHud() {
    const s = H * 0.045, shown = Math.min(10, Math.max(SIEGE.lives, lives));
    ctx.fillStyle = 'rgba(8, 20, 34, 0.65)';
    roundRect(W * 0.01, H * 0.012, Math.max(W * 0.3, W * 0.03 + (shown + armor) * s * 1.15), H * 0.08, 10); ctx.fill();
    roundRect(W * 0.72, H * 0.012, W * 0.27, H * 0.08, 10); ctx.fill();
    for (let i = 0; i < shown; i++) heart(W * 0.03 + i * s * 1.15, H * 0.052, s, i < lives);
    for (let i = 0; i < armor; i++) { // armour pips
      ctx.fillStyle = '#9d8cff'; roundRect(W * 0.03 + (shown + i) * s * 1.15 - s * 0.3, H * 0.03, s * 0.6, s * 0.7, 4); ctx.fill();
    }
    text(String(score).padStart(7, '0'), W * 0.975, H * 0.052, H * 0.05, C.text, 'right', '800');
    text('STAGE ' + (stageNo + 1), W * 0.735, H * 0.052, H * 0.028, C.dim, 'left', '700');
    ctx.fillStyle = 'rgba(8, 20, 34, 0.65)'; // ammo, bottom left
    roundRect(W * 0.01, H * 0.9, W * 0.3, H * 0.085, 10); ctx.fill();
    if (weapon === 'pistol') {
      for (let i = 0; i < SIEGE.mag; i++) {
        ctx.fillStyle = i < mag ? '#e8c35a' : 'rgba(255,255,255,0.15)';
        roundRect(W * 0.025 + i * W * 0.022, H * 0.915, W * 0.012, H * 0.055, 3); ctx.fill();
      }
      text('PISTOL', W * 0.17, H * 0.943, H * 0.03, C.dim, 'left', '800');
    } else {
      text(POWERUPS[weapon].label + ' × ' + special, W * 0.03, H * 0.943, H * 0.038, '#7fffd4', 'left', '800');
    }
    if (weapon === 'pistol' && mag === 0 && phase === 'fight' && Math.floor(performance.now() / 300) % 2) {
      text('EMPTY – PULL TO RELOAD', W * 0.5, H * 0.8, H * 0.055, '#ffe066', 'center', '900');
    }
    if (boss && boss.state !== 'gone') { // boss health
      ctx.fillStyle = 'rgba(8, 20, 34, 0.75)'; roundRect(W * 0.3, H * 0.11, W * 0.4, H * 0.04, 8); ctx.fill();
      ctx.fillStyle = '#e8435a'; roundRect(W * 0.305, H * 0.118, W * 0.39 * Math.max(0, boss.hp / boss.maxHp), H * 0.024, 5); ctx.fill();
      text('BOSS', W * 0.5, H * 0.13, H * 0.022, '#fff', 'center', '900');
    }
  }

  function drawBanner() {
    if (!banner) return;
    ctx.fillStyle = 'rgba(8, 20, 34, 0.7)';
    roundRect(W * 0.28, H * 0.33, W * 0.44, sub ? H * 0.2 : H * 0.12, 16); ctx.fill();
    text(banner, W / 2, H * 0.4, H * 0.075, '#ffe066', 'center', '900');
    if (sub) text(sub, W / 2, H * 0.48, H * 0.04, C.text, 'center', '800');
  }

  function stageClear() {
    const acc = shots ? hits / shots : 0, bonus = Math.round(acc * 2000) + lives * 300;
    score += bonus;
    setPhase('clear', 'STAGE CLEAR!', 'Accuracy ' + Math.round(acc * 100) + '%  ·  bonus ' + bonus);
    sfx.roundClear();
    if (weapon === 'pistol') mag = SIEGE.mag;
  }

  function drawEnd() {
    ctx.fillStyle = C.panel;
    roundRect(W * 0.28, H * 0.18, W * 0.44, H * 0.58, 18); ctx.fill();
    const won = phase === 'win';
    text(won ? 'RESORT LIBERATED!' : 'GAME OVER', W / 2, H * 0.28, H * 0.07, won ? '#7fffd4' : '#ffe066', 'center', '900');
    text(score + ' points', W / 2, H * 0.4, H * 0.06, '#e8c35a', 'center', '800');
    const acc = shots ? Math.round((hits / shots) * 100) : 0;
    text('Reached stage ' + (stageNo + 1) + '  ·  accuracy ' + acc + '%  ·  rescued ' + rescued, W / 2, H * 0.5, H * 0.03, C.dim);
  }

  return {
    enter() { startStage(startAt || 0); last = 0; },
    // the trainer gun's mag-release button: same as the Reload button
    reload: () => { if (weapon === 'pistol' && mag < SIEGE.mag && (phase === 'fight' || phase === 'clear')) reload(); },
    buttons() {
      if (phase === 'over' || phase === 'win') {
        const b = [btn('Again', 0.4, 0.66, 0.18, 0.1, () => go(siegeBreaker())), btn('Menu', 0.6, 0.66, 0.18, 0.1, () => go(menuScene))];
        // start again at the stage you reached (fresh lives, score from zero)
        if (phase === 'over' && stageNo > 0) b.push(btn('Continue: stage ' + (stageNo + 1), 0.5, 0.85, 0.36, 0.1, () => go(siegeBreaker(stageNo))));
        return b;
      }
      if (weapon === 'pistol' && mag < SIEGE.mag && phase !== 'intro') {
        return [Object.assign(btn('Reload', 0.87, 0.91, 0.24, 0.15, reload), { quiet: true })];
      }
      return [];
    },
    shot(x, y, lagMs) {
      if (phase !== 'fight' && phase !== 'clear') return;
      const t = performance.now() - lagMs;
      if (weapon === 'pistol') {
        if (mag === 0) { reload(); return; } // out: the trigger pull clicks and reloads
        mag--; shots++; sfx.pistol();
        bullet(x, y, t);
      } else if (weapon === 'shotgun') {
        special--; shots++; sfx.bang();
        const hitSet = new Set(), r = W * 0.035; // a spread of pellets; each thing counts once
        for (let i = 0; i < 9; i++) {
          const a = (i / 8) * Math.PI * 2, d = i === 0 ? 0 : r, px = x + Math.cos(a) * d, py = y + Math.sin(a) * d;
          const h = hitTest(px, py, t);
          if (!h || hitSet.has(h.e || h.p)) continue;
          hitSet.add(h.e || h.p);
          bullet(px, py, t);
        }
        if (special <= 0) weapon = 'pistol';
      } else if (weapon === 'mgun') {
        mgunAt = 0; mgunRound(x, y, t); // (the pull fires one; holding the beam on keeps firing: beam())
      } else if (weapon === 'grenade') {
        special--; shots++; sfx.pistol();
        const h = hitTest(x, y, t);
        if (h && h.what === 'powerup') takePowerup(h.p);
        else { boom(x, y, 0.13); hits++; }
        if (special <= 0) weapon = 'pistol';
      }
    },
    // the laser held on: the machine gun keeps firing where the dot is
    beam(x, y, lagMs) {
      if (weapon !== 'mgun' || (phase !== 'fight' && phase !== 'clear')) return;
      const now = performance.now();
      if (now - mgunAt < 1000 / MGUN.rate) return;
      mgunRound(x, y, now - lagMs);
    },
    draw(now) {
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
      last = now;
      update(dt, now);
      ctx.save();
      const sx = shake > 0 ? (Math.random() - 0.5) * W * 0.024 * shake : 0, sy = shake > 0 ? (Math.random() - 0.5) * H * 0.024 * shake : 0;
      ctx.translate(sx, sy);
      backdrop(art.bg[stage.bg].src, sx, sy, 1.02); // (behind the canvas, a little oversize so shake shows no edge)
      // back to front: figures and props by where they stand
      const layers = ents.map((e) => ({ feet: e.feet, draw: () => drawEnt(e) }))
        .concat(props.filter((p) => p.alive).map((p) => ({ feet: p.feet, draw: () => drawFigure(propIm(p), propRect(p), false) })));
      layers.sort((a, b) => a.feet - b.feet).forEach((l) => l.draw());
      drawBooms();
      drawPowerups();
      drawImpacts();
      ctx.restore();
      if (hurtFlash > 0) { ctx.fillStyle = 'rgba(220, 30, 40, ' + 0.4 * hurtFlash + ')'; ctx.fillRect(0, 0, W, H); }
      for (const p of popups) {
        const age = now - p.t;
        const life = p.life || 1100; // (a long-lived hint holds still, then fades)
        ctx.globalAlpha = Math.max(0, Math.min(1, (life - age) / 700));
        text(p.text, p.x, p.y - H * 0.03 - (p.life ? 0 : age * 0.04), H * (p.big ? 0.06 : 0.04), p.color || '#bff', 'center', '900');
        ctx.globalAlpha = 1;
      }
      drawHud();
      if (phase === 'over' || phase === 'win') drawEnd(); else drawBanner();
    },
    testSpawn: (i, shield) => newThug(stage.spots[i], shield), // (tests: put a thug at every spot)
    // for tests: where to aim at each figure (ax: its centre line; feetY, standH: its feet and height)
    debug: () => ({ phase, stage: stageNo, lives, armor, score, mag, weapon, special, kills, shots, hits,
      loaded: art.ready() ? 7 : 0, // (all frames decoded)
      ents: ents.map((e) => ({ kind: e.kind, char: e.char, state: e.state, ...entRect(e),
        ax: e.kind === 'hostage' || e.kind === 'boss' ? e.x * W : thugX(e), hx: e.x * W,
        feetY: (e.feet + (e.lift || 0)) * H, standH: e.h * H })),
      props: props.map((p) => ({ kind: p.kind, alive: p.alive, ...propRect(p) })), powerups: powerups.map((p) => ({ ...p })) }),
    _skipTo(n) { startStage(n); },
    _lives(n) { lives = n; },
    _drop(type, x, y) { powerups.push({ type, x, y, t: 0 }); },
    _runner(char, x) { return !!newRunner(true, char, x); },
  };
}
