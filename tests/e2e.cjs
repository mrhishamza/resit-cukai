// Browser test on an emulated phone. Usage: node tests/e2e.cjs <photo folder> <screenshot folder>
const { chromium, devices } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert/strict');
const root = path.join(__dirname, '..'), [, , pics, shots] = process.argv;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.woff2': 'font/woff2' };
let clock = null; // lets a test move the server's date
const server = http.createServer((q, s) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html')); fs.readFile(f, (e, d) => { if (e) { s.writeHead(404); return s.end(); } let body = d; if (f.endsWith('config.js')) body = "export const GOOGLE_CLIENT_ID='test';"; s.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream', Date: clock || new Date().toUTCString() }); s.end(body); }); });
(async () => {
  await new Promise(r => server.listen(0, r)); const url = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch(), errors = [];
  const cx = await browser.newContext({ ...devices['Pixel 7'], locale: 'en-MY', timezoneId: 'Asia/Kuala_Lumpur' });
  // Fake Google Drive, kept in memory
  const files = new Map(); let n = 0;
  await cx.route('https://accounts.google.com/gsi/client', r => r.fulfill({ contentType: 'text/javascript', body: "window.google={accounts:{oauth2:{initTokenClient:o=>({requestAccessToken(){setTimeout(()=>o.callback({access_token:'t',expires_in:3600}),10)}})}}}" }));
  await cx.route('https://www.googleapis.com/**', async r => {
    const q = r.request(), u = new URL(q.url()), id = u.pathname.split('/files/')[1], h = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }, send = (b, status = 200) => r.fulfill({ status, headers: h, contentType: 'application/json', body: typeof b === 'string' || Buffer.isBuffer(b) ? b : JSON.stringify(b) });
    if (q.method() === 'OPTIONS') return send('');
    if (q.method() === 'GET' && !id) { const v = /value='([^']+)'/.exec(u.searchParams.get('q'))[1]; return send({ files: [...files].filter(([, f]) => f.meta.appProperties?.resitcukai === v).map(([id]) => ({ id })) }); }
    if (q.method() === 'GET') return files.has(id) ? send(files.get(id).body) : send({}, 404);
    if (q.method() === 'DELETE') { files.delete(id); return send('', 200); }
    if (q.method() === 'PATCH') { if (u.pathname.startsWith('/upload')) files.get(id).body = q.postDataBuffer(); return send({ id }); }
    const buf = q.postDataBuffer(), nid = 'f' + ++n;
    if (!u.pathname.startsWith('/upload')) { files.set(nid, { meta: JSON.parse(buf) }); return send({ id: nid }); }
    const s = buf.toString('latin1'), a = s.indexOf('\r\n\r\n') + 4, b = s.indexOf('\r\n--', a), c = s.indexOf('\r\n\r\n', b) + 4, d = s.lastIndexOf('\r\n--');
    files.set(nid, { meta: JSON.parse(buf.subarray(a, b)), body: buf.subarray(c, d) }); return send({ id: nid });
  });
  const open = async c => { const p = await c.newPage(); p.setDefaultTimeout(8000); p.on('pageerror', e => errors.push(e.message)); p.on('console', m => m.type() === 'error' && errors.push(m.text())); await p.goto(url); return p; };
  const shot = async (p, name) => shots && p.screenshot({ path: `${shots}/${name}.png` });
  const wide = async (p, where) => assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && (!document.querySelector('dialog[open]') || document.querySelector('dialog').scrollWidth <= innerWidth)), 'sideways scroll on ' + where);
  const has = (p, sel, re) => p.locator(sel).filter({ hasText: re }).first().waitFor();
  const ok = m => console.log('ok  ' + m);

  let p = await open(cx);
  await p.getByRole('heading', { name: 'Welcome to Resit Cukai' }).waitFor(); await p.fill('#salary', '6000'); await wide(p, 'welcome'); await shot(p, '1-welcome');
  await p.getByRole('button', { name: 'Start' }).click(); await has(p, '.hero', /Estimated tax/); ok('first run');

  const save = async () => { await p.getByRole('button', { name: 'Save receipt' }).click(); await p.locator('dialog[open]').waitFor({ state: 'detached' }); };
  const snap = async (name, expect) => {
    const t = Date.now(); await p.setInputFiles('#f-camera', path.join(pics, name + '.jpg')); await p.getByRole('heading', { name: 'Check your receipt' }).waitFor({ timeout: 15000 });
    const got = { amount: await p.inputValue('#d-amount'), date: await p.inputValue('#d-date'), shop: await p.inputValue('#d-shop'), cat: await p.inputValue('#d-cat') };
    assert.deepEqual({ amount: +got.amount, date: got.date, cat: got.cat }, expect); ok(`read ${name} in ${((Date.now() - t) / 1000).toFixed(1)}s: ${JSON.stringify(got)}`); await wide(p, name);
  };
  await snap('book', { amount: 129.4, date: '2026-03-14', cat: 'life_books' });
  await has(p, '#verdict', /Yes, you can claim this/); await shot(p, '2-yes'); await save();
  await snap('dent', { amount: 330, date: '2026-06-02', cat: 'med_dental' });
  await has(p, '#verdict', /One question first/); await p.locator('[data-act=ans]').first().click(); await has(p, '#verdict', /RM330 counts/); await save();
  await snap('food', { amount: 17.7, date: '2026-11-21', cat: 'x_food' });
  await has(p, '#verdict', /No, this cannot be claimed/); await shot(p, '3-no'); await save();
  await snap('hard', { amount: 510, date: '2026-01-05', cat: 'childcare' }); await p.locator('[data-act=close]').click(); await p.locator('dialog[open]').waitFor({ state: 'detached' });
  // photo fails to read -> typed by hand, over the limit
  await p.setInputFiles('#f-pick', { name: 'a.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') });
  await p.fill('#d-amount', '3000'); await p.fill('#d-shop', '<b>Phone</b> Shop'); await p.selectOption('#d-cat', 'life_device'); await p.locator('[data-act=ans]').first().click();
  await has(p, '#verdict', /Part of this counts/); await shot(p, '4-part'); await save(); ok('PDF, part of the limit');
  await p.waitForTimeout(300); await shot(p, '5-home'); await wide(p, 'home');
  await p.locator('nav [data-tab=receipts]').click(); await p.locator('.row').nth(3).waitFor(); assert.equal(await p.locator('.row b b').count(), 0); await wide(p, 'receipts'); await shot(p, '6-receipts');
  await p.fill('#q', 'dent'); assert.equal(await p.locator('.row').count(), 1); await p.fill('#q', ''); ok('list and search');
  await p.locator('nav [data-tab=tax]').click(); await p.fill('#paid', '900'); await has(p, '#heroTax', /still to pay/); await p.reload(); await p.locator('nav [data-tab=tax]').click(); await has(p, '#heroTax', /still to pay/); await has(p, '#heroTax', /Form BE/); await wide(p, 'tax'); await shot(p, '7-tax');
  const tx = await p.locator('main').innerText(); assert.match(tx, /Still to pay|Refund to you/);
  // 72,000 - 9,000 - 4,000 EPF - 2,500 lifestyle - 330 dental = 56,170 -> 1,500 + 6,170 x 11% = 2,178.70
  assert.match(tx, /RM56,170/); assert.match(tx, /RM2,178\.70/); ok('tax sum matches the hand calculation');
  await p.evaluate(() => document.querySelector('.band.here').scrollIntoView({ block: 'center' })); await shot(p, '8-bands');

  // backup file round trip
  await p.locator('nav [data-tab=receipts]').click(); const [dl] = await Promise.all([p.waitForEvent('download'), p.locator('main [data-act=export]').click()]); const zipFile = path.join(require('os').tmpdir(), 'rc-test.zip'); await dl.saveAs(zipFile);
  require('child_process').execFileSync('python3', ['-I', '-c', 'import zipfile,sys;z=zipfile.ZipFile(sys.argv[1]);assert z.testzip() is None;assert "receipts.csv" in z.namelist();assert len(z.namelist())==6', zipFile]); ok('ZIP opens in another program');
  // Drive sync
  await p.locator('nav [data-tab=more]').click(); await p.locator('summary', { hasText: 'Backup' }).click(); await p.locator('[data-act=sync]').click(); await p.getByText('4 receipts backed up to Google Drive.').waitFor(); await shot(p, '9-more');
  const count = v => [...files.values()].filter(f => f.meta.appProperties?.resitcukai?.startsWith(v)).length; assert.equal(count('r-'), 4); ok('Drive backup');
  // offline
  await p.evaluate(() => navigator.serviceWorker.ready); await p.waitForTimeout(6000); await cx.setOffline(true); await p.reload(); await p.locator('.hero').waitFor(); await has(p, '.hero', /2026/);
  await snap('book', { amount: 129.4, date: '2026-03-14', cat: 'life_books' }); await has(p, '#dupe', /already saved/); await p.locator('[data-act=close]').click(); await cx.setOffline(false); ok('works offline, reader included; duplicate spotted');
  // restore on an empty phone
  const cx3 = await browser.newContext({ ...devices['Pixel 7'] }); const p3 = await open(cx3); await p3.locator('[data-act=start]').click(); await p3.setInputFiles('#f-restore', zipFile); await p3.getByText('4 receipts restored.').waitFor(); ok('restore on a new phone');
  // 7 years: phone clock ahead but server says 2026 -> nothing deleted; both 2035 -> deleted here and on Drive
  await p.clock.setFixedTime(new Date('2035-01-02T04:00:00Z')); await p.reload(); await p.locator('.hero').waitFor(); assert.equal(await p.evaluate(async () => (await (await import('./js/store.js')).store.receipts()).length), 4); ok('wrong phone clock deletes nothing');
  clock = 'Tue, 02 Jan 2035 04:00:00 GMT'; await p.reload(); await p.getByText('4 old receipts were deleted').waitFor(); assert.equal(await p.evaluate(async () => (await (await import('./js/store.js')).store.receipts()).length), 0);
  await p.locator('nav [data-tab=more]').click(); await p.locator('summary', { hasText: 'Backup' }).click(); await p.locator('[data-act=sync]').click(); await p.getByText('0 receipts backed up').waitFor(); assert.equal(count('r-'), 0); ok('deleted after 7 years, on the phone and on Drive');
  await browser.close(); server.close(); if (errors.length) { console.log('PAGE ERRORS', errors); process.exit(1); } console.log('all passed');
})().catch(e => { console.error(e); process.exit(1); });
