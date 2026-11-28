import * as THREE from 'three';
import { shared } from './particles.js';

/**
 * Fireworks: a small pool of GPU bursts. Each burst is a rocket that rises,
 * then 160 sparks expand with drag and gravity and fade out. Positions are
 * computed entirely in the vertex shader from a single age uniform.
 */

const PER_BURST = 160;
const LIFE = 2.6;
const RISE = 0.55;

const vertexShader = /* glsl */ `
  uniform float uAge; uniform float uLife; uniform float uViewH;
  uniform vec3 uOrigin; uniform vec3 uLaunch;
  attribute vec3 aVel; attribute float aSeed;
  varying float vA;
  void main() {
    vec3 pos; float size; float a;
    if (uAge < ${RISE.toFixed(2)}) {
      float k = uAge / ${RISE.toFixed(2)};
      pos = mix(uLaunch, uOrigin, 1.0 - pow(1.0 - k, 2.0));
      size = 0.3; a = 0.9;
    } else {
      float t = uAge - ${RISE.toFixed(2)};
      float drag = 2.0;
      pos = uOrigin + aVel * (1.0 - exp(-t * drag)) / drag + vec3(0.0, -0.45 * t * t, 0.0);
      float life = clamp(t / (uLife - ${RISE.toFixed(2)}), 0.0, 1.0);
      a = (1.0 - life) * (0.75 + 0.25 * sin(t * 24.0 + aSeed * 50.0)) * 1.6;
      size = 0.26 * (1.0 - life * 0.55);
    }
    vec4 mv = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = size * uViewH / max(0.1, -mv.z);
    vA = a;
  }
`;
const fragmentShader = /* glsl */ `
  uniform vec3 uColor; varying float vA;
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    float a = pow(max(0.0, 1.0 - d), 1.7);
    gl_FragColor = vec4(uColor, a * vA);
  }
`;

export class Fireworks {
  constructor(scene) {
    const vel = new Float32Array(PER_BURST * 3);
    const seed = new Float32Array(PER_BURST);
    const pos = new Float32Array(PER_BURST * 3);
    for (let i = 0; i < PER_BURST; i++) {
      const u = Math.random() * 2 - 1; const th = Math.random() * Math.PI * 2; const s = Math.sqrt(1 - u * u);
      const sp = 2.6 + Math.random() * 2.6;
      vel[i * 3] = s * Math.cos(th) * sp; vel[i * 3 + 1] = u * sp; vel[i * 3 + 2] = s * Math.sin(th) * sp;
      seed[i] = Math.random();
    }
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.geo.setAttribute('aVel', new THREE.BufferAttribute(vel, 3));
    this.geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));

    this.bursts = [];
    for (let b = 0; b < 8; b++) {
      const uniforms = {
        uViewH: shared.uViewH,
        uAge: { value: 0 }, uLife: { value: LIFE },
        uOrigin: { value: new THREE.Vector3() }, uLaunch: { value: new THREE.Vector3() },
        uColor: { value: new THREE.Color('#ffd45e') },
      };
      const mat = new THREE.ShaderMaterial({ uniforms, vertexShader, fragmentShader, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
      const pts = new THREE.Points(this.geo, mat);
      pts.frustumCulled = false;
      pts.visible = false;
      pts.renderOrder = 8;
      scene.add(pts);
      this.bursts.push({ pts, uniforms, age: 0, active: false });
    }
    this.queue = [];
    this.palette = ['#ffd45e', '#ff5f7a', '#6fc3ff', '#7dffb0', '#ffa24d', '#d99bff'];
  }

  /** Launch `n` bursts around the tree, staggered. */
  volley(n = 5) {
    for (let i = 0; i < n; i++) this.queue.push(0.15 + i * 0.38 + Math.random() * 0.2);
  }

  _launch() {
    const b = this.bursts.find((x) => !x.active);
    if (!b) return;
    const a = Math.random() * Math.PI * 2;
    const r = 3.2 + Math.random() * 4.2;
    const x = Math.cos(a) * r;
    const z = -2.5 + Math.sin(a) * r * 0.5;
    const y = 6.5 + Math.random() * 4.5;
    b.uniforms.uOrigin.value.set(x, y, z);
    b.uniforms.uLaunch.value.set(x * 0.9, 0.4, z);
    b.uniforms.uColor.value.set(this.palette[Math.floor(Math.random() * this.palette.length)]);
    b.age = 0; b.active = true; b.pts.visible = true;
  }

  update(dt) {
    for (let i = this.queue.length - 1; i >= 0; i--) {
      this.queue[i] -= dt;
      if (this.queue[i] <= 0) { this.queue.splice(i, 1); this._launch(); }
    }
    for (const b of this.bursts) {
      if (!b.active) continue;
      b.age += dt;
      b.uniforms.uAge.value = b.age;
      if (b.age > LIFE) { b.active = false; b.pts.visible = false; }
    }
  }

  clear() {
    this.queue.length = 0;
    this.bursts.forEach((b) => { b.active = false; b.pts.visible = false; });
  }
}
