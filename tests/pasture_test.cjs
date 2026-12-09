// Pasture Patrol, headless: screenshots the meadow and checks the rules by firing shot()s: a saucer
// goes down, a cow mid-beam is dropped and saved, an unshot saucer takes its cow, shooting a cow
// costs points, the ray gun runs flat and recharges, the mothership takes many hits, losing the
// herd ends the game, no page errors.
//   NODE_PATH=~/AIML/artillery-vr/node_modules node tests/pasture_test.cjs http://localhost:8462/?mouse=1 OUTDIR
const puppeteer = require('puppeteer-core');
const url = process.argv[2] || 'http://localhost:8462/';
const out = process.argv[3] || '.';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, ok, info) => { results.push(ok); console.log((ok ? 'ok   ' : 'FAIL ') + name + (info ? '  ' + info : '')); };

(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new' });
  const page = await browser.newPage();
  await page.setViewport({ width: 960, height: 540 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  await sleep(1500);
  await page.evaluate(() => go(pasturePatrol()));
  const st = () => page.evaluate(() => scene.debug());
  const fire = (x, y) => page.evaluate((x, y) => shot(x, y, 0), x, y);
  const until = async (fn, ms) => { for (let t = 0; t < ms; t += 100) { const s = await st(); if (fn(s)) return s; await sleep(100); } return null; };

  let s = await until((s) => s.phase === 'fight', 8000);
  check('loads and starts wave 1', !!s);
  check('a herd of six', s && s.cows.length === 6);
  s = await until((s) => s.ufos.length > 0, 5000);
  await sleep(800);
  await page.screenshot({ path: out + '/pasture_wave.png' });
  check('a saucer arrives', !!s);

  // shoot one down
  s = await st();
  let u = s.ufos.find((u) => u.state !== 'fall');
  const score0 = s.score;
  await fire(u.x, u.y);
  s = await st();
  check('a hit saucer falls', s.ufos.some((v) => v.state === 'fall') && s.score > score0, 'score ' + s.score);
  await sleep(1800);
  await page.screenshot({ path: out + '/pasture_boom.png' });

  // wait for a beam, screenshot it, then shoot that saucer: the cow drops and is saved
  s = await until((s) => s.ufos.some((u) => u.state === 'beam' && s.cows.some((c) => c.state === 'lifted' && c.lift > 0.3)), 20000);
  check('a saucer beams a cow up', !!s);
  if (s) {
    await page.screenshot({ path: out + '/pasture_beam.png' });
    u = s.ufos.find((u) => u.state === 'beam');
    const name = u.cows[0];
    await fire(u.x, u.y);
    s = await st();
    check('shooting it drops the cow', s.cows.find((c) => c.name === name).state === 'drop');
    s = await until((s) => s.cows.find((c) => c.name === name).state !== 'drop', 3000);
    check('the cow lands safe', s && ['dazed', 'graze', 'walk'].includes(s.cows.find((c) => c.name === name).state));
  }

  // shooting a cow on the grass costs points
  s = await st();
  const cow = s.cows.find((c) => c.state === 'graze' || c.state === 'walk' || c.state === 'dazed');
  const sc = s.score;
  await page.evaluate(() => { scene.debug(); });
  await fire(cow.x + cow.w / 2, cow.y + cow.h * 0.45);
  s = await st();
  check('shooting a cow costs 25', s.score === Math.max(0, sc - 25), sc + ' -> ' + s.score);

  // battery: run it flat into the sky, then it recharges
  while ((await st()).charge >= 1) await fire(30, 30);
  s = await st();
  check('ray gun runs flat', s.charge < 1);
  await sleep(4000);
  s = await st();
  check('and recharges', s.charge === 8, 'charge ' + s.charge);

  // an unshot saucer takes its cow
  const left0 = (await st()).cows.filter((c) => c.state !== 'gone').length;
  s = await until((s) => s.cows.filter((c) => c.state !== 'gone').length < left0, 30000);
  check('an unshot saucer takes a cow', !!s);

  // mothership wave
  await page.evaluate(() => scene._wave(4));
  s = await until((s) => s.ufos.some((u) => u.kind === 'mother'), 8000);
  check('wave 4 brings the mothership', !!s);
  if (s) {
    await sleep(3000);
    await page.screenshot({ path: out + '/pasture_mother.png' });
    let hits = 0;
    for (let i = 0; i < 30; i++) {
      s = await st();
      const m = s.ufos.find((u) => u.kind === 'mother');
      if (!m || m.state === 'fall') break;
      while ((await st()).charge < 1) await sleep(100);
      await fire(m.x, m.y); hits++;
    }
    s = await st();
    const m = s.ufos.find((u) => u.kind === 'mother');
    check('the mothership takes 12 hits', (!m || m.state === 'fall') && hits === 12, 'hits ' + hits);
  }

  // let them take everything: game over
  s = await until((s) => s.phase === 'over', 300000); // (one saucer, one cow: a few minutes)
  check('losing the herd ends the game', !!s);
  await page.screenshot({ path: out + '/pasture_over.png' });
  check('no page errors', errors.length === 0, errors.join(' | '));
  await browser.close();
  process.exit(results.every(Boolean) ? 0 : 1);
})();
