'use strict';

/* =========================================================
   Backend bridge — Tauri when running as the app, localStorage
   when the page is opened in a normal browser (handy for design tweaks).
   ========================================================= */
const api = (() => {
  const tauri = window.__TAURI__ && window.__TAURI__.core;
  if (tauri) {
    const call = (cmd, args) => tauri.invoke(cmd, args);
    return {
      load: (today) => call('load', { today }),
      save: (data) => call('save', { data }),
      exportData: (today) => call('export_data', { today }),
      importData: () => call('import_data'),
      openFolder: () => call('open_data_folder'),
      setPinned: (on) => call('set_pinned', { on }),
      minimize: () => call('win_minimize'),
      close: () => call('win_close'),
    };
  }
  const KEY = 'tickblock-preview';
  const read = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };
  return {
    load: async () => ({ data: read() || { version: 1, goal: 10, sound: true, pinned: false, days: {} }, dataDir: 'browser preview', warning: null }),
    save: async (d) => { try { localStorage.setItem(KEY, JSON.stringify(d)); } catch {} },
    exportData: async () => { throw new Error('Export works in the desktop app'); },
    importData: async () => { throw new Error('Import works in the desktop app'); },
    openFolder: async () => {},
    setPinned: async () => {},
    minimize: async () => {},
    close: async () => {},
  };
})();

/* =========================================================
   Dates
   ========================================================= */
const pad = (n) => String(n).padStart(2, '0');
const keyOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dateOf = (k) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const mondayOf = (d) => addDays(d, -((d.getDay() + 6) % 7));
const DAY = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const label = (d) => `${DAY[d.getDay()]} ${d.getDate()} ${MON[d.getMonth()]}`;

/* =========================================================
   State
   ========================================================= */
let state = { version: 1, goal: 10, sound: true, pinned: false, days: {} };
let today = keyOf(new Date());
const celebrated = { goal: null, best: null };   // which day we already threw confetti for
let saveChain = Promise.resolve();

const countOf = (k) => (state.days[k] ? state.days[k].count : 0);
const goalOf = (k) => (state.days[k] && state.days[k].goal) || state.goal;
const allKeys = () => Object.keys(state.days);
const total = () => allKeys().reduce((s, k) => s + countOf(k), 0);
const bestExcept = (skip) => allKeys().reduce((m, k) => (k === skip ? m : Math.max(m, countOf(k))), 0);

function persist() {
  const snapshot = JSON.parse(JSON.stringify(state));
  saveChain = saveChain
    .then(() => api.save(snapshot))
    .catch((e) => toast(`SAVE FAILED: ${String(e).toUpperCase()}`, 'amber'));
  return saveChain;
}

function changeDay(k, delta) {
  const day = state.days[k] || (state.days[k] = { count: 0, times: [] });
  day.count = Math.max(0, day.count + delta);
  if (k === today) {
    day.goal = state.goal;
    if (delta > 0) day.times.push(new Date().toISOString());
  }
  if (day.times.length > day.count) day.times.length = day.count;
  if (day.count === 0) delete state.days[k];
  persist();
}

function streakInfo() {
  let s = 0;
  const todayMet = countOf(today) >= goalOf(today);
  if (todayMet) s = 1;
  let d = addDays(dateOf(today), -1);
  for (;;) {
    const k = keyOf(d);
    if (countOf(k) > 0 && countOf(k) >= goalOf(k)) { s++; d = addDays(d, -1); } else break;
  }
  return { streak: s, todayMet };
}

/* =========================================================
   DOM
   ========================================================= */
const $ = (id) => document.getElementById(id);
const el = {
  card: $('todayCard'), date: $('dateLabel'), bandRight: $('bandRight'),
  count: $('count'), chip: $('goalChip'), message: $('message'), blocks: $('blocks'),
  add: $('addBtn'), undo: $('undoBtn'),
  streak: $('streak'), streakStat: $('streakStat'), streakSub: $('streakSub'),
  best: $('best'), week: $('week'), total: $('total'),
  heat: $('heatmap'), avg: $('avg'),
  goalVal: $('goalVal'), soundBtn: $('soundBtn'), soundLbl: $('soundLbl'), pin: $('pinBtn'),
  pop: $('popover'), popDate: $('popDate'), popCount: $('popCount'),
  toast: $('toast'), flash: $('flash'),
};

function retrigger(node, cls) {
  node.classList.remove(cls);
  void node.offsetWidth;
  node.classList.add(cls);
}

/* =========================================================
   Copy
   ========================================================= */
const OPENERS = [
  'Fresh day, empty counter. <b>Grab the first one.</b>',
  'The first one is the hardest. <b>Go.</b>',
  'Zero is just a starting line. <b>Let\'s move.</b>',
  'One block at a time. <b>Start stacking.</b>',
];
const EARLY = ['Warmed up.', 'Nice start.', 'Rolling now.', 'Off the mark.'];
const MID = ['Momentum is real.', 'You\'re in the zone.', 'Keep the rhythm.', 'Stacking them up.'];
const LATE = ['Final stretch.', 'So close.', 'Almost there.', 'Finish it.'];
const BONUS = ['Bonus round.', 'Overachiever mode.', 'Pure profit now.', 'Unstoppable.'];

function messageFor(n, goal) {
  const day = dateOf(today).getDate();
  if (n === 0) return OPENERS[day % OPENERS.length];
  const prevBest = bestExcept(today);
  const left = goal - n;
  if (prevBest > 0 && n > prevBest) return `<b>New personal best.</b> ${n} and counting.`;
  if (left > 0) {
    const p = n / goal;
    const pool = p < 0.34 ? EARLY : p < 0.75 ? MID : LATE;
    return `${pool[n % pool.length]} <b>${left} to go.</b>`;
  }
  if (left === 0) return '<b>Goal smashed.</b> Everything from here is bonus.';
  return `${BONUS[n % BONUS.length]} <b>+${-left} over goal.</b>`;
}

/* =========================================================
   Render
   ========================================================= */
let lastBlocksOn = -1;

function render(opts = {}) {
  const n = countOf(today);
  const goal = goalOf(today);
  const done = n >= goal;
  const tDate = dateOf(today);

  el.date.textContent = `TODAY · ${label(tDate)}`;
  el.bandRight.textContent = done ? 'GOAL HIT' : `${Math.round((n / goal) * 100)}%`;
  el.card.classList.toggle('done', done);

  el.count.textContent = n;
  el.count.style.fontSize = n >= 1000 ? '64px' : n >= 100 ? '80px' : '';
  el.chip.textContent = `/ ${goal}`;
  el.message.innerHTML = messageFor(n, goal);
  el.undo.disabled = n === 0;

  // progress blocks: one per task of today's goal, up to 4 rows of 15
  const cols = Math.min(goal, 15);
  const shown = Math.min(goal, 60);
  const on = Math.min(n, shown);
  el.blocks.style.gridTemplateColumns = `repeat(${cols}, 1fr)`;
  if (el.blocks.children.length !== shown) {
    el.blocks.innerHTML = '';
    for (let i = 0; i < shown; i++) el.blocks.appendChild(document.createElement('div')).className = 'block';
    lastBlocksOn = -1;
  }
  [...el.blocks.children].forEach((b, i) => {
    b.classList.toggle('on', i < on);
    b.classList.remove('new');
  });
  if (opts.bump && on > 0 && on > lastBlocksOn && lastBlocksOn >= 0) {
    retrigger(el.blocks.children[on - 1], 'new');
  }
  lastBlocksOn = on;
  let bonus = el.blocks.nextElementSibling.classList.contains('bonus') ? el.blocks.nextElementSibling : null;
  if (n > goal) {
    if (!bonus) { bonus = document.createElement('div'); bonus.className = 'bonus'; el.blocks.after(bonus); }
    bonus.textContent = `+${n - goal} BONUS`;
  } else if (bonus) bonus.remove();

  // stats
  const { streak, todayMet } = streakInfo();
  setStat(el.streak, streak, opts.bump);
  el.streakStat.classList.toggle('alive', todayMet && streak > 0);
  el.streakStat.classList.toggle('at-risk', !todayMet && streak > 0);
  el.streakSub.textContent = !todayMet && streak > 0 ? 'AT RISK' : streak === 1 ? 'DAY' : 'DAYS';

  setStat(el.best, Math.max(bestExcept(null), 0), opts.bump);
  const mon = mondayOf(tDate);
  let week = 0;
  for (let i = 0; i < 7; i++) week += countOf(keyOf(addDays(mon, i)));
  setStat(el.week, week, opts.bump);
  setStat(el.total, total(), opts.bump);

  let last7 = 0;
  for (let i = 0; i < 7; i++) last7 += countOf(keyOf(addDays(tDate, -i)));
  el.avg.textContent = `7-DAY AVG ${(last7 / 7).toFixed(1)}`;

  renderHeatmap(tDate);

  el.goalVal.textContent = state.goal;
  el.soundBtn.classList.toggle('off', !state.sound);
  el.soundLbl.textContent = state.sound ? 'SOUND' : 'MUTED';
  el.pin.classList.toggle('on', !!state.pinned);
}

function setStat(node, value, animate) {
  const s = String(value);
  if (node.textContent !== s) {
    node.textContent = s;
    if (animate) retrigger(node, 'tick');
  }
}

const WEEKS = 18;
function renderHeatmap(tDate) {
  const start = addDays(mondayOf(tDate), -(WEEKS - 1) * 7);
  el.heat.style.gridTemplateColumns = `repeat(${WEEKS}, 1fr)`;
  if (el.heat.children.length !== WEEKS * 7) {
    el.heat.innerHTML = '';
    for (let i = 0; i < WEEKS * 7; i++) el.heat.appendChild(document.createElement('i')).className = 'cell';
  }
  [...el.heat.children].forEach((c, i) => {
    const d = addDays(start, i);
    const k = keyOf(d);
    const n = countOf(k);
    const r = n / goalOf(k);
    const lvl = n === 0 ? 0 : r < 0.5 ? 1 : r < 1 ? 2 : r < 1.5 ? 3 : 4;
    c.className = `cell l${lvl}${k === today ? ' today' : ''}${k > today ? ' future' : ''}`;
    c.dataset.key = k;
    c.title = `${label(d)} — ${n} ${n === 1 ? 'task' : 'tasks'}`;
  });
}

/* =========================================================
   Juice: particles, confetti, sound, toasts
   ========================================================= */
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const NEON = ['#6bff1f', '#3dd6f5', '#f066f0', '#ff6a1a', '#ffb800', '#ffffff'];
const pick = (a) => a[Math.floor(Math.random() * a.length)];

const fx = (() => {
  const canvas = $('fx');
  const ctx = canvas.getContext('2d');
  let parts = [];
  let running = false;
  function resize() {
    const r = window.devicePixelRatio || 1;
    canvas.width = innerWidth * r; canvas.height = innerHeight * r;
    ctx.setTransform(r, 0, 0, r, 0, 0);
  }
  addEventListener('resize', resize); resize();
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

const sfx = (() => {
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
    o.start(t); o.stop(t + dur + 0.02);
  }
  const SCALE = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
  const note = (semi) => 523.25 * Math.pow(2, semi / 12);
  return {
    add(n) {
      if (!state.sound) return;
      const semi = SCALE[(n - 1) % SCALE.length];
      tone(note(semi), 0, 0.14, 'square', 0.05);
      tone(note(semi + 12), 0.01, 0.1, 'triangle', 0.04);
    },
    undo() {
      if (!state.sound) return;
      tone(330, 0, 0.12, 'triangle', 0.06, 1.3);
    },
    goal() {
      if (!state.sound) return;
      [0, 4, 7, 12, 16].forEach((s, i) => tone(note(s), i * 0.07, 0.22, 'square', 0.05));
      tone(note(24), 0.36, 0.5, 'triangle', 0.06);
    },
    best() {
      if (!state.sound) return;
      [7, 12, 19].forEach((s, i) => tone(note(s), i * 0.06, 0.18, 'triangle', 0.06));
    },
  };
})();

const toast = (() => {
  const queue = [];
  let busy = false;
  function next() {
    if (!queue.length) { busy = false; return; }
    busy = true;
    const [msg, color] = queue.shift();
    el.toast.className = color || '';
    el.toast.textContent = msg;
    requestAnimationFrame(() => el.toast.classList.add('show'));
    setTimeout(() => { el.toast.classList.remove('show'); setTimeout(next, 280); }, 2300);
  }
  return (msg, color) => { queue.push([msg, color]); if (!busy) next(); };
})();

function floater(text, x, y) {
  if (reduceMotion) return;
  const f = document.createElement('div');
  f.className = 'floater';
  f.textContent = text;
  f.style.left = `${x}px`; f.style.top = `${y}px`;
  document.body.appendChild(f);
  setTimeout(() => f.remove(), 900);
}

const MILESTONES = [10, 25, 50, 100, 250, 500, 750, 1000, 1500, 2000, 2500, 5000, 7500, 10000];

/* =========================================================
   Actions
   ========================================================= */
function addOne() {
  const prevBest = bestExcept(today);
  const prevTotal = total();
  changeDay(today, +1);
  const n = countOf(today);
  const goal = goalOf(today);

  render({ bump: true });
  retrigger(el.count, 'bump');
  retrigger(el.add, 'press');
  setTimeout(() => el.add.classList.remove('press'), 120);

  const r = el.add.getBoundingClientRect();
  const cx = r.left + r.width * (0.3 + Math.random() * 0.4);
  fx.burst(cx, r.top + 6, 16);
  floater('+1', cx, r.top - 4);
  sfx.add(n);

  if (n === goal && celebrated.goal !== today) {
    celebrated.goal = today;
    const c = el.count.getBoundingClientRect();
    setTimeout(() => {
      fx.confetti(innerWidth / 2, c.top + c.height / 2, 180);
      retrigger(el.flash, 'go');
      sfx.goal();
      const { streak } = streakInfo();
      toast(streak > 1 ? `GOAL HIT · ${streak}-DAY STREAK` : 'DAILY GOAL HIT');
    }, 120);
  } else if (prevBest > 0 && n === prevBest + 1 && celebrated.best !== today) {
    celebrated.best = today;
    setTimeout(() => {
      fx.confetti(innerWidth / 2, el.count.getBoundingClientRect().top, 90);
      sfx.best();
      toast(`NEW PERSONAL BEST · ${n}`, 'magenta');
    }, 120);
  }
  const m = MILESTONES.find((v) => prevTotal < v && prevTotal + 1 >= v);
  if (m) toast(`${m} TASKS ALL-TIME`, 'amber');
}

function undoOne() {
  if (countOf(today) === 0) return;
  changeDay(today, -1);
  render();
  retrigger(el.count, 'drop');
  sfx.undo();
}

function setGoal(v) {
  state.goal = Math.max(1, Math.min(500, v));
  if (state.days[today]) state.days[today].goal = state.goal;
  persist();
  render();
}

/* ---------- edit past days ---------- */
let popKey = null;
function openPopover(cell) {
  popKey = cell.dataset.key;
  el.popDate.textContent = label(dateOf(popKey)) + (popKey === today ? ' · TODAY' : '');
  el.popCount.textContent = countOf(popKey);
  el.pop.classList.add('open');
  const r = cell.getBoundingClientRect();
  const pw = el.pop.offsetWidth, ph = el.pop.offsetHeight;
  const left = Math.min(Math.max(8, r.left + r.width / 2 - pw / 2), innerWidth - pw - 8);
  const top = r.top - ph - 8 < 8 ? r.bottom + 8 : r.top - ph - 8;
  el.pop.style.left = `${left}px`;
  el.pop.style.top = `${top}px`;
}
function closePopover() { el.pop.classList.remove('open'); popKey = null; }
function popChange(delta) {
  if (!popKey) return;
  changeDay(popKey, delta);
  el.popCount.textContent = countOf(popKey);
  render();
}

/* =========================================================
   Wiring
   ========================================================= */
el.add.addEventListener('click', (e) => { addOne(); e.currentTarget.blur(); });
el.undo.addEventListener('click', (e) => { undoOne(); e.currentTarget.blur(); });
$('goalMinus').addEventListener('click', () => setGoal(state.goal - 1));
$('goalPlus').addEventListener('click', () => setGoal(state.goal + 1));
el.soundBtn.addEventListener('click', () => { state.sound = !state.sound; persist(); render(); if (state.sound) sfx.add(1); });
el.pin.addEventListener('click', () => {
  state.pinned = !state.pinned; persist(); render();
  api.setPinned(state.pinned);
  toast(state.pinned ? 'PINNED ON TOP' : 'UNPINNED', 'white');
});
$('minBtn').addEventListener('click', () => api.minimize());
$('closeBtn').addEventListener('click', async () => { await saveChain; api.close(); });

$('exportBtn').addEventListener('click', async () => {
  try {
    await saveChain;
    const path = await api.exportData(today);
    if (path) toast('EXPORTED', 'white');
  } catch (e) { toast(String(e).toUpperCase(), 'amber'); }
});
$('importBtn').addEventListener('click', async () => {
  try {
    await saveChain;
    const res = await api.importData();
    if (!res) return;
    state = res.data;
    render();
    toast(`IMPORTED · ${res.added} NEW · ${res.updated} UPDATED`, 'white');
  } catch (e) { toast(String(e).toUpperCase(), 'amber'); }
});
$('folderBtn').addEventListener('click', () => api.openFolder());

el.heat.addEventListener('click', (e) => {
  const cell = e.target.closest('.cell');
  if (cell && !cell.classList.contains('future')) { e.stopPropagation(); openPopover(cell); }
});
$('popMinus').addEventListener('click', () => popChange(-1));
$('popPlus').addEventListener('click', () => popChange(+1));
document.addEventListener('click', (e) => { if (popKey && !el.pop.contains(e.target)) closePopover(); });

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { closePopover(); return; }
  if (e.repeat || e.ctrlKey && e.key !== 'z' || e.altKey || e.metaKey) return;
  if (e.key === ' ' || e.key === 'Enter' || e.key === '+' || e.key === '=') {
    e.preventDefault(); closePopover(); addOne();
  } else if (e.key === 'Backspace' || e.key === '-' || (e.ctrlKey && e.key === 'z')) {
    e.preventDefault(); closePopover(); undoOne();
  }
});

// Roll over to a new day at midnight (or when the PC wakes up).
function checkDay() {
  const k = keyOf(new Date());
  if (k !== today) { today = k; closePopover(); render(); }
}
setInterval(checkDay, 20000);
addEventListener('focus', checkDay);

/* =========================================================
   Boot
   ========================================================= */
(async function boot() {
  try {
    const res = await api.load(today);
    state = res.data;
    if (state.pinned) api.setPinned(true);
    // don't re-celebrate a goal that was already reached earlier today
    if (countOf(today) >= goalOf(today)) celebrated.goal = today;
    if (bestExcept(today) > 0 && countOf(today) > bestExcept(today)) celebrated.best = today;
    render();
    if (res.warning) toast(res.warning.toUpperCase(), 'amber');
  } catch (e) {
    render();
    toast(`COULDN'T LOAD HISTORY: ${String(e).toUpperCase()}`, 'amber');
  }
})();
