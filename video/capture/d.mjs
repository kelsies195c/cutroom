// Beat-script helpers that talk to daemon.mjs.
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export async function cmd(c) {
  const r = await fetch('http://127.0.0.1:9412/cmd', {method: 'POST', body: JSON.stringify(c)});
  const t = await r.text();
  if (!r.ok) throw new Error(t);
  return JSON.parse(t);
}
export const ev = async (js) => cmd({op: 'eval', js: `(() => { const v = (${js}); return v === undefined ? null : v; })()`});
export const mark = (id, extra = {}) => cmd({op: 'mark', id, ...extra});
export const click = (p, glide = 650, label = '') => cmd({op: 'click', x: p.x, y: p.y, glide, label});
export const drag = (p, q, ms = 900, label = '') => cmd({op: 'drag', x: p.x, y: p.y, x2: q.x, y2: q.y, ms, label});
export const move = (p, ms = 600, label = '') => cmd({op: 'move', x: p.x, y: p.y, ms, label});
export const key = (name, modifiers = 0) => cmd({op: 'key', name, modifiers});
export const type = (text, cps = 16) => cmd({op: 'type', text, cps});
// Center of an element: CSS selector, or "text=..." for a button/element whose trimmed text matches,
// "has=..." for the smallest button containing the text. Optional nth.
export async function el(sel, nth = 0) {
  const r = JSON.parse(await ev(`JSON.stringify((() => {
    const s = ${JSON.stringify(sel)};
    let list;
    if (s.startsWith('text=')) list = [...document.querySelectorAll('button,[role=button],[role=tab],a,span,div')].filter(e => e.textContent.trim() === s.slice(5) && e.offsetParent);
    else if (s.startsWith('has=')) list = [...document.querySelectorAll('button,[role=button]')].filter(e => e.textContent.includes(s.slice(4)) && e.offsetParent);
    else list = [...document.querySelectorAll(s)].filter(e => e.getClientRects().length);
    const e = list[${nth}]; if (!e) return null;
    const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height];
  })())`));
  if (!r) throw new Error('no element ' + sel);
  return {x: r[0] + r[2] / 2, y: r[1] + r[3] / 2, rect: r};
}
export const state = async () => JSON.parse(await ev(`JSON.stringify((() => { const e = window.__cutroomEditor; const sc = e.scenes.getActiveScene(); const s = e.project.getActive().settings.canvasSize; return {main: sc.tracks.main.elements.length, canvas: s.width + 'x' + s.height, marks: (sc.bookmarks || []).length, title: window.__cutroom?.title, ms: window.__cutroom?.ms, busy: !!document.querySelector('[data-streaming="true"]'), program: (window.__cutroom?.program || '').length}; })())`));
// Wait until a new screen (different program) finished streaming.
export async function waitScreen(before, maxS = 120) {
  for (let i = 0; i < maxS * 5; i++) {
    const s = JSON.parse(await ev(`JSON.stringify({p: window.__cutroom?.program || '', busy: !!document.querySelector('[data-streaming="true"]')})`));
    if (s.p && s.p !== before && !s.busy) return s;
    await sleep(200);
  }
  throw new Error('timeout');
}
export const program = () => ev(`window.__cutroom?.program || ''`);
