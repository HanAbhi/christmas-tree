import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { shared } from './particles.js';

const FOV = 50;

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function radialTexture(stops) {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  stops.forEach(([o, col]) => gr.addColorStop(o, col));
  g.fillStyle = gr;
  g.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/* ------------------------------------------------------------------ */
/*  Starfield: a galaxy band plus a scatter of background stars        */
/* ------------------------------------------------------------------ */
function makeStarfield() {
  const rng = mulberry32(77);
  const n = 4200;
  const pos = new Float32Array(n * 3);
  const col = new Float32Array(n * 3);
  const size = new Float32Array(n);
  const phase = new Float32Array(n);
  const tints = [new THREE.Color('#cfe0ff'), new THREE.Color('#ffffff'), new THREE.Color('#ffe9c4'), new THREE.Color('#9fb8ff'), new THREE.Color('#d9b8ff')];
  const gauss = () => (rng() + rng() + rng() + rng() - 2) / 2; // roughly -1..1
  for (let i = 0; i < n; i++) {
    const r = 70 + rng() * 90;
    let x; let y; let z;
    if (i < n * 0.55) {
      // galaxy band: points hugging a great circle
      const a = rng() * Math.PI * 2;
      const thick = gauss() * 0.16;
      x = Math.cos(a); z = Math.sin(a); y = thick;
    } else {
      const u = rng() * 2 - 1; const th = rng() * Math.PI * 2; const s = Math.sqrt(1 - u * u);
      x = s * Math.cos(th); y = u; z = s * Math.sin(th);
    }
    const l = Math.hypot(x, y, z);
    pos[i * 3] = (x / l) * r; pos[i * 3 + 1] = (y / l) * r; pos[i * 3 + 2] = (z / l) * r;
    const t = tints[Math.floor(rng() * tints.length)];
    const b = 0.35 + Math.pow(rng(), 2.2) * 0.9;
    col[i * 3] = t.r * b; col[i * 3 + 1] = t.g * b; col[i * 3 + 2] = t.b * b;
    size[i] = 1.0 + Math.pow(rng(), 4) * 3.2;
    phase[i] = rng() * 100;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: shared.uTime, uPR: { value: 1 } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      uniform float uTime; uniform float uPR;
      attribute vec3 aColor; attribute float aSize; attribute float aPhase;
      varying vec3 vC; varying float vA;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        float tw = 0.7 + 0.3 * sin(uTime * (0.6 + fract(aPhase) * 1.6) + aPhase);
        gl_PointSize = aSize * uPR * tw;
        vC = aColor; vA = tw;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vC; varying float vA;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        float a = pow(max(0.0, 1.0 - d), 1.6);
        gl_FragColor = vec4(vC, a * vA);
      }`,
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  pts.rotation.set(0.35, 0, 0.5);
  pts.renderOrder = -10;
  return { points: pts, material: mat };
}

function makeNebulae() {
  const group = new THREE.Group();
  const defs = [
    { c: '#3b2a9a', o: 0.2, s: 150, p: [-60, 30, -120] },
    { c: '#0f6b8f', o: 0.16, s: 170, p: [70, -10, -130] },
    { c: '#7a2a8a', o: 0.12, s: 130, p: [10, 60, -140] },
    { c: '#0b3d66', o: 0.22, s: 220, p: [0, -30, -150] },
  ];
  defs.forEach((d) => {
    const tex = radialTexture([[0, 'rgba(255,255,255,0.9)'], [0.4, 'rgba(255,255,255,0.28)'], [1, 'rgba(255,255,255,0)']]);
    const m = new THREE.SpriteMaterial({ map: tex, color: new THREE.Color(d.c), transparent: true, opacity: d.o, depthWrite: false, blending: THREE.AdditiveBlending });
    const s = new THREE.Sprite(m);
    s.scale.set(d.s, d.s * 0.7, 1);
    s.position.set(...d.p);
    s.renderOrder = -20;
    group.add(s);
  });
  return group;
}

/* ------------------------------------------------------------------ */
/*  Drifters: snow (falling) and motes (slowly rising)                 */
/* ------------------------------------------------------------------ */
class Drifters {
  constructor({ count, box, center, speed, sway, size, color, alpha, density, seed }) {
    const rng = mulberry32(seed);
    const rand = new Float32Array(count * 4);
    const sz = new Float32Array(count);
    const rank = new Float32Array(count);
    const pos = new Float32Array(count * 3); // unused but required for draw count
    for (let i = 0; i < count; i++) {
      rand[i * 4] = rng(); rand[i * 4 + 1] = rng(); rand[i * 4 + 2] = rng(); rand[i * 4 + 3] = rng();
      sz[i] = size[0] + (size[1] - size[0]) * Math.pow(rng(), 2);
      rank[i] = rng();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aRand', new THREE.BufferAttribute(rand, 4));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sz, 1));
    geo.setAttribute('aRank', new THREE.BufferAttribute(rank, 1));
    this.uniforms = {
      uTime: shared.uTime,
      uViewH: shared.uViewH,
      uBox: { value: new THREE.Vector3(...box) },
      uCenter: { value: new THREE.Vector3(...center) },
      uSpeed: { value: new THREE.Vector2(speed[0], speed[1]) },
      uSway: { value: sway },
      uDensity: { value: density },
      uAlpha: { value: alpha },
      uColor: { value: new THREE.Color(color) },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        uniform float uTime; uniform float uViewH; uniform vec3 uBox; uniform vec3 uCenter;
        uniform vec2 uSpeed; uniform float uSway; uniform float uDensity; uniform float uAlpha;
        attribute vec4 aRand; attribute float aSize; attribute float aRank;
        varying float vA;
        void main() {
          float seed = aRand.w;
          float speed = mix(uSpeed.x, uSpeed.y, seed);
          float y = mod(aRand.y * uBox.y + uTime * speed, uBox.y);
          vec3 p = uCenter + vec3(
            (aRand.x - 0.5) * uBox.x + sin(uTime * 0.4 + seed * 30.0) * uSway,
            y,
            (aRand.z - 0.5) * uBox.z + cos(uTime * 0.33 + seed * 20.0) * uSway);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = aSize * uViewH / max(0.1, -mv.z);
          float vis = 1.0 - smoothstep(uDensity - 0.02, uDensity + 0.02, aRank);
          float fy = smoothstep(0.0, 1.5, y) * smoothstep(uBox.y, uBox.y - 2.0, y);
          vA = vis * fy * uAlpha * (0.55 + 0.45 * sin(uTime * (0.8 + seed * 2.0) + seed * 50.0));
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor; varying float vA;
        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0;
          float a = pow(max(0.0, 1.0 - d), 1.5);
          if (a * vA < 0.004) discard;
          gl_FragColor = vec4(uColor, a * vA);
        }`,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
  }
}

/* ------------------------------------------------------------------ */
/*  Floor: soft circular sheen that catches the tree's reflection      */
/* ------------------------------------------------------------------ */
function makeFloor() {
  const geo = new THREE.CircleGeometry(13, 96);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: shared.uTime, uGlow: { value: 0 } },
    vertexShader: /* glsl */ `varying vec2 vP; void main(){ vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform float uGlow; varying vec2 vP;
      void main() {
        float r = length(vP);
        float fall = smoothstep(13.0, 1.0, r);
        float sheen = 0.05 + 0.05 * sin(r * 1.7 - uTime * 0.5);
        vec3 col = mix(vec3(0.03, 0.09, 0.2), vec3(0.06, 0.2, 0.25), uGlow) * fall * (0.22 + sheen * 1.6);
        float ring = smoothstep(0.06, 0.0, abs(r - 4.4)) * 0.1 * uGlow;
        gl_FragColor = vec4(col + vec3(0.9, 0.7, 0.3) * ring, 1.0);
      }`,
  });
  const m = new THREE.Mesh(geo, mat);
  m.position.y = -0.01;
  m.renderOrder = -5;
  return m;
}

/* ------------------------------------------------------------------ */
/*  Camera rig: cinematic drift, intro push-in, damped zoom            */
/* ------------------------------------------------------------------ */
export class CameraRig {
  constructor(camera) {
    this.camera = camera;
    this.zoom = 1;
    this.zoomTarget = 1;
    this.height = 3.0;
    this.heightT = 3.0;
    this.look = 5.0;
    this.lookT = 5.0;
    this.intro = 0;
    this.introActive = false;
    this.aspect = 16 / 9;
  }
  startIntro() { this.intro = 0; this.introActive = true; }
  setFraming(h, l) { this.heightT = h; this.lookT = l; }
  setAspect(a) { this.aspect = a; }
  setZoom(z) { this.zoomTarget = Math.min(1.9, Math.max(0.6, z)); }
  reset() { this.zoomTarget = 1; this.setFraming(3.0, 5.0); }
  update(dt, t) {
    this.zoom += (this.zoomTarget - this.zoom) * (1 - Math.exp(-dt * 4));
    const k = 1 - Math.exp(-dt * 1.6);
    this.height += (this.heightT - this.height) * k;
    this.look += (this.lookT - this.look) * k;
    if (this.introActive) this.intro = Math.min(1, this.intro + dt / 5);
    const ie = 1 - Math.pow(1 - this.intro, 3);
    const fit = Math.max(14.5, 10.5 / (0.932 * this.aspect));
    const dist = fit / this.zoom + (1 - ie) * 11;
    this.camera.position.set(Math.sin(t * 0.11) * dist * 0.05, this.height + Math.sin(t * 0.08) * 0.3, dist);
    this.camera.lookAt(0, this.look, 0);
  }
}

/* ------------------------------------------------------------------ */
export function createStage(container) {
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = THREE.NoToneMapping;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#040816');

  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 500);
  camera.position.set(0, 3, 26);

  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.34, 0.5, 0.6);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  const stars = makeStarfield();
  scene.add(stars.points);
  scene.add(makeNebulae());

  const floor = makeFloor();
  scene.add(floor);

  const motes = new Drifters({
    count: 700, box: [34, 18, 26], center: [0, -1, -6], speed: [0.04, 0.22], sway: 0.8,
    size: [0.03, 0.09], color: '#9fc4ff', alpha: 0.7, density: 1, seed: 5,
  });
  scene.add(motes.points);

  const snow = new Drifters({
    count: 2800, box: [30, 17, 24], center: [0, 0, -6], speed: [-1.5, -0.55], sway: 0.7,
    size: [0.05, 0.15], color: '#e6f1ff', alpha: 0.9, density: 0.15, seed: 9,
  });
  scene.add(snow.points);

  function resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const pr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(pr);
    renderer.setSize(w, h, false);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    composer.setPixelRatio(pr);
    composer.setSize(w, h);
    bloom.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    shared.uViewH.value = (h * pr) / (2 * Math.tan((FOV * Math.PI) / 360));
    stars.material.uniforms.uPR.value = pr;
    return w / h;
  }

  return { renderer, scene, camera, composer, bloom, stars, floor, snow, motes, resize };
}
