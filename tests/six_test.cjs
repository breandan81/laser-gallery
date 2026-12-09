// Check Six, headless (WebGL through SwiftShader): the menu has it, the title and the fight render,
// a shot fighter blows up, an ignored one locks on and hurts the hull, a shot mine blows up the
// fighters around it, a shot pod repairs, the NOVA button clears the sky, a carrier takes many
// hits, anaglyph mode renders, losing the hull ends the game, no page errors.
//   NODE_PATH=~/AIML/artillery-vr/node_modules node tests/six_test.cjs http://localhost:8462/?mouse=1 OUTDIR
const puppeteer = require('puppeteer-core');
const url = process.argv[2] || 'http://localhost:8462/?mouse=1';
const out = process.argv[3] || '.';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const T0 = Date.now();
const check = (name, ok, info) => { results.push(ok); console.log(((Date.now() - T0) / 1000).toFixed(0).padStart(4) + 's ' + (ok ? 'ok   ' : 'FAIL ') + name + (info ? '  ' + info : '')); };

(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 960, height: 540 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|404/.test(m.text())) errors.push(m.text()); });
  await page.goto(url);
  await sleep(2000);
  const labels = await page.evaluate(() => { go(menuScene); return buttonsOf(scene).map((b) => b.label); });
  check('menu lists Check Six', labels.includes('Check Six'));
  await page.evaluate(() => go(checkSix()));
  await sleep(2500);
  await page.screenshot({ path: out + '/six_title.png' });
  const st = () => page.evaluate(() => scene.debug());
  const until = async (fn, ms) => { for (let t = 0; t < ms; t += 150) { const s = await st(); if (fn(s)) return s; await sleep(150); } return null; };
  const fire = (x, y) => page.evaluate((x, y) => shot(x, y, 0), x, y);
  check('title screen', (await st()).phase === 'title');

  await page.evaluate(() => scene._start());
  let s = await until((s) => s.ents.some((e) => e.kind === 'dart' && e.state === 'weave'), 20000);
  check('launch: fighters arrive and weave', !!s && s.phase === 'fight');
  await page.screenshot({ path: out + '/six_fight.png' });

  // shoot one
  let d = s.ents.find((e) => e.kind === 'dart' && e.state === 'weave' && e.sx != null);
  await fire(d.sx, d.sy);
  await sleep(200);
  s = await st();
  check('a shot fighter blows up', s.score > 0, 'score ' + s.score);
  await page.screenshot({ path: out + '/six_boom.png' });

  // leave them alone: one locks on and hits the hull
  s = await until((s) => s.ents.some((e) => e.state === 'charge'), 20000);
  check('a fighter locks on', !!s);
  await sleep(1500);
  await page.screenshot({ path: out + '/six_lock.png' });
  s = await until((s) => s.hull < 100, 15000);
  check('an ignored attacker hurts the hull', !!s, s ? 'hull ' + s.hull : '');

  // a mine among fighters: one shot, everything near it goes
  await page.evaluate(() => { scene._sector(1); });
  await page.evaluate(() => { scene._place('mine', 0, 0, -110); scene._place('dart', 14, 4, -112); scene._place('dart', -12, -6, -105); scene._place('dart', 70, 10, -110); });
  await sleep(600);
  s = await st();
  const m = s.ents.find((e) => e.kind === 'mine');
  const near = (s) => s.ents.filter((e) => e.kind === 'dart' && e.dist < 200).length; // (not new arrivals, far out)
  const before = near(s);
  await fire(m.sx, m.sy);
  await sleep(800);
  await page.screenshot({ path: out + '/six_mine.png' });
  s = await st();
  const after = near(s);
  check('a shot mine takes out the fighters near it (not the far one)', before - after === 2, `darts ${before} -> ${after}`);

  // a repair pod
  await page.evaluate(() => { scene._hull(50); scene._spawn('pod', 'repair'); });
  await sleep(500);
  s = await st();
  const pod = s.ents.find((e) => e.kind === 'pod');
  await page.screenshot({ path: out + '/six_pod.png' });
  await fire(pod.sx, pod.sy);
  await sleep(200);
  s = await st();
  check('shooting a repair pod mends the hull', s.hull === 75, 'hull ' + s.hull);

  // nova: shoot the button, the sky clears
  await page.evaluate(() => { scene._place('dart', 10, 5, -90); scene._place('dart', -20, 0, -150); });
  await sleep(300);
  s = await st();
  const nv = await page.evaluate(() => { const b = buttonsOf(scene).find((b) => b.label.startsWith('NOVA')); return b && { x: b.cx * W, y: b.cy * H }; });
  check('a NOVA button while you have one', !!nv && s.novas === 1);
  if (nv) await fire(nv.x, nv.y);
  await sleep(500);
  await page.screenshot({ path: out + '/six_nova.png' });
  await sleep(1500);
  s = await st();
  check('the nova clears the sky', s.novas === 0 && !s.ents.some((e) => e.kind === 'dart' && e.state !== 'regroup' && e.dist < 400), s.ents.map((e) => e.kind + ':' + e.state).join(' '));

  // a carrier soaks up hits
  await page.evaluate(() => { scene._sector(3); scene._spawn('carrier'); });
  s = await until((s) => s.ents.some((e) => e.kind === 'carrier' && e.state === 'hold'), 40000);
  check('a carrier arrives and holds station', !!s);
  await page.screenshot({ path: out + '/six_carrier.png' });
  let shots = 0;
  for (let i = 0; i < 80; i++) {
    s = await st();
    const c = s.ents.find((e) => e.kind === 'carrier');
    if (!c || c.state !== 'hold') break;
    await fire(c.sx, c.sy); shots++;
    await sleep(60);
  }
  await sleep(1200);
  await page.screenshot({ path: out + '/six_carrier_dying.png' });
  s = await st();
  check('the carrier goes down after many hits', !s.ents.some((e) => e.kind === 'carrier' && e.state === 'hold') && shots > 20, 'shots ' + shots);

  // anaglyph
  await page.evaluate(() => scene._anaglyph(true));
  await sleep(1500);
  await page.screenshot({ path: out + '/six_anaglyph.png' });
  check('anaglyph mode renders', errors.length === 0);

  // lose
  await page.evaluate(() => scene._hull(5));
  s = await until((s) => s.phase === 'over', 60000);
  check('losing the hull ends the game', !!s);
  await page.screenshot({ path: out + '/six_over.png' });
  check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  await browser.close();
  process.exit(results.every(Boolean) ? 0 : 1);
})();
