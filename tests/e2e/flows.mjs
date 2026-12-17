import { chromium } from 'playwright';
// Usage: node tests/e2e/mock-llm.mjs /tmp/llm.log & npm run dev & node tests/e2e/flows.mjs
const settingsJson = JSON.stringify({ mind: { kind: 'cloud', provider: 'custom', model: 'mock', key: '', baseUrl: 'http://localhost:8787/v1' }, voice: { kind: 'neural', voice: 'am_michael' }, hearing: 'local', handsFree: false, rate: 1 });
const BASE = process.env.BASE_URL ?? 'http://localhost:5173/';
const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream','--autoplay-policy=no-user-gesture-required','--use-angle=swiftshader','--enable-unsafe-swiftshader'],
  ...(process.env.HTTPS_PROXY ? { proxy: { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } } : {}) });
const p = await (await b.newContext({ viewport: { width: 1280, height: 720 }, permissions: ['microphone'] })).newPage();
const t0 = Date.now(); const ts = () => ((Date.now() - t0) / 1000).toFixed(1).padStart(6);
p.on('pageerror', (e) => console.log(ts(), 'PAGEERROR', e.message));
await p.addInitScript((s) => localStorage.setItem('noema.settings.v1', s), settingsJson);
await p.goto(BASE); await p.waitForTimeout(1500); await p.click('.wake-btn');
const st = () => p.evaluate(() => ({ mood: window.noema.conductor.state, cap: document.querySelector('.captions.visible .cap-line')?.textContent ?? '', toast: [...document.querySelectorAll('.toast')].map(t => t.textContent).join(' | '), hist: window.noema.conductor.history.map(m => m.role[0] + ':' + m.content.slice(0, 40)) }));
const waitMood = async (m, ms = 90000) => { await p.waitForFunction((m) => window.noema.conductor.state === m, m, { timeout: ms }); };
const say = async (t) => { await p.keyboard.press('/'); await p.fill('#composer-input', t); await p.press('#composer-input', 'Enter'); };
const check = (name, ok, info) => console.log(ts(), ok ? 'PASS' : 'FAIL', name, info ? JSON.stringify(info) : '');

await waitMood('idle', 120000); await waitMood('speaking'); await p.waitForTimeout(600); await p.keyboard.press('Escape'); await p.waitForTimeout(500);
{ const s0 = await st(); const dock = await p.locator('.dock').isVisible(); check('interrupting the greeting -> idle, dock usable', s0.mood === 'idle' && dock, { ...s0, dock }); }

await say('Tell me about Mars'); await waitMood('thinking', 5000); check('typed input -> thinking', true);
await waitMood('speaking'); await p.waitForTimeout(1500); await p.keyboard.press('Escape');
await p.waitForTimeout(400); let s = await st(); check('Esc interrupts speech -> idle', s.mood === 'idle', s);
check('memory keeps only what was heard, once', /—$/.test(s.hist.at(-1) ?? '') && s.hist.filter(h => h.startsWith('a:')).length === 1, s.hist);

await say('Make an ERROR please'); await p.waitForTimeout(2500); s = await st(); check('401 -> error toast, idle, user turn rolled back', s.mood === 'idle' && /rejected the API key/.test(s.toast) && !s.hist.some(h => /ERROR/.test(h)), s);

await say('Now STALL forever'); await waitMood('thinking', 5000); await p.waitForTimeout(23000); s = await st(); check('stall -> watchdog notice, idle', s.mood === 'idle' && /stopped responding/.test(s.toast), s);

await say('One more about Mars'); await waitMood('speaking'); await p.evaluate(() => document.activeElement.blur()); await p.keyboard.press('Space'); await p.waitForTimeout(500); s = await st(); check('Space while speaking -> barge-in listening', s.mood === 'listening', s);
await p.keyboard.press('Space'); await p.waitForTimeout(300); s = await st(); check('Space again -> stop listening', s.mood === 'idle', s);

await p.click('[aria-label=Conversation]'); await p.waitForTimeout(700); const n = await p.locator('.tx').count(); check('transcript lists turns', n >= 3, { n });
await p.click('.text-btn'); await p.waitForTimeout(300); check('forget clears transcript', (await p.locator('.tx').count()) === 0);
await b.close();
