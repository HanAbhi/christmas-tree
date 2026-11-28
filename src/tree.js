import * as THREE from 'three';
import { ParticleSystem, makeData, makeGlyphAtlas, scatterFor } from './particles.js';

export const TREE = { H: 7.2, R: 3.1, trunkH: 0.9 };
const TAU = Math.PI * 2;
const CENTER = [0, 4.2, 0];
const STAR_START_Y = 13.2;
const STAR_FINAL_Y = TREE.trunkH + TREE.H + 0.42;

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Tree silhouette: a cone cut into six scalloped tiers. t = 0 (base) .. 1 (tip). */
export function radiusAt(t) {
  const f = (t * 6) % 1;
  return TREE.R * (1 - t) * (0.72 + 0.28 * (1 - f));
}
export const yAt = (t) => TREE.trunkH + t * TREE.H;

const C = (hex) => new THREE.Color(hex);
const pick = (rng, arr) => arr[Math.floor(rng() * arr.length)];
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

function startShell(rng, minR, maxR) {
  const u = rng() * 2 - 1;
  const th = rng() * TAU;
  const s = Math.sqrt(1 - u * u);
  const r = minR + (maxR - minR) * rng();
  return [CENTER[0] + s * Math.cos(th) * r, CENTER[1] + u * r * 0.8, CENTER[2] + s * Math.sin(th) * r];
}

function setP(d, i, t, s, sc, c, size, glyph, delay, seed) {
  d.target.set(t, i * 3); d.start.set(s, i * 3); d.scatter.set(sc, i * 3);
  d.color[i * 3] = c.r; d.color[i * 3 + 1] = c.g; d.color[i * 3 + 2] = c.b;
  d.size[i] = size; d.glyph[i] = glyph; d.delay[i] = delay; d.seed[i] = seed;
}

class Tween {
  constructor(v = 0) { this.v = v; this.from = v; this.to = v; this.dur = 1; this.el = 1; }
  go(to, dur) { this.from = this.v; this.to = to; this.dur = dur; this.el = 0; }
  set(v) { this.v = this.from = this.to = v; this.el = this.dur = 1; }
  update(dt) {
    if (this.el >= this.dur) { this.v = this.to; return; }
    this.el = Math.min(this.dur, this.el + dt);
    this.v = this.el >= this.dur ? this.to : this.from + (this.to - this.from) * (this.el / this.dur);
  }
  get done() { return this.el >= this.dur && this.v === this.to; }
}

/* ---------------- particle builders ---------------- */

function buildFoundation(rng) {
  const ringN = 1000; const discN = 700; const trunkN = 560;
  const d = makeData(ringN + discN + trunkN);
  const gold = [C('#ffd98a'), C('#ffe9b8'), C('#ffb84d')];
  const teal = [C('#3dffc0'), C('#7dffe0'), C('#22d6a0')];
  const wood = [C('#8a5a2b'), C('#c98a3d'), C('#ffcf7a')];
  let i = 0;
  for (let k = 0; k < ringN; k++, i++) {
    const a = rng() * TAU;
    const rr = [TREE.R * 1.22, TREE.R * 1.22, TREE.R * 1.0, TREE.R * 1.5][Math.floor(rng() * 4)] + (rng() - 0.5) * 0.08;
    const t = [Math.cos(a) * rr, 0.02, Math.sin(a) * rr];
    setP(d, i, t, startShell(rng, 8, 20), t, rng() < 0.6 ? pick(rng, gold) : pick(rng, teal), 0.07 + rng() * 0.07, 0, (a / TAU) * 0.5, rng());
  }
  for (let k = 0; k < discN; k++, i++) {
    const a = rng() * TAU;
    const rr = Math.sqrt(rng()) * TREE.R * 1.5;
    const t = [Math.cos(a) * rr, 0.02, Math.sin(a) * rr];
    setP(d, i, t, startShell(rng, 8, 20), t, pick(rng, teal), 0.04 + rng() * 0.05, 0, rng() * 0.5, rng());
  }
  for (let k = 0; k < trunkN; k++, i++) {
    const y = rng() * (TREE.trunkH + 1.3);
    const a = rng() * TAU;
    const rr = (0.14 + 0.18 * Math.sqrt(rng())) * (1 - 0.15 * (y / 2));
    const t = [Math.cos(a) * rr, y, Math.sin(a) * rr];
    setP(d, i, t, startShell(rng, 8, 20), t, pick(rng, wood), 0.06 + rng() * 0.05, 0, 0.5 + (y / (TREE.trunkH + 1.3)) * 0.45, rng());
  }
  return d;
}

function buildFoliage(rng, n, kind) {
  const d = makeData(n);
  const glyphPal = [C('#2bff8a'), C('#2bff8a'), C('#10d98b'), C('#10d98b'), C('#46ff6e'), C('#14b36b'), C('#1f9d55'), C('#8dffc4')];
  const dustPal = [C('#0c8f5a'), C('#10b86f'), C('#0a7a4c'), C('#1fd98a'), C('#19a86a')];
  const pal = kind === 'glyph' ? glyphPal : dustPal;
  for (let i = 0; i < n; i++) {
    const t = 1 - Math.sqrt(1 - rng() * 0.98);
    const rr = radiusAt(t) * (0.3 + 0.7 * Math.pow(rng(), kind === 'glyph' ? 0.4 : 0.55));
    const a = rng() * TAU;
    const tp = [Math.cos(a) * rr, yAt(t) + (rng() - 0.5) * 0.2 - (rr / TREE.R) * 0.1, Math.sin(a) * rr];
    const base = pick(rng, pal);
    const b = 0.6 + 0.55 * Math.pow(rng(), 1.4) + (kind === 'glyph' ? 0.1 : 0);
    const col = new THREE.Color(base.r * b, base.g * b, base.b * b);
    const size = kind === 'glyph' ? 0.2 + rng() * 0.15 : 0.045 + rng() * 0.07;
    setP(d, i, tp, startShell(rng, 10, 26), scatterFor(rng, tp, CENTER, 4, 15), col, size,
      Math.floor(rng() * 9), t * 0.9 + rng() * 0.1, rng());
  }
  return d;
}

function buildLights(rng, n) {
  const d = makeData(n);
  const pal = [C('#ff3b4e'), C('#ffc94d'), C('#4da6ff'), C('#ff5fb0'), C('#fff0c8')];
  for (let i = 0; i < n; i++) {
    const t = 0.05 + rng() * 0.88;
    const rr = radiusAt(t) * (0.82 + rng() * 0.2) + 0.1;
    const a = rng() * TAU;
    const tp = [Math.cos(a) * rr, yAt(t), Math.sin(a) * rr];
    const st = [tp[0], tp[1] + 0.5, tp[2]];
    setP(d, i, tp, st, scatterFor(rng, tp, CENTER, 4, 14), pick(rng, pal), 0.3 + rng() * 0.16, 0, t * 0.95 + rng() * 0.05, rng());
  }
  return d;
}

function buildGarlands(rng, perSpiral) {
  const d = makeData(perSpiral * 2);
  const pal = [C('#ffcf5a'), C('#ffe9a8'), C('#ffb62e')];
  let i = 0;
  for (let g = 0; g < 2; g++) {
    for (let k = 0; k < perSpiral; k++, i++) {
      const s = k / perSpiral + (rng() - 0.5) * 0.002;
      const t = 0.04 + 0.9 * clamp01(s);
      const a = s * 5.5 * TAU + g * Math.PI;
      const rr = radiusAt(t) + 0.16 + (rng() - 0.5) * 0.08;
      const tp = [Math.cos(a) * rr, yAt(t) + (rng() - 0.5) * 0.06, Math.sin(a) * rr];
      const st = [Math.cos(a) * (rr + 1.4), tp[1], Math.sin(a) * (rr + 1.4)];
      setP(d, i, tp, st, scatterFor(rng, tp, CENTER, 4, 14), pick(rng, pal), 0.06 + rng() * 0.07, 0, clamp01(s) * 0.95, rng());
    }
  }
  return d;
}

function buildOrnaments(rng, n) {
  const d = makeData(n);
  const pal = [C('#d1223a'), C('#e8b13a'), C('#2a5fd8'), C('#d6358f'), C('#cfd8e6')];
  for (let i = 0; i < n; i++) {
    const t = 0.08 + rng() * 0.78;
    const rr = radiusAt(t) * (0.8 + rng() * 0.15) + 0.18;
    const a = rng() * TAU;
    const tp = [Math.cos(a) * rr, yAt(t), Math.sin(a) * rr];
    const st = [tp[0], tp[1] + 1.6 + rng(), tp[2]];
    setP(d, i, tp, st, scatterFor(rng, tp, CENTER, 4, 14), pick(rng, pal), 0.3 + rng() * 0.17, 0, rng() * 0.9, rng());
  }
  return d;
}

function buildStar(rng) {
  const outer = 0.62; const inner = 0.26;
  const verts = [];
  for (let k = 0; k < 10; k++) {
    const a = Math.PI / 2 + (k * Math.PI) / 5;
    const r = k % 2 === 0 ? outer : inner;
    verts.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  const mainN = 1500; const haloN = 280;
  const d = makeData(mainN + haloN);
  const pal = [C('#ffd45e'), C('#fff1b0'), C('#ffb62e'), C('#ffe27a')];
  const cloud = () => {
    const u = rng() * 2 - 1; const th = rng() * TAU; const s = Math.sqrt(1 - u * u); const r = 1 + rng() * 2.4;
    return [s * Math.cos(th) * r, u * r * 0.8, s * Math.sin(th) * r];
  };
  for (let i = 0; i < mainN; i++) {
    let x; let y; let z;
    if (rng() < 0.45) {
      const k = Math.floor(rng() * 10);
      const p = verts[k]; const q = verts[(k + 1) % 10];
      const f = rng();
      x = p[0] + (q[0] - p[0]) * f; y = p[1] + (q[1] - p[1]) * f; z = (rng() - 0.5) * 0.08;
    } else {
      const k = Math.floor(rng() * 10);
      const p = verts[k]; const q = verts[(k + 1) % 10];
      let u = rng(); let v = rng();
      if (u + v > 1) { u = 1 - u; v = 1 - v; }
      x = p[0] * u + q[0] * v; y = p[1] * u + q[1] * v;
      const rf = Math.hypot(x, y) / outer;
      z = (rng() - 0.5) * 0.26 * (1 - rf * 0.55);
    }
    const t = [x, y, z];
    setP(d, i, t, cloud(), scatterFor(rng, t, [0, 0, 0], 4, 12), pick(rng, pal), 0.06 + rng() * 0.06, 0, rng() * 0.5, rng());
  }
  for (let i = mainN; i < mainN + haloN; i++) {
    const u = rng() * 2 - 1; const th = rng() * TAU; const s = Math.sqrt(1 - u * u); const r = 0.8 + rng() * 1.3;
    const t = [s * Math.cos(th) * r, u * r, s * Math.sin(th) * r];
    setP(d, i, t, cloud(), scatterFor(rng, t, [0, 0, 0], 4, 12), C('#fff6d0'), 0.035 + rng() * 0.05, 0, 0.3 + rng() * 0.6, rng());
  }
  return d;
}

/* ---------------- sprites for the star's glow and rays ---------------- */

function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  gr.addColorStop(0, 'rgba(255,244,200,1)');
  gr.addColorStop(0.18, 'rgba(255,214,110,0.75)');
  gr.addColorStop(0.5, 'rgba(255,170,60,0.18)');
  gr.addColorStop(1, 'rgba(255,150,40,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

function raysTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.translate(128, 128);
  for (let k = 0; k < 12; k++) {
    const len = k % 2 ? 78 : 126;
    g.save();
    g.rotate((k * Math.PI) / 6);
    const gr = g.createLinearGradient(0, 0, len, 0);
    gr.addColorStop(0, 'rgba(255,230,160,0.9)');
    gr.addColorStop(1, 'rgba(255,230,160,0)');
    g.fillStyle = gr;
    g.beginPath(); g.moveTo(0, -3.2); g.lineTo(len, 0); g.lineTo(0, 3.2); g.closePath(); g.fill();
    g.restore();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

/* ---------------- the tree ---------------- */

export class ChristmasTree {
  constructor(scene) {
    this.root = new THREE.Group();
    scene.add(this.root);
    this.refl = new THREE.Group();
    this.refl.scale.y = -1;
    this.root.add(this.refl);

    const atlas = makeGlyphAtlas();
    const rng = mulberry32(2026);

    this.foundation = new ParticleSystem(buildFoundation(rng), { mode: 1, twinkle: 0.35, alpha: 0.55, order: 1, ripple: 1, sizeMul: 0.8 });
    this.glyphs = new ParticleSystem(buildFoliage(rng, 5600, 'glyph'), { mode: 0, atlas, twinkle: 0.2, alpha: 0.9, order: 2, reflect: true, sizeMul: 0.9 });
    this.dust = new ParticleSystem(buildFoliage(rng, 7500, 'dust'), { mode: 1, twinkle: 0.5, alpha: 0.11, order: 2, reflect: true, sizeMul: 0.8 });
    this.garlands = new ParticleSystem(buildGarlands(rng, 1500), { mode: 1, twinkle: 0.4, alpha: 0.4, order: 3, sizeMul: 0.7 });
    this.lights = new ParticleSystem(buildLights(rng, 240), { mode: 2, twinkle: 0.75, alpha: 0.55, order: 4, reflect: true, sizeMul: 0.7 });
    this.ornaments = new ParticleSystem(buildOrnaments(rng, 78), { mode: 3, alpha: 0.9, order: 5, normal: true, sizeMul: 0.75 });

    this.systems = [this.glyphs, this.dust, this.garlands, this.lights, this.ornaments];
    [this.foundation, ...this.systems].forEach((s) => this.root.add(s.points));
    [this.glyphs, this.dust, this.lights].forEach((s) => this.refl.add(s.reflection));

    // star lives outside the rotating root so it always faces the viewer
    this.starGroup = new THREE.Group();
    this.starGroup.visible = false;
    scene.add(this.starGroup);
    this.star = new ParticleSystem(buildStar(rng), { mode: 1, twinkle: 0.45, alpha: 0.85, order: 6 });
    this.starGroup.add(this.star.points);

    const mk = (tex) => new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 });
    this.glow = new THREE.Sprite(mk(glowTexture()));
    this.rays = new THREE.Sprite(mk(raysTexture()));
    this.glow.renderOrder = 7; this.rays.renderOrder = 7;
    this.starGroup.add(this.glow, this.rays);

    this.tw = {
      base: new Tween(), grow: new Tween(), star: new Tween(), descend: new Tween(),
      lights: new Tween(), scatter: new Tween(), starScatter: new Tween(),
    };
    this.starPhase = 'idle';
    this.starScatterDelay = -1;
    this.ripple = 0.35;
    this.settledAt = 0;
    this.starGroup.position.y = STAR_START_Y;
  }

  /* --- state queries --- */
  get baseReady() { return this.tw.base.v > 0.85; }
  get treeDone() { return this.tw.grow.to === 1 && this.tw.grow.done; }
  get starSettled() { return this.starPhase === 'settled'; }
  get lightsDone() { return this.tw.lights.to === 1 && this.tw.lights.done; }
  get scattered() { return this.tw.scatter.to === 1; }
  get lightsOn() { return this.tw.lights.to === 1; }

  /* --- triggers --- */
  startFoundation() { this.tw.base.go(1, 3.4); this.ripple = 1.6; }
  startTree() { this.tw.grow.go(1, 7.5); }
  startStar() { this.starGroup.visible = true; this.starPhase = 'forming'; this.tw.star.go(1, 3.6); }
  startLights() { this.tw.lights.go(1, 5.2); }
  scatterOut() { this.tw.scatter.go(1, 2.6); this.starScatterDelay = 0.8; }
  reform() { this.starScatterDelay = -1; this.tw.scatter.go(0, 3.4); this.tw.starScatter.go(0, 3.0); }

  reset() {
    Object.values(this.tw).forEach((t) => t.set(0));
    this.starPhase = 'idle';
    this.starScatterDelay = -1;
    this.starGroup.visible = false;
    this.starGroup.position.y = STAR_START_Y;
    this.ripple = 0.35;
    this.root.rotation.y = 0;
  }

  update(dt, t) {
    Object.values(this.tw).forEach((tw) => tw.update(dt));
    const tw = this.tw;

    if (this.starScatterDelay >= 0) {
      this.starScatterDelay -= dt;
      if (this.starScatterDelay < 0) tw.starScatter.go(1, 2.4);
    }
    this.ripple += (0.35 - this.ripple) * (1 - Math.exp(-dt * 0.6));

    const f = this.foundation.uniforms;
    f.uProgress.value = tw.base.v;
    f.uRipple.value = this.ripple;

    this.glyphs.uniforms.uProgress.value = tw.grow.v;
    this.dust.uniforms.uProgress.value = tw.grow.v;

    const L = tw.lights.v;
    this.garlands.uniforms.uProgress.value = clamp01(L / 0.6);
    this.lights.uniforms.uProgress.value = clamp01((L - 0.15) / 0.7);
    this.ornaments.uniforms.uProgress.value = clamp01((L - 0.35) / 0.65);

    const sc = tw.scatter.v;
    this.systems.forEach((s) => { s.uniforms.uScatter.value = sc; });
    this.star.uniforms.uProgress.value = tw.star.v;
    this.star.uniforms.uScatter.value = tw.starScatter.v;

    // star: swirl -> converge -> descend -> settle -> pulse
    if (this.starPhase === 'forming' && tw.star.done) { this.starPhase = 'descending'; tw.descend.go(1, 3.2); }
    if (this.starPhase === 'descending' && tw.descend.done) { this.starPhase = 'settled'; this.settledAt = t; }
    const dEase = tw.descend.v < 0.5 ? 4 * tw.descend.v ** 3 : 1 - ((-2 * tw.descend.v + 2) ** 3) / 2;
    this.starGroup.position.y = STAR_START_Y + (STAR_FINAL_Y - STAR_START_Y) * dEase;
    this.starGroup.rotation.y = Math.sin(t * 0.4) * 0.5;

    const settled = this.starPhase === 'settled' ? smooth(0, 1.5, t - this.settledAt) : 0;
    const pulse = this.starPhase === 'settled' ? 1 + 0.09 * Math.sin((t - this.settledAt) * 2.2) : 1;
    const vis = smooth(0.5, 1, tw.star.v) * (1 - tw.starScatter.v);
    this.glow.material.opacity = vis * (0.4 + 0.25 * settled);
    this.rays.material.opacity = vis * settled * 0.5;
    const gs = (2.2 + 1.0 * settled) * pulse;
    this.glow.scale.set(gs, gs, 1);
    const rs = (4.6 + 1.6 * settled) * pulse;
    this.rays.scale.set(rs, rs, 1);
    this.rays.material.rotation = t * 0.12;
    this.star.uniforms.uSizeMul.value = pulse;
  }
}
