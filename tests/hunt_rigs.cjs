// Draws the Deer Season anatomy over every sprite, for checking by eye: left the organs, right what
// a hit at each point does (green kill, amber injured, blue antler). Writes OUTDIR/rigs_KIND.png
//   NODE_PATH=~/AIML/artillery-vr/node_modules node tests/hunt_rigs.cjs http://localhost:8462/ OUTDIR [3030|270] [yards] [kind]
const puppeteer = require('puppeteer-core');
const base = process.argv[2] || 'http://localhost:8462/', out = process.argv[3] || '.';
const rifle = process.argv[4] || '270', yd = +(process.argv[5] || 100);
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new' });
  await Promise.all((process.argv[6] ? [process.argv[6]] : ['deer', 'spike', 'button', 'shed', 'doe', 'fallow', 'axis', 'hog']).map(async (sp) => {
    const page = await browser.newPage();
    page.on('pageerror', (e) => console.log('page error', e.message));
    await page.goto(base + 'static/sounds.html');
    for (const f of ['hunt_place', 'hunt_model']) await page.addScriptTag({ url: base + `static/${f}.js` });
    const url = await page.evaluate(async (sp, rifle, yd) => {
      const poses = Object.keys(HUNT_RIGS[sp]).filter((p) => p !== 'down'), CW = 1000, CH = 420, cols = 2;
      const c = document.createElement('canvas'); c.width = CW * cols; c.height = CH * Math.ceil(poses.length / cols);
      const g = c.getContext('2d'); g.fillStyle = '#cdd8cd'; g.fillRect(0, 0, c.width, c.height);
      const COL = { heart: '#ff2020', vessels: '#ff70c0', lungL: '#40a0ff', lungR: '#2060ff', liver: '#a03010', gut: '#50a020' };
      for (let i = 0; i < poses.length; i++) {
        const pose = poses[i], rig = HUNT_RIGS[sp][pose], im = new Image(); im.src = `/static/art/hunt/${sp}_${pose}.webp`; await im.decode();
        const k = Math.min((CW / 2 - 10) / im.width, (CH - 26) / im.height), X = (i % cols) * CW, Y = Math.floor(i / cols) * CH + 22;
        const t = document.createElement('canvas'); t.width = im.width; t.height = im.height; const tg = t.getContext('2d'); tg.drawImage(im, 0, 0);
        const al = tg.getImageData(0, 0, im.width, im.height).data;
        g.fillStyle = '#000'; g.font = '16px sans-serif'; g.fillText(`${sp} ${pose}  ${rifle} ${yd} yd`, X + 6, Y - 6);
        g.save(); g.translate(X, Y); g.scale(k, k); g.globalAlpha = 0.6; g.drawImage(im, 0, 0); g.globalAlpha = 1;
        const a = rig.yaw * Math.PI / 180, body = HUNT_BODY[sp];
        const ell = (e, col) => { const [x, y] = huntProject(rig, e.c, false), rx = Math.hypot(e.r[0] * Math.cos(a), e.r[2] * Math.sin(a)) * rig.s; g.beginPath(); g.ellipse(x, y, rx, e.r[1] * rig.s, 0, 0, 7); g.strokeStyle = col; g.lineWidth = 3; g.stroke(); };
        const line = (ps, col, w) => { g.beginPath(); ps.forEach((p, j) => (j ? g.lineTo(...p) : g.moveTo(...p))); g.strokeStyle = col; g.lineWidth = w; g.stroke(); };
        body.hull.forEach((e) => ell(e, 'rgba(0,0,0,.25)'));
        for (const [n, es] of Object.entries(body.organs)) es.forEach((e) => ell(e, COL[n]));
        line(body.spine.map((p) => huntProject(rig, p, false)), '#fff', 6); if (rig.neck.length) line(rig.neck, '#ffd', 6);
        for (const s of body.bones) for (const m of [1, -1]) line(s.map((p) => huntProject(rig, [p[0], p[1], p[2] * m], false)), 'rgba(255,255,255,.6)', 4);
        if (rig.brain) { g.beginPath(); g.arc(...rig.brain, 1.5 * rig.s, 0, 7); g.fillStyle = '#f0f'; g.fill(); if (rig.nose) line([rig.brain, rig.nose], '#f0f', 2); }
        const aim = huntAim(sp, pose); if (aim) { line([[aim[0] - 15, aim[1]], [aim[0] + 15, aim[1]]], '#000', 3); line([[aim[0], aim[1] - 15], [aim[0], aim[1] + 15]], '#000', 3); }
        g.restore(); g.save(); g.translate(X + CW / 2, Y); g.scale(k, k); g.globalAlpha = 0.5; g.drawImage(im, 0, 0); g.globalAlpha = 0.6;
        const ID = { heart: '#009040', vessels: '#00b050', lungs: '#40d070', spine: '#004020', neckspine: '#004020', brain: '#004020', neckvessels: '#80e0a0', lumbar: '#a08000', onelung: '#ffd000', liverlung: '#ffb000', liver: '#c06000', gut: '#907040', shoulder: '#ff9060', antler: '#4060ff' };
        for (let y = 0; y < im.height; y += 7) for (let x = 0; x < im.width; x += 7) { if (al[(y * im.width + x) * 4 + 3] < 128) continue; const r = huntJudge(sp, pose, x, y, true, false, HUNT_RIFLES[rifle], yd); g.fillStyle = ID[r.id] || '#e04040'; g.fillRect(x - 3.5, y - 3.5, 7, 7); }
        g.restore();
      }
      return c.toDataURL('image/png');
    }, sp, rifle, yd);
    require('fs').writeFileSync(`${out}/rigs_${sp}.png`, Buffer.from(url.split(',')[1], 'base64'));
  }));
  await browser.close();
})();
