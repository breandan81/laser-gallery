// Drives the game page in headless Chrome: start -> calibration -> menu -> a 10-shot bullseye
// round using mouse clicks as shots. Usage (puppeteer-core borrowed from a sibling project):
//   NODE_PATH=~/AIML/artillery-vr/node_modules node tests/page_test.cjs [url] [screenshot dir]
const puppeteer = require('puppeteer-core');
const url = process.argv[2] || 'http://tomservo.local:8452/?mouse=1'; // ?mouse=1: clicks shoot
const out = process.argv[3] || '/tmp';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--autoplay-policy=no-user-gesture-required'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 960, height: 540 }); // = the TV's calibrated viewport
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(url);
  await sleep(1500);
  await page.screenshot({ path: out + '/1-start.png' });
  const sceneName = () => page.evaluate(() =>
    scene === startScene ? 'start' : scene === calScene ? 'cal:' + calScene.phase : scene === menuScene ? 'menu' : 'game');

  await page.keyboard.press('Enter');
  const seen = new Set();
  for (let i = 0; i < 100; i++) {
    const s = await sceneName();
    if (!seen.has(s)) { seen.add(s); console.log('scene', s); if (s === 'cal:white') await page.screenshot({ path: out + '/2-cal-white.png' }); }
    if (s === 'menu' || s === 'cal:failed') break;
    await sleep(100);
  }
  await page.screenshot({ path: out + '/3-after-cal.png' });
  if ((await sceneName()) === 'cal:failed') {
    console.log('calibration failed (expected headless):', await page.evaluate(() => calScene.msg));
    await page.evaluate(() => go(menuScene));
  }
  await sleep(200);
  await page.screenshot({ path: out + '/4-menu.png' });
  await page.keyboard.press('ArrowRight'); // from Marsh Flight across to Bullseye
  await page.keyboard.press('Enter');
  await sleep(300);
  console.log('scene', await sceneName());
  for (let i = 0; i < 10; i++) {
    await page.mouse.click(480 + (i - 5) * 14, 292 + ((i * 37) % 46) - 23);
    await sleep(120);
    if (i === 4) await page.screenshot({ path: out + '/5-bullseye.png' });
  }
  await sleep(1200);
  await page.screenshot({ path: out + '/6-results.png' });
  const btns = await page.evaluate(() => buttonsOf(scene).map((b) => b.label));
  console.log('result buttons', btns.join(', '));
  console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'no page errors');
  await browser.close();
  process.exit(errors.length || btns.join() !== 'Again,Menu,Pause' ? 1 : 0);
})();
