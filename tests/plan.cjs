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
  await has('#plan', /RM2,490/); await has('#plan', /Slide a yellow point/);
  const drag = async (id, to) => { const l = p.locator('#p-' + id); await l.evaluate(e => e.scrollIntoView({ block: 'center' })); const x = await l.boundingBox(), dot = await p.locator(`#b-${id} .actual`).boundingBox(), u = +(await p.locator('#b-' + id).evaluate(e => e.style.getPropertyValue('--p')));
    await p.mouse.move(x.x + 14 + (x.width - 28) * u, x.y + 18); await p.mouse.down(); await p.mouse.move(x.x + 14 + (x.width - 28) * to, x.y + 18, { steps: 8 }); await p.mouse.up(); return dot; };
  const shot = async n => shots && p.screenshot({ path: `${shots}/${n}.png` });
  await drag('lifestyle', 1); await has('#t-lifestyle', /^\+RM2,500 \/ 2,500$/); await has('#plan', /Spending RM2,500 saves you RM275/);
  await drag('zakat', .5); await has('#t-zakat', /\+RM1,2\d\d/); await drag('gifts', .25); await has('#t-gifts', /\+RM1,8\d\d/);
  await drag('zakat', 0); await drag('gifts', 0); await has('#plan', /Spending RM2,500 saves you RM275/); // back to nothing planned
  // exact amount by typing, capped at what is left
  await p.locator('#b-medical button').click(); await p.fill('#planAmount', '99999'); await p.locator('#planAmount').blur(); assert.equal(await p.inputValue('#planAmount'), '10000'); await shot('p0'); await p.getByRole('button', { name: 'Done' }).click();
  await has('#plan', /RM1,290/); // 59,000 - 12,500 = 46,500 -> 600 + 690
  await p.locator('#p-sports').focus(); await p.keyboard.press('ArrowRight'); await has('#t-sports', /^\+RM10 \/ 1,000$/); await p.keyboard.press('ArrowLeft');
  const top = await p.locator('#plan').boundingBox(); assert.ok(top.y >= -1 && top.y < 760, 'tax figure stays on screen');
  const wide = async () => assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'sideways scroll'); await wide();
  await p.reload(); await has('#t-lifestyle', /\+RM2,500/);
  await p.locator('nav [data-tab=tax]').click(); await has('#heroTax', /RM2,490/); await p.locator('nav [data-tab=home]').click(); // real figures untouched
  // buying part of the plan moves it from planned to claimed
  await p.setInputFiles('#f-pick', { name: 'a.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') }); await p.fill('#d-amount', '1000.40'); await p.selectOption('#d-cat', 'life_books'); await p.locator('[data-act=save]').click(); await p.locator('dialog[open]').waitFor({ state: 'detached' });
  await has('#t-lifestyle', /^\+RM2,500 \/ 2,500$/); await drag('lifestyle', .7); await has('#t-lifestyle', /^\+RM1,7\d\d(\.\d\d)? \/ 2,500$/);
  const d1 = await p.locator('#b-lifestyle .actual').boundingBox(); await drag('lifestyle', .1); await has('#t-lifestyle', /^RM1,000\.40 \/ 2,500$/); // cannot go below what is claimed
  const d2 = await p.locator('#b-lifestyle .actual').boundingBox(); assert.equal(d1.x, d2.x); await drag('lifestyle', .8); await drag('medical', .15); await drag('zakat', .2);
  await p.waitForTimeout(4600); await p.locator('#p-sports').evaluate(e => e.scrollIntoView({ block: 'center' })); await shot('p1');
  await p.locator('[data-act=plan-reset]').click(); await has('#plan', /Slide a yellow/);
  await p.selectOption('#ya', '2027'); await has('#plan', /RM2,160/); // 59,000 - 3,000 = 56,000
  // business owner, dark mode, every bar
  await p.locator('nav [data-tab=tax]').click(); await p.locator('[data-act=about-you]').click(); await p.locator('[data-v=both]').click(); await p.locator('dialog [data-act=close]').last().click(); await p.fill('#sales', '80000'); await p.fill('#otherExpenses', '20000'); await p.locator('nav [data-tab=home]').click();
  await p.emulateMedia({ colorScheme: 'dark' }); await p.locator('[data-act=all-limits]').click(); await drag('biz_cost', .5); await has("#t-biz_cost", /^\+RM(39,[5-9]|40,[0-4])\d\d \/ 80,000$/); await wide(); await p.locator('#p-biz_cost').evaluate(e => e.scrollIntoView({ block: 'center' })); await shot('p2');
  // only one home loan relief can be planned
  await drag('housing_a', 1); await has('#t-housing_a', /\+RM7,000/); await drag('housing_b', 1); await has('#t-housing_b', /\+RM5,000/); await has('#t-housing_a', /^RM0 \/ 7,000$/);
  assert.deepEqual(await p.locator('.lim > button > b').evaluateAll(l => l.filter(e => e.scrollWidth > e.clientWidth).map(e => e.textContent)), [], 'names cut off');
  // widest normal case: every bar planned up to its limit, both years
  for (const y of ['2026', '2027']) { await p.selectOption('#ya', y); assert.deepEqual(await p.locator('.lim').evaluateAll(l => l.map(e => { const s = e.querySelector('small'), was = s.innerHTML, cap = s.textContent.split(' / ')[1], h = /\d/.test(cap) ? Math.round(parseFloat(cap.replace(/,/g, '')) ).toLocaleString('en-MY') : '10,000'; s.innerHTML = `<b>+RM${h}</b> / ${cap}`; const b = e.querySelector('button > b'), cut = b.scrollWidth > b.clientWidth; s.innerHTML = was; return cut && b.textContent; }).filter(Boolean)), [], y + ' names cut off'); }
  await p.locator('#b-prs').evaluate(e => e.scrollIntoView({ block: 'center' })); await shot('p3');
  await p.selectOption('#ya', '2025'); assert.equal(await p.locator('#plan').count(), 0); assert.equal(await p.locator('.lim input').count(), 0);
  await b.close(); srv.kill(); if (errors.length) { console.log(errors); process.exit(1); } console.log('planning: all passed');
})().catch(e => { console.error(e); srv.kill(); process.exit(1); });
