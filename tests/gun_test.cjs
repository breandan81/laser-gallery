// The trainer gun's messages (UDP broadcasts), faked over UDP to the local server
// (tests/local_server.sh listens for the gun on 8463): its mag-release button reloads Siege
// Breaker's pistol, and a selector change shows as a toast.
//   NODE_PATH=~/AIML/artillery-vr/node_modules node tests/gun_test.cjs [url] [gun udp port]
const puppeteer = require('puppeteer-core');
const dgram = require('dgram');
const url = process.argv[2] || 'http://localhost:8462/?mouse=1';
const port = +(process.argv[3] || 8463);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (name, ok, info) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (info ? '  ' + info : '')); if (!ok) fails += 1; };
const udp = dgram.createSocket('udp4');
const gunSays = (obj) => new Promise((r) => udp.send(JSON.stringify(obj), port, '127.0.0.1', r));

(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new' });
  const page = await browser.newPage();
  await page.setViewport({ width: 960, height: 540 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  await sleep(1500);
  await page.keyboard.press('Enter');
  await sleep(800);
  const st = () => page.evaluate(() => scene.debug());
  const until = async (fn, ms) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const s = await st(); if (fn(s)) return s; await sleep(60); } return st(); };

  await gunSays({ gun: 'mode', mode: 'semi' });
  await sleep(300);
  check('first mode report is noted quietly', await page.evaluate(() => gun.mode === 'semi' && !toast));
  await gunSays({ gun: 'mode', mode: 'auto' });
  await sleep(300);
  const t = await page.evaluate(() => toast && toast.text);
  check('a selector change shows', t === 'Selector: AUTO', t);

  await page.evaluate(() => go(siegeBreaker()));
  let s = await until((x) => x.phase === 'fight', 8000);
  const full = s.mag;
  for (let i = 0; i < 3; i++) { await page.mouse.click(480, 60); await sleep(150); }
  s = await st();
  check('shots use rounds', s.mag === full - 3, 'mag ' + s.mag + ' of ' + full);
  await gunSays({ gun: 'reload' });
  s = await until((x) => x.mag === full, 1500);
  check('the mag-release button reloads', s.mag === full, 'mag ' + s.mag);
  await gunSays({ gun: 'bogus' }); await gunSays('not json');
  await sleep(200);
  check('no page errors', errors.length === 0, errors.join(' | '));
  udp.close();
  await browser.close();
  process.exit(fails ? 1 : 0);
})();
