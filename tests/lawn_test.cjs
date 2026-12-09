// Pea Brains, headless: screenshots the lawn and checks the rules by firing shot()s: the menu has
// the game, peas drop (a far zombie shot dead-on is missed, aimed with the arc it's hit), a head
// bonk drops a walker in one, a brute takes six, the hopper runs dry and refills, a zombie that
// reaches you eats a brain, losing them all ends the game, no page errors.
//   NODE_PATH=~/AIML/artillery-vr/node_modules node tests/lawn_test.cjs http://localhost:8462/?mouse=1 OUTDIR
const puppeteer = require('puppeteer-core');
const url = process.argv[2] || 'http://localhost:8462/';
const out = process.argv[3] || '.';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const T0 = Date.now();
const check = (name, ok, info) => { results.push(ok); console.log(((Date.now() - T0) / 1000).toFixed(0).padStart(4) + 's ' + (ok ? 'ok   ' : 'FAIL ') + name + (info ? '  ' + info : '')); };

(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new' });
  const page = await browser.newPage();
  await page.setViewport({ width: 960, height: 540 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  await sleep(1500);
  await page.evaluate(() => go(menuScene));
  await sleep(300);
  await page.screenshot({ path: out + '/lawn_menu.png' });
  const labels = await page.evaluate(() => buttonsOf(scene).map((b) => b.label));
  check('menu lists Pea Brains', labels.includes('Pea Brains'), labels.join(', '));

  await page.evaluate(() => go(peaBrains()));
  const st = () => page.evaluate(() => scene.debug());
  const fire = (p) => page.evaluate((p) => shot(p.x, p.y, 0), p);
  const until = async (fn, ms) => { for (let t = 0; t < ms; t += 100) { const s = await st(); if (fn(s)) return s; await sleep(100); } return null; };
  const refill = async () => { await until((s) => s.peas >= 8, 8000); };
  const settle = () => until((s) => s.inFlight === 0, 3000);

  let s = await until((s) => s.phase === 'fight', 20000);
  check('loads and starts wave 1', !!s);
  s = await until((s) => s.zombies.some((z) => z.state === 'walk'), 8000);
  check('a zombie climbs in', !!s);
  await sleep(1500);
  await page.screenshot({ path: out + '/lawn_wave.png' });

  // far away, a pea aimed dead-on at the body drops short; aimed with the arc it hits
  await page.evaluate(() => scene._solo('walker'));
  s = await st();
  const zd = s.zombies[0];
  const hp0 = zd.hp;
  await fire({ x: zd.ax, y: zd.feet - zd.standH * 0.55 });
  await settle();
  s = await st();
  check('a far zombie shot dead-on: the pea drops short', s.zombies.filter((z) => z.state === 'walk').some((z) => z.hp === hp0) && s.score === 0, 'score ' + s.score);
  const aim = await page.evaluate(() => scene._aim(0, 'body'));
  check('aiming at a far zombie means aiming above it', aim.y < zd.feet - zd.standH * 1.5, `aim y ${aim.y | 0} vs head ${(zd.feet - zd.standH) | 0}`);
  await fire(aim);
  await settle();
  s = await st();
  await page.screenshot({ path: out + '/lawn_arc.png' });
  check('aimed with the arc, it hits', s.zombies.length && s.zombies[0].hp < hp0, 'hp ' + hp0 + ' -> ' + (s.zombies[0] || {}).hp);

  // head bonk: one pea drops a walker
  await refill();
  await page.evaluate(() => scene._solo('walker'));
  s = await until((s) => s.zombies.some((z) => z.kind === 'walker' && z.state === 'walk' && z.dist < 20), 30000);
  let sc = s.score;
  let i = s.zombies.filter((z) => z.state === 'walk').findIndex((z) => z.kind === 'walker' && z.dist < 20);
  await fire(await page.evaluate((i) => scene._aim(i, 'head'), i));
  await settle();
  s = await st();
  check('a head bonk drops a walker', s.zombies.some((z) => z.state === 'fall') && s.score >= sc + 150, `score ${sc} -> ${s.score}`);
  await sleep(300);
  await page.screenshot({ path: out + '/lawn_fall.png' });

  // a brute soaks up six body hits
  await page.evaluate(() => scene._solo('brute'));
  let hits = 0;
  for (let n = 0; n < 20; n++) {
    s = await st();
    const live = s.zombies.filter((z) => z.state === 'walk');
    const bi = live.findIndex((z) => z.kind === 'brute');
    if (bi < 0) break;
    await refill();
    const before = live[bi].hp;
    await fire(await page.evaluate((i) => scene._aim(i, 'body'), bi));
    await settle();
    s = await st();
    const b = s.zombies.find((z) => z.kind === 'brute');
    if (!b || b.state !== 'walk' || b.hp < before) hits++;
  }
  s = await st();
  check('a brute takes six peas', hits === 6 && !s.zombies.some((z) => z.kind === 'brute' && z.state === 'walk'), 'hits ' + hits);

  // the hopper runs dry, then refills
  for (let n = 0; n < 20 && (await st()).peas >= 1; n++) await fire({ x: 250, y: 60 }); // (into the sky, clear of Pause)
  check('the hopper runs dry', (await st()).peas < 1);
  s = await until((s) => s.peas >= 8, 7000);
  check('and refills', !!s);

  // let them come: a brain each, then game over
  s = await st();
  const b0 = s.brains;
  await page.evaluate(() => scene._wave(6)); // runners and brutes
  s = await until((s) => s.brains < b0, 60000);
  check('a zombie that reaches you eats a brain', !!s);
  await page.screenshot({ path: out + '/lawn_chomp.png' });
  s = await until((s) => s.phase === 'over', 240000);
  check('losing every brain ends the game', !!s);
  await page.screenshot({ path: out + '/lawn_over.png' });
  check('no page errors', errors.length === 0, errors.join(' | '));
  await browser.close();
  process.exit(results.every(Boolean) ? 0 : 1);
})();
