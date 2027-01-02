// Deer Season's ballistics and shot judging, on their own (no browser): node tests/hunt_model_test.cjs
const m = require('../static/hunt_model.js');
const { HUNT_RIFLES: R, HUNT_RIGS: G, HUNT_BODY: B, HUNT_KINDS: K } = m;
let bad = 0;
const check = (name, ok, info) => { if (!ok) bad++; console.log((ok ? 'ok   ' : 'FAIL ') + name + (info !== undefined ? '  ' + info : '')); };
const near = (a, b, tol) => Math.abs(a - b) <= tol;

// against the published factory tables
const p = (k, yd) => m.huntAt(R[k], yd);
check('.30-30 drop at 200 yd is about 7 to 8.5"', p('3030', 200).path < -7 && p('3030', 200).path > -8.5, p('3030', 200).path.toFixed(1));
check('.270 at 100 yd is about 1.5" high', near(p('270', 100).path, 1.5, 0.2), p('270', 100).path.toFixed(1));
check('.270 at 300 yd is about 7" low', near(p('270', 300).path, -7, 0.6), p('270', 300).path.toFixed(1));
check('both are on at their zero', near(p('3030', 100).path, 0, 0.05) && near(p('270', 200).path, 0, 0.05));
check('energy at 100 yd: 1296 and 2225 ft-lb', near(p('3030', 100).energy, 1296, 6) && near(p('270', 100).energy, 2225, 8));

// a point on the body, in the deer's own inches
const at = (kind, pose, pt, o = {}) => { const rig = G[kind][pose], [x, y] = m.huntProject(rig, pt, !!o.mirror); return m.huntJudge(kind, pose, x, y, true, !!o.mirror, R[o.rifle || '270'], o.yd || 80); };
const aimAt = (kind, pose, o = {}) => { const a = m.huntAim(kind, pose); return a && m.huntJudge(kind, pose, a[0], a[1], true, !!o.mirror, R[o.rifle || '270'], o.yd || 80); };

let tried = 0; const failed = [];
for (const kind of Object.keys(K)) for (const pose of Object.keys(G[kind])) for (const rifle of ['3030', '270']) for (const yd of [30, 100, 150, 200]) for (const mirror of [false, true]) {
  if (pose === 'down' || !m.huntAim(kind, pose)) continue;
  tried++;
  const r = aimAt(kind, pose, { rifle, yd, mirror });
  if (r.result !== 'kill') failed.push(`${kind} ${pose} ${rifle} ${yd} ${mirror}: ${r.id}`);
}
check('the marked best spot is a kill on every animal, pose, rifle, range and side', !failed.length, `${tried} tried ${failed.slice(0, 6).join('; ')}`);
check('no best spot offered from behind, head-on or running', ['away', 'facing', 'run'].every((q) => Object.keys(K).every((k) => !G[k][q] || !m.huntAim(k, q))));

for (const [name, kind, pose, pt, want] of [
  ['broadside, low behind the shoulder', 'deer', 'broadside', [0, -4.2, 0], 'heart'],
  ['broadside, middle of the ribs', 'deer', 'broadside', [-6, 0.5, 0], 'lungs'],
  ['broadside, too far back', 'deer', 'broadside', [-12.5, -2, 0], 'liver'],
  ['broadside, paunch', 'deer', 'broadside', [-20, -2, 0], 'gut'],
  ['broadside, spine', 'deer', 'broadside', [-8, 5.6, 0], 'spine'],
  ['broadside, over the spine', 'deer', 'broadside', [-6, 8.2, 0], 'back'],
  ['broadside, brisket', 'deer', 'broadside', [1, -8.6, 0], 'brisket'],
  ['broadside, back of the spine', 'deer', 'broadside', [-22, 5.9, 0], 'lumbar'],
  ['hog heart is low and forward', 'hog', 'broadside', [1.5, -5, 0], 'heart'],
  ['hog: a deer hold (further back and higher) misses the heart', 'hog', 'broadside', [-6, 0, 0], 'lungs'],
]) { const r = at(kind, pose, pt); check(name + ' -> ' + want, r.id === want, r.id); }

// angles
check('one lung only when quartering away and hit at the front edge of the ribs', ['onelung', 'liverlung'].includes(at('deer', 'quarter_away', [-8, 0.5, 3]).id), at('deer', 'quarter_away', [-8, 0.5, 3]).id);
const rear = [0, 1, 2].map((i) => at('deer', 'away', [-34, -2 + i, 0], { rifle: ['270', '3030', '270'][i] }).result);
check('from behind the middle of the animal is never a kill', rear.every((r) => r === 'injured'), rear.join());
check('off the animal is a miss', m.huntJudge('deer', 'broadside', 5, 5, false, false, R['270'], 80).result === 'miss');
check('antler clipped: no injury', m.huntJudge('deer', 'broadside', 400, 40, true, false, R['270'], 80).id === 'antler');
check('a feeding buck\u2019s front leg is a leg, not an antler', m.huntJudge('deer', 'graze', 285, 260, true, false, R['270'], 80).id === 'leg', m.huntJudge('deer', 'graze', 285, 260, true, false, R['270'], 80).id);
check('a doe has no antlers to clip', m.huntJudge('doe', 'broadside', G.doe.broadside.brain[0], 4, true, false, R['270'], 80).id !== 'antler');
const o1 = m.huntAim('deer', 'broadside'), o2 = m.huntJudge('deer', 'broadside', o1[0] - 9.2 * 3, o1[1] - 9.2 * 2, true, false, R['270'], 80).off;
check('3" back and 2" high is reported as that', near(o2[0], -3, 0.01) && near(o2[1], 2, 0.01), o2.map((v) => v.toFixed(2)).join());
// the head, straight out from the brain toward the top of the skull... and down the face
const headAt = (kind, d, rifle, yd) => { const g = G[kind].broadside, l = Math.hypot(g.nose[0] - g.brain[0], g.nose[1] - g.brain[1]); return m.huntJudge(kind, 'broadside', g.brain[0] + (g.nose[0] - g.brain[0]) / l * d * g.s, g.brain[1] + (g.nose[1] - g.brain[1]) / l * d * g.s, true, false, R[rifle], yd).id; };
for (const kind of ['hog', 'deer']) {
  const walk = [0, 2.2, 3, 6].map((d) => headAt(kind, d, '270', 80)).join();
  check(`${kind}: brain, skull, stunned, then jaw going out from the brain`, walk === 'brain,skull,stunned,jaw', walk);
}
check('the .30-30 gives less room than the .270', headAt('hog', 2.4, '270', 80) === 'skull' && headAt('hog', 2.4, '3030', 80) === 'stunned' && headAt('hog', 3, '3030', 80) === 'jaw');
check('and less again further off', m.huntHead(R['3030'], 200, 1).stun < m.huntHead(R['3030'], 50, 1).stun - 0.4);
const downBad = [];
for (const kind of Object.keys(K)) { const g = G[kind].down; for (const [n, q] of [['brain', g.brain], ['chest', g.chest], ['neck', g.neck[1]]]) if (m.huntJudge(kind, 'down', q[0], q[1], true, false, R['3030'], 150).result !== 'kill') downBad.push(kind + ' ' + n); }
check('a follow-up in the head, neck or chest finishes any of them', !downBad.length, downBad.join());
check('a follow-up in the hams does not', m.huntJudge('deer', 'down', 230, 120, true, false, R['270'], 80).result === 'injured');
console.log(bad ? bad + ' failed' : 'all passed');
process.exit(bad ? 1 : 0);
