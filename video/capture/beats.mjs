// Plays one beat of the story in the real Cutroom (dev server, WebGPU Chrome on CDP 9334) and
// records it with daemon.mjs:
//
//   node video/capture/daemon.mjs &      # holds the CDP session, 1920x1080 at device scale 2
//   node video/capture/beats.mjs tighten # then takes, chapters, teaser, follow, save, tool
//
// Every action is a real input event or a real model call. The model is live, so a beat may need
// a retake: Discard the preview first. State the beats expect: the sample project open with the
// timeline zoomed to fit (tighten, takes, chapters, teaser, follow), the teaser previewing (save),
// and the second project open with the Tools tab showing (tool).
import * as D from './d.mjs';

const beat = process.argv[2];
const ask = async (text, cps = 17) => {
  const before = await D.program();
  const ta = await D.el('textarea');
  await D.click({x: ta.rect[0] + 160, y: ta.y}, 700, 'prompt');
  await D.sleep(250);
  await D.type(text, cps);
  await D.sleep(400);
  await D.key('Enter');
  await D.mark('send');
  const s = await D.waitScreen(before);
  await D.mark('done', {text: JSON.stringify(await D.state())});
  return s;
};
// the n-th button in the Ask panel whose text matches a regexp
const askBtn = async (re, nth = 0) => {
  const r = JSON.parse(await D.ev(`JSON.stringify((() => { const re = new RegExp(${JSON.stringify(re)}); const panel = document.querySelector('textarea').closest('[data-panel]') || document.body; const b = [...panel.querySelectorAll('button')].filter(e => e.offsetParent && re.test(e.textContent.trim()))[${nth}]; if (!b) return null; b.scrollIntoView({block: 'nearest'}); const r = b.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; })())`));
  if (!r) throw new Error('no button ' + re);
  return {x: r[0] + r[2] / 2, y: r[1] + r[3] / 2, rect: r};
};

const beats = {
  async tighten() {
    await D.sleep(900);
    await ask('Tighten it and cut the long pauses');
    await D.sleep(1800);
    const dial = await D.el('svg[role=slider]');
    await D.mark('dial', {rect: dial.rect});
    await D.drag(dial, {x: dial.x + 4, y: dial.y - 55}, 1000, 'dial-up');
    await D.mark('dial-up', {text: JSON.stringify(await D.state())});
    await D.sleep(2000);
    await D.drag(dial, {x: dial.x + 4, y: dial.y + 30}, 900, 'dial-down');
    await D.mark('dial-down', {text: JSON.stringify(await D.state())});
    await D.sleep(2000);
  },
  // on the tighten screen: tap a cut to put that pause back
  async chip() {
    await D.sleep(700);
    const chip = await askBtn('^✂', 2);
    await D.click(chip, 800, 'chip');
    await D.mark('chip', {text: JSON.stringify(await D.state())});
    await D.sleep(2200);
  },
  async takes() {
    await D.sleep(800);
    await ask('Pick the best take of "Bennu preserves the history"');
    await D.sleep(1500);
    const v0 = await D.el('video', 0);
    await D.move(v0, 900, 'hover1');
    await D.sleep(2200);
    const v1 = await D.el('video', 1);
    await D.move(v1, 800, 'hover2');
    await D.sleep(2200);
  },
  // on the best-take screen: click the other take's card
  async pick() {
    await D.sleep(600);
    const card = await D.el('div[role=button]:has(video)', 1);
    await D.click({x: card.x, y: card.rect[1] + card.rect[3] - 30}, 900, 'pick');
    await D.mark('picked', {text: JSON.stringify(await D.state())});
    await D.sleep(2600);
  },
  async chapters() {
    await D.sleep(800);
    await ask('Make YouTube chapters for this video');
    await D.sleep(2500);
  },
  // on the chapters screen: drag marker 2 back to where that answer starts, then copy
  async chapdrag() {
    await D.sleep(700);
    const m = JSON.parse(await D.ev(`JSON.stringify((() => { const b = [...document.querySelectorAll('*')].filter(e => e.children.length === 0 && e.textContent.trim() === '2' && e.offsetParent && e.getBoundingClientRect().x > 1260 && e.getBoundingClientRect().y < 260)[0]; const r = b.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })())`));
    const to = Number(process.argv[3] || 13.9);
    const x0 = 1275, px = (1893 - 1275) / 228;
    await D.drag({x: m[0], y: m[1]}, {x: x0 + to * px, y: m[1] + 4}, 1300, 'marker');
    await D.mark('dragged', {text: JSON.stringify(await D.state())});
    await D.sleep(1800);
    await D.click(await D.el('text=Copy for YouTube'), 900, 'copy');
    await D.mark('copied');
    await D.sleep(2400);
  },
  async teaser() {
    await D.sleep(800);
    await ask('Make a 30-second vertical teaser');
    await D.sleep(4500);
  },
  // refine the teaser: a follow-up merged into the same screen
  async follow() {
    await D.sleep(800);
    await ask('make it 20 seconds');
    await D.sleep(3500);
  },
  async save() {
    await D.sleep(700);
    await D.click(await D.el('has=Save as tool'), 800, 'save');
    await D.sleep(700);
    await D.el('input[aria-label="Tool name"]');
    await D.ev(`(document.querySelector('input[aria-label="Tool name"]').select(), 'ok')`);
    await D.type('Vertical teaser', 14);
    await D.sleep(400);
    await D.key('Enter');
    await D.mark('saved');
    await D.sleep(2400);
  },
  // second project, Tools tab open: run the saved tool, no model call
  async tool() {
    await D.sleep(900);
    await D.click(await D.el('has=Run on this project', 0), 900, 'run');
    await D.mark('run');
    await D.sleep(5500);
  },
};

if (!beats[beat]) throw new Error('beats: ' + Object.keys(beats).join(', '));
console.log(await D.cmd({op: 'start', name: beat}));
try {
  await beats[beat]();
} finally {
  console.log(await D.cmd({op: 'stop'}));
}
console.log(JSON.stringify(await D.state()));
