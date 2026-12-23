// Presenter screen (laptop → TV/projector). Renders server state; never shows
// an answer before the server sends it (on reveal).
import { connect, send, serverNow, timeLeft, fmtTime, fmtPts, fmtDelta, totals, ranking, esc, pad2, categoryOf, reducedMotion, mountSlide } from './common.js';
import { questionVisual, textOnly, answerHtml } from './render.js';
import * as fx from './effects.js';
import { unlock, audioReady, chime, fanfare, tick as tickSound } from './sound.js';

const $ = (s, el = document) => el.querySelector(s);
const params = new URLSearchParams(location.search);
const stage = $('#stage');
const screens = $('#screens');

let quiz = null;
let P = null;          // latest payload { state, answer?, modsOnline, dev }
let canControl = false;
let info = null;       // { modUrl } – only for the local computer
let current = { key: null, el: null, api: null };
let qrOverlay = false;
let demoDone = false;

// ---- stage scaling -----------------------------------------------------------
function scaleStage() {
  const s = Math.min(innerWidth / 1920, innerHeight / 1080);
  stage.style.transform = `translate(-50%, -50%) scale(${s})`;
}
addEventListener('resize', scaleStage);
scaleStage();

// ---- connection --------------------------------------------------------------
const socket = connect({
  hello: () => ({ role: 'present', pin: params.get('pin') || undefined }),
  onHello: (res) => {
    canControl = !!res?.canControl;
    info = res?.info || null;
    if (params.has('demo') && canControl && !demoDone) {
      demoDone = true;
      send(socket, { type: 'demo', allScores: true });
    }
    render(true);
  },
  onQuiz: (q) => { quiz = q; render('rebuild'); },
  onState: (p) => {
    const before = P?.state;
    P = p;
    // Soft chime when the countdown reaches zero.
    if (before && before.phase === 'COUNTDOWN_RUNNING' && p.state.phase === 'TIME_UP' &&
        before.qIndex === p.state.qIndex && p.state.settings.sound) chime();
    render();
  },
  onStatus: (ok) => $('#offline').classList.toggle('hidden', ok),
});

// ---- rendering -----------------------------------------------------------------
function screenKey(s) {
  if (s.midnight) return `midnight:${s.midnight.target}`;
  switch (s.phase) {
    case 'SETUP': return 'setup';
    case 'CATEGORY_INTRO': return `cat:${s.qIndex}`;
    case 'QUESTION_SHOWN': case 'COUNTDOWN_RUNNING': case 'TIME_UP': case 'SCORING': return `q:${s.qIndex}`;
    case 'ANSWER_REVEALED': return `a:${s.qIndex}`;
    case 'SCOREBOARD': return `sb:${s.qIndex}`;
    default: return 'final';
  }
}

// mode: undefined = normal update, true = refresh current screen, 'rebuild' = new screen
function render(force = false) {
  if (!quiz || !P) return;
  const s = P.state;
  document.documentElement.dataset.theme = s.settings.theme || 'light';
  fx.setEnabled(s.settings.effects !== false && !reducedMotion());
  document.documentElement.classList.toggle('midnight-mode', !!s.midnight);
  $('#sound-hint').classList.toggle('hidden', !s.settings.sound || audioReady() || s.phase === 'SETUP');
  renderOverlay();

  const key = screenKey(s);
  if (key === current.key && force !== 'rebuild') {
    (force ? current.api?.refresh : current.api?.update)?.call(current.api, P);
    return;
  }

  fx.stopAll();
  const el = document.createElement('section');
  el.className = 'screen';
  const api = build(key, el, P);
  const old = current.el;
  screens.append(el);
  current = { key, el, api };
  api.mount?.();
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('in')));
  if (old) {
    old.classList.add('out');
    setTimeout(() => old.remove(), 260);
  }
}

function build(key, el, p) {
  const kind = key.split(':')[0];
  if (kind === 'midnight') return buildMidnight(el, p);
  if (kind === 'setup') return buildSetup(el, p);
  if (kind === 'cat') return buildCategory(el, p);
  if (kind === 'q') return buildQuestion(el, p);
  if (kind === 'a') return buildAnswer(el, p);
  if (kind === 'sb') return buildScoreboard(el, p);
  return buildFinal(el, p);
}

function header(s, labelText) {
  const q = quiz.questions[s.qIndex];
  const { cat } = categoryOf(quiz, q);
  return `<div class="head"><span class="label num">${labelText}</span><span class="cat">${esc(cat.title)}</span></div>`;
}
const qLabel = (s) => `Frage ${pad2(s.qIndex + 1)} / ${pad2(quiz.questions.length)}`;

// ---- SETUP -------------------------------------------------------------------------
function buildSetup(el, p) {
  el.classList.add('setup');
  el.innerHTML = `
    <div class="welcome">
      <div class="brand"><div class="mark" aria-hidden="true"></div><h1>${esc(quiz.title)}</h1></div>
      <p class="subtitle">${esc(quiz.subtitle)}</p>
      <div class="teams-h">Teams</div>
      <div class="team-chips"></div>
      <div class="hints">
        <button class="btn" data-act="fs" type="button">Vollbild</button>
        <button class="btn primary" data-act="sound" type="button">Ton aktivieren</button>
        <span class="keys"><kbd>F</kbd> Vollbild · <kbd>Leertaste</kbd> weiter · <kbd>←</kbd> zurück · <kbd>Q</kbd> QR-Code · <kbd>M</kbd> Mitternacht</span>
      </div>
    </div>
    <div class="qr-slot"></div>`;
  el.addEventListener('click', async (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'fs') toggleFullscreen();
    if (act === 'sound') { await unlock(); update(P); }
  });

  function update(p) {
    const s = p.state;
    const wrap = $('.team-chips', el);
    const ids = s.teams.map((t) => t.id).join();
    if (wrap.dataset.ids !== ids || wrap.dataset.sig !== JSON.stringify(s.teams)) {
      const had = new Set((wrap.dataset.ids || '').split(','));
      wrap.innerHTML = s.teams.map((t) => `<span class="team-chip" style="--c:${t.color};${had.has(t.id) ? 'animation:none' : ''}">
        <span class="dot"></span>${t.emoji ? `<span>${esc(t.emoji)}</span>` : ''}${esc(t.name)}</span>`).join('');
      wrap.dataset.ids = ids;
      wrap.dataset.sig = JSON.stringify(s.teams);
    }
    const sb = $('[data-act="sound"]', el);
    sb.classList.toggle('hidden', !s.settings.sound);
    sb.textContent = audioReady() ? 'Ton aktiv ✓' : 'Ton aktivieren';
    sb.classList.toggle('done', audioReady());
    sb.classList.toggle('primary', !audioReady());
    const slot = $('.qr-slot', el);
    const html = qrCard(p.modsOnline > 0 && !qrOverlay);
    if (slot.dataset.html !== html) { slot.innerHTML = html; slot.dataset.html = html; }
  }
  update(p);
  return { update, refresh: update };
}

function qrCard(connected) {
  if (connected) {
    return `<div class="qr-card connected"><div class="ok">📱 Moderator verbunden</div>
      <p style="margin-top:14px">QR-Code erneut zeigen: Taste <b>Q</b></p></div>`;
  }
  if (!info) {
    return `<div class="qr-card"><h3>Moderator</h3><p>Die Adresse steht im Terminal, in dem das Quiz läuft.</p></div>`;
  }
  return `<div class="qr-card"><img src="/api/qr.svg" alt="QR-Code für den Moderator">
    <h3>Mit dem iPhone scannen</h3><p>${esc(info.modUrl.replace(/\?.*/, ''))}</p></div>`;
}

function renderOverlay() {
  const o = $('#overlay');
  if (qrOverlay && info && P?.state.phase !== 'SETUP') {
    if (!o.firstChild) {
      o.innerHTML = `<div class="qr-card qr-overlay"><img src="/api/qr.svg" alt=""><h3>Moderator</h3><p>${esc(info.modUrl.replace(/\?.*/, ''))}</p></div>`;
    }
  } else o.replaceChildren();
}

// ---- CATEGORY_INTRO -----------------------------------------------------------------
function buildCategory(el, p) {
  const q = quiz.questions[p.state.qIndex];
  const { cat, index, count } = categoryOf(quiz, q);
  el.classList.add('cat');
  el.innerHTML = `
    <div class="cat-rule anim" style="--i:0"></div>
    <div class="cat-kicker anim" style="--i:1">Kategorie ${index + 1} von ${count}</div>
    <h1 class="cat-title anim" style="--i:2">${esc(cat.title)}</h1>
    <div class="cat-sub anim" style="--i:3">${esc(cat.subtitle || '')}</div>`;
  fx.motif(el, 'corner');
  return {};
}

// ---- QUESTION (shown / countdown / time up / scoring) -------------------------------
function buildQuestion(el, p) {
  const s = p.state;
  const q = quiz.questions[s.qIndex];
  const visual = questionVisual(q, { screen: true });
  const hasImage = visual.includes('slide-box');
  // "Zum Vergleich: …" goes on its own, smaller grey line.
  const [main, note] = splitComparison(q.question);
  const onlyText = textOnly(q);
  el.innerHTML = `
    ${header(s, qLabel(s))}
    <h2 class="title">${esc(q.title)}</h2>
    <div class="qbody ${hasImage ? 'has-image' : ''} ${onlyText ? 'text-only' : ''}">
      <p class="qtext">${esc(main)}</p>
      ${note ? `<p class="qnote">${esc(note)}</p>` : ''}
      ${q.printSheet ? '<div class="sticker">✍️ Antwort auf gesondertem Handout abgeben!</div>' : ''}
      <div class="qvis">${visual}</div>
    </div>
    <div class="strip"></div>`;
  const strip = $('.strip', el);
  let lastText = '';
  let lastMode = '';

  function stripMode(st) {
    if (st.phase === 'TIME_UP') return 'timeup';
    if (st.phase === 'SCORING') return 'scoring';
    if (st.phase === 'COUNTDOWN_RUNNING') return st.timer.endsAt ? 'run' : 'paused';
    return 'idle';
  }

  function tick() {
    const st = P.state;
    const mode = stripMode(st);
    if (mode !== lastMode) {
      lastMode = mode; lastText = '';
      strip.className = `strip ${mode}`;
      if (mode === 'timeup') strip.innerHTML = `<div class="msg">Zeit ist um – Antworten abgeben!</div>`;
      else if (mode === 'scoring') strip.innerHTML = `<div class="msg dots">Punkte werden vergeben</div>`;
      else strip.innerHTML = `${mode === 'paused' ? '<span class="paused">Pausiert</span>' : ''}<div class="bar"><div class="fill"></div></div><div class="clock num"></div>`;
    }
    if (mode === 'run' || mode === 'paused' || mode === 'idle') {
      const left = timeLeft(st);
      const frac = st.timer.durationMs ? Math.max(0, Math.min(1, left / st.timer.durationMs)) : 1;
      $('.fill', strip).style.transform = `scaleX(${mode === 'idle' ? 1 : frac})`;
      const text = fmtTime(left);
      if (text !== lastText) { $('.clock', strip).textContent = text; lastText = text; }
      strip.classList.toggle('final', mode !== 'idle' && left <= 10000);
    }
  }

  return {
    mount() {
      for (const box of el.querySelectorAll('.slide-box')) mountSlide(box, box.dataset.src);
      fitBody($('.qbody', el), { max: hasImage ? 56 : onlyText ? 84 : 72, min: 30, part: '.qvis' });
      tick();
    },
    update() { tick(); },
    refresh() { tick(); },
    tick,
  };
}

function splitComparison(text) {
  const i = text.search(/\bZum Vergleich\b/);
  return i > 0 ? [text.slice(0, i).trim(), text.slice(i).trim()] : [text, ''];
}

/** Shrink a body's font-size until its content fits (no scrolling, ever). */
function fitBody(body, { max, min, part }) {
  const flex = part ? $(part, body) : null;
  if (flex) flex.style.flex = 'none';
  let size = max;
  body.style.fontSize = `${size}px`;
  while (body.scrollHeight > body.clientHeight + 1 && size > min) {
    size -= 2;
    body.style.fontSize = `${size}px`;
  }
  if (flex) flex.style.flex = '';
}

function fitWidth(el, min = 60) {
  let size = parseFloat(getComputedStyle(el).fontSize);
  while (el.scrollWidth > el.clientWidth + 1 && size > min) {
    size -= 6;
    el.style.fontSize = `${size}px`;
  }
}

// ---- ANSWER_REVEALED ---------------------------------------------------------------
function buildAnswer(el, p) {
  const s = p.state;
  const q = quiz.questions[s.qIndex];
  el.innerHTML = `
    ${header(s, `${qLabel(s)} · Lösung`)}
    <h2 class="title">${esc(q.title)}</h2>
    <div class="abody">${answerHtml(q, p.answer)}</div>`;
  return {
    mount() {
      const body = $('.abody', el);
      fitBody(body, { max: 52, min: 18, part: '.answer' });
      const v = $('.avalue', el);
      if (v) fitWidth(v);
      // The slide image already contains its legend; show ours only as a fallback.
      for (const box of el.querySelectorAll('.slide-box')) {
        mountSlide(box, box.dataset.src).then((ok) => { const lg = $('.legend', el); if (lg) lg.hidden = ok; });
      }
    },
  };
}

// ---- SCOREBOARD ----------------------------------------------------------------------
function buildScoreboard(el, p) {
  const s = p.state;
  const q = quiz.questions[s.qIndex];
  el.innerHTML = `
    ${header(s, `Nach Frage ${pad2(s.qIndex + 1)} / ${pad2(quiz.questions.length)}`)}
    <h2 class="title">Punktestand</h2>
    <div class="sb-wrap"></div>`;
  const wrap = $('.sb-wrap', el);
  const rows = new Map();
  let shown = {}; // currently displayed totals per team

  function layout(teams) {
    const H = wrap.clientHeight || 740;
    const rh = Math.min(128, H / Math.max(teams.length, 1));
    return { rh, fs: Math.max(26, Math.min(50, rh * 0.42)) };
  }

  function ensureRows(st) {
    const { rh, fs } = layout(st.teams);
    wrap.style.setProperty('--rh', `${rh}px`);
    wrap.style.setProperty('--fs', `${fs}px`);
    for (const [id, row] of rows) if (!st.teams.some((t) => t.id === id)) { row.remove(); rows.delete(id); }
    for (const t of st.teams) {
      let row = rows.get(t.id);
      if (!row) {
        row = document.createElement('div');
        row.className = 'sb-row';
        row.innerHTML = `<span class="sb-rank num"></span><span class="sb-name"><i class="dot"></i><span></span></span>
          <div class="sb-track"><div class="sb-bar"></div></div><span class="sb-total num"></span><span class="sb-delta num"></span>`;
        wrap.append(row);
        rows.set(t.id, row);
      }
      row.style.setProperty('--c', t.color);
      $('.sb-name span', row).textContent = `${t.emoji ? t.emoji + '\u2002' : ''}${t.name}`;
    }
    return rh;
  }

  // Place rows by rank and set bar widths. Moving rows animate via transform (FLIP-style).
  function apply(st, tot, { deltas = null, showDelta = false } = {}) {
    const rh = ensureRows(st);
    const max = Math.max(1, ...Object.values(totals(st, upTo())));
    ranking(st.teams, tot).forEach((t, i) => {
      const row = rows.get(t.id);
      row.style.transform = `translateY(${i * rh}px)`;
      $('.sb-rank', row).textContent = `${t.rank}.`;
      $('.sb-bar', row).style.width = `${(Math.max(0, t.total) / max) * 100}%`;
      countTo($('.sb-total', row), shown[t.id] ?? t.total, t.total);
      shown[t.id] = t.total;
      if (deltas) {
        const d = $('.sb-delta', row);
        const v = deltas[t.id];
        d.textContent = fmtDelta(v);
        d.classList.toggle('zero', !v);
        d.classList.toggle('neg', v < 0);
        d.classList.toggle('show', showDelta);
      }
    });
  }

  const deltas = () => P.state.scores[q.id] || {};
  const upTo = () => ({ upTo: s.qIndex, quiz });
  let timers = [];

  return {
    mount() {
      const st = p.state;
      const after = totals(st, upTo());
      if (reducedMotion()) { apply(st, after, { deltas: deltas(), showDelta: true }); return; }
      const before = totals(st, { ...upTo(), exclude: q.id });
      shown = { ...before };
      // 1) previous standings, 2) points for this question pop in, 3) bars grow + rows reorder.
      apply(st, before, { deltas: deltas(), showDelta: false });
      timers.push(setTimeout(() => apply(P.state, before, { deltas: deltas(), showDelta: true }), 450));
      timers.push(setTimeout(() => apply(P.state, totals(P.state, upTo()), { deltas: deltas(), showDelta: true }), 1300));
    },
    update(np) {
      // Live corrections while the scoreboard is visible.
      timers.forEach(clearTimeout); timers = [];
      apply(np.state, totals(np.state, upTo()), { deltas: deltas(), showDelta: true });
    },
    refresh(np) { this.update(np); },
  };
}

function countTo(el, from, to) {
  if (from === to || reducedMotion()) { el.textContent = fmtPts(to); return; }
  const t0 = performance.now();
  const dur = 900;
  const step = (now) => {
    const k = Math.min(1, (now - t0) / dur);
    const e = 1 - Math.pow(1 - k, 3);
    const v = from + (to - from) * e;
    el.textContent = fmtPts(k < 1 ? Math.round(v) : to);
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// ---- FINAL_RESULTS ---------------------------------------------------------------------
function buildFinal(el, p) {
  function draw(st, animate) {
    const ranked = ranking(st.teams, totals(st));
    const top = ranked.slice(0, 3);
    const rest = ranked.slice(3);
    const order = [top[1], top[0], top[2]].filter(Boolean);
    el.innerHTML = `
      <div class="head"><span class="label">Endstand</span><span class="cat">${esc(quiz.title)} · ${esc(quiz.subtitle)}</span></div>
      <h2 class="title">Herzlichen Glückwunsch!</h2>
      <div class="podium">${order.map((t) => {
        const place = top.indexOf(t) + 1;
        return `<div class="pod p${place}" style="--c:${t.color}" data-place="${place}">
          <div class="pod-name">${t.emoji ? `${esc(t.emoji)} ` : ''}${esc(t.name)}</div>
          <div class="pod-pts num">${fmtPts(t.total)} Punkte</div>
          <div class="pod-block num">${t.rank}</div></div>`;
      }).join('')}</div>
      ${rest.length ? `<div class="rest">${rest.map((t, i) => `<span class="r" style="animation-delay:${animate ? 300 + i * 80 : 0}ms">${t.rank}. <b>${esc(t.name)}</b> · ${fmtPts(t.total)}</span>`).join('')}</div>` : '<div style="height:40px"></div>'}`;
    const pods = [...el.querySelectorAll('.pod')];
    if (!animate) { pods.forEach((x) => x.classList.add('show')); return; }
    const delays = { 3: 900, 2: 2200, 1: 3700 };
    pods.forEach((x) => setTimeout(() => x.classList.add('show'), delays[x.dataset.place]));
    // Confetti in the colours of the winners, once the champion is revealed.
    const colors = ranked.filter((t) => t.rank === 1).map((t) => t.color);
    setTimeout(() => { if (current.el === el) fx.celebrate({ colors }); }, 4300);
  }
  return {
    mount() { draw(p.state, !reducedMotion()); },
    update(np) { draw(np.state, false); },
  };
}

// ---- MIDNIGHT ----------------------------------------------------------------------------
// Shown on top of the quiz (which keeps its place) while state.midnight is set.
function buildMidnight(el, p) {
  const m = p.state.midnight;
  el.classList.add('midnight');
  el.innerHTML = `
    <div class="mn-before">
      <div class="mn-kicker anim" style="--i:0">${m.test ? 'Probelauf · ' : ''}Noch bis Mitternacht</div>
      <div class="anim" style="--i:1"><div class="mn-clock num"></div></div>
    </div>
    <div class="mn-after">
      <div class="mn-year num">${esc(String(m.year))}</div>
      <div class="mn-wish">Frohes neues Jahr!</div>
      <div class="mn-wish2">Es guets Neus!</div>
    </div>`;
  fx.motif(el, 'center');
  const clock = $('.mn-clock', el);
  let done = false;
  let lastText = '';
  let lastSec = null;

  function fmt(ms) {
    const sec = Math.ceil(ms / 1000);
    if (sec < 60) return String(sec);
    const h = Math.floor(sec / 3600);
    const mm = Math.floor((sec % 3600) / 60);
    const ss = sec % 60;
    return h ? `${h}:${pad2(mm)}:${pad2(ss)}` : `${mm}:${pad2(ss)}`;
  }

  function celebrate(fresh) {
    done = true;
    el.classList.add('done');
    fx.stopAll();
    fx.fireworks();
    if (fresh && P.state.settings.sound) fanfare();
  }

  function tick() {
    if (done) return;
    const left = m.target - serverNow();
    if (left <= 0) { celebrate(true); return; }
    const text = fmt(left);
    if (text !== lastText) {
      clock.textContent = text;
      lastText = text;
      el.classList.toggle('last60', left < 60000);
      el.classList.toggle('last10', left <= 10000);
      const sec = Math.ceil(left / 1000);
      if (left <= 10000 && sec !== lastSec && lastSec !== null && P.state.settings.sound) tickSound();
      lastSec = sec;
      if (left <= 10000) { clock.classList.remove('beat'); void clock.offsetWidth; clock.classList.add('beat'); }
    }
  }

  return {
    mount() {
      if (m.target - serverNow() <= 0) celebrate(false); // reload after midnight: no fanfare again
      else { fx.snow(); tick(); }
    },
    tick,
  };
}

// ---- animation loop (countdown) -----------------------------------------------------
(function loop() {
  current.api?.tick?.();
  requestAnimationFrame(loop);
})();

// ---- input -----------------------------------------------------------------------------
function act(type) {
  if (!canControl || !P) return;
  send(socket, { type, expect: { phase: P.state.phase, qIndex: P.state.qIndex } });
}

function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen?.().catch(() => {});
}

addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const k = e.key;
  if (k === 'm' || k === 'M') {
    if (canControl && P) send(socket, { type: P.state.midnight ? 'midnightOff' : 'midnightOn', test: e.shiftKey });
  } else if (P?.state.midnight && [' ', 'Enter', 'ArrowRight', 'PageDown', 'ArrowLeft', 'PageUp', 'Backspace'].includes(k)) {
    e.preventDefault(); // the quiz stays put behind the midnight screen
  } else if (k === ' ' || k === 'Enter' || k === 'ArrowRight' || k === 'PageDown') { e.preventDefault(); act('next'); }
  else if (k === 'ArrowLeft' || k === 'PageUp' || k === 'Backspace') { e.preventDefault(); act('prev'); }
  else if (k === 'f' || k === 'F') toggleFullscreen();
  else if (k === 'q' || k === 'Q') { qrOverlay = !qrOverlay; render(true); }
  if (!audioReady() && P?.state.settings.sound) unlock().then(() => render());
});

addEventListener('pointerdown', () => {
  if (!audioReady() && P?.state.settings.sound) unlock().then(() => render());
});
$('#sound-hint').addEventListener('click', async () => { await unlock(); render(); });

// Hide the mouse cursor when idle.
let idleTimer;
addEventListener('pointermove', () => {
  document.body.classList.remove('idle');
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => document.body.classList.add('idle'), 2500);
});
