/* The home page as a real 3D room (Three.js, bundled in assets/js), as tested in the Room3D lab.
   A plaster wall and a polished, mirror-like floor; late sun through a tall window off to the left falls across
   the wall and both print stacks, split by the window bars and the shadow of a plant outside.
   The two stacks hang from nails in 3D, using the same prints the page picked, with printed paper
   labels on the wall under them. Hover lifts a stack off the wall; click walks up to it and then
   opens that room through the page's own click handler.

   The HTML stacks stay in the page (for the fallback, for screen readers and for the click), and are
   only hidden while the 3D room runs (<html class="eb-3d">). Desktop only. Without WebGL, the page
   keeps its CSS room. */
import * as THREE from "./three.module.min.js";
import { RoomEnvironment } from "./RoomEnvironment.js";
import { Reflector } from "./Reflector.js";

const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const desktop = matchMedia("(min-width: 760px)");
let room = null;      // the running room, or null
let failed = false;   // WebGL or the scene failed once: stay on the CSS room

/* ── the record player's music ──
   Composed live with Web Audio, so there are no recordings to license: soft electric-piano chords, a slow
   melody, a warm bass and a little vinyl crackle, no words. Five short pieces, played in shuffled order.
   It starts only from a click (browsers require that), and keeps playing as the visitor moves between rooms. */
const TRACKS = [
  { name: "Morning Light", bpm: 72, chords: [[60, 64, 67, 71], [57, 60, 64, 67], [53, 57, 60, 64], [55, 59, 62, 64]] },
  { name: "Window Seat",   bpm: 66, chords: [[62, 65, 69, 72, 76], [55, 59, 62, 65, 69], [60, 64, 67, 71, 74], [57, 60, 64, 67, 71]] },
  { name: "Paper & Ink",   bpm: 70, chords: [[53, 57, 60, 64], [52, 55, 59, 62], [50, 53, 57, 60], [48, 52, 55, 59]] },
  { name: "Late Sun",      bpm: 64, chords: [[51, 55, 58, 62], [48, 51, 55, 58], [56, 60, 63, 67], [58, 62, 65, 67]] },
  { name: "Quiet Room",    bpm: 60, chords: [[57, 60, 64, 67, 71], [53, 57, 60, 64, 67], [48, 52, 55, 59], [55, 59, 62, 69]] }
];
const music = (() => {
  let paused = false, ctx = null, master, bus, crackle, timer = 0, order = [], idx = -1, playing = false, nextBar = 0, bar = 0, track = null, rnd = Math.random;
  const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);
  const listeners = new Set(); const emit = () => listeners.forEach(f => f());
  function setup() {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain(); master.gain.value = 0; master.connect(ctx.destination);
    const tone = ctx.createBiquadFilter(); tone.type = "lowpass"; tone.frequency.value = 2600; tone.connect(master);
    const verb = ctx.createConvolver(), len = ctx.sampleRate * 2.6, ir = ctx.createBuffer(2, len, ctx.sampleRate);   // a soft room reverb
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3); }
    verb.buffer = ir; const wet = ctx.createGain(); wet.gain.value = .32; verb.connect(wet); wet.connect(tone);
    bus = ctx.createGain(); bus.connect(tone); bus.connect(verb);
    /* vinyl crackle: a quiet noise bed with the odd click */
    const nb = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate), nd = nb.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = (Math.random() * 2 - 1) * .012 + (Math.random() < .0004 ? (Math.random() - .5) * .9 : 0);
    crackle = ctx.createBufferSource(); crackle.buffer = nb; crackle.loop = true;
    const hp = ctx.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = 900; const cg = ctx.createGain(); cg.gain.value = .5;
    crackle.connect(hp); hp.connect(cg); cg.connect(master); crackle.start();
  }
  function note(m, t, dur, vel, kind) {      // a soft electric-piano note (two detuned partials and a bell-ish overtone)
    const g = ctx.createGain(); g.connect(bus);
    const a = .012, peak = vel, sus = vel * (kind === "pad" ? .55 : .3);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(Math.max(sus, .0002), t + .35);
    g.gain.setTargetAtTime(0, t + dur, kind === "pad" ? .9 : .35);
    [[1, "sine", 1], [1.0035, "triangle", .45], [4, "sine", kind === "bass" ? 0 : .06]].forEach(([mul, type, lvl]) => {
      if (!lvl) return; const o = ctx.createOscillator(), og = ctx.createGain(); o.type = type; o.frequency.value = hz(m) * mul; og.gain.value = lvl;
      o.connect(og); og.connect(g); o.start(t); o.stop(t + dur + 4);
    });
  }
  function scheduleBar(t) {                   // one bar: a chord, a bass note, a few melody notes from the chord
    const ch = track.chords[bar % track.chords.length], beat = 60 / track.bpm;
    ch.forEach((m, i) => note(m, t + i * .025, beat * 3.6, .045, "pad"));
    note(ch[0] - 12, t, beat * 3.4, .09, "bass");
    for (let k = 0; k < 8; k++) if (rnd() < (k % 2 ? .28 : .5)) {
      const m = ch[Math.floor(rnd() * ch.length)] + 12 + (rnd() < .2 ? 12 : 0);
      note(m, t + k * beat / 2 + (rnd() - .5) * .02, beat * (.8 + rnd()), .03 + rnd() * .025, "lead");
    }
    bar++;
  }
  function loop() {
    if (!playing) return;
    while (nextBar < ctx.currentTime + .6) {
      if (bar >= 32) { start(next()); return; }          // about two minutes, then the next piece
      scheduleBar(nextBar); nextBar += (60 / track.bpm) * 4;
    }
  }
  const next = () => { if (!order.length || idx >= order.length - 1) { order = TRACKS.map((_, i) => i).sort(() => Math.random() - .5); idx = -1; } return TRACKS[order[++idx]]; };
  function start(t) {
    track = t; bar = 0; nextBar = ctx.currentTime + .25; playing = true;
    master.gain.cancelScheduledValues(ctx.currentTime); master.gain.setTargetAtTime(.38, ctx.currentTime, .6);
    clearInterval(timer); timer = setInterval(loop, 120); loop(); emit();
  }
  return {
    get playing() { return playing; }, get title() { return track ? track.name : ""; },
    on(f) { listeners.add(f); return () => listeners.delete(f); },
    playOrNext() {
      if (!ctx) setup(); if (ctx.state === "suspended") ctx.resume(); paused = false;
      if (!playing) { start(next()); return; }
      master.gain.setTargetAtTime(0, ctx.currentTime, .25); setTimeout(() => start(next()), 650);   // fade, then the next piece
    },
    get paused() { return paused; },
    toggle() {                                    // play, pause, or carry on from where it paused
      if (!ctx || (!playing && !paused)) { this.playOrNext(); return; }
      if (playing) { playing = false; paused = true; clearInterval(timer); master.gain.setTargetAtTime(0, ctx.currentTime, .12); setTimeout(() => { if (paused) ctx.suspend(); }, 400); }
      else { paused = false; playing = true; ctx.resume().then(() => { master.gain.setTargetAtTime(.38, ctx.currentTime, .3); timer = setInterval(loop, 120); }); }
      emit();
    },
    stop() { if (!ctx || !playing) return; playing = false; clearInterval(timer); master.gain.setTargetAtTime(0, ctx.currentTime, .35); emit(); }
  };
})();
/* a small "now playing" note in the corner while music plays: the title, then pause / play and next track */
const nowPlaying = (() => {
  let el = null, title, pp, nx;
  const btnCss = "all:unset;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;height:22px;min-width:22px;padding:0 7px;margin-left:6px;"
    + "border-radius:2px;color:#1E1C19;box-shadow:0 0 0 1px rgba(14,14,14,.16);transition:background .2s,box-shadow .2s;";
  const show = () => {
    if (!el) {
      el = document.createElement("div"); el.setAttribute("role", "group"); el.setAttribute("aria-label", "Record player");
      el.style.cssText = "position:fixed;left:24px;bottom:22px;z-index:2147482000;display:flex;align-items:center;font:500 10px/1 'JetBrains Mono',monospace;letter-spacing:.14em;text-transform:uppercase;color:#3A3833;background:rgba(251,250,246,.86);padding:6px 6px 6px 12px;box-shadow:0 0 0 1px rgba(14,14,14,.08);backdrop-filter:blur(6px);transition:opacity .4s;opacity:0;pointer-events:none;";
      title = document.createElement("span"); title.setAttribute("aria-live", "polite"); title.style.marginRight = "6px";
      pp = document.createElement("button"); pp.type = "button"; pp.style.cssText = btnCss;
      nx = document.createElement("button"); nx.type = "button"; nx.style.cssText = btnCss; nx.innerHTML = "Next&nbsp;›"; nx.setAttribute("aria-label", "Next track");
      for (const b of [pp, nx]) { b.onmouseenter = () => b.style.background = "rgba(14,14,14,.06)"; b.onmouseleave = () => b.style.background = ""; }
      pp.onclick = (e) => { e.stopPropagation(); music.toggle(); };
      nx.onclick = (e) => { e.stopPropagation(); music.playOrNext(); };
      el.append(title, pp, nx); document.body.appendChild(el);
    }
    const on = music.playing || music.paused;
    title.textContent = on ? `${music.playing ? "♪" : "❚❚"}  ${music.title}` : "";
    pp.textContent = music.playing ? "Pause" : "Play"; pp.setAttribute("aria-label", music.playing ? "Pause music" : "Play music");
    el.style.opacity = on ? 1 : 0; el.style.pointerEvents = on ? "auto" : "none";
  };
  music.on(show); return { show };
})();

const rng = (seed) => () => (seed = (seed * 16807) % 2147483647, (seed - 1) / 2147483646);

/* plaster: fine grain + soft trowel marks; used as colour and as a bump map */
function plasterCanvas() {
  const c = document.createElement("canvas"); c.width = c.height = 512; const g = c.getContext("2d");
  g.fillStyle = "#808080"; g.fillRect(0, 0, 512, 512);
  const r = rng(11);
  for (let k = 0; k < 260; k++) {
    const x = r() * 512, y = r() * 512, rad = 18 + r() * 70, v = r() < .5 ? 0 : 255;
    const gr = g.createRadialGradient(x, y, 0, x, y, rad);
    gr.addColorStop(0, `rgba(${v},${v},${v},${.05 + r() * .05})`); gr.addColorStop(1, `rgba(${v},${v},${v},0)`);
    g.fillStyle = gr; g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  const img = g.getImageData(0, 0, 512, 512), d = img.data;
  for (let k = 0; k < d.length; k += 4) { const n = (r() - .5) * 34; d[k] += n; d[k + 1] += n; d[k + 2] += n; }
  g.putImageData(img, 0, 0); return c;
}
function tinted(src, hex, amt) {
  const c = document.createElement("canvas"); c.width = c.height = 512; const g = c.getContext("2d");
  g.fillStyle = hex; g.fillRect(0, 0, 512, 512);
  g.globalAlpha = amt; g.globalCompositeOperation = "overlay"; g.drawImage(src, 0, 0); return c;
}
function texture(canvas, rx, ry, colour) {
  const t = new THREE.CanvasTexture(canvas); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx, ry);
  if (colour) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

/* what the page put in each stack: its prints, its title, its count, and the element whose click opens the room */
function readStacks() {
  return [...document.querySelectorAll("[data-eb-enter]")].map(group => {
    const imgs = [...group.querySelectorAll("[data-eb-plate]")].map(p => {
      const bg = getComputedStyle(p.firstElementChild || p).backgroundImage;
      const m = bg && bg.match(/url\(["']?(.*?)["']?\)/); return m ? m[1] : null;
    }).filter(Boolean);
    const title = (group.querySelector("h1") || {}).textContent || "";
    const count = [...group.querySelectorAll("[data-eb-label] span")].map(s => s.textContent).find(t => /works/.test(t)) || "";
    return { group, imgs: imgs.slice(-3), title: title.trim(), count: count.trim() };
  });
}

function build(host) {

  const canvas = document.createElement("canvas"); host.appendChild(canvas);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));   // full sharpness on Retina screens
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.VSMShadowMap;     // soft-edged, like real window light
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.06;

  const scene = new THREE.Scene();
  /* everything that belongs to the front room only (stacks, labels, bench, cards, lettering) lives in homeG,
     so the other rooms show the same wall, window light and floor without it */
  const homeG = new THREE.Group();
  scene.background = new THREE.Color("#ECEDE3");
  /* a soft studio reflection for the prints and nails */
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), .04).texture;

  /* the room: a closed box, so sunlight only gets in through the window */
  const W = 20, H = 10, D = 16, BACK = -5, FRONT = BACK + D, T = .3;
  const plaster = plasterCanvas();
  const wallMat = new THREE.MeshStandardMaterial({ map: texture(tinted(plaster, "#F2EEE3", .55), 5, 3, true), bumpMap: texture(plaster, 5, 3), bumpScale: 2.2, roughness: .96 });
  const floorMat = new THREE.MeshStandardMaterial({ color: "#D8D0C2", roughness: .8, envMapIntensity: 0 });   // under the mirror, unseen
  wallMat.envMapIntensity = 0;
  wallMat.envMapIntensity = 0;
  if (/debug3d/.test(location.search)) window.__room3d = { THREE, scene, floorMat, wallMat };   // for tuning only
  const box = (w, h, d, x, y, z, mat) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; scene.add(m); return m; };
  box(W, H, T, 0, H / 2, BACK - T / 2, wallMat);
  box(W + 2, T, D + 2, 0, -T / 2, BACK + D / 2, floorMat);
  box(W + 2, T, D + 2, 0, H + T / 2, BACK + D / 2, wallMat);
  box(T, H, D, W / 2 + T / 2, H / 2, BACK + D / 2, wallMat);
  box(W + 2, H, T, 0, H / 2, FRONT + T / 2, wallMat);
  box(W, .28, .06, 0, .14, BACK + .03, new THREE.MeshStandardMaterial({ color: "#F1EDE3", roughness: .7, envMapIntensity: 0 }));   // skirting
  /* the floor: a real mirror under a warm, polished, half-clear surface that still takes the sun and the shadows */
  const pr = renderer.getPixelRatio();
  /* a low-resolution reflection reads as soft and slightly blurred, like real polish rather than glass */
  const mirror = new Reflector(new THREE.PlaneGeometry(W, D), { textureWidth: Math.round(innerWidth * pr * .28), textureHeight: Math.round(innerHeight * pr * .28), color: 0x857F76 });
  mirror.rotation.x = -Math.PI / 2; mirror.position.set(0, .002, BACK + D / 2); scene.add(mirror);
  const polish = (() => {   // faint mottling of polished stone, so the surface has a body of its own
    const c = document.createElement("canvas"); c.width = c.height = 512; const g = c.getContext("2d"), r = rng(17);
    g.fillStyle = "#E6DDCD"; g.fillRect(0, 0, 512, 512);
    for (let k = 0; k < 90; k++) { const x = r() * 512, y = r() * 512, rad = 30 + r() * 110, gr = g.createRadialGradient(x, y, 0, x, y, rad);
      gr.addColorStop(0, r() < .5 ? "rgba(255,252,244,.22)" : "rgba(170,156,134,.10)"); gr.addColorStop(1, "rgba(0,0,0,0)"); g.fillStyle = gr; g.fillRect(x - rad, y - rad, rad * 2, rad * 2); }
    const im = g.getImageData(0, 0, 512, 512), d = im.data; for (let k = 0; k < d.length; k += 4) { const n = (r() - .5) * 8; d[k] += n; d[k + 1] += n; d[k + 2] += n; } g.putImageData(im, 0, 0);
    return texture(c, 5, 4, true);
  })();
  const sheen = new THREE.Mesh(new THREE.PlaneGeometry(W, D), new THREE.MeshStandardMaterial({ map: polish, roughness: .38, transparent: true, opacity: .62, envMapIntensity: .12 }));
  sheen.rotation.x = -Math.PI / 2; sheen.position.set(0, .004, BACK + D / 2); sheen.receiveShadow = true; scene.add(sheen);
  /* a low dark bench in the middle of the room, facing the wall */
  { /* a pale oak bench: three glued planks with flowing grain, growth-ring arches and pores, rounded edges, satin oil */
    function oakCanvas(seed) {
      const Wc = 2048, Hc = 512, c = document.createElement("canvas"); c.width = Wc; c.height = Hc; const g = c.getContext("2d"), r = rng(seed);
      const img = g.createImageData(Wc, Hc), d = img.data;
      const planks = 3, ph = Array.from({ length: 12 }, () => r() * 6.28);
      const tone = Array.from({ length: planks }, () => .92 + r() * .14), ringF = Array.from({ length: planks }, () => 34 + r() * 22);
      const light = [222, 196, 156], dark = [176, 138, 92];
      for (let y = 0; y < Hc; y++) {
        const p = Math.min(planks - 1, Math.floor(y / Hc * planks)), py = (y / Hc * planks) % 1;
        for (let x = 0; x < Wc; x++) {
          const u = x / Wc;
          /* the grain wanders along the board; near the middle of a plank it bends into arches (cathedral figure) */
          const wav = Math.sin(u * 6 + ph[p]) * .05 + Math.sin(u * 17 + ph[p + 3]) * .018 + Math.sin(u * 53 + ph[p + 6]) * .006;
          const arch = Math.pow(Math.max(0, 1 - Math.abs(u - .3 - .2 * p) * 2.4), 2) * .22;
          const v = (py + wav + arch * (py - .5)) * ringF[p];
          const ring = Math.pow(.5 + .5 * Math.sin(v * 6.283), 3);
          let k = ring * .55 + Math.sin(u * 900 + y * .7) * .02;
          const i = (y * Wc + x) * 4, t = tone[p];
          d[i] = (light[0] + (dark[0] - light[0]) * k) * t; d[i + 1] = (light[1] + (dark[1] - light[1]) * k) * t; d[i + 2] = (light[2] + (dark[2] - light[2]) * k) * t; d[i + 3] = 255;
        }
      }
      g.putImageData(img, 0, 0);
      for (let k = 0; k < 2600; k++) { g.fillStyle = `rgba(110,78,40,${.12 + r() * .18})`; g.fillRect(r() * Wc, r() * Hc, 3 + r() * 9, 1); }   // pores
      g.fillStyle = "rgba(90,64,34,.35)"; for (let p = 1; p < 3; p++) g.fillRect(0, Hc * p / 3 - 1, Wc, 2);                         // glue lines
      return c;
    }
    const oak = oakCanvas(23);
    const seatTex = new THREE.CanvasTexture(oak); seatTex.colorSpace = THREE.SRGBColorSpace; seatTex.anisotropy = 8;
    const legTex = seatTex.clone(); legTex.center.set(.5, .5); legTex.rotation = Math.PI / 2; legTex.needsUpdate = true;   // grain runs down the legs
    const bump = new THREE.CanvasTexture(oak);
    const oil = (map) => new THREE.MeshPhysicalMaterial({ map, bumpMap: bump, bumpScale: .6, roughness: .5, clearcoat: .25, clearcoatRoughness: .45, envMapIntensity: .25 });
    /* rounded-edge slabs: a rounded rectangle extruded with a small bevel */
    function slab(w, h, depth, mat) {
      const rr = .018, sh = new THREE.Shape();
      sh.moveTo(-w / 2 + rr, -h / 2); sh.lineTo(w / 2 - rr, -h / 2); sh.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + rr);
      sh.lineTo(w / 2, h / 2 - rr); sh.quadraticCurveTo(w / 2, h / 2, w / 2 - rr, h / 2); sh.lineTo(-w / 2 + rr, h / 2);
      sh.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - rr); sh.lineTo(-w / 2, -h / 2 + rr); sh.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + rr, -h / 2);
      const geo = new THREE.ExtrudeGeometry(sh, { depth: depth - .024, bevelEnabled: true, bevelThickness: .012, bevelSize: .012, bevelSegments: 4, curveSegments: 6 });
      geo.translate(0, 0, -(depth - .024) / 2);
      /* map the top face's coordinates (metres) onto the texture */
      const uv = geo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / w + .5, uv.getY(i) / h + .5);
      const m = new THREE.Mesh(geo, mat); m.castShadow = m.receiveShadow = true; homeG.add(m); return m;
    }
    const z = BACK + 2.8;
    /* brushed stainless steel: fine lengthwise grain, soft reflections */
    const brush = (() => { const c = document.createElement("canvas"); c.width = 1024; c.height = 64; const g = c.getContext("2d"), r = rng(57);
      g.fillStyle = "#808080"; g.fillRect(0, 0, 1024, 64);
      for (let k = 0; k < 900; k++) { g.fillStyle = `rgba(${r() < .5 ? 0 : 255},${r() < .5 ? 0 : 255},${r() < .5 ? 0 : 255},${.03 + r() * .06})`; g.fillRect(r() * 1024, r() * 64, 40 + r() * 300, 1); }
      const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; })();
    const steel = new THREE.MeshPhysicalMaterial({ color: "#D9DCDF", metalness: .78, roughness: .24, roughnessMap: brush, bumpMap: brush, bumpScale: .12,
      anisotropy: .8, clearcoat: .35, clearcoatRoughness: .2, envMapIntensity: 1.9 });   // silver, satin-polished
    homeG.userData.steel = steel;   // the record player's shelf is made of the same steel
    const seat = slab(3.2, .82, .05, steel); seat.rotation.x = -Math.PI / 2; seat.position.set(0, .615, z);   // a thin steel top
    for (const bx of [-1.38, 1.38]) { const leg = slab(.74, .59, .04, steel); leg.rotation.y = Math.PI / 2; leg.position.set(bx, .3, z); }
  }
  { /* the wall darkens a little toward the floor */
    const c = document.createElement("canvas"); c.width = 4; c.height = 256; const g = c.getContext("2d");
    const gr = g.createLinearGradient(0, 0, 0, 256); gr.addColorStop(0, "rgba(60,55,45,0)"); gr.addColorStop(1, "rgba(60,55,45,.22)");
    g.fillStyle = gr; g.fillRect(0, 0, 4, 256);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(W, 1.6), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }));
    m.position.set(0, .8, BACK + .005); scene.add(m);
  }

  /* left wall with a tall, wide window, so the light reaches both stacks */
  const LX = -W / 2 - T / 2, win = { z0: BACK + 3, z1: BACK + 11, y0: 3.2, y1: 9.4 };
  box(T, win.y0, D, LX, win.y0 / 2, BACK + D / 2, wallMat);
  box(T, H - win.y1, D, LX, (win.y1 + H) / 2, BACK + D / 2, wallMat);
  box(T, win.y1 - win.y0, win.z0 - BACK, LX, (win.y0 + win.y1) / 2, (BACK + win.z0) / 2, wallMat);
  box(T, win.y1 - win.y0, FRONT - win.z1, LX, (win.y0 + win.y1) / 2, (win.z1 + FRONT) / 2, wallMat);
  const barMat = new THREE.MeshStandardMaterial({ color: "#F4F1E8", roughness: .8 });
  for (const f of [1 / 3, 2 / 3]) box(.14, win.y1 - win.y0, .14, LX, (win.y0 + win.y1) / 2, win.z0 + (win.z1 - win.z0) * f, barMat);
  box(.12, .12, win.z1 - win.z0, LX, win.y0 + (win.y1 - win.y0) * .58, (win.z0 + win.z1) / 2, barMat);

  /* light: cool shade everywhere, warm late sun through the window */
  scene.add(new THREE.HemisphereLight("#CFD9EE", "#E4D9C3", 1.55));   // less fill: deeper shade, more contrast
  const sun = new THREE.DirectionalLight("#FFE2B4", 7.0);
  sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -.0006; sun.shadow.normalBias = .02; sun.shadow.radius = 5; sun.shadow.blurSamples = 16;
  Object.assign(sun.shadow.camera, { left: -18, right: 18, top: 18, bottom: -18, near: 1, far: 80 });
  scene.add(sun, sun.target);
  const winC = new THREE.Vector3(LX, (win.y0 + win.y1) / 2, (win.z0 + win.z1) / 2);
  const tod = .45, dir = new THREE.Vector3(1, -(.24 + .24 * tod), -(.62 + .3 * tod)).normalize();
  sun.target.position.copy(winC).addScaledVector(dir, 6);
  sun.position.copy(winC).addScaledVector(dir, -24);

  /* a plant outside the window: never seen, only its shadow comes in */
  const plant = new THREE.Group(), stems = [];
  const leafShape = new THREE.Shape(); leafShape.moveTo(0, 0); leafShape.quadraticCurveTo(.22, .32, 0, .78); leafShape.quadraticCurveTo(-.22, .32, 0, 0);
  const leafGeo = new THREE.ShapeGeometry(leafShape, 6), leafMat = new THREE.MeshBasicMaterial({ color: "#000", side: THREE.DoubleSide });
  const r = rng(7);
  for (let s = 0; s < 5; s++) {
    const stem = new THREE.Group();
    stem.position.set(0, 1.2 + r() * 3.4, -1.6 + r() * 3.2); stem.rotation.x = -.9 + r() * 1.8;
    for (let k = 0; k < 7; k++) {
      const leaf = new THREE.Mesh(leafGeo, leafMat); leaf.castShadow = true;
      leaf.position.set(0, k * .6, 0); leaf.rotation.set(r() * .6, r() * Math.PI, (k % 2 ? 1 : -1) * (.7 + r() * .5)); leaf.scale.setScalar(1.1 + r() * .8);
      stem.add(leaf);
    }
    stem.userData.phase = r() * 6.28; stems.push(stem); plant.add(stem);
  }
  plant.position.copy(winC).addScaledVector(sun.position.clone().sub(winC).normalize(), 2.2); plant.position.y -= 2.4;
  scene.add(plant);

  /* the two stacks, hung from a nail with a wooden clip; the prints are the ones the page picked */
  const loader = new THREE.TextureLoader();
  /* each print's image, with a gentle saturation and contrast lift baked in, so the room's light and
     colour grade can fall on it like on real paper without draining the colour */
  const blank = () => { const c = document.createElement("canvas"); c.width = c.height = 4; const g = c.getContext("2d"); g.fillStyle = "#F4F1EA"; g.fillRect(0, 0, 4, 4); return c; };
  const tex = (url) => {
    const t = new THREE.CanvasTexture(blank()); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;   // blank paper until the image arrives
    const swap = (image) => { t.dispose(); t.image = image; t.needsUpdate = true; };   // dispose first: the GPU copy can't change size in place
    const img = new Image();
    img.onload = () => {
      try { const c = document.createElement("canvas"); c.width = img.naturalWidth; c.height = img.naturalHeight; const g = c.getContext("2d");
        g.filter = "saturate(1.35) contrast(1.08)"; g.drawImage(img, 0, 0); swap(c); }
      catch (e) { swap(img); }                                  // if the colour lift can't be made, show the plain image
    };
    img.onerror = () => console.warn("room3d: print image did not load", url);
    img.src = url; return t;
  };
  const PW = 1.75, PH = PW * 1.414, xs = [-2.05, 2.05], PIN_Y = 4.8;
  const LABEL_W = 1.75, LABEL_Y = PIN_Y - .12 - PH - .26 - LABEL_W * 560 / 1100 / 2;   // label sits just under its stack
  const paperBack = new THREE.MeshStandardMaterial({ color: "#F7F5EE", roughness: .9, envMapIntensity: .1 });
  /* a real wooden clothespin: two jaws with rounded ends gripping the top of the stack, a steel spring
     (coil plus the wire arm lying across the front jaw) hooked over the nail */
  const nailSteel = new THREE.MeshStandardMaterial({ color: "#8E8B86", metalness: .9, roughness: .35, envMapIntensity: .6 });
  const springSteel = new THREE.MeshStandardMaterial({ color: "#C9C9C6", metalness: 1, roughness: .25, envMapIntensity: .8 });
  const pegWood = (() => {
    const c = document.createElement("canvas"); c.width = 64; c.height = 256; const g = c.getContext("2d"), r = rng(41);
    g.fillStyle = "#D2AE7C"; g.fillRect(0, 0, 64, 256);
    for (let k = 0; k < 26; k++) { g.strokeStyle = `rgba(${r() < .5 ? "130,92,50" : "240,214,170"},${.12 + r() * .14})`; g.lineWidth = .6 + r() * 1.4; const x = r() * 64;
      g.beginPath(); g.moveTo(x, 0); g.bezierCurveTo(x + (r() - .5) * 6, 90, x + (r() - .5) * 6, 170, x + (r() - .5) * 4, 256); g.stroke(); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    return new THREE.MeshStandardMaterial({ map: t, roughness: .62, envMapIntensity: .15 });
  })();
  const jawShape = (() => {           // front view of one jaw: a slim strip, rounded at both ends, a little narrower at the grip
    const w = .105, top = .07, bot = -.27, rr = .03, sh = new THREE.Shape();
    sh.moveTo(-w / 2, top - rr); sh.quadraticCurveTo(-w / 2, top, -w / 2 + rr, top); sh.lineTo(w / 2 - rr, top); sh.quadraticCurveTo(w / 2, top, w / 2, top - rr);
    sh.lineTo(w / 2 - .006, bot + rr); sh.quadraticCurveTo(w / 2 - .006, bot, w / 2 - rr, bot); sh.lineTo(-w / 2 + rr, bot); sh.quadraticCurveTo(-w / 2 + .006, bot, -w / 2 + .006, bot + rr);
    sh.closePath(); return sh;
  })();
  const jawGeo = new THREE.ExtrudeGeometry(jawShape, { depth: .024, bevelEnabled: true, bevelThickness: .006, bevelSize: .006, bevelSegments: 3, curveSegments: 8 });
  { const uv = jawGeo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / .105 + .5, (uv.getY(i) + .27) / .34); }
  function clothespin(nPrints) {
    const g = new THREE.Group(), front = nPrints * .035 + .004;
    const backJaw = new THREE.Mesh(jawGeo, pegWood); backJaw.position.z = -.04;
    const frontJaw = new THREE.Mesh(jawGeo, pegWood); frontJaw.position.z = front;
    const coil = new THREE.Mesh(new THREE.TorusGeometry(.028, .006, 8, 24), springSteel); coil.rotation.y = Math.PI / 2; coil.position.set(0, -.02, front / 2);
    const coil2 = coil.clone(); coil2.position.x = .012;
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(.005, .005, .13, 8), springSteel); arm.position.set(0, -.085, front + .034);   // the wire across the front jaw
    const hook = new THREE.Mesh(new THREE.TorusGeometry(.02, .005, 8, 20, Math.PI), springSteel); hook.position.set(0, .07, front / 2); hook.rotation.y = Math.PI / 2;   // over the nail
    [backJaw, frontJaw, coil, coil2, arm, hook].forEach(m => { m.castShadow = true; m.receiveShadow = true; g.add(m); });
    g.position.y = -.07;               // hangs just below the nail, biting the top edge of the stack
    return g;
  }
  let stacks = [];
  function buildStacks(info) { stacks = info.slice(0, 2).map((s, i) => {
    const x = xs[i], pivot = new THREE.Group();
    pivot.position.set(x, PIN_Y, BACK + .05);   // the nail the stack hangs from; the prints rest almost flat on the wall
    const offsets = [[-.12, .05, -4.5], [.1, .02, 3.2], [0, 0, 0]].slice(-s.imgs.length);
    s.imgs.forEach((url, k) => {
      const map = tex(url);
      /* white paper and the ink's own colour: a little self-light keeps colour vivid in the shade */
      const face = new THREE.MeshStandardMaterial({ map, roughness: .72, emissive: "#FFFFFF", emissiveMap: map, emissiveIntensity: .22, envMapIntensity: .05 });   // lit like paper: the sun brightens it, leaves and window bars shade it; a little self-light keeps the shade from going grey
      const print = new THREE.Mesh(new THREE.BoxGeometry(PW, PH, .006), [paperBack, paperBack, paperBack, paperBack, face, paperBack]);
      const [ox, oy, rot] = offsets[k];
      print.position.set(ox, -PH / 2 - .12 + oy, k * .035); print.rotation.z = THREE.MathUtils.degToRad(rot);
      print.castShadow = print.receiveShadow = true; pivot.add(print);
    });
    pivot.add(clothespin(s.imgs.length));
    /* the nail in the wall; the peg's spring hooks over it and its head sits just in front */
    const nail = new THREE.Group();
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(.012, .012, .17, 10), nailSteel); shaft.rotation.x = Math.PI / 2; shaft.position.z = .085;
    const nhead = new THREE.Mesh(new THREE.CylinderGeometry(.034, .034, .012, 20), nailSteel); nhead.rotation.x = Math.PI / 2; nhead.position.z = .17;
    [shaft, nhead].forEach(m => { m.castShadow = true; nail.add(m); });
    nail.position.set(x, PIN_Y, BACK); homeG.add(nail);
    homeG.add(pivot);
    return Object.assign({}, s, { x, pivot, lift: 0, phase: i * 1.7, card: null });
  });

  /* gallery wall labels: printed paper cards on the wall, lit like everything else */
  function wallLabel(x, y, lines) {
    const c = document.createElement("canvas"); c.width = 1100; c.height = 560; const g = c.getContext("2d");
    g.fillStyle = "#F7F4EC"; g.fillRect(0, 0, c.width, c.height);   // the panel's face: a warm white, close to the wall
    g.fillStyle = "#12110F"; g.font = "700 92px Archivo, Helvetica, Arial, sans-serif"; g.fillText(lines.title, 70, 165);
    g.font = "500 40px Archivo, Helvetica, Arial, sans-serif"; g.fillText(lines.artist, 72, 245);
    g.fillStyle = "#24221F"; g.font = "500 36px Archivo, Helvetica, Arial, sans-serif";
    lines.rest.forEach((t, k) => g.fillText(t, 72, 330 + k * 52));
    g.fillStyle = "rgba(28,27,25,.18)"; g.fillRect(72, 462, 956, 2);
    g.fillStyle = "#2F2C28"; g.font = "600 28px 'JetBrains Mono', monospace"; g.fillText(lines.foot, 72, 510);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    const w = LABEL_W, h = w * c.height / c.width;
    /* a slightly raised wall panel (about 4 mm), corners softly rounded, the same tone as the wall:
       it sits in the wall but catches a hairline of light on its top edge and throws a thin shadow */
    const rr = .02, sh = new THREE.Shape();
    sh.moveTo(-w / 2 + rr, -h / 2); sh.lineTo(w / 2 - rr, -h / 2); sh.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + rr);
    sh.lineTo(w / 2, h / 2 - rr); sh.quadraticCurveTo(w / 2, h / 2, w / 2 - rr, h / 2); sh.lineTo(-w / 2 + rr, h / 2);
    sh.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - rr); sh.lineTo(-w / 2, -h / 2 + rr); sh.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + rr, -h / 2);
    const geo = new THREE.ExtrudeGeometry(sh, { depth: .016, bevelEnabled: true, bevelThickness: .006, bevelSize: .006, bevelSegments: 3, curveSegments: 6 });
    const uv = geo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / w + .5, uv.getY(i) / h + .5);
    const edge = new THREE.MeshStandardMaterial({ color: "#F1EDE3", roughness: .9, envMapIntensity: 0 });
    const card = new THREE.Mesh(geo, [new THREE.MeshStandardMaterial({ map: t, roughness: .92, envMapIntensity: 0 }), edge]);
    card.position.set(x, y, BACK + .006); card.castShadow = card.receiveShadow = true; homeG.add(card);
    return card;
  }
  (document.fonts ? document.fonts.ready : Promise.resolve()).then(() => stacks.forEach((s, i) => s.card = wallLabel(s.x, LABEL_Y, {
    title: s.title || (i ? "Abstract Art" : "Photography"), artist: "Erik Leung",
    rest: [[s.count, "2026"].filter(Boolean).join(" · "), "Giclée fine art prints, A4 / A3"],
    foot: `ROOM 0${i + 1}`
  })));
  }
  scene.add(homeG);

  /* ── words in the room ──
     The exhibition title, Erik's intro and the print count are matte vinyl lettering on the wall (the sun and
     leaves pass over them); the footer lies on the bench as a small stack of printed cards beside a folded guide.
     All the words are read from the page, so they stay in step with it. */
  const txt = (sel) => ((document.querySelector(sel) || {}).textContent || "").replace(/\s+/g, " ").trim();
  const ink = "#1F1D1A", inkSoft = "#4A4741";

  function wrap(g, text, maxW) { const words = text.split(" "), lines = []; let line = ""; for (const w of words) { const t2 = line ? line + " " + w : w; if (g.measureText(t2).width > maxW && line) { lines.push(line); line = w; } else line = t2; } if (line) lines.push(line); return lines; }
  const words = {};
  /* sculpted lettering: the letters are plaster, the same tone as the wall, shaped by light rather than ink.
     raised = relief letters standing proud of the wall (a soft bevel in the bump map, a small cast shadow
     down-right, away from the sun); engraved = cut into the wall (inverted bevel, a slightly deeper tone). */
  function sculpt({ w, h, px = 420, draw, x, y, raised = true, color }) {
    const W = Math.round(w * px), H = Math.round(h * px);
    const mk = () => { const c = document.createElement("canvas"); c.width = W; c.height = H; return c; };
    const mask = mk(), mg = mask.getContext("2d"); mg.fillStyle = "#000"; mg.fillRect(0, 0, W, H); mg.fillStyle = "#fff"; draw(mg, W, H);
    const bevel = mk(), bg2 = bevel.getContext("2d"); bg2.fillStyle = "#000"; bg2.fillRect(0, 0, W, H);
    bg2.filter = `blur(${Math.max(1.5, H * (raised ? .012 : .02))}px)`; bg2.drawImage(mask, 0, 0); bg2.filter = "none";
    const T = (c) => { const t = new THREE.CanvasTexture(c); t.anisotropy = 8; return t; };
    const alpha = T(mask), bump = T(bevel);
    const face = new THREE.MeshStandardMaterial({ color: color || (raised ? "#B9AF9E" : "#7C7466"), alphaMap: alpha, transparent: true, depthWrite: false,
      bumpMap: bump, bumpScale: raised ? 6 : -4, roughness: .95, envMapIntensity: 0 });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), face); m.position.set(x, y, BACK + .006); m.receiveShadow = true; homeG.add(m);
    if (raised) {   // the relief's own shadow on the wall, thrown away from the window light
      const sh = mk(), sg = sh.getContext("2d"); sg.filter = `blur(${H * .03}px)`; sg.drawImage(mask, 0, 0);
      const shadow = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: "#4E4536", alphaMap: T(sh), transparent: true, opacity: .42, depthWrite: false }));
      shadow.position.set(x + h * .035, y - h * .05, BACK + .004); homeG.add(shadow);
    }
    return m;
  }
  function wrap(g, text, maxW) { const ws = text.split(" "), lines = []; let line = ""; for (const w of ws) { const t2 = line ? line + " " + w : w; if (g.measureText(t2).width > maxW && line) { lines.push(line); line = w; } else line = t2; } if (line) lines.push(line); return lines; }
  const metaLine = () => { const m = [...document.querySelectorAll("[data-eb-wallmeta] > span")].map(e => e.textContent.replace(/\s+/g, " ").trim()); return ["Erik Leung", m[1], m[2], m[0]].filter(Boolean).join("   ·   ").toUpperCase(); };
  (document.fonts ? document.fonts.ready : Promise.resolve()).then(() => {
    const title = "The Language of Life";   // the wall carries the name only; the full title stays in the page for search
    /* the exhibition title, in relief, centred above the two stacks */
    sculpt({ w: 7.4, h: .86, px: 420, raised: true, color: "#262320", x: 0, y: 6.6, draw: (g, W, H) => { g.font = `700 ${Math.round(H * .6)}px Archivo, Helvetica, Arial, sans-serif`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(title, W / 2, H * .52); } });
    /* one engraved line under it: artist · prints · year · Melbourne time (kept live) */
    const drawMeta = (g, W, H) => { g.font = `600 ${Math.round(H * .5)}px 'JetBrains Mono', monospace`; g.textAlign = "center"; g.textBaseline = "middle"; if (g.letterSpacing !== undefined) g.letterSpacing = "7px"; g.fillText(metaLine(), W / 2, H / 2); };
    words.metaText = metaLine();
    words.meta = sculpt({ w: 7.4, h: .22, px: 420, raised: false, x: 0, y: 6.02, draw: drawMeta });
    words.remakeMeta = () => { homeG.remove(words.meta); words.meta.material.alphaMap.dispose(); words.meta.material.bumpMap.dispose(); words.meta.material.dispose(); words.meta = sculpt({ w: 7.4, h: .22, px: 420, raised: false, x: 0, y: 6.02, draw: drawMeta }); };
    /* Erik's intro, engraved, to the right of the stacks */
    const intro = txt("[data-eb-wallintro] p");
    if (intro) words.intro = sculpt({ w: 2.5, h: 1.2, px: 420, raised: false, x: 4.55, y: PIN_Y - .6, draw: (g, W, H) => {
      g.font = `700 ${Math.round(H * .075)}px 'JetBrains Mono', monospace`; if (g.letterSpacing !== undefined) g.letterSpacing = "5px"; g.fillText("ERIK LEUNG", 0, H * .1);
      if (g.letterSpacing !== undefined) g.letterSpacing = "0px";
      g.font = `500 ${Math.round(H * .064)}px 'JetBrains Mono', monospace`;
      wrap(g, intro, W * .98).forEach((l, k) => g.fillText(l, 0, H * .27 + k * H * .112));
    } });
  });

  /* the footer, as printed cards on the bench, and a folded exhibition guide beside them */
  const benchZ = BACK + 2.8, seatTop = .64;
  const footCard = (() => {
    const W = 1400, H = 800, c = document.createElement("canvas"); c.width = W; c.height = H; const g = c.getContext("2d");
    g.fillStyle = "#FAF8F2"; g.fillRect(0, 0, W, H);
    g.fillStyle = ink; g.font = "700 104px Archivo, Helvetica, Arial, sans-serif"; g.fillText("THE LOL ART SPACE", 90, 200);
    g.fillStyle = inkSoft; g.font = "500 46px 'JetBrains Mono', monospace"; g.fillText("© 2026 ERIK LEUNG", 92, 290);
    g.fillStyle = "rgba(31,29,26,.18)"; g.fillRect(92, 380, W - 184, 3);
    g.fillStyle = ink; g.font = "600 58px 'JetBrains Mono', monospace"; g.fillText("ETSY STORE  ↗", 92, 500); g.fillRect(92, 520, 470, 4);
    g.fillText("COPYRIGHT & USE", 92, 650); g.fillRect(92, 670, 560, 4);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
  })();
  const paper = new THREE.MeshStandardMaterial({ color: "#F6F3EC", roughness: .9, envMapIntensity: 0 });
  const CW = .62, CH = CW * 800 / 1400;
  let cardTop = null;
  const holderSteel = new THREE.MeshStandardMaterial({ color: "#C4C6C8", metalness: 1, roughness: .28, envMapIntensity: 1 });
  const CW2 = .82, CH2 = CW2 * 800 / 1400, tilt = 1.05;   // the card leans back about 30° from upright
  const holder = new THREE.Group(); holder.position.set(.78, seatTop, benchZ + .05); holder.rotation.y = -.08; homeG.add(holder);
  { const plate = new THREE.Mesh(new THREE.BoxGeometry(CW2 * .7, .012, .22), holderSteel); plate.position.y = .006; plate.castShadow = plate.receiveShadow = true; holder.add(plate);
    const lip = new THREE.Mesh(new THREE.BoxGeometry(CW2 * .7, .03, .01), holderSteel); lip.position.set(0, .02, .085); lip.castShadow = true; holder.add(lip);
    const back = new THREE.Mesh(new THREE.BoxGeometry(CW2 * .5, .2, .01), holderSteel); back.position.set(0, .1, -.02); back.rotation.x = -(Math.PI / 2 - tilt) - .05; back.castShadow = true; holder.add(back); }
  cardTop = new THREE.Mesh(new THREE.BoxGeometry(CW2, CH2, .004), [paper, paper, paper, paper, new THREE.MeshStandardMaterial({ map: footCard, roughness: .85, envMapIntensity: 0, emissive: "#FFFFFF", emissiveIntensity: 0 }), paper]);
  cardTop.rotation.x = -(Math.PI / 2 - tilt);                       // standing up, leaning back toward the wall
  cardTop.position.set(0, .014 + Math.sin(tilt) * CH2 / 2, .07 - Math.cos(tilt) * CH2 / 2);
  cardTop.castShadow = cardTop.receiveShadow = true; holder.add(cardTop);
  cardTop.userData.rest = cardTop.position.clone();
  for (let k = 0; k < 3; k++) {   // spare cards lying flat beside the holder
    const sp = new THREE.Mesh(new THREE.BoxGeometry(CW, CH, .004), [paper, paper, paper, paper, k === 2 ? new THREE.MeshStandardMaterial({ map: footCard, roughness: .85, envMapIntensity: 0 }) : paper, paper]);
    sp.rotation.x = -Math.PI / 2; sp.rotation.z = .25 + (k - 1) * .05; sp.position.set(1.32 + k * .004, seatTop + .002 + k * .0045, benchZ + .1);
    sp.castShadow = sp.receiveShadow = true; homeG.add(sp);
  }
  { /* folded guide: two panels open at a gentle angle */
    const guide = (() => { const c = document.createElement("canvas"); c.width = 700; c.height = 1000; const g = c.getContext("2d");
      g.fillStyle = "#F4F1EA"; g.fillRect(0, 0, 700, 1000); g.fillStyle = ink; g.font = "700 74px Archivo, Helvetica, Arial, sans-serif"; g.fillText("LOL", 70, 170); g.fillText("ART SPACE", 70, 250);
      g.fillStyle = inkSoft; g.font = "500 30px 'JetBrains Mono', monospace"; g.fillText("EXHIBITION GUIDE", 72, 320); g.fillText("2026", 72, 900);
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })();
    const pw = .34, ph2 = pw * 1000 / 700;
    const a1 = new THREE.Mesh(new THREE.BoxGeometry(pw, ph2, .003), [paper, paper, paper, paper, new THREE.MeshStandardMaterial({ map: guide, roughness: .9, envMapIntensity: 0 }), paper]);
    a1.rotation.x = -Math.PI / 2; a1.rotation.z = -.18; a1.position.set(-.72, seatTop + .003, benchZ + .02); a1.castShadow = a1.receiveShadow = true; homeG.add(a1);
    const a2 = new THREE.Mesh(new THREE.BoxGeometry(pw, ph2, .003), paper);
    const hinge = new THREE.Group(); hinge.position.set(-.72 - Math.cos(.18) * pw / 2, seatTop + .004, benchZ + .02 + Math.sin(.18) * pw / 2); hinge.rotation.y = .18; homeG.add(hinge);
    a2.position.set(-pw / 2, 0, 0); a2.rotation.x = -Math.PI / 2; hinge.add(a2); hinge.rotation.z = -.22; a2.castShadow = a2.receiveShadow = true;
  }

  /* a cup of coffee on the bench: glazed ceramic cup and saucer, coffee with a crema ring */
  {
    const lathe = (pts) => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), 56);
    const glaze = new THREE.MeshPhysicalMaterial({ color: "#F6F3EC", roughness: .22, clearcoat: .8, clearcoatRoughness: .15, envMapIntensity: .5, side: THREE.DoubleSide, shadowSide: THREE.BackSide });
    const cup = new THREE.Group(); cup.position.set(.02, seatTop, benchZ + .08); homeG.add(cup);
    const k = .075;   // size of the set, in room units
    const saucer = new THREE.Mesh(lathe([[0, 0], [1.4, 0], [1.75, .07], [2.0, .22], [1.98, .26], [1.72, .17], [1.3, .1], [0, .1]].map(([x, y]) => [x * k, y * k])), glaze);
    const mug = new THREE.Mesh(lathe([[0, .1], [.9, .1], [1.0, .17], [1.12, .95], [1.18, 1.55], [1.16, 1.6], [1.08, 1.57], [1.03, 1.05], [.93, .3], [0, .3]].map(([x, y]) => [x * k, y * k])), glaze);
    const crema = (() => { const c = document.createElement("canvas"); c.width = c.height = 128; const g = c.getContext("2d"), gr = g.createRadialGradient(64, 64, 4, 64, 64, 64);
      gr.addColorStop(0, "#2A160B"); gr.addColorStop(.62, "#3D2213"); gr.addColorStop(.86, "#8A5A35"); gr.addColorStop(1, "#B9895C"); g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })();
    const coffee = new THREE.Mesh(new THREE.CircleGeometry(1.08 * k, 40), new THREE.MeshPhysicalMaterial({ map: crema, roughness: .08, clearcoat: 1 }));
    coffee.rotation.x = -Math.PI / 2; coffee.position.y = 1.35 * k;
    const handle = new THREE.Mesh(new THREE.TorusGeometry(.42 * k, .11 * k, 12, 32, Math.PI * 1.1), glaze);
    handle.position.set(1.2 * k, .85 * k, 0); handle.rotation.z = -Math.PI * .55;
    [saucer, mug, handle].forEach(m => { m.castShadow = m.receiveShadow = true; cup.add(m); }); cup.add(coffee);
    cup.rotation.y = .6;
  }

  /* a record player on a low console, at the left of the room: click it to play, again for the next piece */
  let deck = null;
  {
    const walnut = (() => { const c = document.createElement("canvas"); c.width = 512; c.height = 128; const g = c.getContext("2d"), r = rng(71);
      g.fillStyle = "#5A3A24"; g.fillRect(0, 0, 512, 128);
      for (let k = 0; k < 60; k++) { g.strokeStyle = `rgba(${r() < .5 ? "30,18,10" : "120,84,56"},${.15 + r() * .2})`; g.lineWidth = .6 + r() * 1.6; const y = r() * 128;
        g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(170, y + (r() - .5) * 10, 340, y + (r() - .5) * 10, 512, y + (r() - .5) * 6); g.stroke(); }
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })();
    const wood = new THREE.MeshPhysicalMaterial({ map: walnut, roughness: .45, clearcoat: .4, clearcoatRoughness: .3, envMapIntensity: .35 });
    const alu = new THREE.MeshStandardMaterial({ color: "#C9CBCD", metalness: 1, roughness: .28, envMapIntensity: 1.1 });
    const dark = new THREE.MeshStandardMaterial({ color: "#1C1C1E", metalness: .6, roughness: .35, envMapIntensity: .6 });
    const g = new THREE.Group(); g.position.set(-4.3, 0, BACK + 1.9); g.rotation.y = .35; homeG.add(g);
    const put = (geo, mat, x, y, z, parent = g) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; parent.add(m); return m; };
    /* the console: an oak top on slim steel legs, a shelf of records below */
    const shelfSteel = homeG.userData.steel || alu;   // brushed steel, like the bench
    put(new THREE.BoxGeometry(1.5, .04, .75), shelfSteel, 0, .73, 0);
    for (const [lx, lz] of [[-.7, -.33], [.7, -.33], [-.7, .33], [.7, .33]]) put(new THREE.BoxGeometry(.035, .7, .035), shelfSteel, lx, .35, lz);
    put(new THREE.BoxGeometry(1.4, .02, .68), shelfSteel, 0, .2, 0);
    const sleeveCols = ["#D9C9A8", "#2F3E46", "#C0583A", "#E8E2D6", "#7A8B6F"];
    sleeveCols.forEach((col, i) => { const sl = put(new THREE.BoxGeometry(.012, .42, .42), new THREE.MeshStandardMaterial({ color: col, roughness: .8, envMapIntensity: 0 }), -.55 + i * .035, .42, 0); sl.rotation.z = -.12 + i * .02; });
    /* the turntable: gloss black plinth, aluminium platter, a black record with fine grooves and a warm label */
    const tt = new THREE.Group(); tt.position.set(.05, .75, 0); g.add(tt);
    put(new THREE.BoxGeometry(.92, .11, .68), new THREE.MeshPhysicalMaterial({ color: "#0F0F10", roughness: .32, clearcoat: .9, clearcoatRoughness: .12, envMapIntensity: .8 }), 0, .055, 0, tt);   // gloss black plinth
    put(new THREE.CylinderGeometry(.3, .3, .03, 64), alu, -.1, .125, 0, tt);
    const grooves = (() => { const c = document.createElement("canvas"); c.width = c.height = 512; const gg = c.getContext("2d");
      gg.fillStyle = "#101012"; gg.fillRect(0, 0, 512, 512);
      for (let rr = 100; rr < 252; rr += 1.6) { gg.strokeStyle = `rgba(255,255,255,${.025 + (Math.sin(rr * .7) + 1) * .02})`; gg.beginPath(); gg.arc(256, 256, rr, 0, Math.PI * 2); gg.stroke(); }
      gg.fillStyle = "#C9542E"; gg.beginPath(); gg.arc(256, 256, 88, 0, Math.PI * 2); gg.fill();
      gg.fillStyle = "#F3E9D8"; gg.font = "600 22px Archivo, Helvetica, Arial, sans-serif"; gg.textAlign = "center"; gg.fillText("LANGUAGE", 256, 236); gg.fillText("OF LIFE", 256, 262);
      gg.font = "500 14px 'JetBrains Mono', monospace"; gg.fillText("33⅓", 256, 300);
      const t = new THREE.CanvasTexture(gg.canvas); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; })();
    const record = put(new THREE.CylinderGeometry(.29, .29, .008, 72), [new THREE.MeshStandardMaterial({ color: "#121214", roughness: .35 }), new THREE.MeshPhysicalMaterial({ map: grooves, roughness: .32, clearcoat: .6, clearcoatRoughness: .25, envMapIntensity: .5 }), new THREE.MeshStandardMaterial({ color: "#121214" })], -.1, .145, 0, tt);
    put(new THREE.CylinderGeometry(.008, .008, .04, 10), alu, -.1, .165, 0, tt);                                  // spindle
    /* the tonearm, pivoting at the back right; it swings over the record when playing */
    const armPivot = new THREE.Group(); armPivot.position.set(.3, .15, -.2); tt.add(armPivot);
    put(new THREE.CylinderGeometry(.035, .04, .05, 20), alu, 0, 0, 0, armPivot);
    const arm = put(new THREE.CylinderGeometry(.007, .007, .42, 10), alu, -.04, .035, .2, armPivot); arm.rotation.x = Math.PI / 2; arm.rotation.z = .2;
    put(new THREE.BoxGeometry(.04, .015, .06), dark, -.085, .03, .41, armPivot);                                   // headshell
    put(new THREE.CylinderGeometry(.025, .025, .06, 16), dark, .03, .035, -.06, armPivot).rotation.x = Math.PI / 2;  // counterweight
    const knob = put(new THREE.CylinderGeometry(.03, .03, .025, 24), alu, .36, .12, .24, tt);                       // the stop knob
    deck = { group: g, record, armPivot, knob, armRest: -.35, armPlay: .18, spin: 0 };
    armPivot.rotation.y = deck.armRest;
  }

  /* the photo rooms: two lounge chairs facing the wall, cognac leather on oak */
  const roomG = new THREE.Group(); roomG.visible = false; scene.add(roomG);
  {
    const oak = homeG.userData.steel;   // the frames, like the bench: brushed steel
    const leather = oak;   // the seat and back too: all brushed steel, like the bench
    const cushion = (w, h, d, r) => {   // a soft rounded block
      const sh = new THREE.Shape(), x = -w / 2 + r, y = -h / 2 + r;
      sh.absarc(w / 2 - r, h / 2 - r, r, 0, Math.PI / 2); sh.absarc(-w / 2 + r, h / 2 - r, r, Math.PI / 2, Math.PI);
      sh.absarc(x, y, r, Math.PI, Math.PI * 1.5); sh.absarc(w / 2 - r, y, r, Math.PI * 1.5, Math.PI * 2);
      const g = new THREE.ExtrudeGeometry(sh, { depth: d - r * 1.2, bevelEnabled: true, bevelThickness: r * .6, bevelSize: r * .6, bevelSegments: 5, curveSegments: 10 });
      g.translate(0, 0, -(d - r * 1.2) / 2); return g;
    };
    const chair = (x, z, turn) => {
      const c = new THREE.Group(); c.position.set(x, 0, z); c.rotation.y = Math.PI + turn; roomG.add(c);   // facing the prints on the wall
      const add = (geo, mat, px, py, pz, rx = 0, rz = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(px, py, pz); m.rotation.set(rx, 0, rz); m.castShadow = m.receiveShadow = true; c.add(m); return m; };
      for (const sx of [-1, 1]) {
        add(new THREE.BoxGeometry(.045, .045, .74), oak, sx * .37, .36, 0);                                   // side rail
        add(new THREE.BoxGeometry(.05, .05, .7), oak, sx * .37, .58, .02);                                     // armrest
        for (const sz of [-1, 1]) add(new THREE.CylinderGeometry(.018, .024, .6, 12), oak, sx * .37, .3, sz * .3, sz * .1, 0);   // legs, splayed
      }
      add(cushion(.7, .045, .62, .018), leather, 0, .4, .02);   // a thin steel seat                                     // seat
      add(cushion(.7, .46, .045, .018), leather, 0, .7, -.29, -.2);   // and back                                             // back, leaning
    };
    chair(-1.45, BACK + 3.5, -.45); chair(1.45, BACK + 3.5, .45);   // a pair facing the wall, turned a little towards each other
    /* a low round coffee table between them: travertine on an oak drum, two art books and a cup */
    const table = new THREE.Group(); table.position.set(0, 0, BACK + 3.65); roomG.add(table);
    const tput = (geo, mat, x, y, z, ry = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.y = ry; m.castShadow = m.receiveShadow = true; table.add(m); return m; };
    tput(new THREE.CylinderGeometry(.52, .52, .035, 64), oak, 0, .41, 0);   // a steel top
    tput(new THREE.CylinderGeometry(.04, .04, .39, 24), oak, 0, .2, 0); tput(new THREE.CylinderGeometry(.28, .28, .02, 48), oak, 0, .01, 0);   // stem and foot
    const book = (w, d, t, col, y, ry) => tput(new THREE.BoxGeometry(w, t, d), new THREE.MeshStandardMaterial({ color: col, roughness: .75, envMapIntensity: .2 }), -.12, y, -.04, ry);
    book(.34, .26, .035, "#2F3B3A", .448, .25); book(.3, .23, .028, "#D9CDB5", .48, .1);
    const pot = new THREE.Mesh(new THREE.LatheGeometry([[0, 0], [.06, 0], [.075, .04], [.07, .12], [.045, .17], [.04, .2], [.046, .21], [0, .21]].map(([x, y]) => new THREE.Vector2(x, y)), 40),
      new THREE.MeshPhysicalMaterial({ color: "#3E3A34", roughness: .3, clearcoat: .6, envMapIntensity: .5 }));
    pot.position.set(.22, .43, .08); pot.castShadow = true; table.add(pot);      // a small dark ceramic vase
  }

  /* camera: eye level, looking at the wall; a little depth when the mouse moves */
  const camera = new THREE.PerspectiveCamera(38, 1, .1, 100);
  const home = { pos: new THREE.Vector3(0, 3.0, 8.2), look: new THREE.Vector3(0, 3.05, BACK) };
  const base = home.pos.clone(), look = home.look.clone();      // where the visitor stands, and looks
  if (window.__room3d) Object.assign(window.__room3d, { base, look });   // tuning only (?debug3d)
  camera.position.copy(base);
  const mouse = new THREE.Vector2(), mouseNow = new THREE.Vector2();
  function size() {
    const w = canvas.clientWidth || innerWidth, h = canvas.clientHeight || innerHeight;
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2, Math.sqrt(5.2e6 / (w * h))));   // at most ~5 million pixels a frame
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.fov = camera.aspect < 1.3 ? 52 : 38; camera.updateProjectionMatrix();
  }
  size();
  const ro = new ResizeObserver(size); ro.observe(canvas);

  /* a round gallery cursor that says what a click will do: View more · Move closer · Step back */
  const tag = document.createElement("div");
  tag.setAttribute("aria-hidden", "true");
  tag.style.cssText = "position:fixed;left:0;top:0;z-index:2147483000;pointer-events:none;width:92px;height:92px;margin:-46px 0 0 -46px;border-radius:50%;"
    + "display:flex;align-items:center;justify-content:center;text-align:center;font:600 11px/1.15 Archivo,Helvetica,Arial,sans-serif;letter-spacing:.06em;text-transform:uppercase;"
    + "color:#0E0E0E;background:rgba(251,250,246,.86);box-shadow:0 0 0 1px rgba(14,14,14,.12),0 8px 24px rgba(40,34,24,.18);backdrop-filter:blur(6px);"
    + "transform:scale(.4);opacity:0;transition:transform .28s cubic-bezier(.16,.84,.32,1),opacity .2s;";
  document.body.appendChild(tag);
  let tagText = "";
  function showTag(text, x, y) {
    if (x != null) tag.style.left = x + "px", tag.style.top = y + "px";
    if (text !== tagText) { tagText = text; if (text) tag.textContent = text; tag.style.opacity = text ? 1 : 0; tag.style.transform = text ? "scale(1)" : "scale(.4)"; }
    document.documentElement.style.cursor = text ? "none" : "";
  }

  /* walking: the camera eases from where it is to where the visitor wants to stand */
  const ease = (t) => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  let walking = false, at = "home";            // at: "home" or the stack whose label we are reading
  function walk(toPos, toLook, ms, done) {
    walking = true;
    const p0 = base.clone(), l0 = look.clone(), t0 = performance.now(); ms = reduced.matches ? 1 : ms;
    const step = (n) => {
      const k = ease(Math.min(1, (n - t0) / ms));
      base.lerpVectors(p0, toPos, k); look.lerpVectors(l0, toLook, k);
      if (k < 1) requestAnimationFrame(step); else { walking = false; if (done) done(); }
    };
    requestAnimationFrame(step);
  }
  const closeTo = (s) => [new THREE.Vector3(s.x, LABEL_Y + .2, BACK + 2.2), new THREE.Vector3(s.x, LABEL_Y, BACK)];

  /* what is under the pointer: a stack of prints, a label, or nothing */
  /* ── moving between rooms ──
     mode is "home" (the front room, with the stacks) or "room" (Photography / Abstract Art: same wall, light
     and floor, the page's own prints in front). Going from one to the other, the visitor walks to the right:
     this room slides away to the left, the next one comes in from the right. The light never changes. */
  let mode = "home", swell = 0;
  const ease2 = (t) => 1 - Math.pow(1 - t, 3);
  function tween(ms, fn, done) { const t0 = performance.now(); const f = (n) => { const k = Math.min(1, (n - t0) / (reduced.matches ? 1 : ms)); fn(k); if (k < 1) requestAnimationFrame(f); else done && done(); }; requestAnimationFrame(f); }
  const PAN = 3.2;   // how far the visitor walks to the right between rooms
  const easeIn = (t) => t * t * t;
  let leaving = false, walkDir = 1;   // dir: 1 = walking right (further along), -1 = walking left (back)
  /* leaving: walk off sideways, so this room slides away the other way (the light never changes) */
  function walkOut(ms, d) { if (leaving) return; leaving = true; walking = true; walkDir = d; const x0 = base.x; tween(ms, k => { base.x = look.x = x0 + (walkDir * PAN - x0) * easeIn(k); }); }
  /* the page starts its own slide when a room is chosen anywhere (a stack, the menu): walk out with it */
  const pageRoot = document.querySelector("[data-eb-roomroot]");
  const pageWatch = new MutationObserver(() => {   // the page's slide: its sign says which way
    if (!pageRoot) return; const st = pageRoot.style, m = /translateX\((-?)[\d.]/.exec(st.transform);
    if (!m) return;
    if (/0\.55/.test(st.transition)) walkOut(560, m[1] === "-" ? 1 : -1);          // leaving
    else if (/none/.test(st.transition) && !/translateX\(0/.test(st.transform)) arrive(m[1] === "-" ? -1 : 1);   // the new page is in place, waiting to slide in
  });
  /* the cut between rooms: hold the last frame of the old view and dissolve it into the new one,
     so the room never visibly jumps back */
  const fade = document.createElement("canvas");
  fade.style.cssText = "position:absolute;inset:0;width:100%;height:100%;pointer-events:none;opacity:0;";
  host.appendChild(fade);
  let arrivedAt = 0;
  function cutTo(d, toPos, toLook, ms = 900, done) {
    renderer.render(scene, camera);
    fade.width = canvas.width >> 1; fade.height = canvas.height >> 1;
    try { fade.getContext("2d").drawImage(canvas, 0, 0, fade.width, fade.height); } catch (e) {}
    fade.style.transition = "none"; fade.style.opacity = "1";
    requestAnimationFrame(() => requestAnimationFrame(() => { fade.style.transition = "opacity 650ms cubic-bezier(.4,0,.2,1)"; fade.style.opacity = "0"; }));
    const off = -d * PAN * .6;
    base.copy(toPos); look.copy(toLook); base.x += off; look.x += off; walking = true; leaving = false;
    const p0 = base.clone(), l0 = look.clone();
    tween(ms, k => { const e = ease2(k); base.lerpVectors(p0, toPos, e); look.lerpVectors(l0, toLook, e); }, () => { walking = false; done && done(); });
  }
  function arrive(d) {
    const now = performance.now(); if (now - arrivedAt < 400) return; arrivedAt = now;
    walkDir = d; resetRoomZoom();
    renderer.render(scene, camera);                        // the old view, exactly as it is now
    fade.width = canvas.width >> 1; fade.height = canvas.height >> 1;   // half size: it is dissolving anyway
    try { fade.getContext("2d").drawImage(canvas, 0, 0, fade.width, fade.height); } catch (e) {}
    fade.style.transition = "none"; fade.style.opacity = "1";
    requestAnimationFrame(() => requestAnimationFrame(() => { fade.style.transition = "opacity 650ms cubic-bezier(.4,0,.2,1)"; fade.style.opacity = "0"; }));
    sync();                                                // which room is this now (stacks or not)
    at = "home"; hover = null; showTag("");
    base.copy(home.pos); look.copy(home.look); base.x = look.x = -walkDir * PAN * .6; walking = true; leaving = false;
    const x0 = base.x; tween(MOVE_IN, k => { base.x = look.x = x0 * (1 - ease2(k)); }, () => { walking = false; base.x = look.x = 0; walkDir = 1; });
  }
  const MOVE_IN = 900;
  if (pageRoot) pageWatch.observe(pageRoot, { attributes: true, attributeFilter: ["style"] });
  function setMode(next, instant) {
    if (next === mode) return;
    resetRoomZoom(); showTag("");
    mode = next; homeG.visible = next === "home"; roomG.visible = next === "room";   // the camera's arrival is arrive()'s job, timed to the page
  }

  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  const blocked = (e) => e.target && e.target.closest && e.target.closest("a, button, input, [role=button], [data-eb-mobbar]");
  function pick(e) {
    const cr = canvas.getBoundingClientRect(); if (!cr.width) return null;
    ndc.set((e.clientX - cr.left) / cr.width * 2 - 1, -((e.clientY - cr.top) / cr.height) * 2 + 1);
    mouse.copy(ndc);
    ray.setFromCamera(ndc, camera);
    const targets = []; stacks.forEach(s => { targets.push(s.pivot); if (s.card) targets.push(s.card); }); if (cardTop) targets.push(cardTop); if (deck) targets.push(deck.group); if (words.intro) targets.push(words.intro);
    const hit = ray.intersectObjects(targets, true)[0]; if (!hit) return null;
    if (words.intro && hit.object === words.intro) return { kind: "intro" };
    if (deck && hit.object === deck.knob) return { kind: "stop" };
    if (deck) { let o = hit.object; while (o && o !== deck.group) o = o.parent; if (o === deck.group) return { kind: "music" }; }
    if (hit.object === cardTop) {   // which line of the card: the Etsy link, the copyright link, or just the card
      const v = hit.uv ? 1 - hit.uv.y : 0;   // 0 at the top of the printed face
      return { kind: "card", part: v > .54 && v < .7 ? "etsy" : v > .73 && v < .88 ? "copy" : "" };
    }
    for (const s of stacks) {
      if (hit.object === s.card) return { s, kind: "label" };
      let o = hit.object; while (o && o !== s.pivot) o = o.parent;
      if (o === s.pivot) return { s, kind: "prints" };
    }
    return null;
  }
  let hover = null;
  /* ── Move closer, in the photo rooms ──
     the prints there are part of the page, so walking up to one moves two things together: the camera
     towards the print's spot on the wall, and the page scaled about that same spot by exactly as much as
     the wall grows. Click again to view the piece; click the wall, scroll or Esc to step back. */
  let closeCard = null, zooming = false, zoomS = 1;
  const docEl = document.documentElement;
  const wallZone = () => document.querySelector("[data-eb-viewzone]:not([data-eb-gridwrap])");
  function setZoom(z) { docEl.style.setProperty("--eb-z", z.toFixed(4)); }
  function wallPoint(px, py) {               // the point on the wall behind a screen position
    const cr = canvas.getBoundingClientRect();
    ndc.set((px - cr.left) / cr.width * 2 - 1, -((py - cr.top) / cr.height) * 2 + 1);
    const cam = camera.clone(); cam.position.copy(home.pos); cam.lookAt(home.look); cam.updateMatrixWorld();
    ray.setFromCamera(ndc, cam);
    const t = (BACK - ray.ray.origin.z) / ray.ray.direction.z;
    return ray.ray.origin.clone().addScaledVector(ray.ray.direction, t);
  }
  let zt = null;   // the walk: where the print is on screen (P), how much closer (s), where the camera ends (C1, L1)
  /* p = 0 standing back, 1 close up. The camera moves straight toward the print and across so it ends centred;
     the page is scaled and shifted by exactly what the camera does to the wall, so the two stay together */
  function applyZoom(p) {
    if (!zt) return;
    base.lerpVectors(home.pos, zt.C1, p); look.lerpVectors(home.look, zt.L1, p);
    const z = 1 / (1 - p * (1 - 1 / zt.s)), k = 1 - (1 - p) * z;
    setZoom(z);
    docEl.style.setProperty("--eb-tx", ((zt.cx - zt.px) * k).toFixed(1) + "px");
    docEl.style.setProperty("--eb-ty", ((zt.cy - zt.py) * k).toFixed(1) + "px");
  }
  function zoomTo(card, ms = 1000, done) {
    const vz = wallZone(); if (!vz) return;
    const r = card.getBoundingClientRect(), lab = card.previousElementSibling && card.previousElementSibling.matches("[data-eb-lab]") ? card.previousElementSibling.getBoundingClientRect() : null;
    const bottom = lab ? lab.bottom + 40 : r.bottom;   // the print and its caption, with room for the paragraph
    const px = r.left + r.width / 2, py = (r.top - 24 + bottom) / 2;
    const s = Math.max(1.3, Math.min(2.6, innerHeight * .72 / (bottom - r.top + 24)));
    const vr = vz.getBoundingClientRect();
    docEl.style.setProperty("--eb-zox", (px - vr.left) + "px"); docEl.style.setProperty("--eb-zoy", (py - vr.top) + "px");
    const Q = wallPoint(px, py);
    const C1 = Q.clone().add(home.pos.clone().sub(Q).multiplyScalar(1 / s)), L1 = Q.clone().add(home.look.clone().sub(Q).multiplyScalar(1 / s));
    C1.add(Q.clone().sub(L1)); L1.copy(Q);                       // and across, so the print ends in the middle
    const cr = canvas.getBoundingClientRect();
    zt = { s, C1, L1, px, py, cx: cr.left + cr.width / 2, cy: cr.top + cr.height / 2 };
    closeCard = card; zoomS = s; at = "card"; zooming = walking = true;
    const t0 = performance.now(), D = reduced.matches ? 1 : ms;
    const step = (n) => {
      const e = ease(Math.min(1, (n - t0) / D)); applyZoom(e);
      if (e < 1) requestAnimationFrame(step); else { zooming = walking = false; if (done) done(); }
    };
    requestAnimationFrame(step);
  }
  function stepBackRoom(ms = 800, done) {
    if (!closeCard) { done && done(); return; }
    closeCard = null; zooming = walking = true;
    const t0 = performance.now(), D = reduced.matches ? 1 : ms;
    const step = (n) => {
      const e = ease(Math.min(1, (n - t0) / D)); applyZoom(1 - e);
      if (e < 1) requestAnimationFrame(step); else { zooming = walking = false; at = "home"; zt = null; setZoom(1); if (done) done(); }
    };
    requestAnimationFrame(step);
  }
  function resetRoomZoom() { if (openNear) roomG.visible = mode === "room"; openNear = false; closeCard = null; zoomS = 1; zt = null; setZoom(1); docEl.style.setProperty("--eb-tx", "0px"); docEl.style.setProperty("--eb-ty", "0px"); if (at === "card") at = "home"; }
  let passClick = false;
  const onRoomClick = (e) => {
    if (mode !== "room" || passClick) return;
    const card = e.target.closest && e.target.closest('[data-eb-card][data-eb-open="0"]');
    if (card) {
      e.preventDefault(); e.stopPropagation();
      if (zooming) return;
      if (closeCard === card) {                // View more: step back as the piece opens
        showTag("");
        stepBackRoom(450, () => { passClick = true; card.click(); passClick = false; });
      } else if (closeCard) stepBackRoom(450, () => zoomTo(card, 850));   // from one print to another: back a step, then in
      else zoomTo(card);
      return;
    }
    if (closeCard && !zooming) {               // a click on the wall: step back (menus and the dial still work)
      const vz = wallZone();
      if (vz && vz.contains(e.target)) { e.preventDefault(); e.stopPropagation(); }
      stepBackRoom();
    }
  };
  const onRoomMove = (e) => {
    const card = e.target.closest && e.target.closest('[data-eb-card][data-eb-open="0"]');
    const vz = wallZone();
    const text = zooming ? "" : card ? (closeCard === card ? "View<br>more" : "Move<br>closer") : closeCard && vz && vz.contains(e.target) ? "Step<br>back" : "";
    showTag(text, e.clientX, e.clientY); if (text) tag.innerHTML = text;
  };
  addEventListener("wheel", () => { if (closeCard && !zooming) stepBackRoom(600); }, { passive: true });
  if (window.__room3d) window.__room3d.state = () => ({ mode, at, zooming, walking, leaving, closeCard: !!closeCard, openNear: typeof openNear === "undefined" ? null : openNear });   // tuning only
  const onMove = (e) => {
    if (mode === "room") { onRoomMove(e); return; }
    hover = blocked(e) || walking || mode !== "home" ? null : pick(e);
    const text = walking ? "" : hover
      ? (hover.kind === "prints" ? "View<br>more"
        : hover.kind === "music" ? (music.playing ? "Pause" : "Play<br>music")
        : hover.kind === "stop" ? "Next<br>track"
        : hover.kind === "intro" ? (at === "intro" ? "Step<br>back" : "Move<br>closer")
        : hover.kind === "card" ? (at !== "bench" ? "Move<br>closer" : hover.part === "etsy" ? "Etsy<br>store ↗" : hover.part === "copy" ? "Copy-<br>right" : "Step<br>back")
        : at === "home" ? "Move<br>closer" : "Step<br>back")
      : at !== "home" && !blocked(e) ? "Step<br>back" : "";
    showTag(text, e.clientX, e.clientY);
    if (text) tag.innerHTML = text;
  };
  const onClick = (e) => {
    if (walking || blocked(e) || mode !== "home") return;
    const h = pick(e);
    if (!h && at === "home") return;
    e.preventDefault(); e.stopPropagation();
    if (h && h.kind === "prints") {            // View more: walk up to the prints, then open the room
      showTag("");
      const s = h.s;
      (document.querySelectorAll("[data-eb-enter]")[stacks.indexOf(s)] || s.group).click();   // the page slides, the camera walks right with it
    } else if (h && h.kind === "music") { music.toggle(); tag.innerHTML = music.playing ? "Pause" : "Play<br>music";
    } else if (h && h.kind === "stop") { music.playOrNext();
    } else if (h && h.kind === "intro" && at !== "intro") {   // Move closer: walk up to read Erik's words
      at = "intro"; walk(new THREE.Vector3(4.3, PIN_Y - .1, BACK + 6.4), new THREE.Vector3(4.3, PIN_Y - .3, BACK), 1000);   // a few steps closer, not right up to it
      showTag("Step<br>back"); tag.innerHTML = "Step<br>back";
    } else if (h && h.kind === "card" && at !== "bench") {   // Move closer: lean over the cards on the bench
      at = "bench"; walk(new THREE.Vector3(.78, 1.15, benchZ + 1.25), new THREE.Vector3(.78, seatTop + .2, benchZ), 1000);
      showTag("Step<br>back"); tag.innerHTML = "Step<br>back";
    } else if (h && h.kind === "card" && h.part === "etsy") {   // the real footer link does the opening
      const a = document.querySelector("[data-eb-foot-etsy]"); if (a) a.click();
    } else if (h && h.kind === "card" && h.part === "copy") {
      const c = document.querySelector("[data-eb-foot-copy]"); if (c) c.click();
    } else if (h && h.kind === "card") {
      at = "home"; walk(home.pos.clone(), home.look.clone(), 900); showTag("");
    } else if (h && h.kind === "label" && at === "home") {   // Move closer: walk up to read the label
      at = h.s; walk(...closeTo(h.s), 1000);
      showTag("Step<br>back"); tag.innerHTML = "Step<br>back";
    } else {                                   // Step back: return to the middle of the room
      at = "home"; walk(home.pos.clone(), home.look.clone(), 900);
      showTag("");
    }
  };
  const onKey = (e) => { if (e.key === "Escape" && closeCard && !zooming) { stepBackRoom(); return; }
    if (e.key === "Escape" && at !== "home" && !walking && mode === "home") { at = "home"; walk(home.pos.clone(), home.look.clone(), 900); showTag(""); } };
  addEventListener("pointermove", onMove);
  addEventListener("click", onClick, true);
  addEventListener("click", onRoomClick, true);
  addEventListener("keydown", onKey);

  let raf = 0, first = true, frameCount = 0;
  const clock = new THREE.Clock();
  function frame() {
    const t = clock.getElapsedTime(), wind = !reduced.matches;
    if (deck) {
      deck.spin += ((music.playing ? 1 : 0) - deck.spin) * .03;
      deck.record.rotation.y -= deck.spin * .058;                                   // 33⅓ rpm
      const aim = music.playing ? deck.armPlay : deck.armRest;
      deck.armPivot.rotation.y += (aim - deck.armPivot.rotation.y) * .05;
    }
    if (cardTop) {
      const want = hover && hover.kind === "card" && !walking ? 1 : 0;
      cardTop.userData.k = (cardTop.userData.k || 0) + (want - (cardTop.userData.k || 0)) * .14;
      const k = cardTop.userData.k;
      cardTop.position.copy(cardTop.userData.rest).add(new THREE.Vector3(0, .05 * k, .03 * k));
      cardTop.material[4].emissiveIntensity = .12 * k;
    }
    stacks.forEach(s => {
      const lifted = hover && hover.s === s && hover.kind === "prints" && !walking;
      s.lift += ((lifted ? 1 : 0) - s.lift) * .12;
      s.pivot.position.z = BACK + .05 + s.lift * .14;
      s.pivot.rotation.z = wind ? Math.sin(t * .55 + s.phase) * .018 + Math.sin(t * 1.3 + s.phase) * .006 : 0;
      s.pivot.rotation.x = wind ? Math.sin(t * .4 + s.phase) * .02 - .01 : 0;
    });
    if (wind) stems.forEach(st => { st.rotation.z = Math.sin(t * .9 + st.userData.phase) * .12; });
    if (words.meta && (frameCount++ % 120) === 0) {   // the Melbourne time in the wall line follows the page clock
      const now = metaLine(); if (now !== words.metaText) { words.metaText = now; words.remakeMeta(); }
    }
    /* a little sway of the head with the mouse, smaller when standing close */
    mouseNow.lerp(mouse, .05);
    const sway = at === "home" ? 1 : .35;
    camera.position.set(base.x + mouseNow.x * .45 * sway, base.y + mouseNow.y * .2 * sway, base.z);
    camera.lookAt(look);
    renderer.toneMappingExposure = 1.0 + swell * 1.3;
    renderer.render(scene, camera);
    lightPrints();
    if (first) { first = false; document.documentElement.classList.add("eb-3d"); }
    raf = requestAnimationFrame(frame);
  }
  /* the sun on the photo-room prints: they are part of the page, not the 3D room, so the room's light
     (the window patch, the leaf shadows) is copied from the wall right behind each print and laid over it */
  const sunOver = document.createElement("canvas");
  sunOver.style.cssText = "position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:2147480000;mix-blend-mode:multiply;";
  document.body.appendChild(sunOver);
  const so = sunOver.getContext("2d"), SO = .5;
  const sunGlow = document.createElement("canvas");
  sunGlow.style.cssText = sunOver.style.cssText.replace("multiply", "screen");
  document.body.appendChild(sunGlow);
  const gl = sunGlow.getContext("2d");
  const originOf = (el, cs) => { const o = cs.transformOrigin.split(" ").map(parseFloat); return [o[0] || 0, o[1] || 0]; };
  let lightOn = null, lightTick = 0, openNear = false;
  function showLight(on) {   // the light settles onto the prints over a second; it leaves at once
    if (on === lightOn) return; lightOn = on;
    for (const c of [sunOver, sunGlow]) {
      if (on) { c.style.transition = "none"; c.style.opacity = "0"; c.style.display = ""; requestAnimationFrame(() => requestAnimationFrame(() => { c.style.transition = "opacity 1.1s ease"; c.style.opacity = "1"; })); }
      else c.style.display = "none";
    }
  }
  function lightPrints() {
    const moving = leaving || performance.now() - arrivedAt < 2400 || zooming;   // the page slides and the prints are laid out: no light layers
    const sheet = mode === "room" ? document.querySelector("[data-eb-sheet]") : null;
    const isOpen = !!(sheet && sheet.offsetParent);
    if (isOpen !== openNear && !zooming && mode === "room") {
      /* opening a print is walking into its own room: the wall row slides away left as the visitor walks right,
         then the single print's room comes in from the right (the page does the same with CSS). Closing walks back. */
      openNear = isOpen;
      if (isOpen) {
        at = "open"; walkOut(520, 1);
        setTimeout(() => { if (openNear) { roomG.visible = false; cutTo(1, new THREE.Vector3(0, 3.4, BACK + 9.6), new THREE.Vector3(0, 3.3, BACK)); } }, 520);   // the print's room: just the wall, the window light and the floor
      } else {
        roomG.visible = true; cutTo(-1, home.pos.clone(), home.look.clone(), 900, () => { if (at === "open") at = "home"; });
      }
    }
    const want = mode === "room" && !moving && !walking && !document.querySelector("[data-eb-gridwrap]");
    showLight(want);
    if (!want || (lightTick++ & 1)) return;   // 30 times a second is plenty for slow leaf shadows
    const W = Math.round(innerWidth * SO), H = Math.round(innerHeight * SO);
    for (const [c, x] of [[sunOver, so], [sunGlow, gl]]) { if (c.width !== W || c.height !== H) { c.width = W; c.height = H; } else x.clearRect(0, 0, W, H); }
    const shown = (el) => +getComputedStyle(el).opacity > .97;   // still being laid on the wall: no light yet
    const cards = isOpen ? [] : document.querySelectorAll('[data-eb-card][data-eb-open="0"]');
    let any = false;
    const pth = new Path2D();
    cards.forEach(card => {
      const r = card.getBoundingClientRect();
      if (r.right < 0 || r.left > innerWidth || r.bottom < 0 || r.top > innerHeight || !r.width || !shown(card)) return;
      const hitEl = document.elementFromPoint(Math.min(innerWidth - 1, Math.max(0, r.left + r.width / 2)), Math.min(innerHeight - 1, Math.max(0, r.top + r.height / 2)));
      if (!hitEl || !card.contains(hitEl)) return;          // something else (a panel, the menu) is in front
      /* the print's corners, turned by its swing and tilt */
      const w = card.offsetWidth, h = card.offsetHeight, sc = r.width / w || 1;   // sc: the page's zoom
      let pts = [[0, 0], [w, 0], [w, h], [0, h]];
      const swing = card.firstElementChild, tilt = swing && swing.firstElementChild;
      for (const el of [tilt, swing]) {
        if (!el) continue; const cs = getComputedStyle(el); if (cs.transform === "none") continue;
        const m = new DOMMatrix(cs.transform), [ox, oy] = originOf(el, cs);
        pts = pts.map(([x, y]) => { const q = m.transformPoint(new DOMPoint(x - ox, y - oy)); return [q.x + ox, q.y + oy]; });
      }
      const sx = r.left, sy = r.top;   // the card's own box is not turned; its children are
      pts.forEach(([x, y], i) => { const X = (x * sc + sx) * SO, Y = (y * sc + sy) * SO; i ? pth.lineTo(X, Y) : pth.moveTo(X, Y); });
      pth.closePath(); any = true;
    });
    /* the captions are lettering on the wall: the room's own light already falls there */
    /* an open print keeps its true colours: no light layer over it */
    if (!any) return;
    /* shade: the wall reads about 162/255 in shade and 231 in sun. Map that so sunlit paper is untouched
       and shaded paper drops to about three quarters, as the 3D prints on the home page do */
    so.save(); so.clip(pth);
    so.filter = "grayscale(1) brightness(1.08)";
    so.drawImage(canvas, 0, 0, W, H);
    so.filter = "none"; so.globalAlpha = .34; so.fillStyle = "#FFFFFF"; so.fillRect(0, 0, W, H);
    so.globalAlpha = 1; so.globalCompositeOperation = "multiply"; so.fillStyle = "#FFF8EE"; so.fillRect(0, 0, W, H);   // shade is a touch cool, sun a touch warm
    so.globalCompositeOperation = "source-over";
    so.restore();
    /* sun: where the patch of sunlight falls, a warm glow lifts the colours (screen blend) */
    gl.save(); gl.clip(pth);
    gl.filter = "grayscale(1) brightness(.6) contrast(8)";   // only the direct sun (wall ≈231) passes, shade (≈162) goes black
    gl.drawImage(canvas, 0, 0, W, H);
    gl.filter = "none"; gl.globalCompositeOperation = "multiply"; gl.fillStyle = "#4A3618"; gl.fillRect(0, 0, W, H);
    gl.globalCompositeOperation = "source-over";
    gl.restore();
  }
  const onVis = () => { if (document.hidden) { cancelAnimationFrame(raf); raf = 0; } else if (!raf) raf = requestAnimationFrame(frame); };
  document.addEventListener("visibilitychange", onVis);
  frame();   // draw once right away (also when the tab is in the background)

  return {
    host, canvas, setMode, hasStacks: () => stacks.length > 0, buildStacks,
    dispose() {
      cancelAnimationFrame(raf); ro.disconnect(); pageWatch.disconnect(); removeEventListener("click", onRoomClick, true); setZoom(1); sunOver.remove(); sunGlow.remove();
      document.removeEventListener("visibilitychange", onVis);
      removeEventListener("pointermove", onMove); removeEventListener("click", onClick, true); removeEventListener("keydown", onKey);
      tag.remove(); document.documentElement.style.cursor = "";
      scene.traverse(o => { if (o.geometry) o.geometry.dispose(); const m = o.material; if (m) (Array.isArray(m) ? m : [m]).forEach(x => { if (x.map) x.map.dispose(); if (x.emissiveMap) x.emissiveMap.dispose(); if (x.bumpMap) x.bumpMap.dispose(); x.dispose(); }); });
      if (scene.environment) scene.environment.dispose(); pmrem.dispose();
      mirror.dispose(); renderer.dispose(); canvas.remove();
      document.documentElement.classList.remove("eb-3d");
    }
  };
}

/* the home page comes and goes as you move between rooms, so follow it */
function sync() {
  const host = document.querySelector("[data-eb-room3d]");
  const want = host && desktop.matches ? host : null;
  if (room && (room.host !== want || !room.canvas.isConnected)) { room.dispose(); room = null; }
  if (want && !room && !failed) {
    try { room = build(want); first = true; }
    catch (e) {   // no 3D here: tidy up, keep the CSS room, and don't keep retrying
      console.warn("room3d: falling back to the CSS room", e);
      failed = true; room = null; want.querySelectorAll("canvas").forEach(c => c.remove());
      document.documentElement.classList.remove("eb-3d");
    }
  }
  if (room) {   /* which room are we in? the front room has the two stacks */
    const isHome = !!document.querySelector("[data-eb-enter]");
    if (isHome && !room.hasStacks()) { const info = readStacks(); if (info.length >= 2 && info.every(s => s.imgs.length)) room.buildStacks(info); }
    room.setMode(isHome ? "home" : "room", first); first = false;
  }
}
let first = false;
let queued = false;   // the page changes often (clock, animations); check at most every 50ms
new MutationObserver(() => { if (!queued) { queued = true; setTimeout(() => { queued = false; sync(); }, 50); } })
  .observe(document.documentElement, { childList: true, subtree: true });
desktop.addEventListener("change", sync);
sync();
