// scripts/browser_e2e_test.mjs
// Real Headless Google Chrome End-to-End Test via Chrome DevTools Protocol (zero deps!)
// Loads http://127.0.0.1:8915 in real Chrome, waits for all 7 BSIM4 ngspice-45.2 WASM circuits
// + gen2_tag.wasm to execute, clicks through the Gen2 Lab A & Lab B controls, verifies all die
// photos & SPICE oscilloscope canvases rendered non-blank traces, and asserts 0 console/JS errors!

import { spawn } from 'child_process';
import assert from 'assert/strict';

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9229;
const wait = (ms) => new Promise(r => setTimeout(r, ms));

const chrome = spawn(CHROME_PATH, [
  '--headless=new',
  '--disable-gpu',
  '--no-first-run',
  `--remote-debugging-port=${PORT}`,
  '--user-data-dir=C:\\Users\\jeffd\\AppData\\Local\\Temp\\opencode\\chrome-rfid-e2e',
  'about:blank',
], { stdio: 'ignore' });

let ws;
try {
  let targets;
  for (let i = 0; i < 40; i++) {
    try {
      targets = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
      if (targets.some(t => t.type === 'page')) break;
    } catch {}
    await wait(200);
  }
  const page = targets.find(t => t.type === 'page');
  assert.ok(page, 'Failed to attach to headless Chrome page target');

  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise(r => ws.addEventListener('open', r));

  let seq = 1;
  const pending = new Map();
  const errors = [];
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    if (m.method === 'Runtime.exceptionThrown') {
      errors.push('JS_EXCEPTION: ' + (m.params.exceptionDetails?.text || JSON.stringify(m.params.exceptionDetails)));
    }
    if (m.method === 'Console.messageAdded' && m.params.message.level === 'error') {
      errors.push('CONSOLE_ERR: ' + m.params.message.text);
    }
  });

  const send = (method, params = {}) => new Promise((res) => {
    const id = seq++;
    pending.set(id, res);
    ws.send(JSON.stringify({ id, method, params }));
  });
  const evalJs = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails));
    return r.result?.result?.value;
  };

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Console.enable');
  await send('Page.navigate', { url: 'http://127.0.0.1:8915' });

  // Wait up to 30s for all 7 live ngspice-45.2 WASM circuits + gen2_tag.wasm to complete in Chrome
  let state;
  for (let i = 0; i < 60; i++) {
    await wait(500);
    state = await evalJs(`(() => {
      const metas = ['01','02','03','04','05','06','07'].map(k => [k, document.getElementById('meta-' + k)?.textContent || '']);
      const done = metas.every(([,t]) => t.includes('solved') || t.includes('error') || t.includes('warning'));
      return {
        done,
        stSpice: document.getElementById('st-spice')?.textContent,
        stWasm:  document.getElementById('st-wasm')?.textContent,
        metas,
      };
    })()`);
    if (state?.done && state?.stWasm?.includes('READY')) break;
  }

  console.log('\n=== REAL HEADLESS CHROME E2E VERIFICATION ===');
  console.log(`Status badges: ngspice=${state.stSpice} | gen2_tag.wasm=${state.stWasm}`);
  for (const [k, txt] of state.metas) console.log(`  SPICE [${k}]: ${txt}`);

  assert.equal(state.stSpice, 'READY', 'ngspice WASM badge not READY');
  assert.ok(state.stWasm.includes('READY'), 'gen2_tag.wasm badge not READY');
  for (const [k, txt] of state.metas) {
    assert.ok(txt.includes('solved'), `SPICE circuit ${k} did not solve cleanly: ${txt}`);
  }

  // Click through real Gen2 Lab A sequence & multi-tag Lab B + verify die photos & rendered canvases
  const ui = await evalJs(`(() => {
    // 1) Toggle die inspector to Monza 4 and back to Monza R6
    document.getElementById('btn-die-m4').click();
    const m4Title = document.getElementById('die-region-title').textContent;
    document.getElementById('btn-die-r6').click();

    // 2) Step through full Gen2 Lab A sequence in real gen2_tag.wasm
    ['st-btn-sel','st-btn-query','st-btn-ack','st-btn-reqrn','st-btn-wr-low','st-btn-wr-ok','st-btn-lock','st-btn-qrep'].forEach(id => {
      document.getElementById(id).click();
    });

    // 3) Step multi-tag Lab B 10 slots
    for (let i = 0; i < 10; i++) document.getElementById('mt-btn-step').click();

    // 4) Run the 200-Tag Reader Interrogator instant sweep!
    document.getElementById('r200-btn-fast').click();

    const imgs = [...document.querySelectorAll('img')].map(img => ({
      src: img.getAttribute('src'), w: img.naturalWidth, h: img.naturalHeight
    }));
    const canvases = ['01','02','03','04','05','06','07'].map(k => {
      const c = document.getElementById('cv-sp-' + k);
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let lit = 0;
      for (let i = 0; i < d.length; i += 16) if (d[i] > 24 || d[i+1] > 28 || d[i+2] > 38) lit++;
      return { k, lit };
    });
    return {
      m4Title,
      imgs,
      canvases,
      laState: document.getElementById('la-state').textContent,
      laFlag:  document.getElementById('la-flag').textContent,
      laEpc:   document.getElementById('la-epc').textContent,
      laCrc:   document.getElementById('la-crc').textContent,
      mtSlots: document.getElementById('mt-slots').textContent,
      r200Read: document.getElementById('r200-read').textContent,
      r200Time: document.getElementById('r200-time').textContent,
      r200Tps:  document.getElementById('r200-tps').textContent,
      r200Eff:  document.getElementById('r200-eff').textContent,
      rtlBytes: document.getElementById('rtl-src').textContent.length,
    };
  })()`);

  for (const img of ui.imgs) {
    assert.ok(img.w > 100 && img.h > 100, `Image failed to load: ${JSON.stringify(img)}`);
  }
  for (const c of ui.canvases) {
    assert.ok(c.lit > 100, `SPICE canvas ${c.k} appears blank (lit=${c.lit})`);
  }
  assert.equal(ui.laState, 'READY');
  assert.ok(ui.laFlag.includes('B (1)') && ui.laFlag.includes('SL=1'));
  assert.ok(ui.laEpc.includes('0x7777') && ui.laEpc.includes('LOCKED'));
  assert.equal(ui.laCrc, '0x4439');
  assert.equal(ui.r200Read, '200 / 200', `Expected 200/200 tags read, got ${ui.r200Read}`);
  assert.equal(errors.length, 0, `Browser console/JS errors: ${errors.join(' | ')}`);

  console.log(`Images loaded (${ui.imgs.length}/4 visible): all naturalWidth > 100`);
  console.log(`SPICE canvases drawn (7/7):`, ui.canvases.map(c => `${c.k}:${c.lit}px`).join(', '));
  console.log(`Lab A (gen2_tag.wasm in Chrome): state=${ui.laState}, flag=${ui.laFlag}, epc=${ui.laEpc}, crc=${ui.laCrc}`);
  console.log(`Lab B (32-tag WASM after 10 slots): slots=${ui.mtSlots} | RTL viewer=${ui.rtlBytes} bytes`);
  console.log(`Lab C (200-Tag Interrogator in Chrome): read=${ui.r200Read}, time=${ui.r200Time}, rate=${ui.r200Tps}, eff=${ui.r200Eff}`);
  console.log(`Browser JS/Console errors: 0`);
  console.log('=== PASS: REAL CHROME BROWSER E2E VERIFIED 100%! ===\n');
} finally {
  try { ws?.close(); } catch {}
  try { chrome.kill(); } catch {}
}
