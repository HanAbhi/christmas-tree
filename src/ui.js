/** Thin DOM helpers: HUD, hints, camera status, finale text, toasts. */

const $ = (id) => document.getElementById(id);
const FINALE_TEXT = 'MERRY CHRISTMAS 2026';

let toastTimer = 0;

export const ui = {
  el: {
    intro: $('intro'), hud: $('hud'), hint: $('hint'), camStatus: $('cam-status'), preview: $('preview'),
    chipNum: $('chip-num'), chipName: $('chip-name'), chipDots: $('chip-dots'),
    poseLabel: $('pose-label'), finale: $('finale'), finaleTitle: $('finale-title'),
    paused: $('paused'), toast: $('toast'), help: $('help'), fatal: $('fatal'),
    btnPause: $('btn-pause'), btnCam: $('btn-cam'),
  },

  showExperience(withCamera) {
    this.el.intro.classList.add('gone');
    this.el.hud.classList.remove('hidden');
    this.el.hint.classList.remove('hidden');
    this.el.camStatus.classList.remove('hidden');
    if (withCamera) this.el.preview.classList.remove('hidden');
  },

  showIntro() {
    this.el.intro.classList.remove('gone');
    this.el.hud.classList.add('hidden');
    this.el.hint.classList.add('hidden');
  },

  setStage(index, name, total) {
    this.el.chipNum.textContent = `${String(index + 1).padStart(2, '0')} / ${String(total).padStart(2, '0')}`;
    this.el.chipName.textContent = name;
    [...this.el.chipDots.children].forEach((d, i) => d.classList.toggle('on', i <= index));
  },

  setHint(html) {
    const h = this.el.hint;
    if (h.dataset.v === html) return;
    h.dataset.v = html;
    h.style.opacity = 0;
    setTimeout(() => { h.innerHTML = html; h.style.opacity = html ? 1 : 0; }, 280);
  },

  setCam(state, text) {
    this.el.camStatus.dataset.state = state;
    $('cam-status-text').textContent = text;
  },

  setPose(text) { if (this.el.poseLabel.textContent !== text) this.el.poseLabel.textContent = text; },

  toast(msg, ms = 3200) {
    const t = this.el.toast;
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), ms);
  },

  setPaused(p) {
    this.el.paused.classList.toggle('hidden', !p);
    this.el.btnPause.textContent = p ? 'Resume' : 'Pause';
  },

  setCamHidden(h) {
    document.body.classList.toggle('cam-hidden', h);
    this.el.btnCam.textContent = h ? 'Show camera' : 'Hide camera';
    this.el.btnCam.setAttribute('aria-pressed', String(h));
  },

  showFinale() {
    const title = this.el.finaleTitle;
    title.textContent = '';
    [...FINALE_TEXT].forEach((ch, i) => {
      const s = document.createElement('span');
      s.textContent = ch === ' ' ? ' ' : ch;
      s.style.setProperty('--i', i);
      s.setAttribute('aria-hidden', 'true');
      title.appendChild(s);
    });
    this.el.finale.classList.add('show');
  },

  hideFinale() {
    this.el.finale.classList.remove('show');
    this.el.finaleTitle.textContent = '';
  },

  fatal(msg) {
    this.el.fatal.textContent = msg;
    this.el.fatal.classList.remove('hidden');
  },
};
