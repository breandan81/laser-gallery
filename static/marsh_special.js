// Marsh Flight's special rounds, run by marsh.js through `host` (score, popups, background, and
// done(result, banner) when the round is over).
//
// emuRound: a boss. A big emu runs about the marsh, booming, and every few seconds charges at
//   you; if it gets all the way up close it kicks the screen (cracks it) and you lose a heart.
//   Three hearts. Body shots do 1, head shots 3; hits during a charge knock it back. Shells
//   reload by themselves. If the clock runs out it just runs off (no bonus, no harm).
// ghostRound: the ghosts of the ducks you've bagged drift about a dark marsh, fading in and out.
//   Hold the stream on one (a held beam, or each single shot gives a short burst) to drain it
//   and it's sucked into the trap. Hold too long and the pack overheats. A ghost that swoops
//   right up to you slimes the screen if you don't zap it first.
'use strict';

const EMU = { hearts: 3, shells: 5, reload: 0.55, time: 50, hp: 24 };
const GHOST = { time: 60, onScreen: 3, drain: 1.0, burst: 0.36, heatUp: 0.3, coolDown: 0.45, cool: 2.2 };

// ---------------------------------------------------------------- the emu
function emuRound(host) {
  const level = Math.floor(host.round / 8);                    // 0 for round 4, 1 for 12, ...
  const maxHp = EMU.hp + 8 * level;
  const fieldY = () => MARSH.field * H;
  const e = { x: Math.random() < 0.5 ? -0.15 : 1.15, z: 0.1, vx: 0, dir: 1, hp: maxHp, state: 'enter',
    t: 0, stateT: 0, legPh: 0, flash: 0, hop: 0, chargeAt: 4 + Math.random() * 2, boomAt: 1.5,
    turnAt: 1.5, zAim: 0.1, hist: [] };
  e.vx = e.x < 0 ? 0.35 : -0.35; e.dir = Math.sign(e.vx);
  let hearts = EMU.hearts, shells = EMU.shells, reloadT = 0, t = 0, over = 0, cracks = [], shake = 0;
  const speed = 0.26 * (1 + 0.15 * level);
  sfx.emuBoom();

  function setState(s) { e.state = s; e.stateT = 0; }

  // where the emu's parts are on screen, for drawing and for hit tests
  function geom(p) {
    const s = H * (0.2 + 0.62 * Math.pow(p.z, 1.4));             // height, feet to crown
    const fx = p.x * W, fy = fieldY() + (0.04 + 0.3 * p.z) * H - (p.hop || 0) * s * 0.25;
    const d = p.dir || 1;
    return { s, fx, fy, d, body: { x: fx, y: fy - 0.6 * s, rx: 0.3 * s, ry: 0.17 * s },
      neck0: { x: fx + d * 0.2 * s, y: fy - 0.68 * s }, head: { x: fx + d * 0.3 * s, y: fy - 0.97 * s, r: 0.07 * s } };
  }

  function update(dt, now) {
    t += dt; e.t += dt; e.stateT += dt;
    e.flash = Math.max(0, e.flash - dt); e.hop = Math.max(0, e.hop - dt * 3); shake = Math.max(0, shake - dt);
    if (shells < EMU.shells) { reloadT += dt; if (reloadT > EMU.reload) { reloadT = 0; shells += 1; } }
    if (e.t > e.boomAt && e.state !== 'down') { sfx.emuBoom(); e.boomAt = e.t + 3 + Math.random() * 3; }
    const run = (k) => { e.legPh += dt * (8 + 10 * Math.abs(e.vx) / speed) * k; };
    if (e.state === 'enter') {
      e.x += e.vx * dt; run(1);
      if (e.x > 0.15 && e.x < 0.85) { setState('run'); e.vx = e.dir * speed; }
    } else if (e.state === 'run') {
      if (e.t > e.turnAt) {                                     // change direction / pace now and then
        e.vx = (Math.random() < 0.5 ? -1 : 1) * speed * (0.6 + Math.random() * 0.9);
        e.zAim = Math.random() * 0.25; e.turnAt = e.t + 0.8 + Math.random() * 1.7;
      }
      if (e.x < 0.12) e.vx = Math.abs(e.vx);
      if (e.x > 0.88) e.vx = -Math.abs(e.vx);
      e.x += e.vx * dt; e.z += (e.zAim - e.z) * Math.min(1, dt * 1.5); run(1);
      if (e.t > e.chargeAt && t < EMU.time) { setState('charge'); sfx.emuCharge(); }
    } else if (e.state === 'charge') {                         // zigzagging straight at you
      e.z += dt / Math.max(1.6, 2.8 - 0.3 * level);
      e.vx = Math.sin(e.stateT * 3.2) * speed * 1.1;
      e.x = Math.min(0.8, Math.max(0.2, e.x + e.vx * dt)); run(1.6);
      if (e.z >= 1) { e.z = 1; setState('kick'); }
    } else if (e.state === 'kick') {
      if (e.stateT > 0.25 && !e.kicked) {
        e.kicked = true; hearts -= 1; shake = 0.5; sfx.emuKick();
        cracks.push(crack(W * (0.35 + Math.random() * 0.3), H * (0.3 + Math.random() * 0.3)));
      }
      if (e.stateT > 0.9) { e.kicked = false; setState(hearts > 0 ? 'retreat' : 'won'); }
    } else if (e.state === 'retreat') {
      e.z -= dt * 0.7; e.dir = Math.sign(e.vx) || 1; run(1.4);
      if (e.z <= 0.15) { setState('run'); e.chargeAt = e.t + 3.5 + Math.random() * 3; }
    } else if (e.state === 'flee') {
      e.vx = e.dir * speed * 2.2; e.x += e.vx * dt; e.z = Math.max(0, e.z - dt * 0.3); run(2);
    } else if (e.state === 'won') {
      e.z = Math.max(0.2, e.z - dt * 0.6); e.legPh += dt * 4;                // struts off, pleased
    }
    if (e.state !== 'charge' && e.state !== 'kick' && e.vx) e.dir = Math.sign(e.vx);
    if (t > EMU.time && (e.state === 'run' || e.state === 'retreat')) { setState('flee'); sfx.emuBoom(); }
    e.hist.push({ t: now, x: e.x, z: e.z, dir: e.dir, hop: e.hop, live: ['enter', 'run', 'charge', 'retreat', 'flee'].includes(e.state) });
    if (e.hist.length > 90) e.hist.shift();
    // how it ends
    if (!over && e.state === 'down' && e.stateT > 2.2) { over = 1; host.done('won', 'Emu down! +' + (10000 + 5000 * level)); }
    if (!over && e.state === 'flee' && (e.x < -0.2 || e.x > 1.2)) { over = 1; host.done('fled', 'The emu got away!'); }
    if (!over && e.state === 'won' && e.stateT > 1.8) { over = 1; host.done('lost'); }
  }

  function crack(x, y) { // a star of jagged lines from where the foot hit
    const lines = [];
    for (let i = 0; i < 9; i++) {
      let a = (i / 9) * Math.PI * 2 + Math.random() * 0.4, px = x, py = y;
      const pts = [[px, py]], len = H * (0.12 + Math.random() * 0.25);
      for (let k = 0; k < 5; k++) { a += (Math.random() - 0.5) * 0.6; px += Math.cos(a) * len / 5; py += Math.sin(a) * len / 5; pts.push([px, py]); }
      lines.push(pts);
    }
    return lines;
  }

  function at(time) {
    for (let i = e.hist.length - 1; i >= 0; i--) if (e.hist[i].t <= time) return e.hist[i];
    return e.hist[0];
  }

  function shot(x, y, lagMs) {
    if (e.state === 'down' || e.state === 'won' || over) { sfx.bang(); return; }
    if (shells === 0) { sfx.empty(); return; }
    shells -= 1; reloadT = 0; sfx.bang();
    const p = at(performance.now() - lagMs);
    if (!p || !p.live) return;
    const g = geom(p);
    const hd = Math.hypot(x - g.head.x, y - g.head.y) <= g.head.r * 1.5;
    const bx = (x - g.body.x) / (g.body.rx * 1.15), by = (y - g.body.y) / (g.body.ry * 1.3);
    const neck = distSeg(x, y, g.neck0.x, g.neck0.y, g.head.x, g.head.y) < g.s * 0.07;
    if (!hd && !neck && bx * bx + by * by > 1) return;
    const dmg = hd ? 3 : 1;
    e.hp -= dmg; e.flash = 0.12; e.hop = hd ? 1 : 0.4;
    host.addScore(hd ? 300 : 100);
    host.popup(x, y, hd ? 'HEAD! 300' : '100');
    if (e.state === 'charge') e.z = Math.max(0.1, e.z - (hd ? 0.18 : 0.08));
    if (e.hp <= 0) {
      e.hp = 0; setState('down'); sfx.emuDown();
      host.addScore(10000 + 5000 * level);
    } else sfx.emuHurt();
  }

  // ---- drawing (by hand: a shaggy brown body, long blue-grey neck, backward-bending legs)
  function drawEmu() {
    const g = geom(e), s = g.s, d = g.d;
    ctx.save();
    if (e.state === 'down') {                                   // keels over, legs up
      const k = Math.min(1, e.stateT * 3);
      ctx.translate(g.fx, g.fy - 0.1 * s); ctx.rotate(-d * k * Math.PI / 2); ctx.translate(-g.fx, -(g.fy - 0.1 * s));
    }
    // legs
    ctx.strokeStyle = '#6d6a5c'; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (let i = 0; i < 2; i++) {
      const ph = e.legPh + i * Math.PI;
      const moving = e.state !== 'down' && e.state !== 'kick';
      const kickLeg = e.state === 'kick' && i === 0;
      const hx = g.fx, hy = g.fy - 0.5 * s;
      let footX = g.fx + (moving ? Math.sin(ph) * 0.18 * s * d : 0), footY = g.fy - (moving ? Math.max(0, Math.cos(ph)) * 0.08 * s : 0);
      if (kickLeg) { footX = g.fx + d * 0.1 * s; footY = g.fy - 0.25 * s; }  // the kicking foot comes up at you
      const kx = (hx + footX) / 2 - d * 0.09 * s, ky = (hy + footY) / 2;
      ctx.lineWidth = Math.max(2, 0.035 * s);
      ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(kx, ky); ctx.lineTo(footX, footY); ctx.stroke();
      ctx.lineWidth = Math.max(1.5, 0.018 * s);                  // three toes
      for (const a of [-0.35, 0, 0.35]) {
        ctx.beginPath(); ctx.moveTo(footX, footY);
        ctx.lineTo(footX + d * Math.cos(a) * 0.07 * s, footY + Math.sin(a) * 0.03 * s); ctx.stroke();
      }
    }
    // neck: a thick curve up to the head
    const hb = e.state === 'down' ? 0 : Math.sin(e.legPh * 0.5) * 0.015 * s;
    ctx.strokeStyle = '#5f7486'; ctx.lineWidth = 0.07 * s;
    ctx.beginPath(); ctx.moveTo(g.neck0.x, g.neck0.y);
    ctx.quadraticCurveTo(g.fx + d * 0.34 * s, g.fy - 0.8 * s, g.head.x, g.head.y + hb); ctx.stroke();
    ctx.strokeStyle = '#3b3027'; ctx.lineWidth = 0.025 * s;      // dark stripe down the back of the neck
    ctx.beginPath(); ctx.moveTo(g.neck0.x - d * 0.03 * s, g.neck0.y);
    ctx.quadraticCurveTo(g.fx + d * 0.3 * s, g.fy - 0.82 * s, g.head.x - d * 0.03 * s, g.head.y + hb); ctx.stroke();
    // body: shaggy
    const b = g.body;
    ctx.fillStyle = e.flash > 0 ? '#c9a888' : '#4a3626';
    ctx.beginPath(); ctx.ellipse(b.x, b.y, b.rx, b.ry, d * -0.12, 0, Math.PI * 2); ctx.fill();
    ctx.lineWidth = Math.max(1, 0.01 * s);                      // shaggy drooping feathers, in rows
    for (let row = 0; row < 3; row++) for (let i = 0; i < 9; i++) {
      const u = (i + (row % 2) * 0.5) / 9 - 0.5, sx = b.x + u * b.rx * 1.75, sy = b.y - b.ry * (0.75 - row * 0.45) + u * u * b.ry * 0.9;
      const len = b.ry * (0.55 + 0.25 * ((i * 7 + row * 3) % 4) / 3);
      ctx.strokeStyle = e.flash > 0 ? '#ecd6bc' : (i + row) % 3 ? '#2e2118' : '#7a5e44';
      ctx.beginPath(); ctx.moveTo(sx, sy); ctx.quadraticCurveTo(sx - d * 0.02 * s, sy + len * 0.6, sx - d * 0.05 * s, sy + len); ctx.stroke();
    }
    // head: beak, eye
    const hx = g.head.x, hy = g.head.y + hb, r = g.head.r;
    ctx.fillStyle = '#5f7486';
    ctx.beginPath(); ctx.arc(hx, hy, r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#2b2b2b';
    ctx.beginPath(); ctx.moveTo(hx + d * r * 0.6, hy - r * 0.35); ctx.lineTo(hx + d * r * 2.0, hy + r * 0.1);
    ctx.lineTo(hx + d * r * 0.6, hy + r * 0.45); ctx.fill();
    if (e.state === 'down') {                                   // X eyes
      ctx.strokeStyle = '#111'; ctx.lineWidth = Math.max(1.5, r * 0.18);
      const ex = hx + d * r * 0.2, ey = hy - r * 0.2, q = r * 0.3;
      ctx.beginPath(); ctx.moveTo(ex - q, ey - q); ctx.lineTo(ex + q, ey + q); ctx.moveTo(ex + q, ey - q); ctx.lineTo(ex - q, ey + q); ctx.stroke();
    } else {
      ctx.fillStyle = e.state === 'charge' || e.state === 'kick' ? '#ff3b1f' : '#e8902a';
      ctx.beginPath(); ctx.arc(hx + d * r * 0.2, hy - r * 0.2, r * 0.32, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#111';
      ctx.beginPath(); ctx.arc(hx + d * r * 0.28, hy - r * 0.2, r * 0.14, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  function draw(now) {
    ctx.save();
    if (shake > 0) ctx.translate((Math.random() - 0.5) * W * 0.02 * shake, (Math.random() - 0.5) * H * 0.02 * shake);
    host.drawBackground(false);
    drawEmu();
    ctx.restore();
    ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 2;  // cracks in the screen
    for (const c of cracks) for (const pts of c) {
      ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]); for (const [px, py] of pts.slice(1)) ctx.lineTo(px, py); ctx.stroke();
    }
  }

  function hud(score) {
    const y = H * 0.94, s = H * 0.03;
    ctx.fillStyle = 'rgba(8, 20, 34, 0.72)';
    roundRect(W * 0.02, H * 0.895, W * 0.96, H * 0.09, 12); ctx.fill();
    text('R' + host.round, W * 0.05, y, s * 1.3, C.text, 'left', '800');
    for (let i = 0; i < EMU.shells; i++) {
      ctx.fillStyle = i < shells ? '#e8c35a' : 'rgba(255,255,255,0.15)';
      roundRect(W * 0.1 + i * s * 1.1, y - s * 0.8, s * 0.6, s * 1.6, 3); ctx.fill();
    }
    for (let i = 0; i < EMU.hearts; i++) text('♥', W * 0.3 + i * s * 1.8, y, s * 1.6, i < hearts ? '#ff4d5e' : 'rgba(255,255,255,0.18)', 'center', '800');
    text(Math.max(0, Math.ceil(EMU.time - t)) + 's', W * 0.5, y, s * 1.2, C.dim, 'center', '800');
    text(String(score).padStart(6, '0'), W * 0.955, y, s * 1.3, C.text, 'right', '800');
    // the emu's health along the top
    const bw = W * 0.3, bx = W * 0.04, by = H * 0.04;                 // (clear of the Pause button)
    ctx.fillStyle = 'rgba(8, 20, 34, 0.72)'; roundRect(bx - 6, by - 6, bw + 12, H * 0.045 + 12, 10); ctx.fill();
    ctx.fillStyle = '#7b2b2b'; ctx.fillRect(bx, by, bw, H * 0.045);
    ctx.fillStyle = '#ff5a3c'; ctx.fillRect(bx, by, bw * e.hp / maxHp, H * 0.045);
    text('EMU', bx + bw / 2, by + H * 0.024, H * 0.032, '#fff', 'center', '800');
  }

  return { update, shot, beam() {}, draw, hud, exit() {},
    debug: () => { const g = geom(e); return { kind: 'emu', state: e.state, hp: e.hp, maxHp, hearts, shells, t,
      head: { x: g.head.x, y: g.head.y }, body: { x: g.body.x, y: g.body.y } }; } };
}

function distSeg(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy;
  const k = l ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l)) : 0;
  return Math.hypot(px - ax - k * dx, py - ay - k * dy);
}

// ---------------------------------------------------------------- the duck ghosts
function ghostRound(host) {
  const total = Math.max(6, Math.min(16, host.bagged));
  const fieldU = () => (MARSH.field * H) / W, topU = () => (0.08 * H) / W;
  const trap = () => ({ x: 0.5, y: (0.86 * H) / W });            // the trap sits on the marsh, front and centre
  let queue = total, trapped = 0, t = 0, over = 0, heat = 0, overheat = 0;
  let stream = null, streamUntil = 0, hum = null, slime = [];
  const ghosts = [];
  const tints = new Map();
  host.popup(W / 2, H * 0.3, total < host.bagged ? 'The ghosts of ' + host.bagged + ' ducks!' : 'The ghosts of the ducks you bagged!');
  stopAmbience(); startSpooky(); sfx.ghostWail();

  function spawn() {
    queue -= 1;
    const a = Math.random() * Math.PI * 2, sp = 0.07 + Math.random() * 0.04;
    ghosts.push({ x: 0.1 + Math.random() * 0.8, y: fieldU() + 0.02, vx: Math.cos(a) * sp, vy: -Math.abs(Math.sin(a)) * sp - 0.05,
      sp, hp: 1, ph: Math.random() * 6, state: 'rise', stateT: 0, t: 0, turnAt: 1 + Math.random(), swoopAt: 6 + Math.random() * 8,
      size: 1, caught: 0 });
  }

  const vis = (g) => (g.state === 'swoop' || g.caught > 0 ? 1 : 0.55 + 0.45 * Math.sin(g.ph)); // fades in and out
  const solid = (g) => vis(g) > 0.35;

  function update(dt, now) {
    t += dt;
    if (!over && ghosts.filter((g) => g.state !== 'trapped').length < GHOST.onScreen && queue > 0 && t < GHOST.time - 5) spawn();
    // the stream
    const on = stream && now < streamUntil && !overheat;
    if (on) { heat += GHOST.heatUp * dt; if (!hum) hum = sfx.ghostStream(); }
    else { heat = Math.max(0, heat - GHOST.coolDown * dt); if (hum) { hum.stop(); hum = null; } }
    if (heat >= 1 && !overheat) { overheat = GHOST.cool; heat = 1; sfx.ghostOverheat(); }
    if (overheat) { overheat = Math.max(0, overheat - dt); if (!overheat) heat = 0.4; }
    let target = null;
    if (on) target = pick(stream.x / W, stream.y / W);
    for (const g of ghosts) {
      g.t += dt; g.stateT += dt; g.ph += dt * (g.state === 'float' ? 1.3 : 0);
      g.caught = Math.max(0, g.caught - dt);
      if (g === target) { g.caught = 0.15; g.hp -= GHOST.drain * dt; }
      if (g.state === 'rise') { g.y += g.vy * dt * 2; if (g.y < fieldU() - 0.12) { g.state = 'float'; g.stateT = 0; } }
      else if (g.state === 'float' || g.state === 'swoop') {
        const slow = g.caught > 0 ? 0.25 : 1;
        if (g.t > g.turnAt) {
          const a = Math.random() * Math.PI * 2; g.vx = Math.cos(a) * g.sp; g.vy = Math.sin(a) * g.sp * 0.7;
          g.turnAt = g.t + 1 + Math.random() * 1.5;
        }
        g.x += g.vx * dt * slow + Math.sin(g.t * 2 + g.ph) * 0.01 * dt; g.y += g.vy * dt * slow;
        if (g.x < 0.06) g.vx = Math.abs(g.vx); if (g.x > 0.94) g.vx = -Math.abs(g.vx);
        if (g.y < topU()) g.vy = Math.abs(g.vy); if (g.y > fieldU() - 0.05) g.vy = -Math.abs(g.vy);
        if (g.state === 'float' && g.t > g.swoopAt && g.caught === 0) { g.state = 'swoop'; g.stateT = 0; sfx.ghostWail(); }
        if (g.state === 'swoop') {
          g.size = 1 + g.stateT * 1.6;
          if (g.caught > 0) { g.state = 'float'; g.size = 1; g.swoopAt = g.t + 5 + Math.random() * 6; }   // zapped away
          else if (g.stateT > 1.8) {                             // splat!
            sfx.ghostSlime();
            for (let i = 0; i < 7; i++) slime.push({ x: (g.x + (Math.random() - 0.5) * 0.25) * W, y: g.y * W + (Math.random() - 0.5) * H * 0.3,
              r: H * (0.05 + Math.random() * 0.1), t: now });
            g.state = 'float'; g.size = 1; g.swoopAt = g.t + 6 + Math.random() * 6;
          }
        }
        if (g.hp <= 0) { g.state = 'suck'; g.stateT = 0; g.sx = g.x; g.sy = g.y; sfx.ghostTrap(); }
      } else if (g.state === 'suck') {                          // pulled down into the trap
        const k = Math.min(1, g.stateT / 0.7), tp = trap();
        g.x = g.sx + (tp.x - g.sx) * k * k; g.y = g.sy + (tp.y - g.sy) * k * k; g.size = 1 - 0.85 * k;
        if (k >= 1) {
          g.state = 'trapped'; trapped += 1; host.addScore(1000 + 100 * host.round);
          host.popup(tp.x * W, tp.y * W - H * 0.08, String(1000 + 100 * host.round));
        }
      }
      if (g.caught === 0 && g.hp < 1 && g.state === 'float') g.hp = Math.min(1, g.hp + 0.15 * dt); // let go: it recovers
    }
    for (let i = ghosts.length - 1; i >= 0; i--) if (ghosts[i].state === 'trapped') ghosts.splice(i, 1);
    for (let i = slime.length - 1; i >= 0; i--) if (now - slime[i].t > 3500) slime.splice(i, 1);
    if (!over && trapped === total) { over = 1; host.addScore(5000); finish('All ' + total + ' ghosts trapped! +5000'); }
    else if (!over && t > GHOST.time) {
      over = 1; const n = total - trapped; ghosts.forEach((g) => { g.state = 'gone'; });
      finish(trapped + ' trapped, ' + n + ' got away');
    }
  }

  function finish(msg) { if (hum) { hum.stop(); hum = null; } stopSpooky(); startAmbience(); sfx.roundClear(); host.done('won', msg); }

  // the ghost under the stream (generous: a swooping ghost is bigger)
  function pick(x, y) {
    let best = null, bd = Infinity;
    for (const g of ghosts) {
      if ((g.state !== 'float' && g.state !== 'swoop') || !solid(g)) continue;
      const r = MARSH.duckW * 0.75 * g.size, d = Math.hypot(x - g.x, (y - g.y) * 1.2);
      if (d < r && d < bd) { bd = d; best = g; }
    }
    return best;
  }

  function beam(x, y) { stream = { x, y }; streamUntil = performance.now() + 130; }
  function shot(x, y) {
    // one flash = a short burst of stream, and a chunk off whatever it hits
    if (overheat) { sfx.empty(); return; }
    stream = { x, y }; streamUntil = Math.max(streamUntil, performance.now() + 260);
    const g = pick(x / W, y / W);
    if (g) { g.hp -= GHOST.burst; g.caught = 0.3; }
    sfx.ghostZap();
  }

  function tinted(im) { // a duck sprite washed pale green: the ghost
    let c = tints.get(im);
    if (!c) {
      c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight;
      const g = c.getContext('2d');
      g.drawImage(im, 0, 0);
      g.globalCompositeOperation = 'source-atop'; g.fillStyle = 'rgba(200, 255, 230, 0.78)'; g.fillRect(0, 0, c.width, c.height);
      tints.set(im, c);
    }
    return c;
  }

  function drawGhost(g, now) {
    const w = MARSH.duckW * W * g.size, x = g.x * W, y = g.y * W, dir = g.vx < 0 ? -1 : 1;
    const shakeX = g.caught > 0 ? (Math.random() - 0.5) * w * 0.12 : 0;
    const frames = host.art.fly, im = frames.length ? frames[Math.floor(now / 140) % frames.length] : null;
    const a = g.state === 'suck' ? 1 : vis(g) * 0.85;
    ctx.save();
    for (let k = 2; k >= 0; k--) {                               // a wispy trail behind it, then the ghost
      ctx.globalAlpha = a * (k ? 0.18 / k : 1);
      const tx = x + shakeX - dir * k * w * 0.18, ty = y + k * w * 0.06;
      ctx.save(); ctx.translate(tx, ty); ctx.scale(dir, 1);
      if (host.ready(im)) { const h = (w * im.naturalHeight) / im.naturalWidth; ctx.drawImage(tinted(im), -w / 2, -h / 2, w, h); }
      else { ctx.fillStyle = '#d8fff0'; ctx.beginPath(); ctx.ellipse(0, 0, w * 0.35, w * 0.2, 0, 0, Math.PI * 2); ctx.fill(); }
      ctx.restore();
    }
    ctx.globalAlpha = a;                                         // glowing eye
    ctx.fillStyle = g.state === 'swoop' ? '#ff4040' : '#7dffb2';
    ctx.beginPath(); ctx.arc(x + shakeX + dir * w * 0.3, y - w * 0.11, Math.max(2, w * 0.035), 0, Math.PI * 2); ctx.fill();
    if (g.hp < 1 && g.state !== 'suck') {                        // how much is left in it
      ctx.globalAlpha = 1; ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(x - w * 0.4, y - w * 0.45, w * 0.8, 5);
      ctx.fillStyle = '#7dffb2'; ctx.fillRect(x - w * 0.4, y - w * 0.45, w * 0.8 * Math.max(0, g.hp), 5);
    }
    ctx.restore();
  }

  function drawStream(now) {
    if (!stream || now > streamUntil || overheat) return;
    const x0 = W * 0.5, y0 = H * 1.02, x1 = stream.x, y1 = stream.y, n = 14;
    const nx = -(y1 - y0), ny = x1 - x0, l = Math.hypot(nx, ny) || 1;
    for (const [color, lw, amp] of [['rgba(255,120,40,0.35)', 16, 0.03], ['#ffcf5a', 5, 0.022], ['#9fd8ff', 3, 0.03], ['#ffffff', 2, 0.012]]) {
      ctx.strokeStyle = color; ctx.lineWidth = lw; ctx.lineJoin = 'round';
      ctx.beginPath(); ctx.moveTo(x0, y0);
      for (let i = 1; i <= n; i++) {
        const k = i / n, j = i === n ? 0 : (Math.random() - 0.5) * H * amp * 2 * Math.sin(k * Math.PI);
        ctx.lineTo(x0 + (x1 - x0) * k + (nx / l) * j, y0 + (y1 - y0) * k + (ny / l) * j);
      }
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(255,240,200,0.8)'; ctx.beginPath(); ctx.arc(x1, y1, 8 + Math.random() * 6, 0, Math.PI * 2); ctx.fill();
  }

  function drawTrap(now) {
    const tp = trap(), x = tp.x * W, y = tp.y * W, w = W * 0.08, open = ghosts.some((g) => g.state === 'suck');
    ctx.fillStyle = '#2b2f36'; roundRect(x - w / 2, y - w * 0.18, w, w * 0.36, 6); ctx.fill();
    ctx.fillStyle = '#e8c35a'; ctx.fillRect(x - w / 2, y - w * 0.02, w, w * 0.05);
    ctx.fillStyle = open ? '#fff6c0' : (Math.floor(now / 400) % 2 ? '#ff4d4d' : '#6b1d1d');
    ctx.beginPath(); ctx.arc(x + w * 0.38, y + w * 0.08, w * 0.04, 0, Math.PI * 2); ctx.fill();
    if (open) {                                                  // a cone of light up out of it
      ctx.fillStyle = 'rgba(255, 246, 200, 0.25)';
      ctx.beginPath(); ctx.moveTo(x - w / 2, y - w * 0.18); ctx.lineTo(x + w / 2, y - w * 0.18);
      ctx.lineTo(x + w * 1.6, y - H * 0.5); ctx.lineTo(x - w * 1.6, y - H * 0.5); ctx.fill();
    }
  }

  function draw(now) {
    host.drawBackground(false);
    ctx.fillStyle = 'rgba(12, 10, 40, 0.62)'; ctx.fillRect(0, 0, W, H);   // night
    drawTrap(now);
    ghosts.forEach((g) => drawGhost(g, now));
    drawStream(now);
    for (const s of slime) {                                     // slimed: green blobs, dripping and fading
      const age = (now - s.t) / 3500;
      ctx.globalAlpha = 0.85 * (1 - age);
      ctx.fillStyle = '#7cdc3a';
      ctx.beginPath(); ctx.arc(s.x, s.y + age * H * 0.08, s.r, 0, Math.PI * 2); ctx.fill();
      ctx.fillRect(s.x - s.r * 0.2, s.y, s.r * 0.4, s.r * (1 + age * 3));
      ctx.globalAlpha = 1;
    }
  }

  function hud(score) {
    const y = H * 0.94, s = H * 0.03;
    ctx.fillStyle = 'rgba(8, 20, 34, 0.72)';
    roundRect(W * 0.02, H * 0.895, W * 0.96, H * 0.09, 12); ctx.fill();
    text('R' + host.round, W * 0.05, y, s * 1.3, C.text, 'left', '800');
    const hx = W * 0.1, hw = W * 0.16;                           // the pack's heat
    ctx.fillStyle = 'rgba(255,255,255,0.15)'; ctx.fillRect(hx, y - s * 0.5, hw, s);
    ctx.fillStyle = overheat ? (Math.floor(performance.now() / 200) % 2 ? '#ff3030' : '#802020') : heat > 0.75 ? '#ff8a2a' : '#7dffb2';
    ctx.fillRect(hx, y - s * 0.5, hw * heat, s);
    text(overheat ? 'TOO HOT!' : 'heat', hx + hw + s * 0.5, y, s, overheat ? '#ff6060' : C.dim, 'left', '800');
    text('trapped ' + trapped + ' / ' + total, W * 0.48, y, s * 1.1, '#7dffb2', 'center', '800');
    text(Math.max(0, Math.ceil(GHOST.time - t)) + 's', W * 0.68, y, s * 1.2, C.dim, 'center', '800');
    text(String(score).padStart(6, '0'), W * 0.955, y, s * 1.3, C.text, 'right', '800');
  }

  function exit() { if (hum) { hum.stop(); hum = null; } stopSpooky(); }

  return { update, shot, beam, draw, hud, exit,
    debug: () => ({ kind: 'ghost', total, trapped, queue, heat, overheat, t,
      ghosts: ghosts.map((g) => ({ x: g.x * W, y: g.y * W, state: g.state, hp: g.hp, solid: solid(g) })) }) };
}
