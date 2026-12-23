// NYE Quiz server: Express + socket.io. Runs on the presenter computer.
//   npm start          → normal mode (state in data/state.json)
//   npm run dev        → dev mode (data/state.dev.json, demo actions allowed)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { Server } from 'socket.io';
import QRCode from 'qrcode';
import { QuizStore } from './lib/state.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DEV = process.argv.includes('--dev');
const PORT = Number(process.env.PORT) || 3000;
const QUIZ_FILE = path.join(ROOT, 'content', 'quiz.json');
const DATA_DIR = path.join(ROOT, 'data');
const STATE_FILE = path.join(DATA_DIR, DEV ? 'state.dev.json' : 'state.json');
const PIN_FILE = path.join(DATA_DIR, 'pin.txt');

// ---- content ---------------------------------------------------------------

function readQuiz() {
  return JSON.parse(fs.readFileSync(QUIZ_FILE, 'utf8'));
}

// Public version of the quiz: no answers, no scoring hints.
function publicQuiz(quiz) {
  return {
    title: quiz.title,
    subtitle: quiz.subtitle,
    categories: quiz.categories,
    questions: quiz.questions.map(({ answer, scoringHint, maxPoints, ...q }) => q),
  };
}

let quiz = readQuiz();

// ---- moderator PIN -----------------------------------------------------------

function loadPin() {
  if (process.env.QUIZ_PIN) return String(process.env.QUIZ_PIN);
  try { return fs.readFileSync(PIN_FILE, 'utf8').trim(); } catch { /* first run */ }
  const pin = String(crypto.randomInt(1000, 10000));
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(PIN_FILE, pin + '\n');
  return pin;
}
const PIN = loadPin();

// ---- network helpers ---------------------------------------------------------

function lanAddresses() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family === 'IPv4' && !a.internal) out.push({ name, address: a.address });
    }
  }
  // Prefer typical home-network ranges and Wi-Fi/Ethernet interfaces.
  const score = ({ name, address }) =>
    (/^192\.168\./.test(address) ? 4 : /^10\./.test(address) ? 3 : /^172\.(1[6-9]|2\d|3[01])\./.test(address) ? 2 : 0) +
    (/^(en|eth|wlan|wl)/.test(name) ? 1 : 0) - (/^(utun|tun|tap|bridge|vbox|docker|vmnet)/.test(name) ? 5 : 0);
  return out.sort((a, b) => score(b) - score(a));
}

function ownAddresses() {
  const set = new Set(['127.0.0.1', '::1']);
  for (const list of Object.values(os.networkInterfaces())) for (const a of list || []) set.add(a.address);
  return set;
}

// A request/socket coming from this computer itself (the presenter laptop).
// (QUIZ_TRUST_LOCAL=0 turns this off, e.g. to test the PIN screen on one machine.)
function isLocal(addr = '') {
  if (process.env.QUIZ_TRUST_LOCAL === '0') return false;
  return ownAddresses().has(String(addr).replace(/^::ffff:/, ''));
}

function modUrl(host) {
  return `http://${host}:${PORT}/mod?pin=${PIN}`;
}
function primaryHost() {
  return lanAddresses()[0]?.address || 'localhost';
}

// ---- app -----------------------------------------------------------------------

const app = express();
const server = http.createServer(app);
const io = new Server(server, { pingInterval: 5000, pingTimeout: 8000 });

app.disable('x-powered-by');
app.use((req, res, next) => { res.set('Cache-Control', 'no-cache'); next(); });

const page = (file) => (req, res) => res.sendFile(path.join(ROOT, 'public', file));
app.get(['/', '/present'], page('present.html'));
app.get('/mod', page('mod.html'));
app.get('/print', page('print.html'));
app.get('/spick', page('spick.html'));
app.use(express.static(path.join(ROOT, 'public'), { index: false }));

app.get('/api/quiz', (req, res) => res.json(publicQuiz(quiz)));
app.get('/api/teams', (req, res) => res.json(store.state.teams.map(({ name, emoji }) => ({ name, emoji }))));

// Moderator cheat sheet: contains the answers, so only for this computer or with the PIN.
app.get('/api/spick', (req, res) => {
  if (!isLocal(req.socket.remoteAddress) && String(req.query.pin || '') !== PIN) return res.status(403).json({ error: 'pin' });
  res.json({
    title: quiz.title,
    subtitle: quiz.subtitle,
    categories: quiz.categories,
    questions: quiz.questions.map((q) => ({
      id: q.id, category: q.category, title: q.title, short: q.short || q.question,
      answer: q.answer?.short || q.answer?.value || '', maxPoints: q.maxPoints, scoringHint: q.scoringHint, printSheet: !!q.printSheet,
    })),
  });
});

// QR code + LAN info only for the computer the server runs on.
app.get('/api/qr.svg', async (req, res) => {
  if (!isLocal(req.socket.remoteAddress)) return res.status(403).end();
  const svg = await QRCode.toString(modUrl(primaryHost()), { type: 'svg', margin: 0, errorCorrectionLevel: 'M', color: { dark: '#15171c', light: '#0000' } });
  res.type('image/svg+xml').send(svg);
});

// ---- state + sockets -------------------------------------------------------------

const store = new QuizStore({ file: STATE_FILE, quiz, onChange: broadcast });

function payload(forMod) {
  const s = store.state;
  const q = quiz.questions[s.qIndex];
  const p = { state: s, serverNow: Date.now(), modsOnline: modsOnline(), dev: DEV };
  // The presenter only learns the answer once it is revealed.
  if (!forMod && ['ANSWER_REVEALED', 'SCOREBOARD'].includes(s.phase)) p.answer = q?.answer;
  return p;
}

function modsOnline() {
  return io.sockets.adapter.rooms.get('mod')?.size || 0;
}

function broadcast() {
  io.to('mod').emit('state', payload(true));
  io.to('view').emit('state', payload(false));
}

io.on('connection', (socket) => {
  const local = isLocal(socket.handshake.address);

  socket.on('hello', ({ role, pin } = {}, ack) => {
    const pinOk = String(pin || '') === PIN;
    const trusted = local || pinOk;
    socket.data.canControl = trusted;
    socket.leave('mod'); socket.leave('view');

    if (role === 'mod') {
      if (!trusted) return ack?.({ ok: false, error: 'pin' });
      socket.join('mod');
      socket.emit('quiz', quiz);
      ack?.({ ok: true, pin: PIN });
      broadcast(); // update "moderator connected" on presenter
      return;
    }
    socket.join('view');
    socket.emit('quiz', publicQuiz(quiz));
    socket.emit('state', payload(false));
    const info = local ? { modUrl: modUrl(primaryHost()), lan: lanAddresses().map((a) => modUrl(a.address)) } : null;
    ack?.({ ok: true, canControl: trusted, info });
  });

  socket.on('action', (action, ack) => {
    if (!socket.data.canControl) return ack?.({ ok: false, error: 'forbidden' });
    const res = store.dispatch(action, { demo: DEV });
    ack?.(res);
  });

  // Clock sync: client sends its time, we answer with ours.
  socket.on('time', (_, ack) => ack?.(Date.now()));

  socket.on('disconnect', () => { if (socket.rooms) setTimeout(broadcast, 50); });
});

// Reload quiz.json when it changes, so content can be fixed without a restart.
let reloadTimer;
fs.watch(QUIZ_FILE, () => {
  clearTimeout(reloadTimer);
  reloadTimer = setTimeout(() => {
    try {
      quiz = readQuiz();
      store.setQuiz(quiz);
      io.to('mod').emit('quiz', quiz);
      io.to('view').emit('quiz', publicQuiz(quiz));
      console.log('[quiz] content/quiz.json neu geladen');
    } catch (e) {
      console.error('[quiz] content/quiz.json ist ungültig, alte Version bleibt aktiv:', e.message);
    }
  }, 200);
});

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    console.error(`\nPort ${PORT} ist schon belegt. Läuft das Quiz bereits? Sonst: PORT=3001 npm start\n`);
    process.exit(1);
  }
  throw e;
});

server.listen(PORT, '0.0.0.0', async () => {
  const host = primaryHost();
  const line = '─'.repeat(60);
  console.log(`\n${line}\n  NYE Quiz läuft${DEV ? '  (DEV-Modus, Demo erlaubt)' : ''}\n${line}`);
  console.log(`  Präsentation (dieser Computer):  http://localhost:${PORT}/`);
  console.log(`  Moderator (iPhone):              ${modUrl(host)}`);
  console.log(`  Moderator-PIN:                   ${PIN}`);
  for (const a of lanAddresses().slice(1)) console.log(`    andere Adresse (${a.name}):        ${modUrl(a.address)}`);
  if (DEV) console.log(`  Demo:                            http://localhost:${PORT}/mod?demo=1`);
  console.log(`  Antwortblätter drucken:          http://localhost:${PORT}/print`);
  console.log(`  Spickzettel Moderator:           http://localhost:${PORT}/spick`);
  console.log(line);
  try { console.log(await QRCode.toString(modUrl(host), { type: 'terminal', small: true })); } catch { /* ignore */ }
});
