// Touch test: a plan moves only when its yellow point is dragged sideways. Usage: node tests/touch.cjs
const { chromium, devices } = require('playwright'), assert = require('assert/strict'), path = require('path');
const port = 8124, srv = require('child_process').spawn('python3', ['-m', 'http.server', String(port)], { cwd: path.join(__dirname, '..'), stdio: 'ignore' });
(async () => {
  await new Promise(r => setTimeout(r, 700)); const b = await chromium.launch(), c = await b.newContext({ ...devices['Pixel 7'], viewport: { width: 360, height: 760 } }), p = await c.newPage(), errors = [], bad = []; p.setDefaultTimeout(6000);
  p.on('pageerror', e => errors.push(e.message));
  await p.clock.setFixedTime(new Date('2026-12-26T04:00:00Z')); await p.goto(`http://localhost:${port}/`);
  await p.fill('#salary', '6000'); await p.locator('[data-act=start]').click(); await p.locator('dialog[open]').waitFor({ state: 'detached' });
  const cdp = await c.newCDPSession(p), send = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: x == null ? [] : [{ x, y }] });
  const swipe = async (x, y, dx, dy) => { await send('touchStart', x, y); for (let i = 1; i <= 12 && (dx || dy); i++) { await send('touchMove', x + dx * i / 12, y + dy * i / 12); await p.waitForTimeout(16); } await send('touchEnd'); await p.waitForTimeout(250); };
  // f = how far along the bar to touch, from 0 to 1
  const at = async f => { await p.locator('#p-sports').evaluate(e => e.scrollIntoView({ block: 'center' })); await p.waitForTimeout(80); const r = await p.locator('#p-sports').boundingBox(); return [r.x + 14 + (r.width - 28) * f, r.y + 18]; };
  const planned = async () => +((await p.innerText('#t-sports')).match(/\+RM([\d,]+)/)?.[1] || '0').replace(',', '');
  const still = async (name, f, dx, dy) => { const a = await planned(), y0 = await at(f).then(([x, y]) => p.evaluate(() => scrollY).then(async s => (await swipe(x, y, dx, dy), s))), z = await planned(); if (a !== z) bad.push(`${name}: moved from RM${a} to RM${z}`); return Math.abs(await p.evaluate(() => scrollY) - y0); };
  for (const round of ['nothing planned', 'RM500 planned']) {
    const f = round[0] === 'n' ? 0 : .5;
    await still(round + ', tap on the bar', .75, 0, 0); await still(round + ', tap on the point', f, 0, 0);
    await still(round + ', sideways swipe on the bar', .8, -60, 0); await still(round + ', small wobble on the point', f, 5, 0);
    if (await still(round + ', scroll from the bar', .75, 0, -150) < 50) bad.push(round + ': page did not scroll from the bar');
    if (await still(round + ', scroll from the point', f, 8, -150) < 50) bad.push(round + ': page did not scroll from the point');
    if (!f && !bad.length) { const [x, y] = await at(0); await swipe(x, y, 146, 0); const v = await planned(); if (v < 450 || v > 550) bad.push('drag gave RM' + v); await p.waitForTimeout(200); await p.reload(); assert.equal(await planned(), v); }
  }
  await b.close(); srv.kill(); if (bad.length || errors.length) { console.log(bad.concat(errors).join('\n')); process.exit(1); } console.log('touch: all passed');
})().catch(e => { console.error(e); srv.kill(); process.exit(1); });
