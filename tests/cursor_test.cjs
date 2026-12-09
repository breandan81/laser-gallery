// TV cursor + laser on Pause (no ?mouse): a click on a duck doesn't shoot; shooting Pause pauses
// and shooting anywhere else resumes; clicking Pause pauses; Recalibrate is reachable from pause.
//   NODE_PATH=~/AIML/artillery-vr/node_modules node tests/cursor_test.cjs [url]
const puppeteer = require('puppeteer-core');
const url = process.argv[2] || 'http://tomservo.local:8452/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new' });
  const page = await browser.newPage();
  await page.setViewport({ width: 960, height: 540 }); // = the TV's calibrated viewport
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  await sleep(1500);
  await page.mouse.click(480, 0.6 * 540); // Start, clicked the way TV Bro's cursor does
  await sleep(1200);
  await page.mouse.click(0.28 * 960, 0.38 * 540); // Marsh Flight
  await sleep(300);
  const st = () => page.evaluate(() => scene.debug());
  while ((await st()).phase !== 'wave') await sleep(50);
  await sleep(500);
  const d = (await st()).ducks.find((x) => x.state === 'fly');
  await page.mouse.click(d.x, d.y);
  await sleep(100);
  const s1 = await st();
  const clickShot = s1.shells !== 3 || s1.ducks.some((x) => x.state === 'hit');
  await page.evaluate(() => shot(W * 0.5, H * 0.05, 0)); // a laser shot on the Pause button
  const laserPaused = await page.evaluate(() => !!paused);
  await page.evaluate(() => shot(W * 0.2, H * 0.3, 0)); // a laser shot on empty sky
  const laserResumed = await page.evaluate(() => !paused);
  await page.mouse.click(480, 0.05 * 540); // the cursor on Pause
  await sleep(100);
  const cursorPaused = await page.evaluate(() => !!paused);
  console.log('click shot a duck:', clickShot, ' laser paused:', laserPaused, ' laser resumed:', laserResumed, ' cursor paused:', cursorPaused);
  await page.mouse.click(480, 0.7 * 540); // Recalibrate in the pause menu
  await sleep(300);
  const atCal = await page.evaluate(() => scene === calScene);
  await page.evaluate(() => { clearTimeout(calScene.timer); go(menuScene); }); // don't really calibrate
  console.log('Recalibrate reachable from pause:', atCal);
  console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'no page errors');
  await browser.close();
  process.exit(!clickShot && laserPaused && laserResumed && cursorPaused && atCal && !errors.length ? 0 : 1);
})();
