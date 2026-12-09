// Shooting the dog: let both ducks escape so the laughing dog comes up, then a laser shot on a
// transparent corner of its sprite does nothing and one on its face makes it angry.
//   tests/local_server.sh &  then  NODE_PATH=~/AIML/artillery-vr/node_modules node tests/dog_test.cjs [url] [dir]
const puppeteer = require('puppeteer-core');
const url = process.argv[2] || 'http://localhost:8462/';
const out = process.argv[3] || '/tmp';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new' });
  const page = await browser.newPage();
  await page.setViewport({ width: 960, height: 540 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(url);
  await sleep(1500);
  await page.keyboard.press('Enter');
  await sleep(1200);
  await page.evaluate(() => go(marshFlight()));
  const st = () => page.evaluate(() => scene.debug());
  let s;
  while ((s = await st()).phase !== 'dog') await sleep(100); // no shots: both ducks get away
  await sleep(500); // dog fully up
  s = await st();
  const r = s.dog;
  await page.evaluate((x, y) => shot(x, y, 0), r.x + 2, r.y + 2); // top-left corner: transparent
  const cornerAngry = (await st()).dog.angry;
  await page.evaluate((x, y) => shot(x, y, 0), r.x + r.w * 0.45, r.y + r.h * 0.3); // its face
  await sleep(400);
  const faceAngry = (await st()).dog.angry;
  await page.screenshot({ path: out + '/dog-angry.png' });
  console.log('corner shot angers dog:', cornerAngry, ' face shot angers dog:', faceAngry);
  let t0 = Date.now();
  while ((await st()).phase === 'dog' && Date.now() - t0 < 6000) await sleep(100);
  const next = (await st()).phase;
  console.log('after the telling-off:', next, `(${((Date.now() - t0) / 1000).toFixed(1)} s)`);
  console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'no page errors');
  await browser.close();
  process.exit(!cornerAngry && faceAngry && next === 'wave' && !errors.length ? 0 : 1);
})();
