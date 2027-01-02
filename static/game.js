// Laser Gallery game: runs fullscreen in a browser on the projector. Shots arrive from the
// camera service as normalised viewport coords; mouse clicks also count as shots, for testing.
// Remote: TV Bro's cursor mode turns OK into a mouse click, so clicks press buttons (never shoot;
// add ?mouse=1 to the URL to shoot with the mouse when testing). Games have a Pause button you
// can click or shoot; while paused, a shot anywhere but Menu/Recalibrate resumes. With key navigation, arrows move between buttons and OK presses.
// Keyboard extras: C recalibrates, Esc back to the menu.
'use strict';

const canvas = document.getElementById('c');
const ctx = canvas.getContext('2d');
let W = 0, H = 0;

// No reds or oranges anywhere: the camera finds shots by looking for red.
const C = {
  bg: '#0b1a2e', panel: 'rgba(12, 30, 56, 0.92)', text: '#e8f1ff', dim: '#86a3cc',
  accent: '#3ee0d0', warn: '#ffe066', button: '#1d4e89', buttonFocus: '#2f86e8',
  ringLight: '#e9eef4', ringDark: '#123060', lineLight: '#7d8fa8', lineDark: '#5d7db0',
};
const CAL_INSET = 0.05; // must match detector.CAL_INSET

function resize() {
  const dpr = window.devicePixelRatio || 1;
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  sayHello();
}
window.addEventListener('resize', resize);

// ---------------------------------------------------------------- server link
const server = { connected: false, camera: false, fps: 0, calibrated: false, calView: null, lagMs: null };
const gun = { mode: null }; // the trainer gun, when one is on the network: its selector
let ws = null;
function connect() {
  ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws');
  ws.onopen = () => { server.connected = true; sayHello(); };
  ws.onclose = () => { server.connected = false; setTimeout(connect, 1500); };
  ws.onmessage = (e) => onMessage(JSON.parse(e.data));
}
function send(m) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(m)); }
function sayHello() { send({ type: 'hello', role: 'game', view: [W, H] }); }

function onMessage(m) {
  if (m.type === 'status') {
    server.camera = m.camera; server.fps = m.fps;
    server.calibrated = m.calibrated; server.calView = m.cal_view; server.lagMs = m.lag_ms; server.feed = !!m.feed;
  } else if (m.type === 'hit') {
    // the camera saw this shot against a picture drawn lagMs ago; moving targets look back that far
    shot(m.x * W, m.y * H, server.lagMs == null ? 120 : server.lagMs);
  } else if (m.type === 'beam') {
    beam(m.x * W, m.y * H, server.lagMs == null ? 120 : server.lagMs);
  } else if (m.type === 'cal') {
    calScene.onPhase(m);
  } else if (m.type === 'wall') {  // a paper target on the wall was shot (only while no game runs)
    say(m.text);
    if (m.phase === 'hit' || m.phase === 'arm') sfx.click();   // arm: a projector sheet's first of two shots
  } else if (m.type === 'gun') {  // the trainer gun's mag-release button reloads; its selector shows as a toast
    if (m.ev === 'reload' && scene && scene.reload && !paused) scene.reload();
    else if (m.ev === 'mode' && m.mode && m.mode !== gun.mode) {
      if (gun.mode) say('Selector: ' + m.mode.toUpperCase());
      gun.mode = m.mode;
    }
  }
}
function viewChanged() {
  const v = server.calView;
  return !!v && (Math.abs(v[0] - W) > 2 || Math.abs(v[1] - H) > 2);
}

// ---------------------------------------------------------------- scenes, buttons, shots
let scene = null, focus = 0;
const flashes = []; // recent shot markers {x, y, t}
let toast = null;   // {text, t}

let paused = null; // {at}: the moment the game was frozen

function go(s) {
  if (scene && scene.exit) scene.exit();
  scene = s; focus = 0; paused = null;
  send({ type: 'scene', game: isGame(s) });
  fps.t0 = 0; fps.gaps = []; fps.draws = [];
  if (s.enter) s.enter();
}
const isGame = (s) => s !== startScene && s !== menuScene && s !== calScene && s !== aimScene;
function pause(now) { paused = { at: now }; focus = 0; }
const pauseButtons = () => [
  btn('Resume', 0.5, 0.44, 0.26, 0.1, () => { paused = null; }),
  btn('Menu', 0.5, 0.57, 0.26, 0.1, () => go(menuScene)),
  btn('Recalibrate', 0.5, 0.7, 0.26, 0.1, () => go(calScene)),
];
function say(text) { toast = { text, t: performance.now() }; }
function btn(label, cx, cy, w, h, action) { return { label, cx, cy, w, h, action }; }
function rectOf(b) { return { x: (b.cx - b.w / 2) * W, y: (b.cy - b.h / 2) * H, w: b.w * W, h: b.h * H }; }
// quiet: never drawn as focused, so it doesn't glow all game
const pauseBtn = Object.assign(btn('Pause', 0.5, 0.05, 0.09, 0.065, () => pause(performance.now())), { quiet: true });
function buttonsOf(s) {
  if (paused) return pauseButtons();
  return (s.buttons ? s.buttons() : []).concat(isGame(s) ? [pauseBtn] : []);
}
const MOUSE_SHOTS = new URLSearchParams(location.search).has('mouse');
// ?round=8 starts Marsh Flight at that round (8 = ghosts, 4 = the emu), as if you'd bagged 7 ducks a round
const MARSH_START = Math.max(1, parseInt(new URLSearchParams(location.search).get('round'), 10) || 1);

function pressButton(x, y) {
  for (const b of buttonsOf(scene)) {
    const r = rectOf(b);
    if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) { sfx.click(); b.action(); return true; }
  }
  return false;
}

// a laser shot from the camera
function shot(x, y, lagMs) {
  resumeAudio();
  if (scene === calScene && calScene.busy()) return;
  if (scene.aimOffset) { const o = scene.aimOffset(); x += o.x * W; y += o.y * H; } // a scoped gun: where the scope was looking, not the laser
  flashes.push({ x, y, t: performance.now() });
  if (pressButton(x, y)) return;
  if (paused) { paused = null; sfx.click(); return; } // shooting anywhere else resumes
  if (scene.shot) scene.shot(x, y, lagMs || 0);
}

// a laser held on after the shot that started it: where the dot is now, every camera frame (~30 a
// second). Only a game with a held-fire weapon cares (Siege Breaker's machine gun); never buttons.
function beam(x, y, lagMs) {
  if (paused || !scene.beam || (scene === calScene)) return;
  if (scene.aimOffset) { const o = scene.aimOffset(); x += o.x * W; y += o.y * H; }
  scene.beam(x, y, lagMs || 0);
}

// a mouse / TV-cursor click: buttons only, unless testing with ?mouse=1
function click(x, y) {
  resumeAudio();
  if (pressButton(x, y)) return;
  if (MOUSE_SHOTS) shot(x, y, 0);
}

function font(px, weight) { ctx.font = (weight || '600') + ' ' + Math.round(px) + 'px system-ui, sans-serif'; }
function text(s, x, y, px, color, align, weight) {
  font(px, weight); ctx.fillStyle = color || C.text; ctx.textAlign = align || 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(s, x, y);
}
function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function drawButtons() {
  buttonsOf(scene).forEach((b, i) => {
    const r = rectOf(b), focused = i === focus && !b.quiet;
    roundRect(r.x, r.y, r.w, r.h, r.h * 0.2);
    ctx.fillStyle = focused ? C.buttonFocus : C.button; ctx.fill();
    ctx.lineWidth = focused ? 4 : 2; ctx.strokeStyle = focused ? C.text : C.dim; ctx.stroke();
    text(b.label, r.x + r.w / 2, r.y + r.h / 2, r.h * 0.42);
  });
}
function drawFlashes(now) {
  while (flashes.length && now - flashes[0].t > 500) flashes.shift();
  for (const f of flashes) {
    const k = (now - f.t) / 500;
    ctx.beginPath(); ctx.arc(f.x, f.y, 8 + 40 * k, 0, Math.PI * 2);
    ctx.lineWidth = 4 * (1 - k) + 1; ctx.strokeStyle = 'rgba(62, 224, 208, ' + (1 - k) + ')'; ctx.stroke();
  }
}
function drawToast(now) {
  if (!toast) return;
  const age = now - toast.t;
  if (age > 2500) { toast = null; return; }
  ctx.globalAlpha = Math.min(1, (2500 - age) / 400);
  text(toast.text, W / 2, H * 0.94, H * 0.035, C.accent);
  ctx.globalAlpha = 1;
}

// ---------------------------------------------------------------- screensaver
// The Wake Lock API needs https, so on plain http fall back to a tiny looping black video
// with a silent soundtrack, which Android treats as media playing.
const awake = { el: document.getElementById('awake'), err: null };
function keepAwake() {
  if (navigator.wakeLock && window.isSecureContext) navigator.wakeLock.request('screen').catch(() => {});
  const v = awake.el;
  v.muted = true; // (muted: allowed to play without a button press, e.g. when a laser shot starts things)
  if (!v.paused) return;
  const p = v.play();
  if (p && p.catch) p.catch((e) => { awake.err = e.name + ': ' + e.message; });
}
setInterval(keepAwake, 5000); // the TV can pause it (input switch, sleep); keep nudging
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && scene !== startScene) { keepAwake(); resumeAudio(); }
});
// the TV can suspend the page's audio (sleep, screensaver, input switch) and nothing turns it back
// on, so every click, key and shot nudges it; once the page has had a user gesture, resume() works
function resumeAudio() { if (audio && audio.state !== 'running') audio.resume().catch(() => {}); }

// ---------------------------------------------------------------- start
const startScene = {
  buttons: () => [btn('Start', 0.5, 0.6, 0.24, 0.11, start)],
  draw() {
    text('LASER GALLERY', W / 2, H * 0.32, H * 0.11, C.text, 'center', '800');
    text('Press OK on the remote (or click) to start', W / 2, H * 0.45, H * 0.035, C.dim);
  },
};
function start() {
  initAudio();
  setTimeout(() => { if (audio) renderSynthwave().catch(() => {}); }, 4000); // (Check Six's music takes a while to render on the TV)
  keepAwake();
  const el = document.documentElement;
  const fs = el.requestFullscreen || el.webkitRequestFullscreen;
  if (fs) { try { const p = fs.call(el); if (p && p.catch) p.catch(() => {}); } catch (e) { /* not allowed */ } }
  // let the fullscreen resize settle before deciding whether the calibration still fits
  setTimeout(() => go(server.calibrated && !viewChanged() ? menuScene : calScene), 800);
}

// ---------------------------------------------------------------- calibration
// Black/white screens find the screen; white flashes time the picture lag; then a realistic picture
// (the photo lobby with a big white title and white patches: the brightest a game shows) sets the exposure,
// and the player shoots a few targets on it so the shot level sits between the picture and the
// real laser. Anything that changes during the shooting part is drawn without red (blue target,
// cyan text), because the server is watching the red channel for any sudden spot.
const calBg = new Image();
calBg.src = '/static/art/siege/photo/bg_lobby.jpg'; // the brightest game background (sunlit windows, marble)
const calScene = {
  phase: 'intro', msg: '', timer: 0, flashT0: 0, flashPending: false, target: null, n: 0, total: 0, seen: [],
  enter() {
    this.phase = 'intro'; this.msg = ''; this.target = null; this.seen = [];
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      send({ type: 'calibrate' });
      this.timer = setTimeout(() => this.fail('No answer from the camera service on tomservo'), 20000);
    }, 1500);
  },
  busy() { return this.phase !== 'failed'; },
  fail(msg) { clearTimeout(this.timer); this.phase = 'failed'; this.msg = msg; },
  onPhase(m) {
    if (scene !== this) return;
    clearTimeout(this.timer); // the server is alive; shooting can take as long as it takes
    if (m.phase !== 'done' && m.phase !== 'shoot' && m.phase !== 'shot_seen') {
      this.timer = setTimeout(() => this.fail('The camera service stopped answering'), 20000);
    }
    if (m.phase === 'shoot') {
      this.phase = 'shoot'; this.target = m.target; this.n = m.n; this.total = m.total;
      requestAnimationFrame(() => send({ type: 'cal_shown', n: m.n })); // drawn: the server may start watching
    } else if (m.phase === 'shot_seen') {
      this.seen.push({ x: m.x, y: m.y }); sfx.hit();
    } else if (m.phase === 'done') {
      clearTimeout(this.timer);
      if (m.ok) { sfx.done(); go(menuScene); say('Calibrated'); } else this.fail(m.msg || 'Calibration failed');
    } else if (m.phase === 'flash') {
      this.phase = 'white'; this.flashPending = true; // t0 is taken when the frame is actually drawn
    } else if (m.phase === 'flash_seen') {
      if (this.flashT0) send({ type: 'lag_sample', ms: performance.now() - this.flashT0 });
      this.flashT0 = 0;
    } else this.phase = m.phase;
  },
  buttons() {
    // on screen from the picture phase on, so its appearing can't look like a shot
    if (this.phase === 'scene' || this.phase === 'shoot') return [btn('Skip', 0.5, 0.93, 0.14, 0.07, () => { send({ type: 'cal_skip' }); })];
    return this.phase === 'failed'
      ? [btn('Aim camera', 0.28, 0.66, 0.2, 0.1, () => go(aimScene)), btn('Try again', 0.5, 0.66, 0.2, 0.1, () => go(calScene)),
        btn('Menu', 0.72, 0.66, 0.2, 0.1, () => go(menuScene))]
      : [];
  },
  bare() { return this.phase === 'black' || this.phase === 'white' || this.phase === 'scene' || this.phase === 'shoot'; },
  drawPicture() {
    if (calBg.complete && calBg.naturalWidth) ctx.drawImage(calBg, 0, 0, W, H);
    else { ctx.fillStyle = '#9fd0ec'; ctx.fillRect(0, 0, W, H); }
    text('LASER GALLERY', W / 2, H * 0.14, H * 0.1, '#fff', 'center', '800');
    // pure-white patches, duck- to button-sized: the brightest things a game can show. Kept to a
    // small share of the screen (a mostly-white screen makes the projector dim its lamp)
    ctx.fillStyle = '#fff';
    for (const [x, y, w, h] of [[0.04, 0.06, 0.07, 0.1], [0.89, 0.06, 0.07, 0.1], [0.04, 0.62, 0.05, 0.08],
      [0.91, 0.62, 0.05, 0.08], [0.62, 0.52, 0.1, 0.04], [0.47, 0.6, 0.06, 0.03]]) ctx.fillRect(x * W, y * H, w * W, h * H);
  },
  draw(now) {
    if (this.flashPending && this.phase === 'white') { this.flashPending = false; this.flashT0 = now; }
    if (this.phase === 'scene' || this.phase === 'shoot') {
      this.drawPicture();
      if (this.phase === 'shoot' && this.target) {
        const x = this.target[0] * W, y = this.target[1] * H, r = H * 0.06;
        ctx.lineWidth = r * 0.25; ctx.strokeStyle = '#1f4fff';
        ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = '#1f4fff'; ctx.beginPath(); ctx.arc(x, y, r * 0.3, 0, Math.PI * 2); ctx.fill();
        text(`Shoot the blue target  ${this.n + 1} / ${this.total}`, W / 2, H * 0.78, H * 0.05, '#4ff', 'center', '800');
        text('one quick shot at each', W / 2, H * 0.85, H * 0.032, '#4ff');
      }
      ctx.fillStyle = '#0f0';
      for (const p of this.seen) { ctx.beginPath(); ctx.arc(p.x * W, p.y * H, H * 0.012, 0, Math.PI * 2); ctx.fill(); }
      return;
    }
    if (this.bare()) {
      ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
      if (this.phase === 'white') {
        ctx.fillStyle = '#fff';
        ctx.fillRect(CAL_INSET * W, CAL_INSET * H, (1 - 2 * CAL_INSET) * W, (1 - 2 * CAL_INSET) * H);
      }
      return;
    }
    if (this.phase === 'failed') {
      text('Calibration didn’t work', W / 2, H * 0.36, H * 0.07);
      text(this.msg, W / 2, H * 0.48, H * 0.032, C.warn);
      return;
    }
    text('Calibrating…', W / 2, H * 0.42, H * 0.08);
    text('Keep the screen clear for a few seconds', W / 2, H * 0.53, H * 0.035, C.dim);
  },
};

// ---------------------------------------------------------------- aim camera
// Shows what the webcam sees, on the projector, so it can be pointed at the screen. The video
// only exists while this screen is open (the server refuses it otherwise).
const aimScene = {
  enter() {
    send({ type: 'aim', on: true });
    const img = document.getElementById('aim');
    img.src = '/aim.mjpg?' + Date.now(); // the server switches on aiming first; retry if it beat us
    img.onerror = () => { if (scene === aimScene) setTimeout(() => { img.src = '/aim.mjpg?' + Date.now(); }, 500); };
    img.style.display = 'block';
  },
  exit() {
    const img = document.getElementById('aim');
    img.onerror = null; img.removeAttribute('src'); img.style.display = 'none';
    send({ type: 'aim', on: false });
  },
  buttons: () => [btn('Calibrate', 0.4, 0.92, 0.2, 0.08, () => go(calScene)), btn('Menu', 0.6, 0.92, 0.2, 0.08, () => go(menuScene))],
  draw() {
    // a bright frame around the projected picture so its edges stand out in the camera view
    ctx.lineWidth = Math.max(6, H * 0.012); ctx.strokeStyle = '#ffffff';
    ctx.strokeRect(ctx.lineWidth / 2, ctx.lineWidth / 2, W - ctx.lineWidth, H - ctx.lineWidth);
    text('Aim the camera', W / 2, H * 0.07, H * 0.05, C.text, 'center', '800');
    text('Get all four corners of this white frame inside the picture, with a little room to spare.', W / 2, H * 0.13, H * 0.028, C.dim);
    text('Green outline = the last calibration. Then choose Calibrate.', W / 2, H * 0.825, H * 0.028, C.dim);
  },
};

// ---------------------------------------------------------------- menu
const menuScene = {
  buttons: () => [
    // two columns of big buttons (easier to hit with the laser): games on the left, the rest on the right
    btn('Marsh Flight', 0.28, 0.35, 0.38, 0.11, () => go(marshFlight({ round: MARSH_START, bagged: (MARSH_START - 1) * 7 }))),
    btn('Siege Breaker', 0.28, 0.475, 0.38, 0.11, () => go(siegeBreaker())),
    btn('Pasture Patrol', 0.28, 0.6, 0.38, 0.11, () => go(pasturePatrol())),
    btn('Pea Brains', 0.28, 0.725, 0.38, 0.11, () => go(peaBrains())),
    btn('Deer Season', 0.28, 0.85, 0.38, 0.11, () => go(huntSetup())),
    btn('Check Six', 0.72, 0.35, 0.38, 0.11, () => go(checkSix())),
    btn('Bullseye', 0.72, 0.475, 0.38, 0.11, () => go(bullseye())),
    btn('Aim camera', 0.72, 0.6, 0.38, 0.11, () => go(aimScene)),
    btn('Recalibrate', 0.72, 0.725, 0.38, 0.11, () => go(calScene)),
    btn('Small Game', 0.72, 0.85, 0.38, 0.11, () => go(smallSetup())),
  ],
  draw() {
    text('LASER GALLERY', W / 2, H * 0.13, H * 0.09, C.text, 'center', '800');
    text('Shoot a button, or use the remote', W / 2, H * 0.23, H * 0.032, C.dim);
    let status;
    if (!server.connected) status = 'Not connected to tomservo…';
    else if (!server.camera) status = 'Camera not running on tomservo';
    else if (!server.calibrated) status = 'Not calibrated yet: shots won\u2019t register';
    else if (viewChanged()) status = 'Screen size changed since calibration: recalibrate';
    else status = 'Camera ' + Math.round(server.fps) + ' fps' + (server.lagMs ? ' \u00b7 picture lag ' + server.lagMs + ' ms' : '');
    text(status, W / 2, H * 0.955, H * 0.028, viewChanged() || !server.camera || !server.calibrated ? C.warn : C.dim);
  },
};

// ---------------------------------------------------------------- bullseye
function bullseye() {
  const SHOTS = 10;
  const holes = []; // {u, v} in target radii from centre, + score
  let finished = false, popup = null;

  const geo = () => ({ cx: W / 2, cy: H * 0.54, R: Math.min(W, H) * 0.42 });
  const ringScore = (d) => (d >= 1 ? 0 : 10 - Math.floor(d * 10));
  function groupRings() {
    let best = 0;
    for (const a of holes) for (const b of holes) best = Math.max(best, Math.hypot(a.u - b.u, a.v - b.v));
    return best * 10; // in ring widths
  }

  return {
    buttons: () => (finished
      ? [btn('Again', 0.4, 0.8, 0.18, 0.1, () => go(bullseye())), btn('Menu', 0.6, 0.8, 0.18, 0.1, () => go(menuScene))]
      : []),
    shot(x, y) {
      if (finished) return;
      const g = geo(), u = (x - g.cx) / g.R, v = (y - g.cy) / g.R;
      const s = ringScore(Math.hypot(u, v));
      holes.push({ u, v, s });
      popup = { x, y, s, t: performance.now() };
      if (s >= 9) sfx.ding(); else sfx.hit();
      if (holes.length >= SHOTS) setTimeout(() => { finished = true; sfx.done(); }, 700);
    },
    draw(now) {
      const g = geo();
      for (let s = 1; s <= 10; s++) {
        const r = ((11 - s) / 10) * g.R, light = s <= 4;
        ctx.beginPath(); ctx.arc(g.cx, g.cy, r, 0, Math.PI * 2);
        ctx.fillStyle = light ? C.ringLight : C.ringDark; ctx.fill();
        ctx.lineWidth = 2; ctx.strokeStyle = light ? C.lineLight : C.lineDark; ctx.stroke();
        if (s <= 8) {
          const lx = g.cx + r - g.R * 0.05;
          text(String(s), lx, g.cy, g.R * 0.05, light ? '#334' : '#9fb6dc');
        }
      }
      ctx.beginPath(); ctx.arc(g.cx, g.cy, g.R * 0.05, 0, Math.PI * 2);
      ctx.lineWidth = 1.5; ctx.strokeStyle = C.lineDark; ctx.stroke();

      holes.forEach((h, i) => {
        const x = g.cx + h.u * g.R, y = g.cy + h.v * g.R, last = i === holes.length - 1;
        ctx.beginPath(); ctx.arc(x, y, g.R * 0.03, 0, Math.PI * 2);
        ctx.fillStyle = '#05080d'; ctx.fill();
        ctx.lineWidth = last ? 4 : 2; ctx.strokeStyle = last ? C.accent : '#cfd8e6'; ctx.stroke();
      });

      const total = holes.reduce((a, h) => a + h.s, 0);
      text('Shot ' + Math.min(holes.length + 1, SHOTS) + ' / ' + SHOTS, W * 0.04, H * 0.06, H * 0.04, C.text, 'left');
      text('Score ' + total, W * 0.96, H * 0.06, H * 0.04, C.text, 'right');

      if (popup && now - popup.t < 1000) {
        ctx.globalAlpha = 1 - (now - popup.t) / 1000;
        text(popup.s ? String(popup.s) : 'Miss', popup.x, popup.y - g.R * 0.1 - (now - popup.t) * 0.04, H * 0.06, C.accent, 'center', '800');
        ctx.globalAlpha = 1;
      }

      if (finished) {
        roundRect(W * 0.28, H * 0.22, W * 0.44, H * 0.66, 18);
        ctx.fillStyle = C.panel; ctx.fill();
        text(total + ' / ' + SHOTS * 10, W / 2, H * 0.36, H * 0.12, C.text, 'center', '800');
        const tens = holes.filter((h) => h.s === 10).length;
        text(tens + (tens === 1 ? ' bullseye' : ' bullseyes'), W / 2, H * 0.5, H * 0.04, C.accent);
        text('Group: ' + groupRings().toFixed(1) + ' rings across', W / 2, H * 0.58, H * 0.04, C.dim);
      }
    },
  };
}

// ---------------------------------------------------------------- input + loop
// arrow keys: the nearest button that way (the menu is a grid); none that way, then the next in the list
function nextFocus(list, i, [dx, dy]) {
  const a = list[i];
  if (!a) return 0;
  let best = -1, bestD = Infinity;
  list.forEach((b, j) => {
    const ex = (b.cx - a.cx) * W, ey = (b.cy - a.cy) * H, along = ex * dx + ey * dy;
    if (j === i || b.quiet || along <= 1) return;
    const d = along + 2 * Math.abs(ex * dy + ey * dx); // straight ahead beats diagonal
    if (d < bestD) { bestD = d; best = j; }
  });
  return best >= 0 ? best : (i + (dx + dy > 0 ? 1 : list.length - 1)) % list.length;
}
canvas.addEventListener('pointerdown', (e) => click(e.clientX, e.clientY));
if (MOUSE_SHOTS) { // testing: holding the mouse button down is a beam held on
  let held = null;
  canvas.addEventListener('pointerdown', (e) => { held = { x: e.clientX, y: e.clientY }; });
  canvas.addEventListener('pointermove', (e) => { if (held) { held.x = e.clientX; held.y = e.clientY; } });
  window.addEventListener('pointerup', () => { held = null; });
  setInterval(() => { if (held) beam(held.x, held.y, 0); }, 33);
}
window.addEventListener('keydown', (e) => {
  resumeAudio();
  const n = buttonsOf(scene).length;
  const dirs = { ArrowDown: [0, 1], ArrowUp: [0, -1], ArrowRight: [1, 0], ArrowLeft: [-1, 0] };
  if (dirs[e.key]) { if (n) focus = nextFocus(buttonsOf(scene), focus, dirs[e.key]); }
  else if (e.key === 'Enter' || e.key === ' ') {
    const b = buttonsOf(scene)[focus];
    if (b) { sfx.click(); b.action(); }
    else if (isGame(scene)) pause(performance.now());
  } else if ((e.key === 'c' || e.key === 'C') && scene !== startScene) go(calScene);
  else if (e.key === 'Escape' && scene !== startScene && scene !== menuScene) go(menuScene);
  else return;
  e.preventDefault();
});

// ---------------------------------------------------------------- display list
// Every frame, a list of what was drawn goes to the server, which renders the same picture itself
// to predict what the camera should see and counts only what's brighter than that as a shot
// (dlist.js, render.py, predict.py). (Every other frame wasn't enough: a game running at ~30 fps
// then sent 15 a second, and fast-moving hands landed where the server had no frame of them.)
const drawn = recordCanvas(ctx);
// Frame-rate check: every 8 s the page reports its frame times to the server ('draw_ms' is our
// drawing code, the CPU side; the rest of a frame is the TV's graphics). On the onn a full-screen
// photo drawn into the canvas every frame cost ~100 ms: backgrounds now go behind it (backdrop()).
const pageErrors = []; // (reported with the frame rate: the TV has no console to look at)
window.addEventListener('error', (e) => { if (pageErrors.length < 5) pageErrors.push(String(e.message) + ' @' + (e.filename || '').split('/').pop() + ':' + e.lineno); });
window.addEventListener('unhandledrejection', (e) => { if (pageErrors.length < 5) pageErrors.push('promise: ' + String(e.reason)); });
const fps = { t0: 0, gaps: [], draws: [], last: 0,
  tick(now) {
    if (this.last) this.gaps.push(now - this.last);
    this.last = now;
    if (!this.t0) this.t0 = now;
    if (now - this.t0 < 8000) return;
    const stats = (xs) => { const a = xs.sort((p, q) => p - q); return (f) => (a.length ? +a[Math.min(a.length - 1, Math.floor(a.length * f))].toFixed(1) : null); };
    const g = stats(this.gaps), d = stats(this.draws);
    if (this.gaps.length) send({ type: 'fps', scene: sceneName(), fps: +(this.gaps.length / ((now - this.t0) / 1000)).toFixed(1),
      median_ms: g(0.5), p90_ms: g(0.9), draw_ms: d(0.5), draw_p90_ms: d(0.9), canvas: [canvas.width, canvas.height],
      awake: { paused: awake.el.paused, t: +awake.el.currentTime.toFixed(1), ready: awake.el.readyState, err: awake.err },
      audio: audio ? { state: audio.state, t: +audio.currentTime.toFixed(1), music: !!synthwave, base: audio.baseLatency } : null,
      errors: pageErrors.splice(0) });
    this.t0 = now; this.gaps = []; this.draws = [];
  } };

// A game's full-screen background goes on its own layer behind the canvas (the TV composites it
// cheaply) instead of being painted into the canvas every frame. A scene calls backdrop() from its
// draw() each frame it wants one; dx, dy (screen px) and scale move it, e.g. for screen shake.
const backdropEl = document.getElementById('backdrop');
let backdropWant = null;
const backdropShown = { src: null, t: '' };
function backdrop(src, dx, dy, scale) { backdropWant = { src, dx: dx || 0, dy: dy || 0, s: scale || 1 }; }
function applyBackdrop() {
  const w = backdropWant;
  if (!w) {
    if (backdropShown.src) { backdropEl.style.display = 'none'; backdropShown.src = null; }
    return;
  }
  if (w.src !== backdropShown.src) { backdropEl.src = w.src; backdropEl.style.display = 'block'; backdropShown.src = w.src; }
  const t = `translate(${w.dx.toFixed(1)}px, ${w.dy.toFixed(1)}px) scale(${w.s})`;
  if (t !== backdropShown.t) { backdropEl.style.transform = t; backdropShown.t = t; }
}
// what's behind the canvas, as display-list ops (it isn't drawn on the canvas, so the recorder misses it)
function backdropOps() {
  const ops = [['r', 0, 0, canvas.width, canvas.height, C.bg, 1, null]], w = backdropWant;
  if (w) {
    const k = canvas.width / W, x0 = (W * (1 - w.s) / 2 + w.dx) * k, y0 = (H * (1 - w.s) / 2 + w.dy) * k;
    const x1 = x0 + W * w.s * k, y2 = y0 + H * w.s * k, src = w.src.startsWith(location.origin) ? w.src.slice(location.origin.length) : w.src;
    ops.push(['i', src, 1, [x0, y0, x1, y0, x0, y2].map((v) => Math.round(v * 10) / 10), null, null]);
  }
  return ops;
}
const sceneName = () => (scene === menuScene ? 'menu' : scene === calScene ? 'calibrate' : isGame(scene) ? 'game' : 'other');

function frame(now) {
  fps.tick(now);
  const record = server.feed && ws && ws.readyState === 1 && !scene.noDisplayList; // (a 3D game can't be described: classic detector)
  if (record) drawn.begin();
  backdropWant = null;
  ctx.clearRect(0, 0, W, H); // (the page's own background colour, or a backdrop, shows through)
  const d0 = performance.now();
  scene.draw(paused ? paused.at : now); // frozen time while paused
  fps.draws.push(performance.now() - d0);
  if (paused) {
    ctx.fillStyle = 'rgba(8, 20, 34, 0.6)'; ctx.fillRect(0, 0, W, H);
    text('Paused', W / 2, H * 0.28, H * 0.08, C.text, 'center', '800');
  }
  if (!(scene === calScene && calScene.bare())) {
    drawButtons(); drawFlashes(now); drawToast(now);
  } else if (calScene.phase === 'scene' || calScene.phase === 'shoot') drawButtons();
  applyBackdrop();
  if (record) send({ type: 'dl', t: now, w: canvas.width, h: canvas.height, ops: backdropOps().concat(drawn.end()) });
  requestAnimationFrame(frame);
}

resize();
connect();
go(startScene);
requestAnimationFrame(frame);
