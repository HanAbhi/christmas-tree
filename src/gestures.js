import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';

/**
 * Hand tracking + gesture recognition.
 *
 * Raw landmarks are turned into poses (open, fist, pinch, victory) and a few
 * motion signals, then run through small state machines so that every action
 * needs: a confidence threshold, a sustained hold or repeated motion, a
 * cooldown, and (for pinch / palm) a release before it can fire again.
 *
 * Events are delivered through handlers.onGesture(name) -> boolean "accepted".
 * Returning false lets the engine re-arm gestures that were ignored for state
 * reasons (e.g. holding an open palm until the star has settled).
 */

const WASM_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/wasm';
const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

const TIPS = [8, 12, 16, 20];
const PIPS = [6, 10, 14, 18];

export function explainCameraError(err) {
  const name = err && err.name;
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    return 'Camera API unavailable. Open this page on localhost or https. Keyboard controls are active (press ? for keys).';
  }
  switch (name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
      return 'Camera permission was blocked. Click the camera icon in the address bar, choose Allow, then reload. Keyboard controls are active.';
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return 'No camera found. Plug one in and reload, or use the keyboard controls (press ? for keys).';
    case 'NotReadableError':
    case 'TrackStartError':
      return 'The camera is in use by another app. Close it and reload. Keyboard controls are active.';
    case 'SecurityError':
      return 'The browser refused camera access on this page. Use localhost or https. Keyboard controls are active.';
    default:
      return `Hand tracking could not start (${(err && (err.message || name)) || 'unknown error'}). Keyboard controls are active.`;
  }
}

export class GestureEngine {
  /**
   * @param {HTMLVideoElement} video
   * @param {HTMLCanvasElement} overlay  mirrored preview overlay for landmarks
   * @param {{onGesture:Function,onFrame:Function,onStatus:Function}} handlers
   */
  constructor(video, overlay, handlers) {
    this.video = video;
    this.overlay = overlay;
    this.h = handlers;
    this.landmarker = null;
    this.stream = null;
    this.running = false;
    this.lastVideoTime = -1;
    this.drawOverlay = true;
    this.resetState();
  }

  resetState() {
    this.s = {
      lost: 0,
      pinchFrames: 0, pinchRelease: 0, pinchLatched: false, lastPinch: 0,
      wave: [], lastWave: 0,
      palmSince: 0, palmLatched: false, notOpenSince: 0, lastPalm: 0,
      fistSince: 0, fistHoldFired: false, suppressRelease: false, pendingRelease: 0, lastRelease: 0,
      vicSince: 0, vicLatched: false, lastVic: 0,
      lastX: null, lastT: 0, vel: 0,
    };
  }

  async start() {
    this.h.onStatus('loading', 'Waking the camera…');
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw Object.assign(new Error('mediaDevices unavailable'), { name: 'SecurityError' });
    }
    // 1. camera (only ever requested after a user click)
    this.stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
      audio: false,
    });
    this.video.srcObject = this.stream;
    await this.video.play();
    this.overlay.width = this.video.videoWidth || 640;
    this.overlay.height = this.video.videoHeight || 480;

    // 2. model
    this.h.onStatus('loading', 'Loading hand tracking…');
    const vision = await FilesetResolver.forVisionTasks(WASM_URL);
    const make = (delegate) => HandLandmarker.createFromOptions(vision, {
      baseOptions: { modelAssetPath: MODEL_URL, delegate },
      runningMode: 'VIDEO',
      numHands: 2,
      minHandDetectionConfidence: 0.6,
      minHandPresenceConfidence: 0.6,
      minTrackingConfidence: 0.5,
    });
    try { this.landmarker = await make('GPU'); } catch (e) { this.landmarker = await make('CPU'); }

    this.running = true;
    this.h.onStatus('live', 'Camera live · show a hand');
    const loop = () => {
      if (!this.running) return;
      if (this.video.readyState >= 2 && this.video.currentTime !== this.lastVideoTime) {
        this.lastVideoTime = this.video.currentTime;
        const now = performance.now();
        let res = null;
        try { res = this.landmarker.detectForVideo(this.video, now); } catch (e) { /* skip a bad frame */ }
        if (res) this.handle(res, now);
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  stop() {
    this.running = false;
    if (this.stream) this.stream.getTracks().forEach((t) => t.stop());
    this.stream = null;
    if (this.landmarker) { try { this.landmarker.close(); } catch (e) { /* ignore */ } }
    this.landmarker = null;
    this.clearOverlay();
  }

  setOverlayVisible(v) { this.drawOverlay = v; if (!v) this.clearOverlay(); }
  clearOverlay() { const g = this.overlay.getContext('2d'); g.clearRect(0, 0, this.overlay.width, this.overlay.height); }

  /* ---------- feature extraction ---------- */

  analyze(lm, ar) {
    const P = (i) => ({ x: (1 - lm[i].x) * ar, y: lm[i].y });
    const d = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    const w = P(0);
    const palm = d(w, P(9)) || 1e-3;
    const ratio = TIPS.map((t, i) => d(w, P(t)) / (d(w, P(PIPS[i])) || 1e-3));
    const extended = ratio.map((r) => r > 1.12);
    const curled = ratio.map((r) => r < 1.02);
    const nExt = extended.filter(Boolean).length;
    const thumbOut = d(P(4), P(17)) / (d(P(3), P(17)) || 1e-3) > 1.05;
    const pinch = d(P(4), P(8)) / palm;
    const indexReach = d(w, P(8)) / palm;
    const fist = curled.every(Boolean) && indexReach < 0.95;
    const open = nExt === 4 && thumbOut;
    const victory = extended[0] && extended[1] && curled[2] && curled[3] && d(P(8), P(12)) / palm > 0.45;
    return {
      nExt, open, fist, victory, pinch, indexReach,
      cx: 1 - lm[9].x, cy: lm[9].y,
      center: P(9),
    };
  }

  /* ---------- per-frame handling ---------- */

  handle(res, now) {
    const ar = (this.video.videoWidth || 640) / (this.video.videoHeight || 480);
    const hands = [];
    (res.landmarks || []).forEach((lm, i) => {
      const score = res.handedness && res.handedness[i] && res.handedness[i][0] ? res.handedness[i][0].score : 1;
      if (score >= 0.6) hands.push({ lm, f: this.analyze(lm, ar) });
    });
    this.draw(res.landmarks || []);
    const s = this.s;
    let pose = '';
    let swipeVel = 0;
    let twoHands = false;
    let handDist = 0;

    if (hands.length === 0) {
      s.lost++;
      if (s.lost > 6) this.softReset();
      s.vel *= 0.8;
    } else if (hands.length >= 2) {
      s.lost = 0;
      twoHands = true;
      const a = hands[0].f.center; const b = hands[1].f.center;
      handDist = Math.hypot(a.x - b.x, a.y - b.y);
      this.softReset();
      pose = 'two hands';
    } else {
      s.lost = 0;
      const f = hands[0].f;
      pose = this.single(f, now);
      swipeVel = s.vel;
    }
    this.h.onFrame({ hands: hands.length, pose, swipeVel, twoHands, handDist });
  }

  softReset() {
    const s = this.s;
    s.pinchFrames = 0; s.pinchRelease = 0; s.pinchLatched = false;
    s.wave.length = 0;
    s.palmSince = 0; s.palmLatched = false; s.notOpenSince = 0;
    s.fistSince = 0; s.fistHoldFired = false; s.suppressRelease = false; s.pendingRelease = 0;
    s.vicSince = 0; s.vicLatched = false;
    s.lastX = null;
  }

  single(f, now) {
    const s = this.s;

    // ---- horizontal velocity (frame widths / second, mirrored: right = +) ----
    if (s.lastX !== null && now > s.lastT) {
      const inst = (f.cx - s.lastX) / ((now - s.lastT) / 1000);
      s.vel = s.vel * 0.7 + inst * 0.3;
    }
    s.lastX = f.cx; s.lastT = now;

    // ---- pinch: confident, sustained, must release before re-firing ----
    const pinching = s.pinchLatched ? f.pinch < 0.5 : (f.pinch < 0.32 && f.indexReach > 0.8 && !f.fist);
    if (pinching) {
      s.pinchRelease = 0;
      s.pinchFrames++;
      if (!s.pinchLatched && s.pinchFrames >= 5) {
        s.pinchLatched = true; // latch even if in cooldown: a held pinch never repeats
        if (now - s.lastPinch > 900) { s.lastPinch = now; this.h.onGesture('pinch'); }
      }
    } else {
      s.pinchFrames = 0;
      if (s.pinchLatched && ++s.pinchRelease >= 4) s.pinchLatched = false;
    }

    // ---- wave: open hand, >=3 direction reversals in 1.5 s, mostly horizontal ----
    if (f.nExt >= 3) {
      s.wave.push({ t: now, x: f.cx, y: f.cy });
      while (s.wave.length && now - s.wave[0].t > 1500) s.wave.shift();
      if (now - s.lastWave > 1800 && s.wave.length > 8 && this.isWave(s.wave)) {
        s.lastWave = now;
        s.wave.length = 0;
        if (!this.h.onGesture('wave')) s.lastWave = now - 1200; // re-arm quickly if ignored
      }
    } else {
      s.wave.length = 0;
    }

    // ---- open palm: all fingers out, hand still for 450 ms ----
    if (f.open) {
      s.notOpenSince = 0;
      if (Math.abs(s.vel) < 0.45) {
        if (!s.palmSince) s.palmSince = now;
        if (!s.palmLatched && now - s.palmSince > 450 && now - s.lastPalm > 1500 && now - s.lastRelease > 1200) {
          s.palmLatched = true;
          s.lastPalm = now;
          if (!this.h.onGesture('openPalm')) { s.palmLatched = false; s.lastPalm = now - 1000; }
        }
      } else {
        s.palmSince = 0;
      }
    } else {
      s.palmSince = 0;
      if (!s.notOpenSince) s.notOpenSince = now;
      if (now - s.notOpenSince > 300) s.palmLatched = false;
    }

    // ---- fist: hold = gather, fist -> open = scatter ----
    if (f.fist) {
      if (!s.fistSince) s.fistSince = now;
      s.pendingRelease = 0;
      if (!s.fistHoldFired && now - s.fistSince > 600) {
        s.fistHoldFired = true;
        if (this.h.onGesture('fistHold')) s.suppressRelease = true;
      }
    } else if (s.fistSince) {
      if (now - s.fistSince > 350) s.pendingRelease = now;
      s.fistSince = 0;
      s.fistHoldFired = false;
    }
    if (s.pendingRelease) {
      if (f.nExt >= 3) {
        const suppressed = s.suppressRelease;
        s.pendingRelease = 0;
        s.suppressRelease = false;
        if (!suppressed && now - s.lastRelease > 1500) {
          s.lastRelease = now;
          this.h.onGesture('fistRelease');
        }
      } else if (now - s.pendingRelease > 600) {
        s.pendingRelease = 0;
        s.suppressRelease = false;
      }
    }

    // ---- victory: held 350 ms, 3 s cooldown ----
    if (f.victory) {
      if (!s.vicSince) s.vicSince = now;
      if (!s.vicLatched && now - s.vicSince > 350 && now - s.lastVic > 3000) {
        s.vicLatched = true; s.lastVic = now;
        this.h.onGesture('victory');
      }
    } else { s.vicSince = 0; s.vicLatched = false; }

    if (f.victory) return 'victory';
    if (s.pinchLatched || pinching) return 'pinch';
    if (f.fist) return 'fist';
    if (f.open) return 'open palm';
    return 'hand';
  }

  isWave(samples) {
    const thr = 0.05;
    let dir = 0; let ext = samples[0].x; let rev = 0; let path = 0;
    let minX = 1; let maxX = 0; let minY = 1; let maxY = 0;
    for (let i = 0; i < samples.length; i++) {
      const x = samples[i].x; const y = samples[i].y;
      if (i) path += Math.abs(x - samples[i - 1].x);
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      if (dir === 0) {
        if (x - ext > thr) { dir = 1; ext = x; } else if (ext - x > thr) { dir = -1; ext = x; }
      } else if (dir === 1) {
        if (x > ext) ext = x; else if (ext - x > thr) { rev++; dir = -1; ext = x; }
      } else if (x < ext) ext = x; else if (x - ext > thr) { rev++; dir = 1; ext = x; }
    }
    return rev >= 3 && path > 0.3 && (maxY - minY) < 0.6 * (maxX - minX);
  }

  /* ---------- preview overlay ---------- */

  draw(all) {
    if (!this.drawOverlay) return;
    const c = this.overlay;
    const g = c.getContext('2d');
    g.clearRect(0, 0, c.width, c.height);
    const conns = (HandLandmarker.HAND_CONNECTIONS || []);
    g.lineWidth = 2;
    all.forEach((lm) => {
      g.strokeStyle = 'rgba(61,255,154,0.75)';
      conns.forEach((cn) => {
        const a = lm[cn.start]; const b = lm[cn.end];
        g.beginPath(); g.moveTo(a.x * c.width, a.y * c.height); g.lineTo(b.x * c.width, b.y * c.height); g.stroke();
      });
      g.fillStyle = '#f2c66d';
      lm.forEach((p) => { g.beginPath(); g.arc(p.x * c.width, p.y * c.height, 3, 0, Math.PI * 2); g.fill(); });
    });
  }
}
