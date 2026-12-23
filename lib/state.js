// Quiz state machine. The server owns this state; clients only render it and
// send actions. Every change is persisted to disk and broadcast.
import fs from 'node:fs';
import path from 'node:path';

export const PHASES = [
  'SETUP', 'CATEGORY_INTRO', 'QUESTION_SHOWN', 'COUNTDOWN_RUNNING', 'TIME_UP',
  'SCORING', 'ANSWER_REVEALED', 'SCOREBOARD', 'FINAL_RESULTS',
];

// Muted, distinguishable team colours (none of them Swiss red).
export const TEAM_COLORS = [
  '#3E6FA8', '#C98A2E', '#4E8B66', '#8A5BA0', '#C0596A',
  '#2F8F95', '#7C6A4E', '#5A6890', '#9A9A2E', '#D0764A',
];

const MIN_TEAMS = 2;
const MAX_TEAMS = 10;

function defaultTeam(i) {
  return { id: `t${i + 1}`, name: `Team ${i + 1}`, color: TEAM_COLORS[i % TEAM_COLORS.length], emoji: '' };
}

export function initialState(quiz) {
  return {
    phase: 'SETUP',
    qIndex: 0,
    teams: [defaultTeam(0), defaultTeam(1)],
    scores: {}, // { [questionId]: { [teamId]: number } }
    timer: { durationMs: 0, endsAt: null, remainingMs: null },
    settings: {
      countdownSeconds: quiz.defaultCountdownSeconds || 60,
      sound: true,
      theme: 'light', // 'light' | 'night'
      effects: true,  // confetti, fireworks, snow
    },
    midnight: null, // { target: ms epoch, year, test } while the midnight screen is on
    rev: 0,
    updatedAt: Date.now(),
  };
}

export class QuizStore {
  constructor({ file, quiz, onChange }) {
    this.file = file;
    this.quiz = quiz;
    this.onChange = onChange;
    this.timeout = null;
    this.state = this.load();
    this.armTimer();
  }

  load() {
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      const base = initialState(this.quiz);
      const s = { ...base, ...raw, settings: { ...base.settings, ...raw.settings }, timer: { ...base.timer, ...raw.timer } };
      if (!PHASES.includes(s.phase)) s.phase = 'SETUP';
      s.qIndex = clamp(s.qIndex, 0, this.quiz.questions.length - 1);
      console.log(`[state] restored from ${path.relative(process.cwd(), this.file)} (${s.phase}, Frage ${s.qIndex + 1})`);
      return s;
    } catch {
      return initialState(this.quiz);
    }
  }

  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.state, null, 2));
    fs.renameSync(tmp, this.file); // atomic replace: never a half-written file
  }

  setQuiz(quiz) {
    this.quiz = quiz;
    this.state.qIndex = clamp(this.state.qIndex, 0, quiz.questions.length - 1);
    this.commit();
  }

  commit() {
    this.state.rev += 1;
    this.state.updatedAt = Date.now();
    this.save();
    this.armTimer();
    this.onChange?.(this.state);
  }

  // ---- timer -------------------------------------------------------------

  armTimer() {
    clearTimeout(this.timeout);
    const { phase, timer } = this.state;
    if (phase !== 'COUNTDOWN_RUNNING' || !timer.endsAt) return;
    const ms = timer.endsAt - Date.now();
    if (ms <= 0) {
      // Expired while we were down (or exactly now).
      this.state.phase = 'TIME_UP';
      this.state.timer = { ...timer, endsAt: null, remainingMs: 0 };
      this.commit();
      return;
    }
    this.timeout = setTimeout(() => this.armTimer(), Math.min(ms + 5, 2 ** 31 - 1));
  }

  // ---- helpers -----------------------------------------------------------

  get question() { return this.quiz.questions[this.state.qIndex]; }

  isCategoryStart(i) {
    const qs = this.quiz.questions;
    return i === 0 || qs[i].category !== qs[i - 1].category;
  }

  countdownMs(i = this.state.qIndex) {
    const q = this.quiz.questions[i];
    return 1000 * (q.countdownSeconds || this.state.settings.countdownSeconds || 60);
  }

  enterQuestion(i, { intro = true } = {}) {
    this.state.qIndex = i;
    this.state.phase = intro && this.isCategoryStart(i) ? 'CATEGORY_INTRO' : 'QUESTION_SHOWN';
    this.resetTimer();
  }

  resetTimer() {
    this.state.timer = { durationMs: this.countdownMs(), endsAt: null, remainingMs: null };
  }

  // The obvious next step (big button on the phone, Space on the laptop).
  nextStep() {
    const s = this.state;
    const last = this.quiz.questions.length - 1;
    switch (s.phase) {
      case 'SETUP': this.enterQuestion(0); break;
      case 'CATEGORY_INTRO': s.phase = 'QUESTION_SHOWN'; this.resetTimer(); break;
      case 'QUESTION_SHOWN': this.timerStart(); break;
      case 'COUNTDOWN_RUNNING': this.timerEnd(); break;
      case 'TIME_UP': s.phase = 'SCORING'; break;
      case 'SCORING': s.phase = 'ANSWER_REVEALED'; break;
      case 'ANSWER_REVEALED': s.phase = 'SCOREBOARD'; break;
      case 'SCOREBOARD':
        if (s.qIndex >= last) s.phase = 'FINAL_RESULTS';
        else this.enterQuestion(s.qIndex + 1);
        break;
      case 'FINAL_RESULTS': return false;
    }
    return true;
  }

  // One step back; never destroys scores.
  prevStep() {
    const s = this.state;
    switch (s.phase) {
      case 'SETUP': return false;
      case 'CATEGORY_INTRO':
        if (s.qIndex === 0) s.phase = 'SETUP';
        else { s.qIndex -= 1; s.phase = 'SCOREBOARD'; }
        break;
      case 'QUESTION_SHOWN':
        if (this.isCategoryStart(s.qIndex)) s.phase = 'CATEGORY_INTRO';
        else { s.qIndex -= 1; s.phase = 'SCOREBOARD'; }
        break;
      case 'COUNTDOWN_RUNNING':
      case 'TIME_UP': s.phase = 'QUESTION_SHOWN'; this.resetTimer(); break;
      case 'SCORING': s.phase = 'TIME_UP'; break;
      case 'ANSWER_REVEALED': s.phase = 'SCORING'; break;
      case 'SCOREBOARD': s.phase = 'ANSWER_REVEALED'; break;
      case 'FINAL_RESULTS': s.phase = 'SCOREBOARD'; break;
    }
    return true;
  }

  timerStart() {
    const s = this.state;
    const durationMs = this.countdownMs();
    s.phase = 'COUNTDOWN_RUNNING';
    s.timer = { durationMs, endsAt: Date.now() + durationMs, remainingMs: null };
  }

  timerEnd() {
    this.state.phase = 'TIME_UP';
    this.state.timer = { ...this.state.timer, endsAt: null, remainingMs: 0 };
  }

  // ---- actions -----------------------------------------------------------

  // Returns { ok, error? }. `expect` guards against stale/double taps: an
  // action meant for "question 3, SCORING" is ignored if we're elsewhere.
  dispatch(action, { demo = false } = {}) {
    const s = this.state;
    const a = action || {};
    if (a.expect && (a.expect.phase !== s.phase || a.expect.qIndex !== s.qIndex)) {
      return { ok: false, error: 'stale' };
    }
    const qs = this.quiz.questions;
    let changed = true;
    // While the midnight screen is up, the quiz stays where it is.
    if (s.midnight && (a.type === 'next' || a.type === 'prev')) return { ok: false, error: 'midnight' };

    switch (a.type) {
      case 'next': changed = this.nextStep(); break;
      case 'prev': changed = this.prevStep(); break;

      case 'goto': {
        const i = clamp(Number(a.qIndex), 0, qs.length - 1);
        if (a.phase && PHASES.includes(a.phase) && a.phase !== 'SETUP') {
          s.qIndex = i;
          if (a.phase === 'COUNTDOWN_RUNNING') this.timerStart();
          else { this.resetTimer(); s.phase = a.phase; }
        } else {
          this.enterQuestion(i, { intro: !!a.intro });
        }
        break;
      }
      case 'final': s.phase = 'FINAL_RESULTS'; break;
      case 'setup': s.phase = 'SETUP'; break;

      // timer
      case 'timerStart':
        if (!['QUESTION_SHOWN', 'TIME_UP', 'CATEGORY_INTRO'].includes(s.phase)) return { ok: false };
        this.timerStart();
        break;
      case 'timerPause':
        if (s.phase !== 'COUNTDOWN_RUNNING' || !s.timer.endsAt) return { ok: false };
        s.timer = { ...s.timer, remainingMs: Math.max(0, s.timer.endsAt - Date.now()), endsAt: null };
        break;
      case 'timerResume':
        if (s.phase !== 'COUNTDOWN_RUNNING' || s.timer.endsAt) return { ok: false };
        s.timer = { ...s.timer, endsAt: Date.now() + (s.timer.remainingMs || 0), remainingMs: null };
        break;
      case 'timerAdd': {
        const add = 1000 * (Number(a.seconds) || 30);
        if (s.phase === 'COUNTDOWN_RUNNING') {
          s.timer = s.timer.endsAt
            ? { ...s.timer, endsAt: s.timer.endsAt + add, durationMs: s.timer.durationMs + add }
            : { ...s.timer, remainingMs: s.timer.remainingMs + add, durationMs: s.timer.durationMs + add };
        } else if (s.phase === 'TIME_UP') {
          // Reopen the clock for 30 more seconds.
          s.phase = 'COUNTDOWN_RUNNING';
          s.timer = { durationMs: add, endsAt: Date.now() + add, remainingMs: null };
        } else return { ok: false };
        break;
      }
      case 'timerEnd':
        if (s.phase !== 'COUNTDOWN_RUNNING') return { ok: false };
        this.timerEnd();
        break;

      // scoring
      case 'score': {
        const q = qs.find((x) => x.id === a.questionId);
        if (!q || !s.teams.some((t) => t.id === a.teamId)) return { ok: false };
        s.scores[q.id] ||= {};
        if (a.value === null) delete s.scores[q.id][a.teamId];
        else {
          const v = Math.round(Number(a.value)); // whole points, negative allowed
          if (!Number.isFinite(v)) return { ok: false };
          s.scores[q.id][a.teamId] = Math.max(-99, Math.min(99, v));
        }
        break;
      }

      // setup
      case 'teamCount': {
        const n = clamp(Number(a.count), MIN_TEAMS, MAX_TEAMS);
        while (s.teams.length < n) {
          let i = s.teams.length;
          while (s.teams.some((t) => t.id === `t${i + 1}`)) i++;
          const t = defaultTeam(i);
          t.name = `Team ${s.teams.length + 1}`;
          t.color = unusedColor(s.teams) || t.color;
          s.teams.push(t);
        }
        s.teams.length = n;
        break;
      }
      case 'team': {
        const t = s.teams.find((x) => x.id === a.teamId);
        if (!t) return { ok: false };
        if (typeof a.name === 'string') t.name = a.name.slice(0, 40);
        if (typeof a.color === 'string' && /^#[0-9a-f]{6}$/i.test(a.color)) t.color = a.color;
        if (typeof a.emoji === 'string') t.emoji = [...a.emoji].slice(0, 2).join('');
        break;
      }
      case 'settings': {
        const st = s.settings;
        if (a.countdownSeconds != null) st.countdownSeconds = clamp(Math.round(Number(a.countdownSeconds)), 10, 600);
        if (typeof a.sound === 'boolean') st.sound = a.sound;
        if (a.theme === 'light' || a.theme === 'night') st.theme = a.theme;
        if (typeof a.effects === 'boolean') st.effects = a.effects;
        if (s.phase === 'QUESTION_SHOWN' || s.phase === 'CATEGORY_INTRO') this.resetTimer();
        break;
      }

      case 'reset': {
        // Keeps teams and settings, clears scores and progress.
        s.phase = 'SETUP';
        s.qIndex = 0;
        s.scores = {};
        s.timer = { durationMs: 0, endsAt: null, remainingMs: null };
        s.midnight = null;
        break;
      }

      // midnight countdown (shown on top of the quiz, which keeps its place)
      case 'midnightOn': {
        const now = Date.now();
        if (a.test) {
          s.midnight = { target: now + 15000, year: new Date(now).getFullYear() + 1, test: true };
        } else {
          const next = new Date(now); next.setHours(24, 0, 0, 0);
          const last = new Date(now); last.setHours(0, 0, 0, 0);
          // Shortly after midnight: show the celebration right away.
          const target = now - last.getTime() < 30 * 60 * 1000 ? last.getTime() : next.getTime();
          s.midnight = { target, year: new Date(target).getFullYear(), test: false };
        }
        break;
      }
      case 'midnightOff':
        if (!s.midnight) return { ok: false };
        s.midnight = null;
        break;

      case 'demo': {
        if (!demo) return { ok: false, error: 'demo only with npm run dev' };
        const names = [['Die Matterhörner', '🏔️'], ['Team Fondue', '🧀'], ['Röstigraben', '🥔'], ['Schoggi-Bande', '🍫'], ['Kuckucksuhren', '⏰']];
        s.teams = names.map(([name, emoji], i) => ({ ...defaultTeam(i), name, emoji }));
        s.scores = {};
        const upto = a.allScores ? qs.length : s.qIndex;
        qs.slice(0, upto).forEach((q) => {
          s.scores[q.id] = {};
          s.teams.forEach((t) => {
            s.scores[q.id][t.id] = Math.round(Math.random() * ((q.maxPoints || 1) + 1)) - 1;
          });
        });
        break;
      }

      default:
        return { ok: false, error: 'unknown action' };
    }

    if (changed !== false) this.commit();
    return { ok: true };
  }
}

export function totals(state) {
  const out = Object.fromEntries(state.teams.map((t) => [t.id, 0]));
  for (const byTeam of Object.values(state.scores)) {
    for (const [tid, v] of Object.entries(byTeam)) if (tid in out) out[tid] += v;
  }
  return out;
}

function unusedColor(teams) {
  return TEAM_COLORS.find((c) => !teams.some((t) => t.color === c));
}

function clamp(n, lo, hi) {
  return Math.max(lo, Math.min(hi, Number.isFinite(n) ? n : lo));
}
