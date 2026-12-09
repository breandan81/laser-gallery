// Pasture Patrol's bison, headless: it trots in and joins the herd, a beam lifts it half as fast as
// a cow, shooting the saucer saves it, and it shows in the herd bar.
//   NODE_PATH=~/AIML/artillery-vr/node_modules node tests/pasture_bison_test.cjs http://localhost:8462/?mouse=1 OUTDIR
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
  await page.evaluate(() => scene._bison());
  s = await until((s) => { const b = s.cows.find((c) => c.bison); return b && b.x > 0 && b.x + b.w < 960; }, 8000);
  check('a bison trots in and joins the herd', !!s && s.cows.length === 7);
  await sleep(2500);
  await page.screenshot({ path: out + '/pasture_bison_herd.png' });
  const cowH = s.cows.find((c) => !c.bison && c.state !== 'lifted').h, b0 = s.cows.find((c) => c.bison);
  check('it is bigger than a cow', b0.h > cowH * 1.05, (b0.h / cowH).toFixed(2) + 'x (depth varies)');

  // a fresh game with only the bison left, so the first saucer comes for it
  await page.evaluate(() => go(pasturePatrol()));
  await until((s) => s.phase === 'fight', 8000);
  await page.evaluate(() => scene._bison(true));
  s = await until((s) => s.cows.some((c) => c.bison && c.state === 'lifted' && c.lift > 0.05), 40000);
  check('a saucer beams the bison up', !!s);
  if (s) {
    const a = s.cows.find((c) => c.bison); await sleep(1000); const b = (await st()).cows.find((c) => c.bison);
    const r = b.lift - a.lift, cowRate = 1 / 4.2; // wave 1
    check('it lifts at half a cow\'s rate', Math.abs(r - cowRate / 2) < 0.025, 'rate ' + r.toFixed(3) + '/s, a cow ' + cowRate.toFixed(3) + '/s');
    s = await until((s) => s.cows.find((c) => c.bison).lift > 0.45, 8000);
    await page.screenshot({ path: out + '/pasture_bison_beam.png' });
    const u = s.ufos.find((u) => u.cows.length);
    const sc = s.score;
    await fire(u.x, u.y);
    s = await until((s) => ['dazed', 'graze', 'walk'].includes(s.cows.find((c) => c.bison).state), 5000);
    check('shooting its saucer saves the bison (+300)', !!s && s.score - sc >= 300 + 150, 'score +' + (s ? s.score - sc : '?'));
  }
  check('no page errors', errors.length === 0, errors.join(' | '));
  await browser.close();
  const fails = results.filter((x) => !x).length;
  console.log(fails ? fails + ' FAILED' : 'all passed');
  process.exit(fails ? 1 : 0);
})();
