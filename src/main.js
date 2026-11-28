import { createStage, CameraRig } from './scene.js';
import { ChristmasTree } from './tree.js';
import { Fireworks } from './effects.js';
import { SantaSleigh } from './sleigh.js';
import { GestureEngine, explainCameraError } from './gestures.js';
import { shared } from './particles.js';
import { ui } from './ui.js';

/* ------------------------------------------------------------------ */
/*  Stage machine                                                      */
/* ------------------------------------------------------------------ */
const S = { VOID: 0, FOUNDATION: 1, TREE: 2, STAR: 3, LIGHTS: 4 };
const STAGE_NAMES = ['The Cosmic Void', 'The Foundation', 'The Tree', 'The Star', 'The Lights'];
const FRAMING = [
  [3.0, 5.0], // void: low, looking up into the dark
  [3.4, 4.6],
  [4.6, 4.2],
  [4.8, 4.2],
  [4.8, 4.1],
];

window.__xmasLoaded = true;
const key = (k) => `<kbd>${k}</kbd>`;

let world;
try {
  world = createStage(document.getElementById('stage'));
} catch (err) {
  console.error(err);
  ui.fatal('This experience needs WebGL, which your browser could not start. Try a recent Chrome, Edge, Firefox or Safari with hardware acceleration enabled.');
  throw err;
}
const { scene, camera, composer, bloom, snow, floor } = world;
const rig = new CameraRig(camera);
const tree = new ChristmasTree(scene);
const fireworks = new Fireworks(scene);
const santa = new SantaSleigh(scene);
window.__santa = santa;
let santaTimer = 0;
let santaFirst = true;

let engine = null;
let started = false;
let paused = false;
let stage = S.VOID;
let rotVel = 0;
let zoomRef = null;
let finaleShown = false;
let finaleTimer = 0;
let lastStatusAt = 0;
let hintFlashUntil = 0;

function onResize() {
  rig.setAspect(world.resize());
}
window.addEventListener('resize', onResize);
onResize();

/* ------------------------------------------------------------------ */
/*  Hints and stage helpers                                            */
/* ------------------------------------------------------------------ */
function currentHint() {
  const cam = engine && engine.running;
  const or = (gesture, action, k) => (cam ? `${gesture} &nbsp;·&nbsp; ${key(k)}` : `Press ${key(k)} to ${action}`);
  if (tree.scattered) return cam ? `Make a fist and hold it to gather the magic &nbsp;·&nbsp; ${key('G')}` : `Press ${key('G')} to gather the magic`;
  switch (stage) {
    case S.VOID: return or('Wave your hand side to side to summon the foundation', 'summon the foundation', 'Space');
    case S.FOUNDATION: return tree.baseReady ? or('Pinch thumb and index finger to grow the tree', 'grow the tree', 'Space') : 'The foundation is forming…';
    case S.TREE: return tree.treeDone ? or('Pinch again to place the star', 'place the star', 'Space') : 'The tree is growing…';
    case S.STAR: return tree.starSettled ? or('Open your palm to light the tree', 'light the tree', 'Space') : 'The star is descending…';
    default: return tree.lightsDone ? (cam ? 'Swipe to spin · two hands to zoom · fist then open to scatter · victory for fireworks' : `${key('←')} ${key('→')} spin · ${key('↑')} ${key('↓')} zoom · ${key('S')} scatter · ${key('V')} fireworks · ${key('R')} Santa`) : 'Lighting the tree…';
  }
}

function setStage(s) {
  stage = s;
  ui.setStage(s, STAGE_NAMES[s], 5);
  rig.setFraming(...FRAMING[s]);
}

function flash(msg) { ui.toast(msg, 1800); hintFlashUntil = performance.now() + 1800; }

/* ------------------------------------------------------------------ */
/*  Gesture -> action. Returns true if the gesture was used.           */
/* ------------------------------------------------------------------ */
function onGesture(name) {
  if (!started || paused) return false;
  const scattered = tree.scattered;
  switch (name) {
    case 'wave':
      if (stage !== S.VOID) return false;
      tree.startFoundation();
      setStage(S.FOUNDATION);
      flash('Wave detected — the ring is summoned');
      return true;

    case 'pinch':
      if (scattered) return false;
      if (stage === S.FOUNDATION) {
        if (!tree.baseReady) return false;
        tree.startTree();
        setStage(S.TREE);
        flash('Pinch — the tree begins to grow');
        return true;
      }
      if (stage === S.TREE) {
        if (!tree.treeDone) { flash('The tree is still growing'); return false; }
        tree.startStar();
        setStage(S.STAR);
        flash('Second pinch — the star appears');
        return true;
      }
      return false;

    case 'openPalm':
      if (scattered || stage !== S.STAR || !tree.starSettled) return false;
      tree.startLights();
      setStage(S.LIGHTS);
      flash('Open palm — let there be light');
      return true;

    case 'fistRelease':
      if (scattered || stage < S.TREE || !tree.treeDone) return false;
      scatter();
      return true;

    case 'fistHold':
      if (!scattered) return false;
      reform();
      return true;

    case 'victory':
      if (scattered || stage < S.TREE || !tree.treeDone) return false;
      fireworks.volley(6);
      flash('Victory — fireworks!');
      return true;
    default:
      return false;
  }
}

function scatter() { tree.scatterOut(); flash('The tree dissolves into dust'); }
function reform() { tree.reform(); flash('The dust gathers back'); }

/** Space: do whatever the next step for the current stage is. */
function advance() {
  if (tree.scattered) { reform(); return; }
  if (stage === S.VOID) onGesture('wave');
  else if (stage === S.FOUNDATION || stage === S.TREE) onGesture('pinch');
  else if (stage === S.STAR) onGesture('openPalm');
  else onGesture('victory');
}

/* ------------------------------------------------------------------ */
/*  Camera frame callback                                              */
/* ------------------------------------------------------------------ */
function onFrame(info) {
  if (paused) return;
  const now = performance.now();
  if (now - lastStatusAt > 250) {
    lastStatusAt = now;
    ui.setCam('live', info.hands ? `Tracking ${info.hands} hand${info.hands > 1 ? 's' : ''}` : 'Camera live · show a hand');
    ui.setPose(info.hands ? info.pose : 'no hand');
  }

  // two-hand zoom: ratio of hand distance, damped by the rig
  if (info.twoHands && info.handDist > 0.05) {
    if (!zoomRef) zoomRef = { d0: info.handDist, z0: rig.zoomTarget };
    rig.setZoom(zoomRef.z0 * (info.handDist / zoomRef.d0));
    return;
  }
  zoomRef = null;

  // swipe: hand velocity feeds angular velocity, inertia does the rest
  const calm = info.pose !== 'pinch' && info.pose !== 'fist';
  if (info.hands === 1 && calm && Math.abs(info.swipeVel) > 0.3) {
    const target = Math.max(-4, Math.min(4, info.swipeVel * 2.2));
    rotVel += (target - rotVel) * 0.2;
  }
}

/* ------------------------------------------------------------------ */
/*  Start / restart / pause                                            */
/* ------------------------------------------------------------------ */
async function begin(withCamera) {
  if (started) return;
  started = true;
  ui.showExperience(withCamera);
  rig.startIntro();
  setStage(S.VOID);
  ui.setCam('off', 'Keyboard mode');

  if (withCamera) {
    engine = new GestureEngine(
      document.getElementById('cam'),
      document.getElementById('cam-overlay'),
      { onGesture, onFrame, onStatus: (s, t) => ui.setCam(s, t) },
    );
    try {
      await engine.start();
    } catch (err) {
      console.warn('Camera / tracking failed:', err);
      const msg = explainCameraError(err);
      if (engine) engine.stop();
      engine = null;
      ui.el.preview.classList.add('hidden');
      ui.setCam('error', 'Camera unavailable · keyboard mode');
      ui.toast(msg, 9000);
    }
  }
}

function restart() {
  tree.reset();
  fireworks.clear();
  santa.reset();
  santaTimer = 0;
  santaFirst = true;
  ui.hideFinale();
  finaleShown = false;
  finaleTimer = 0;
  rotVel = 0;
  zoomRef = null;
  rig.reset();
  rig.setFraming(...FRAMING[0]);
  setStage(S.VOID);
  if (paused) togglePause();
  ui.toast('Starting over', 1500);
}

function togglePause() {
  paused = !paused;
  ui.setPaused(paused);
}

document.getElementById('btn-begin').addEventListener('click', () => begin(true));
document.getElementById('btn-keys').addEventListener('click', () => begin(false));
document.getElementById('btn-pause').addEventListener('click', togglePause);
document.getElementById('btn-restart').addEventListener('click', restart);
document.getElementById('btn-help').addEventListener('click', () => ui.el.help.showModal());
document.getElementById('btn-cam').addEventListener('click', () => {
  const hidden = !document.body.classList.contains('cam-hidden');
  ui.setCamHidden(hidden);
  if (engine) engine.setOverlayVisible(!hidden);
});

/* ------------------------------------------------------------------ */
/*  Keyboard fallback (always on)                                      */
/* ------------------------------------------------------------------ */
window.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (ui.el.help.open) return;
  const k = e.key;
  if (!started) {
    if (k === 'Enter' || k === ' ') { e.preventDefault(); begin(false); }
    return;
  }
  switch (k) {
    case ' ': case 'Enter': e.preventDefault(); if (!e.repeat && !paused) advance(); break;
    case 's': case 'S': if (!paused) onGesture('fistRelease'); break;
    case 'g': case 'G': if (!paused) onGesture('fistHold'); break;
    case 'v': case 'V': if (!paused) onGesture('victory'); break;
    case 'r': case 'R': if (!paused && santa.fly()) flash('Ho ho ho! Santa is on his way'); break;
    case 'p': case 'P': togglePause(); break;
    case 'h': case 'H': document.getElementById('btn-cam').click(); break;
    case 'x': case 'X': restart(); break;
    case '?': case '/': ui.el.help.showModal(); break;
    case 'ArrowLeft': e.preventDefault(); rotVel -= 1.1; break;
    case 'ArrowRight': e.preventDefault(); rotVel += 1.1; break;
    case 'ArrowUp': e.preventDefault(); rig.setZoom(rig.zoomTarget * 1.07); break;
    case 'ArrowDown': e.preventDefault(); rig.setZoom(rig.zoomTarget / 1.07); break;
    default: break;
  }
});

/* ------------------------------------------------------------------ */
/*  Main loop                                                          */
/* ------------------------------------------------------------------ */
const clock = { last: performance.now(), t: 0 };
let snowDensity = 0.15;
let lastHintText = '';

function frame(nowMs) {
  requestAnimationFrame(frame);
  let dt = Math.min(0.05, (nowMs - clock.last) / 1000);
  clock.last = nowMs;
  if (paused) dt = 0;
  clock.t += dt;
  shared.uTime.value = clock.t;

  // tree rotation: gentle idle spin + swipe inertia
  const idle = tree.treeDone ? 0.14 : (stage >= S.FOUNDATION ? 0.06 : 0);
  rotVel *= Math.exp(-dt * 1.4);
  tree.root.rotation.y += (idle + rotVel) * dt;

  tree.update(dt, clock.t);
  fireworks.update(dt);
  santa.update(dt);
  rig.update(dt, clock.t);

  // atmosphere
  const snowTarget = tree.lightsOn ? 1.0 : (stage >= S.FOUNDATION ? 0.32 : 0.15);
  snowDensity += (snowTarget - snowDensity) * (1 - Math.exp(-dt * 0.5));
  snow.uniforms.uDensity.value = snowDensity;
  floor.material.uniforms.uGlow.value += ((stage >= S.FOUNDATION ? 1 : 0) - floor.material.uniforms.uGlow.value) * (1 - Math.exp(-dt * 1.2));
  world.stars.points.rotation.y += dt * 0.004;
  const settled = tree.starSettled ? 1 : 0;
  bloom.strength = 0.34 + settled * 0.03 * Math.sin(clock.t * 2.2);

  // finale: after the lights finish, reveal the message
  if (stage === S.LIGHTS && !finaleShown && tree.lightsDone) {
    finaleTimer += dt;
    if (finaleTimer > 1.0) { finaleShown = true; ui.showFinale(); }
  }

  // Santa flies by a few seconds after the finale, then every ~45 s while the tree is whole
  if (finaleShown && !tree.scattered && !paused) {
    santaTimer += dt;
    if (santaTimer > (santaFirst ? 6 : 45)) {
      santaTimer = 0; santaFirst = false;
      if (santa.fly()) flash('Ho ho ho! Santa is on his way');
    }
  }

  // contextual hint (skipped while a gesture toast is up)
  if (started && nowMs > hintFlashUntil) {
    const h = currentHint();
    if (h !== lastHintText) { lastHintText = h; ui.setHint(h); }
  }

  composer.render();
}
requestAnimationFrame(frame);

// tidy up the camera if the page is closed or navigated away
window.addEventListener('pagehide', () => { if (engine) engine.stop(); });
