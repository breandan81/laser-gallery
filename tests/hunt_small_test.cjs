// Small Game, headless: head and chest are clean in every pose both ways round, the rump hurts, ears and
// tails do nothing, a squirrel falls out of the tree, the scope choice is its own, a whole round runs.
//   NODE_PATH=~/AIML/artillery-vr/node_modules node tests/hunt_small_test.cjs http://localhost:8462/?mouse=1 OUTDIR
const puppeteer = require('puppeteer-core');
const url = process.argv[2] || 'http://localhost:8462/?mouse=1', out = process.argv[3] || '.';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, ok, info) => { results.push(!!ok); console.log((ok ? 'ok   ' : 'FAIL ') + name + (info !== undefined ? '  ' + info : '')); };
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new' });
  const errors = [];
  const open = async () => {
    const page = await (await browser.createBrowserContext()).newPage();
    await page.setViewport({ width: 960, height: 540 });
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('response', (r) => { if (r.status() >= 400) errors.push(r.status() + ' ' + r.url()); });
    await page.goto(url); await sleep(800);
    page.until = async (fn, ms) => { for (let t = 0; t < ms; t += 40) { const s = await page.evaluate(() => scene.debug()); if (fn(s)) return s; await sleep(40); } return null; };
    page.start = async () => { await page.evaluate(() => go(smallGame())); return page.until((s) => s.phase === 'watch', 8000); };
    return page;
  };
  const aim = async () => {
    const page = await open();
    await page.evaluate(() => go(menuScene)); await sleep(100); await page.screenshot({ path: out + '/small_menu.png' });
    check('it is on the menu', await page.evaluate(() => { const b = buttonsOf(scene).find((b) => b.label === 'Small Game'); if (b) b.action(); return !!b; }));
    await sleep(100); await page.screenshot({ path: out + '/small_setup.png' });
    await page.start();
    const bad = [];
    const poses = await page.evaluate(() => Object.entries(SMALL_RIGS).flatMap(([k, r]) => Object.keys(r).filter((p) => p !== 'down').map((p) => [k, p])));
    for (const [kind, pose] of poses) for (const dir of [1, -1]) for (const part of ['head', 'chest']) {
      await page.evaluate(() => go(smallGame())); await page.until((s) => s.phase === 'watch', 5000);
      await page.evaluate((o) => scene._set(o), { kind, pose, dir }); await sleep(60);
      if (dir === 1 && part === 'head') await page.screenshot({ path: `${out}/small_${kind}_${pose}.png` });
      const s = await page.evaluate((kind, pose, part) => { const [x, y] = scene._hold(SMALL_RIGS[kind][pose][part]); shot(x, y, 0); return scene.debug(); }, kind, pose, part);
      if (!s.shots[0] || s.shots[0].what !== part || s.a.state !== 'down') bad.push(`${kind} ${pose} ${dir} ${part}: ${JSON.stringify(s.shots)}`);
    }
    check(`head and chest are clean in all ${poses.length} poses, both ways round`, !bad.length, bad.slice(0, 3).join('; '));
  };
  const other = async () => {
    const page = await open();
    const hit = async (o, p) => { await page.start(); await page.evaluate((o) => scene._set(o), o); await sleep(80); return page.evaluate((p) => { const [x, y] = scene._hold(p); shot(x, y, 0); return scene.debug(); }, p); };
    let s = await hit({ kind: 'rabbit', pose: 'sit' }, [90, 300]);
    check('a rabbit hit in the rump is hurt and runs', s.shots[0].what === 'hurt' && s.a.state === 'bolt', JSON.stringify(s.shots));
    s = await page.until((s) => s.phase === 'review', 4000); await sleep(80);
    await page.screenshot({ path: out + '/small_hurt.png' });
    check('then it shows where to aim', s && s.log[0] === 'hurt');
    s = await hit({ kind: 'rabbit', pose: 'sit' }, [378, 40]); check('an ear does no harm', s.shots[0].what === 'fur');
    s = await hit({ kind: 'squirrel', pose: 'ground' }, [150, 90]); check('nor does a tail', s.shots[0].what === 'fur', JSON.stringify(s.shots));
    s = await hit({ kind: 'rabbit', pose: 'feed' }, [-200, 100]); check('beside it is a miss', s.shots[0].what === 'miss');
    s = await page.until((s) => s.n === 2, 4000); check('a miss goes on to the next one by itself', s && s.log[0] === 'miss');
    s = await hit({ kind: 'squirrel', pose: 'climb', where: 'tree', y: 0.45 }, [127, 140]);
    const fell = await page.until((s) => s.n === 1 && s.a.state === 'down' && s.a.y === s.a.ground, 1500);
    check('a squirrel hit in the tree drops to the ground', !!fell);
  };
  const scope = async () => {
    const page = await open();
    const r = await page.evaluate(() => { Object.assign(huntScope, { x: 0, y: -0.05, set: true, on: true }); go(smallSetup());
      const on = scene.aimOffset().y; buttonsOf(scene).find((b) => b.label.startsWith('Aim')).action(); const off = scene.aimOffset().y; return { on, off, deer: huntOffset().y }; });
    check('plain laser here leaves the deer scope alone', r.on === -0.05 && r.off === 0 && r.deer === -0.05, JSON.stringify(r));
  };
  const swarm = async () => {
    const page = await open();
    await page.evaluate(() => { Object.assign(huntScope, { x: 0, y: -0.05, set: true, on: true }); go(smallSetup()); buttonsOf(scene).find((b) => b.label.startsWith('Gun')).action(); });
    await sleep(80); await page.screenshot({ path: out + '/small_mg_setup.png' });
    await page.evaluate(() => buttonsOf(scene).find((b) => b.label === 'Start').action());
    let s = await page.until((s) => s.phase === 'play', 8000);
    check('machine gun: starts with several at once', s && s.herd.length >= 3);
    // a gun that only flashes: one pull, a burst of four
    await page.evaluate(() => shot(W / 2, H * 0.2, 0)); await sleep(700);
    s = await page.evaluate(() => scene.debug());
    check('one flash fires a burst of four', s.fired === 4, s.fired);
    // a laser held on, 30 frames a second, through the scope
    await page.evaluate(() => { const f = scene.debug().fired; window.t0 = performance.now(); window.f0 = f; window.hold = setInterval(() => { if (scene.debug().phase !== 'play') return; const h = scene.debug().herd.filter((a) => a.state !== 'down' && a.x > 0.05 * W && a.x < 0.95 * W); const a = h[0] || { x: W / 2, y: H * 0.2 }; beam(a.x, a.y - scene.aimOffset().y * H, 0); }, 33); });
    await sleep(6000); await page.screenshot({ path: out + '/small_mg.png' });
    const r = await page.evaluate(() => ({ per: (scene.debug().fired - window.f0) / ((performance.now() - window.t0) / 1000), s: scene.debug() }));
    check('held on, it fires 7 to 11.5 rounds a second', r.per > 7 && r.per < 11.5, r.per.toFixed(1));
    check('and brings them down, aimed through the scope', r.s.got >= 5, `${r.s.got} in 6 s`);
    await page.evaluate(() => { clearInterval(window.hold); scene._left(0.3); });
    s = await page.until((s) => s.phase === 'over', 3000); await sleep(100);
    await page.screenshot({ path: out + '/small_mg_over.png' });
    check('time runs out and the best is kept', s && await page.evaluate(() => JSON.parse(localStorage.getItem('hunt.prefs')).smallBest[6] === scene.debug().got));
    check('and firing has stopped', await page.evaluate(() => { const f = scene.debug().fired; shot(W / 2, H / 3, 0); beam(W / 2, H / 3, 0); return scene.debug().fired === f; }));
  };
  const round = async (seed) => { // a whole round, shooting real visits where they happen
    const page = await open();
    await page.start();
    const seen = new Set();
    for (let i = 0; i < 600; i++) {
      const s = await page.evaluate(() => { const s = scene.debug();
        if (s.phase === 'review') buttonsOf(scene)[0].action();
        else if (s.phase === 'watch' && s.a.state === 'calm' && s.a.pose !== 'run' && s.a.x > 0.1 * W && s.a.x < 0.9 * W && s.a.y < s.a.ground + 1 && (s.a.where !== 'tree' || s.a.y < 0.5 * H) && !s.shots.length) { const [x, y] = scene._hold(SMALL_RIGS[s.a.kind][s.a.pose].chest); shot(x, y, 0); }
        return s; });
      if (s.phase === 'over') break;
      if (!seen.has(s.a.where) && s.shots.length) { seen.add(s.a.where); await page.screenshot({ path: `${out}/small_at_${s.a.where}.png` }); }
      await sleep(70);
    }
    const s = await page.evaluate(() => scene.debug());
    if (!seed) { await sleep(100); await page.screenshot({ path: out + '/small_over.png' }); }
    check('a whole round plays through to the results', s.phase === 'over' && s.log.length === 10 && s.log.filter((l) => l === 'clean').length >= 8, s.log.join(' '));
  };
  await Promise.all([aim(), other(), scope(), swarm(), round(0), round(1)]);
  check('no page errors', !errors.length, errors.slice(0, 4).join(' | '));
  await browser.close();
  console.log(results.every(Boolean) ? 'all passed' : results.filter((r) => !r).length + ' failed');
  process.exit(results.every(Boolean) ? 0 : 1);
})().catch((e) => { console.log('FAIL', e.stack); process.exit(1); });
