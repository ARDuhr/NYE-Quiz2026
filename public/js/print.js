// /print – printable answer sheets for questions with "printSheet": true.
import { esc, pad2, mountSlide } from './common.js';
import { questionVisual } from './render.js';

const $ = (s) => document.querySelector(s);
const [quiz, teams] = await Promise.all([
  fetch('/api/quiz').then((r) => r.json()),
  fetch('/api/teams').then((r) => r.json()).catch(() => []),
]);

function page(q, team) {
  const i = quiz.questions.indexOf(q);
  return `<section class="page">
    <div class="p-head"><span class="p-label">Frage ${pad2(i + 1)}</span><span class="p-brand">${esc(quiz.title)} · ${esc(quiz.subtitle)}</span></div>
    <h2 class="p-title">${esc(q.title)}</h2>
    <p class="p-q">${esc(q.question)}</p>
    <div class="p-team">Team: <span class="line">${team ? esc(`${team.emoji ? team.emoji + ' ' : ''}${team.name}`) : ''}</span></div>
    <div class="p-vis">${questionVisual(q)}</div>
  </section>`;
}

function render() {
  const sheets = quiz.questions.filter((q) => q.printSheet);
  const perTeam = $('#per-team').checked && teams.length;
  const list = perTeam ? sheets.flatMap((q) => teams.map((t) => [q, t])) : sheets.map((q) => [q, null]);
  $('#pages').innerHTML = list.length
    ? list.map(([q, t]) => page(q, t)).join('')
    : '<div class="empty">Keine Fragen mit "printSheet": true in content/quiz.json.</div>';
  for (const box of document.querySelectorAll('.slide-box')) mountSlide(box, box.dataset.src);
}

$('#per-team').addEventListener('change', render);
$('#print').addEventListener('click', () => window.print());
render();
