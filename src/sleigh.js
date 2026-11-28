import * as THREE from 'three';
import { shared } from './particles.js';

/**
 * Santa's sleigh and three reindeer (the lead one with a glowing red nose).
 * The silhouette is painted once on a 2D canvas, then every opaque pixel on a
 * coarse grid becomes a coloured particle. A second, additive layer adds the
 * golden sparkle trail and the nose glow. The whole group then flies along a
 * gentle arc behind the tree.
 */

const W = 1180;
const H = 330;
const WORLD_W = 16;
const SC = WORLD_W / W;
const STEP = 3;

function rr(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.lineTo(x + w - r, y); g.quadraticCurveTo(x + w, y, x + w, y + r);
  g.lineTo(x + w, y + h - r); g.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  g.lineTo(x + r, y + h); g.quadraticCurveTo(x, y + h, x, y + h - r);
  g.lineTo(x, y + r); g.quadraticCurveTo(x, y, x + r, y);
  g.closePath();
}

function limb(g, pts, w, col) {
  g.strokeStyle = col; g.lineWidth = w; g.lineCap = 'round'; g.lineJoin = 'round';
  g.beginPath(); g.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
  g.stroke();
}

function ell(g, x, y, rx, ry, rot, col) {
  g.fillStyle = col; g.beginPath(); g.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2); g.fill();
}

/** One reindeer facing right, drawn around its body centre. Returns nose position in canvas px. */
function reindeer(g, cx, cy, s, phase, redNose) {
  g.save();
  g.translate(cx, cy);
  g.scale(s, s);
  const fur = '#b5733a'; const dark = '#7e4a20'; const belly = '#e1b274'; const horn = '#f0d9a8';
  const a = phase;
  // far legs (darker, behind body)
  limb(g, [[26, 14], [56 + a * 6, 38 - a * 3], [80 + a * 8, 34 - a * 4]], 11, dark);
  limb(g, [[-30, 14], [-60 - a * 6, 34 + a * 2], [-84 - a * 8, 26 + a * 3]], 11, dark);
  // body
  ell(g, 0, 0, 56, 25, 0, fur);
  ell(g, 2, 13, 42, 10, 0, belly);
  // neck and head
  g.fillStyle = fur;
  g.beginPath(); g.moveTo(34, -14); g.lineTo(60, -56); g.lineTo(88, -46); g.lineTo(60, 6); g.closePath(); g.fill();
  ell(g, 90, -56, 21, 13, 0.4, fur);
  ell(g, 108, -49, 11, 8, 0.4, belly);
  ell(g, 82, -70, 5, 11, -0.5, dark);
  // eye
  ell(g, 92, -60, 2.6, 2.6, 0, '#1c1108');
  // near legs
  limb(g, [[38, 12], [70 - a * 6, 40 + a * 3], [96 - a * 8, 32 + a * 4]], 12, fur);
  limb(g, [[-38, 12], [-70 + a * 6, 40 - a * 2], [-96 + a * 8, 30 - a * 3]], 12, fur);
  // hooves
  ell(g, 97 - a * 8, 33 + a * 4, 6, 4, 0, '#2a180a');
  ell(g, -97 + a * 8, 31 - a * 3, 6, 4, 0, '#2a180a');
  // tail
  ell(g, -58, -8, 10, 7, -0.6, '#f6ead6');
  // antlers
  g.strokeStyle = horn; g.lineCap = 'round'; g.lineJoin = 'round'; g.lineWidth = 6;
  g.beginPath(); g.moveTo(88, -66); g.quadraticCurveTo(80, -104, 96, -132); g.stroke();
  g.beginPath(); g.moveTo(85, -86); g.lineTo(66, -104); g.stroke();
  g.beginPath(); g.moveTo(90, -104); g.lineTo(112, -112); g.stroke();
  g.beginPath(); g.moveTo(94, -126); g.lineTo(80, -140); g.stroke();
  g.lineWidth = 5;
  g.beginPath(); g.moveTo(78, -66); g.quadraticCurveTo(62, -100, 70, -128); g.stroke();
  g.beginPath(); g.moveTo(70, -92); g.lineTo(52, -106); g.stroke();
  g.beginPath(); g.moveTo(68, -118); g.lineTo(86, -128); g.stroke();
  // nose
  const nx = 118; const ny = -48;
  ell(g, nx, ny, 6, 6, 0, redNose ? '#ff2d2d' : '#2a180a');
  g.restore();
  return { x: cx + nx * s, y: cy + ny * s };
}

function sleigh(g, ox, oy) {
  g.save();
  g.translate(ox, oy);
  const red = '#c4202f'; const dRed = '#8f1522'; const gold = '#e3bb50'; const white = '#f7f2e8';
  // gift sack
  ell(g, -66, -42, 30, 28, 0, '#a9743a');
  ell(g, -56, -64, 12, 8, 0.3, '#8a5a27');
  // body of sleigh
  g.fillStyle = red;
  g.beginPath();
  g.moveTo(-96, -34); g.quadraticCurveTo(-100, -4, -78, 26);
  g.lineTo(-40, 34); g.lineTo(78, 34);
  g.quadraticCurveTo(108, 20, 114, -22);
  g.lineTo(98, -22); g.quadraticCurveTo(92, -2, 70, -2);
  g.lineTo(-56, -2); g.lineTo(-62, -34);
  g.closePath(); g.fill();
  // seat back
  g.fillStyle = dRed;
  rr(g, -88, -62, 34, 52, 8); g.fill();
  // gold trim
  g.strokeStyle = gold; g.lineWidth = 6; g.lineCap = 'round';
  g.beginPath(); g.moveTo(-94, -34); g.quadraticCurveTo(-98, -2, -76, 24); g.lineTo(-40, 31); g.lineTo(76, 31); g.quadraticCurveTo(104, 18, 110, -22); g.stroke();
  // runner
  g.lineWidth = 8;
  g.beginPath(); g.moveTo(-88, 54); g.lineTo(76, 54); g.quadraticCurveTo(124, 54, 122, 14); g.stroke();
  g.lineWidth = 6;
  g.beginPath(); g.moveTo(-50, 34); g.lineTo(-50, 52); g.moveTo(40, 34); g.lineTo(40, 52); g.stroke();
  // santa
  ell(g, -16, -22, 30, 26, 0, red);
  g.strokeStyle = white; g.lineWidth = 7; g.beginPath(); g.moveTo(-40, -6); g.lineTo(8, -6); g.stroke();
  limb(g, [[-2, -28], [30, -20], [46, -30]], 13, red);
  ell(g, 48, -32, 7, 7, 0, white);
  ell(g, -6, -66, 17, 17, 0, '#f2c9a2');
  ell(g, 6, -52, 17, 14, 0, white);
  ell(g, 2, -68, 3, 3, 0, '#1c1108');
  g.fillStyle = red;
  g.beginPath(); g.moveTo(-24, -72); g.lineTo(14, -80); g.lineTo(-30, -112); g.closePath(); g.fill();
  ell(g, -8, -76, 20, 6, -0.15, white);
  ell(g, -30, -112, 7, 7, 0, white);
  g.restore();
}

function paint() {
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.clearRect(0, 0, W, H);

  const sx = 140; const sy = 210;
  // reins first so they sit behind everything
  g.strokeStyle = '#f0cf72'; g.lineWidth = 4; g.lineCap = 'round'; g.lineJoin = 'round';
  g.beginPath(); g.moveTo(sx + 112, sy - 10); g.quadraticCurveTo(sx + 220, sy + 6, 480, 196);
  g.lineTo(700, 186); g.lineTo(922, 172); g.stroke();

  sleigh(g, sx, sy);
  reindeer(g, 470, 206, 0.8, 0.0, false);
  reindeer(g, 690, 196, 0.8, 0.55, false);
  const nose = reindeer(g, 912, 182, 0.8, -0.2, true);
  return { canvas: c, ctx: g, nose };
}

const vs = /* glsl */ `
  uniform float uTime; uniform float uViewH; uniform float uAlpha;
  attribute vec3 aColor; attribute float aSize; attribute float aA; attribute float aSeed;
  varying vec3 vC; varying float vA;
  void main() {
    vec3 p = position;
    float tw = 0.8 + 0.2 * sin(uTime * (2.0 + aSeed * 4.0) + aSeed * 90.0);
    p.y += sin(uTime * 3.2 + position.x * 0.9) * 0.05;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = aSize * uViewH / max(0.1, -mv.z);
    vC = aColor; vA = aA * tw * uAlpha;
  }
`;
const fs = /* glsl */ `
  varying vec3 vC; varying float vA;
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    float a = smoothstep(1.0, 0.45, d);
    if (a * vA < 0.01) discard;
    gl_FragColor = vec4(vC, a * vA);
  }
`;

function makePoints(pos, col, size, alpha, seed, additive, order) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  geo.setAttribute('aA', new THREE.BufferAttribute(alpha, 1));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
  const uniforms = { uTime: shared.uTime, uViewH: shared.uViewH, uAlpha: { value: 1 } };
  const mat = new THREE.ShaderMaterial({
    uniforms, vertexShader: vs, fragmentShader: fs, transparent: true, depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  pts.renderOrder = order;
  return { pts, uniforms };
}

export class SantaSleigh {
  constructor(scene) {
    const { canvas, ctx, nose } = paint();
    this.canvas = canvas;
    const data = ctx.getImageData(0, 0, W, H).data;

    const P = []; const Cc = [];
    const col = new THREE.Color();
    for (let y = 0; y < H; y += STEP) {
      for (let x = 0; x < W; x += STEP) {
        const px = x + (Math.random() - 0.5) * 1.6; const py = y + (Math.random() - 0.5) * 1.6;
        const i = (Math.min(H - 1, Math.max(0, Math.round(py))) * W + Math.min(W - 1, Math.max(0, Math.round(px)))) * 4;
        if (data[i + 3] < 150) continue;
        P.push((px - W / 2) * SC, (H / 2 - py) * SC, (Math.random() - 0.5) * 0.25);
        col.setRGB(data[i] / 255, data[i + 1] / 255, data[i + 2] / 255, THREE.SRGBColorSpace);
        Cc.push(col.r, col.g, col.b);
      }
    }
    const n = P.length / 3;
    const bodySize = new Float32Array(n).fill(0.085);
    const bodyA = new Float32Array(n).fill(0.95);
    const bodySeed = new Float32Array(n).map(() => Math.random());
    this.body = makePoints(new Float32Array(P), new Float32Array(Cc), bodySize, bodyA, bodySeed, false, 9);

    // sparkle trail behind the herd + nose glow (additive)
    const tn = 900;
    const tp = new Float32Array((tn + 14) * 3); const tc = new Float32Array((tn + 14) * 3);
    const ts = new Float32Array(tn + 14); const ta = new Float32Array(tn + 14); const tsd = new Float32Array(tn + 14);
    const gold = [new THREE.Color('#ffd98a'), new THREE.Color('#fff1c4'), new THREE.Color('#ffb84d'), new THREE.Color('#9fd6ff')];
    for (let i = 0; i < tn; i++) {
      const k = Math.pow(Math.random(), 1.3);
      const x = -WORLD_W / 2 - k * 13;
      const y = (Math.random() - 0.5) * (1 + k * 3.2) - 0.2;
      tp[i * 3] = x; tp[i * 3 + 1] = y; tp[i * 3 + 2] = (Math.random() - 0.5) * 1.2;
      const c = gold[Math.floor(Math.random() * gold.length)];
      tc[i * 3] = c.r; tc[i * 3 + 1] = c.g; tc[i * 3 + 2] = c.b;
      ts[i] = 0.05 + Math.random() * 0.08; ta[i] = (1 - k) * 0.55; tsd[i] = Math.random();
    }
    const nx = (nose.x - W / 2) * SC; const ny = (H / 2 - nose.y) * SC;
    const red = new THREE.Color('#ff2a2a');
    for (let j = 0; j < 14; j++) {
      const i = tn + j; const big = j < 4;
      tp[i * 3] = nx + 0.02; tp[i * 3 + 1] = ny; tp[i * 3 + 2] = 0.1;
      tc[i * 3] = red.r; tc[i * 3 + 1] = red.g * 0.8; tc[i * 3 + 2] = red.b * 0.8;
      ts[i] = big ? 0.9 - j * 0.15 : 0.35; ta[i] = big ? 0.22 : 0.4; tsd[i] = j / 14;
    }
    this.trail = makePoints(tp, tc, ts, ta, tsd, true, 10);

    this.group = new THREE.Group();
    this.group.add(this.body.pts, this.trail.pts);
    this.group.visible = false;
    scene.add(this.group);

    this.active = false;
    this.t = 0;
    this.dur = 13;
    this.x0 = -30; this.x1 = 36;
  }

  fly() {
    if (this.active) return false;
    this.active = true; this.t = 0; this.group.visible = true;
    return true;
  }

  reset() { this.active = false; this.t = 0; this.group.visible = false; }

  update(dt) {
    if (!this.active) return;
    this.t += dt;
    const k = this.t / this.dur;
    if (k >= 1) { this.reset(); return; }
    const e = k; // constant speed across the sky
    const x = this.x0 + (this.x1 - this.x0) * e;
    const y = 8.6 + Math.sin(e * Math.PI) * 0.9 + Math.sin(e * 9) * 0.1;
    const slope = ((Math.cos(e * Math.PI) * Math.PI * 0.9) + Math.cos(e * 9) * 9 * 0.1) / (this.x1 - this.x0);
    this.group.position.set(x, y, -7);
    this.group.rotation.z = Math.atan(slope) * 0.9;
    const fade = Math.min(1, k / 0.06, (1 - k) / 0.06);
    this.body.uniforms.uAlpha.value = fade;
    this.trail.uniforms.uAlpha.value = fade;
  }
}
