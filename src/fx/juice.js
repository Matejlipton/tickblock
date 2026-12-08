// Feedback: particles, confetti, synth sounds, toasts, floating "+1".
// Everything respects prefers-reduced-motion; sounds respect the sound toggle.

export const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const NEON = ['#6bff1f', '#3dd6f5', '#f066f0', '#ff6a1a', '#ffb800', '#ffffff'];
const pick = (a) => a[Math.floor(Math.random() * a.length)];

/* ---------- particles + confetti on one full-window canvas ---------- */
export const fx = (() => {
  const canvas = /** @type {HTMLCanvasElement} */ (document.getElementById('fx'));
  const ctx = canvas.getContext('2d');
  let parts = [];
  let running = false;

  function resize() {
    const r = window.devicePixelRatio || 1;
    canvas.width = innerWidth * r;
    canvas.height = innerHeight * r;
    ctx.setTransform(r, 0, 0, r, 0, 0);
  }
  addEventListener('resize', resize);
  resize();

  function frame() {
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    parts = parts.filter((p) => p.life > 0 && p.y < innerHeight + 40);
    for (const p of parts) {
      p.vy += p.g; p.vx *= p.drag; p.vy *= p.drag;
      p.x += p.vx; p.y += p.vy; p.rot += p.vr; p.life--;
      ctx.globalAlpha = Math.min(1, p.life / 25);
      ctx.fillStyle = p.color;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
      ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
    if (parts.length) requestAnimationFrame(frame); else running = false;
  }
  const go = () => { if (!running) { running = true; requestAnimationFrame(frame); } };

  return {
    /** Small square burst, e.g. from the +1 button. */
    burst(x, y, count = 18, colors = NEON) {
      if (reduceMotion) return;
      for (let i = 0; i < count; i++) {
        const a = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.4;
        const s = 3 + Math.random() * 5;
        const sz = 3 + Math.random() * 4;
        parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, g: 0.22, drag: 0.97, w: sz, h: sz, rot: 0, vr: 0, life: 35 + Math.random() * 20, color: pick(colors) });
      }
      go();
    },
    /** Big confetti cannon. */
    confetti(x, y, count = 160) {
      if (reduceMotion) return;
      for (let i = 0; i < count; i++) {
        const a = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.1;
        const s = 6 + Math.random() * 11;
        parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, g: 0.16, drag: 0.985, w: 5 + Math.random() * 6, h: 3 + Math.random() * 5, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.35, life: 140 + Math.random() * 80, color: pick(NEON) });
      }
      go();
    },
  };
})();

/* ---------- synth sounds (WebAudio, no files) ---------- */
let soundOn = () => true;
/** Tell the sound engine where the on/off setting lives. @param {() => boolean} fn */
export function setSoundSource(fn) { soundOn = fn; }

export const sfx = (() => {
  let ctx = null;
  const ac = () => (ctx || (ctx = new (window.AudioContext || window.webkitAudioContext)()));
  function tone(freq, at, dur, type = 'square', vol = 0.06, slideFrom = 0.85) {
    const c = ac();
    const t = c.currentTime + at;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq * slideFrom, t);
    o.frequency.exponentialRampToValueAtTime(freq, t + 0.03);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(c.destination);
    o.start(t);
    o.stop(t + dur + 0.02);
  }
  const SCALE = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
  const note = (semi) => 523.25 * Math.pow(2, semi / 12);
  return {
    /** Rising note: the nth +1 of the day climbs a pentatonic scale. */
    add(n) {
      if (!soundOn()) return;
      const semi = SCALE[(Math.max(1, n) - 1) % SCALE.length];
      tone(note(semi), 0, 0.14, 'square', 0.05);
      tone(note(semi + 12), 0.01, 0.1, 'triangle', 0.04);
    },
    undo() {
      if (!soundOn()) return;
      tone(330, 0, 0.12, 'triangle', 0.06, 1.3);
    },
    /** Little "coin" on a +1 that earned money: two quick high notes. */
    coin() {
      if (!soundOn()) return;
      tone(note(23), 0.05, 0.08, 'square', 0.035, 1);
      tone(note(28), 0.11, 0.22, 'square', 0.035, 1);
    },
    /** Soft blip when switching trackers; pitch follows the tab position. */
    switch(index = 0) {
      if (!soundOn()) return;
      tone(note(SCALE[index % SCALE.length] - 5), 0, 0.07, 'triangle', 0.035, 1.1);
    },
    goal() {
      if (!soundOn()) return;
      [0, 4, 7, 12, 16].forEach((s, i) => tone(note(s), i * 0.07, 0.22, 'square', 0.05));
      tone(note(24), 0.36, 0.5, 'triangle', 0.06);
    },
    best() {
      if (!soundOn()) return;
      [7, 12, 19].forEach((s, i) => tone(note(s), i * 0.06, 0.18, 'triangle', 0.06));
    },
    /** Focus timer: start / resume = two rising blips. */
    focusStart() {
      if (!soundOn()) return;
      tone(note(0), 0, 0.09, 'square', 0.04);
      tone(note(7), 0.08, 0.16, 'square', 0.04);
    },
    /** Pause = the same two blips falling. */
    focusPause() {
      if (!soundOn()) return;
      tone(note(7), 0, 0.09, 'square', 0.035);
      tone(note(0), 0.08, 0.14, 'triangle', 0.04);
    },
    /** ◀ ▶ while paused: a tiny tick, higher for more time. @param {number} dir */
    tick(dir) {
      if (!soundOn()) return;
      tone(note(dir > 0 ? 12 : 5), 0, 0.05, 'square', 0.03, 1);
    },
    /** A tab picked up to be moved: a short rising blip. */
    lift() {
      if (!soundOn()) return;
      tone(note(0), 0, 0.08, 'triangle', 0.04, 0.7);
    },
    /** A moved tab set down in its new place: a low thud. */
    drop() {
      if (!soundOn()) return;
      tone(note(-12), 0, 0.1, 'square', 0.04, 1.2);
      tone(note(-5), 0.03, 0.08, 'triangle', 0.03, 1);
    },
    /** A tab group opening (two soft notes up) or folding (down). @param {boolean} open */
    fold(open) {
      if (!soundOn()) return;
      const [a, b] = open ? [0, 7] : [7, 0];
      tone(note(a), 0, 0.07, 'triangle', 0.035, open ? 0.8 : 1.2);
      tone(note(b), 0.06, 0.09, 'triangle', 0.035, open ? 0.8 : 1.2);
    },
    /** Session finished: a soft bell chord that rings out. */
    chime() {
      if (!soundOn()) return;
      [12, 19, 24, 28].forEach((s, i) => tone(note(s), i * 0.11, 1.1, 'sine', 0.07, 1));
      tone(note(36), 0.5, 0.9, 'triangle', 0.03, 1);
    },
    /** A finished session cleared away (the full well gives way to the heatmap). */
    flip() {
      if (!soundOn()) return;
      tone(note(-5), 0, 0.12, 'triangle', 0.05, 1.6);
      tone(note(2), 0.12, 0.1, 'triangle', 0.04, 0.7);
    },
  };
})();

/* ---------- toasts (queued, one at a time) ---------- */
// Toasts fired while the window is minimized (page hidden) are dropped, queued ones too.
// `.show` is added straight away (after a forced style flush so the slide-in still plays),
// not in a requestAnimationFrame: a hidden page runs no frames, so a late frame used to
// show the toast after its hide timer had already fired, and it stayed on screen for good.
// Clicking the shown toast hides it early and moves on to the next queued one.
export const toast = (() => {
  const node = document.getElementById('toast');
  const queue = [];
  let busy = false;
  let hideTimer = 0;
  function hide() {
    clearTimeout(hideTimer);
    hideTimer = 0;
    node.classList.remove('show');
    setTimeout(next, 280);
  }
  function next() {
    if (document.hidden) queue.length = 0;
    if (!queue.length) { busy = false; return; }
    busy = true;
    const [msg, color] = queue.shift();
    node.className = color || '';
    const text = document.createElement('span');
    text.textContent = msg.toUpperCase();
    node.replaceChildren(text);
    node.title = msg; // full text if a long one is clipped
    void node.offsetWidth; // flush styles so the transition runs from the hidden state
    node.classList.add('show');
    hideTimer = setTimeout(hide, 2300);
  }
  node.addEventListener('click', () => { if (hideTimer) hide(); });
  /** @param {string} msg @param {'magenta'|'amber'|'white'} [color] green when omitted */
  return (msg, color) => {
    if (document.hidden) return;
    queue.push([msg, color]);
    if (!busy) next();
  };
})();

/** Floating text that rises and fades, e.g. "+1" above the button. */
export function floater(text, x, y) {
  if (reduceMotion) return;
  const f = document.createElement('div');
  f.className = 'floater';
  f.textContent = text;
  f.style.left = `${x}px`;
  f.style.top = `${y}px`;
  document.body.appendChild(f);
  setTimeout(() => f.remove(), 900);
}
