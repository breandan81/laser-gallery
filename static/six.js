// Check Six: a 3D light-gun shooter. You're the tail gunner of a gunship running for home, looking
// out the back. Fighters chase you down and make attack runs: a cyan ring closes on one that's
// locking on, and when it closes it fires (heavier fighters launch a missile instead, which you can
// shoot down). Carriers hang back launching more fighters and laying mines. Mines drift in: shoot
// one and it blows up a whole volume of space, taking any fighters (and other mines) in it along.
// Power-up pods float past: shoot them to collect repairs, a shield, scatter shot, or a nova bomb
// (stored; shoot the NOVA button to clear the sky). Your hull takes the hits; lose it and it's over.
// Drawn with WebGL (three.js) on its own canvas under the 2D HUD, optionally as a red/cyan anaglyph
// (red on the left eye). The page sends no display lists for this game (they can't describe the 3D
// layer), so the server falls back to its classic detector, which suits a dark picture: effects stay
// soft and nothing is brighter than the projector's white.
'use strict';

const SIX = {
  fov: 60,
  hull: 100,
  damage: { burst: 10, missile: 15, mine: 15 },
  windup: [3.0, 1.8],   // a fighter's lock-on time (s): sector 1, and the floor it shrinks to
  breather: 1.5,        // after you're hit, everyone else locking on gets at least this long
  mineBlast: 32,        // radius of the volume a mine blows up (world units; a fighter is ~8 across)
  sectorFighters: (n) => 6 + 3 * n,
  maxAttackers: (n) => Math.min(3, 1 + Math.floor(n / 2)),
  points: { dart: 100, raptor: 250, missile: 75, mine: 50, carrier: 3000 },
  pods: { // what a pod gives, its colour, its label
    repair: { color: 0x58e080, label: 'REPAIR' },
    shield: { color: 0x4aa8ff, label: 'SHIELD' },
    scatter: { color: 0xc58cff, label: 'SCATTER' },
    nova: { color: 0xffc845, label: 'NOVA' },
  },
};

// one WebGL renderer for the page's life (contexts are a scarce resource on a TV)
const sixGL = { renderer: null, canvas: document.getElementById('gl') };
function sixRenderer() {
  if (!sixGL.renderer) {
    sixGL.renderer = new window.THREE.WebGLRenderer({ canvas: sixGL.canvas, antialias: false, powerPreference: 'high-performance' });
    sixGL.renderer.setClearColor(0x05040c, 1);
  }
  return sixGL.renderer;
}
const sixPrefs = {
  get anaglyph() { try { return localStorage.getItem('six3d') === '1'; } catch (e) { return false; } },
  set anaglyph(v) { try { localStorage.setItem('six3d', v ? '1' : '0'); } catch (e) {} },
};

// red/cyan anaglyph: the scene from two eyes (StereoCamera: off-axis, zero parallax at camera.focus)
// into two textures, mixed with the Dubois least-squares matrices (better colour, less ghosting
// than plain red/cyan channel splitting)
function sixAnaglyph(T, renderer) {
  const stereo = new T.StereoCamera();
  let rtL = null, rtR = null;
  const size = new T.Vector2();
  const mat = new T.ShaderMaterial({
    uniforms: { mapL: { value: null }, mapR: { value: null } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `
      uniform sampler2D mapL, mapR; varying vec2 vUv;
      const mat3 ML = mat3(0.456100, 0.500484, 0.176381, -0.0400822, -0.0378246, -0.0157589, -0.0152161, -0.0205971, -0.00546856);
      const mat3 MR = mat3(-0.0434706, -0.0879388, -0.00155529, 0.378476, 0.73364, -0.0184503, -0.0721527, -0.112961, 1.2264);
      void main() {
        vec3 l = texture2D(mapL, vUv).rgb, r = texture2D(mapR, vUv).rgb;
        gl_FragColor = vec4(clamp(l * ML + r * MR, 0.0, 1.0), 1.0);
        #include <colorspace_fragment>
      }`,
    depthTest: false, depthWrite: false,
  });
  const quad = new T.Scene();
  quad.add(new T.Mesh(new T.PlaneGeometry(2, 2), mat));
  const qcam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  return {
    render(scene, camera) {
      renderer.getDrawingBufferSize(size);
      if (!rtL || rtL.width !== size.x || rtL.height !== size.y) {
        if (rtL) { rtL.dispose(); rtR.dispose(); }
        rtL = new T.WebGLRenderTarget(size.x, size.y); rtR = new T.WebGLRenderTarget(size.x, size.y);
        mat.uniforms.mapL.value = rtL.texture; mat.uniforms.mapR.value = rtR.texture;
      }
      // background at infinity lands ~1.8% of the width apart: deep, but short of making eyes diverge on a big screen
      const wFocus = 2 * camera.focus * Math.tan(camera.fov * Math.PI / 360) * camera.aspect;
      stereo.eyeSep = 0.018 * wFocus;
      camera.updateMatrixWorld();
      stereo.update(camera);
      renderer.setRenderTarget(rtL); renderer.clear(); renderer.render(scene, stereo.cameraL);
      renderer.setRenderTarget(rtR); renderer.clear(); renderer.render(scene, stereo.cameraR);
      renderer.setRenderTarget(null); renderer.render(quad, qcam);
    },
  };
}

// ---------------------------------------------------------------- models (built once, in code)
// Low-poly, flat-shaded, one merged geometry per ship for the hull (lit, vertex colours) and one for
// its lights (unlit), so each ship is a couple of draw calls: the onn's CPU, not its GPU, is the limit.
let sixModels = null;
function sixBuildModels(T) {
  if (sixModels) return sixModels;
  const xf = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => new T.Matrix4().compose(
    new T.Vector3(x, y, z), new T.Quaternion().setFromEuler(new T.Euler(rx, ry, rz)), new T.Vector3(sx, sy, sz));
  const part = (geo, color, m) => {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (m) g.applyMatrix4(m);
    const c = new T.Color(color), n = g.attributes.position.count, cols = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) cols.set([c.r, c.g, c.b], i * 3);
    g.setAttribute('color', new T.BufferAttribute(cols, 3));
    return g;
  };
  const merge = (parts) => {
    let n = 0;
    for (const g of parts) n += g.attributes.position.count;
    const pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
    let o = 0;
    for (const g of parts) {
      pos.set(g.attributes.position.array, o * 3); col.set(g.attributes.color.array, o * 3);
      o += g.attributes.position.count;
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.BufferAttribute(pos, 3));
    geo.setAttribute('color', new T.BufferAttribute(col, 3));
    geo.computeVertexNormals(); // (non-indexed: face normals, the faceted look)
    geo.computeBoundingSphere();
    return geo;
  };
  const PI = Math.PI;
  const M = {};
  // dart: a quick delta-wing interceptor (nose is +z)
  {
    const hull = 0x4c5466, trim = 0x7a46d0, dark = 0x262a36;
    M.dart = {
      hull: merge([
        part(new T.ConeGeometry(0.8, 6.2, 6), hull, xf(0, 0, 0.6, PI / 2)),
        part(new T.ConeGeometry(4.2, 4.6, 4), trim, xf(0, 0, -0.8, PI / 2, 0, 0, 1, 1, 0.12)),
        part(new T.BoxGeometry(1.4, 0.8, 3), dark, xf(0, -0.3, -1.2)),
        part(new T.BoxGeometry(0.15, 1.7, 1.5), trim, xf(1.1, 0.7, -2.2, 0, 0, -0.35)),
        part(new T.BoxGeometry(0.15, 1.7, 1.5), trim, xf(-1.1, 0.7, -2.2, 0, 0, 0.35)),
      ]),
      glow: merge([
        part(new T.OctahedronGeometry(0.45), 0xd8ff60, xf(0, 0.42, 1.2, 0, 0, 0, 1, 0.6, 1.8)),
        part(new T.CircleGeometry(0.6, 8), 0xb27aff, xf(0, -0.3, -2.75, 0, PI)),
      ]),
      engines: [[0, -0.3, -3.1, 3.2, 0xa070ff]],
      spheres: [[0, 0, -0.4, 3.6]],
      muzzle: [0, -0.2, 3.6],
      debris: hull,
    };
  }
  // raptor: a heavy fighter, forward-swept wings, twin engines, a missile rail on each wingtip
  {
    const hull = 0x5e5642, trim = 0xa9c440, dark = 0x2c2a22;
    M.raptor = {
      hull: merge([
        part(new T.BoxGeometry(1.7, 1.2, 6.6), hull, xf(0, 0, 0)),
        part(new T.ConeGeometry(0.85, 2.2, 4), hull, xf(0, 0, 4.4, PI / 2, PI / 4)),
        part(new T.BoxGeometry(5.4, 0.18, 1.7), hull, xf(2.7, 0, 0.3, 0, -0.45)),
        part(new T.BoxGeometry(5.4, 0.18, 1.7), hull, xf(-2.7, 0, 0.3, 0, 0.45)),
        part(new T.CylinderGeometry(0.62, 0.72, 3.4, 6), dark, xf(1.5, -0.2, -2.3, PI / 2)),
        part(new T.CylinderGeometry(0.62, 0.72, 3.4, 6), dark, xf(-1.5, -0.2, -2.3, PI / 2)),
        part(new T.BoxGeometry(0.35, 0.35, 2.4), trim, xf(4.9, 0, 1.6)),
        part(new T.BoxGeometry(0.35, 0.35, 2.4), trim, xf(-4.9, 0, 1.6)),
        part(new T.BoxGeometry(0.15, 1.6, 1.6), trim, xf(0, 1, -2.6)),
      ]),
      glow: merge([
        part(new T.OctahedronGeometry(0.5), 0x66e6ff, xf(0, 0.68, 1.9, 0, 0, 0, 1, 0.6, 1.8)),
        part(new T.CircleGeometry(0.6, 8), 0xffb24a, xf(1.5, -0.2, -4.02, 0, PI)),
        part(new T.CircleGeometry(0.6, 8), 0xffb24a, xf(-1.5, -0.2, -4.02, 0, PI)),
      ]),
      engines: [[1.5, -0.2, -4.4, 2.6, 0xffa040], [-1.5, -0.2, -4.4, 2.6, 0xffa040]],
      spheres: [[0, 0, 0.2, 4.6]],
      muzzle: [4.9, 0, 3],
      debris: hull,
    };
  }
  // carrier: a slab of a ship, hangar mouth facing you
  {
    const hull = 0x4a5060, plate = 0x5c6476, dark = 0x22252e, trim = 0x8a5ad8;
    const lights = [];
    for (let i = 0; i < 6; i++) {
      lights.push(part(new T.OctahedronGeometry(0.5), 0x9ef0ff, xf(16.5, 2.6, 18 - i * 9)));
      lights.push(part(new T.OctahedronGeometry(0.5), 0x9ef0ff, xf(-16.5, 2.6, 18 - i * 9)));
    }
    M.carrier = {
      hull: merge([
        part(new T.BoxGeometry(24, 7, 54), hull, xf(0, 0, -4)),
        part(new T.BoxGeometry(15, 4, 38), plate, xf(0, 5.4, -10)),
        part(new T.BoxGeometry(5, 7, 8), plate, xf(0, 10.8, -22)),
        part(new T.BoxGeometry(7, 5.5, 32), trim, xf(15.5, -0.5, -6)),
        part(new T.BoxGeometry(7, 5.5, 32), trim, xf(-15.5, -0.5, -6)),
        part(new T.BoxGeometry(28, 9, 9), dark, xf(0, 0, -34)),
        part(new T.BoxGeometry(17, 1.2, 4), plate, xf(0, 3.4, 24)),     // hangar lintel
        part(new T.BoxGeometry(17, 1.2, 4), plate, xf(0, -3.4, 24)),    // and sill
        part(new T.BoxGeometry(1.2, 7.2, 4), plate, xf(8.2, 0, 24)),
        part(new T.BoxGeometry(1.2, 7.2, 4), plate, xf(-8.2, 0, 24)),
        part(new T.CylinderGeometry(0.15, 0.15, 7, 4), plate, xf(1.5, 17, -22)),
        part(new T.BoxGeometry(2.4, 1.4, 3.6), dark, xf(6, 4.4, 8)),     // turrets
        part(new T.BoxGeometry(2.4, 1.4, 3.6), dark, xf(-6, 4.4, 8)),
      ]),
      glow: merge([
        part(new T.PlaneGeometry(15, 5.6), 0xffb24a, xf(0, 0, 23.3)),    // inside the hangar (just proud of the hull's front face)
        part(new T.BoxGeometry(4, 0.6, 0.2), 0x7ae8ff, xf(0, 12, -17.9)),
        part(new T.CircleGeometry(2.6, 10), 0x9a72ff, xf(-8, 0, -38.6, 0, PI)),
        part(new T.CircleGeometry(2.6, 10), 0x9a72ff, xf(0, 0, -38.6, 0, PI)),
        part(new T.CircleGeometry(2.6, 10), 0x9a72ff, xf(8, 0, -38.6, 0, PI)),
        ...lights,
      ]),
      engines: [[-8, 0, -40, 10, 0x8a62ff], [0, 0, -40, 10, 0x8a62ff], [8, 0, -40, 10, 0x8a62ff]],
      spheres: [[0, 2, 18, 12], [0, 2, 6, 12], [0, 2, -6, 12], [0, 2, -18, 12], [0, 2, -30, 12]],
      hangar: [0, 0, 26],
      debris: hull,
    };
  }
  // mine: a spiked ball with blinking lights
  {
    const parts = [part(new T.IcosahedronGeometry(1.5, 0), 0x3a3f4a)];
    const dirs = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1], [0.6, 0.6, 0.6], [-0.6, -0.6, 0.6], [0.6, -0.6, -0.6], [-0.6, 0.6, -0.6]];
    for (const d of dirs) {
      const v = new T.Vector3(...d).normalize(), q = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), v);
      parts.push(part(new T.ConeGeometry(0.28, 1.3, 4), 0x767c88, new T.Matrix4().compose(v.clone().multiplyScalar(1.7), q, new T.Vector3(1, 1, 1))));
    }
    M.mine = {
      hull: merge(parts),
      glow: merge([part(new T.OctahedronGeometry(0.42), 0xffffff, xf(0, 1.3, 0.6)), part(new T.OctahedronGeometry(0.42), 0xffffff, xf(0, -1.3, -0.6))]),
      engines: [], spheres: [[0, 0, 0, 2.8]], debris: 0x3a3f4a,
    };
  }
  // missile
  M.missile = {
    hull: merge([
      part(new T.CylinderGeometry(0.28, 0.28, 2.6, 6), 0x9a9aa2, xf(0, 0, 0, PI / 2)),
      part(new T.ConeGeometry(0.28, 0.8, 6), 0xc9c44a, xf(0, 0, 1.7, PI / 2)),
      part(new T.BoxGeometry(1.2, 0.08, 0.6), 0x6a6a70, xf(0, 0, -1.1)),
      part(new T.BoxGeometry(0.08, 1.2, 0.6), 0x6a6a70, xf(0, 0, -1.1)),
    ]),
    glow: merge([part(new T.CircleGeometry(0.3, 6), 0xffc060, xf(0, 0, -1.32, 0, PI))]),
    engines: [[0, 0, -1.8, 2.4, 0xffa040]], spheres: [[0, 0, 0, 1.6]], debris: 0x9a9aa2,
  };
  // power-up pod (tinted per type by its material colour)
  M.pod = {
    hull: merge([part(new T.OctahedronGeometry(1.3, 0), 0xffffff), part(new T.TorusGeometry(1.9, 0.14, 4, 14), 0xc8c8c8)]),
    glow: merge([part(new T.IcosahedronGeometry(0.55, 0), 0xffffff)]),
    engines: [], spheres: [[0, 0, 0, 2.6]], debris: 0xffffff,
  };
  // your own ship: the tail of the gunship, two engine nacelles and the turret's twin guns
  M.own = { // (kept well out from the camera: anything close pops out of the screen too far in 3D-glasses mode)
    hull: merge([
      part(new T.CylinderGeometry(1.1, 1.4, 8, 8), 0x6c7a8c, xf(7.5, -4.6, -15, PI / 2)),
      part(new T.CylinderGeometry(1.1, 1.4, 8, 8), 0x6c7a8c, xf(-7.5, -4.6, -15, PI / 2)),
      part(new T.CylinderGeometry(1.4, 1.0, 0.9, 8), 0x2a2e38, xf(7.5, -4.6, -19.4, PI / 2)),
      part(new T.CylinderGeometry(1.4, 1.0, 0.9, 8), 0x2a2e38, xf(-7.5, -4.6, -19.4, PI / 2)),
      part(new T.BoxGeometry(0.3, 1.4, 4), 0x3a8fb0, xf(7.5, -3.2, -15.5)),
      part(new T.BoxGeometry(0.3, 1.4, 4), 0x3a8fb0, xf(-7.5, -3.2, -15.5)),
    ]),
    gun: merge([
      part(new T.CylinderGeometry(0.035, 0.055, 1.5, 6), 0x8a96a8, xf(0, 0, 0.75, PI / 2)),  // (barrel along +z: lookAt aims it)
      part(new T.BoxGeometry(0.14, 0.14, 0.3), 0x3a4252, xf(0, 0, 0)),
    ]),
  };
  sixModels = M;
  return M;
}

function sixTextures(T) {
  const make = (draw) => { const c = document.createElement('canvas'); c.width = c.height = 128; draw(c.getContext('2d')); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; return t; };
  return {
    glow: make((g) => { // soft round glow; tinted by the sprite colour
      const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
      gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,0.6)');
      gr.addColorStop(0.6, 'rgba(255,255,255,0.15)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    }),
    ring: make((g) => { // a shockwave ring
      const gr = g.createRadialGradient(64, 64, 30, 64, 64, 62);
      gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.75, 'rgba(255,255,255,0.8)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    }),
    smoke: make((g) => {
      const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
      gr.addColorStop(0, 'rgba(255,255,255,0.7)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    }),
  };
}

// ---------------------------------------------------------------- the game
function checkSix() {
  if (!window.THREE) { // (three.js arrives as a module; only a very quick click could beat it)
    return { noDisplayList: true, draw() { text('Loading 3D…', W / 2, H * 0.45, H * 0.05, C.text, 'center', '800'); if (window.THREE) go(checkSix()); } };
  }
  const T = window.THREE, S = SIX;
  const renderer = sixRenderer(), models = sixBuildModels(T), tex = sixTextures(T);
  let anaglyph = sixPrefs.anaglyph, stereo = null;
  const rand = (a, b) => a + Math.random() * (b - a);
  const pickOf = (l) => l[Math.floor(Math.random() * l.length)];
  const lerp = (a, b, k) => a + (b - a) * k;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  // ---- scene
  const scene = new T.Scene();
  scene.fog = new T.Fog(0x05040c, 380, 1150);
  const camera = new T.PerspectiveCamera(S.fov, W / H, 0.3, 4000);
  camera.focus = 30; // (anaglyph: the distance that sits at screen depth; nearer pops out, attackers sit about here)
  scene.add(camera);
  scene.add(new T.AmbientLight(0x4a5480, 1.1));
  const key = new T.DirectionalLight(0xfff2e0, 2.4); key.position.set(4, 7, 9); scene.add(key);
  const rim = new T.DirectionalLight(0x7a64ff, 1.6); rim.position.set(-4, 3, -10); scene.add(rim);
  const hullMat = new T.MeshStandardMaterial({ vertexColors: true, flatShading: true, metalness: 0.45, roughness: 0.5 });
  const glowMat = new T.MeshBasicMaterial({ vertexColors: true });
  const mineGlow = new T.MeshBasicMaterial({ color: 0xffc040 });
  const disposables = [hullMat, glowMat, mineGlow];
  const spriteMat = (color, map, opacity) => {
    const m = new T.SpriteMaterial({ map: map || tex.glow, color, blending: T.AdditiveBlending, depthWrite: false, transparent: true, opacity: opacity == null ? 1 : opacity });
    return m;
  };

  // the backdrop: a nebula painting far out (rides with the camera, so it sits at infinity)
  {
    const t = new T.TextureLoader().load('/static/art/six/nebula.jpg');
    t.colorSpace = T.SRGBColorSpace;
    const d = 2600, h = 2 * d * Math.tan(S.fov * Math.PI / 360) * 1.2;
    const m = new T.MeshBasicMaterial({ map: t, color: 0x8c8c9c, depthWrite: false, fog: false });
    const p = new T.Mesh(new T.PlaneGeometry(h * 16 / 9 * 1.15, h), m);
    p.position.z = -d; p.renderOrder = -10; camera.add(p);
    disposables.push(t, m, p.geometry);
  }
  // distant stars (fixed) and streaks: stars we're speeding away from, shrinking toward the middle
  {
    const n = 900, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const v = new T.Vector3().randomDirection();
      if (v.z > 0) v.z = -v.z;
      v.multiplyScalar(2400); pos.set([v.x, v.y, v.z], i * 3);
    }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(pos, 3));
    const m = new T.PointsMaterial({ color: 0xc8d4ff, size: 1.6, sizeAttenuation: false, fog: false });
    camera.add(new T.Points(g, m));
    disposables.push(g, m);
  }
  const STREAKS = 420, streakPos = new Float32Array(STREAKS * 6), streakCol = new Float32Array(STREAKS * 6), streaks = [];
  {
    for (let i = 0; i < STREAKS; i++) streaks.push({ x: rand(-260, 260), y: rand(-160, 160), z: rand(-900, -10), len: rand(6, 16) });
    for (let i = 0; i < STREAKS; i++) {
      const b = rand(0.5, 1);
      streakCol.set([0.75 * b, 0.82 * b, b, 0.05, 0.06, 0.1], i * 6); // bright head (near us), dark tail
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(streakPos, 3));
    g.setAttribute('color', new T.BufferAttribute(streakCol, 3));
    const m = new T.LineBasicMaterial({ vertexColors: true });
    var streakGeo = g;
    scene.add(new T.LineSegments(g, m));
    disposables.push(g, m);
  }
  function updateStreaks(dt) {
    const v = 140 * speedK;
    for (let i = 0; i < STREAKS; i++) {
      const s = streaks[i];
      s.z -= v * dt;
      if (s.z < -900) { s.z = rand(-30, -4); s.x = rand(-70, 70); s.y = rand(-45, 45); }
      streakPos.set([s.x, s.y, s.z, s.x, s.y, s.z - s.len * speedK], i * 6);
    }
    streakGeo.attributes.position.needsUpdate = true;
  }

  // your ship: nacelles with exhaust, and the twin guns that swing to where you shot
  const own = new T.Mesh(models.own.hull, hullMat);
  scene.add(own);
  const guns = [-1.45, 1.45].map((x) => {
    const g = new T.Mesh(models.own.gun, hullMat);
    g.position.set(x, -0.95, -1.8); g.lookAt(x * 0.3, 0, -100); scene.add(g);
    return g;
  });
  const exhaust = [];
  for (const x of [-7.5, 7.5]) {
    for (let i = 0; i < 3; i++) {
      const s = new T.Sprite(spriteMat(0x6aa8ff, null, 0.55 - i * 0.12));
      s.position.set(x, -4.6, -21 - i * 4); s.scale.setScalar(4 - i * 0.9);
      scene.add(s); exhaust.push({ s, base: 4 - i * 0.9, i });
    }
  }

  // ---- game state
  let phase = 'title', phaseT = 0, sector = 1, score = 0, hull = S.hull, shield = 0, novas = 1, scatterT = 0;
  let quota = 0, spawnT = 0, carrierDue = false, carrierSent = false, mineT = Infinity, podT = 0;
  let lastAttack = -10, breatherUntil = 0, combo = 0, comboT = 0, kills = 0, last = 0, clock = 0;
  let shake = 0, hurtFlash = 0, shieldFlash = 0, speedK = 1, missileBeep = 0, banner = '', bannerT = 0, critT = 0;
  let nova = null;
  const ents = [], bolts = [], fx = [], popups = [], tracers = [], delayed = [];

  function setPhase(p) { phase = p; phaseT = 0; }
  function say(text, dur) { banner = text; bannerT = dur || 2.4; }

  // ---- entities
  function addEnt(kind, pos, extra) {
    const m = models[kind];
    const obj = new T.Group();
    const mat = kind === 'raptor' || kind === 'carrier' ? hullMat.clone() : kind === 'pod' ? new T.MeshStandardMaterial({ vertexColors: true, flatShading: true, metalness: 0.3, roughness: 0.4, color: S.pods[extra.ptype].color }) : hullMat;
    if (mat !== hullMat) disposables.push(mat);
    const body = new T.Mesh(m.hull, mat);
    const lights = new T.Mesh(m.glow, kind === 'mine' ? mineGlow : glowMat);
    obj.add(body, lights);
    for (const [x, y, z, s, c] of m.engines) {
      const sp = new T.Sprite(spriteMat(c, null, 0.8)); sp.position.set(x, y, z); sp.scale.setScalar(s); obj.add(sp);
    }
    obj.position.copy(pos);
    if (kind === 'dart' || kind === 'raptor') obj.scale.setScalar(1.4); // (bigger than life: easier to see and hit)
    if (kind === 'carrier') obj.scale.setScalar(1.8);
    scene.add(obj);
    const e = Object.assign({ kind, m, obj, mat, hp: 1, state: 'arrive', t: 0, vel: new T.Vector3(), roll: 0, hist: [], flash: 0, ph: rand(0, 100) }, extra || {});
    ents.push(e);
    return e;
  }
  function removeEnt(e) {
    e.dead = true; scene.remove(e.obj);
    e.obj.traverse((o) => { if (o.isSprite) o.material.dispose(); });
    const i = ents.indexOf(e); if (i >= 0) ents.splice(i, 1);
  }
  const isFighter = (e) => e.kind === 'dart' || e.kind === 'raptor';
  const halfAt = (d) => { const h = d * Math.tan(S.fov * Math.PI / 360); return { h, w: h * camera.aspect }; };
  function stationPoint() {
    const d = rand(90, 220), v = halfAt(d);
    return new T.Vector3(rand(-0.7, 0.7) * v.w, rand(-0.45, 0.6) * v.h, -d);
  }

  function spawnSquadron(kind, n) {
    const from = new T.Vector3(rand(-120, 120), rand(-50, 70), -rand(650, 800));
    const center = stationPoint();
    for (let i = 0; i < n; i++) {
      const off = new T.Vector3((i - (n - 1) / 2) * 14, -Math.abs(i - (n - 1) / 2) * 5, -Math.abs(i - (n - 1) / 2) * 10);
      const e = addEnt(kind, from.clone().add(off), { hp: kind === 'raptor' ? 3 : 1, station: center.clone().add(off.clone().multiplyScalar(1.4)), weaveFor: rand(2, 5) });
      e.vel.set(0, 0, 60);
    }
  }
  function launchFromCarrier(c) {
    const p = c.obj.localToWorld(new T.Vector3(...models.carrier.hangar));
    for (let i = 0; i < 2; i++) {
      const e = addEnt('dart', p.clone().add(new T.Vector3((i - 0.5) * 6, 0, 0)), { station: stationPoint(), weaveFor: rand(1.5, 3.5) });
      e.vel.set((i - 0.5) * 50, rand(-8, 8), 70);
    }
    sfx.sixLaunch();
  }
  function spawnMines(center, n) {
    for (let i = 0; i < n; i++) {
      const p = center.clone().add(new T.Vector3(rand(-16, 16), rand(-10, 10), rand(-14, 14)));
      const e = addEnt('mine', p, { state: 'drift', spin: new T.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1)) });
      e.vel.set(rand(-1.5, 1.5), rand(-1, 1), rand(7, 10));
    }
  }
  function spawnPod(ptype, pos) {
    const d = rand(70, 130), v = halfAt(d), side = Math.random() < 0.5 ? -1 : 1;
    const p = pos ? pos.clone() : new T.Vector3(-side * (v.w + 10), rand(-0.3, 0.5) * v.h, -d);
    const e = addEnt('pod', p, { ptype: ptype || pickOf(Object.keys(S.pods)), state: 'float' });
    e.vel.set(pos ? rand(-6, 6) : side * rand(9, 13), rand(-1, 1), 3);
    return e;
  }
  function spawnCarrier() {
    const e = addEnt('carrier', new T.Vector3(rand(-40, 40), rand(0, 25), -950), { hp: 40 + 12 * (sector / 3 - 1), state: 'arrive', launchT: 4, mineT: 9 });
    e.maxHp = e.hp;
    e.station = new T.Vector3(rand(-30, 30), rand(10, 25), -185);
    say('CARRIER INBOUND', 3); sfx.sixHorn(); setSynthwaveIntensity(1);
  }

  // move toward target at up to speed, easing velocity (agility: how quickly it turns)
  const tv = new T.Vector3(), tv2 = new T.Vector3();
  function steer(e, target, speed, dt, agility) {
    tv.subVectors(target, e.obj.position);
    const d = tv.length();
    if (d > 1e-3) tv.multiplyScalar(Math.min(speed, d * 2) / d); else tv.set(0, 0, 0);
    const before = e.vel.x;
    e.vel.lerp(tv, Math.min(1, dt * (agility || 2.2)));
    e.obj.position.addScaledVector(e.vel, dt);
    e.roll = lerp(e.roll, clamp(-(e.vel.x - before) / Math.max(dt, 1e-3) * 0.02, -1, 1), Math.min(1, dt * 3));
    return d;
  }
  function face(e, point) { e.obj.lookAt(point); e.obj.rotateZ(e.roll); }
  const windup = () => Math.max(S.windup[1], S.windup[0] - 0.15 * (sector - 1));
  const charging = () => ents.filter((e) => isFighter(e) && (e.state === 'approach' || e.state === 'charge')).length;

  function updateFighter(e, dt) {
    e.t += dt;
    const p = e.obj.position;
    if (e.state === 'arrive') {
      if (steer(e, e.station, 75, dt, 1.6) < 10) { e.state = 'weave'; e.t = 0; }
      tv2.copy(p).add(e.vel); face(e, tv2);
    } else if (e.state === 'weave') {
      const a = clock * 0.5 + e.ph;
      tv2.set(e.station.x + Math.sin(a * 1.3) * 18, e.station.y + Math.sin(a * 1.9) * 9, e.station.z + Math.sin(a * 0.8) * 22);
      steer(e, tv2, 40, dt, 1.4);
      tv2.copy(p).add(e.vel).lerp(camera.position, 0.15); face(e, tv2);
      if (phase === 'fight' && e.t > e.weaveFor && charging() < S.maxAttackers(sector) && clock - lastAttack > 1.2 && clock > breatherUntil) {
        lastAttack = clock;
        const d = rand(34, 52), v = halfAt(d);
        e.state = 'approach'; e.t = 0;
        e.attackAt = new T.Vector3(rand(-0.55, 0.55) * v.w, rand(-0.3, 0.5) * v.h, -d);
      }
    } else if (e.state === 'approach') {
      tv2.copy(p).add(e.vel).lerp(camera.position, 0.5); face(e, tv2);
      if (steer(e, e.attackAt, 70, dt, 2) < 4) { e.state = 'charge'; e.t = 0; e.windup = windup() * (e.kind === 'raptor' ? 1.15 : 1); e.beeps = 0; }
    } else if (e.state === 'charge') {
      tv2.copy(e.attackAt).add(tv.set(Math.sin(clock * 2 + e.ph) * 1.5, Math.cos(clock * 1.7 + e.ph) * 1, 0));
      steer(e, tv2, 20, dt, 3);
      e.roll = lerp(e.roll, 0, Math.min(1, dt * 3));
      face(e, camera.position);
      const left = e.windup - e.t;
      for (const [n, at] of [[1, 0.9], [2, 0.5], [3, 0.2]]) if (e.beeps < n && left <= at) { e.beeps = n; sfx.lockBeep(n); }
      if (left <= 0) fire(e);
    } else if (e.state === 'breakaway') {
      steer(e, e.breakTo, 120, dt, 1.2);
      tv2.copy(p).add(e.vel); face(e, tv2);
      if (!e.whooshed && p.z > -14) { e.whooshed = true; sfx.sixFlyby(); }
      if (p.z > 25) { e.state = 'regroup'; e.t = 0; e.obj.visible = false; }
    } else if (e.state === 'regroup') {
      if (e.t > rand(1.5, 3)) {
        p.set(rand(-150, 150), rand(-60, 80), -rand(600, 750));
        e.vel.set(0, 0, 60); e.station = stationPoint(); e.weaveFor = rand(2, 5);
        e.state = 'arrive'; e.t = 0; e.obj.visible = true; e.whooshed = false; e.hist.length = 0;
      }
    }
  }

  function fire(e) {
    const muzzle = e.obj.localToWorld(new T.Vector3(...e.m.muzzle));
    if (e.kind === 'raptor') {
      const mi = addEnt('missile', muzzle, { state: 'fly' });
      mi.vel.set(0, 0, 20); sfx.sixMissile();
    } else {
      const target = new T.Vector3(rand(-0.6, 0.6), rand(-0.8, 0.2), 0);
      for (let i = 0; i < 3; i++) {
        const s = new T.Sprite(spriteMat(0xd27aff, null, 1)); s.scale.set(2.2, 2.2, 1); s.visible = false; scene.add(s);
        bolts.push({ s, from: muzzle.clone(), to: target, t: -i * 0.09, dur: 0.32, hits: i === 0 });
      }
      sfx.sixEnemyFire();
    }
    e.state = 'breakaway'; e.t = 0;
    const side = e.obj.position.x > 0 ? 1 : -1;
    e.breakTo = new T.Vector3(side * rand(25, 45), rand(8, 20) * (Math.random() < 0.5 ? -1 : 1), 60);
  }

  function updateBolts(dt) {
    for (let i = bolts.length - 1; i >= 0; i--) {
      const b = bolts[i];
      b.t += dt;
      if (b.t < 0) continue;
      const k = b.t / b.dur;
      b.s.visible = true;
      b.s.position.lerpVectors(b.from, b.to, Math.min(1, k));
      if (k >= 1) {
        if (b.hits) takeDamage(S.damage.burst);
        scene.remove(b.s); b.s.material.dispose(); bolts.splice(i, 1);
      }
    }
  }

  function updateOther(e, dt) {
    e.t += dt;
    const p = e.obj.position;
    if (e.kind === 'missile') {
      tv.set(Math.sin(clock * 3 + e.ph) * 2, -0.5 + Math.cos(clock * 2.3 + e.ph), 2).sub(p).normalize().multiplyScalar(34);
      e.vel.lerp(tv, Math.min(1, dt * 1.5));
      p.addScaledVector(e.vel, dt);
      tv2.copy(p).add(e.vel); e.obj.lookAt(tv2); e.obj.rotateZ(clock * 4);
      if (p.z > -3) { explode(p, 2, { quiet: true }); removeEnt(e); takeDamage(S.damage.missile); }
    } else if (e.kind === 'mine') {
      p.addScaledVector(e.vel, dt);
      e.obj.rotation.x += e.spin.x * dt; e.obj.rotation.y += e.spin.y * dt;
      if (p.z > -6) { detonate(e, true); }
    } else if (e.kind === 'pod') {
      p.addScaledVector(e.vel, dt);
      e.obj.rotation.y += dt * 1.6; e.obj.rotation.x = Math.sin(clock + e.ph) * 0.4;
      const v = halfAt(-p.z);
      if (Math.abs(p.x) > v.w + 25 || p.z > -10) removeEnt(e);
    } else if (e.kind === 'carrier') {
      if (e.state === 'arrive') {
        steer(e, e.station, 60, dt, 0.5);
        if (e.obj.position.distanceTo(e.station) < 8) { e.state = 'hold'; e.t = 0; }
      } else if (e.state === 'hold') {
        tv2.copy(e.station).add(tv.set(Math.sin(clock * 0.21) * 25, Math.sin(clock * 0.33) * 8, Math.sin(clock * 0.17) * 30));
        steer(e, tv2, 12, dt, 0.4);
        e.launchT -= dt; e.mineT -= dt;
        if (e.launchT <= 0) { e.launchT = Math.max(4.5, 7.5 - 0.4 * sector); if (ents.filter(isFighter).length < 12) launchFromCarrier(e); }
        if (e.mineT <= 0) { e.mineT = rand(12, 16); spawnMines(e.obj.localToWorld(new T.Vector3(0, -8, 20)), 3 + Math.floor(sector / 3)); }
        if (e.hp < e.maxHp * 0.5 && Math.random() < dt * 3) { // burning
          const sp = e.m.spheres[Math.floor(rand(0, 5))];
          smokePuff(e.obj.localToWorld(new T.Vector3(rand(-10, 10), sp[1] + rand(-3, 5), sp[2])));
        }
      } else if (e.state === 'dying') {
        e.obj.position.y -= dt * 3; e.obj.rotation.z += dt * 0.15;
        if (Math.random() < dt * 7) {
          const sp = pickOf(e.m.spheres);
          explode(e.obj.localToWorld(new T.Vector3(rand(-12, 12), sp[1] + rand(-4, 4), sp[2])), rand(5, 9), { quiet: Math.random() < 0.6 });
        }
        if (e.t > 2.6) {
          for (let i = 0; i < 4; i++) delayed.push({ at: clock + i * 0.15, fn: () => explode(e.obj.localToWorld(new T.Vector3(rand(-10, 10), 0, rand(-30, 20))), 18) });
          delayed.push({ at: clock + 0.5, fn: () => removeEnt(e) });
          e.state = 'gone'; shake = 1.2;
        }
      }
      tv2.copy(e.obj.position).add(tv.set(0, 0, 100)); e.obj.lookAt(tv2);
      if (e.state === 'dying') e.obj.rotateZ(e.t * 0.2);
    }
  }

  // ---- damage
  function takeDamage(n) {
    if (phase !== 'fight') return;
    if (shield > 0) { shield -= 1; shieldFlash = 1; sfx.sixShield(); breather(); return; }
    hull = Math.max(0, hull - n); hurtFlash = 1; shake = Math.max(shake, 0.7); sfx.sixHullHit();
    combo = 0;
    breather();
    if (hull <= 0) lose();
  }
  function breather() { // nobody fires again straight after a hit
    breatherUntil = clock + S.breather;
    for (const e of ents) if (e.state === 'charge') { e.t = Math.min(e.t, e.windup - S.breather); e.beeps = 0; }
  }
  function award(base, pos, label) {
    if (clock - comboT < 1.8) combo += 1; else combo = 1;
    comboT = clock;
    const mult = Math.min(5, combo), pts = base * mult;
    score += pts; kills += 1;
    popup(pos, (label ? label + ' ' : '') + pts + (mult > 1 ? '  x' + mult : ''), mult > 1 ? '#ffe27a' : '#e8f1ff');
  }
  function popup(pos, text, color) {
    const s = screenOf(pos), stack = popups.filter((p) => clock - p.t < 0.4 && Math.abs(p.x - s.x) < W * 0.15).length;
    popups.push({ x: s.x, y: s.y - stack * H * 0.045, text, color: color || '#e8f1ff', t: clock }); // (several at once stack up)
  }
  function hitEnt(e, point) {
    if (e.dead) return;
    if (e.kind === 'pod') { collect(e); return; }
    if (e.kind === 'mine') { detonate(e); return; }
    if (e.kind === 'carrier') {
      if (e.state === 'dying' || e.state === 'gone') return;
      e.hp -= 1; e.flash = 0.12; sparks(point, 3); sfx.sixClang();
      if (e.hp <= 0) { e.state = 'dying'; e.t = 0; award(S.points.carrier, e.obj.position, 'CARRIER DOWN'); sfx.sixBigBoom(); setSynthwaveIntensity(0); }
      return;
    }
    e.hp -= 1;
    if (e.hp > 0) { e.flash = 0.12; sparks(point, 1.5); sfx.sixClang(); return; }
    kill(e);
  }
  function kill(e, label) {
    if (e.dead) return;
    const p = e.obj.position.clone();
    explode(p, e.kind === 'raptor' ? 7 : e.kind === 'missile' ? 2.5 : 5, { debris: e.m.debris });
    award(S.points[e.kind], p, label);
    if (e.kind === 'raptor' && Math.random() < 0.35) spawnPod(null, p);
    removeEnt(e);
  }
  function detonate(e, atUs) {
    if (e.dead) return;
    const p = e.obj.position.clone();
    removeEnt(e);
    blast(p, S.mineBlast);
    sfx.sixMineBlast();
    if (atUs) { takeDamage(S.damage.mine); return; }
    award(S.points.mine, p);
    let caught = 0;
    for (const o of [...ents]) {
      if (o.dead || o.kind === 'pod') continue;
      const d = o.obj.position.distanceTo(p) - (o.kind === 'carrier' ? 14 : 2);
      if (d > S.mineBlast) continue;
      if (o.kind === 'mine') delayed.push({ at: clock + rand(0.12, 0.28), fn: () => detonate(o) });
      else if (o.kind === 'carrier') { for (let i = 0; i < 6; i++) hitEnt(o, o.obj.position); }
      else { caught += isFighter(o) ? 1 : 0; delayed.push({ at: clock + rand(0.05, 0.2), fn: () => kill(o, 'BLAST') }); }
    }
    if (caught >= 2) popup(p, caught + ' IN ONE BLAST!', '#ffe27a');
  }
  function collect(e) {
    const p = e.obj.position.clone(), t = e.ptype;
    removeEnt(e);
    if (t === 'repair') { hull = Math.min(S.hull, hull + 25); popup(p, 'HULL REPAIRED +25', '#7ff0a0'); }
    else if (t === 'shield') { shield = 3; popup(p, 'SHIELD UP', '#8cc8ff'); }
    else if (t === 'scatter') { scatterT = 12; popup(p, 'SCATTER SHOT', '#d6b0ff'); }
    else if (t === 'nova') { novas = Math.min(3, novas + 1); popup(p, 'NOVA BOMB +1', '#ffd870'); }
    explode(p, 2.5, { color: S.pods[t].color, quiet: true });
    sfx.powerup();
  }
  function fireNova() {
    if (novas < 1 || phase !== 'fight' || nova) return;
    novas -= 1;
    const m = new T.MeshBasicMaterial({ color: 0xffc860, transparent: true, opacity: 0.35, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide });
    const s = new T.Mesh(new T.IcosahedronGeometry(1, 3), m); scene.add(s);
    nova = { s, r: 4, done: new Set() };
    sfx.sixNova(); shake = 1;
  }
  function updateNova(dt) {
    if (!nova) return;
    nova.r += dt * 420;
    nova.s.scale.setScalar(nova.r);
    nova.s.material.opacity = 0.35 * Math.max(0, 1 - nova.r / 700);
    for (const e of [...ents]) {
      if (nova.done.has(e) || e.dead || e.kind === 'pod') continue;
      if (e.obj.position.length() > nova.r) continue;
      nova.done.add(e);
      if (e.kind === 'carrier') { for (let i = 0; i < 12; i++) hitEnt(e, e.obj.position); }
      else if (e.kind === 'mine') detonate(e);
      else if (e.state !== 'regroup') kill(e, 'NOVA');
    }
    for (const b of bolts) { scene.remove(b.s); b.s.material.dispose(); }
    bolts.length = 0;
    if (nova.r > 700) { scene.remove(nova.s); nova.s.geometry.dispose(); nova.s.material.dispose(); nova = null; }
  }

  // ---- effects (sprites and a few flying bits; all additive and soft)
  const fxGeo = { debris: new T.TetrahedronGeometry(0.9, 0), sphere: new T.IcosahedronGeometry(1, 2), beam: new T.CylinderGeometry(0.06, 0.06, 1, 5).rotateX(Math.PI / 2) };
  disposables.push(...Object.values(fxGeo));
  function addFx(obj, dur, step) { scene.add(obj); fx.push({ obj, t: 0, dur, step }); }
  function explode(pos, size, o) {
    o = o || {};
    const warm = o.color || 0xffa64a;
    const flash = new T.Sprite(spriteMat(o.color || 0xffcf8a)); flash.position.copy(pos);
    addFx(flash, 0.35, (k) => { flash.scale.setScalar(size * (3 + 4 * k)); flash.material.opacity = 1 - k; });
    for (let i = 0; i < 4; i++) {
      const b = new T.Sprite(spriteMat(i % 2 ? warm : 0xff7a3a, tex.smoke)); const off = new T.Vector3().randomDirection().multiplyScalar(size * 0.6);
      b.position.copy(pos).add(off);
      addFx(b, rand(0.6, 0.9), (k) => { b.scale.setScalar(size * (1.2 + 2 * k)); b.material.opacity = 0.9 * (1 - k); b.position.addScaledVector(off, 0.02); });
    }
    const ring = new T.Sprite(spriteMat(warm, tex.ring)); ring.position.copy(pos);
    addFx(ring, 0.5, (k) => { ring.scale.setScalar(size * 9 * k); ring.material.opacity = 0.7 * (1 - k); });
    if (o.debris != null) {
      const dm = new T.MeshStandardMaterial({ color: o.debris, flatShading: true, metalness: 0.4, roughness: 0.6 });
      disposables.push(dm);
      for (let i = 0; i < 5; i++) {
        const d = new T.Mesh(fxGeo.debris, dm), v = new T.Vector3().randomDirection().multiplyScalar(size * rand(3, 6)), spin = rand(4, 10);
        d.position.copy(pos); d.scale.setScalar(size * rand(0.15, 0.3));
        addFx(d, 1.3, (k, dt) => { d.position.addScaledVector(v, dt); d.rotation.x += spin * dt; d.rotation.y += spin * 0.7 * dt; d.scale.multiplyScalar(1 - dt * 0.8); });
      }
    }
    sparks(pos, size * 0.6);
    if (!o.quiet) sfx.sixBoom(size);
    shake = Math.max(shake, Math.min(0.5, size / 25));
  }
  function sparks(pos, size) {
    const n = 14, g = new T.BufferGeometry(), arr = new Float32Array(n * 3), vel = [];
    for (let i = 0; i < n; i++) { arr.set([pos.x, pos.y, pos.z], i * 3); vel.push(new T.Vector3().randomDirection().multiplyScalar(size * rand(4, 10))); }
    g.setAttribute('position', new T.BufferAttribute(arr, 3));
    const m = new T.PointsMaterial({ color: 0xffd9a0, size: Math.max(0.6, size * 0.35), map: tex.glow, blending: T.AdditiveBlending, depthWrite: false, transparent: true });
    const pts = new T.Points(g, m);
    addFx(pts, 0.7, (k, dt) => {
      for (let i = 0; i < n; i++) { arr[i * 3] += vel[i].x * dt; arr[i * 3 + 1] += vel[i].y * dt; arr[i * 3 + 2] += vel[i].z * dt; }
      g.attributes.position.needsUpdate = true; m.opacity = 1 - k;
    });
    pts.userData.dispose = () => g.dispose();
  }
  function smokePuff(pos) {
    const s = new T.Sprite(new T.SpriteMaterial({ map: tex.smoke, color: Math.random() < 0.4 ? 0xff9440 : 0x3a3440, transparent: true, depthWrite: false, opacity: 0.8 }));
    s.position.copy(pos);
    addFx(s, 1.2, (k) => { s.scale.setScalar(4 + 10 * k); s.material.opacity = 0.7 * (1 - k); s.position.y += 0.05; });
  }
  function blast(pos, r) { // a mine: a sphere of fire the size of what it destroys
    explode(pos, 9, { quiet: true });
    const m = new T.MeshBasicMaterial({ color: 0xff9a40, transparent: true, opacity: 0.4, blending: T.AdditiveBlending, depthWrite: false });
    const s = new T.Mesh(fxGeo.sphere, m); s.position.copy(pos);
    addFx(s, 0.55, (k) => { s.scale.setScalar(r * Math.min(1, k * 2.2)); m.opacity = 0.4 * (1 - k); });
  }
  function updateFx(dt) {
    for (let i = fx.length - 1; i >= 0; i--) {
      const f = fx[i];
      f.t += dt;
      f.step(Math.min(1, f.t / f.dur), dt);
      if (f.t >= f.dur) {
        scene.remove(f.obj);
        if (f.obj.material && f.obj.material !== hullMat) f.obj.material.dispose();
        if (f.obj.userData.dispose) f.obj.userData.dispose();
        fx.splice(i, 1);
      }
    }
  }
  function fireTracers(target) {
    for (const g of guns) {
      g.lookAt(target);
      const from = g.localToWorld(new T.Vector3(0, 0, 1.5)), len = from.distanceTo(target);
      const m = new T.MeshBasicMaterial({ color: scatterT > 0 ? 0xd6a8ff : 0x7fe8ff, transparent: true, opacity: 0.9, blending: T.AdditiveBlending, depthWrite: false });
      const b = new T.Mesh(fxGeo.beam, m);
      b.position.lerpVectors(from, target, 0.5); b.lookAt(target); b.scale.set(scatterT > 0 ? 3 : 1.6, scatterT > 0 ? 3 : 1.6, len);
      addFx(b, 0.14, (k) => { m.opacity = 0.9 * (1 - k); });
      const fl = new T.Sprite(spriteMat(0x9ff0ff)); fl.position.copy(from); fl.scale.setScalar(1.4);
      addFx(fl, 0.1, (k) => { fl.material.opacity = 1 - k; });
    }
  }

  // ---- screen geometry, for hits and the HUD
  const sv = new T.Vector3();
  function screenOf(pos) {
    sv.copy(pos).project(camera);
    return { x: (sv.x + 1) / 2 * W, y: (1 - sv.y) / 2 * H, front: sv.z < 1 };
  }
  const pxPerUnit = (depth) => (H / 2) / (Math.tan(S.fov * Math.PI / 360) * Math.max(depth, 0.5));
  function record(now) { // where each target was drawn this frame: its hit circles on screen
    camera.updateMatrixWorld();
    const inv = camera.matrixWorldInverse, w = new T.Vector3(), c = new T.Vector3();
    for (const e of ents) {
      if (!e.obj.visible || e.state === 'gone') { e.hist.push({ t: now, c: [] }); continue; }
      e.obj.updateMatrixWorld();
      const circles = [];
      for (const [x, y, z, r] of e.m.spheres) {
        w.set(x, y, z); e.obj.localToWorld(w);
        c.copy(w).applyMatrix4(inv);
        const depth = -c.z;
        if (depth < 1) continue;
        const s = screenOf(w), minR = e.kind === 'carrier' ? 0 : H * 0.016;
        const k = isFighter(e) ? 0.85 : 1; // (a fighter's sphere covers its wingtips; the middle is what you aim at)
        circles.push([s.x, s.y, Math.max(minR, r * e.obj.scale.x * k * pxPerUnit(depth)), depth, w.x, w.y, w.z]);
      }
      e.hist.push({ t: now, c: circles });
      if (e.hist.length > 45) e.hist.shift();
    }
  }
  function histAt(e, t) {
    for (let i = e.hist.length - 1; i >= 0; i--) if (e.hist[i].t <= t) return e.hist[i];
    return e.hist[0];
  }

  // ---- sectors
  function startSector() {
    quota = S.sectorFighters(sector); spawnT = 1; carrierDue = sector % 3 === 0; carrierSent = false;
    mineT = sector >= 2 ? rand(6, 10) : Infinity; podT = rand(10, 16);
    setPhase('fight'); say('SECTOR ' + sector + (carrierDue ? ': CARRIER' : ''), 2.6); sfx.roundStart();
  }
  function lose() {
    setPhase('lost'); stopSynthwave(); sfx.sixLost();
    for (let i = 0; i < 6; i++) delayed.push({ at: clock + i * 0.25, fn: () => explode(new T.Vector3(rand(-6, 6), rand(-3, 0), rand(-12, -4)), rand(3, 6)) });
    for (const e of ents) if (e.state === 'charge') { e.state = 'weave'; e.t = -999; }
  }

  function update(dt, now) {
    clock += dt; phaseT += dt;
    if (phase === 'fight') {
      spawnT -= dt; mineT -= dt; podT -= dt;
      const fighters = ents.filter(isFighter).length;
      if (quota > 0 && spawnT <= 0 && fighters < Math.min(10, 3 + sector)) {
        const n = Math.min(quota, sector === 1 ? 2 : 3);
        quota -= n;
        spawnSquadron(Math.random() < Math.min(0.4, 0.15 * (sector - 1)) ? 'raptor' : 'dart', n);
        spawnT = rand(3, 5);
      }
      if (carrierDue && !carrierSent && quota <= S.sectorFighters(sector) / 2) { carrierSent = true; spawnCarrier(); }
      if (mineT <= 0) {
        mineT = rand(9, 14);
        const near = ents.filter((e) => isFighter(e) && e.state === 'weave');
        const c = near.length ? pickOf(near).station.clone().add(new T.Vector3(0, 0, -rand(60, 90))) : new T.Vector3(rand(-40, 40), rand(-20, 20), -280);
        spawnMines(c, 3 + Math.floor(rand(0, Math.min(4, sector))));
      }
      if (podT <= 0) { podT = rand(18, 26); spawnPod(hull < 50 && Math.random() < 0.5 ? 'repair' : null); }
      const enemiesLeft = ents.some((e) => isFighter(e) || e.kind === 'carrier' || e.kind === 'missile');
      if (quota === 0 && (!carrierDue || carrierSent) && !enemiesLeft) {
        const bonus = Math.round(hull) * 10 * sector;
        score += bonus; hull = Math.min(S.hull, hull + 10);
        setPhase('clear'); say('SECTOR ' + sector + ' CLEAR  +' + bonus, 3); sfx.roundClear();
      }
      if (hull < 25) { critT -= dt; if (critT <= 0) { critT = 2.5; sfx.sixAlarm(); } }
    } else if (phase === 'clear' && phaseT > 3.5) { sector += 1; startSector(); }

    for (const e of [...ents]) { if (e.dead) continue; if (isFighter(e)) updateFighter(e, dt); else updateOther(e, dt); }
    for (const e of ents) if (e.flash > 0) { e.flash -= dt; e.mat.emissive.setHex(e.flash > 0 ? 0x666666 : 0x000000); }
    updateBolts(dt); updateNova(dt); updateFx(dt);
    for (let i = delayed.length - 1; i >= 0; i--) if (clock >= delayed[i].at) { const d = delayed.splice(i, 1)[0]; d.fn(); }
    if (ents.some((e) => e.kind === 'missile')) { missileBeep -= dt; if (missileBeep <= 0) { missileBeep = 0.45; sfx.sixMissileWarn(); } }
    scatterT = Math.max(0, scatterT - dt);
    shake = Math.max(0, shake - dt * 1.6); hurtFlash = Math.max(0, hurtFlash - dt * 1.8); shieldFlash = Math.max(0, shieldFlash - dt * 2);
    bannerT = Math.max(0, bannerT - dt);
    speedK = phase === 'lost' ? Math.max(0.15, speedK - dt * 0.4) : 1;
    mineGlow.color.setHex(Math.sin(clock * 8) > 0 ? 0xffc040 : 0x402a10);
    for (const x of exhaust) { // the engines flicker (and splutter when the hull's in trouble)
      const sick = hull < 25 && Math.random() < 0.15;
      x.s.scale.setScalar(x.base * (sick ? 0.4 : 0.9 + Math.random() * 0.2) * speedK);
    }
    updateStreaks(dt);
    for (let i = popups.length - 1; i >= 0; i--) if (clock - popups[i].t > 1.4) popups.splice(i, 1);
    // the turret sways as the ship weaves; hits shake it
    const sk = shake * shake;
    camera.position.set(Math.sin(clock * 0.37) * 0.6 + (Math.random() - 0.5) * sk * 1.2, Math.sin(clock * 0.29) * 0.35 + (Math.random() - 0.5) * sk, 0);
    camera.rotation.set(Math.sin(clock * 0.23) * 0.015, Math.PI * 0 + Math.sin(clock * 0.31) * 0.02, Math.sin(clock * 0.19) * 0.03 + (Math.random() - 0.5) * sk * 0.05);
  }

  // ---- HUD (2D canvas, over the 3D)
  function drawHud() {
    // lock-on rings: cyan closes in on whoever is about to fire
    for (const e of ents) {
      const h = e.hist[e.hist.length - 1];
      if (!h || !h.c.length) continue;
      const [x, y, r] = h.c[0];
      if (isFighter(e) && e.state === 'charge') {
        const k = clamp(e.t / e.windup, 0, 1), rr = r * 1.15 + (1 - k) * H * 0.14;
        ctx.lineWidth = 3 + 2 * k; ctx.strokeStyle = 'rgba(80, 240, 255, ' + (0.55 + 0.45 * k) + ')';
        ctx.beginPath(); ctx.arc(x, y, rr, 0, Math.PI * 2); ctx.stroke();
        for (let i = 0; i < 4; i++) { // ticks
          const a = i * Math.PI / 2 + clock * 2;
          ctx.beginPath(); ctx.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); ctx.lineTo(x + Math.cos(a) * (rr + H * 0.02), y + Math.sin(a) * (rr + H * 0.02)); ctx.stroke();
        }
        if (e.kind === 'raptor') text('MISSILE', x, y - rr - H * 0.02, H * 0.022, '#ffd36a', 'center', '800');
      } else if (e.kind === 'missile') {
        const s = Math.max(r * 1.4, H * 0.03);
        ctx.lineWidth = 3; ctx.strokeStyle = Math.sin(clock * 16) > 0 ? '#ffd36a' : '#ff9f40';
        ctx.beginPath(); ctx.moveTo(x, y - s); ctx.lineTo(x + s, y); ctx.lineTo(x, y + s); ctx.lineTo(x - s, y); ctx.closePath(); ctx.stroke();
      } else if (e.kind === 'pod') {
        const c = '#' + S.pods[e.ptype].color.toString(16).padStart(6, '0');
        text(S.pods[e.ptype].label, x, y - Math.max(r, H * 0.02) - H * 0.022, H * 0.024, c, 'center', '800');
      }
    }
    // carrier armour
    const car = ents.find((e) => e.kind === 'carrier' && e.state !== 'gone');
    if (car) {
      const bw = W * 0.3, x = W / 2 - bw / 2, y = H * 0.115;
      text('CARRIER', x - W * 0.01, y + H * 0.008, H * 0.024, C.dim, 'right', '800');
      ctx.fillStyle = 'rgba(10, 8, 24, 0.7)'; ctx.fillRect(x, y, bw, H * 0.016);
      ctx.fillStyle = '#b18cff'; ctx.fillRect(x, y, bw * Math.max(0, car.hp) / car.maxHp, H * 0.016);
    }
    // popups
    for (const p of popups) {
      const k = (clock - p.t) / 1.4;
      ctx.globalAlpha = Math.max(0, 1 - k * k);
      text(p.text, p.x, p.y - H * 0.05 - k * H * 0.06, H * 0.034, p.color, 'center', '800');
    }
    ctx.globalAlpha = 1;
    // hurt: the edges of the view flash amber (shield: blue)
    if (hurtFlash > 0 || shieldFlash > 0) {
      const g = ctx.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, H * 0.95);
      const c = shieldFlash > hurtFlash ? '90, 170, 255' : '255, 170, 60', a = Math.max(hurtFlash, shieldFlash) * 0.55;
      g.addColorStop(0, 'rgba(' + c + ', 0)'); g.addColorStop(1, 'rgba(' + c + ', ' + a + ')');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    }
    if (phase === 'title' || phase === 'over') return;
    // the bar
    const y = H * 0.94, s = H * 0.03;
    ctx.fillStyle = 'rgba(8, 8, 22, 0.72)';
    roundRect(W * 0.02, H * 0.895, W * 0.96, H * 0.09, 12); ctx.fill();
    text('HULL', W * 0.035, y, s, C.dim, 'left', '800');
    const hx = W * 0.09, hw = W * 0.22, low = hull < 25;
    ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.fillRect(hx, y - s * 0.5, hw, s);
    ctx.fillStyle = hull > 50 ? '#55e6c8' : hull > 25 ? '#ffd36a' : (Math.sin(clock * 10) > 0 ? '#ff9f40' : '#7a4a20');
    ctx.fillRect(hx, y - s * 0.5, hw * hull / S.hull, s);
    text(Math.round(hull) + '%', hx + hw + W * 0.008, y, s * 0.9, low ? '#ffb060' : C.text, 'left', '800');
    text('SHIELD', W * 0.4, y, s, C.dim, 'left', '800');
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = i < shield ? '#6ab8ff' : 'rgba(255,255,255,0.12)';
      ctx.beginPath(); ctx.arc(W * 0.49 + i * s * 1.3, y, s * 0.42, 0, Math.PI * 2); ctx.fill();
    }
    text('SECTOR ' + sector, W * 0.6, y, s * 1.05, C.text, 'center', '800');
    if (scatterT > 0) text('SCATTER ' + Math.ceil(scatterT), W * 0.71, y, s * 0.9, '#d6b0ff', 'center', '800');
    text(String(score).padStart(7, '0'), W * 0.965, y, s * 1.3, C.text, 'right', '800');
    if (combo > 1 && clock - comboT < 1.8) text('x' + Math.min(5, combo) + ' COMBO', W * 0.965, H * 0.86, s * 1.1, '#ffe27a', 'right', '800');
    if (low && phase === 'fight' && Math.sin(clock * 6) > 0) text('HULL CRITICAL', W / 2, H * 0.8, H * 0.04, '#ffb060', 'center', '800');
    if (bannerT > 0) {
      ctx.globalAlpha = Math.min(1, bannerT * 2);
      text(banner, W / 2, H * 0.22, H * 0.065, C.text, 'center', '800');
      ctx.globalAlpha = 1;
    }
  }

  function render() {
    const dpr = window.devicePixelRatio || 1;
    if (renderer.getPixelRatio() !== dpr) renderer.setPixelRatio(dpr);
    const sz = renderer.getSize(new T.Vector2());
    if (sz.x !== W || sz.y !== H) { renderer.setSize(W, H, false); }
    if (Math.abs(camera.aspect - W / H) > 1e-3) { camera.aspect = W / H; camera.updateProjectionMatrix(); }
    if (anaglyph) { if (!stereo) stereo = sixAnaglyph(T, renderer); stereo.render(scene, camera); }
    else renderer.render(scene, camera);
  }

  function shoot(x, y, lagMs) {
    sfx.sixLaser(scatterT > 0);
    const t = performance.now() - lagMs, slack = W * 0.01 * (scatterT > 0 ? 3 : 1);
    const hits = [];
    for (const e of ents) {
      if (e.dead) continue;
      const h = histAt(e, t);
      if (!h) continue;
      let best = null;
      for (const c of h.c) if (Math.hypot(x - c[0], y - c[1]) <= c[2] + slack && (!best || c[3] < best[3])) best = c;
      if (best) hits.push({ e, c: best });
    }
    hits.sort((a, b) => a.c[3] - b.c[3]);
    const take = hits.slice(0, scatterT > 0 ? 3 : 1);
    // tracers to what it hit, or out into space along the line of the shot
    const target = take.length ? new T.Vector3(take[0].c[4], take[0].c[5], take[0].c[6])
      : new T.Vector3((x / W) * 2 - 1, -(y / H) * 2 + 1, 0.5).unproject(camera).sub(camera.position).normalize().multiplyScalar(300).add(camera.position);
    fireTracers(target);
    for (const h of take) hitEnt(h.e, new T.Vector3(h.c[4], h.c[5], h.c[6]));
  }

  function cleanup() {
    for (const e of [...ents]) removeEnt(e);
    for (const f of fx) { scene.remove(f.obj); if (f.obj.material) f.obj.material.dispose(); if (f.obj.userData.dispose) f.obj.userData.dispose(); }
    for (const b of bolts) b.s.material.dispose();
    scene.traverse((o) => { if (o.isSprite) o.material.dispose(); });
    if (nova) { nova.s.geometry.dispose(); nova.s.material.dispose(); }
    for (const d of disposables) d.dispose();
  }

  // the title screen's sky: a few fighters weaving for show
  for (let i = 0; i < 4; i++) addEnt(i === 3 ? 'raptor' : 'dart', new T.Vector3(rand(-60, 60), rand(-20, 40), -rand(500, 700)), { station: stationPoint(), weaveFor: 999, hp: 99, show: true });

  function newGame() {
    for (const e of [...ents]) removeEnt(e);
    sector = 1; score = 0; hull = S.hull; shield = 0; novas = 1; scatterT = 0; kills = 0; combo = 0;
    startSector(); setSynthwaveIntensity(0);
  }

  return {
    noDisplayList: true, // see the note at the top: the server uses its classic detector for this game
    enter() { last = 0; sixGL.canvas.style.display = 'block'; startSynthwave(); },
    exit() { sixGL.canvas.style.display = 'none'; stopSynthwave(); cleanup(); },
    buttons() {
      if (phase === 'title') return [
        btn('Launch', 0.5, 0.56, 0.3, 0.11, () => newGame()),
        btn('3D glasses: ' + (anaglyph ? 'ON' : 'OFF'), 0.5, 0.7, 0.3, 0.1, () => { anaglyph = !anaglyph; sixPrefs.anaglyph = anaglyph; }),
        btn('Menu', 0.5, 0.83, 0.3, 0.09, () => go(menuScene)),
      ];
      if (phase === 'over') return [
        btn('Again', 0.4, 0.68, 0.18, 0.1, () => go(checkSix())),
        btn('Menu', 0.6, 0.68, 0.18, 0.1, () => go(menuScene)),
      ];
      if (phase === 'fight' && novas > 0) return [Object.assign(btn('NOVA x' + novas, 0.115, 0.825, 0.15, 0.075, fireNova), { quiet: true })];
      return [];
    },
    shot(x, y, lagMs) {
      if (phase === 'over') return;
      shoot(x, y, lagMs || 0);
    },
    draw(now) {
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
      last = now;
      update(dt, now);
      if (phase === 'lost' && phaseT > 2.6) { setPhase('over'); }
      render();
      record(now);
      drawHud();
      if (phase === 'title') {
        text('CHECK SIX', W / 2, H * 0.22, H * 0.12, '#e8f1ff', 'center', '900');
        text('Tail gunner. They’re coming up behind you.', W / 2, H * 0.33, H * 0.034, '#9fb6e0', 'center', '700');
        text('Shoot fighters before the cyan ring closes · shoot mines to blow up everything near them · shoot pods to collect', W / 2, H * 0.4, H * 0.024, '#7d93bb', 'center', '600');
        if (anaglyph) text('Red/cyan glasses: red lens on the LEFT eye', W / 2, H * 0.92, H * 0.026, '#9fb6e0', 'center', '700');
      }
      if (phase === 'over') {
        ctx.fillStyle = C.panel;
        roundRect(W * 0.3, H * 0.18, W * 0.4, H * 0.6, 18); ctx.fill();
        text('SHIP LOST', W / 2, H * 0.28, H * 0.07, C.text, 'center', '900');
        text(score + ' points', W / 2, H * 0.4, H * 0.06, '#e8c35a', 'center', '800');
        text('Sector ' + sector + ' · ' + kills + ' kills', W / 2, H * 0.5, H * 0.032, C.dim, 'center', '700');
      }
    },
    debug: () => ({ phase, sector, hull, shield, novas, score, scatter: scatterT, anaglyph, quota, combo,
      ents: ents.map((e) => { const h = e.hist[e.hist.length - 1], c = h && h.c[0]; return { kind: e.kind, state: e.state, hp: e.hp, ptype: e.ptype, dist: -e.obj.position.z, sx: c ? c[0] : null, sy: c ? c[1] : null, sr: c ? c[2] : null }; }) }),
    _start: () => newGame(),
    _sector(n) { for (const e of [...ents]) removeEnt(e); sector = n; startSector(); },
    _spawn(kind, ptype) {
      if (kind === 'carrier') spawnCarrier();
      else if (kind === 'mine') spawnMines(new T.Vector3(0, 0, -120), 1);
      else if (kind === 'pod') { const e = spawnPod(ptype); e.obj.position.set(0, 0, -80); e.vel.set(0, 0, 0); }
      else spawnSquadron(kind, 1);
    },
    _hull(n) { hull = n; },
    _place(kind, x, y, z) { // a target parked at an exact spot (tests)
      const p = new T.Vector3(x, y, z);
      if (kind === 'mine') spawnMines(p, 1), ents[ents.length - 1].obj.position.copy(p), ents[ents.length - 1].vel.set(0, 0, 0);
      else addEnt(kind, p, { hp: kind === 'raptor' ? 3 : 1, state: 'weave', station: p.clone(), weaveFor: 999 });
    },
    _anaglyph(v) { anaglyph = v; },
  };
}
