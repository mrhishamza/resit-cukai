import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { taxOn, compute, savedByReceipts, verdict, keepUntil, isExpired, limits, whatIf, assetAllowance, assetLastYear } from '../js/tax.js';
import { findDate, findTotal, findShop, suggest, parseReceipt } from '../js/parse.js';

const R = Object.fromEntries([2025, 2026, 2027].map(y => [y, JSON.parse(fs.readFileSync(new URL(`../rules/ya${y}.json`, import.meta.url)))]));
const rulesFor = y => R[y] || R[2027];
const emp = { work: 'employed', resident: true }, biz = { work: 'business', resident: true };
const run = (ya, profile, data, receipts = []) => compute({ rules: R[ya], rulesFor, profile, data, receipts });
let n = 0; const rc = (cat, amount, x = {}) => ({ id: 'r' + ++n, cat, amount, date: '2026-05-01', who: 'self', answer: true, ...x });

test('tax bands match published cumulative tax', () => {
  // LHDN 2023-2026 table: cumulative tax at each band edge
  for (const [ci, tax] of [[5000, 0], [20000, 150], [35000, 600], [50000, 1500], [70000, 3700], [100000, 9400], [400000, 84400], [600000, 136400], [2000000, 528400]])
    assert.equal(taxOn(ci, R[2026].bands), tax, String(ci));
  // Reported independently for RM1.5 million: RM388,400 for 2026 and RM397,600 for 2027
  assert.equal(taxOn(1500000, R[2026].bands), 388400);
  assert.equal(taxOn(1500000, R[2027].bands), 397600);
});
test('2027 gives up to RM800 from rates and more from the higher personal relief', () => {
  assert.equal(taxOn(150000, R[2026].bands) - taxOn(150000, R[2027].bands), 800);
  const d = { salary: 14500 };
  assert.ok(run(2026, emp, d).tax - run(2027, emp, d).tax > 1000);
});
test('salary example worked by hand', () => {
  // RM60,000 - 9,000 - EPF 4,000 = 47,000 -> 600 + 12,000 x 6% = 1,320
  const t = run(2026, emp, { salary: 5000 });
  assert.equal(t.chargeable, 47000); assert.equal(t.tax, 1320); assert.equal(t.band.rate, 6);
});
test('RM400 rebate, spouse rebate and zakat', () => {
  // RM42,000 - 9,000 - 4,000 = 29,000 -> 150 + 270 = 420, less 400
  assert.equal(run(2026, emp, { salary: 3500 }).tax, 20);
  assert.equal(run(2026, { ...emp, married: true, spouseIncome: false }, { salary: 3500 }).tax, 0);
  assert.equal(run(2026, emp, { salary: 5000 }, [rc('zakat', 500, { answer: null })]).tax, 820);
  assert.equal(run(2026, emp, { salary: 5000 }, [rc('zakat', 9000)]).tax, 0);
});
test('limits: shared group limit and limit inside a limit', () => {
  const t = run(2026, emp, { salary: 8000 }, [rc('life_device', 2000), rc('life_books', 800, { date: '2026-06-01' }), rc('med_dental', 1500), rc('med_vaccine', 300)]);
  assert.equal(t.used.lifestyle, 2500); assert.equal(t.used.med_dental, 1000); assert.equal(t.used.medical, 1300); assert.equal(t.spending, 2500 + 1300 + 4000);
});
test('verdict: yes, part, full, no, needs an answer', () => {
  const input = { rules: R[2026], rulesFor, profile: emp, data: { salary: 8000 }, receipts: [rc('life_device', 2300)] };
  assert.equal(verdict(input, rc('life_books', 100)).state, 'yes');
  const p = verdict(input, rc('life_books', 500)); assert.equal(p.state, 'part'); assert.equal(p.counts, 200);
  assert.equal(verdict({ ...input, receipts: [rc('life_device', 2500)] }, rc('life_books', 50)).state, 'full');
  assert.equal(verdict(input, rc('x_food', 50)).state, 'no');
  assert.equal(verdict(input, rc('med_dental', 50, { answer: null })).state, 'check');
  assert.equal(verdict(input, rc('med_dental', 50, { answer: false })).state, 'no');
  assert.equal(verdict(input, rc('life_books', 50, { who: 'parent' })).state, 'no');
  assert.equal(verdict(input, rc('b_stock', 50)).state, 'no');
});
test('new 2027 items do not exist in 2026', () => {
  for (const id of ['life_ai', 'sport_shoes', 'med_postnatal', 'life_pet']) {
    assert.ok(!R[2026].categories.some(c => c.id === id)); assert.ok(R[2027].categories.some(c => c.id === id));
  }
  assert.ok(!R[2025].categories.some(c => c.id === 'tourism'));
});
test('donations stop at 10% of income', () => {
  assert.equal(run(2026, emp, { salary: 5000 }, [rc('don_approved', 9000)]).gifts, 6000);
});
test('business: half entertainment, business share, allowances, losses', () => {
  const t = run(2026, biz, { sales: 100000 }, [rc('b_stock', 20000), rc('b_entertain', 1000), rc('b_util', 1000, { share: 40 }), rc('a_ict', 5000)]);
  assert.equal(t.expenses, 20900); assert.equal(t.allowances, 3000); assert.equal(t.business, 76100);
  assert.equal(t.tax, taxOn(67100, R[2026].bands));
  const l = run(2026, { work: 'both', resident: true }, { salary: 5000, sales: 1000 }, [rc('b_stock', 11000), rc('a_ict', 5000)]);
  assert.equal(l.loss, 10000); assert.equal(l.chargeable, 37000); assert.equal(l.allowanceForward, 3000);
});
test('asset allowances add up to the full cost and stop', () => {
  for (const [id, last] of [['a_ict', 2027], ['a_vehicle', 2029], ['a_machine', 2031], ['a_office', 2033]]) {
    const a = rc(id, 10000); let sum = 0;
    for (let y = 2026; y < 2045; y++) sum += assetAllowance(R[2026], a, y);
    assert.equal(Math.round(sum), 10000, id); assert.equal(assetLastYear(R[2026], a), last, id);
    assert.ok(assetAllowance(R[2026], a, last) > 0); assert.equal(assetAllowance(R[2026], a, last + 1), 0);
  }
  assert.equal(assetAllowance(R[2026], rc('a_vehicle', 140000), 2026), 40000);
  assert.equal(assetAllowance(R[2026], rc('a_vehicle', 200000, { answer: false }), 2026), 20000);
});
test('small items stop at the yearly limit', () => {
  assert.equal(run(2026, biz, { sales: 90000 }, Array.from({ length: 12 }, () => rc('a_small', 2000))).allowances, 20000);
  assert.equal(verdict({ rules: R[2026], rulesFor, profile: biz, data: { sales: 9e4 }, receipts: [] }, rc('a_small', 2500)).state, 'no');
});
test('non-resident pays the flat rate with no reliefs', () => {
  assert.equal(run(2026, { work: 'employed', resident: false }, { salary: 5000 }, [rc('life_books', 500)]).tax, 18000);
});
test('planning: tax falls by the planned amount, limits hold, real figures stay', () => {
  const input = { rules: R[2026], rulesFor, profile: emp, data: { salary: 5000 }, receipts: [rc('life_books', 500)] }; // taxed income 46,500
  assert.deepEqual(whatIf(input, {}), { spend: 0, now: 1290, then: 1290, saves: 0, rate: 6 });
  assert.equal(whatIf(input, { lifestyle: 1000 }).saves, 60);
  assert.equal(whatIf(input, { lifestyle: 9999, sports: -5, nonsense: 100 }).spend, 2000);
  assert.equal(whatIf(input, { medical: 10000, lifestyle: 2000 }).then, 185); // 34,500 left: 585 less the RM400 rebate
  assert.equal(compute(input).tax, 1290);
  assert.equal(whatIf({ ...input, profile: { work: 'employed', resident: false } }, { lifestyle: 1000 }).saves, 0);
});
test('planning donations, zakat, EPF and business', () => {
  const input = { rules: R[2026], rulesFor, profile: emp, data: { salary: 5000 }, receipts: [] }, bar = (i, id) => limits(i).find(n => n.id === id); // tax 1,320 on 47,000
  assert.equal(bar(input, 'gifts').cap, 6000); assert.equal(whatIf(input, { gifts: 1000 }).saves, 60);
  assert.equal(bar(input, 'zakat').cap, 1320); assert.equal(whatIf(input, { zakat: 500 }).saves, 500); assert.equal(whatIf(input, { zakat: 9999 }).then, 0);
  // 2,500 off income first (1,170 left), so RM1,320 zakat can cancel only what remains
  assert.equal(whatIf(input, { zakat: 1320, lifestyle: 2500 }).then, 0);
  assert.equal(bar(input, 'epf').left, 0); assert.equal(bar({ ...input, profile: biz, data: { sales: 60000 } }, 'epf').left, 4000);
  assert.equal(whatIf(input, { don_library: 1000 }).saves, 60); assert.equal(bar(input, 'don_gov').cap, 60000);
  const b = { ...input, profile: biz, data: { sales: 60000, otherExpenses: 10000 } }; // 50,000 - 9,000 = 41,000 at 6%
  assert.deepEqual([bar(b, 'biz_cost').used, bar(b, 'biz_cost').cap], [10000, 60000]);
  assert.equal(whatIf(b, { biz_cost: 1000 }).saves, 60); assert.equal(whatIf(b, { biz_small: 2000 }).saves, 120);
  assert.ok(!bar(input, 'biz_cost') && !bar(input, 'socso'));
  assert.ok(bar(input, 'housing_a') && bar(input, 'housing_b'));
  const home = { ...input, data: { salary: 5000, manual: { housing_a: 1000 } } };
  assert.ok(bar(home, 'housing_a') && !bar(home, 'housing_b')); // only one can apply
  // extra costs shrink income, and with it the 10% donation limit
  assert.equal(compute({ ...b, extra: { expense: 20000, cappedGift: 5000 } }).gifts, 3000);
});
test('tax saved by receipts', () => {
  assert.equal(savedByReceipts({ rules: R[2026], rulesFor, profile: emp, data: { salary: 5000 }, receipts: [rc('life_books', 1000)] }), 60);
});
test('receipts are kept 7 years after the filing year, longer for assets and late filing', () => {
  const r = rc('life_books', 10), ctx = { rulesFor, years: {} };
  assert.equal(keepUntil(r, ctx), 2034);
  assert.equal(isExpired(r, '2034-12-31', ctx), false); assert.equal(isExpired(r, '2035-01-01', ctx), true);
  assert.equal(keepUntil(r, { rulesFor, years: { 2026: { filedYear: 2029 } } }), 2036);
  assert.equal(isExpired(r, '2040-01-01', { rulesFor, years: { 2026: { hold: true } } }), false);
  assert.equal(keepUntil(rc('a_vehicle', 9000), ctx), 2037);
});
test('reads shop, date and total from receipt text', () => {
  const t = `POPULAR BOOK CO. (M) SDN BHD (113825-U)\nLot 2, Mid Valley\nTAX INVOICE\nDate: 14/03/2026 15:22\nNOVEL  35.90\nPENCIL 4.50\nSUBTOTAL 40.40\nROUNDING 0.00\nTOTAL RM 40.40\nCASH 50.00\nCHANGE 9.60`;
  assert.deepEqual(parseReceipt(t, '2026-12-26'), { shop: 'POPULAR BOOK CO. (M) SDN BHD', date: '2026-03-14', amount: 40.4, sure: true });
  assert.equal(findTotal('JUMLAH BESAR\n1,234.50\nTUNAI 1300.00\nBAKI 65.50').amount, 1234.5);
  assert.equal(findTotal('Total Qty 3\nItem 12.00\nAMOUNT DUE 36.00\nTOTAL SAVINGS 99.00').amount, 36);
  assert.equal(findTotal('ITEM 12.00\nITEM 20.00').sure, false);
  assert.equal(findDate('Tarikh 5 Ogos 2026', '2026-12-26'), '2026-08-05');
  assert.equal(findDate('31/02/2026', '2026-12-26'), null); assert.equal(findDate('Exp 01/01/2030', '2026-12-26'), null);
  assert.equal(findShop('RESIT\nKLINIK PERGIGIAN SENYUM\nTel 03-1234'), 'KLINIK PERGIGIAN SENYUM');
});
test('suggests a sensible category', () => {
  const first = (t, y = 2026) => suggest(t, findShop(t), R[y].categories)[0]?.id;
  for (const [t, id] of [['POPULAR BOOK CO\nNOVEL 30.00', 'life_books'], ['KLINIK PERGIGIAN SENYUM\nSCALING 120.00', 'med_dental'], ['PETRONAS KAJANG\nRON95 40.00', 'x_fuel'], ['UNIFI BILL\nTM TECH internet 129.00', 'life_internet'], ['TADIKA CERIA\nYURAN 300.00', 'childcare'], ['DECATHLON\nBADMINTON RACKET 99.00', 'sport_gear'], ['PUSAT ZAKAT SELANGOR\nZAKAT 200.00', 'zakat'], ['RESTORAN ALI\nNASI LEMAK 9.00', 'x_food'], ['ZOO NEGARA\nENTRANCE TICKET 50.00', 'tourism']])
    assert.equal(first(t), id, t);
  assert.equal(first('OPENAI CHATGPT PLUS SUBSCRIPTION 90.00', 2027), 'life_ai');
});
