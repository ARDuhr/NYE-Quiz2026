// HTML renderers for question visuals and answers. Sizes are in `em`, so each
// screen can scale the whole block via font-size (see fitHeight).
import { esc, parseNum } from './common.js';

// ---- question visuals ----------------------------------------------------------

// The visual under a question. With { screen: true } (presenter), an optional
// "screenVisual" replaces it – e.g. when the table/image is only on the printed sheet.
export function questionVisual(q, { screen = false } = {}) {
  if (screen && q.screenVisual) return visual(q.screenVisual);
  if (q.questionImage) return `<div class="slide-box" data-src="${esc(q.questionImage)}"></div>`;
  return visual(q.questionVisual);
}

/** True when the presenter shows only the question text (no visual at all). */
export const textOnly = (q) => q.screenVisual?.kind === 'none';

function visual(v) {
  if (!v) return `<div class="qv-mark" aria-hidden="true">?</div>`;
  switch (v.kind) {
    case 'chips':
      return `<div class="qv-chips">
        <div class="chips">${v.items.map((t) => `<span class="chip ${v.highlight?.includes(t) ? 'hl' : ''}">${esc(t)}</span>`).join('')}</div>
        ${v.placeholder ? `<div class="qv-placeholder num">${esc(v.placeholder)}</div>` : ''}
      </div>`;
    case 'table':
      return table(v.columns, v.rows, { blank: true });
    case 'placeholders':
      return `<div class="qv-slots">${Array.from({ length: v.count }, (_, i) =>
        `<div class="slot"><span class="slot-n num">${i + 1}</span><span class="slot-q">?</span></div>`).join('')}</div>`;
    case 'compare':
      return compare(v.items);
    case 'explain':
      return `<div class="qv-explain">${v.items.map((it) => `<div class="qx">
        <div class="qx-t">${esc(it.title)}</div><div class="qx-d">${esc(it.text)}</div></div>`).join('')}</div>`;
    case 'word':
      return `<div class="qv-word">${esc(v.text)}</div>`;
    case 'none':
      return '';
    default:
      return '';
  }
}

function compare(items, answerValue) {
  const vals = items.map(([, val]) => parseNum(val === '?' && answerValue ? answerValue : val));
  const max = Math.max(...vals.filter(Number.isFinite), 1);
  return `<div class="qv-compare">${items.map(([label, val], i) => {
    const unknown = val === '?' && !answerValue;
    const shown = val === '?' && answerValue ? answerValue : val;
    const h = unknown ? 100 : (vals[i] / max) * 100;
    return `<div class="cmp ${unknown ? 'unknown' : ''} ${val === '?' ? 'target' : ''}">
      <div class="cmp-val num">${esc(shown)}</div>
      <div class="cmp-track"><div class="cmp-bar" style="--h:${h}%"></div></div>
      <div class="cmp-label">${esc(label)}</div>
    </div>`;
  }).join('')}</div>`;
}

function table(columns, rows, { blank = false, cls = '' } = {}) {
  return `<table class="qtable ${blank ? 'blank' : ''} ${cls}">
    <thead><tr>${columns.map((c, i) => `<th class="c${i}">${esc(c)}</th>`).join('')}</tr></thead>
    <tbody>${rows.map((r) => `<tr>${r.map((c, i) => `<td class="c${i}">${i === 0 ? noBreakHyphen(cellHtml(c, columns[i])) : cellHtml(c, columns[i])}</td>`).join('')}</tr>`).join('')}</tbody>
  </table>`;
}

// "Hornkuh-Initiative" should not wrap after the hyphen in the name column.
const noBreakHyphen = (html) => html.replace(/(\w)-(\w)/g, '$1\u2011$2');

function cellHtml(c, col) {
  if (/^echt\??$/i.test(col || '') && c) {
    return `<span class="tag ${/erfunden/i.test(c) ? 'tag-accent' : ''}">${esc(c)}</span>`;
  }
  return esc(c).replace(/ %/g, '&nbsp;%');
}

// ---- answers -------------------------------------------------------------------

export function answerHtml(q, a) {
  if (!a) return '';
  const kind = a.kind || q.type;
  let body = '';
  if (kind === 'table') {
    body = table(a.columns, a.rows, { cls: 'answer-table' });
  } else if (kind === 'list') {
    body = `<ol class="alist">${a.items.map((it, i) => `<li class="anim" style="--i:${i}">
        <span class="alist-n num">${i + 1}</span>
        <div><div class="alist-t">${esc(it.title)}</div><div class="alist-d">${esc(it.text)}</div></div>
      </li>`).join('')}</ol>`;
  } else if (kind === 'image') {
    body = `<div class="slide-box" data-src="${esc(a.image)}"></div>
      ${a.legend ? `<div class="legend" hidden>${a.legend.map((t) => `<span class="chip">${esc(t)}</span>`).join('')}</div>` : ''}
      ${a.caption ? `<p class="acaption">${esc(a.caption)}</p>` : ''}`;
  } else {
    // number (default)
    const cmp = q.questionVisual?.kind === 'compare' ? compare(q.questionVisual.items, a.value) : '';
    body = `<div class="anumber ${cmp ? 'with-side' : ''}">
        <div class="anumber-main">
          <div class="avalue num">${esc(a.value)}</div>
          ${a.caption ? `<div class="acaption">${esc(a.caption)}</div>` : ''}
          ${a.split ? split(a.split) : ''}
        </div>
        ${cmp ? `<div class="anumber-side">${cmp}</div>` : ''}
      </div>`;
  }
  const extra = [a.info, a.background].filter(Boolean).map((t) => `<p class="ainfo">${esc(t)}</p>`).join('');
  return `<div class="answer answer-${kind}">${body}${extra}</div>`;
}

function split(parts) {
  const total = parts.reduce((s, [, v]) => s + v, 0) || 1;
  return `<div class="split">
    <div class="split-bar">${parts.map(([, v], i) => `<span class="seg seg${i}" style="--w:${(v / total) * 100}%"></span>`).join('')}</div>
    <div class="split-legend">${parts.map(([l, v, shown], i) => `<span class="seg-l sl${i}"><i></i>${esc(l)} <b class="num">${esc(shown ?? `${String(v).replace('.', ',')} %`)}</b></span>`).join('')}</div>
  </div>`;
}

// Compact plain answer for the moderator cheat sheet.
export function answerSummary(q, a) {
  if (!a) return '';
  const kind = a.kind || q.type;
  if (kind === 'table') {
    return `<ul class="sum-list">${a.rows.map((r) => `<li><b>${esc(r[0])}</b>: ${esc(r.slice(1, 4).filter((x) => x && x !== '–').join(' · ') || r[1])}</li>`).join('')}</ul>`;
  }
  if (kind === 'list') {
    return `<ol class="sum-list">${a.items.map((it) => `<li><b>${esc(it.title)}</b> – ${esc(it.text)}</li>`).join('')}</ol>`;
  }
  if (kind === 'image') {
    return `<img class="sum-img" src="/${esc(a.image)}" alt="" onerror="this.replaceWith(Object.assign(document.createElement('em'),{textContent:'Bild fehlt: ${esc(a.image)}'}))">
      ${a.legend ? `<div class="sum-legend">${a.legend.map(esc).join(' · ')}</div>` : ''}`;
  }
  return `<div class="sum-value">${esc(a.value)}</div>${a.caption ? `<div class="sum-caption">${esc(a.caption)}</div>` : ''}`;
}
