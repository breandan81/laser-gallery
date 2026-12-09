// Aim screen: video shows only while the screen is open, and the server refuses it otherwise.
//   NODE_PATH=~/AIML/artillery-vr/node_modules node tests/aim_test.cjs [url] [screenshot dir]
const puppeteer = require('puppeteer-core');
const url = process.argv[2] || 'http://tomservo.local:8452/';
const out = process.argv[3] || '/tmp';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const status = async (u) => (await fetch(u + 'aim.mjpg', { signal: AbortSignal.timeout(1500) }).then((r) => { const s = r.status; r.body && r.body.cancel(); return s; }).catch((e) => 'err ' + e.name));

(async () => {
  const before = await status(url);
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new' });
  const page = await browser.newPage();
  await page.setViewport({ width: 960, height: 540 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  await sleep(1500);
  await page.keyboard.press('Enter');
  await sleep(1200);
  await page.evaluate(() => go(aimScene));
  await sleep(2500);
  const shown = await page.evaluate(() => { const i = document.getElementById('aim'); return i.style.display === 'block' && i.naturalWidth > 0; });
  await page.screenshot({ path: out + '/aim.png' });
  await page.evaluate(() => go(menuScene));
  await sleep(500);
  const after = await status(url);
  console.log('aim.mjpg before:', before, ' video shown while open:', shown, ' aim.mjpg after:', after);
  console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'no page errors');
  await browser.close();
  process.exit(before === 404 && shown && after === 404 && !errors.length ? 0 : 1);
})();
