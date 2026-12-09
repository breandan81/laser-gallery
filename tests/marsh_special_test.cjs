// Marsh Flight's special rounds, headless. Run against the local server (tests/local_server.sh).
//  1. Emu boss (round 4), left alone: it charges and kicks, a heart at a time, until game over.
//  2. Emu boss again, shot in the head (mouse = zero-lag shots): it goes down, round 5 starts.
//  3. Ghost round (round 8, 9 ducks bagged): holding the mouse on ghosts (a held beam) traps
//     them; single clicks (one-flash pistol) also drain them.
//   NODE_PATH=~/AIML/artillery-vr/node_modules node tests/marsh_special_test.cjs [url] [screenshot dir]
const puppeteer = require('puppeteer-core');
const url = process.argv[2] || 'http://localhost:8462/?mouse=1';
const out = process.argv[3] || '/tmp';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (name, ok, info) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (info ? '  ' + info : '')); if (!ok) fails += 1; };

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
  await sleep(1000);
  const st = () => page.evaluate(() => scene.debug());
  const until = async (fn, ms) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const s = await st(); if (fn(s)) return s; await sleep(60); } return st(); };

  // 1. the emu wins if you let it
  await page.evaluate(() => go(marshFlight({ round: 4 })));
  let s = await until((x) => x.phase === 'special', 5000);
  check('round 4 is the emu', s.kind === 'emu' && s.special && s.special.kind === 'emu');
  await sleep(800); await page.screenshot({ path: out + '/emu-run.png' });
  s = await until((x) => x.special && x.special.state === 'charge', 12000);
  check('emu charges', s.special && s.special.state === 'charge');
  s = await until((x) => x.special && x.special.state === 'kick', 6000);
  await sleep(500); await page.screenshot({ path: out + '/emu-kick.png' });
  s = await until((x) => x.special && x.special.hearts < 3, 3000);
  check('kick costs a heart', s.special && s.special.hearts === 2, s.special && 'hearts ' + s.special.hearts);
  s = await until((x) => x.phase === 'over', 40000);
  check('three kicks: game over', s.phase === 'over');
  await page.screenshot({ path: out + '/emu-over.png' });

  // 2. shoot it down
  await page.evaluate(() => go(marshFlight({ round: 4 })));
  s = await until((x) => x.phase === 'special', 5000);
  let shots = 0;
  const t0 = Date.now();
  while (Date.now() - t0 < 30000) {
    s = await st();
    if (s.phase !== 'special' || s.special.state === 'down') break;
    if (s.special.shells > 0 && s.special.state !== 'enter') {
      const h = s.special.head;
      if (h.x > 10 && h.x < 950 && h.y > 10) { await page.mouse.click(h.x, h.y); shots += 1; }
    }
    await sleep(120);
  }
  s = await st();
  check('head shots bring the emu down', s.special && s.special.state === 'down', shots + ' shots, hp ' + (s.special && s.special.hp));
  await sleep(600); await page.screenshot({ path: out + '/emu-down.png' });
  s = await until((x) => x.phase === 'intro' && x.round === 5, 8000);
  check('then round 5 (ducks)', s.round === 5 && s.kind === 'ducks', 'score ' + s.score);

  // 3. ghosts
  await page.evaluate(() => go(marshFlight({ round: 8, bagged: 9 })));
  s = await until((x) => x.phase === 'special', 5000);
  check('round 8 is the ghost round', s.special && s.special.kind === 'ghost' && s.special.total === 9, s.special && 'total ' + s.special.total);
  s = await until((x) => x.special && x.special.ghosts.some((g) => g.state === 'float' && g.solid), 6000);
  // hold the stream on the nearest solid ghost, following it
  let held = false, pic = false;
  const t1 = Date.now();
  while (Date.now() - t1 < 20000) {
    s = await st();
    if (s.phase !== 'special' || s.special.trapped >= 3) break;
    const g = s.special.ghosts.find((g) => (g.state === 'float' || g.state === 'swoop') && g.solid);
    if (g && !s.special.overheat) {
      await page.mouse.move(g.x, g.y);
      if (!held) { await page.mouse.down(); held = true; }
    } else if (held) { await page.mouse.up(); held = false; }
    if (held && !pic && Date.now() - t1 > 700) { await page.screenshot({ path: out + '/ghost-stream.png' }); pic = true; }
    await sleep(40);
  }
  if (held) await page.mouse.up();
  s = await st();
  check('a held stream traps ghosts', s.special && s.special.trapped >= 3, s.special && 'trapped ' + s.special.trapped + ', heat ' + s.special.heat.toFixed(2));
  // single clicks (one flash per pull)
  await sleep(1500);
  s = await st();
  const before = s.special.trapped;
  const t2 = Date.now();
  while (Date.now() - t2 < 15000) {
    s = await st();
    if (s.phase !== 'special' || s.special.trapped > before) break;
    const g = s.special.ghosts.find((g) => g.state === 'float' && g.solid);
    if (g && !s.special.overheat) await page.mouse.click(g.x, g.y);
    await sleep(250);
  }
  s = await st();
  check('single shots trap a ghost too', s.special && s.special.trapped > before);
  // wait out the rest: the round ends and round 9 starts
  s = await until((x) => x.round === 9, 70000);
  check('ghost round ends, round 9 next', s.round === 9);

  check('no page errors', errors.length === 0, errors.join(' | '));
  await browser.close();
  process.exit(fails ? 1 : 0);
})();
