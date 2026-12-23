// /spick – printable one-page cheat sheet for the moderator (questions + answers).
import { esc, pad2 } from './common.js';

const $ = (s) => document.querySelector(s);
const pin = new URLSearchParams(location.search).get('pin') || localStorage.getItem('nyeq-pin') || '';
const res = await fetch(`/api/spick${pin ? `?pin=${encodeURIComponent(pin)}` : ''}`);

if (!res.ok) {
  $('#out').innerHTML = '<div class="sheet"><div class="empty">Der Spickzettel enthält die Lösungen und ist nur am Laptop (oder mit <b>?pin=…</b>) abrufbar.</div></div>';
} else {
  const quiz = await res.json();
  const rows = [];
  let lastCat = null;
  quiz.questions.forEach((q, i) => {
    if (q.category !== lastCat) {
      lastCat = q.category;
      const c = quiz.categories.find((x) => x.id === q.category);
      rows.push(`<tr class="cat"><td colspan="4">${esc(c?.title || q.category)}<span>${esc(c?.subtitle || '')}</span></td></tr>`);
    }
    rows.push(`<tr>
      <td class="n">${pad2(i + 1)}</td>
      <td class="q">${esc(q.short)}${q.printSheet ? '<span class="h">Handout</span>' : ''}</td>
      <td class="a">${esc(q.answer)}${q.scoringHint ? `<span class="sub hint-line" hidden>${esc(q.scoringHint)}</span>` : ''}</td>
      <td class="p">${q.maxPoints != null ? `max ${q.maxPoints}` : ''}</td>
    </tr>`);
  });
  const total = quiz.questions.reduce((s, q) => s + (q.maxPoints || 0), 0);
  $('#out').innerHTML = `<div class="sheet">
    <div class="s-head"><span class="tag">Moderator</span><h2>Fragen &amp; Lösungen</h2><span class="brand">${esc(quiz.title)} · ${esc(quiz.subtitle)}</span></div>
    <table>
      <thead><tr><th>Nr.</th><th>Frage</th><th>Lösung</th><th style="text-align:right">Punkte</th></tr></thead>
      <tbody>${rows.join('')}</tbody>
    </table>
    <div class="foot">${quiz.questions.length} Fragen · maximal ${total} Punkte · Punkte: nur ganze, Minuspunkte möglich.</div>
  </div>`;
  const hints = $('#hints');
  const apply = () => document.querySelectorAll('.hint-line').forEach((el) => { el.hidden = !hints.checked; });
  hints.addEventListener('change', apply);
}
