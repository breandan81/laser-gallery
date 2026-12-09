// Siege Breaker: a shot hostage with a 'hurt' clip (the man) drops and lies there groaning for ~13 s,
// costs one life, doesn't run off, can't be hurt twice, then goes.
//   NODE_PATH=~/AIML/artillery-vr/node_modules node tests/hurt_test.cjs http://localhost:8462/ OUTDIR
const puppeteer = require('puppeteer-core');
const url = process.argv[2] || 'http://localhost:8462/';
const out = process.argv[3] || '.';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, ok, info) => { results.push(ok); console.log((ok ? 'ok   ' : 'FAIL ') + name + (info ? '  ' + info : '')); };
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--autoplay-policy=no-user-gesture-required'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 960, height: 540 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  await sleep(1500);
  while ((await page.evaluate(() => (go(siegeBreaker()), scene.debug().loaded))) < 7) await sleep(300);
  const st = () => page.evaluate(() => scene.debug());
  await page.evaluate(() => scene._lives(99));
  while ((await st()).phase !== 'fight') await sleep(100);
  await page.evaluate(() => scene._runner('hostage_m', 0.45));
  await sleep(300);
  let s = await st();
  const man = () => s.ents.find((e) => e.char === 'hostage_m' && e.kind === 'hostage');
  let m = man();
  const lives0 = s.lives;
  await page.evaluate((x, y) => shot(x, y, 0), m.ax, m.feetY - m.standH * 0.55);
  s = await st(); m = man();
  check('shot man: groan state', m && m.state === 'groan', m && m.state);
  check('one life lost', s.lives === lives0 - 1, lives0 + ' -> ' + s.lives);
  const x0 = m.ax;
  await sleep(2500);
  s = await st(); m = man();
  await page.screenshot({ path: out + '/siege_groan.png' });
  check('lying still on screen after 2.5 s', m && Math.abs(m.ax - x0) < 2 && m.state === 'groan', m && m.ax - x0);
  await page.evaluate((x, y) => shot(x, y, 0), m.ax - 20, m.feetY - 20);
  check('shooting him again costs nothing more', (await st()).lives === lives0 - 1);
  for (let i = 0; i < 140 && man(); i++) { await sleep(100); s = await st(); }
  check('gone after ~13 s', !man());
  check('no page errors', errors.length === 0, errors.join(' | '));
  await browser.close();
  console.log(results.filter((r) => !r).length ? 'SOME FAIL' : 'ALL OK');
})();
