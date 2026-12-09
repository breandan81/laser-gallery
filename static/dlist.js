// Display list: records what a frame draws as a short list of images and shapes, so the server can
// render the same picture itself and predict what the camera should see (render.py, predict.py) —
// nothing is read back from the GPU, so it costs the TV almost nothing. Any game drawing on the
// shared canvas is covered without game-specific code.
// Where a call is hard to reproduce exactly it's recorded as something a little bigger and
// brighter: text as its box, curves and odd paths as their bounding box, a gradient as its
// brightest stop. Over-predicting only costs sensitivity in that spot; it can never fake a shot.
// Coordinates are canvas pixels (after the current transform).
// Ops:  ['i', src, alpha, [x0,y0, x1,y1, x2,y2] (top-left, top-right, bottom-left), [sx,sy,sw,sh]|null, clip]
//       ['c', cx, cy, r, color, alpha, clip, lineWidth (0 = filled)]
//       ['r', x0, y0, x1, y1, color, alpha, clip]          color: a CSS string or a list of them (gradient)
'use strict';

function recordCanvas(ctx) {
  const rec = { on: false, ops: [] };
  const real = {};
  let path = null, clip = null;
  const clips = [];
  const r1 = (v) => Math.round(v * 10) / 10;
  const pt = (x, y) => { const m = ctx.getTransform(); return [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f]; };
  const scale = () => { const m = ctx.getTransform(); return Math.sqrt(Math.abs(m.a * m.d - m.b * m.c)); };
  const grow = (p) => {
    path.n++;
    path.x0 = Math.min(path.x0, p[0]); path.y0 = Math.min(path.y0, p[1]);
    path.x1 = Math.max(path.x1, p[0]); path.y1 = Math.max(path.y1, p[1]);
  };
  const newPath = () => { path = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity, n: 0, circle: null }; };
  const box = (b, pad) => [r1(b.x0 - pad), r1(b.y0 - pad), r1(b.x1 + pad), r1(b.y1 + pad)];
  const colorOf = (style) => (typeof style === 'string' ? style : style && style._stops ? style._stops : '#ffffff');
  const srcOf = (im) => {
    const s = im && (im.src || im._src); // (an ImageBitmap remembers where it came from in _src)
    return s ? (s.startsWith(location.origin) ? s.slice(location.origin.length) : s) : null;
  };
  newPath();

  const hooks = {
    beginPath() { newPath(); },
    moveTo(x, y) { grow(pt(x, y)); },
    lineTo(x, y) { grow(pt(x, y)); },
    bezierCurveTo(a, b, c, d, x, y) { grow(pt(a, b)); grow(pt(c, d)); grow(pt(x, y)); }, // the curve stays inside its control points
    arcTo(a, b, x, y) { grow(pt(a, b)); grow(pt(x, y)); },
    rect(x, y, w, h) { grow(pt(x, y)); grow(pt(x + w, y)); grow(pt(x, y + h)); grow(pt(x + w, y + h)); },
    arc(x, y, r) {
      const c = pt(x, y), rr = r * scale(), first = path.n === 0;
      grow([c[0] - rr, c[1] - rr]); grow([c[0] + rr, c[1] + rr]);
      path.circle = first ? [c[0], c[1], rr] : null;
      path.n = first ? 1 : path.n;
    },
    ellipse(x, y, rx, ry) {
      const c = pt(x, y), rr = Math.max(rx, ry) * scale();
      grow([c[0] - rr, c[1] - rr]); grow([c[0] + rr, c[1] + rr]);
    },
    fill() {
      if (path.n === 0) return;
      const a = ctx.globalAlpha, col = colorOf(ctx.fillStyle);
      if (path.circle && path.n === 1) rec.ops.push(['c', r1(path.circle[0]), r1(path.circle[1]), r1(path.circle[2]), col, a, clip, 0]);
      else rec.ops.push(['r', ...box(path, 1), col, a, clip]);
    },
    stroke() {
      if (path.n === 0) return;
      const a = ctx.globalAlpha, col = colorOf(ctx.strokeStyle), lw = ctx.lineWidth * scale();
      if (path.circle && path.n === 1) rec.ops.push(['c', r1(path.circle[0]), r1(path.circle[1]), r1(path.circle[2]), col, a, clip, r1(lw)]);
      else rec.ops.push(['r', ...box(path, lw / 2 + 1), col, a, clip]);
    },
    clip() {
      if (path.n === 0) return;
      const b = box(path, 1);
      clip = clip ? [Math.max(clip[0], b[0]), Math.max(clip[1], b[1]), Math.min(clip[2], b[2]), Math.min(clip[3], b[3])] : b;
    },
    save() { clips.push(clip); },
    restore() { clip = clips.length ? clips.pop() : null; },
    fillRect(x, y, w, h) { rectOp(x, y, w, h, colorOf(ctx.fillStyle), 0); },
    strokeRect(x, y, w, h) { rectOp(x, y, w, h, colorOf(ctx.strokeStyle), ctx.lineWidth * scale() / 2 + 1); },
    fillText(text, x, y) {
      const w = ctx.measureText(text).width, m = /(\d+(?:\.\d+)?)px/.exec(ctx.font), h = m ? +m[1] : 16;
      const left = ctx.textAlign === 'center' ? x - w / 2 : ctx.textAlign === 'right' || ctx.textAlign === 'end' ? x - w : x;
      const top = ctx.textBaseline === 'middle' ? y - h * 0.6 : ctx.textBaseline === 'top' ? y : y - h;
      rectOp(left, top, w, h * 1.2, colorOf(ctx.fillStyle), 1);
    },
    drawImage(im, ...a) {
      const src = srcOf(im);
      if (!src) return;
      let sr = null, d;
      if (a.length >= 8) { sr = a.slice(0, 4); d = a.slice(4, 8); }
      else d = a.length >= 4 ? a.slice(0, 4) : [a[0], a[1], im.naturalWidth || im.width, im.naturalHeight || im.height];
      const [x, y, w, h] = d;
      rec.ops.push(['i', src, ctx.globalAlpha, [...pt(x, y), ...pt(x + w, y), ...pt(x, y + h)].map(r1), sr && sr.map(r1), clip]);
    },
  };
  function rectOp(x, y, w, h, col, pad) {
    const ps = [pt(x, y), pt(x + w, y), pt(x, y + h), pt(x + w, y + h)];
    const xs = ps.map((p) => p[0]), ys = ps.map((p) => p[1]);
    rec.ops.push(['r', r1(Math.min(...xs) - pad), r1(Math.min(...ys) - pad), r1(Math.max(...xs) + pad), r1(Math.max(...ys) + pad),
      col, ctx.globalAlpha, clip]);
  }
  for (const name of Object.keys(hooks)) {
    real[name] = ctx[name].bind(ctx);
    ctx[name] = function (...args) {
      if (rec.on) hooks[name](...args);
      return real[name](...args);
    };
  }
  for (const name of ['createRadialGradient', 'createLinearGradient']) { // remember the stops
    const make = ctx[name].bind(ctx);
    ctx[name] = function (...args) {
      const g = make(...args), add = g.addColorStop.bind(g);
      g._stops = [];
      g.addColorStop = (o, c) => { g._stops.push(c); add(o, c); };
      return g;
    };
  }
  rec.begin = () => { rec.ops = []; rec.on = true; clip = null; clips.length = 0; newPath(); };
  rec.end = () => { rec.on = false; return rec.ops; };
  return rec;
}
