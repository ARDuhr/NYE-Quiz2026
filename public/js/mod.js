// Moderator view (iPhone). Sends actions; the server owns the state.
import { connect, send, serverNow, timeLeft, fmtTime, fmtPts, totals, ranking, esc, pad2, PHASE_LABEL, categoryOf } from './common.js';
import { answerSummary } from './render.js';

const $ = (s, el = document) => el.querySelector(s);
const TEAM_COLORS = ['#3E6FA8', '#C98A2E', '#4E8B66', '#8A5BA0', '#C0596A', '#2F8F95', '#7C6A4E', '#5A6890', '#9A9A2E', '#D0764A'];
const PIN_KEY = 'nyeq-pin';

// ---- PIN handling: ?pin=1234 in the QR code, remembered on the phone ------------
const params = new URLSearchParams(location.search);
if (params.get('pin')) {
  localStorage.setItem(PIN_KEY, params.get('pin'));
  params.delete('pin');
  history.replaceState(null, '', location.pathname + (params.toString() ? `?${params}` : ''));
}
let pin = localStorage.getItem(PIN_KEY) || '';

let quiz = null;
let P = null;
let authed = false;
let online = false;
let sheet = null;        // null | 'menu' | 'teams' | { correct: qIndex }
let confirmReset = false;

const socket = connect({
  hello: () => ({ role: 'mod', pin }),
  onHello: (res) => {
    authed = !!res?.ok;
    $('#pin-screen').classList.toggle('hidden', authed);
    if (!authed && pin) $('#pin-err').classList.remove('hidden');
    if (authed && res.pin) { pin = res.pin; localStorage.setItem(PIN_KEY, pin); }
    keepAwake();
    render();
  },
  onQuiz: (q) => { quiz = q; render(); },
  onState: (p) => {
    P = p;
    if (params.has('demo') && p.dev && !sessionStorage.getItem('nyeq-demo')) {
      sessionStorage.setItem('nyeq-demo', '1');
      act({ type: 'demo', allScores: true });
    }
    render();
  },
  onStatus: (ok) => { online = ok; renderChrome(); },
});

function act(action) {
  return send(socket, action).then((res) => {
    if (!res?.ok && res?.error && res.error !== 'stale') console.warn('Aktion abgelehnt:', action, res);
    return res;
  });
}
// Step actions carry what we saw, so a double tap or a replay after reconnect can't skip ahead.
const step = (type) => act({ type, expect: { phase: P.state.phase, qIndex: P.state.qIndex } });

// ---- rendering ---------------------------------------------------------------------
const PRIMARY = {
  SETUP: 'Quiz starten',
  CATEGORY_INTRO: 'Frage zeigen',
  QUESTION_SHOWN: 'Countdown starten',
  COUNTDOWN_RUNNING: 'Zeit beenden',
  TIME_UP: 'Punkte vergeben',
  SCORING: 'Lösung zeigen',
  ANSWER_REVEALED: 'Punktestand zeigen',
  SCOREBOARD: 'Nächste Frage',
  FINAL_RESULTS: 'Quiz beendet 🎉',
};

function editing(container) {
  const a = document.activeElement;
  return a && container.contains(a) && a.matches('input, textarea');
}

function render() {
  renderChrome();
  if (!quiz || !P || !authed) return;
  const main = $('#main');
  if (!editing(main)) main.innerHTML = mainHtml();
  renderSheet();
}

function renderChrome() {
  $('#offline').classList.toggle('hidden', online);
  $('#st-conn').classList.toggle('off', !online);
  if (!quiz || !P) return;
  const s = P.state;
  const q = quiz.questions[s.qIndex];
  const n = quiz.questions.length;
  $('#st-q').textContent = s.phase === 'SETUP' ? quiz.title : s.phase === 'FINAL_RESULTS' ? 'Ende' : `Frage ${pad2(s.qIndex + 1)} / ${pad2(n)}`;
  const ph = $('#st-phase');
  ph.textContent = PHASE_LABEL[s.phase] + (s.phase === 'COUNTDOWN_RUNNING' && !s.timer.endsAt ? ' (Pause)' : '');
  ph.classList.toggle('live', s.phase === 'COUNTDOWN_RUNNING' || s.phase === 'TIME_UP');
  $('#st-title').textContent = s.phase === 'SETUP' ? quiz.subtitle : s.phase === 'FINAL_RESULTS' ? 'Endstand' : q.title;
  $('#st-timer').classList.toggle('hidden', !!s.midnight || !['QUESTION_SHOWN', 'COUNTDOWN_RUNNING', 'TIME_UP'].includes(s.phase));

  const prim = $('#btn-primary');
  let label = PRIMARY[s.phase];
  if (s.phase === 'SCOREBOARD' && s.qIndex >= n - 1) label = 'Endstand zeigen';
  if (s.phase === 'SCOREBOARD' && s.qIndex < n - 1) {
    const nq = quiz.questions[s.qIndex + 1];
    label = nq.category !== q.category ? 'Nächste Kategorie' : `Weiter zu Frage ${pad2(s.qIndex + 2)}`;
  }
  prim.textContent = label;
  prim.disabled = !online || s.phase === 'FINAL_RESULTS';
  prim.classList.toggle('calm', s.phase === 'COUNTDOWN_RUNNING');
  $('#btn-prev').disabled = !online || s.phase === 'SETUP';
  if (s.midnight) {
    ph.textContent = 'Mitternacht';
    ph.classList.add('live');
    $('#st-title').textContent = s.midnight.test ? 'Probelauf Mitternacht' : 'Countdown bis Mitternacht';
    prim.textContent = 'Zurück zum Quiz';
    prim.disabled = !online;
    prim.classList.remove('calm');
    $('#btn-prev').disabled = true;
  }
}

// ---- midnight --------------------------------------------------------------------------
function msToMidnight() {
  const next = new Date(serverNow()); next.setHours(24, 0, 0, 0);
  return next.getTime() - serverNow();
}
const midnightSoon = () => msToMidnight() <= 15 * 60 * 1000;
function fmtLong(ms) {
  const sec = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return h ? `${h}:${pad2(m)}:${pad2(sec % 60)}` : `${m}:${pad2(sec % 60)}`;
}
function midnightLeftText(m) {
  const left = m.target - serverNow();
  return left > 0 ? fmtLong(left) : `${m.year} 🎆`;
}
function midnightHtml(s) {
  const m = s.midnight;
  const where = s.phase === 'SETUP' ? 'in der Vorbereitung' : s.phase === 'FINAL_RESULTS' ? 'beim Endstand' : `bei Frage ${pad2(s.qIndex + 1)}`;
  return `<div class="card midnight-card"><h3>${m.test ? 'Probelauf (15 s)' : 'Countdown bis Mitternacht'}</h3>
      <div class="timer-big num" data-mn>${midnightLeftText(m)}</div>
      <div class="muted" style="text-align:center">Die Präsentation zeigt den Countdown, um Mitternacht gibt es Feuerwerk.</div></div>
    <div class="card"><div class="muted">Das Quiz bleibt ${where} stehen. „Zurück zum Quiz“ macht dort weiter.</div></div>`;
}
function midnightCardMenu(s) {
  return `<div class="card"><h3>Mitternacht</h3>
    ${s.midnight
      ? `<button class="btn" style="width:100%" data-act="midnightOff">Zurück zum Quiz</button>`
      : `<div class="stack"><button class="btn solid" data-act="midnightOn">Countdown bis Mitternacht zeigen</button>
         <button class="btn" data-act="midnightOn" data-test="1">Probelauf: 15 Sekunden bis „Mitternacht“</button></div>`}
    <div class="muted" style="font-size:14px;margin-top:8px">Am Laptop auch mit Taste <b>M</b>. Das Quiz bleibt stehen und geht danach weiter.</div></div>`;
}

function mainHtml() {
  const s = P.state;
  if (s.midnight) return midnightHtml(s);
  const soon = midnightSoon()
    ? `<div class="card midnight-card"><h3>Bald Mitternacht</h3><div class="row" style="align-items:center">
        <div class="num" style="font-size:28px;font-weight:700;flex:1" data-mn-soon>${fmtLong(msToMidnight())}</div>
        <button class="btn solid" data-act="midnightOn">Countdown zeigen</button></div></div>`
    : '';
  return soon + phaseHtml(s);
}

function phaseHtml(s) {
  const q = quiz.questions[s.qIndex];
  switch (s.phase) {
    case 'SETUP':
      return setupHtml() + `<div class="card"><h3>Am Laptop</h3><div class="muted">„Ton aktivieren“ anklicken und mit <b>F</b> in den Vollbildmodus. Leertaste = weiter, ← = zurück.</div></div>
        ${wakeLockSupported() ? '' : `<div class="card"><h3>Display bleibt an?</h3><div class="muted">Safari erlaubt das automatische Wachhalten nur über HTTPS. Stelle deshalb vor dem Quiz ein: <b>Einstellungen → Anzeige &amp; Helligkeit → Automatische Sperre → Nie</b>. Falls das Handy doch schläft: entsperren, die Seite verbindet sich von selbst neu.</div></div>`}`;
    case 'CATEGORY_INTRO': {
      const { cat, index, count } = categoryOf(quiz, q);
      return `<div class="card"><h3>Kategorie ${index + 1} von ${count}</h3><p class="big-msg">${esc(cat.title)}</p><div class="muted">${esc(cat.subtitle || '')}</div></div>
        ${questionCard(q)}`;
    }
    case 'QUESTION_SHOWN':
      return `${timerCard(s)}${questionCard(q)}${cheatCard(q)}`;
    case 'COUNTDOWN_RUNNING':
      return `${timerCard(s)}${questionCard(q)}${cheatCard(q)}`;
    case 'TIME_UP':
      return `<div class="card"><p class="big-msg">Zeit ist um</p><div class="muted">Antwortzettel einsammeln, dann Punkte vergeben.</div>
        <div class="row" style="margin-top:12px"><button class="btn" data-act="timerAdd">+30 s weiter</button></div></div>
        ${cheatCard(q)}`;
    case 'SCORING':
      return `${cheatCard(q)}${scoringHtml(q)}`;
    case 'ANSWER_REVEALED':
      return `<div class="card"><p class="big-msg">Lösung wird gezeigt</p><div class="muted">Punkte kannst du hier noch korrigieren.</div></div>
        ${cheatCard(q)}${scoringHtml(q)}`;
    case 'SCOREBOARD':
      return `<div class="card"><h3>Punktestand nach Frage ${pad2(s.qIndex + 1)}</h3>${rankingHtml(q)}</div>`;
    case 'FINAL_RESULTS':
      return `<div class="card"><h3>Endstand</h3>${rankingHtml()}</div>
        <div class="card"><div class="muted">Zurück zum Punktestand: „‹ Zurück“. Punkte korrigieren: Menü → Punkte.</div></div>`;
    default: return '';
  }
}

function questionCard(q) {
  return `<div class="card"><h3>Frage ${esc(q.id)} · ${esc(q.title)}</h3><p class="qtext">${esc(q.question)}</p></div>`;
}

function cheatCard(q) {
  return `<div class="card cheat"><h3>Lösung – nur für dich</h3>${answerSummary(q, q.answer)}
    ${q.scoringHint ? `<div class="hint">${esc(q.scoringHint)} ${q.maxPoints != null ? `<b>Max. ${fmtPts(q.maxPoints)}</b>` : ''}</div>` : ''}</div>`;
}

function timerCard(s) {
  const running = s.phase === 'COUNTDOWN_RUNNING';
  const paused = running && !s.timer.endsAt;
  return `<div class="card">
    <div class="timer-big num" data-clock>${fmtTime(timeLeft(s))}</div>
    ${running ? `<div class="row" style="margin-top:12px">
        <button class="btn" data-act="${paused ? 'timerResume' : 'timerPause'}">${paused ? '▶ Weiter' : 'Ⅱ Pause'}</button>
        <button class="btn" data-act="timerAdd">+30 s</button>
      </div>` : `<div class="muted" style="text-align:center">Countdown startet erst, wenn du tippst.</div>`}
  </div>`;
}

function scoringHtml(q) {
  const s = P.state;
  const byTeam = s.scores[q.id] || {};
  const done = s.teams.filter((t) => byTeam[t.id] != null).length;
  return `<div class="progress-note">${done} von ${s.teams.length} Teams bewertet</div>${scoreRows(q)}`;
}

function scoreRows(q) {
  const s = P.state;
  const byTeam = s.scores[q.id] || {};
  const tot = totals(s);
  const max = q.maxPoints ?? 1;
  const quick = [0, 0.5, 1, 2, ...(max > 2 ? [max] : [])];
  return `<div class="scores" data-qid="${esc(q.id)}">${s.teams.map((t) => {
    const v = byTeam[t.id];
    return `<div class="srow ${v == null ? 'unset' : ''}" data-team="${t.id}" style="--c:${t.color}">
      <div class="srow-top">
        <i class="dot"></i>
        <span class="srow-name">${t.emoji ? esc(t.emoji) + ' ' : ''}${esc(t.name)}<br><span class="srow-total">Total ${fmtPts(tot[t.id])}</span></span>
        <div class="stepper">
          <button type="button" data-delta="-1" aria-label="minus 1">−</button>
          <span class="val num">${fmtPts(v)}</span>
          <button type="button" data-delta="1" aria-label="plus 1">+</button>
        </div>
      </div>
      <div class="quick">${quick.map((x) => `<button type="button" data-set="${x}" class="${v === x ? 'on' : ''}">${x === max && max > 2 ? `${fmtPts(x)} max` : fmtPts(x)}</button>`).join('')}
        <button type="button" data-delta="0.5">+½</button></div>
    </div>`;
  }).join('')}</div>`;
}

function rankingHtml(q) {
  const s = P.state;
  const r = ranking(s.teams, q ? totals(s, { upTo: s.qIndex, quiz }) : totals(s));
  const d = q ? s.scores[q.id] || {} : {};
  return `<ol class="rank-list">${r.map((t) => `<li><span class="r num">${t.rank}.</span><i class="dot" style="--c:${t.color}"></i>
    <span class="n">${t.emoji ? esc(t.emoji) + '&ensp;' : ''}${esc(t.name)}</span>
    ${q ? `<span class="d num">${d[t.id] != null ? '+' + fmtPts(d[t.id]) : ''}</span>` : ''}
    <span class="p num">${fmtPts(t.total)}</span></li>`).join('')}</ol>`;
}

function setupHtml() {
  const s = P.state;
  const st = s.settings;
  return `<div class="card"><h3>Teams</h3>
      <div class="field"><label>Anzahl Teams</label>
        <div class="mini-step"><button type="button" data-act="teamCount" data-n="${s.teams.length - 1}" ${s.teams.length <= 2 ? 'disabled' : ''}>−</button>
        <span class="num">${s.teams.length}</span>
        <button type="button" data-act="teamCount" data-n="${s.teams.length + 1}" ${s.teams.length >= 10 ? 'disabled' : ''}>+</button></div></div>
      ${s.teams.map((t) => `<div class="team-edit" data-team="${t.id}">
        <button type="button" class="swatch" style="--c:${t.color}" data-act="color" aria-label="Farbe ändern"></button>
        <input class="emoji-in" data-field="emoji" value="${esc(t.emoji)}" placeholder="🙂" aria-label="Emoji" maxlength="4">
        <input class="name-in" data-field="name" value="${esc(t.name)}" placeholder="Teamname" aria-label="Teamname" enterkeyhint="done">
      </div>`).join('')}
    </div>
    <div class="card"><h3>Einstellungen</h3>
      <div class="field"><label>Countdown</label>
        <div class="mini-step"><button type="button" data-act="countdown" data-sec="${st.countdownSeconds - 15}">−</button>
        <span class="num">${st.countdownSeconds} s</span>
        <button type="button" data-act="countdown" data-sec="${st.countdownSeconds + 15}">+</button></div></div>
      <div class="field"><label>Ton (am Laptop)</label><button type="button" class="toggle ${st.sound ? 'on' : ''}" data-act="sound" aria-label="Ton"></button></div>
      <div class="field"><label>Effekte (Konfetti, Feuerwerk)</label><button type="button" class="toggle ${st.effects !== false ? 'on' : ''}" data-act="effects" aria-label="Effekte"></button></div>
      <div class="field"><label>Darstellung</label><div class="seg">
        <button type="button" data-act="theme" data-theme="light" class="${st.theme !== 'night' ? 'on' : ''}">Hell</button>
        <button type="button" data-act="theme" data-theme="night" class="${st.theme === 'night' ? 'on' : ''}">Nacht</button></div></div>
    </div>`;
}

// ---- sheet (menu, corrections, teams) ------------------------------------------------
function openSheet(what) { sheet = what; confirmReset = false; renderSheet(); }
function closeSheet() { sheet = null; renderSheet(); render(); }

function renderSheet() {
  const el = $('#sheet');
  el.classList.toggle('hidden', !sheet);
  if (!sheet || !P || !quiz) return;
  const body = $('#sheet-body');
  if (editing(body)) return;
  const s = P.state;
  if (sheet === 'menu') {
    $('#sheet-title').textContent = 'Menü';
    body.innerHTML = menuHtml(s);
  } else if (sheet === 'teams') {
    $('#sheet-title').textContent = 'Teams & Einstellungen';
    body.innerHTML = setupHtml();
  } else if (sheet.correct != null) {
    const q = quiz.questions[sheet.correct];
    $('#sheet-title').textContent = `Punkte · Frage ${q.id}`;
    body.innerHTML = `
      <div class="row"><button class="btn" data-act="corr" data-i="${sheet.correct - 1}" ${sheet.correct === 0 ? 'disabled' : ''}>‹ Frage ${pad2(sheet.correct)}</button>
        <button class="btn" data-act="corr" data-i="${sheet.correct + 1}" ${sheet.correct >= quiz.questions.length - 1 ? 'disabled' : ''}>Frage ${pad2(sheet.correct + 2)} ›</button></div>
      ${questionCard(q)}${cheatCard(q)}${scoreRows(q)}`;
  }
}

function menuHtml(s) {
  const qs = quiz.questions;
  const list = qs.map((q, i) => {
    const by = s.scores[q.id] || {};
    const done = s.teams.filter((t) => by[t.id] != null).length;
    return `<li class="${i === s.qIndex && s.phase !== 'SETUP' ? 'current' : ''}">
      <button class="qgo" type="button" data-act="goto" data-i="${i}"><span class="n num">${q.id}</span><span class="t">${esc(q.title)}</span></button>
      <button class="qpts ${done === s.teams.length ? 'done' : ''}" type="button" data-act="corr" data-i="${i}">${done ? `✓ ${done}/${s.teams.length}` : 'Punkte'}</button>
    </li>`;
  }).join('');
  const phases = ['CATEGORY_INTRO', 'QUESTION_SHOWN', 'COUNTDOWN_RUNNING', 'TIME_UP', 'SCORING', 'ANSWER_REVEALED', 'SCOREBOARD'];
  return `
    <div class="card"><h3>Springen zu Frage</h3><ul class="qlist">${list}</ul>
      <div class="muted" style="font-size:14px;margin-top:8px">Tippe auf eine Frage, um sie auf der Präsentation zu zeigen. „Punkte“ ändert nur die Punkte, die Präsentation bleibt.</div></div>
    ${midnightCardMenu(s)}
    <div class="card"><h3>Ansicht</h3><div class="row" style="flex-wrap:wrap">
      <button class="btn" data-act="final">Endstand zeigen</button>
      <button class="btn" data-act="teams">Teams & Einstellungen</button></div></div>
    <div class="card"><h3>Verbindung</h3>
      <div class="info-line">Moderator-PIN: <b class="num">${esc(pin)}</b></div>
      <div class="info-line">Bildschirm bleibt an: <b>${wakeLock ? 'ja' : wakeLockSupported() ? 'wird beim nächsten Tippen aktiviert' : 'nicht verfügbar (Automatische Sperre am iPhone auf „Nie“ stellen)'}</b></div>
      <div class="info-line">Antwortblätter drucken: am Laptop <b>/print</b> öffnen</div></div>
    ${P.dev ? `<div class="card"><h3>Demo (npm run dev)</h3>
      <div class="row" style="margin-bottom:8px"><button class="btn" data-act="demo">Demo-Teams + Punkte laden</button></div>
      <div class="muted" style="font-size:14px;margin-bottom:8px">Frage ${pad2(s.qIndex + 1)} in Zustand:</div>
      <div class="phase-grid">${phases.map((ph) => `<button type="button" data-act="phase" data-phase="${ph}">${PHASE_LABEL[ph]}</button>`).join('')}
        <button type="button" data-act="setup">Vorbereitung</button><button type="button" data-act="final">Endstand</button></div></div>` : ''}
    <div class="card"><h3>Neustart</h3>
      ${confirmReset
        ? `<p style="margin:0 0 10px"><b>Wirklich zurücksetzen?</b> Alle Punkte werden gelöscht, Teams bleiben.</p>
           <div class="row"><button class="btn" data-act="resetCancel">Abbrechen</button><button class="btn danger" data-act="resetYes">Zurücksetzen</button></div>`
        : `<button class="btn danger" style="width:100%" data-act="reset">Quiz zurücksetzen …</button>`}
    </div>`;
}

// ---- events ----------------------------------------------------------------------------
function currentScore(qid, teamId) { return P.state.scores[qid]?.[teamId]; }

function setScore(qid, teamId, value) {
  // Optimistic: update locally for instant feedback, the server echo confirms.
  P.state.scores[qid] ||= {};
  P.state.scores[qid][teamId] = value;
  render();
  act({ type: 'score', questionId: qid, teamId, value });
}

async function onClick(e) {
  const b = e.target.closest('button');
  if (!b || b.disabled || !P) return;
  keepAwake();
  const s = P.state;

  // score buttons
  const scores = b.closest('.scores');
  if (scores) {
    const qid = scores.dataset.qid;
    const teamId = b.closest('[data-team]').dataset.team;
    const cur = currentScore(qid, teamId);
    if (b.dataset.set != null) return setScore(qid, teamId, Number(b.dataset.set));
    if (b.dataset.delta != null) return setScore(qid, teamId, Math.max(0, (cur ?? 0) + Number(b.dataset.delta)));
    return;
  }

  const a = b.dataset.act;
  const teamEl = b.closest('[data-team]');
  switch (a) {
    case 'timerPause': case 'timerResume': case 'timerAdd': return act({ type: a });
    case 'teamCount': return act({ type: 'teamCount', count: Number(b.dataset.n) });
    case 'color': {
      const t = s.teams.find((x) => x.id === teamEl.dataset.team);
      const next = TEAM_COLORS[(TEAM_COLORS.indexOf(t.color) + 1) % TEAM_COLORS.length];
      return act({ type: 'team', teamId: t.id, color: next });
    }
    case 'countdown': return act({ type: 'settings', countdownSeconds: Number(b.dataset.sec) });
    case 'sound': return act({ type: 'settings', sound: !s.settings.sound });
    case 'effects': return act({ type: 'settings', effects: s.settings.effects === false });
    case 'midnightOn': closeSheet(); return act({ type: 'midnightOn', test: !!b.dataset.test });
    case 'midnightOff': closeSheet(); return act({ type: 'midnightOff' });
    case 'theme': return act({ type: 'settings', theme: b.dataset.theme });
    case 'goto': closeSheet(); return act({ type: 'goto', qIndex: Number(b.dataset.i) });
    case 'corr': return openSheet({ correct: Number(b.dataset.i) });
    case 'final': closeSheet(); return act({ type: 'final' });
    case 'setup': closeSheet(); return act({ type: 'setup' });
    case 'teams': return openSheet('teams');
    case 'demo': return act({ type: 'demo', allScores: true });
    case 'phase': closeSheet(); return act({ type: 'goto', qIndex: s.qIndex, phase: b.dataset.phase });
    case 'reset': confirmReset = true; return renderSheet();
    case 'resetCancel': confirmReset = false; return renderSheet();
    case 'resetYes': confirmReset = false; closeSheet(); return act({ type: 'reset' });
    default:
  }
}

document.addEventListener('click', onClick);
$('#btn-primary').addEventListener('click', () => {
  if (!P) return;
  if (P.state.midnight) act({ type: 'midnightOff' });
  else step('next');
});
$('#btn-prev').addEventListener('click', () => P && step('prev'));
$('#btn-menu').addEventListener('click', () => openSheet('menu'));
$('#sheet').addEventListener('click', (e) => { if (e.target.closest('[data-close]')) closeSheet(); });

// Team name / emoji inputs: send while typing (debounced), re-render on blur.
const pending = new Map();
document.addEventListener('input', (e) => {
  const inp = e.target;
  const field = inp.dataset.field;
  if (!field) return;
  const teamId = inp.closest('[data-team]').dataset.team;
  clearTimeout(pending.get(inp));
  pending.set(inp, setTimeout(() => act({ type: 'team', teamId, [field]: inp.value }), 300));
});
document.addEventListener('focusout', (e) => {
  if (!e.target.dataset?.field) return;
  setTimeout(() => { if (!editing(document.body)) render(); }, 350);
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.matches?.('.name-in, .emoji-in')) e.target.blur();
});

// PIN screen
function submitPin() {
  pin = $('#pin-input').value.trim();
  localStorage.setItem(PIN_KEY, pin);
  $('#pin-err').classList.add('hidden');
  socket.emit('hello', { role: 'mod', pin }, (res) => {
    authed = !!res?.ok;
    $('#pin-screen').classList.toggle('hidden', authed);
    $('#pin-err').classList.toggle('hidden', authed);
    render();
  });
}
$('#pin-ok').addEventListener('click', submitPin);
$('#pin-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') submitPin(); });

// ---- timer display loop ------------------------------------------------------------------
(function loop() {
  if (P) {
    const s = P.state;
    if (['QUESTION_SHOWN', 'COUNTDOWN_RUNNING', 'TIME_UP'].includes(s.phase)) {
      const left = timeLeft(s);
      const t = fmtTime(left);
      const fin = s.phase !== 'QUESTION_SHOWN' && left <= 10000;
      const clock = $('.tclock');
      if (clock.textContent !== t) clock.textContent = t;
      const frac = s.phase === 'QUESTION_SHOWN' || !s.timer.durationMs ? 1 : left / s.timer.durationMs;
      $('.tfill').style.transform = `scaleX(${Math.max(0, Math.min(1, frac))})`;
      $('#st-timer').classList.toggle('final', fin);
      const big = $('[data-clock]');
      if (big) { if (big.textContent !== t) big.textContent = t; big.classList.toggle('final', fin); }
    }
    const mn = s.midnight && $('[data-mn]');
    if (mn) { const t = midnightLeftText(s.midnight); if (mn.textContent !== t) mn.textContent = t; }
    const soon = $('[data-mn-soon]');
    if (soon) { const t = fmtLong(msToMidnight()); if (soon.textContent !== t) soon.textContent = t; }
  }
  requestAnimationFrame(loop);
})();

// Show/hide the "Bald Mitternacht" card when we cross the 15-minute mark.
let wasSoon = midnightSoon();
setInterval(() => {
  const now = midnightSoon();
  if (now !== wasSoon) { wasSoon = now; render(); }
}, 10000);

// ---- keep the screen on --------------------------------------------------------------------
// Screen Wake Lock needs a secure context (https or localhost). Over plain http on the LAN
// it is unavailable on iPhone, so the setup screen tells the user to disable Auto-Lock.
const wakeLockSupported = () => 'wakeLock' in navigator && window.isSecureContext;
let wakeLock = null;
async function keepAwake() {
  try {
    if (!wakeLock && 'wakeLock' in navigator && document.visibilityState === 'visible') {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    }
  } catch { /* not supported or not allowed yet: retried on next tap */ }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') keepAwake(); });
