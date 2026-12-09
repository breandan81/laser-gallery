// Plays Marsh Flight headlessly: clicks on flying ducks (mouse = zero-lag shots), misses one
// wave and hits only one duck in another on purpose, and checks scoring, the dog (0/1/2 ducks),
// and round progression.
//   NODE_PATH=~/AIML/artillery-vr/node_modules node tests/marsh_test.cjs [url] [screenshot dir]
const puppeteer = require('puppeteer-core');
const url = process.argv[2] || 'http://tomservo.local:8452/?mouse=1'; // ?mouse=1: clicks shoot
const out = process.argv[3] || '/tmp';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new' });
  const page = await browser.newPage();
  await page.setViewport({ width: 960, height: 540 }); // = the TV's calibrated viewport, so no recalibration
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(url);
  await sleep(1500);
  await page.keyboard.press('Enter');
  await sleep(1200);
  if (!(await page.evaluate(() => scene === menuScene))) throw new Error('not at menu');
  await page.keyboard.press('Enter'); // Marsh Flight is the first button
  const st = () => page.evaluate(() => scene.debug());
  // OK mid-game pauses (ducks freeze), OK again on the focused Resume button continues
  while ((await st()).phase !== 'wave') await sleep(50);
  await sleep(400);
  await page.keyboard.press('Enter');
  await sleep(100); // let the first paused frame draw
  const p1 = await st(); await sleep(500); const p2 = await st();
  const frozen = await page.evaluate(() => !!paused) && JSON.stringify(p1.ducks) === JSON.stringify(p2.ducks);
  await page.screenshot({ path: out + '/marsh-paused.png' });
  await page.keyboard.press('Enter');
  await sleep(300);
  const resumed = !(await page.evaluate(() => !!paused)) && JSON.stringify((await st()).ducks) !== JSON.stringify(p2.ducks);
  console.log('pause freezes:', frozen, ' resume continues:', resumed);
  if (!frozen || !resumed) errors.push('pause/resume broken');
  let shots = 0, missWave = 2, oneWave = 3, waves = 0, lastPhase = '', pics = new Set();
  const t0 = Date.now();
  while (Date.now() - t0 < 60000) {
    const s = await st();
    if (s.phase !== lastPhase) {
      console.log('phase', s.phase, 'round', s.round, 'score', s.score, 'tally', s.tally.map((h) => (h ? 'X' : '.')).join(''));
      if (s.phase === 'wave') waves += 1;
      lastPhase = s.phase;
    }
    if (s.phase === 'wave' && !pics.has('wave') && s.ducks.some((d) => d.state === 'fly' && d.y < 300)) {
      await page.screenshot({ path: out + '/marsh-wave.png' }); pics.add('wave');
    }
    const hits = s.tally.slice(-2).filter(Boolean).length;
    if (s.phase === 'dog' && !pics.has('dog' + hits)) {
      await sleep(500); await page.screenshot({ path: out + '/marsh-dog-' + hits + '.png' });
      pics.add('dog' + hits);
    }
    const oneDown = waves === oneWave && s.ducks.some((d) => d.state !== 'fly' && d.state !== 'flee');
    if (s.phase === 'wave' && waves !== missWave && !oneDown) {
      const d = s.ducks.find((d) => d.state === 'fly' && d.y < 330 && d.y > 20);
      if (d && s.shells > 0) { await page.mouse.click(d.x, d.y); shots += 1; await sleep(150); continue; }
    }
    if (s.round === 2 && s.phase === 'wave') break;
    await sleep(50);
  }
  const s = await st();
  await page.screenshot({ path: out + '/marsh-end.png' });
  console.log('final', JSON.stringify({ phase: s.phase, round: s.round, score: s.score, shots }));
  console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'no page errors');
  await browser.close();
  const dogs = ['dog0', 'dog1', 'dog2'].filter((k) => !pics.has(k));
  if (dogs.length) console.log('MISSING dog screens:', dogs.join(', '));
  process.exit(errors.length || s.round < 2 || dogs.length ? 1 : 0);
})();
