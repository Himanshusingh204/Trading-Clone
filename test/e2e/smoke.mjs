// Browser smoke test: npm run e2e. Builds nothing; run `npx vite build` first. Needs internet and Edge or Chrome.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeBackup } from '../../shared/backup.ts';
import { createApp } from '../../server/app.ts';

const browser = [process.env.BROWSER_PATH,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find((p) => p && existsSync(p));
assert.ok(browser, 'No Edge or Chrome found. Set BROWSER_PATH.');

const app = createApp({ root: fileURLToPath(new URL('../../dist', import.meta.url)), provider: 'yahoo' });
await new Promise((done) => app.listen(0, '127.0.0.1', done));
const url = `http://127.0.0.1:${app.address().port}/`;

const port = 9400 + Math.floor(Math.random() * 400);
const profile = await mkdtemp(join(tmpdir(), 'sangam-e2e-'));
const child = spawn(browser, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let target;
for (let i = 0; i < 100 && !target; i++) {
  await sleep(200);
  target = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json()).then((l) => l.find((t) => t.type === 'page'), () => null);
}
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0;
const waiting = new Map();
const errors = [];
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.id) return waiting.get(m.id)?.(m);
  if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description);
};
const send = (method, params = {}) => new Promise((res) => {
  waiting.set(++id, (m) => res(m.result));
  ws.send(JSON.stringify({ id, method, params }));
});
const run = async (code) => {
  const r = await send('Runtime.evaluate', { expression: `(async () => { const $ = (s) => document.querySelector(s); ${code} })()`, awaitPromise: true, returnByValue: true });
  assert.ok(!r.exceptionDetails, r.exceptionDetails?.exception?.description);
  return r.result.value;
};
/** Waits for something to become true instead of guessing how long a network call takes. */
const until = async (what, code) => {
  for (let i = 0; i < 120; i++) {
    if (await run(`return !!(${code});`)) return;
    await sleep(250);
  }
  assert.fail(`Timed out: ${what}`);
};
const click = (selector) => run(`$(${JSON.stringify(selector)}).click();`);

try {
  await send('Runtime.enable');
  for (const [width, mobile] of [[1366, false], [390, true]]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile });
    await send('Page.navigate', { url });
    await until('first price', `$('#quote b') && $('#charts canvas') && $('#plan .verdict')`);
    assert.equal(await run('return document.documentElement.scrollWidth - innerWidth;'), 0, `sideways scroll at ${width}px`);
  }
  await send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 800, deviceScaleFactor: 1, mobile: false });
  await until('call above the chart', `/BUY|SELL|WAIT/.test($('#call-body .badge')?.textContent)`);
  await run(`const pick = $('#call-rule'); pick.value = 'ob'; pick.dispatchEvent(new Event('change'));`);
  await until('the SMC tab follows the strip', `$('#smc select')?.value === 'ob'`);
  await run(`const pick = $('#smc select'); pick.value = 'all'; pick.dispatchEvent(new Event('change'));`);
  await until('the strip follows the SMC tab', `$('#call-rule').value === 'all' && $('#call-body .trend')`);
  assert.equal(await run(`return document.querySelectorAll('#plan .checklist li').length;`), 5);
  await run(`[...document.querySelectorAll('#plan .views button')].find((b) => b.textContent === 'See 4h').click();`);
  await until('4h view from the Signal tab', `$('#tfs [data-tf="240"]').getAttribute('aria-pressed') === 'true'`);
  await run(`[...document.querySelectorAll('#plan .views button')].find((b) => b.textContent === 'Entry on 15m').click();`);

  await click('[data-market=GL]');
  await until('coin from Binance', `$('#quote')?.textContent.includes('Binance')`);
  // Coins trade all day, so the candle countdown must be ticking whenever this runs.
  await until('candle countdown', `/\\d\\d:\\d\\d/.test($('.tile .countdown')?.textContent)`);
  const before = await run(`return $('.tile .countdown').textContent;`);
  await sleep(2100);
  assert.notEqual(await run(`return $('.tile .countdown').textContent;`), before);
  await run(`$('#symbol').value = 'gold'; $('#search').requestSubmit();`);
  await until('search by everyday name', `$('#quote')?.textContent.includes('Gold')`);
  await click('[data-market=IN]');
  await until('back to India', `$('#quote')?.textContent.includes('NIFTY')`);

  // Dragging ends Auto; pressing it, or a date range, puts the chart back.
  const auto = () => run(`return $('#charts .locate').getAttribute('aria-pressed');`);
  const drag = async () => {
    const { x, y } = await run(`const r = $('#charts .canvas').getBoundingClientRect(); return { x: r.left + 300, y: r.top + 120 };`);
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 });
    for (let i = 1; i <= 8; i++) await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x + i * 40, y: y + i * 10, button: 'left', buttons: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x + 320, y: y + 80, button: 'left', clickCount: 1 });
  };
  assert.equal(await auto(), 'true');
  await drag();
  assert.equal(await auto(), 'false', 'dragging turns Auto off');
  await click('#charts .locate');
  assert.equal(await auto(), 'true', 'Auto is back on');
  await run(`[...document.querySelectorAll('#ranges button')].find((b) => b.textContent === '5D').click();`);
  assert.equal(await run(`return $('#ranges [aria-pressed=true]').textContent + $('#tfs [aria-pressed=true]').dataset.tf;`), '5D30');
  await click('#tfs [data-tf="15"]');
  assert.equal(await run(`return $('#ranges [aria-pressed=true]');`), null, 'another timeframe ends the date range');
  // Times follow the chosen clock everywhere.
  const shownAt = () => run(`return $('#quote .origin').textContent;`);
  const clock = (id) => run(`const pick = $('#clock'); pick.value = '${id}'; pick.dispatchEvent(new Event('change'));`);
  await click('[data-market=US]');
  await until('a US stock', `/\\d\\d:\\d\\d/.test($('#quote .origin')?.textContent) && $('#clock').options[1].text.includes('New York')`);
  const mine = await shownAt();
  await clock('exchange');
  // On a computer that is itself on New York time both are the same.
  if (Math.abs(new Date() - new Date(new Date().toLocaleString('en-US', { timeZone: 'America/New_York' }))) > 60_000) assert.notEqual(await shownAt(), mine, 'exchange time');
  await clock('mine');
  assert.equal(await shownAt(), mine);
  // An empty filtered list says why.
  await run(`[...document.querySelectorAll('#watch .check input')].find((b) => b.parentElement.textContent.includes('Show only')).click();`);
  await until('filtered list answers', `$('#watch .watch-row:not([hidden])') || /normal|No Buy/.test($('#watch').textContent)`);
  await run(`[...document.querySelectorAll('#watch .check input')].find((b) => b.parentElement.textContent.includes('Show only')).click();`);
  await click('[data-market=IN]');
  await until('India after the clock test', `$('#quote')?.textContent.includes('NIFTY')`);

  await click('#compare');
  await until('six charts', `document.querySelectorAll('#charts .tile').length === 6`);
  await click('#compare');
  await click('#replay');
  await until('replay bar', `!$('#player').hidden`);
  assert.equal(await run(`return getComputedStyle($('#quote')).visibility;`), 'hidden', 'replay must hide the live price');
  assert.equal(await run(`return [...document.querySelectorAll('.side .trades')].every((t) => getComputedStyle(t).visibility === 'hidden') && $('#tradebar').hidden;`), true, 'replay must hide how trades ended');
  await click('#stop-replay');
  await click('#tvmode');
  await until('TradingView mode', `$('.stage.tv-on')`);
  await click('#tvmode');

  // The exit plan from Settings reaches the strip, the SMC rules and the back-test.
  const exitPlan = (id) => run(`const pick = $('#exit'); pick.value = '${id}'; pick.dispatchEvent(new Event('change'));`);
  await exitPlan('full');
  await until('strip names the exit plan', `$('#call-note').textContent.includes('Hold for 1:3')`);
  assert.equal(await run(`return $('#call-body').textContent.includes('Target 1') || $('#planner').textContent.includes('close half');`), false);
  assert.equal(await run(`return $('#smc').textContent.includes('leave the stop where it is');`), true);
  await exitPlan('half');
  await until('strip follows back', `$('#call-note').textContent.includes('Close half early')`);

  await click('.tabs [data-view=smc]');
  await until('SMC setup', `$('#smc-setup .card')`);
  await run(`[...document.querySelectorAll('#smc button')].find((b) => b.textContent.startsWith('Test on')).click();`);
  await until('SMC back-test', `document.querySelectorAll('#smc tbody tr').length === 6`);
  assert.equal(await run(`return document.querySelectorAll('#smc-map .smc-map').length;`), 3, 'SMC map for 4h, 1h and 15m');
  await run(`const pick = $('#marks'); pick.value = 'all'; pick.dispatchEvent(new Event('change'));`);
  await run(`$('#smc [data-layer=smc]').click();`);
  assert.equal(await run(`return $('#toggles [data-layer=smc]').checked || localStorage.getItem('marks').includes('smc');`), false, 'the SMC layer switch is shared and saved');
  await run(`$('#toggles [data-layer=smc]').click();`);
  await click('.tabs [data-view=planner]');
  await until('what-if cards', `document.querySelectorAll('.scenario').length === 2`);
  await run(`document.querySelectorAll('.checks input').forEach((b) => b.click());`);
  await click('.nav [data-view=test]');
  // Opening the tab is enough; no button has to be pressed first.
  await until('past test result', `$('#test .skipped')`);
  await run(`const pick = $('#exit'); pick.value = 'full'; pick.dispatchEvent(new Event('change')); pick.value = 'half'; pick.dispatchEvent(new Event('change'));`);
  await until('past test again after a change', `$('#test .skipped')`);
  await run(`[...document.querySelectorAll('#test button')].find((b) => b.textContent === 'Test this list').click();`);
  await until('whole list result', `$('#test').textContent.includes('Symbols that made money') && $('#test .exits')`);
  // A coin trades all day, so its test always holds trades to open, step through and close.
  await run(`localStorage.setItem('cost:GL', '0.05');`);
  await click('[data-market=GL]');
  await until('coin trades', `$('#quote').textContent.includes('Binance') && document.querySelectorAll('#test .trade-row').length > 1`);
  assert.match(await run(`return $('#test .trade-row').textContent;`), /Entry.*Exit.*Stop \/ target.*Why it (bought|sold).*Why the stop was there.*How it ended/);
  // Filters narrow the list, ticking works on all of it, and the ticked trades open one after another.
  const sells = await run(`const pick = [...document.querySelectorAll('#test .filters select')].find((s) => s.parentElement.textContent.startsWith('Direction')); pick.value = 'short'; pick.dispatchEvent(new Event('change')); return [...document.querySelectorAll('#test .trade-open b:first-child')].filter((b) => /^(Buy|Sell)$/.test(b.textContent)).map((b) => b.textContent);`);
  assert.ok(sells.every((w) => w === 'Sell'), 'direction filter');
  await run(`const clear = [...document.querySelectorAll('#test .trade-list button')].find((b) => b.textContent === 'Clear filters'); if (!clear.hidden) clear.click();`);
  await click('#test .trade-list > .check input');
  assert.match(await run(`return $('#test .bulk').textContent;`), /\d+ selected.*won, average.*See on chart.*Save as CSV/);
  await click('#test .bulk .primary');
  assert.match(await run(`return $('#tradebar').textContent;`), /Past trade 1 of \d+.*Why it/);
  await click('#tradebar [title=Close]');
  await run(`[...document.querySelectorAll('#test .bulk button')].at(-1).click();`);
  assert.equal(await run(`return $('#test .bulk').hidden;`), true);
  // The reversal rule drives every page too, and says plainly that it lost in testing.
  await run(`const pick = $('#call-rule'); pick.value = 'reversal'; pick.dispatchEvent(new Event('change'));`);
  await until('reversal rule', `$('#smc .notice')?.textContent.includes('lost money') && $('#call-note').textContent.includes('reversal') && document.querySelectorAll('#plan .checklist li').length === 4`);
  await run(`const pick = $('#call-rule'); pick.value = 'all'; pick.dispatchEvent(new Event('change'));`);
  await until('trades again', `document.querySelectorAll('#test .trade-row').length > 1`);
  // Several stocks at once: add two from a ready-made list, then undo.
  await run(`const pick = $('#watch > select'); pick.value = 'Crypto'; pick.dispatchEvent(new Event('change'));`);
  await run(`[...document.querySelectorAll('#watch button')].find((b) => b.textContent === 'Select several').click();`);
  await click('#watch .bulk input');
  assert.match(await run(`return $('#watch .bulk').textContent;`), /14 selected.*Add to my list/);
  await click('#watch .bulk .primary');
  await until('coins added', `JSON.parse(localStorage.getItem('watch')).GL.includes('XLM-USD')`);
  await click('.toast .undo');
  await until('undone', `!JSON.parse(localStorage.getItem('watch')).GL.includes('XLM-USD')`);
  await click('#test .trade-open');
  assert.match(await run(`return $('#tradebar').textContent;`), /Past trade (\d+) of \1: (Buy|Sell)/);
  await click('#tradebar [title="Earlier trade"]');
  assert.match(await run(`return $('#tradebar').textContent;`), /In .* at .*Out .* at /);
  await click('#tradebar [title=Close]');
  assert.equal(await run(`return $('#tradebar').hidden;`), true);
  await click('[data-market=IN]');
  await until('India again', `$('#quote').textContent.includes('NIFTY')`);
  // A trade opens with its list still beside the chart; the full page and the tab are the same test.
  assert.equal(await run(`return document.body.dataset.view + !!$('#results #test') + !!$('.side').offsetWidth;`), 'resultstruetrue');
  await click('.nav [data-view=test]');
  assert.equal(await run(`return !!$('#test-page #test .skipped');`), true);
  // The live light and its list say what happened.
  await click('#live');
  await until('activity list', `/Opened|Checked/.test($('#happened').textContent)`);
  assert.match(await run(`return $('#live').textContent;`), /Live|Market closed|Prices are old|Updating/);
  await click('#live');
  await click('.nav [data-view=journal]');
  await until('practice page', `$('#journal').textContent.includes('Back up')`);
  assert.equal(await run(`return document.querySelectorAll('#journal .limits > div').length;`), 4, 'the four risk limits');
  await until('long test', `$('#journal').textContent.includes('The long test')`);
  // Back, Forward and a bookmarked address all lead to the right page.
  assert.equal(await run('return location.hash;'), '#/practice');
  await run('history.back();');
  await until('Back returns to the past test', `!$('#test-page').hidden && $('#journal-page').hidden`);
  await run('history.forward();');
  await until('Forward returns to practice', `!$('#journal-page').hidden`);
  await click('.nav [data-view=markets]');
  await until('market boards', `document.querySelectorAll('.board-row').length > 10`);
  await click('.nav [data-view=chart]');
  // The list and the panel can be put away and come back.
  await run(`if ($('#pane-side').getAttribute('aria-pressed') === 'false') $('#pane-side').click();`);
  await click('#pane-side');
  assert.equal(await run(`return $('.side').offsetWidth;`), 0);
  await click('#pane-side');
  assert.ok(await run(`return $('.side').offsetWidth > 250;`));
  await click('.nav [data-view=guide]');
  await until('guide page', `!$('#guide').hidden && $('main').hidden`);
  await click('[data-scroll=g-words]');
  await until('guide scrolls to a section', `$('#guide').scrollTop > 200`);
  await click('#guide [data-go=planner]');
  await until('guide button opens the planner', `!$('main').hidden && document.body.dataset.view === 'planner'`);

  // Restore a backup file, then check that an alert crossed while the app was closed fires on start.
  const backup = join(profile, 'backup.json');
  const alert = { id: '1', symbol: '^NSEI', price: 1, above: true };
  await writeFile(backup, makeBackup([['alerts', JSON.stringify([alert])]]));
  await click('.nav [data-view=journal]');
  await until('restore button', `$('#journal input[type=file]')`);
  await run('window.confirm = () => true;');
  const { root } = await send('DOM.getDocument', { depth: -1 });
  const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector: '#journal input[type=file]' });
  await send('DOM.setFileInputFiles', { nodeId, files: [backup] });
  await until('alert restored and fired', `$('#notice')?.textContent.includes('reached')`);

  // With no network, the old prices stay on screen and are labelled as old.
  await click('.nav [data-view=chart]');
  await until('prices back', `$('#quote b') && $('#plan .verdict')`);
  await send('Network.enable');
  await send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await click('#refresh');
  await until('failed refresh is said', `$('#notice').textContent.includes('Showing prices up to') && $('#quote b')`);
  await send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });

  // On a phone, tapping a stock opens its chart.
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 800, deviceScaleFactor: 1, mobile: true });
  await click('.dock [data-view=watch]');
  await until('phone list', `$('.watch-row .name')`);
  await click('.watch-row .name');
  await until('tapped stock opens the chart', `document.body.dataset.view === 'chart'`);
  await until('last trade on the strip', `$('#call-body .last-trade button') || !$('#call-body .last-trade')`);

  assert.deepEqual(errors, []);
  console.log('Browser smoke test passed.');
} finally {
  ws.close();
  child.kill();
  app.close();
}
process.exit(0);
