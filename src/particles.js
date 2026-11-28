import * as THREE from 'three';

/**
 * GPU particle system.
 * Every particle carries: a start position (somewhere out in the dark), a target
 * position (its place on the tree), a scatter position (where it drifts when the
 * tree is blown apart), plus colour / size / glyph / delay / seed.
 * The vertex shader blends between them using three uniforms:
 *   uProgress  0..1  formation (particles fly start -> target, staggered by aDelay)
 *   uScatter   0..1  dispersal (target -> scatter, with a swirl)
 *   uTime            ambient shimmer and twinkle
 * so the CPU never touches individual particles after the initial upload.
 */

export const shared = {
  uTime: { value: 0 },
  uViewH: { value: 900 }, // pixels per world unit at distance 1 (set on resize)
};

export const GLYPHS = ['#', '%', '&', 'X', 'V', '*', '+', '@', 'o'];

export function makeGlyphAtlas() {
  const cell = 96;
  const n = 3;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = cell * n;
  const g = canvas.getContext('2d');
  g.clearRect(0, 0, canvas.width, canvas.height);
  g.fillStyle = '#ffffff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `700 ${Math.round(cell * 0.74)}px ui-monospace, Menlo, Consolas, "Courier New", monospace`;
  GLYPHS.forEach((ch, i) => {
    g.fillText(ch, (i % n + 0.5) * cell, (Math.floor(i / n) + 0.54) * cell);
  });
  const tex = new THREE.CanvasTexture(canvas);
  tex.flipY = false; // row 0 of the canvas is v = 0, matching gl_PointCoord (origin top-left)
  tex.colorSpace = THREE.NoColorSpace;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

const vertexShader = /* glsl */ `
  uniform float uTime;
  uniform float uViewH;
  uniform float uProgress;
  uniform float uScatter;
  uniform float uStagger;
  uniform float uTwinkle;
  uniform float uSizeMul;
  uniform float uAlpha;
  uniform float uReflect;
  uniform float uRipple;

  attribute vec3 aStart;
  attribute vec3 aScatter;
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aGlyph;
  attribute float aDelay;
  attribute float aSeed;

  varying vec3 vColor;
  varying float vAlpha;
  varying float vGlyph;

  float easeInOut(float x) { return x < 0.5 ? 4.0 * x * x * x : 1.0 - pow(-2.0 * x + 2.0, 3.0) * 0.5; }
  float easeOut3(float x) { float y = 1.0 - x; return 1.0 - y * y * y; }
  vec3 rotY(vec3 p, float a) { float c = cos(a); float s = sin(a); return vec3(c * p.x + s * p.z, p.y, -s * p.x + c * p.z); }

  void main() {
    // ---- formation ----
    float span = 0.38;
    float p = clamp((uProgress * (1.0 + span) - aDelay * uStagger) / span, 0.0, 1.0);
    float e = easeInOut(p);
    vec3 pos = mix(aStart, position, e);
    float mid = e * (1.0 - e) * 4.0;
    float ang = aSeed * 6.28318 + uTime * 0.6 + e * 5.0;
    pos += vec3(cos(ang), sin(ang * 1.3) * 0.5, sin(ang)) * mid * 1.4;
    pos += vec3(sin(uTime * 0.8 + aSeed * 40.0), cos(uTime * 0.9 + aSeed * 23.0), sin(uTime * 0.7 + aSeed * 31.0)) * 0.03 * e;

    // energy ripple radiating across the foundation
    float rr = length(pos.xz);
    pos.y += sin(rr * 3.2 - uTime * 2.4) * 0.06 * uRipple * e;

    // ---- scatter / reform ----
    float s = clamp(uScatter * 1.4 - aSeed * 0.4, 0.0, 1.0);
    float se = easeOut3(s);
    vec3 sp = rotY(aScatter, uTime * 0.05 * (aSeed - 0.5) * 2.0 * se);
    sp += vec3(sin(uTime * 0.3 + aSeed * 20.0), cos(uTime * 0.27 + aSeed * 17.0) * 0.7, cos(uTime * 0.31 + aSeed * 13.0)) * 0.9 * se;
    pos = mix(pos, sp, se);
    pos = rotY(pos, sin(s * 3.14159) * (aSeed - 0.5) * 3.0);

    float fadeRef = uReflect > 0.5 ? clamp(1.0 - pos.y / 7.5, 0.0, 1.0) : 1.0;

    vec4 mv = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mv;

    float tw = 1.0 - uTwinkle * (0.5 + 0.5 * sin(uTime * (1.2 + aSeed * 3.5) + aSeed * 60.0));
    float pop = 0.3 + 0.7 * e;
    gl_PointSize = aSize * uSizeMul * pop * uViewH / max(0.1, -mv.z);

    vAlpha = smoothstep(0.0, 0.12, p) * tw * uAlpha * fadeRef * (1.0 - 0.3 * se);
    vColor = aColor;
    vGlyph = aGlyph;
  }
`;

const fragmentShader = /* glsl */ `
  uniform sampler2D uAtlas;
  uniform float uMode; // 0 glyph, 1 soft dot, 2 bulb, 3 ornament
  varying vec3 vColor;
  varying float vAlpha;
  varying float vGlyph;

  void main() {
    vec2 pc = gl_PointCoord;
    vec3 col = vColor;
    float a = 0.0;

    if (uMode < 0.5) {
      vec2 cell = vec2(mod(vGlyph, 3.0), floor(vGlyph / 3.0));
      a = texture2D(uAtlas, (cell + pc) / 3.0).a;
      col = vColor * 1.05;
    } else if (uMode < 1.5) {
      float d = length(pc - 0.5) * 2.0;
      a = pow(max(0.0, 1.0 - d), 1.8);
    } else if (uMode < 2.5) {
      float d = length(pc - 0.5) * 2.0;
      float core = smoothstep(0.34, 0.0, d);
      float halo = pow(max(0.0, 1.0 - d), 2.2);
      a = core + halo * 0.55;
      col = mix(vColor, vec3(1.0), core * 0.6);
    } else {
      vec2 q = pc * 2.0 - 1.0;
      float r2 = dot(q, q);
      if (r2 > 1.0) discard;
      vec3 n = vec3(q.x, -q.y, sqrt(1.0 - r2));
      vec3 l = normalize(vec3(-0.4, 0.6, 0.7));
      float diff = clamp(dot(n, l), 0.0, 1.0);
      float spec = pow(clamp(dot(reflect(-l, n), vec3(0.0, 0.0, 1.0)), 0.0, 1.0), 24.0);
      float rim = pow(1.0 - n.z, 2.0);
      col = vColor * (0.25 + 0.9 * diff) + vec3(1.0) * spec * 0.9 + vColor * rim * 0.3;
      gl_FragColor = vec4(col, vAlpha);
      if (vAlpha < 0.01) discard;
      return;
    }

    if (a < 0.01 || vAlpha < 0.003) discard;
    gl_FragColor = vec4(col, a * vAlpha);
  }
`;

export function makeData(n) {
  return {
    target: new Float32Array(n * 3),
    start: new Float32Array(n * 3),
    scatter: new Float32Array(n * 3),
    color: new Float32Array(n * 3),
    size: new Float32Array(n),
    glyph: new Float32Array(n),
    delay: new Float32Array(n),
    seed: new Float32Array(n),
  };
}

/** Pick a scatter position: mostly radial from `c`, bent by a random direction. */
export function scatterFor(rng, t, c, minR, maxR) {
  let dx = t[0] - c[0];
  let dy = t[1] - c[1];
  let dz = t[2] - c[2];
  const len = Math.hypot(dx, dy, dz) || 1;
  dx /= len; dy /= len; dz /= len;
  const u = rng() * 2 - 1;
  const th = rng() * Math.PI * 2;
  const s = Math.sqrt(1 - u * u);
  dx = dx * 0.55 + s * Math.cos(th) * 0.75;
  dy = dy * 0.55 + u * 0.75;
  dz = dz * 0.55 + s * Math.sin(th) * 0.75;
  const l = Math.hypot(dx, dy, dz) || 1;
  const r = minR + (maxR - minR) * Math.pow(rng(), 0.7);
  return [c[0] + (dx / l) * r, Math.max(0.25, c[1] + (dy / l) * r * 0.85), c[2] + (dz / l) * r];
}

export class ParticleSystem {
  /**
   * opts: mode (0 glyph, 1 dot, 2 bulb, 3 ornament), atlas, twinkle, alpha,
   *       sizeMul, stagger, order, normal (normal blending), reflect, ripple
   */
  constructor(data, opts = {}) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(data.target, 3));
    geo.setAttribute('aStart', new THREE.BufferAttribute(data.start, 3));
    geo.setAttribute('aScatter', new THREE.BufferAttribute(data.scatter, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(data.color, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(data.size, 1));
    geo.setAttribute('aGlyph', new THREE.BufferAttribute(data.glyph, 1));
    geo.setAttribute('aDelay', new THREE.BufferAttribute(data.delay, 1));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(data.seed, 1));
    this.geometry = geo;
    this.count = data.size.length;

    this.uniforms = {
      uTime: shared.uTime,
      uViewH: shared.uViewH,
      uProgress: { value: 0 },
      uScatter: { value: 0 },
      uStagger: { value: opts.stagger ?? 1 },
      uTwinkle: { value: opts.twinkle ?? 0 },
      uSizeMul: { value: opts.sizeMul ?? 1 },
      uAlpha: { value: opts.alpha ?? 1 },
      uReflect: { value: 0 },
      uRipple: { value: opts.ripple ?? 0 },
      uMode: { value: opts.mode ?? 1 },
      uAtlas: { value: opts.atlas ?? null },
    };

    const blending = opts.normal ? THREE.NormalBlending : THREE.AdditiveBlending;
    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader,
      fragmentShader,
      transparent: true,
      depthWrite: false,
      blending,
    });
    this.points = new THREE.Points(geo, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = opts.order ?? 0;

    this.reflection = null;
    if (opts.reflect) {
      // shares every uniform object with the main material, so it animates for free
      const ru = { ...this.uniforms, uReflect: { value: 1 }, uAlpha: { value: (opts.alpha ?? 1) * 0.12 } };
      const rm = new THREE.ShaderMaterial({
        uniforms: ru, vertexShader, fragmentShader, transparent: true, depthWrite: false, blending,
      });
      this.reflection = new THREE.Points(geo, rm);
      this.reflection.frustumCulled = false;
      this.reflection.renderOrder = (opts.order ?? 0) - 0.5;
    }
  }
}
