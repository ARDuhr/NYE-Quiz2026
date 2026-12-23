// Shared client code: connection, server clock, formatting, content renderers.
/* global io */

// ---- connection --------------------------------------------------------------

let clockOffset = 0; // serverTime - clientTime
export const serverNow = () => Date.now() + clockOffset;

async function syncClock(socket) {
  let best = null;
  for (let i = 0; i < 5; i++) {
    const t0 = Date.now();
    const ts = await new Promise((res) => socket.timeout(2000).emit('time', null, (err, t) => res(err ? null : t)));
    const t1 = Date.now();
    if (ts == null) continue;
    const rtt = t1 - t0;
    if (!best || rtt < best.rtt) best = { rtt, offset: ts - (t0 + rtt / 2) };
  }
  if (best) clockOffset = best.offset;
}

/**
 * Connects to the server and keeps the connection alive across sleep/wake.
 * hello(): returns the payload for the 'hello' handshake.
 */
export function connect({ hello, onHello, onState, onQuiz, onStatus }) {
  const socket = io({ reconnectionDelay: 500, reconnectionDelayMax: 3000, timeout: 5000 });
  let syncTimer;

  socket.on('connect', () => {
    socket.emit('hello', hello(), (res) => onHello?.(res));
    syncClock(socket);
    clearInterval(syncTimer);
    syncTimer = setInterval(() => syncClock(socket), 30000);
    onStatus?.(true);
  });
  socket.on('disconnect', () => onStatus?.(false));
  socket.on('connect_error', () => onStatus?.(false));
  socket.on('quiz', (q) => onQuiz?.(q));
  socket.on('state', (p) => {
    // Cheap first estimate until the ping-based sync has finished.
    if (!clockOffset) clockOffset = p.serverNow - Date.now();
    onState?.(p);
  });

  // Phones suspend sockets while asleep: reconnect as soon as we're visible again.
  const wake = () => { if (document.visibilityState === 'visible' && !socket.connected) socket.connect(); };
  document.addEventListener('visibilitychange', wake);
  window.addEventListener('pageshow', wake);
  window.addEventListener('online', wake);

  return socket;
}

export function send(socket, action) {
  return new Promise((resolve) => {
    if (!socket.connected) return resolve({ ok: false, error: 'offline' });
    socket.timeout(4000).emit('action', action, (err, res) => resolve(err ? { ok: false, error: 'timeout' } : res));
  });
}

// ---- timer -------------------------------------------------------------------

export function timeLeft(state) {
  const t = state.timer || {};
  if (state.phase === 'TIME_UP') return 0;
  if (t.endsAt) return Math.max(0, t.endsAt - serverNow());
  if (t.remainingMs != null) return t.remainingMs;
  return t.durationMs || 0;
}

export function fmtTime(ms) {
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// ---- scores ------------------------------------------------------------------

export function fmtPts(v) {
  if (v == null) return '–';
  const neg = v < 0;
  const a = Math.abs(v);
  const whole = Math.floor(a);
  const half = a - whole >= 0.5;
  const s = half ? (whole ? `${whole}½` : '½') : String(whole);
  return (neg ? '−' : '') + s;
}

/** Points for one question with sign: +2, −1, ±0. */
export function fmtDelta(v) {
  if (v == null) return '–';
  return v > 0 ? `+${fmtPts(v)}` : v < 0 ? fmtPts(v) : '±0';
}

// Sum of points per team. `upTo` (question index, with `quiz`) limits the sum to
// questions 1..upTo, so "Punktestand nach Frage 3" never includes later questions.
export function totals(state, { exclude, upTo, quiz } = {}) {
  const out = Object.fromEntries(state.teams.map((t) => [t.id, 0]));
  const allowed = upTo != null && quiz ? new Set(quiz.questions.slice(0, upTo + 1).map((q) => q.id)) : null;
  for (const [qid, byTeam] of Object.entries(state.scores || {})) {
    if (qid === exclude || (allowed && !allowed.has(qid))) continue;
    for (const [tid, v] of Object.entries(byTeam)) if (tid in out) out[tid] += v;
  }
  return out;
}

// Standard competition ranking (1, 1, 3) – ties share a rank.
export function ranking(teams, tot) {
  const sorted = teams.map((t, i) => ({ ...t, i, total: tot[t.id] || 0 }))
    .sort((a, b) => b.total - a.total || a.i - b.i);
  sorted.forEach((t) => { t.rank = 1 + sorted.filter((o) => o.total > t.total).length; });
  return sorted;
}

// ---- misc --------------------------------------------------------------------

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const PHASE_LABEL = {
  SETUP: 'Vorbereitung',
  CATEGORY_INTRO: 'Kategorie',
  QUESTION_SHOWN: 'Frage',
  COUNTDOWN_RUNNING: 'Countdown',
  TIME_UP: 'Zeit ist um',
  SCORING: 'Punkte vergeben',
  ANSWER_REVEALED: 'Lösung',
  SCOREBOARD: 'Punktestand',
  FINAL_RESULTS: 'Endstand',
};

export const pad2 = (s) => String(s).padStart(2, '0');

export function categoryOf(quiz, q) {
  const i = quiz.categories.findIndex((c) => c.id === q.category);
  return { cat: quiz.categories[i] || { title: '', subtitle: '' }, index: i, count: quiz.categories.length };
}

// Parse German numbers like "35 Mrd. CHF" or "0,7 %".
export function parseNum(s) {
  const m = String(s).replace(/\./g, '').match(/-?\d+(,\d+)?/);
  return m ? parseFloat(m[0].replace(',', '.')) : NaN;
}

export const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---- slide images --------------------------------------------------------------

// Slide exports contain the deck's own header ("07. QUIZ" + title + rule).
// We already render our own title, so we crop everything above the rule and
// trim empty white space at the bottom. Falls back to the full image.
function analyzeSlide(img) {
  try {
    const w = 320;
    const h = Math.round((img.naturalHeight / img.naturalWidth) * w);
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h).data;
    const lum = (x, y) => { const i = (y * w + x) * 4; return 0.3 * data[i] + 0.59 * data[i + 1] + 0.11 * data[i + 2]; };
    let top = 0;
    for (let y = 0; y < h * 0.4; y++) {
      let dark = 0;
      for (let x = 0; x < w; x++) if (lum(x, y) < 90) dark++;
      if (dark / w > 0.75) top = y + 2; // the rule under the slide title
    }
    let bottom = h;
    for (let y = h - 1; y > top; y--) {
      let ink = false;
      for (let x = 0; x < w; x++) if (lum(x, y) < 230) { ink = true; break; }
      if (ink) { bottom = Math.min(h, y + 6); break; }
    }
    return { top: top / h, bottom: bottom / h };
  } catch {
    return { top: 0, bottom: 1 };
  }
}

export function missingImage(src) {
  return `<div class="img-missing"><strong>Bild fehlt</strong><code>public/${esc(src)}</code><span>In Google Slides: Datei → Herunterladen → PNG</span></div>`;
}

/** Mount a (cropped) slide image that fits inside `box`. */
export async function mountSlide(box, src, { crop = true } = {}) {
  const img = new Image();
  img.alt = '';
  img.src = '/' + src.replace(/^\//, '');
  try { await img.decode(); } catch { box.innerHTML = missingImage(src); return false; }
  const { top, bottom } = crop ? analyzeSlide(img) : { top: 0, bottom: 1 };
  const frac = bottom - top;
  const W = img.naturalWidth;
  const H = img.naturalHeight * frac;
  const frame = document.createElement('div');
  frame.className = 'slide-frame';
  img.style.cssText = `position:absolute;left:0;width:100%;height:${100 / frac}%;top:${(-top / frac) * 100}%`;
  frame.append(img);
  box.replaceChildren(frame);
  const fit = () => {
    const s = Math.min(box.clientWidth / W, box.clientHeight / H);
    if (!s || s === Infinity) return;
    frame.style.width = `${W * s}px`;
    frame.style.height = `${H * s}px`;
  };
  fit();
  new ResizeObserver(fit).observe(box);
  return true;
}

// ---- text fitting -------------------------------------------------------------

/** Shrink font-size of `el` until its content fits its box. */
export function fitHeight(el, { max, min = 12, step = 2 } = {}) {
  let size = max ?? parseFloat(getComputedStyle(el).fontSize);
  el.style.fontSize = `${size}px`;
  while ((el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1) && size > min) {
    size -= step;
    el.style.fontSize = `${size}px`;
  }
  return size;
}
