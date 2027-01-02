// Deer Season's model: anatomy, ballistics, and what a bullet does. No drawing and no page here, so
// tests/hunt_model_test.cjs can run it on its own.
//
// The organs are ellipsoids (and the bones thick lines) in one 3D body, in inches: x forward,
// y up, z to the animal's left; the origin is the middle of the chest, above the front legs. Each
// sprite has a rig saying where that origin is in the picture, its scale, and which way the body
// is turned (yaw), so the same organs land in the right place in every pose. A bullet is walked
// straight into the picture through that body in quarter-inch steps until it exits or runs out of
// penetration. That's what makes angles matter: a shot that's perfect broadside can be a one-lung
// or gut shot on a quartering animal. Heads and necks move, so those are placed per sprite.
// It's a training aid with rounded numbers for average animals, not a promise about a real one.
'use strict';

const HUNT_RIFLES = {
  // factory-load downrange velocities (fps at 0, 100, 200, 300 yd); pen: inches of muscle an
  // ordinary soft point gets through; zero in yards
  '3030': { name: '.30-30 Win', load: '150 gr soft point', grains: 150, v: [2390, 1973, 1605, 1303], pen: 18, zero: 100, sight: 1.5 },
  '270': { name: '.270 Win', load: '130 gr soft point', grains: 130, v: [3060, 2776, 2510, 2259], pen: 20, zero: 200, sight: 1.5 },
};

// flat-fire trajectory from the velocity table: [{yd, v, t, path}] every yard, path = inches above
// (+) or below (-) the line of sight
function huntTrajectory(rifle) {
  if (rifle._table) return rifle._table;
  const vAt = (yd) => { const i = Math.min(rifle.v.length - 2, Math.floor(yd / 100)); return rifle.v[i] + (rifle.v[i + 1] - rifle.v[i]) * (yd / 100 - i); };
  const rows = [];
  let t = 0, slope = 0, fall = 0; // slope: vertical/horizontal velocity; gravity bends it by g dt / v
  for (let yd = 0; yd <= 300; yd++) {
    rows.push({ yd, v: vAt(yd), t, fall: fall * 12 });
    for (let k = 0; k < 10; k++) { const v = vAt(yd + k / 10), dt = 0.3 / v; slope -= 32.17 * dt / v; fall += slope * 0.3; t += dt; }
  }
  const z = rows[rifle.zero], up = (rifle.sight - z.fall) / rifle.zero; // inches of rise per yard that zeroes it
  for (const r of rows) { r.path = r.fall - rifle.sight + up * r.yd; r.energy = rifle.grains * r.v * r.v / 450437; }
  rifle._table = rows;
  return rows;
}
const huntAt = (rifle, yd) => huntTrajectory(rifle)[Math.max(0, Math.min(300, Math.round(yd)))];

// c: centre, r: half-sizes
const HUNT_BODY = {
  deer: {
    name: 'Buck', shoulder: 38, shield: 0,
    hull: [{ c: [-1, 0, 0], r: [10.5, 9, 6.6] }, { c: [-16, -0.5, 0], r: [13, 8.7, 7.2] }, { c: [-27, 1, 0], r: [8.5, 8.5, 6.2] }],
    organs: {
      heart: [{ c: [0, -4.2, 0.4], r: [2.7, 2.9, 2.2] }],
      vessels: [{ c: [0, -0.6, 0], r: [2.2, 1.6, 1.5] }],
      lungL: [{ c: [-4, 0.3, 3], r: [7.5, 5.5, 2.8] }],
      lungR: [{ c: [-4, 0.3, -3], r: [7.5, 5.5, 2.8] }],
      liver: [{ c: [-11.6, -1.5, -1.5], r: [2.3, 4.2, 4.2] }],
      gut: [{ c: [-19.5, -1.5, 0.5], r: [6.5, 6, 5.6] }],
    },
    spine: [[7, 1.5, 0], [3, 3.8, 0], [-5, 5.4, 0], [-20, 6, 0], [-31, 5.2, 0]], lumbar: -15,
    // near and far alike (mirrored in z)
    bones: [[[4.9, -4.5, 5], [0.5, 6, 4.4]], [[4.9, -4.5, 5], [-0.5, -7, 4.6]], [[-31, 3, 3], [-25, -5, 4.6]]],
    aim: [-2, -2.2, 0], neckR: 5.5, headR: 3.4,
  },
  hog: {
    name: 'Boar', shoulder: 33, shield: 2.5, // a boar's gristle shield over each shoulder
    hull: [{ c: [0, 0, 0], r: [11, 10.4, 8] }, { c: [-14, -0.5, 0], r: [13, 9.6, 8.3] }, { c: [-22, 0, 0], r: [8, 9, 7] }],
    organs: { // everything sits lower and further forward than in a deer: between the front legs
      heart: [{ c: [1.5, -5, 0.4], r: [2.6, 2.9, 2.2] }],
      vessels: [{ c: [1.2, -1.6, 0], r: [2.1, 1.5, 1.5] }],
      lungL: [{ c: [-1.5, -1.3, 3.2], r: [6.5, 5.2, 2.9] }],
      lungR: [{ c: [-1.5, -1.3, -3.2], r: [6.5, 5.2, 2.9] }],
      liver: [{ c: [-8.8, -2.5, -1.5], r: [2.2, 4.4, 4.6] }],
      gut: [{ c: [-16.6, -2, 0.5], r: [6.4, 6.2, 6] }],
    },
    spine: [[5, 3, 0], [1, 4.4, 0], [-10, 6, 0], [-22, 5, 0]], lumbar: -12,
    bones: [[[5.5, -4.3, 6], [0.4, 6.5, 5]], [[5.5, -4.3, 6], [1.5, -8.4, 5.4]], [[-25, 2, 3.4], [-19, -6, 5.4]]],
    aim: [0, -3, 0], neckR: 6, headR: 4.2,
  },
};

// Sprite pixels (static/art/hunt/*.png). yaw in degrees: 0 = side on, facing right; + = turned away
// from you; 90 = facing straight away; -90 = facing you. s: pixels an inch; c: the body's origin.
// neck: from the chest to the skull; brain, nose; shot: how good a chance this is.
const HUNT_RIGS = {
  deer: {
    broadside: { yaw: 0, s: 9.2, c: [320, 277], neck: [[384, 263], [412, 205], [425, 155]], brain: [438, 138], nose: [515, 188], shot: 'good' },
    alert: { yaw: 0, s: 9.2, c: [320, 279], neck: [[384, 265], [412, 205], [428, 155]], brain: [430, 135], nose: [430, 190], shot: 'good' },
    walk: { yaw: 0, s: 9.2, c: [355, 247], neck: [[419, 233], [465, 185], [497, 150]], brain: [510, 135], nose: [590, 186], shot: 'fair' },
    graze: { yaw: 0, s: 9.2, c: [300, 87], neck: [[362, 78], [402, 150], [432, 218]], brain: [448, 243], nose: [476, 332], shot: 'good' },
    quarter_away: { yaw: 50, s: 9.3, c: [229, 278], neck: [[271, 264], [276, 205], [276, 155]], brain: [283, 135], nose: [350, 180], shot: 'good' },
    quarter_to: { yaw: -44, s: 9.3, c: [237, 278], neck: [[284, 264], [308, 210], [318, 160]], brain: [324, 137], nose: [352, 188], shot: 'fair' },
    facing: { yaw: -90, s: 9.4, c: [102, 291], neck: [[102, 270], [102, 170]], brain: [103, 140], nose: [103, 198], shot: 'poor' },
    away: { yaw: 90, s: 9.4, c: [98, 284], neck: [[98, 225], [98, 160]], brain: [98, 140], nose: null, shot: 'none' },
    bedded: { yaw: 0, s: 9.2, c: [372, 314], neck: [[436, 300], [455, 235], [458, 165]], brain: [466, 147], nose: [545, 198], shot: 'fair' },
    run: { yaw: 0, s: 9.1, c: [455, 254], neck: [[519, 240], [532, 185], [540, 150]], brain: [555, 130], nose: [628, 178], shot: 'none' },
    down: { yaw: 0, s: 9.2, c: [420, 120], neck: [[505, 168], [570, 165], [622, 155]], brain: [640, 142], nose: [705, 205], chest: [425, 137], shot: 'none' }, // on its side: chest = [x, y], for a second shot
  },
  hog: {
    broadside: { yaw: 0, s: 11.7, c: [380, 135], neck: [[438, 100], [500, 100]], brain: [538, 100], nose: [650, 215], shot: 'good' },
    walk: { yaw: 0, s: 11.7, c: [410, 130], neck: [[468, 95], [520, 98]], brain: [550, 92], nose: [665, 200], shot: 'fair' },
    root: { yaw: 0, s: 11.7, c: [380, 137], neck: [[438, 105], [500, 145], [548, 172]], brain: [572, 186], nose: [630, 355], shot: 'good' },
    quarter_away: { yaw: 47, s: 12, c: [283, 140], neck: [[324, 104], [370, 98], [402, 95]], brain: [415, 95], nose: [480, 210], shot: 'good' },
    quarter_to: { yaw: -38, s: 12.2, c: [315, 142], neck: [[363, 105], [400, 105]], brain: [425, 105], nose: [475, 268], shot: 'fair' },
    facing: { yaw: -90, s: 13.6, c: [132, 155], neck: [[132, 112], [132, 160]], brain: [132, 172], nose: [132, 388], shot: 'poor' },
    away: { yaw: 90, s: 13.5, c: [104, 167], neck: [], brain: null, nose: null, shot: 'none' },
    run: { yaw: 0, s: 11.4, c: [460, 112], neck: [[517, 78], [560, 74]], brain: [586, 72], nose: [695, 150], shot: 'none' },
    down: { yaw: 0, s: 11.5, c: [400, 140], neck: [[500, 115], [585, 100]], brain: [610, 88], nose: [735, 210], chest: [425, 130], shot: 'none' },
  },
};
// The animals. body: whose anatomy; size: against that one (a 38" buck, a 33" boar); the other deer's
// rigs are the buck's, moved to fit their sprites (hunt_place.js, measured by art/make_hunt.py).
const HUNT_KINDS = {
  deer: { name: 'Whitetail buck', body: 'deer', size: 1, rack: true },
  spike: { name: 'Spike buck', body: 'deer', size: 0.92, rack: true, tell: 'two thin spikes, easy to lose against the ears. It counts as a buck, not antlerless. Look between the ears before every shot.' },
  button: { name: 'Button buck', body: 'deer', size: 0.8, tell: 'short stubby face, flat top to the head, and a small square body.' },
  shed: { name: 'Shed buck', body: 'deer', size: 1, tell: 'thick neck and heavy body, with pale scars where the antlers were.' },
  doe: { name: 'Whitetail doe', body: 'deer', size: 0.92, tell: 'long slim face, rounded top to the head, and a slender neck.' },
  fallow: { name: 'Fallow buck', body: 'deer', size: 0.95, rack: true },
  axis: { name: 'Axis buck', body: 'deer', size: 1, rack: true },
  hog: { name: 'Boar', body: 'hog', size: 1 },
};
{
  const places = typeof HUNT_PLACE !== 'undefined' ? HUNT_PLACE : require('./hunt_place.js').HUNT_PLACE;
  for (const [kind, poses] of Object.entries(places)) {
    HUNT_BODY[kind] = HUNT_BODY.deer;
    HUNT_RIGS[kind] = {};
    for (const [pose, [k, dx, dy]] of Object.entries(poses)) {
      const r = HUNT_RIGS.deer[pose], move = (p) => p && [p[0] * k + dx, p[1] * k + dy];
      HUNT_RIGS[kind][pose] = Object.assign({}, r, { s: r.s * k, c: move(r.c) }, r.neck ? { neck: r.neck.map(move), brain: move(r.brain), nose: move(r.nose) } : {}, r.chest ? { chest: move(r.chest) } : {});
    }
  }
  const f = HUNT_RIGS.fallow.quarter_away; // (its head is carried further forward than the buck's)
  f.brain = [f.brain[0] + 14, f.brain[1]]; f.nose = [f.nose[0] + 14, f.nose[1]]; f.neck[2] = [f.neck[2][0] + 10, f.neck[2][1]];
}
const HUNT_POSE_NAMES = { broadside: 'broadside', alert: 'broadside, looking at you', walk: 'walking', graze: 'feeding', root: 'rooting',
  quarter_away: 'quartering away', quarter_to: 'quartering toward you', facing: 'facing you', away: 'facing away', bedded: 'bedded', run: 'running', down: 'on the ground' };

const segDist = (p, a, b) => {
  let t = 0, dd = 0, d = 0;
  for (let i = 0; i < p.length; i++) { t += (p[i] - a[i]) * (b[i] - a[i]); dd += (b[i] - a[i]) ** 2; }
  t = dd ? Math.max(0, Math.min(1, t / dd)) : 0;
  for (let i = 0; i < p.length; i++) d += (p[i] - a[i] - t * (b[i] - a[i])) ** 2;
  return Math.sqrt(d);
};
function lineDist(p, pts) {
  let best = Infinity;
  for (let i = 0; i + 1 < pts.length; i++) best = Math.min(best, segDist(p, pts[i], pts[i + 1]));
  return best;
}
const inEllipsoid = (p, e, grow) => {
  let q = 0;
  for (let i = 0; i < 3; i++) q += ((p[i] - e.c[i]) / (e.r[i] + grow)) ** 2;
  return q <= 1;
};
// body point -> sprite pixels, for drawing. mirror: the sprite is flipped on screen, so what looks
// like its right side is really its left (z changes sign)
function huntProject(rig, p, mirror) {
  const a = rig.yaw * Math.PI / 180, z = mirror ? -p[2] : p[2];
  return [rig.c[0] + (p[0] * Math.cos(a) - z * Math.sin(a)) * rig.s, rig.c[1] - p[1] * rig.s];
}
// the best place to hold: over the heart/lungs from this angle; null when there's no good shot
function huntAim(species, pose) {
  const rig = HUNT_RIGS[species][pose];
  return !rig || rig.shot === 'none' || rig.shot === 'poor' ? null : huntProject(rig, HUNT_BODY[species].aim, false);
}

// How far from the middle of the brain, in inches, a hit on the head still does it: into the brain;
// through the skull beside it, which the shock makes a kill; the edge of the skull, which only stuns.
// The last two go with the energy the bullet has left. Estimates, kept on the modest side.
function huntHead(rifle, yd, size) {
  const b = huntAt(rifle, yd), m = Math.min(1.1, b.energy / 2300) / size;
  const brain = 1.5 + huntWound(b.v, size) * 0.3;
  return { brain, skull: brain + 0.6 * m, stun: brain + 1.5 * m };
}
const huntWound = (v, size) => (0.5 + 0.9 * Math.max(0, Math.min(1, (v - 1500) / 1400))) / size; // radius of ruined tissue, inches

const HUNT_TEXT = {
  brain: ['kill', 'Brain', 'Dropped in its tracks.'],
  skull: ['kill', 'Skull, beside the brain', 'The shock dropped it on the spot. An inch or two further out and it is only stunned, or has a broken jaw.'],
  stunned: ['injured', 'Stunned', 'Knocked down, not killed: it just missed the brain. Shoot again while it is down, or it gets up and runs.'],
  neckspine: ['kill', 'Neck, spine broken', 'Dropped in its tracks. A small target: a few inches off and it is only wounded.'],
  spine: ['kill', 'Spine', 'Dropped where it stood. High: another inch or two up is just back meat.'],
  heart: ['kill', 'Heart', 'Down within about 50 to 100 yards.'],
  vessels: ['kill', 'Top of the heart', 'The great vessels: down within about 50 yards.'],
  lungs: ['kill', 'Both lungs', 'Down within about 50 to 100 yards.'],
  neckvessels: ['kill', 'Neck, windpipe and arteries', 'Down quickly, but a risky place to aim.'],
  lumbar: ['injured', 'Lower spine', 'Down in the back end but alive: it needs another shot right away.'],
  liverlung: ['injured', 'One lung and liver', 'Fatal, but it could take an hour or more. Give it time before tracking.'],
  onelung: ['injured', 'One lung only', 'Can run a mile or more, and may never be found.'],
  liver: ['injured', 'Liver', 'Fatal, but slow. Wait about 4 hours before tracking.'],
  gut: ['injured', 'Gut shot', 'Fatal, but very slow. Wait 8 to 12 hours, and it is often lost.'],
  shoulder: ['injured', 'Shoulder', 'Broken shoulder, vitals missed.'],
  jaw: ['injured', 'Head, but not the brain', 'A terrible wound. This is why people do not aim for the head.'],
  neck: ['injured', 'Neck muscle', 'Missed the spine and the arteries.'],
  leg: ['injured', 'Leg', 'Broken leg, will run far.'],
  ham: ['injured', 'Hindquarter', 'Muscle and bone, nothing vital.'],
  back: ['injured', 'Above the spine', 'Only back muscle. It looks like a good hit, then the trail dries up.'],
  brisket: ['injured', 'Brisket', 'Low: under the vitals.'],
  flesh: ['injured', 'Flesh wound', 'Nothing vital hit.'],
  ear: ['injured', 'Ear', 'Nicked an ear: a few inches from a bad face wound.'],
  antler: ['miss', 'Antler', 'Clipped the rack: no harm done.'],
  miss: ['miss', 'Clean miss', ''],
};

// A hit on the picture at sprite pixel (px, py); solid: is that pixel part of the animal. Returns
// {result: kill|injured|miss, id, title, note, drops (falls on the spot), inches: {organ: length}, depth, passed, off}
function huntJudge(species, pose, px, py, solid, mirror, rifle, yd) {
  const body = HUNT_BODY[species], rig = HUNT_RIGS[species][pose], b = huntAt(rifle, yd), kind = HUNT_KINDS[species];
  const aim = huntAim(species, pose);
  // (inside here an inch is an inch on a full-size animal: a smaller one gets a relatively bigger bullet)
  const off = aim ? [(px - aim[0]) / rig.s * kind.size, (aim[1] - py) / rig.s * kind.size] : null; // inches toward the head(+) / up(+)
  const inches = {};
  const done = (id, more) => Object.assign({ result: HUNT_TEXT[id][0], id, title: HUNT_TEXT[id][1], note: HUNT_TEXT[id][2],
    drops: ['brain', 'skull', 'stunned', 'neckspine', 'spine', 'lumbar'].includes(id), inches, depth: 0, passed: false, off, v: b.v, energy: b.energy }, more);
  if (!solid) return done('miss');
  const wound = huntWound(b.v, kind.size), pen = rifle.pen / kind.size;
  const P = [px, py], s = rig.s, zone = huntHead(rifle, yd, kind.size);

  if (pose === 'down') { // a second shot, at one lying on its side
    const more = { note: 'A good follow-up shot: it was down, but still alive.' }, d = lineDist(P, rig.neck) / s;
    const toBrain = Math.hypot(px - rig.brain[0], py - rig.brain[1]) / s;
    if (toBrain <= zone.brain) return done('brain', more);
    if (toBrain <= zone.skull) return done('skull', more);
    if (d <= 0.9 + wound * 0.6) return done('neckspine', more);
    if (d <= 2.2 + wound * 0.4) return done('neckvessels', more);
    if (Math.hypot(px - rig.chest[0], py - rig.chest[1]) / s <= 4.5 + wound * 0.6) return done('lungs', more);
    return done('flesh');
  }

  // the head and neck: flat, placed by eye on each sprite
  const headFirst = rig.yaw < 80; // (from behind, the body is in the way)
  let head = null, spent = 0;
  if (rig.brain) {
    const dHead = segDist(P, rig.brain, rig.nose || rig.brain) / s;
    const d = Math.hypot(px - rig.brain[0], py - rig.brain[1]) / s;
    if (d <= zone.brain) head = 'brain';
    else if (d <= zone.skull) head = 'skull';
    else if (d <= zone.stun) head = 'stunned';
    else if (dHead <= body.headR) head = 'jaw';
  }
  if (!head && rig.neck.length) {
    const d = lineDist(P, rig.neck) / s;
    if (d <= 0.9 + wound * 0.6) head = 'neckspine';
    else if (d <= 2.2 + wound * 0.4) head = 'neckvessels';
    else if (d <= body.neckR) head = 'neck';
  }

  // the body: walk the bullet through it
  const a = rig.yaw * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a), u = (px - rig.c[0]) / s, y = -(py - rig.c[1]) / s;
  const at = (w) => { const z = -u * sa + w * ca; return [u * ca + w * sa, y, mirror ? -z : z]; };
  const hull = (p) => body.hull.some((e) => inEllipsoid(p, e, 0));
  let entry = null, exit = null;
  const p0 = at(0), p1 = at(1), dir = [p1[0] - p0[0], 0, p1[2] - p0[2]];
  for (const e of body.hull) { // where the line goes in and out of each part
    let A = 0, B = 0, D = -1;
    for (let i = 0; i < 3; i++) { const q = (p0[i] - e.c[i]) / e.r[i], g = dir[i] / e.r[i]; A += g * g; B += q * g; D += q * q; }
    const disc = B * B - A * D;
    if (disc <= 0) continue;
    const w0 = (-B - Math.sqrt(disc)) / A, w1 = (-B + Math.sqrt(disc)) / A;
    entry = entry === null ? w0 : Math.min(entry, w0); exit = exit === null ? w1 : Math.max(exit, w1);
  }
  const onBody = entry !== null;
  if (head && headFirst) {
    // the root of the neck runs into the chest: only a muscle or throat hit there carries on into it
    const goesOn = onBody && (head === 'neck' || head === 'neckvessels' || ((head === 'jaw' || head === 'stunned') && rig.yaw < -60));
    if (!goesOn) return done(head, { depth: 5, passed: head !== 'brain' });
    spent = head === 'jaw' || head === 'stunned' ? 12 : rig.yaw < -60 ? 0 : 3;
  }
  if (!onBody) {
    if (head) return done(head);
    if (kind.body === 'deer' && (pose === 'graze' ? px > rig.brain[0] : py < rig.brain[1] && Math.abs(px - rig.brain[0]) < 16 * s)) return done(kind.rack ? 'antler' : 'ear');
    return done(y < -5 ? 'leg' : y > 4 && Math.abs(rig.yaw) < 60 && u > -30 && u < 8 ? 'back' : 'flesh');
  }

  let left = pen - spent, w = entry, spinal = null, bone = null, limb = false;
  const boneHit = new Set();
  if (body.shield && at(entry)[0] > -5 && Math.abs(at(entry)[2]) > 2) left -= body.shield;
  for (; w <= exit && left > 0; w += 0.25) {
    const p = at(w);
    if (!hull(p)) continue;
    const near = left > pen * 0.25 ? wound : wound * 0.5; // it does less damage as it runs down
    let density = 1;
    for (const [name, parts] of Object.entries(body.organs)) {
      if (!parts.some((e) => inEllipsoid(p, e, near * 0.6))) continue;
      inches[name] = (inches[name] || 0) + 0.25;
      if (name === 'gut') density = 1.2; else if (name.startsWith('lung')) density = 0.5;
    }
    if (!spinal && lineDist(p, body.spine) <= 0.9 + near * 0.6) { spinal = p[0] < body.lumbar ? 'lumbar' : 'spine'; left -= 5; }
    body.bones.forEach((seg, i) => {
      for (const side of [1, -1]) {
        const k = i + ':' + side;
        if (boneHit.has(k) || segDist(p, seg[0].map((v, j) => (j === 2 ? v * side : v)), seg[1].map((v, j) => (j === 2 ? v * side : v))) > 0.9) continue;
        boneHit.add(k); left -= 3.5; if (i < 2) bone = 'shoulder'; else limb = true;
      }
    });
    left -= 0.25 * density;
  }
  const info = { depth: Math.max(0, w - entry) * kind.size, passed: w > exit };
  const L = (inches.lungL || 0) >= 0.75, R = (inches.lungR || 0) >= 0.75, liver = (inches.liver || 0) >= 0.75;
  if (spinal === 'spine') return done('spine', info);
  if ((inches.heart || 0) >= 0.5) return done('heart', info);
  if ((inches.vessels || 0) >= 0.5) return done('vessels', info);
  if (L && R) return done('lungs', info);
  if (head === 'stunned') return done('stunned', info);
  if (spinal === 'lumbar') return done('lumbar', info);
  if ((L || R) && liver) return done('liverlung', info);
  if (L || R) return done('onelung', info);
  if (liver) return done('liver', info);
  if ((inches.gut || 0) >= 0.5) return done('gut', info);
  if (head) return done(head, info);
  if (bone) return done('shoulder', info);
  if (limb || at(entry)[0] < body.lumbar - 8) return done('ham', info);
  if (y > 4) return done('back', info);
  if (y < -5) return done('brisket', info);
  return done('flesh', info);
}

if (typeof module !== 'undefined') module.exports = { HUNT_RIFLES, HUNT_KINDS, HUNT_BODY, HUNT_RIGS, HUNT_TEXT, huntHead, huntTrajectory, huntAt, huntProject, huntAim, huntJudge };
