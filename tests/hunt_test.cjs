// Deer Season, headless: sight-in works out and saves the scope offset (flyers dropped), shots and
// buttons are moved by it, kill / injured / miss come out right on screen both ways round, bullet drop
// and lead are applied, wrong animals are called out, a whole hunt runs to its results.
//   NODE_PATH=~/AIML/artillery-vr/node_modules node tests/hunt_test.cjs http://localhost:8462/?mouse=1 OUTDIR
const puppeteer = require('puppeteer-core');
const url = process.argv[2] || 'http://localhost:8462/?mouse=1', out = process.argv[3] || '.';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, ok, info) => { results.push(!!ok); console.log((ok ? 'ok   ' : 'FAIL ') + name + (info !== undefined ? '  ' + info : '')); };

(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new' });
  const errors = [];
  const open = async () => { // each part on its own page, with its own settings, so they can run together
    const page = await (await browser.createBrowserContext()).newPage();
    await page.setViewport({ width: 960, height: 540 });
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('response', (r) => { if (r.status() >= 400) errors.push(r.status() + ' ' + r.url()); });
    await page.goto(url); await sleep(800);
    page.st = () => page.evaluate(() => scene.debug());
    page.until = async (fn, ms) => { for (let t = 0; t < ms; t += 50) { const s = await page.st(); if (fn(s)) return s; await sleep(50); } return null; };
    page.hunt = async (o) => {
      await page.evaluate((o) => { Object.assign(huntPrefs, { rifle: '270', game: 'whitetail', range: 'mid', zoom: 3 }, o); go(deerSeason()); }, o || {});
      return page.until((s) => s.phase === 'watch', 8000);
    };
    // put an animal up, shoot it (at its best spot, or a point on it in inches from there), wait for the verdict
    page.take = async (set, dx, dy, name) => {
      await page.evaluate((set) => scene._set(set), set);
      await page.waitForFunction(() => huntLoaded()); await sleep(250);
      await page.evaluate((set, dx, dy) => { const d = scene.debug(), rig = HUNT_RIGS[d.a.species][d.a.pose], a = huntAim(d.a.species, d.a.pose) || rig.c, k = rig.s / HUNT_KINDS[d.a.species].size;
        const drop = huntAt(HUNT_RIFLES[huntPrefs.rifle], d.a.yd).path * d.a.inch, o = scene.aimOffset(), [x, y] = scene._at(a[0] + dx * k, a[1] - dy * k);
        shot(x - o.x * W, y + (set.noHold ? 0 : drop) - o.y * H, 0); }, set, dx || 0, dy || 0);
      const s = await page.until((s) => s.phase === 'review', 20000); // (after a miss it may stop, then walk off)
      if (name) { await sleep(100); await page.screenshot({ path: `${out}/hunt_${name}.png` }); }
      return s;
    };
    return page;
  };

  const sight = async () => {
    const page = await open();
    await page.evaluate(() => go(huntSetup()));
    await page.screenshot({ path: out + '/hunt_setup.png' });
    await page.evaluate(() => go(huntSightIn()));
    // the laser lands 26 px low and 5 right, with some wobble, and one shot is yanked
    await page.evaluate(() => { for (let i = 0; i < 9; i++) shot(W / 2 + 5 + 3 * Math.sin(i * 2.4), H * 0.45 + 26 + 3 * Math.cos(i * 2.4), 0); });
    await page.screenshot({ path: out + '/hunt_sight.png' });
    await page.evaluate(() => shot(W / 2 - 50, H * 0.45 - 45, 0));
    let s = await page.st();
    check('sight-in averages ten shots and drops the flyer', s.result && s.result.used === 9 && Math.abs(s.result.x * 960 + 5) < 1 && Math.abs(s.result.y * 540 + 26) < 1, JSON.stringify(s.result));
    await page.evaluate(() => shot(W / 2 + 5, H * 0.45 + 26, 0)); await sleep(100);
    const gap = await page.evaluate(() => huntGap(scene.debug().result));
    check('and says the laser lands low and right', gap === '2.6" low, 0.5" right', gap);
    await page.screenshot({ path: out + '/hunt_sight_done.png' });
    // Save, shot through the scope: the laser lands low and right of the button's middle
    await page.evaluate(() => { const b = buttonsOf(scene).find((b) => b.label === 'Save'); shot(b.cx * W + 5, b.cy * H + 26, 0); });
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('hunt.scope')));
    check('a scoped shot presses Save, and it is stored', saved && saved.set && Math.abs(saved.y * 540 + 26) < 1, JSON.stringify(saved));
    await page.reload(); await sleep(800);
    check('the offset is remembered after a reload', await page.evaluate(() => huntOffset().y * 540 < -25));
    await page.hunt();
    s = await page.take({ species: 'deer', pose: 'broadside', yd: 80, dir: 1 });
    check('with the offset, a scoped shot on the mark kills', s && s.shots[0].result === 'kill' && Math.hypot(...s.shots[0].off) < 0.3, s && JSON.stringify(s.shots[0]));
    check('other games are not moved by it', await page.evaluate(() => { go(bullseye()); return !scene.aimOffset; }));
  };

  const shots = async () => {
    const page = await open();
    await page.hunt();
    let s = await page.take({ species: 'deer', pose: 'broadside', yd: 90, dir: 1 }, 0, 0, 'kill');
    check('best spot: kill', s && s.shots[0].result === 'kill' && s.log.length === 1, s && s.shots[0].id);
    await page.evaluate(() => buttonsOf(scene)[0].action());
    s = await page.take({ species: 'deer', pose: 'quarter_away', yd: 60, dir: -1 }, -12, 0, 'injured');
    check('a foot too far back, facing left: injured', s && s.shots[0].result === 'injured' && Math.abs(s.shots[0].off[0] + 12) < 0.3, s && JSON.stringify(s.shots[0]));
    await page.evaluate(() => buttonsOf(scene)[0].action());
    s = await page.take({ species: 'deer', pose: 'broadside', yd: 90, dir: 1 }, 0, 30);
    check('over its back: miss', s && s.shots[0].result === 'miss', s && s.shots[0].id);
    await page.hunt({ rifle: '3030' });
    s = await page.take({ species: 'deer', pose: 'broadside', yd: 230, dir: 1, noHold: true }, 0, 0, 'drop');
    check('.30-30 at 230 yd held dead on lands about a foot low', s && s.shots[0].off[1] < -10 && s.shots[0].off[1] > -15 && s.shots[0].result !== 'kill', s && JSON.stringify(s.shots[0].off));
  };

  const kinds = async () => {
    const page = await open();
    await page.hunt({ game: 'antlerless' });
    let s = await page.take({ species: 'spike', pose: 'broadside', yd: 70, dir: 1 }, 0, 0, 'spike');
    check('a spike is off limits, however good the shot', s && s.shots[0].result === 'kill' && s.log[0].legal === false);
    await page.evaluate(() => buttonsOf(scene)[0].action());
    s = await page.until((s) => s.phase === 'watch', 3000);
    check('a wrong animal is not counted as a clean kill', await page.evaluate(() => scene.debug().log.filter((l) => l.legal && l.first === 'kill').length === 0));
    for (const [game, bad] of [['antlerless', 'deer,spike'], ['whitetail', 'spike'], ['all', 'spike'], ['buck', 'doe,spike']]) {
      const got = await page.evaluate((g) => Array.from(new Set(HUNT_GAMES[g].mix)).filter((k) => !HUNT_GAMES[g].want.includes(k)).sort().join(), game);
      check(`hunting ${game}: off limits are ${bad}`, got === bad, got);
    }
    // let one go: walk it off
    await page.evaluate(() => { scene._set({ species: 'button', pose: 'walk', yd: 60, dir: 1 }); });
    s = await page.until((s) => s.phase === 'review', 15000);
    await page.screenshot({ path: out + '/hunt_pass.png' });
    check('one that walks away unshot is let go', s && s.log[s.log.length - 1].result === 'pass');
  };

  const letgo = async () => { // the Let it go button, shot like any other
    const page = await open();
    await page.hunt({ game: 'antlerless' });
    const press = () => page.evaluate(() => { const b = buttonsOf(scene).find((b) => b.label === 'Let it go'); if (b) shot(b.cx * W, b.cy * H, 0); return !!b; });
    await page.evaluate(() => scene._set({ species: 'spike', pose: 'broadside', yd: 70, dir: 1 }));
    const had = await press(); await sleep(150);
    let s = await page.st();
    await page.screenshot({ path: out + '/hunt_letgo.png' });
    check('letting a spike go brings the next animal straight on', had && s.phase === 'watch' && s.n === 2 && s.log[0].result === 'pass' && !s.log[0].legal && !s.shots.length, `${s.phase} ${s.n}`);
    await page.evaluate(() => scene._set({ species: 'doe', pose: 'broadside', yd: 70, dir: 1 }));
    await press(); await sleep(100); s = await page.st();
    check('letting a doe go shows what you passed on', s.phase === 'review' && s.log[1].result === 'pass' && s.log[1].legal);
    await page.evaluate(() => buttonsOf(scene)[0].action());
    await page.evaluate(() => { scene._set({ species: 'doe', pose: 'broadside', yd: 70, dir: 1 }); }); await sleep(250);
    await page.evaluate(() => { const [x, y] = scene._at(20, 400); shot(x, y, 0); });
    check('no letting go once you have shot', !(await press()));
    await page.evaluate(() => { go(deerSeason()); }); await page.until((s) => s.phase === 'watch', 5000);
    for (let i = 0; i < 10; i++) { await page.evaluate(() => scene._set({ species: 'spike', pose: 'broadside' })); await press(); }
    s = await page.st();
    check('letting the tenth go ends the hunt', s.phase === 'over' && s.log.length === 10, `${s.phase} ${s.log.length}`);
  };

  const looks = async () => { // pictures of every animal through the binoculars, and a running shot
    const page = await open();
    await page.hunt({ zoom: 3, game: 'all' });
    for (const sp of ['deer', 'spike', 'button', 'shed', 'doe', 'fallow', 'axis', 'hog']) {
      await page.evaluate((sp) => scene._set({ species: sp, pose: 'broadside', yd: 75, dir: 1 }), sp);
      await page.waitForFunction(() => huntLoaded()); await sleep(150);
      await page.screenshot({ path: `${out}/hunt_see_${sp}.png` });
    }
    const n0 = (await page.st()).shots.length;
    await page.evaluate(() => shot(W * 0.125, H * 0.235, 0));
    check('a shot at the binoculars does not count', (await page.st()).shots.length === n0);
    await page.evaluate(() => { scene._set({ species: 'deer', pose: 'broadside', yd: 75, dir: 1 }); });
    await sleep(200);
    await page.evaluate(() => { const [x, y] = scene._at(20, 400); shot(x, y + 5, 0); }); // hits a hind leg: it runs
    let s = await page.until((s) => s.a.state === 'run', 3000);
    check('a leg hit: injured, and it runs', s && s.shots[0].result === 'injured' && s.shots[0].id === 'leg', s && JSON.stringify(s.shots[0]));
    await sleep(120); await page.evaluate(() => { const r = HUNT_RIGS.deer.run, [x, y] = scene._at(...r.c); shot(x, y, 0); });
    s = await page.st();
    check('a second shot at a runner needs lead', s.shots.length === 2 && s.shots[1].lead > 8, JSON.stringify(s.shots[1]));
    s = await page.until((s) => s.phase === 'review', 6000); await sleep(100);
    await page.screenshot({ path: out + '/hunt_two.png' });
  };

  const stun = async () => { // knocked down, not killed
    const page = await open();
    const at = (pose, name, dx) => page.evaluate((pose, name, dx) => { const d = scene.debug(), rig = HUNT_RIGS[d.a.species][pose], p = name === 'c' ? rig.c : rig[name];
      const [x, y] = scene._at(p[0] + dx * rig.s, p[1]); shot(x, y + huntAt(HUNT_RIFLES[huntPrefs.rifle], d.a.yd).path * d.a.inch, 0); }, pose, name, dx);
    const up = async (o) => { await page.hunt({ game: 'hog' }); await page.evaluate((o) => scene._set(o), Object.assign({ species: 'hog', pose: 'broadside', yd: 70, dir: 1 }, o)); await page.waitForFunction(() => huntLoaded()); await sleep(250); };
    await up(); await at('broadside', 'brain', 3);
    let s = await page.until((s) => s.a.state === 'down', 2000);
    check('a .270 at the edge of the skull knocks a hog down, alive', s && s.a.alive && s.shots[0].id === 'stunned', s && JSON.stringify(s.shots[0]));
    await sleep(900); await page.screenshot({ path: out + '/hunt_stunned.png' });
    await at('down', 'chest', 0);
    s = await page.until((s) => s.phase === 'review', 5000); await sleep(100);
    await page.screenshot({ path: out + '/hunt_followup.png' });
    check('a follow-up in the chest finishes it', s && s.shots.length === 2 && s.log[0].result === 'kill' && s.log[0].first === 'injured', s && JSON.stringify(s.log));
    await up({ dir: -1 }); await at('broadside', 'brain', 3); await page.until((s) => s.a.alive, 2000);
    s = await page.until((s) => s.a.state === 'run', 8000);
    check('left alone, it gets up and runs', s && s.a.pose === 'run' && s.a.pace < 1);
    s = await page.until((s) => s.phase === 'review', 8000); await sleep(100);
    await page.screenshot({ path: out + '/hunt_gotup.png' });
    check('and counts as injured', s && s.log[0].result === 'injured');
  };
  const dropped = async () => {
    const page = await open();
    await page.hunt({ game: 'hog' });
    let s = await page.evaluate(() => { scene._set({ species: 'hog', pose: 'broadside', yd: 70, dir: 1 }); return 1; });
    await page.waitForFunction(() => huntLoaded()); await sleep(250);
    const hit = (f) => page.evaluate((f) => { const d = scene.debug(), rig = HUNT_RIGS.hog[d.a.pose], p = f === 'skull' ? [rig.brain[0] + 2.2 * rig.s, rig.brain[1]] : f === 'lumbar' ? huntProject(rig, [-16, 5.6, 0], false) : rig.chest;
      const [x, y] = scene._at(...p); shot(x, y + huntAt(HUNT_RIFLES['270'], d.a.yd).path * d.a.inch, 0); }, f);
    await hit('skull');
    s = await page.until((s) => s.phase === 'review', 5000);
    check('beside the brain: dead where it stood', s && s.shots[0].id === 'skull' && s.log[0].result === 'kill', s && JSON.stringify(s.shots[0]));
    await page.evaluate(() => { buttonsOf(scene)[0].action(); scene._set({ species: 'hog', pose: 'broadside', yd: 70, dir: 1 }); }); await sleep(250);
    await hit('lumbar');
    s = await page.until((s) => s.a.state === 'down', 2000);
    check('a broken back: down but alive', s && s.a.alive && s.shots[0].id === 'lumbar', s && JSON.stringify(s.shots[0]));
    await sleep(400); await hit('chest');
    s = await page.until((s) => s.phase === 'review', 5000);
    check('and it can be finished', s && s.log[1].result === 'kill');
  };

  const whole = async () => { // ten animals, start to results
    const page = await open();
    await page.hunt({ game: 'whitetail' });
    for (let i = 0; i < 10; i++) {
      const legal = (await page.st()).a.legal;
      await page.evaluate((l) => scene._set({ pose: l ? 'broadside' : 'run', dir: 1, yd: 60 }), legal);
      if (legal) await page.take({ pose: 'broadside', yd: 60, dir: 1 });
      else { await page.evaluate(() => { scene._set({ pose: 'walk', dir: 1, yd: 26 }); }); await page.until((s) => s.phase === 'review', 15000); }
      await page.evaluate(() => buttonsOf(scene)[0].action());
    }
    const s = await page.until((s) => s.phase === 'over', 3000);
    await sleep(100); await page.screenshot({ path: out + '/hunt_over.png' });
    check('ten animals, then the results', s && s.log.length === 10 && s.log.every((l) => (l.legal ? l.result === 'kill' : l.result === 'pass')), s && s.log.map((l) => l.species + ':' + l.result).join(' '));
  };

  await Promise.all([sight(), shots(), kinds(), letgo(), looks(), stun(), dropped(), whole()]);
  check('no page errors', !errors.length, errors.slice(0, 5).join(' | '));
  await browser.close();
  console.log(results.every(Boolean) ? 'all passed' : results.filter((r) => !r).length + ' failed');
  process.exit(results.every(Boolean) ? 0 : 1);
})().catch((e) => { console.log('FAIL', e.stack); process.exit(1); });
