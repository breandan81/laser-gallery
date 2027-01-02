// Sound for Laser Gallery, shared by the game and the /sounds test page. A few recorded samples
// (static/sfx/*.mp3, cut from generated clips by art/make_sfx.py) plus effects synthesised with
// Web Audio. Every sample has a synthesised fallback, so nothing goes silent if one fails to load.
'use strict';

let audio = null, master = null;
const samples = {};
const SAMPLE_FILES = {
  pastureMoo: 'pasture_cand_a.mp3', pastureMooScared: 'pasture_cand_g.mp3', // until chosen on /sounds
  dogLaugh: 'dog_laugh.mp3', dogProud: 'dog_proud.mp3', badHoomin: 'bad_hoomin.mp3',
  quack1: 'quack1.mp3', quack2: 'quack2.mp3', quack3: 'quack3.mp3',
};
// Siege Breaker's voices and gunfire (art/make_siege_sfx.py): siege_thug1_taunt.mp3 -> siegeThug1Taunt
for (const n of ['thug1_taunt', 'thug2_taunt', 'thug3_taunt', 'thug1_yell', 'thug2_yell', 'thug3_yell', 'boss_line',
  'boss_grunt', 'boss_roar', 'boss_fall', 'burst', 'boss_burst', 'hf_help', 'hf_please', 'hf_thanks', 'hf2_help',
  'hf2_please', 'hf2_thanks', 'hm_help', 'hm_please', 'hm_thanks', 'hm_hurt']) {
  SAMPLE_FILES['siege' + n.split('_').map((w) => w[0].toUpperCase() + w.slice(1)).join('')] = 'siege_' + n + '.mp3';
}

function initAudio() {
  if (audio) { if (audio.state === 'suspended') audio.resume(); return; }
  try { audio = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return; }
  master = audio.createGain();
  master.gain.value = 0.9;
  master.connect(audio.destination);
  for (const [name, file] of Object.entries(SAMPLE_FILES)) {
    fetch('/static/sfx/' + file).then((r) => r.arrayBuffer()).then((b) => audio.decodeAudioData(b))
      .then((buf) => { samples[name] = buf; }).catch(() => {});
  }
}

// Pea Brains' zombies (art/make_lawn_sfx.py): lawn_walker_groan1.mp3 -> lawnWalkerGroan1
for (const n of ['walker_groan1', 'walker_groan2', 'runner_groan', 'brute_groan', 'walker_fall', 'runner_fall', 'brute_fall']) {
  SAMPLE_FILES['lawn' + n.split('_').map((w) => w[0].toUpperCase() + w.slice(1)).join('')] = 'lawn_' + n + '.mp3';
}

for (const c of 'abcdefghi') SAMPLE_FILES['pastureCand' + c] = 'pasture_cand_' + c + '.mp3';

const later = (ms, fn) => setTimeout(fn, ms);
const pick = (list) => list[Math.floor(Math.random() * list.length)];

// returns the playing source (so it can be cut off with .stop()), or null if not loaded
function play(name, rate, vol) {
  if (!audio || !samples[name]) return null;
  const src = audio.createBufferSource(), g = audio.createGain();
  src.buffer = samples[name];
  src.playbackRate.value = rate || 1;
  g.gain.value = vol == null ? 1 : vol;
  src.connect(g); g.connect(master);
  src.start();
  return src;
}

// a pitched oscillator sweeping f0 -> f1, with an exponential fade
function tone(f0, f1, dur, type, vol, delay) {
  if (!audio) return;
  const t = audio.currentTime + (delay || 0), osc = audio.createOscillator(), g = audio.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(f0, t);
  osc.frequency.exponentialRampToValueAtTime(f1, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(g); g.connect(master);
  osc.start(t); osc.stop(t + dur + 0.02);
}

let noiseBuf = null;
function noiseBuffer() {
  if (!noiseBuf) {
    const n = audio.sampleRate * 2;
    noiseBuf = audio.createBuffer(1, n, audio.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
  }
  return noiseBuf;
}

// filtered noise: o = {dur, vol, type, f0, f1, q, attack, delay}
function burst(o) {
  if (!audio) return;
  const t = audio.currentTime + (o.delay || 0), src = audio.createBufferSource();
  const f = audio.createBiquadFilter(), g = audio.createGain();
  src.buffer = noiseBuffer();
  f.type = o.type || 'lowpass';
  f.Q.value = o.q || 0.7;
  f.frequency.setValueAtTime(o.f0, t);
  f.frequency.exponentialRampToValueAtTime(o.f1 || o.f0, t + o.dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(o.vol, t + (o.attack || 0.003));
  g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
  src.connect(f); f.connect(g); g.connect(master);
  src.start(t, Math.random()); src.stop(t + o.dur + 0.02);
}

// a little tune: notes = [[freq, beats], ...]; 0 = rest
function tune(notes, beat, type, vol) {
  let t = 0;
  for (const [f, b] of notes) {
    if (f) { tone(f, f, b * beat * 0.95, type, vol, t); tone(f / 2, f / 2, b * beat * 0.9, 'triangle', vol * 0.5, t); }
    t += b * beat;
  }
}
const N = { G3: 196, A3: 220, C4: 262, D4: 294, E4: 330, F4: 349, G4: 392, A4: 440, B4: 494,
  C5: 523, D5: 587, E5: 659, F5: 698, G5: 784, A5: 880, C6: 1047 };

// ---------------------------------------------------------------- marsh ambience
let ambience = null;
function startAmbience() {
  if (!audio || ambience) return;
  const src = audio.createBufferSource(), f = audio.createBiquadFilter(), g = audio.createGain();
  const lfo = audio.createOscillator(), lfoGain = audio.createGain();
  src.buffer = noiseBuffer(); src.loop = true;
  f.type = 'lowpass'; f.frequency.value = 420;
  g.gain.value = 0.035;                       // wind, swelling slowly
  lfo.frequency.value = 0.13; lfoGain.gain.value = 0.02;
  lfo.connect(lfoGain); lfoGain.connect(g.gain);
  src.connect(f); f.connect(g); g.connect(master);
  src.start(); lfo.start();
  const birds = setInterval(() => {           // a distant songbird now and then
    if (Math.random() < 0.55) return;
    const base = 2600 + Math.random() * 1400, n = 2 + Math.floor(Math.random() * 3);
    for (let i = 0; i < n; i++) tone(base, base * (1.15 + Math.random() * 0.2), 0.07, 'sine', 0.025, i * 0.11);
  }, 1700);
  ambience = { stop() { clearInterval(birds); src.stop(); lfo.stop(); } };
}
function stopAmbience() { if (ambience) { ambience.stop(); ambience = null; } }

// ---------------------------------------------------------------- pasture: theremin music
// An eerie 1950s flying-saucer tune, played live: a theremin (a sine with a little 2nd and 3rd
// harmonic, vibrato, gliding note to note) over a soft bass and vibraphone-ish pings. D minor,
// 32 beats round and round.
const THEREMIN_TUNE = [ // [semitones above D4 (null = rest), beats]
  [0, 2], [3, 1], [7, 3], [6, 1], [7, 1],
  [10, 2], [8, 1], [7, 1], [3, 4],
  [0, 2], [2, 1], [3, 1], [7, 2], [12, 2],
  [11, 3], [null, 1], [7, 4],
];
const THEREMIN_CHORDS = [[0, 3, 7], [3, 7, 10], [-4, 0, 3], [-5, -1, 2]]; // Dm, F, Bb, A: 8 beats each
let theremin = null;
function startTheremin() {
  if (!audio || theremin) return;
  const beat = 0.8, D4 = 293.66, hz = (s) => D4 * Math.pow(2, s / 12);
  const out = audio.createGain();
  out.gain.setValueAtTime(0.0001, audio.currentTime);
  out.gain.exponentialRampToValueAtTime(1, audio.currentTime + 1.5);
  out.connect(master);
  const osc = audio.createOscillator(), vol = audio.createGain();
  osc.setPeriodicWave(audio.createPeriodicWave(new Float32Array([0, 0, 0, 0]), new Float32Array([0, 1, 0.16, 0.05])));
  const vib = audio.createOscillator(), vibAmt = audio.createGain();
  vib.frequency.value = 5.7; vibAmt.gain.value = 6;
  vib.connect(vibAmt); vibAmt.connect(osc.frequency);
  vol.gain.value = 0;
  osc.connect(vol); vol.connect(out);
  osc.frequency.value = D4;
  osc.start(); vib.start();
  let next = audio.currentTime + 0.3, step = 0, chordBeat = 0;
  const notes = [];
  for (const [s, b] of THEREMIN_TUNE) { notes.push({ s, b, at: chordBeat }); chordBeat += b; }
  const schedule = () => {
    while (next < audio.currentTime + 0.5) {
      const n = notes[step];
      if (n.s === null) vol.gain.setTargetAtTime(0, next, 0.12);
      else {
        osc.frequency.setTargetAtTime(hz(n.s), next, 0.07);           // the glide
        vol.gain.setTargetAtTime(0.13, next, 0.09);
        vol.gain.setTargetAtTime(0.09, next + n.b * beat * 0.6, 0.2);  // and a sag through long notes
      }
      // the band, a beat at a time through this note
      for (let k = 0; k < n.b; k++) {
        const bt = n.at + k, t = next + k * beat, ch = THEREMIN_CHORDS[Math.floor(bt / 8) % 4];
        if (bt % 2 === 0) tone(hz(ch[0] - 24), hz(ch[0] - 24), beat * 1.6, 'triangle', 0.09, t - audio.currentTime);
        const ping = hz(ch[(bt * 2) % 3] + 12);
        tone(ping, ping, 0.6, 'sine', 0.025, t - audio.currentTime);
        tone(hz(ch[(bt * 2 + 1) % 3] + 12), hz(ch[(bt * 2 + 1) % 3] + 12), 0.6, 'sine', 0.018, t + beat / 2 - audio.currentTime);
      }
      next += n.b * beat;
      step = (step + 1) % notes.length;
    }
  };
  schedule();
  const timer = setInterval(schedule, 120);
  theremin = {
    stop() {
      clearInterval(timer);
      const t = audio.currentTime;
      out.gain.cancelScheduledValues(t); out.gain.setValueAtTime(out.gain.value || 0.0001, t);
      out.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
      osc.stop(t + 0.7); vib.stop(t + 0.7);
    },
  };
}
function stopTheremin() { if (theremin) { theremin.stop(); theremin = null; } }

// a cow's moo, synthesised (when the recording isn't loaded): a buzzy low voice through a
// filter that opens and closes, "mmm-OOO-oo"
function synthMoo(pitch, dur) {
  if (!audio) return;
  const t = audio.currentTime, o = audio.createOscillator(), f = audio.createBiquadFilter(), g = audio.createGain();
  o.type = 'sawtooth';
  o.frequency.setValueAtTime(120 * pitch, t); o.frequency.linearRampToValueAtTime(150 * pitch, t + dur * 0.3);
  o.frequency.linearRampToValueAtTime(105 * pitch, t + dur);
  f.type = 'lowpass'; f.Q.value = 4;
  f.frequency.setValueAtTime(300, t); f.frequency.linearRampToValueAtTime(1100, t + dur * 0.35);
  f.frequency.linearRampToValueAtTime(450, t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.35, t + 0.15);
  g.gain.setValueAtTime(0.35, t + dur * 0.7); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(f); f.connect(g); g.connect(master);
  o.start(t); o.stop(t + dur + 0.05);
}

// a sound that runs until stopped: the tractor beam's rising warble (dur: how long it takes to lift)
function beamHum(dur) {
  if (!audio) return { stop() {} };
  const t = audio.currentTime, o = audio.createOscillator(), g = audio.createGain();
  const lfo = audio.createOscillator(), depth = audio.createGain();
  o.type = 'triangle';
  o.frequency.setValueAtTime(160, t); o.frequency.exponentialRampToValueAtTime(520, t + dur);
  lfo.frequency.setValueAtTime(7, t); lfo.frequency.linearRampToValueAtTime(16, t + dur);
  depth.gain.value = 30;
  lfo.connect(depth); depth.connect(o.frequency);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.06, t + 0.3);
  o.connect(g); g.connect(master);
  o.start(t); lfo.start(t);
  let done = false;
  return { stop() {
    if (done) return; done = true;
    const n = audio.currentTime;
    g.gain.cancelScheduledValues(n); g.gain.setValueAtTime(Math.max(0.0001, g.gain.value), n);
    g.gain.exponentialRampToValueAtTime(0.0001, n + 0.15);
    o.stop(n + 0.2); lfo.stop(n + 0.2);
  } };
}

// the ghost round's stream: a crackling buzz that runs until stopped (two nodes and a noise source)
function streamHum() {
  if (!audio) return { stop() {} };
  const t = audio.currentTime, o = audio.createOscillator(), g = audio.createGain();
  const n = audio.createBufferSource(), f = audio.createBiquadFilter(), ng = audio.createGain();
  o.type = 'sawtooth'; o.frequency.value = 110;
  n.buffer = noiseBuffer(); n.loop = true; f.type = 'bandpass'; f.frequency.value = 2500; f.Q.value = 0.8;
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.05, t + 0.05);
  ng.gain.setValueAtTime(0.0001, t); ng.gain.exponentialRampToValueAtTime(0.12, t + 0.05);
  o.connect(g); g.connect(master); n.connect(f); f.connect(ng); ng.connect(master);
  o.start(t); n.start(t, Math.random());
  let done = false;
  return { stop() {
    if (done) return; done = true;
    const e = audio.currentTime;
    for (const gg of [g, ng]) { gg.gain.cancelScheduledValues(e); gg.gain.setValueAtTime(Math.max(0.0001, gg.gain.value), e); gg.gain.exponentialRampToValueAtTime(0.0001, e + 0.08); }
    o.stop(e + 0.1); n.stop(e + 0.1);
  } };
}

// ---------------------------------------------------------------- pea brains: spooky waltz
// A creepy music box in A minor over a slow organ oom-pah-pah, 3/4, 8 bars round and round.
const SPOOKY_BARS = [ // [melody (semitones above A4) x3, chord (semitones above A2)]
  [[0, 3, 7], [0, 3, 7]], [[12, 11, 7], [0, 3, 7]], [[5, 8, 12], [5, 8, 12]], [[14, 11, 7], [7, 11, 14]],
  [[0, 3, 7], [0, 3, 7]], [[8, 12, 15], [8, 12, 15]], [[5, 8, 5], [5, 8, 12]], [[11, 7, 4], [7, 11, 14]],
];
let spooky = null;
function startSpooky() {
  if (!audio || spooky) return;
  const beat = 0.42, A4 = 440, hz = (s, base) => (base || A4) * Math.pow(2, s / 12);
  let next = audio.currentTime + 0.3, bar = 0;
  const schedule = () => {
    while (next < audio.currentTime + 0.6) {
      const [mel, ch] = SPOOKY_BARS[bar];
      for (let b = 0; b < 3; b++) {
        const d = next + b * beat - audio.currentTime, f = hz(mel[b]);
        tone(f, f * 0.995, 0.9, 'sine', 0.05, d);           // the music box: a ping and a faint octave
        tone(f * 2, f * 2, 0.35, 'sine', 0.012, d);
        if (b === 0) tone(hz(ch[0], 110) / 2, hz(ch[0], 110) / 2, beat * 1.4, 'triangle', 0.1, d);
        else for (const c of ch.slice(1)) tone(hz(c, 110), hz(c, 110), beat * 0.7, 'triangle', 0.025, d);
      }
      next += 3 * beat;
      bar = (bar + 1) % SPOOKY_BARS.length;
    }
  };
  schedule();
  const timer = setInterval(schedule, 150);
  spooky = { stop() { clearInterval(timer); } };
}
function stopSpooky() { if (spooky) { spooky.stop(); spooky = null; } }

// ---------------------------------------------------------------- check six: synthwave
// Driving 80s space synth, played live: four-on-the-floor kick, snare on 2 and 4, off-beat hats,
// a rolling sawtooth bass, an arpeggio through a delay, a pad; at intensity 1 (a carrier fight) a
// lead melody comes in over the top. A minor, 112 bpm, 8 bars (Am F C G | Am F G E) round and round.
const SYNTH_BARS = [ // [bass root (semitones above A1), chord (semitones above A3)]
  [0, [0, 3, 7]], [8, [-4, 0, 3]], [3, [3, 7, 10]], [10, [-2, 2, 5]],
  [0, [0, 3, 7]], [8, [-4, 0, 3]], [10, [-2, 2, 5]], [7, [-1, 4, 7]],
];
const SYNTH_LEAD = [ // [semitones above A4, sixteenths] — 8 bars of 16
  [7, 4], [12, 4], [15, 6], [14, 2], [12, 8], [10, 4], [8, 4], [7, 4], [10, 4], [15, 8], [17, 6], [15, 2], [14, 8],
  [7, 4], [12, 4], [15, 4], [19, 4], [20, 8], [19, 4], [15, 4], [17, 8], [14, 4], [10, 4], [11, 8], [14, 4], [19, 4],
];
let synthwave = null, synthIntensity = 0, synthBuffers = null, synthRendering = null;
// Played live, this graph (dozens of oscillators, filters and a feedback delay at once) was more than
// the onn's audio thread could keep up with: a moment of music, then silence, sound effects included.
// So the 8-bar loop is rendered ONCE, offline, into two buffers (band, lead), then simply looped.
function synthScore(ac, lead) {
  const step = 60 / 112 / 4, A1 = 55, A3 = 220, A4 = 440, hz = (base, s) => base * Math.pow(2, s / 12);
  const out = ac.createGain(); out.connect(ac.destination);
  const delay = ac.createDelay(1), fb = ac.createGain(), wet = ac.createGain();
  delay.delayTime.value = step * 3; fb.gain.value = 0.32; wet.gain.value = 0.3;
  delay.connect(fb); fb.connect(delay); delay.connect(wet); wet.connect(out);
  const nb = ac.createBuffer(1, ac.sampleRate, ac.sampleRate), nd = nb.getChannelData(0);
  for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
  const env = (g, t, vol, attack, dur) => {
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.setValueAtTime(vol, t + Math.max(attack, dur * 0.6)); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  };
  const sweep = (t, f0, f1, dur, type, vol) => {
    const o = ac.createOscillator(), g = ac.createGain(); o.type = type;
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(out); o.start(t); o.stop(t + dur + 0.02);
  };
  const noise = (t, dur, vol, type, f0, q) => {
    const src = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
    src.buffer = nb; f.type = type; f.frequency.value = f0; f.Q.value = q || 1;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(out); src.start(t, Math.random() * 0.5); src.stop(t + dur + 0.02);
  };
  const note = (o) => {
    const t = o.t, g = ac.createGain();
    env(g, t, o.vol, o.attack || 0.005, o.dur);
    let head = g;
    if (o.cut) {
      const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = o.q || 1;
      f.frequency.setValueAtTime(o.cut[0], t); f.frequency.exponentialRampToValueAtTime(o.cut[1], t + o.dur * 0.25);
      f.frequency.exponentialRampToValueAtTime(o.cut[2] || o.cut[0], t + o.dur);
      f.connect(g); head = f;
    }
    for (const [type, f, det] of o.osc) {
      const osc = ac.createOscillator(); osc.type = type; osc.frequency.value = f; osc.detune.value = det || 0;
      if (o.vib) { const l = ac.createOscillator(), d = ac.createGain(); l.frequency.value = 5.5; d.gain.value = f * 0.012; l.connect(d); d.connect(osc.frequency); l.start(t + 0.15); l.stop(t + o.dur + 0.05); }
      osc.connect(head); osc.start(t); osc.stop(t + o.dur + 0.05);
    }
    g.connect(out);
    if (o.echo) g.connect(delay);
  };
  const leadAt = [];
  { let at = 0; for (const [s, n] of SYNTH_LEAD) { leadAt[at] = [s, n]; at += n; } }
  for (let i = 0; i < 128; i++) { // (once; the echoes ringing past the end get folded back onto the start)
    const t = i * step, k = i % 128, bar = SYNTH_BARS[Math.floor(k / 16)], s = k % 16;
    if (lead) {
      if (leadAt[k]) { const [ls, ln] = leadAt[k]; note({ t, dur: step * ln * 0.95, vol: 0.055, attack: 0.02, vib: true, osc: [['sawtooth', hz(A4, ls)], ['square', hz(A4, ls), 6]], cut: [1500, 3200, 1800], echo: true }); }
      if (s % 2 === 1) noise(t, 0.03, 0.04, 'highpass', 9000);
      continue;
    }
    if (s % 4 === 0) { sweep(t, 150, 42, 0.28, 'sine', 0.55); noise(t, 0.02, 0.25, 'highpass', 3000); }
    if (s === 4 || s === 12) { noise(t, 0.25, 0.32, 'bandpass', 1900, 0.7); sweep(t, 220, 130, 0.1, 'triangle', 0.14); }
    if (s % 4 === 2) noise(t, 0.045, 0.09, 'highpass', 7500);
    if (s % 2 === 0) { const f = hz(A1, bar[0]) * (s % 4 === 2 ? 2 : 1); note({ t, dur: step * 1.8, vol: 0.2, osc: [['sawtooth', f], ['sawtooth', f, 9]], cut: [250, 1100, 260], q: 4 }); }
    { const ch = bar[1], tones = [ch[0], ch[1], ch[2], ch[0] + 12]; note({ t, dur: step * 0.9, vol: 0.035, osc: [['square', hz(A4, tones[s % 4])]], cut: [1800, 3500, 1500], echo: true }); }
    if (s === 0) for (const c of bar[1]) note({ t, dur: step * 16, vol: 0.018, attack: 0.4, osc: [['sawtooth', hz(A3, c), -8], ['sawtooth', hz(A3, c), 8]], cut: [700, 1400, 700] });
  }
  return 128 * step;
}
function renderSynthwave() {
  if (synthBuffers) return Promise.resolve(synthBuffers);
  if (synthRendering) return synthRendering;
  const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const sr = 24000, loop = 128 * (60 / 112 / 4), tail = 1.5;
  const one = (lead) => {
    const ac = new OAC(2, Math.ceil(sr * (loop + tail)), sr);
    synthScore(ac, lead);
    return ac.startRendering().then((full) => {
      const n = Math.round(sr * loop), b = audio.createBuffer(2, n, sr);
      for (let c = 0; c < 2; c++) {
        const src = full.getChannelData(c), dst = b.getChannelData(c);
        dst.set(src.subarray(0, n));
        for (let i = n; i < src.length; i++) dst[i - n] += src[i];
        for (let i = 0; i < n; i++) dst[i] *= 0.85; // (headroom)
      }
      return b;
    });
  };
  synthRendering = one(false).then((band) => one(true).then((lead) => (synthBuffers = { band, lead })));
  synthRendering.catch(() => { synthRendering = null; });
  return synthRendering;
}
function setSynthwaveIntensity(n) {
  synthIntensity = n;
  if (synthwave && synthwave.leadGain) {
    const g = synthwave.leadGain.gain, t = audio.currentTime;
    g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(n > 0 ? 1 : 0, t + 1);
  }
}
function startSynthwave() {
  if (!audio || synthwave) return;
  const me = { stopped: false, leadGain: null, srcs: [], out: null, stop() {
    this.stopped = true;
    if (!this.out) return;
    const t = audio.currentTime, out = this.out;
    out.gain.cancelScheduledValues(t); out.gain.setValueAtTime(Math.max(0.0001, out.gain.value), t);
    out.gain.exponentialRampToValueAtTime(0.0001, t + 0.8);
    for (const s of this.srcs) s.stop(t + 0.9);
    setTimeout(() => out.disconnect(), 1500);
  } };
  synthwave = me;
  renderSynthwave().then((b) => {
    if (me.stopped) return;
    const t = audio.currentTime + 0.05, out = audio.createGain(), lg = audio.createGain();
    out.gain.setValueAtTime(0.0001, t); out.gain.exponentialRampToValueAtTime(0.9, t + 1.2);
    out.connect(master); lg.gain.value = synthIntensity > 0 ? 1 : 0; lg.connect(out);
    for (const [buf, dest] of [[b.band, out], [b.lead, lg]]) {
      const src = audio.createBufferSource(); src.buffer = buf; src.loop = true; src.connect(dest); src.start(t); me.srcs.push(src);
    }
    me.out = out; me.leadGain = lg;
  }).catch(() => {});
}
function stopSynthwave() { if (synthwave) { synthwave.stop(); synthwave = null; } synthIntensity = 0; }

// a zombie's groan, synthesised (when the recording isn't loaded)
function synthGroan(pitch, dur) {
  if (!audio) return;
  const t = audio.currentTime, o = audio.createOscillator(), f = audio.createBiquadFilter(), g = audio.createGain();
  o.type = 'sawtooth';
  o.frequency.setValueAtTime(95 * pitch, t); o.frequency.linearRampToValueAtTime(75 * pitch, t + dur);
  f.type = 'lowpass'; f.Q.value = 6;
  f.frequency.setValueAtTime(250, t); f.frequency.linearRampToValueAtTime(700, t + dur * 0.4);
  f.frequency.linearRampToValueAtTime(300, t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.3, t + 0.2);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(f); f.connect(g); g.connect(master);
  o.start(t); o.stop(t + dur + 0.05);
}

// ---------------------------------------------------------------- effects
const sfx = {
  // ui
  click: () => tone(900, 600, 0.06, 'triangle', 0.2),
  done: () => { tone(660, 660, 0.15, 'sine', 0.25); tone(990, 990, 0.3, 'sine', 0.25, 0.16); },
  // bullseye
  hit: () => { burst({ dur: 0.12, vol: 0.5, type: 'bandpass', f0: 900, f1: 300, q: 1.5 }); tone(180, 60, 0.15, 'sine', 0.4); },
  ding: () => { tone(1320, 1300, 0.5, 'sine', 0.3); tone(1980, 1960, 0.4, 'sine', 0.12); },
  // shotgun
  bang: () => {
    burst({ dur: 0.04, vol: 0.9, type: 'highpass', f0: 2500 });                     // crack
    burst({ dur: 0.5, vol: 1.0, type: 'lowpass', f0: 2400, f1: 160 });              // blast
    tone(95, 32, 0.4, 'sine', 0.7);                                                 // thump
    burst({ dur: 1.3, vol: 0.12, type: 'bandpass', f0: 900, f1: 260, q: 0.6, attack: 0.08, delay: 0.09 }); // echo off the trees
  },
  pump: () => {
    const clack = (f, d) => burst({ dur: 0.05, vol: 0.45, type: 'bandpass', f0: f, f1: f * 0.75, q: 5, delay: d });
    clack(1700, 0); clack(1100, 0.06); clack(1500, 0.24); clack(2300, 0.3);
  },
  empty: () => { // dry fire: the hammer falls on nothing, a hollow metal click-clack
    burst({ dur: 0.02, vol: 0.9, type: 'bandpass', f0: 4200, q: 8 });
    burst({ dur: 0.05, vol: 0.7, type: 'bandpass', f0: 1100, f1: 900, q: 10, delay: 0.015 });
    tone(1900, 1700, 0.06, 'square', 0.12, 0.015);
  },
  // ducks
  quack: () => {
    if (!play(pick(['quack1', 'quack2', 'quack3']), 0.92 + Math.random() * 0.2, 0.7)) {
      tone(620, 430, 0.1, 'sawtooth', 0.1); tone(600, 410, 0.12, 'sawtooth', 0.1, 0.13);
    }
  },
  squawk: () => {
    if (!play(pick(['quack1', 'quack2', 'quack3']), 1.4, 0.9)) tone(900, 500, 0.18, 'sawtooth', 0.14);
    burst({ dur: 0.3, vol: 0.25, type: 'highpass', f0: 3000, f1: 1500, attack: 0.02 });        // puff of feathers
  },
  flutter: (n) => {
    for (let i = 0; i < (n || 6); i++) burst({ dur: 0.06, vol: 0.18, type: 'bandpass', f0: 650, f1: 380, q: 1.2, delay: i * 0.075 });
  },
  whistle: () => tone(1700, 280, 0.95, 'sine', 0.09),
  land: () => {
    burst({ dur: 0.4, vol: 0.4, type: 'bandpass', f0: 1400, f1: 500, q: 0.8 });           // into the reeds
    tone(110, 55, 0.15, 'sine', 0.3);
  },
  // the emu (boss): emus really do boom, a low hollow drumming
  emuBoom: () => { for (let i = 0; i < 4; i++) { tone(78, 62, 0.28, 'sine', 0.35, i * 0.3); burst({ dur: 0.2, vol: 0.12, type: 'lowpass', f0: 220, f1: 90, delay: i * 0.3 }); } },
  emuCharge: () => { // pounding feet, getting closer
    for (let i = 0; i < 8; i++) { burst({ dur: 0.07, vol: 0.2 + i * 0.05, type: 'lowpass', f0: 300, f1: 120, delay: i * 0.17 }); tone(90, 60, 0.06, 'sine', 0.15 + i * 0.03, i * 0.17); }
    tone(420, 700, 0.35, 'sawtooth', 0.06, 0.1);
  },
  emuKick: () => { // a foot through the glass
    tone(140, 45, 0.25, 'sine', 0.6); burst({ dur: 0.12, vol: 0.7, type: 'lowpass', f0: 900, f1: 200 });
    burst({ dur: 0.6, vol: 0.5, type: 'highpass', f0: 5000, f1: 2500, delay: 0.04 });
    for (let i = 0; i < 6; i++) tone(3000 + Math.random() * 3000, 2000, 0.08, 'triangle', 0.05, 0.05 + i * 0.05);
  },
  emuHurt: () => { tone(520, 300, 0.16, 'square', 0.08); burst({ dur: 0.12, vol: 0.3, type: 'bandpass', f0: 1800, f1: 900, q: 1.2 }); },
  emuDown: () => {
    tone(600, 120, 0.9, 'sawtooth', 0.1); later(500, () => { tone(90, 40, 0.4, 'sine', 0.6); burst({ dur: 0.5, vol: 0.5, type: 'lowpass', f0: 500, f1: 80 }); });
    later(900, () => tune([[N.C5, 1], [N.E5, 1], [N.G5, 1], [N.C6, 2], [N.G5, 1], [N.C6, 4]], 0.11, 'square', 0.07));
  },
  // the ghost round
  ghostWail: () => { tone(500, 900, 0.5, 'sine', 0.09); tone(900, 420, 0.9, 'sine', 0.09, 0.5); tone(505, 910, 0.5, 'triangle', 0.03); },
  ghostZap: () => { tone(1800, 300, 0.25, 'sawtooth', 0.06); burst({ dur: 0.25, vol: 0.25, type: 'bandpass', f0: 3000, f1: 800, q: 1 }); },
  ghostStream: () => streamHum(),
  ghostOverheat: () => { burst({ dur: 1.4, vol: 0.4, type: 'highpass', f0: 3000, f1: 6000, attack: 0.05 }); tone(900, 200, 0.6, 'square', 0.06); },
  ghostSlime: () => { burst({ dur: 0.35, vol: 0.7, type: 'bandpass', f0: 500, f1: 120, q: 1 }); tone(300, 80, 0.3, 'triangle', 0.25); },
  ghostTrap: () => { tone(200, 2400, 0.6, 'sine', 0.08); tone(2400, 150, 0.5, 'square', 0.04, 0.6); later(1100, () => tone(1200, 1200, 0.08, 'square', 0.06)); },
  // dog
  rustle: () => {
    for (let i = 0; i < 4; i++) burst({ dur: 0.12, vol: 0.16, type: 'bandpass', f0: 2200, f1: 1200, q: 0.9, delay: i * 0.07 });
  },
  proud: () => play('dogProud', 1, 0.9),
  laugh: () => play('dogLaugh', 1, 1),
  badHoomin: () => play('badHoomin', 1, 1),
  // rounds
  roundStart: () => tune([[N.C5, 1], [N.E5, 1], [N.G5, 1], [N.C6, 2]], 0.11, 'square', 0.07),
  roundClear: () => tune([[N.G4, 1], [N.C5, 1], [N.E5, 1], [N.G5, 2], [N.E5, 1], [N.G5, 3]], 0.12, 'square', 0.07),
  perfect: () => tune([[N.C5, 1], [N.E5, 1], [N.G5, 1], [N.C6, 2], [0, 1], [N.A5, 1], [N.C6, 1], [N.A5, 1], [N.C6, 4]], 0.1, 'square', 0.07),
  gameOver: () => {                           // sad trombone: three slides down and a long wobbly one
    if (!audio) return;
    const t0 = audio.currentTime;
    [[233, 0, 0.45], [220, 0.5, 0.45], [208, 1.0, 0.45], [196, 1.5, 1.3]].forEach(([f, at, dur], i) => {
      const osc = audio.createOscillator(), filt = audio.createBiquadFilter(), g = audio.createGain();
      osc.type = 'sawtooth'; filt.type = 'lowpass'; filt.frequency.value = 900;
      const t = t0 + at;
      osc.frequency.setValueAtTime(f * 1.03, t); osc.frequency.linearRampToValueAtTime(f, t + 0.12);
      if (i === 3) { // vibrato on the last note
        const lfo = audio.createOscillator(), depth = audio.createGain();
        lfo.frequency.value = 6; depth.gain.value = 6;
        lfo.connect(depth); depth.connect(osc.frequency); lfo.start(t); lfo.stop(t + dur);
      }
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.18, t + 0.05);
      g.gain.setValueAtTime(0.18, t + dur * 0.7); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(filt); filt.connect(g); g.connect(master);
      osc.start(t); osc.stop(t + dur + 0.02);
    });
  },
  tick: () => tone(1800, 1800, 0.04, 'square', 0.05),
  // siege breaker
  voice: (name) => play(name, 1, 1),        // the playing source, or null if not loaded
  burst: () => { if (!play('siegeBurst', 0.95 + Math.random() * 0.1, 0.8)) sfx.enemyFire(); },
  bossBurst: () => { if (!play('siegeBossBurst', 1, 0.9)) sfx.enemyFire(); },
  mgun: () => { // one machine-gun round: short, punchy, a little different every time
    const k = 0.9 + Math.random() * 0.2;
    burst({ dur: 0.025, vol: 0.7, type: 'highpass', f0: 2600 * k });
    burst({ dur: 0.11, vol: 0.65, type: 'lowpass', f0: 2600 * k, f1: 280 });
    tone(130 * k, 55, 0.09, 'sine', 0.45);
  },
  pistol: () => {
    burst({ dur: 0.03, vol: 0.9, type: 'highpass', f0: 3000 });                     // crack
    burst({ dur: 0.22, vol: 0.8, type: 'lowpass', f0: 3200, f1: 300 });             // report
    tone(150, 50, 0.16, 'sine', 0.5);
    burst({ dur: 0.6, vol: 0.08, type: 'bandpass', f0: 1200, f1: 400, q: 0.7, attack: 0.04, delay: 0.06 }); // room
  },
  rifle: (kind) => { // Deer Season: the .270 cracks, the .30-30 is lower and rounder; both roll off the trees
    const k = kind === '270' ? 1.25 : 0.85;
    burst({ dur: 0.04, vol: 1, type: 'highpass', f0: 2600 * k });
    burst({ dur: 0.35, vol: 1, type: 'lowpass', f0: 3000 * k, f1: 160 });
    tone(120 * k, 38, 0.3, 'sine', 0.6);
    burst({ dur: 1.8, vol: 0.16, type: 'lowpass', f0: 900, f1: 180, attack: 0.08, delay: 0.12 });
    burst({ dur: 1.4, vol: 0.07, type: 'lowpass', f0: 600, f1: 150, attack: 0.1, delay: 0.75 });
  },
  huntCycle: (kind) => { // lever or bolt
    const clack = (f, d, v) => burst({ dur: 0.05, vol: v, type: 'bandpass', f0: f, f1: f * 0.8, q: 5, delay: d });
    if (kind === '270') { clack(2200, 0, 0.35); clack(1500, 0.16, 0.4); clack(1700, 0.42, 0.4); clack(2600, 0.56, 0.4); }
    else { clack(1100, 0, 0.5); clack(1600, 0.2, 0.5); }
  },
  rimfire: () => { // Small Game's .22: a light snap
    burst({ dur: 0.03, vol: 0.8, type: 'highpass', f0: 3600 });
    burst({ dur: 0.14, vol: 0.6, type: 'lowpass', f0: 3800, f1: 500 });
    burst({ dur: 0.6, vol: 0.06, type: 'lowpass', f0: 1400, f1: 300, attack: 0.05, delay: 0.08 });
  },
  squirrel: () => { for (let i = 0; i < 5; i++) burst({ dur: 0.045, vol: 0.16, type: 'bandpass', f0: 2900, f1: 1900, q: 5, delay: i * 0.11 }); },
  huntThump: () => { burst({ dur: 0.12, vol: 0.7, type: 'lowpass', f0: 420, f1: 90 }); tone(110, 60, 0.12, 'sine', 0.35); }, // the hit, heard back at the gun
  huntDirt: () => burst({ dur: 0.16, vol: 0.25, type: 'bandpass', f0: 900, f1: 300, q: 0.8 }),
  huntSnort: () => { burst({ dur: 0.32, vol: 0.4, type: 'bandpass', f0: 2600, f1: 1500, q: 1.4, attack: 0.02 }); },
  reload: (delay) => { // mag out, mag slapped in, slide racked
    const d0 = delay || 0;
    const clack = (f, d, v) => burst({ dur: 0.05, vol: v, type: 'bandpass', f0: f, f1: f * 0.8, q: 5, delay: d0 + d });
    clack(800, 0, 0.8); burst({ dur: 0.12, vol: 0.35, type: 'bandpass', f0: 2500, f1: 1500, q: 2, delay: d0 + 0.05 });
    clack(500, 0.22, 1); tone(180, 120, 0.06, 'sine', 0.4, d0 + 0.22);                       // slap
    burst({ dur: 0.09, vol: 0.6, type: 'bandpass', f0: 1800, f1: 3200, q: 3, delay: d0 + 0.4 });  // slide back
    clack(2600, 0.5, 1);                                                                     // and home
  },
  enemyFire: () => { // a short burst, a bit further away
    for (let i = 0; i < 3; i++) {
      burst({ dur: 0.12, vol: 0.45, type: 'lowpass', f0: 2200, f1: 400, delay: i * 0.085 });
      tone(120, 45, 0.1, 'sine', 0.3, i * 0.085);
    }
  },
  hurt: () => { tone(220, 70, 0.35, 'sawtooth', 0.18); burst({ dur: 0.25, vol: 0.5, type: 'lowpass', f0: 600, f1: 120 }); },
  ricochet: () => tone(2400, 900, 0.35, 'sine', 0.15),
  thugHit: () => { burst({ dur: 0.08, vol: 0.4, type: 'bandpass', f0: 700, f1: 300, q: 1.2 }); tone(260, 90, 0.2, 'square', 0.08, 0.03); },
  thunk: () => { burst({ dur: 0.08, vol: 0.5, type: 'bandpass', f0: 500, f1: 250, q: 2 }); tone(140, 90, 0.08, 'sine', 0.3); },
  boom: () => {
    burst({ dur: 0.05, vol: 1, type: 'highpass', f0: 1500 });
    burst({ dur: 1.6, vol: 1, type: 'lowpass', f0: 1800, f1: 60, attack: 0.01 });
    tone(70, 25, 1.0, 'sine', 0.9);
    burst({ dur: 1.2, vol: 0.2, type: 'bandpass', f0: 3000, f1: 800, q: 0.5, delay: 0.15 });   // debris
  },
  scream: () => { // a cartoon "eeek!"
    if (!audio) return;
    const t = audio.currentTime, osc = audio.createOscillator(), g = audio.createGain(), lfo = audio.createOscillator(), d = audio.createGain();
    const f = 1100 + Math.random() * 300;
    osc.type = 'triangle'; osc.frequency.setValueAtTime(f * 0.7, t); osc.frequency.exponentialRampToValueAtTime(f * 1.3, t + 0.15);
    osc.frequency.exponentialRampToValueAtTime(f, t + 0.55);
    lfo.frequency.value = 9; d.gain.value = 40; lfo.connect(d); d.connect(osc.frequency);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.16, t + 0.04); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
    osc.connect(g); g.connect(master); osc.start(t); lfo.start(t); osc.stop(t + 0.62); lfo.stop(t + 0.62);
  },
  rescue: () => { tone(N.E5, N.E5, 0.1, 'square', 0.07); tone(N.A5, N.A5, 0.2, 'square', 0.07, 0.1); },
  powerup: () => tune([[N.C5, 1], [N.E5, 1], [N.G5, 1], [N.C6, 1], [N.G5, 1], [N.C6, 3]], 0.055, 'square', 0.07),
  alarm: () => { for (let i = 0; i < 3; i++) { tone(600, 1100, 0.35, 'sawtooth', 0.07, i * 0.7); tone(1100, 600, 0.35, 'sawtooth', 0.07, i * 0.7 + 0.35); } },
  lockBeep: (n) => tone(1500 + 300 * n, 1500 + 300 * n, 0.07, 'square', 0.07), // n = 1, 2, 3: about to fire
  // check six
  sixLaser: (scatter) => {
    tone(1600, 480, 0.12, 'sawtooth', 0.05); tone(2400, 900, 0.09, 'square', 0.035);
    if (scatter) tone(1100, 280, 0.16, 'triangle', 0.06);
  },
  sixEnemyFire: () => { for (let i = 0; i < 3; i++) tone(950, 320, 0.1, 'square', 0.045, i * 0.09); },
  sixBoom: (size) => {
    const k = Math.min(1, size / 9);
    burst({ dur: 0.04, vol: 0.5 + 0.4 * k, type: 'highpass', f0: 1500 });
    burst({ dur: 0.5 + 0.9 * k, vol: 0.55 + 0.4 * k, type: 'lowpass', f0: 1600, f1: 60, attack: 0.01 });
    tone(95, 30, 0.4 + 0.6 * k, 'sine', 0.5 + 0.4 * k);
  },
  sixBigBoom: () => { sfx.boom(); later(450, sfx.boom); later(1100, () => sfx.sixBoom(9)); },
  sixClang: () => { tone(720, 640, 0.18, 'triangle', 0.12); burst({ dur: 0.05, vol: 0.4, type: 'bandpass', f0: 2600, q: 3 }); },
  sixHullHit: () => {
    burst({ dur: 0.55, vol: 0.9, type: 'lowpass', f0: 900, f1: 70 });
    tone(170, 50, 0.4, 'sawtooth', 0.15); tone(430, 380, 0.35, 'square', 0.04);
  },
  sixShield: () => { tone(500, 1500, 0.3, 'sine', 0.12); tone(760, 2200, 0.25, 'triangle', 0.05); burst({ dur: 0.2, vol: 0.15, type: 'highpass', f0: 4000 }); },
  sixMissile: () => { burst({ dur: 0.7, vol: 0.4, type: 'bandpass', f0: 500, f1: 1800, q: 1 }); tone(300, 620, 0.6, 'sawtooth', 0.04); },
  sixMissileWarn: () => { tone(1320, 1320, 0.07, 'square', 0.045); tone(990, 990, 0.07, 'square', 0.045, 0.1); },
  sixMineBlast: () => {
    burst({ dur: 0.05, vol: 0.8, type: 'highpass', f0: 1200 });
    burst({ dur: 1.5, vol: 1, type: 'lowpass', f0: 1300, f1: 40, attack: 0.01 });
    tone(62, 20, 1.3, 'sine', 0.9); tone(240, 60, 0.6, 'sawtooth', 0.1);
  },
  sixNova: () => {
    tone(180, 2400, 0.75, 'sine', 0.12); tone(90, 1200, 0.75, 'sawtooth', 0.05);
    burst({ dur: 2, vol: 1, type: 'lowpass', f0: 2200, f1: 40, delay: 0.55 }); tone(70, 18, 1.8, 'sine', 1, 0.55);
  },
  sixLaunch: () => { burst({ dur: 0.7, vol: 0.3, type: 'bandpass', f0: 600, f1: 2200, q: 1 }); tone(120, 260, 0.7, 'sawtooth', 0.05); },
  sixHorn: () => { for (const [f, d] of [[73, 0], [110, 0], [73.6, 0]]) tone(f, f * 0.96, 1.8, 'sawtooth', 0.09, d); },
  sixFlyby: () => { burst({ dur: 0.7, vol: 0.35, type: 'bandpass', f0: 2600, f1: 280, q: 2 }); tone(520, 170, 0.7, 'sawtooth', 0.03); },
  sixAlarm: () => { tone(880, 660, 0.25, 'square', 0.05); tone(880, 660, 0.25, 'square', 0.05, 0.3); },
  sixLost: () => { sfx.boom(); later(300, () => tune([[N.E4, 2], [N.C4, 2], [N.A3, 2], [N.G3, 6]], 0.22, 'sawtooth', 0.06)); },
  // pea brains
  peaShot: () => { // a big hollow "thoomp"
    tone(190, 65, 0.2, 'sine', 0.5);
    burst({ dur: 0.12, vol: 0.4, type: 'lowpass', f0: 1100, f1: 200 });
  },
  peaEmpty: () => { tone(500, 320, 0.08, 'square', 0.05); burst({ dur: 0.06, vol: 0.15, type: 'highpass', f0: 3000 }); },
  peaSplat: () => { burst({ dur: 0.2, vol: 0.6, type: 'bandpass', f0: 700, f1: 140, q: 1.2 }); tone(320, 90, 0.16, 'triangle', 0.2); },
  peaThud: () => burst({ dur: 0.09, vol: 0.25, type: 'lowpass', f0: 380, f1: 110 }),
  bonk: () => { tone(820, 760, 0.14, 'triangle', 0.35); tone(1250, 1180, 0.09, 'sine', 0.15); sfx.peaSplat(); },
  groan: (kind) => {
    const name = kind === 'walker' ? pick(['lawnWalkerGroan1', 'lawnWalkerGroan2']) : kind === 'runner' ? 'lawnRunnerGroan' : 'lawnBruteGroan';
    if (!play(name, 0.92 + Math.random() * 0.16, 0.55)) synthGroan(kind === 'brute' ? 0.75 : kind === 'runner' ? 1.3 : 1, 1.3);
  },
  zombieFall: (kind) => {
    const name = 'lawn' + kind[0].toUpperCase() + kind.slice(1) + 'Fall';
    if (!play(name, 1, 0.85)) synthGroan(kind === 'brute' ? 0.7 : 1.2, 0.9);
  },
  chomp: () => {
    for (let i = 0; i < 3; i++) burst({ dur: 0.08, vol: 0.6, type: 'bandpass', f0: 1300, f1: 600, q: 2, delay: i * 0.17 });
    tone(130, 60, 0.6, 'sawtooth', 0.12);
  },
  // pasture patrol
  pew: () => { // the ray gun
    const f = 0.94 + Math.random() * 0.12;
    tone(2400 * f, 300 * f, 0.2, 'square', 0.06);
    tone(1200 * f, 150 * f, 0.24, 'sawtooth', 0.05);
    tone(3600 * f, 1000 * f, 0.07, 'sine', 0.1);
  },
  fizzle: () => { // pulled with the battery flat
    burst({ dur: 0.2, vol: 0.3, type: 'bandpass', f0: 4000, f1: 2500, q: 2 });
    tone(330, 220, 0.12, 'square', 0.05);
  },
  charged: () => tone(1500, 2400, 0.12, 'sine', 0.05),
  ufoArrive: () => { for (let i = 0; i < 4; i++) tone(i % 2 ? 1300 : 500, i % 2 ? 500 : 1300, 0.22, 'sine', 0.05, i * 0.22); },
  ufoHit: () => { tone(1400, 80, 0.8, 'sawtooth', 0.06); tone(900, 60, 0.9, 'sine', 0.08); },
  ufoClang: () => { tone(620, 560, 0.25, 'triangle', 0.12); burst({ dur: 0.06, vol: 0.5, type: 'bandpass', f0: 2500, q: 3 }); },
  ufoEscape: () => { tone(260, 2600, 0.9, 'sine', 0.09); tone(270, 2700, 0.9, 'triangle', 0.05); },
  moo: () => { if (!play('pastureMoo', 0.9 + Math.random() * 0.2, 0.9)) synthMoo(0.9 + Math.random() * 0.2, 1.4); },
  mooScared: () => { if (!play('pastureMooScared', 0.95 + Math.random() * 0.1, 0.9)) synthMoo(1.5, 1.1); },
  bellow: () => { if (!play('pastureMoo', 0.6 + Math.random() * 0.06, 1)) synthMoo(0.55, 1.8); }, // the bison: a moo, much deeper
  mooCross: () => { if (!play('pastureMoo', 1.25, 0.9)) synthMoo(1.2, 0.8); }, // shot at, and not amused
  beam: (dur) => beamHum(dur),
  // for choosing by ear on /sounds: the candidate moos, each also slowed down (deeper)
  cand: (c, rate) => play('pastureCand' + c, rate || 1, 0.9),
};
