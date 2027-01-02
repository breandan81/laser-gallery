// Siege Breaker, headless: screenshots each stage and checks the rules by firing shot()s at what's
// on screen: thugs drop, hostages cost a life, barrels explode and take thugs with them, power-ups
// change the gun, an empty pistol reloads on the next pull or the Reload button, the boss goes down, no page errors.
//   NODE_PATH=~/AIML/artillery-vr/node_modules node tests/siege_test.cjs http://localhost:8462/ OUTDIR
const puppeteer = require('puppeteer-core');
const url = process.argv[2] || 'http://localhost:8462/';
const out = process.argv[3] || '.';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, ok, info) => { results.push(ok); console.log((ok ? 'ok   ' : 'FAIL ') + name + (info ? '  ' + info : '')); };

(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new' });
  const errors = [];
  const open = async () => {
    const page = await (await browser.createBrowserContext()).newPage();
    await page.setViewport({ width: 960, height: 540 });
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(url);
    await sleep(1500);
    while ((await page.evaluate(() => (go(siegeBreaker()), scene.debug().loaded))) < 7) await sleep(300); // all actors loaded
    return { page, st: () => page.evaluate(() => scene.debug()), fire: (x, y) => page.evaluate((x, y) => shot(x, y, 0), x, y) };
  };
  // aim on the figure's centre line, v of the way down from the top of its head
  const centre = (e, v) => [e.ax, e.feetY - e.standH * (1 - (v == null ? 0.35 : v))];
  // the later stages (beach, kitchen, garage, marina + the boss again): play each through, shooting
  // whatever thug is up (and the boss), never a hostage
  const playStage = async ({ page, st, fire }, n) => {
    await page.evaluate((n) => { scene._skipTo(n); scene._lives(99); }, n);
    while ((await st()).phase !== 'fight') await sleep(100);
    let s;
    const t0 = Date.now();
    while (Date.now() - t0 < 90000) {
      s = await st();
      if (s.phase !== 'fight') break;
      if (s.weapon === 'pistol' && s.mag === 0) await fire(0.88 * 960, 0.93 * 540);
      const e = s.ents.find((e) => (e.kind === 'thug' || e.kind === 'boss') && (e.state === 'aim' || e.state === 'fire' || e.state === 'up'))
        || s.ents.find((e) => e.kind === 'boss' && e.state !== 'down');
      if (e) await fire(...centre(e, e.kind === 'boss' ? 0.4 : 0.25));
      await sleep(e ? 120 : 80);
    }
    if (n === 4) await page.screenshot({ path: out + '/siege_kitchen.png' });
    s = await st();
    check('stage ' + (n + 1) + ' can be cleared', n < 6 ? s.phase === 'clear' : s.phase === 'clear' || s.phase === 'win',
      'phase ' + s.phase + ' kills ' + s.kills + ' lives ' + s.lives);
    return s;
  };
  // the beach, kitchen and garage each get a window of their own, alongside the rest
  const others = Promise.all([3, 4, 5].map(async (n) => playStage(await open(), n)));
  const { page, st, fire } = await open();
  while ((await st()).phase !== 'fight') await sleep(100);
  await sleep(2500);
  await page.screenshot({ path: out + '/siege_lobby.png' });

  // shoot a thug that's up and aiming (body, then check it dropped)
  let s, thug;
  for (let i = 0; i < 60 && !thug; i++) { s = await st(); thug = s.ents.find((e) => e.kind === 'thug' && e.state === 'aim'); if (!thug) await sleep(100); }
  check('a thug comes up and aims', !!thug);
  if (thug) {
    const k0 = s.kills;
    await fire(...centre(thug, 0.3));
    s = await st();
    check('shooting a thug drops him', s.kills === k0 + 1, 'kills ' + s.kills + ' mag ' + s.mag);
  }
  // barrel: explode it, it's gone
  const barrel = s.props.find((p) => p.kind === 'barrel' && p.alive);
  await fire(barrel.x + barrel.w / 2, barrel.y + barrel.h * 0.5);
  await sleep(200);
  s = await st();
  check('a barrel explodes', s.props.filter((p) => p.kind === 'barrel' && !p.alive).length >= 1);
  await page.screenshot({ path: out + '/siege_boom.png' });
  // empty the pistol into the sky, then it clicks, then Reload
  while ((await st()).mag > 0) await fire(480, 120);
  s = await st();
  check('pistol runs dry', s.mag === 0);
  await fire(0.2 * 960, 0.3 * 540); // pulling the trigger on an empty gun reloads it
  s = await st();
  check('empty trigger pull reloads', s.mag === 6, 'mag ' + s.mag);
  await fire(0.2 * 960, 0.3 * 540);
  await fire(0.88 * 960, 0.93 * 540); // the Reload button
  s = await st();
  check('Reload refills', s.mag === 6);
  // a runner hostage: shoot her, lose a life
  await page.evaluate(() => { scene._skipTo(0); scene._lives(99); });
  while ((await st()).phase !== 'fight') await sleep(100);
  const lives0 = (await st()).lives;
  let host;
  for (let i = 0; i < 150 && !host; i++) {
    s = await st(); host = s.ents.find((e) => e.kind === 'hostage' && e.x + e.w / 2 > 100 && e.x + e.w / 2 < 860);
    if (!host) await sleep(100);
  }
  if (host) {
    await page.screenshot({ path: out + '/siege_hostage.png' });
    await fire(...centre(host, 0.45));
    s = await st();
    check('shooting a hostage costs a life', s.lives === lives0 - 1 || s.lives < lives0, 'lives ' + lives0 + ' -> ' + s.lives);
  } else check('a hostage runs across', false);
  // power-ups: drop a shotgun and grenades, shoot them
  await page.evaluate(() => scene._drop('shotgun', 0.5, 0.3));
  await fire(480, 0.3 * 540);
  s = await st();
  check('shotgun power-up', s.weapon === 'shotgun' && s.special === 10, s.weapon + ' ' + s.special);
  await page.evaluate(() => scene._drop('grenade', 0.4, 0.3));
  await fire(0.4 * 960, 0.3 * 540);
  s = await st();
  check('grenade power-up', s.weapon === 'grenade' && s.special === 3, s.weapon + ' ' + s.special);
  // machine gun: one round per pull, then a beam held on keeps firing (~11 a second) where the dot is
  await page.evaluate(() => scene._drop('mgun', 0.6, 0.3));
  await fire(0.6 * 960, 0.3 * 540);
  s = await st();
  check('machine-gun power-up', s.weapon === 'mgun' && s.special === 80, s.weapon + ' ' + s.special);
  const sh0 = s.shots;
  await fire(300, 200);
  const t0 = Date.now();
  while (Date.now() - t0 < 1000) { await page.evaluate(() => beam(300 + Math.random() * 40, 200, 0)); await sleep(33); }
  s = await st();
  check('holding the beam fires the machine gun', s.shots - sh0 >= 9 && s.shots - sh0 <= 14, (s.shots - sh0) + ' rounds in 1 s');
  await page.screenshot({ path: out + '/siege_mgun.png' });
  await page.evaluate(() => { for (let n = scene.debug().special; n > 0; n--) scene.shot(300, 200, 0); });
  s = await st();
  check('out of rounds: back to the pistol', s.weapon === 'pistol' && s.mag === 6, s.weapon + ' mag ' + s.mag);
  await page.evaluate(() => beam(300, 200, 0));
  check('a held beam does nothing with the pistol', (await st()).mag === 6);

  // pool deck and roof screenshots, and the boss
  await page.evaluate(() => { scene._skipTo(1); });
  while ((await st()).phase !== 'fight') await sleep(100);
  await sleep(3000);
  await page.screenshot({ path: out + '/siege_pool.png' });
  await page.evaluate(() => { scene._skipTo(2); scene._lives(99); }); // the test doesn't fight the boss's henchmen
  while ((await st()).phase !== 'fight') await sleep(100);
  await sleep(2500);
  await page.screenshot({ path: out + '/siege_roof.png' });
  let boss;
  for (let i = 0; i < 100; i++) {
    s = await st(); boss = s.ents.find((e) => e.kind === 'boss');
    if (!boss || s.phase !== 'fight') break;
    if (s.mag === 0) await fire(0.88 * 960, 0.93 * 540);
    await fire(...centre(boss, 0.4));
    await sleep(60);
  }
  await sleep(2000);
  s = await st();
  check('the boss goes down', !s.ents.some((e) => e.kind === 'boss'), 'phase ' + s.phase + ' lives ' + s.lives);

  s = await playStage({ page, st, fire }, 6);
  for (let i = 0; i < 60 && s.phase !== 'win'; i++) { await sleep(100); s = await st(); }
  check('the marina boss wins the game', s.phase === 'win', 'phase ' + s.phase);
  // game over on a later stage offers Continue from there
  await page.evaluate(() => { scene._skipTo(4); scene._lives(1); });
  for (let i = 0; i < 600 && (await st()).phase !== 'over'; i++) await sleep(100);
  const labels = await page.evaluate(() => scene.buttons().map((b) => b.label));
  check('game over offers Continue', labels.includes('Continue: stage 5'), labels.join(', '));
  await page.evaluate(() => scene.buttons().find((b) => b.label.startsWith('Continue')).action());
  s = await st();
  check('Continue starts at that stage, with its hearts', s.stage === 4 && s.lives === 7 && s.score === 0, 'stage ' + s.stage + ' lives ' + s.lives);
  // hearts are topped up as each stage starts: 5 5 6 6 7 7 8 (never taken away)
  const tops = [];
  for (let n = 0; n < 7; n++) { await page.evaluate((n) => { scene._lives(2); scene._skipTo(n); }, n); tops.push((await st()).lives); }
  check('each stage tops the hearts up', tops.join(' ') === '5 5 6 6 7 7 8', tops.join(' '));
  await page.evaluate(() => { scene._lives(9); scene._skipTo(3); });
  check('more hearts than the top-up are kept', (await st()).lives === 9);
  await page.evaluate(() => { scene._lives(8); scene._skipTo(6); });
  await sleep(3500);
  await page.screenshot({ path: out + '/siege_hearts.png' });
  await others;
  check('no page errors', !errors.length, errors.join(' | '));
  await browser.close();
  process.exit(results.every(Boolean) ? 0 : 1);
})().catch((e) => { console.log('FAIL', e.stack); process.exit(1); });
