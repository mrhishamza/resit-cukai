// Browser test for the planning sliders. Usage: node tests/plan.cjs <screenshot folder>
const { chromium, devices } = require('playwright'), assert = require('assert/strict'), path = require('path'), shots = process.argv[2];
const port = 8123, srv = require('child_process').spawn('python3', ['-m', 'http.server', String(port)], { cwd: path.join(__dirname, '..'), stdio: 'ignore' });
(async () => {
  await new Promise(r => setTimeout(r, 700)); const b = await chromium.launch(), errors = [];
  const c = await b.newContext({ ...devices['Pixel 7'], viewport: { width: 360, height: 760 }, timezoneId: 'Asia/Kuala_Lumpur' }), p = await c.newPage(); p.setDefaultTimeout(6000);
  p.on('pageerror', e => errors.push(e.message)); p.on('console', m => m.type() === 'error' && errors.push(m.text()));
  await p.clock.setFixedTime(new Date('2026-12-26T04:00:00Z')); await p.goto(`http://localhost:${port}/`);
  const has = (sel, re) => p.locator(sel).filter({ hasText: re }).first().waitFor();
  await p.locator('[data-act=start]').click(); await has('#plan', /Add your income/);
  await p.locator('nav [data-tab=tax]').click(); await p.fill('#salary', '6000'); await p.locator('nav [data-tab=home]').click();
  // 72,000 - 9,000 - 4,000 = 59,000 -> 1,500 + 990 = 2,490
  await has('#plan', /RM2,490/); await has('#plan', /Move a bar/);
  // drag with a real pointer
  const s = p.locator('#p-lifestyle'); await s.scrollIntoViewIfNeeded(); const x = await s.boundingBox();
  await p.mouse.move(x.x + 15, x.y + x.height / 2); await p.mouse.down(); await p.mouse.move(x.x + x.width - 1, x.y + x.height / 2, { steps: 8 }); await p.mouse.up();
  assert.equal(await p.inputValue('#pn-lifestyle'), '2500'); await has('#plan', /Spending RM2,500 saves you RM275/);
  await p.fill('#pn-medical', '99999'); await p.locator('#pn-medical').blur(); assert.equal(await p.inputValue('#pn-medical'), '10000');
  // 59,000 - 12,500 = 46,500 -> 600 + 690 = 1,290
  await has('#plan', /RM1,290/); await p.locator('#p-sports').focus(); await p.keyboard.press('ArrowRight'); assert.equal(await p.inputValue('#pn-sports'), '10');
  const top = await p.locator('#plan').boundingBox(); assert.ok(top.y >= -1 && top.y < 760, 'tax figure stays on screen'); if (shots) await p.screenshot({ path: shots + '/p1.png' });
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'sideways scroll');
  await p.reload(); assert.equal(await p.inputValue('#pn-lifestyle'), '2500');
  await p.locator('nav [data-tab=tax]').click(); await has('#heroTax', /RM2,490/); await p.locator('nav [data-tab=home]').click(); // real figures untouched
  // buying part of the plan moves it from planned to claimed
  await p.setInputFiles('#f-pick', { name: 'a.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') }); await p.fill('#d-amount', '2000.40'); await p.selectOption('#d-cat', 'life_books'); await p.locator('[data-act=save]').click(); await p.locator('dialog[open]').waitFor({ state: 'detached' });
  assert.equal(await p.inputValue('#pn-lifestyle'), '499.6'); await has('#plan', /RM1,28\d/); await p.locator('#p-lifestyle').scrollIntoViewIfNeeded(); if (shots) await p.screenshot({ path: shots + '/p2.png' });
  await p.locator('[data-act=plan-reset]').click(); await has('#plan', /Move a bar/);
  await p.selectOption('#ya', '2027'); await has('#plan', /RM2,160/); assert.equal(await p.inputValue('#pn-lifestyle'), ''); if (shots) { await p.locator('#p-education').scrollIntoViewIfNeeded(); await p.emulateMedia({ colorScheme: 'dark' }); await p.fill('#pn-lifestyle', '1200'); await p.screenshot({ path: shots + '/p3.png' }); } // 59,000 - 3,000 = 56,000
  await p.selectOption('#ya', '2025'); assert.equal(await p.locator('#plan').count(), 0);
  await b.close(); srv.kill(); if (errors.length) { console.log(errors); process.exit(1); } console.log('planning: all passed');
})().catch(e => { console.error(e); srv.kill(); process.exit(1); });
