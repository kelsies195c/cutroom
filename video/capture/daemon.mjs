// Holds the CDP session to the Cutroom tab for the whole capture (the 1920x1080 device-metrics
// override lives as long as the session) and takes commands over a local HTTP port:
// POST /cmd with JSON {op, ...}. Adapted from openui-excel's video/capture/daemon.mjs.
import http from 'http';
import fs from 'fs';
import {target, sleep} from './cdp.mjs';

const CSS = fs.readFileSync(new URL('./hide.css', import.meta.url), 'utf8');
const pg = await target(process.env.APP || '127.0.0.1:3417');
await pg.send('Page.enable');
await pg.send('Emulation.setDeviceMetricsOverride', {width: 1920, height: 1080, deviceScaleFactor: 2, mobile: false});
const hide = () => pg.evaluate(`(() => { let s=document.getElementById('cr-hide'); if(!s){s=document.createElement('style'); s.id='cr-hide'; document.head.appendChild(s);} s.textContent=${JSON.stringify(CSS)}; return 'ok'; })()`);
await hide();

let rec = null;
let mouse = {x: 960, y: 600};
const now = () => Date.now() / 1000;
const log = (o) => { if (rec) fs.appendFileSync(`${rec.dir}/events.jsonl`, JSON.stringify({t: now(), ...o}) + '\n'); };

pg.on('Page.screencastFrame', (p) => {
  pg.send('Page.screencastFrameAck', {sessionId: p.sessionId}).catch(() => {});
  if (!rec) return;
  const n = rec.n++;
  fs.writeFileSync(`${rec.dir}/f${String(n).padStart(6, '0')}.jpg`, Buffer.from(p.data, 'base64'));
  fs.appendFileSync(`${rec.dir}/frames.txt`, `${n} ${p.metadata.timestamp}\n`);
});

const ease = (k) => (k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2);
async function mouseTo(x, y, buttons = 0) {
  await pg.send('Input.dispatchMouseEvent', {type: 'mouseMoved', x, y, button: buttons ? 'left' : 'none', buttons});
  mouse = {x, y};
}
async function glide(x, y, ms, buttons = 0) {
  const steps = Math.max(1, Math.round(ms / 40));
  const from = {...mouse};
  for (let i = 1; i <= steps; i++) {
    const e = ease(i / steps);
    await mouseTo(from.x + (x - from.x) * e, from.y + (y - from.y) * e, buttons);
    await sleep(ms / steps);
  }
}
async function click(x, y, ms = 600, label = '') {
  log({type: 'glide', from: mouse, to: {x, y}, dur: ms / 1000, label});
  await glide(x, y, ms);
  log({type: 'press', x, y, label});
  await pg.send('Input.dispatchMouseEvent', {type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1});
  await sleep(90);
  await pg.send('Input.dispatchMouseEvent', {type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1});
}
// press at (x, y), drag to (x2, y2) over ms, release
async function drag(x, y, x2, y2, ms = 900, label = '') {
  log({type: 'glide', from: mouse, to: {x, y}, dur: 0.5, label: label + ':to'});
  await glide(x, y, 500);
  log({type: 'press', x, y, label});
  await pg.send('Input.dispatchMouseEvent', {type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1});
  await sleep(120);
  log({type: 'glide', from: {x, y}, to: {x: x2, y: y2}, dur: ms / 1000, label: label + ':drag', held: true});
  await glide(x2, y2, ms, 1);
  await sleep(120);
  await pg.send('Input.dispatchMouseEvent', {type: 'mouseReleased', x: x2, y: y2, button: 'left', buttons: 0, clickCount: 1});
  log({type: 'release', x: x2, y: y2, label});
}
const KEYS = {
  Enter: {key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r'},
  Escape: {key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27},
  ArrowDown: {key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40},
  ArrowUp: {key: 'ArrowUp', code: 'ArrowUp', windowsVirtualKeyCode: 38},
  Backspace: {key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8},
};
async function key(name, modifiers = 0) {
  const k = KEYS[name] || {key: name, code: 'Key' + name.toUpperCase(), windowsVirtualKeyCode: name.toUpperCase().charCodeAt(0)};
  log({type: 'key', key: name, modifiers});
  await pg.send('Input.dispatchKeyEvent', {type: k.text && !modifiers ? 'keyDown' : 'rawKeyDown', modifiers, ...k, text: modifiers ? undefined : k.text});
  await pg.send('Input.dispatchKeyEvent', {type: 'keyUp', modifiers, ...k});
}
async function type(text, cps = 18) {
  log({type: 'type', text});
  for (const ch of text) {
    await pg.send('Input.insertText', {text: ch});
    await sleep(1000 / cps * (ch === ' ' ? 1.4 : 0.8 + Math.random() * 0.4));
  }
}

const ops = {
  async eval({js}) { return pg.evaluate(js); },
  async hide() { return hide(); },
  async click({x, y, glide: ms, label}) { await click(x, y, ms, label); return 'ok'; },
  async drag({x, y, x2, y2, ms, label}) { await drag(x, y, x2, y2, ms, label); return 'ok'; },
  async move({x, y, ms = 500, label = ''}) { log({type: 'glide', from: mouse, to: {x, y}, dur: ms / 1000, label}); await glide(x, y, ms); return 'ok'; },
  async key({name, modifiers}) { await key(name, modifiers); return 'ok'; },
  async type({text, cps}) { await type(text, cps); return 'ok'; },
  async mark({id, ...rest}) { log({type: 'mark', id, ...rest}); return 'ok'; },
  async start({name}) {
    const dir = `${process.env.CAPTURE_DIR || '/tmp/cutroom-story/capture'}/${name}`;
    fs.rmSync(dir, {recursive: true, force: true}); fs.mkdirSync(dir, {recursive: true});
    rec = {dir, n: 0};
    log({type: 'start', mouse});
    await pg.send('Page.startScreencast', {format: 'jpeg', quality: 90, everyNthFrame: 1});
    return dir;
  },
  async stop() { await pg.send('Page.stopScreencast'); log({type: 'stop'}); const d = rec?.dir; rec = null; return d; },
  async shot({path, clip}) { const s = await pg.send('Page.captureScreenshot', {format: 'jpeg', quality: 85, ...(clip ? {clip: {...clip, scale: 1}} : {})}); fs.writeFileSync(path, Buffer.from(s.data, 'base64')); return path; },
  async wait({ms}) { await sleep(ms); return 'ok'; },
  async goto({url}) { await pg.send('Page.navigate', {url}); await sleep(1500); await hide(); return 'ok'; },
  async release() { await pg.send('Emulation.clearDeviceMetricsOverride'); return 'cleared'; },
  async quit() { setTimeout(() => process.exit(0), 100); return 'bye'; },
};

http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', async () => {
    try {
      const cmds = JSON.parse(body);
      const out = [];
      for (const c of Array.isArray(cmds) ? cmds : [cmds]) out.push(await ops[c.op](c));
      res.end(JSON.stringify(out.length === 1 ? out[0] : out));
    } catch (e) { res.statusCode = 500; res.end('ERR ' + e.message); }
  });
}).listen(9412, '127.0.0.1', () => console.log('daemon on 9412, pid', process.pid));
