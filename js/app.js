import { store } from './store.js';
import { loadRules } from './rules.js';
import { compute, limits, whatIf, oneOf, savedByReceipts, verdict, eligibility, findCategory, keepUntil, isExpired, yaOf, sen } from './tax.js';
import { parseReceipt, suggest } from './parse.js';
import { prepare, read } from './image.js';
import { zip, unzip } from './zip.js';
import * as drive from './drive.js';

const $ = s => document.querySelector(s), view = $('#view'), sheet = $('#sheet');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const rm = (n, dp = 2) => (n < 0 ? '−' : '') + 'RM' + Math.abs(n).toLocaleString('en-MY', { minimumFractionDigits: dp && n % 1 ? dp : 0, maximumFractionDigits: dp });
const localDate = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const nice = s => new Date(s + 'T12:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const framed = self !== top;
const P = { home: '<path d="M4 11l8-7 8 7v9H4z"/><path d="M10 20v-6h4v6"/>', list: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>', cam: '<path d="M4 8h3l2-3h6l2 3h3v12H4z"/><circle cx="12" cy="13.5" r="3.5"/>', tax: '<path d="M5 20V10M12 20V4M19 20v-7"/>', more: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-5 4-7 8-7s7 2 8 7"/>', yes: '<path d="M5 13l5 5L20 7"/>', no: '<path d="M6 6l12 12M18 6L6 18"/>', part: '<path d="M12 7v6M12 17v.1"/><circle cx="12" cy="12" r="9.5"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>' };
P.full = P.part; P.check = '<path d="M9 9a3 3 0 1 1 4.5 2.6c-1 .6-1.5 1.2-1.5 2.4M12 17.5v.1"/><circle cx="12" cy="12" r="9.5"/>';
const icon = n => `<svg viewBox="0 0 24 24" aria-hidden="true">${P[n]}</svg>`;
const WHO = { self: 'Me', spouse: 'Husband or wife', child: 'Child', parent: 'Parent', grandparent: 'Grandparent' };

const S = { tab: 'home', ya: +localDate().slice(0, 4), receipts: [], tombs: [], years: {}, profile: { work: 'employed', resident: true }, settings: {}, plans: {}, q: '', draft: null };
let R, installPrompt = null, busy = false;

// ---------- data ----------
const rulesFor = y => R.pick(y);
const yearData = ya => S.years[ya] || { salary: S.years[Object.keys(S.years).filter(y => y < ya).sort().at(-1)]?.salary, manual: {} };
const input = ya => ({ rules: rulesFor(ya), rulesFor, profile: S.profile, data: yearData(ya), receipts: S.receipts });
const ctx = () => ({ rulesFor, years: S.years, keepYears: R.index.keepYears });
const saveProfile = () => store.set('profile', S.profile = { ...S.profile, updated: Date.now() });
const saveYear = (ya, patch) => { S.years[ya] = { ...yearData(ya), ...patch, updated: Date.now() }; return store.set('years', S.years); };
const saveSettings = patch => store.set('settings', S.settings = { ...S.settings, ...patch });
const fail = e => { console.error(e); toast(e?.name === 'QuotaExceededError' ? 'Your phone is out of storage space, so this was not saved.' : e?.message || 'Something went wrong. Please try again.'); };
let tt; const toast = m => { const t = $('#toast'); t.textContent = m; (sheet.open ? sheet : document.body).append(t); t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 4500); };

async function removeReceipts(list) {
  const tombs = [...S.tombs, ...list.map(r => ({ id: r.id, at: Date.now(), driveId: r.driveId }))];
  await store.remove(list, tombs);
  S.tombs = tombs; S.receipts = S.receipts.filter(r => !list.includes(r));
}
// Deletes receipts past their 7 years. Needs the date confirmed online, so a wrong phone clock can never wipe them.
async function purge() {
  if (!R.serverDate) return;
  const server = localDate(new Date(R.serverDate)), today = server < localDate() ? server : localDate();
  const old = S.receipts.filter(r => R.exact(yaOf(r)) || yaOf(r) < R.years[0] ? isExpired(r, today, ctx()) : false);
  if (!old.length) return;
  await removeReceipts(old);
  await saveSettings({ purged: { count: old.length, on: today } });
}

// ---------- screens ----------
const yearPick = () => { const y = new Set([...R.years, ...S.receipts.map(yaOf), S.ya]); return `<select id="ya" aria-label="Tax year">${[...y].sort().reverse().map(v => `<option ${v === S.ya ? 'selected' : ''}>${v}</option>`).join('')}</select>`; };
const ruleNote = () => { const r = rulesFor(S.ya); return !R.exact(S.ya) ? `<div class="note"><p>There are no rules for ${S.ya} yet, so the app is using ${r.ya} rules.</p></div>` : r.status !== 'in_force' ? `<div class="note"><p><b>${S.ya} rules are new.</b> ${esc(r.statusNote)}</p></div>` : ''; };

function notices() {
  const out = [], now = +localDate().slice(0, 4), soon = S.receipts.filter(r => !S.years[yaOf(r)]?.hold && keepUntil(r, ctx()) === now && localDate() >= `${now}-10-01`);
  if (framed) out.push('<p><b>This is a preview.</b> Try it with sample receipts. Anything you save here may disappear.</p>');
  if (S.settings.purged) out.push(`<p><b>${S.settings.purged.count} old receipt${S.settings.purged.count > 1 ? 's were' : ' was'} deleted</b> because the 7 years ended.</p><button class="link" data-act="ok-purged">OK</button>`);
  if (soon.length) out.push(`<p><b>${soon.length} receipt${soon.length > 1 ? 's' : ''} will be deleted after 31 Dec ${now}.</b> The 7 years end then. Save a backup first if you want to keep them.</p><button class="link" data-act="export">Save a backup</button>`);
  const fresh = R.years.at(-1);
  if (S.settings.seenRules && fresh > S.settings.seenRules) out.push(`<p><b>${fresh} tax rules have arrived.</b></p><button class="link" data-act="changes" data-ya="${fresh}">See what changed</button>`);
  const last = S.settings.backup || 0;
  if (!framed && S.receipts.length >= 5 && Date.now() - last > 30 * 864e5) out.push('<p><b>Back up your receipts.</b> They are only on this phone, so they are lost if the phone is.</p><button class="link" data-act="backup">Back up now</button>');
  else if (!framed && !matchMedia('(display-mode: standalone)').matches && !navigator.standalone && !S.settings.noInstall) out.push(`<p><b>Add this app to your home screen.</b> ${installPrompt ? '' : /iPhone|iPad/.test(navigator.userAgent) ? 'Tap Share, then “Add to Home Screen”. Without this, your iPhone may clear the receipts after 7 days without use.' : 'Open the browser menu and choose “Install” or “Add to Home screen”.'}</p>${installPrompt ? '<button class="link" data-act="install">Install</button>' : '<button class="link" data-act="no-install">Got it</button>'}`);
  return out.map(n => `<div class="note">${n}</div>`).join('');
}

// ---------- planning sliders ----------
const planOf = ya => S.plans[ya] || {};
const savePlan = () => store.set('plans', S.plans);
const stepOf = cap => cap > 30000 ? 100 : cap > 1500 ? 50 : 10;
const canPlan = () => S.ya >= +localDate().slice(0, 4) && S.profile.resident !== false;
function planHtml() {
  const w = whatIf(input(S.ya), planOf(S.ya)), income = compute(input(S.ya)).aggregate > 0;
  if (!income) return '<p>Add your income to see how your plans change your tax.</p><button class="link" data-tab="tax">Add my income</button>';
  const msg = !w.now ? 'You owe no tax at this income, so spending more would not save tax.' : !w.spend ? `Slide a yellow point to plan. Pay by 31 Dec ${S.ya} for it to count.`
    : `Spending ${rm(w.spend)} saves you ${rm(Math.round(w.now) - Math.round(w.then))} in tax.${w.then ? '' : ' Your tax is now RM0, so spending more would save nothing.'}`;
  return `<div class="pair"><span><small>Tax now</small><b>${rm(Math.round(w.now))}</b></span><span><small>With this plan</small><b>${rm(Math.round(w.then))}</b></span></div><p>${msg}</p>${w.spend ? '<button class="link" data-act="plan-reset">Clear my plan</button>' : ''}`;
}
const BARS = ['biz_cost', 'biz_small', 'lifestyle', 'medical', 'sports', 'parents', 'education', 'tourism', 'gifts', 'zakat'];
// Names short enough to stay on one line on a small phone.
const SHORT = { parents: 'Parents', breastfeed: 'Breastfeeding items', don_library: 'Library gift', green: 'EV charging and CCTV', childcare: 'Childcare', disabled_equip: 'Disability equipment', tourism: 'Attraction tickets', edmed_ins: 'Medical insurance', life: 'Life insurance', prs: 'Private retirement (PRS)', housing_a: 'Home loan (to 500k)', housing_b: 'Home loan (to 750k)', don_gov: 'Gift to government', biz_small: 'Business equipment', socso_extra: 'Voluntary SOCSO' };
// Claimed over the limit, "RM1,000 / 2,500". With a plan, the total it would reach: "+RM1,500 / 2,500".
const barText = (n, v) => { const c = findCategory(rulesFor(S.ya), n.id); return `${v ? `<b>+${rm(sen(n.used + v))}</b>` : rm(n.used)} / ${n.type === 'gift' && !c?.cap ? 'no limit' : rm(n.cap).slice(2)}`; };
// One bar, two points: black = claimed (fixed), yellow = plan (moves).
function limitRow(n) {
  const v = Math.min(n.left, planOf(S.ya)[n.id] || 0), move = canPlan() && n.left > 0;
  return `<div class="lim${n.used ? '' : ' none'}" id="b-${n.id}" style="--u:${n.used / n.cap};--p:${(n.used + v) / n.cap}"><button data-act="limit" data-id="${n.id}"><b>${esc(SHORT[n.id] || n.name)}</b><small id="t-${n.id}">${barText(n, v)}</small></button>
  <div class="track">${move ? `<input type="range" id="p-${n.id}" data-plan="${n.id}" min="0" max="${n.cap}" step="any" value="${n.used + v}" aria-label="Plan for ${esc(n.name)}" aria-valuetext="${rm(v)} planned, ${rm(n.used)} claimed">` : '<span class="still"></span>'}<i class="actual"></i>${move ? `<i class="grab" data-grab="${n.id}"></i>` : ''}</div></div>`;
}
function setPlan(id, value) {
  const n = limits(input(S.ya)).find(x => x.id === id); if (!n) return;
  const v = sen(Math.min(n.left, Math.max(0, value || 0)));
  S.plans[S.ya] = { ...planOf(S.ya), [id]: v };
  if (v && planOf(S.ya)[oneOf[id]]) setPlan(oneOf[id], 0);
  const r = $('#p-' + id);
  if (r) { r.value = n.used + v; r.setAttribute('aria-valuetext', `${rm(v)} planned, ${rm(n.used)} claimed`); $('#b-' + id).style.setProperty('--p', (n.used + v) / n.cap); $('#t-' + id).innerHTML = barText(n, v); $('#plan').innerHTML = planHtml(); }
  return v;
}
function slidePlan(id, at) { // round to handy steps, but let the end of the bar reach the exact limit
  const n = limits(input(S.ya)).find(x => x.id === id), st = stepOf(n.cap);
  setPlan(id, at >= n.cap - st / 2 ? n.left : Math.round((at - n.used) / st) * st);
}
function home() {
  const i = input(S.ya), t = compute(i), saved = savedByReceipts(i), hasIncome = t.aggregate > 0 || t.loss > 0, plan = planOf(S.ya), pos = n => (BARS.indexOf(n.id) + 1 || 99), all = limits(i).sort((a, b) => pos(a) - pos(b)), top = all.filter(n => S.allLimits || pos(n) < 99 || plan[n.id] || (n.used && n.left));
  return `<div class="hero"><div class="top"><b>Resit Cukai</b>${yearPick()}</div>
  <p>${hasIncome ? `Tax saved by your ${S.ya} receipts` : `Claimed from your ${S.ya} receipts`}</p><p class="big">${rm(hasIncome ? saved : sen(S.receipts.filter(r => yaOf(r) === S.ya).reduce((s, r) => s + (t.counted.get(r.id) || 0), 0)), 0)}</p>
  <p class="soft">${hasIncome ? `Estimated tax for ${S.ya}: ${rm(t.tax)}` : 'Add your income to see how much tax this saves.'}</p>
  ${hasIncome ? '' : '<button class="btn alt" data-tab="tax">Add my income</button>'}
  <button class="btn main" data-act="camera">${icon('cam')}Snap a receipt</button><button class="btn alt" data-act="pick">Choose a photo or PDF</button></div>
  <div class="body">${ruleNote()}${notices()}<section><h2>What you can still claim</h2>${canPlan() ? `<p class="key"><span><i class="actual"></i>Claimed</span><span><i class="thumb2"></i>Plan (slide this)</span></p><div id="plan" aria-live="polite">${planHtml()}</div>` : ''}<div>${top.map(limitRow).join('')}</div>
  ${all.length > top.length || S.allLimits ? `<button class="btn" data-act="all-limits">${S.allLimits ? 'Show fewer' : 'Show all'}</button>` : ''}<button class="btn" data-act="lookup">Can I claim this? Search</button></section></div>`;
}

const stateOf = r => { const rr = rulesFor(yaOf(r)), e = eligibility(rr, r, S.profile); if (e.state !== 'yes') return { state: e.state, counts: 0 }; const t = compute(input(yaOf(r))), c = findCategory(rr, r.cat), counts = t.counted.get(r.id) || 0; return { counts, state: counts >= r.amount - .005 || (c.kind === 'asset' && counts) ? 'yes' : counts ? 'part' : 'full' }; };
function rowsHtml() {
  const q = S.q.toLowerCase(), list = S.receipts.filter(r => yaOf(r) === S.ya && (!q || `${r.shop} ${r.note || ''} ${findCategory(rulesFor(S.ya), r.cat)?.name} ${r.amount}`.toLowerCase().includes(q))).sort((a, b) => b.date.localeCompare(a.date) || b.added - a.added);
  const t = compute(input(S.ya)), rr = rulesFor(S.ya);
  if (!list.length) return `<p class="soft">${q ? 'No receipts match your search.' : `No receipts for ${S.ya} yet. Tap Snap to add your first one.`}</p>`;
  return `<div class="list">${list.map(r => { const c = findCategory(rr, r.cat), e = eligibility(rr, r, S.profile), n = t.counted.get(r.id) || 0, st = e.state !== 'yes' ? e.state : n >= r.amount - .005 || (c.kind === 'asset' && n) ? 'yes' : n ? 'part' : 'full';
    return `<button class="row" data-act="open" data-id="${r.id}"><span class="dot ${st}">${icon(st)}</span><span><b>${esc(r.shop || 'Receipt')}</b><small>${esc(c?.name || 'Not sorted yet')}, ${nice(r.date)}</small></span><span class="amt"><b>${rm(r.amount)}</b><small>${st === 'check' ? 'Needs an answer' : n ? rm(n) + ' counts' : 'Not claimed'}</small></span></button>`; }).join('')}</div>`;
}
const receipts = () => `<div class="hero"><div class="top"><h1>Receipts</h1>${yearPick()}</div><input id="q" type="search" placeholder="Search shop, type or amount" aria-label="Search receipts" value="${esc(S.q)}" style="background:#fff;color:#17140c;border-color:#17140c"></div>
  <div class="body"><section id="rows">${rowsHtml()}</section>${S.receipts.length && !framed ? '<button class="btn" data-act="export">Download all receipts (ZIP)</button>' : ''}</div>`;

const num = (id, label, val, hint = '', ph = '0') => `<label class="field"><span>${label}</span><input id="${id}" data-year="${id}" inputmode="decimal" autocomplete="off" placeholder="${ph}" value="${val ?? ''}">${hint ? `<small>${hint}</small>` : ''}</label>`;
function resultHtml() {
  const t = compute(input(S.ya)), r = rulesFor(S.ya), b = t.band, line = (a, v, c = '') => `<div class="${c}"><span>${esc(a)}</span><span>${v}</span></div>`, minus = v => v ? '−' + rm(v) : rm(0);
  const res = S.profile.resident !== false;
  return `<section><h2>How it adds up</h2><div class="sum">${t.employment ? line('Salary and bonus', rm(t.employment)) : ''}${S.profile.work !== 'employed' ? line('Business profit after costs and allowances', rm(t.business)) : ''}${t.other ? line('Other income', rm(t.other)) : ''}${t.loss ? line('Business loss this year', minus(t.loss)) : ''}${t.gifts ? line('Donations', minus(t.gifts)) : ''}${t.family.map(([n, v]) => line(n, minus(v))).join('')}${t.spending ? line('EPF, insurance and receipts', minus(t.spending)) : ''}${line('Income that is taxed', rm(t.chargeable), 't')}${line('Tax before rebates', rm(t.gross))}${t.rebates ? line('Rebates' + (t.zakat ? ' and zakat' : ''), minus(t.rebates)) : ''}${line('Tax for ' + S.ya, rm(t.tax), 't')}${t.paid ? line('Already paid (PCB or CP500)', minus(t.paid)) + line(t.balance >= 0 ? 'Still to pay' : 'Refund to you', rm(Math.abs(t.balance)), 't') : ''}</div>
  ${t.epfEstimated ? '<small>EPF is estimated at 11% of your pay, up to the RM4,000 limit. If yours is different, enter it under “EPF, SOCSO and insurance”.</small>' : ''}${t.allowanceForward ? `<small>${rm(t.allowanceForward)} of equipment allowance was not used. It can be carried to next year.</small>` : ''}</section>
  ${res ? `<section><h2>Your tax rate</h2><p>${b.rate ? `The last ringgit you earn is taxed at ${b.rate}%.` : 'You are in the 0% band.'} ${b.to !== null ? `The next rate starts after ${rm(sen(b.to - t.chargeable))} more taxed income.` : ''} ${b.index > 1 && t.chargeable > b.from ? `Another ${rm(sen(t.chargeable - b.from))} in reliefs would bring you down to the ${r.bands[b.index - 1][1]}% band.` : ''}</p><div>${r.bands.map(([to, rate], i) => { const from = i ? r.bands[i - 1][0] : 0, w = t.chargeable <= from ? 0 : to === null || t.chargeable >= to ? 100 : (t.chargeable - from) / (to - from) * 100; return `<div class="band ${i === b.index ? 'here' : ''}"><span>${rate}%</span><span class="bar"><i style="width:${w}%"></i></span><span>${to === null ? 'Above ' + rm(from) : 'Up to ' + rm(to)}</span></div>`; }).join('')}</div></section>` : `<p>Non-residents pay a flat ${r.nonResidentRate}% with no reliefs.</p>`}`;
}
function heroTax() { const t = compute(input(S.ya)); return `<p>${t.paid ? (t.balance >= 0 ? 'Estimated tax still to pay' : 'Estimated refund') : `Estimated tax for ${S.ya}`}</p><p class="big">${rm(t.paid ? Math.abs(t.balance) : t.tax)}</p><p class="soft">File by ${nice(rulesFor(S.ya).deadlines[S.profile.work === 'employed' ? 'employed' : 'business'].replace(/^\d+/, S.ya + 1))}, using ${S.profile.work === 'employed' ? 'Form BE' : 'Form B'}.</p>`; }
function tax() {
  const d = yearData(S.ya), m = d.manual || {}, w = S.profile.work, r = rulesFor(S.ya), pay = ['epf', 'socso', 'socso_extra', 'life', 'edmed_ins', 'prs'].map(id => findCategory(r, id)).filter(Boolean);
  return `<div class="hero"><div class="top"><h1>My tax</h1>${yearPick()}</div><div id="heroTax">${heroTax()}</div></div><div class="body">${ruleNote()}
  <section><h2>Your ${S.ya} income</h2>${w !== 'business' ? `<div class="two">${num('salary', 'Monthly salary (RM)', d.salary)}${num('bonus', 'Bonus for the year', d.bonus)}</div><small>Before EPF and tax are taken out.</small>` : ''}
  ${w !== 'employed' ? num('sales', 'Business sales for the year', d.sales) + num('otherExpenses', 'Business costs without a receipt here', d.otherExpenses) + num('otherAllowances', 'Allowances for older equipment', d.otherAllowances, 'For equipment bought before you used this app.') : ''}
  <div class="two">${num('other', 'Other income', d.other)}${num('paid', 'Tax already paid', d.paid)}</div><small>Other income includes rent and freelance work. Tax already paid is your PCB or CP500.</small>
  <details><summary>EPF, SOCSO and insurance</summary><div><small>Enter yearly totals from your EA form or insurer. Leave out anything you have already added as a receipt.</small>${pay.map(c => num('m-' + c.id, c.name, m[c.id], `Limit ${rm(c.cap)}`, c.id === 'epf' && w !== 'business' ? 'Estimated' : '0')).join('')}</div></details>
  <button class="link" data-act="about-you">Change work or family details</button></section><div id="result" style="display:grid;gap:26px">${resultHtml()}</div><small>This is an estimate to help you plan. Your final tax is what LHDN works out from your filed return.</small></div>`;
}

const profileForm = () => { const p = S.profile, k = (id, l) => `<label class="field"><span>${l}</span><input id="${id}" data-kid="${id}" type="number" min="0" max="20" inputmode="numeric" value="${p[id] || 0}"></label>`, tick = (id, l, on) => `<label class="tick"><input type="checkbox" id="${id}" data-prof="${id}" ${on ? 'checked' : ''}>${l}</label>`;
  return `<section><h3>How do you earn?</h3><div class="chips">${[['employed', 'I have a job'], ['business', 'I run a business'], ['both', 'Both']].map(([v, l]) => `<button class="chip" data-act="work" data-v="${v}" aria-pressed="${p.work === v}">${l}</button>`).join('')}</div></section>
  <section><h3>You and your family</h3><div>${tick('resident', 'I was in Malaysia for 182 days or more this year', p.resident !== false)}${tick('married', 'I am married', p.married)}${p.married ? tick('spouseNo', 'My spouse has no income, or we file jointly', p.spouseIncome === false) + tick('spouseDisabled', 'My spouse is registered as disabled (JKM)', p.spouseDisabled) : ''}${tick('disabled', 'I am registered as disabled (JKM)', p.disabled)}</div>
  <details ${p.kidsU18 || p.kidsStudy || p.kidsDisabled || p.kidsDisabledStudy ? 'open' : ''}><summary>Children I claim for</summary><div><div class="two">${k('kidsU18', 'Under 18')}${k('kidsStudy', '18+ in college or university')}</div><div class="two">${k('kidsDisabled', 'Disabled')}${k('kidsDisabledStudy', 'Disabled, 18+ in college')}</div><small>Unmarried children only. Count each child once, and only if your spouse is not claiming for them.</small></div></details></section>`; };

function more() {
  const now = +localDate().slice(0, 4), years = [...new Set(S.receipts.map(yaOf))].sort().reverse(), r = R.index;
  return `<div class="hero"><h1>More</h1></div><div class="body">
  <section>${`<details><summary>About you</summary><div id="prof">${profileForm()}</div></details>`}
  <details ${S.openBackup ? 'open' : ''}><summary>Backup and Google Drive</summary><div>
   <p>${S.settings.backup ? `Last backup: ${nice(localDate(new Date(S.settings.backup)))}.` : 'No backup yet.'} ${S.receipts.length} receipt${S.receipts.length === 1 ? '' : 's'} on this phone.</p>
   ${drive.available() ? `<button class="btn main" data-act="sync" ${busy ? 'disabled' : ''}>${busy ? 'Backing up…' : 'Back up to Google Drive'}</button><small>Receipts go into a “Resit Cukai” folder, sorted by year. Receipts from another phone are brought in too. The app cannot see your other Drive files.</small>` : '<p>Google Drive is not set up yet. The setup steps are in the README file that came with the app.</p>'}
   ${framed ? '' : '<button class="btn" data-act="export">Download a backup (ZIP)</button>'}<button class="btn" data-act="restore">Restore from a backup</button></div></details>
  <details><summary>The 7-year rule</summary><div><p>LHDN counts 7 years from the end of the year you <b>file</b> your return. The app then deletes those receipts by itself the next time you open it online.</p>
   ${years.length ? years.map(y => { const list = S.receipts.filter(x => yaOf(x) === y), k = Math.min(...list.map(x => keepUntil(x, ctx()))), d = S.years[y] || {}; return `<div class="note"><h3>${y}: ${list.length} receipt${list.length > 1 ? 's' : ''}</h3><p>${d.hold ? 'Kept until you turn this off.' : `Deleted after 31 Dec ${k}.${list.some(x => keepUntil(x, ctx()) > k) ? ' Equipment receipts stay longer.' : ''}`}</p><label class="field"><span>Year I filed this return</span><select data-filed="${y}">${Array.from({ length: Math.max(1, now - y) + 1 }, (_, i) => y + 1 + i).map(v => `<option ${v === (d.filedYear || y + 1) ? 'selected' : ''}>${v}</option>`).join('')}</select></label><label class="tick"><input type="checkbox" data-hold="${y}" ${d.hold ? 'checked' : ''}>Do not delete (tax audit or appeal)</label></div>`; }).join('') : '<p class="soft">Your years appear here after you save a receipt.</p>'}</div></details>
  <details><summary>Tax rules</summary><div><p>${R.online ? 'Checked just now.' : R.checkedAt ? `Last checked ${nice(localDate(new Date(R.checkedAt)))}.` : ''} Rules last reviewed on ${nice(r.checked)}.</p>${R.problem ? `<p>${esc(R.problem)}</p>` : ''}
   ${[...R.years].reverse().map(y => `<button class="btn" data-act="changes" data-ya="${y}">What changed in ${y}</button>`).join('')}<button class="btn" data-act="recheck">Check for new rules</button></div></details>
  <details><summary>About this app</summary><div><p>Resit Cukai is an independent helper. It is not made or approved by LHDN, and it does not file your tax return.</p><p>Your photos are read on your phone. They leave it only if you back up or share them.</p><p>Keep paper receipts for large claims, and ask LHDN or a licensed tax agent when a case is unusual.</p><p><a href="privacy.html">Privacy policy</a></p></div></details></section></div>`;
}

function render() {
  view.innerHTML = { home, receipts, tax, more }[S.tab]();
  if (S.tab === 'more' && drive.available()) drive.preload().catch(() => {}); // Google is contacted only from the backup screen
  $('#nav').innerHTML = [['home', 'Home', 'home'], ['receipts', 'Receipts', 'list'], ['', 'Snap', 'cam'], ['tax', 'My tax', 'tax'], ['more', 'More', 'more']].map(([t, l, i]) => t ? `<button data-tab="${t}" ${S.tab === t ? 'aria-current="page"' : ''}>${icon(i)}${l}</button>` : `<button class="snap" data-act="camera">${icon(i)}${l}</button>`).join('');
}
const go = t => { S.tab = t; render(); scrollTo(0, 0); };
const openSheet = (title, html) => { sheet.innerHTML = `<div><header><h2>${esc(title)}</h2><button class="x" data-act="close" aria-label="Close">${icon('x')}</button></header>${html}</div>`; if (!sheet.open) sheet.showModal(); sheet.scrollTop = 0; };
const closeSheet = () => { if (S.draft?.url) URL.revokeObjectURL(S.draft.url); S.draft = null; document.body.append($('#toast')); sheet.close(); render(); };

// ---------- adding a receipt ----------
let scan = 0;
async function addFile(file) {
  const mine = ++scan, today = localDate();
  const d = S.draft = { id: crypto.randomUUID?.() || Date.now() + '-' + Math.random().toString(36).slice(2), date: today, amount: '', shop: '', cat: '', who: 'self', answer: null, share: 100, side: S.profile.work === 'business' ? 'business' : 'personal', suggested: [], isNew: true };
  if (file.type === 'application/pdf') {
    if (file.size > 15e6) { S.draft = null; return toast('This PDF is larger than 15 MB. Please choose a smaller one.'); }
    d.blob = file; d.msg = 'PDF saved as it is. Please type in the details.'; return draftSheet();
  }
  openSheet('Reading your receipt', '<div class="scan"><p id="scanMsg">Opening the photo…</p><span class="bar"><i id="scanBar" style="width:4%"></i></span><button class="btn" data-act="skip">Type it in myself</button></div>');
  try {
    const pic = await prepare(file); if (mine !== scan) return;
    d.blob = pic.keep; d.url = URL.createObjectURL(pic.keep);
    $('.scan').insertAdjacentHTML('afterbegin', `<img class="thumb" alt="Your receipt" src="${d.url}">`); $('#scanMsg').textContent = 'Reading the shop, date and total. The first time takes longer.';
    const text = await read(pic.read, p => { if (mine === scan && $('#scanBar')) $('#scanBar').style.width = 8 + p * 92 + '%'; });
    if (mine !== scan) return;
    const f = parseReceipt(text, today);
    Object.assign(d, { text: text.slice(0, 4000), shop: f.shop, date: f.date || today, amount: f.amount ?? '', msg: f.amount == null ? 'The total could not be read. Please type it in.' : !f.sure ? 'The total may be wrong. Please check it against the photo.' : !f.date ? 'The date could not be read. Please check it.' : 'Please check these details against the photo.' });
    resuggest(true);
  } catch (e) {
    if (mine !== scan) return;
    if (!d.blob) { closeSheet(); return toast('This photo could not be opened. Please try another one.'); }
    console.warn('Reading failed', e); d.msg = 'The receipt could not be read automatically. Please type in the details.';
  }
  draftSheet();
}
const catList = d => { const r = rulesFor(yaOf(d)); return d.side === 'business' ? [...r.business.expenses, ...r.business.assets, ...r.business.none] : r.categories; };
function resuggest(pick) { const d = S.draft; d.suggested = suggest(d.text || '', d.shop, catList(d)); if (pick) { d.cat = d.suggested[0]?.id || ''; d.answer = null; fixWho(); } }
function fixWho() { const d = S.draft, c = findCategory(rulesFor(yaOf(d)), d.cat); if (c?.who?.length && !c.who.includes(d.who)) d.who = c.who[0]; }

function verdictHtml(d) {
  const amount = +d.amount || 0, r = rulesFor(yaOf(d)), v = verdict(input(yaOf(d)), { ...d, amount }), c = findCategory(r, d.cat);
  if (!d.cat) return `<div class="verdict check">${icon('check')}<h2>What is it for?</h2><p>Choose below and the answer appears here.</p></div>`;
  const title = { yes: c.kind === 'expense' ? 'Yes, it is a business cost' : c.kind === 'asset' ? 'Yes, as business equipment' : 'Yes, you can claim this', part: c.kind === 'asset' ? 'Yes, spread over a few years' : 'Part of this counts', full: v.limit ? 'You have reached the limit' : 'Nothing left to claim', no: 'No, this cannot be claimed', check: 'One question first' }[v.state];
  const l = v.limit, p = [];
  if (v.why) p.push(v.why);
  if (v.counts) p.push(`${rm(v.counts)} counts${v.forward ? ` in ${yaOf(d)}` : ''}.${v.saves > 0 ? ` It cuts your tax by about ${rm(v.saves)}.` : compute(input(yaOf(d))).aggregate ? ' You owe no tax it could reduce, so your bill stays the same.' : ''}`);
  if (l && v.state !== 'full') p.push(`${esc(l.name)}: ${rm(l.left)} left of ${rm(l.cap)} after this.`);
  if (v.state === 'full' && l) p.push(`${esc(l.name)} is limited to ${rm(l.cap)} for ${yaOf(d)}${l.cap ? ', and you have already used it' : '. Add your income under My tax to set this limit'}. Keep the receipt in case you remove another one.`);
  return `<div class="verdict ${v.state}">${icon(v.state)}<h2>${title}</h2>${p.map(x => `<p>${x}</p>`).join('')}</div>`;
}
const dupe = d => S.receipts.some(r => r.id !== d.id && r.date === d.date && +r.amount === +d.amount && (r.shop || '').toLowerCase() === (d.shop || '').toLowerCase());
function draftSheet() {
  const d = S.draft, r = rulesFor(yaOf(d)), c = findCategory(r, d.cat), list = catList(d), opt = x => `<option value="${x.id}" ${x.id === d.cat ? 'selected' : ''}>${esc(x.name)}</option>`, biz = S.profile.work !== 'employed';
  const og = (label, xs) => xs.length ? `<optgroup label="${esc(label)}">${xs.map(opt).join('')}</optgroup>` : '';
  const opts = d.side === 'business' ? og('Business costs', r.business.expenses) + og('Equipment and assets', r.business.assets) + og('Not allowed', r.business.none)
    : r.groups.map(g => og(g.name, list.filter(x => x.group === g.id))).join('') + og('Family, savings and insurance', list.filter(x => x.kind === 'relief' && !x.group)) + og('Other giving', list.filter(x => ['gift', 'rebate'].includes(x.kind) && !x.group)) + og('Not claimable', list.filter(x => x.kind === 'none'));
  const y = sheet.open ? sheet.scrollTop : 0;
  openSheet(d.isNew ? 'Check your receipt' : 'Receipt', `${d.url ? `<a href="${d.url}" target="_blank" rel="noopener"><img class="thumb" src="${d.url}" alt="Your receipt"></a>` : d.blob ? '<div class="pdf">PDF receipt</div>' : ''}
  <div id="verdict">${verdictHtml(d)}</div>
  ${biz ? `<div class="chips">${[['personal', 'Personal'], ['business', 'Business']].map(([v, l]) => `<button class="chip" data-act="side" data-v="${v}" aria-pressed="${d.side === v}">${l}</button>`).join('')}</div>` : ''}
  ${d.suggested.length ? `<section><h3>Looks like</h3><div class="chips">${d.suggested.map(s => `<button class="chip" data-act="cat" data-v="${s.id}" aria-pressed="${s.id === d.cat}">${esc(findCategory(r, s.id)?.name)}</button>`).join('')}</div></section>` : ''}
  <label class="field"><span>What is it for?</span><select id="d-cat"><option value="">Choose…</option>${opts}</select>${c?.hint ? `<small>${esc(c.hint)}</small>` : ''}</label>
  ${c?.ask ? `<section><h3>${esc(c.ask)}</h3><div class="chips"><button class="chip" data-act="ans" data-v="1" aria-pressed="${d.answer === true}">Yes</button><button class="chip" data-act="ans" data-v="" aria-pressed="${d.answer === false}">No</button></div></section>` : ''}
  ${c?.who?.length > 1 ? `<section><h3>Who is it for?</h3><div class="chips">${Object.entries(WHO).filter(([k]) => c.who.includes(k)).map(([k, l]) => `<button class="chip" data-act="who" data-v="${k}" aria-pressed="${d.who === k}">${l}</button>`).join('')}</div>${Object.keys(WHO).some(k => !c.who.includes(k)) ? `<small>Not covered: ${Object.entries(WHO).filter(([k]) => !c.who.includes(k)).map(([, l]) => l.toLowerCase()).join(', ')}.</small>` : ''}</section>` : ''}
  ${d.msg ? `<p class="note">${esc(d.msg)}</p>` : ''}
  <div class="two"><label class="field"><span>Amount (RM)</span><input id="d-amount" inputmode="decimal" autocomplete="off" value="${esc(d.amount)}"></label><label class="field"><span>Date paid</span><input id="d-date" type="date" max="${localDate()}" value="${d.date}"></label></div>
  <small>If only some items qualify, enter just their total.</small>
  ${d.side === 'business' && ['expense', 'asset'].includes(c?.kind) ? `<label class="field"><span>Business share (%)</span><input id="d-share" inputmode="numeric" value="${d.share}"><small>Use less than 100 if you also use it privately.</small></label>` : ''}
  <label class="field"><span>Shop</span><input id="d-shop" autocomplete="off" value="${esc(d.shop)}"></label>
  <div id="dupe">${dupe(d) ? '<p class="note">You already saved a receipt with the same shop, date and amount.</p>' : ''}</div>
  <button class="btn main" data-act="save">Save receipt</button>
  ${d.isNew ? '' : `${!framed && navigator.canShare ? '<button class="btn" data-act="share">Send to WhatsApp, Telegram or other apps</button>' : ''}<button class="btn danger" data-act="del">Delete receipt</button><small>${S.years[yaOf(d)]?.hold ? 'Kept until you turn off “Do not delete” for this year.' : `Kept until 31 Dec ${keepUntil(d, ctx())}, then deleted automatically.`}</small>`}`);
  sheet.scrollTop = y;
}
async function openReceipt(id) {
  const r = S.receipts.find(x => x.id === id); if (!r) return;
  const blob = await store.file(id);
  S.draft = { suggested: [], ...r, isNew: false, blob, url: blob && blob.type !== 'application/pdf' ? URL.createObjectURL(blob) : null, msg: blob ? '' : 'The photo is not on this phone. Back up to Google Drive to bring it back.' };
  draftSheet();
}
async function saveDraft() {
  const d = S.draft, amount = sen(d.amount);
  if (!(amount > 0)) { toast('Please enter the amount.'); return $('#d-amount').focus(); }
  if (!/^\d{4}-\d\d-\d\d$/.test(d.date) || d.date > localDate()) { toast('Please check the date.'); return $('#d-date').focus(); }
  if (!d.cat) { toast('Please choose what it is for.'); return $('#d-cat').focus(); }
  const { id, date, shop, cat, who, answer, side, note, driveId, driveYa, added } = d;
  const r = { id, date, shop: shop.trim(), amount, cat, who, answer, side, note, driveId, driveYa, share: Math.min(100, Math.max(0, +d.share || 0)), added: added || Date.now(), updated: Date.now() };
  if (d.saving) return; d.saving = true; // ignore a double tap
  const ya = yaOf(r), before = limits(input(ya));
  try { await store.save(r, d.isNew ? d.blob : null); } catch (e) { d.saving = false; throw e; }
  S.receipts = [...S.receipts.filter(x => x.id !== id), r]; S.ya = ya;
  // A planned purchase that has now been made should not be counted twice.
  if (d.isNew && S.plans[ya]) { for (const n of limits(input(ya))) { const used = n.used - (before.find(x => x.id === n.id)?.used || 0); if (used > 0 && S.plans[ya][n.id]) S.plans[ya][n.id] = sen(Math.max(0, S.plans[ya][n.id] - used)); } await savePlan(); }
  if (S.receipts.length === 1) navigator.storage?.persist?.().catch(() => {});
  closeSheet(); toast('Receipt saved.');
}

// ---------- look-ups ----------
const tag = c => c.kind === 'none' ? 'no' : 'yes';
function lookupRows(q) {
  const r = rulesFor(S.ya), all = [...r.categories.filter(c => !c.payroll), ...(S.profile.work === 'employed' ? [] : [...r.business.expenses, ...r.business.assets, ...r.business.none])];
  const words = q.toLowerCase().trim();
  const hit = !words ? all : all.filter(c => `${c.name} ${c.hint || ''}`.toLowerCase().includes(words) || c.words.some(w => w.startsWith(words) || (words.length > 3 && words.includes(w) && w.length > 3)));
  return hit.length ? `<div class="list">${hit.map(c => { const g = r.groups.find(x => x.id === c.group), cap = c.cap ?? g?.cap; return `<div class="row"><span class="dot ${tag(c)}">${icon(tag(c))}</span><span><b style="white-space:normal">${esc(c.name)}</b><small>${esc(c.why || c.hint || c.ask || '')}</small></span><span class="amt"><small>${c.kind === 'none' ? 'No' : c.kind === 'expense' ? c.pct + '%' : cap ? 'Up to ' + rm(cap) : 'Yes'}</small></span></div>`; }).join('')}</div>` : '<p>Nothing matches. If it is not on the list, it is usually not claimable. Try a simpler word, such as “gym” or “laptop”.</p>';
}
const lookup = () => { openSheet('Can I claim this?', `<input id="look" type="search" placeholder="Try laptop, gym, dentist, petrol" aria-label="Search what you can claim"><div id="lookRows">${lookupRows('')}</div>`); };
function limitSheet(id) {
  const r = rulesFor(S.ya), n = limits(input(S.ya)).find(x => x.id === id), c = findCategory(r, id), v = Math.min(n.left, planOf(S.ya)[id] || 0);
  const list = id === 'biz_cost' ? r.business.expenses : id === 'biz_small' ? r.business.assets.filter(x => x.small) : c ? [c] : r.categories.filter(x => x.group === id), low = x => (x.cap && x.cap < n.cap) || x.pct < 100;
  const about = { zakat: 'Zakat comes straight off your tax, ringgit for ringgit. The bar stops at the tax you owe.', cappedGift: 'These donations count up to 10% of your yearly income.', gift: c?.cap ? '' : 'There is no limit. The bar stops at your income for the year.', expense: 'The bar stops at your sales for the year.', allowance: `Items up to ${rm(r.business.small.each)} each are claimed in full in the year you buy them.` }[n.type] || '';
  openSheet(n.name, `<p>${rm(n.used)} claimed${n.type === 'gift' && !c.cap ? '' : ` of ${rm(n.cap)}`} for ${S.ya}. ${about}</p>
  ${canPlan() && n.left ? `<label class="field"><span>Plan to spend (RM)</span><input id="planAmount" data-plannum="${id}" inputmode="decimal" autocomplete="off" placeholder="0" value="${v || ''}"><small>Up to ${rm(n.left)} more can count.</small></label><button class="btn main" data-act="close">Done</button>` : ''}
  ${list.some(low) ? '<p class="note">Some items below have a lower limit. Check it before you plan a large amount.</p>' : ''}
  <div class="list">${list.map(x => `<div class="row"><span class="dot yes">${icon('yes')}</span><span><b style="white-space:normal">${esc(x.name)}</b><small>${esc([x.ask, x.hint].filter(Boolean).join(' '))}</small>${low(x) ? `<small><b>${x.pct ? `Only ${x.pct}% counts` : `Own limit: ${rm(x.cap)}`}</b></small>` : ''}</span></div>`).join('')}</div>`);
}
function changes(ya) {
  const r = R.all[ya]; saveSettings({ seenRules: Math.max(ya, S.settings.seenRules || 0) });
  openSheet(`What changed in ${ya}`, `${r.statusNote ? `<p class="note">${esc(r.statusNote)}</p>` : ''}<ul>${r.changes.map(c => `<li>${esc(c)}</li>`).join('')}</ul><section><h3>Where this comes from</h3><ul>${r.sources.map(s => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title)}</a></li>`).join('')}</ul><small>Reviewed on ${nice(r.updated)}.</small></section>`);
}

// ---------- backup ----------
async function exportZip() {
  toast('Preparing your backup…');
  const enc = s => new TextEncoder().encode(s), files = [], csv = [['Tax year', 'Date', 'Shop', 'Type', 'For', 'Amount (RM)', 'Counts (RM)', 'File']];
  for (const r of [...S.receipts].sort((a, b) => a.date.localeCompare(b.date))) {
    const c = findCategory(rulesFor(yaOf(r)), r.cat)?.name || 'Other', b = await store.file(r.id), clean = s => s.replace(/[\\/:*?"<>|]/g, '-');
    const name = b ? `${yaOf(r)}/${clean(c)}/${clean(`${r.date} ${r.shop || 'Receipt'}`)} ${r.id.slice(0, 8)}.${b.type === 'application/pdf' ? 'pdf' : 'jpg'}` : '';
    if (b) files.push({ name, bytes: new Uint8Array(await b.arrayBuffer()), id: r.id });
    csv.push([yaOf(r), r.date, r.shop, c, r.side === 'business' ? 'Business' : WHO[r.who], r.amount.toFixed(2), stateOf(r).counts.toFixed(2), name]);
  }
  // A leading ' stops spreadsheet programs from running text that looks like a formula.
  const cell = v => `"${String(v ?? '').replace(/^([=+\-@])/, "'$1").replace(/"/g, '""')}"`;
  files.push({ name: 'receipts.csv', bytes: enc('\ufeff' + csv.map(l => l.map(cell).join(',')).join('\r\n')) });
  files.push({ name: 'backup-data.json', bytes: enc(JSON.stringify({ app: 'resit-cukai', version: 1, profile: S.profile, years: S.years, receipts: S.receipts, files: Object.fromEntries(files.filter(f => f.id).map(f => [f.id, f.name])) })) });
  const a = document.createElement('a'); a.href = URL.createObjectURL(zip(files)); a.download = `resit-cukai-${localDate()}.zip`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 6e4);
  await saveSettings({ backup: Date.now() }); toast('Backup downloaded. Keep a copy somewhere other than this phone.'); render();
}
const okReceipt = r => typeof r?.id === 'string' && /^[\w-]{6,64}$/.test(r.id) && /^\d{4}-\d\d-\d\d$/.test(r.date) && r.amount > 0 && typeof r.cat === 'string';
async function restoreZip(file) {
  const f = await unzip(file); if (!f['backup-data.json']) throw new Error('This is not a backup file from this app.');
  const d = JSON.parse(new TextDecoder().decode(f['backup-data.json'])); if (d.app !== 'resit-cukai') throw new Error('This is not a backup file from this app.');
  // Restoring brings receipts back on purpose, so earlier deletions of the same receipts are forgotten.
  const list = d.receipts.filter(okReceipt).filter(r => !S.receipts.some(x => x.id === r.id)); let n = 0;
  for (const r of list) { const b = f[d.files?.[r.id]]; const x = { ...r, driveId: undefined, driveYa: undefined, updated: Date.now() }; await store.save(x, b && new Blob([b], { type: d.files[r.id].endsWith('.pdf') ? 'application/pdf' : 'image/jpeg' })); S.receipts.push(x); n++; }
  for (const [y, v] of Object.entries(d.years || {})) if (!S.years[y]) S.years[y] = v;
  await store.set('years', S.years); if (!S.profile.updated && d.profile) await store.set('profile', S.profile = d.profile);
  toast(n ? `${n} receipt${n > 1 ? 's' : ''} restored.` : 'Every receipt in this backup is already on your phone.'); render();
}
async function syncDrive() {
  if (busy) return; const signin = drive.connect(); busy = true; S.openBackup = true; S.tab = 'more'; render();
  try {
    await signin;
    const res = await drive.sync({
      local: async () => ({ profile: S.profile, years: S.years, receipts: S.receipts, tombs: S.tombs }),
      apply: async m => {
        m.receipts = m.receipts.filter(okReceipt);
        const keep = new Set(m.receipts.map(r => r.id)), gone = S.receipts.filter(r => !keep.has(r.id));
        await store.remove(gone, m.tombs); for (const r of m.receipts) await store.save(r);
        await store.set('years', m.years); await store.set('profile', m.profile);
        Object.assign(S, { receipts: m.receipts, tombs: m.tombs, years: m.years, profile: m.profile });
      },
      file: store.file, saveFile: (r, b) => store.save(r, b), uploaded: r => store.save(r),
    }, (i, n) => { const b = $('[data-act=sync]'); if (b) b.textContent = `Backing up ${i} of ${n}…`; });
    await saveSettings({ backup: Date.now() }); toast(res.missing ? `Backed up, but ${res.missing} photo${res.missing > 1 ? 's are' : ' is'} missing from Google Drive.` : `${res.total} receipt${res.total === 1 ? '' : 's'} backed up to Google Drive.`);
  } catch (e) { fail(e); } finally { busy = false; render(); }
}

// ---------- first run ----------
const welcome = () => openSheet('Welcome to Resit Cukai', `<p>Snap a receipt and see at once if you can claim it on your income tax. Two quick questions first.</p><p><small>Your answers and receipts stay on this phone unless you back up or share them. <a href="privacy.html">Privacy policy</a></small></p><div id="prof">${profileForm()}</div>${S.profile.work !== 'business' ? num('salary', 'Monthly salary before deductions (RM)', yearData(S.ya).salary, 'Optional. It stays on your phone and is used to estimate your tax.') : ''}<button class="btn main" data-act="start">Start</button>`);
const redrawProfile = () => { if (sheet.open && $('[data-act=start]')) { const y = sheet.scrollTop; welcome(); sheet.scrollTop = y; } else if ($('#prof')) $('#prof').innerHTML = profileForm(); };

// ---------- events ----------
const acts = {
  camera: () => $('#f-camera').click(), pick: () => $('#f-pick').click(), close: () => { scan++; if ($('[data-act=start]')) saveSettings({ started: true, seenRules: R.years.at(-1) }); closeSheet(); },
  skip: () => { scan++; if (!S.draft.blob) return closeSheet(); S.draft.msg = ''; draftSheet(); },
  'plan-reset': async () => { delete S.plans[S.ya]; await savePlan(); const y = scrollY; render(); scrollTo(0, y); },
  'all-limits': () => { S.allLimits = !S.allLimits; render(); }, lookup, limit: b => limitSheet(b.dataset.id), changes: b => changes(+b.dataset.ya), open: b => openReceipt(b.dataset.id),
  side: b => { S.draft.side = b.dataset.v; S.draft.cat = ''; resuggest(true); draftSheet(); },
  cat: b => { S.draft.cat = b.dataset.v; S.draft.answer = null; fixWho(); draftSheet(); }, who: b => { S.draft.who = b.dataset.v; draftSheet(); }, ans: b => { S.draft.answer = !!b.dataset.v; draftSheet(); },
  save: saveDraft, del: async b => { if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Tap again to delete for good'; return; } await removeReceipts(S.receipts.filter(r => r.id === S.draft.id)); closeSheet(); toast('Receipt deleted.'); },
  share: async () => { const d = S.draft; if (!d.blob) return toast('The photo is not on this phone.'); const f = new File([d.blob], `${d.date} ${d.shop || 'receipt'}.${d.blob.type === 'application/pdf' ? 'pdf' : 'jpg'}`.replace(/[\\/]/g, '-'), { type: d.blob.type }); if (!navigator.canShare({ files: [f] })) return toast('This phone cannot share files from the app.'); try { await navigator.share({ files: [f], title: d.shop || 'Receipt' }); } catch (e) { if (e.name !== 'AbortError') throw e; } },
  work: async b => { S.profile.work = b.dataset.v; await saveProfile(); redrawProfile(); }, start: async () => { await saveSettings({ started: true, seenRules: R.years.at(-1) }); closeSheet(); },
  'about-you': () => openSheet('About you', `<div id="prof">${profileForm()}</div><button class="btn main" data-act="close">Done</button>`),
  export: exportZip, restore: () => $('#f-restore').click(), sync: syncDrive, backup: () => { S.openBackup = true; go('more'); },
  'ok-purged': async () => { await saveSettings({ purged: null }); render(); }, 'no-install': async () => { await saveSettings({ noInstall: true }); render(); },
  install: async () => { const p = installPrompt; installPrompt = null; await p?.prompt(); render(); },
  recheck: async () => { R = await loadRules(store); await purge(); render(); toast(R.online ? 'You have the latest rules.' : R.problem); },
};
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-act],[data-tab]'); if (!b) return;
  try { b.dataset.tab ? go(b.dataset.tab) : await acts[b.dataset.act]?.(b); } catch (err) { fail(err); }
});
const clean = v => { const n = parseFloat(String(v).replace(/[^\d.]/g, '')); return Number.isFinite(n) ? n : undefined; };
document.addEventListener('input', async e => {
  const t = e.target, d = S.draft;
  try {
    if (t.id === 'q') { S.q = t.value; $('#rows').innerHTML = rowsHtml(); }
    else if (t.dataset.plan) slidePlan(t.dataset.plan, +t.value);
    else if (t.dataset.plannum) setPlan(t.dataset.plannum, clean(t.value));
    else if (t.id === 'look') $('#lookRows').innerHTML = lookupRows(t.value);
    else if (t.dataset.year) { const k = t.dataset.year, v = clean(t.value); await saveYear(S.ya, k.startsWith('m-') ? { manual: { ...yearData(S.ya).manual, [k.slice(2)]: v } } : { [k]: v }); if ($('#result')) { $('#result').innerHTML = resultHtml(); $('#heroTax').innerHTML = heroTax(); } }
    else if (d && ['d-amount', 'd-share', 'd-shop'].includes(t.id)) { d[t.id.slice(2)] = t.id === 'd-shop' ? t.value : clean(t.value) ?? ''; $('#verdict').innerHTML = verdictHtml(d); $('#dupe').innerHTML = dupe(d) ? '<p class="note">You already saved a receipt with the same shop, date and amount.</p>' : ''; }
  } catch (err) { fail(err); }
});
document.addEventListener('change', async e => {
  const t = e.target, d = S.draft, x = t.dataset;
  try {
    if (x.plan || x.plannum) { if (x.plannum) t.value = setPlan(x.plannum, clean(t.value)) || ''; await savePlan(); }
    else if (t.id === 'ya') { S.ya = +t.value; render(); }
    else if (t.type === 'file') { const f = t.files[0]; t.value = ''; if (f) t.id === 'f-restore' ? await restoreZip(f) : await addFile(f); }
    else if (t.id === 'd-cat') { d.cat = t.value; d.answer = null; fixWho(); draftSheet(); }
    else if (t.id === 'd-date' && t.value) { const was = yaOf(d); d.date = t.value; if (yaOf(d) !== was) { if (!findCategory(rulesFor(yaOf(d)), d.cat)) d.cat = ''; resuggest(false); } draftSheet(); }
    else if (x.prof) { if (x.prof === 'spouseNo') S.profile.spouseIncome = !t.checked; else S.profile[x.prof] = t.checked; await saveProfile(); redrawProfile(); }
    else if (x.kid) { S.profile[x.kid] = Math.max(0, Math.min(20, parseInt(t.value) || 0)); await saveProfile(); }
    else if (x.filed) { await saveYear(+x.filed, { filedYear: +t.value }); render(); }
    else if (x.hold) { await saveYear(+x.hold, { hold: t.checked }); render(); }
  } catch (err) { fail(err); }
});
// The yellow point moves only when it is held and dragged sideways. Taps and scrolling leave it alone.
let grab = null;
document.addEventListener('pointerdown', e => {
  const id = e.target.dataset?.grab; if (!id || !e.isPrimary || e.button) return;
  const n = limits(input(S.ya)).find(x => x.id === id), was = Math.min(n.left, planOf(S.ya)[id] || 0);
  grab = { id, was, cap: n.cap, from: n.used + was, x: e.clientX, y: e.clientY, width: $('#p-' + id).clientWidth - 28, on: false };
  e.target.setPointerCapture(e.pointerId);
});
document.addEventListener('pointermove', e => {
  if (!grab || !e.isPrimary) return;
  const dx = e.clientX - grab.x, dy = e.clientY - grab.y;
  if (!grab.on && Math.abs(dy) > 8 && Math.abs(dy) >= Math.abs(dx)) { grab = null; return; }
  if (!grab.on && Math.abs(dx) < 8) return;
  grab.on = true; slidePlan(grab.id, grab.from + dx / grab.width * grab.cap);
});
document.addEventListener('pointerup', async e => { const g = grab; if (!e.isPrimary) return; grab = null; if (g?.on) await savePlan().catch(fail); });
document.addEventListener('pointercancel', e => { const g = grab; if (!e.isPrimary) return; grab = null; if (g?.on) setPlan(g.id, g.was); }); // the phone took over to scroll
document.addEventListener('keydown', async e => { // arrow keys move a plan by one step
  const id = e.target.dataset?.plan, d = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key]; if (!id || !d) return;
  e.preventDefault(); const n = limits(input(S.ya)).find(x => x.id === id); setPlan(id, (planOf(S.ya)[id] || 0) + d * stepOf(n.cap)); await savePlan().catch(fail);
});
sheet.addEventListener('cancel', e => { e.preventDefault(); acts.close(); });
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installPrompt = e; if (R && !sheet.open) render(); });

// ---------- start ----------
(async () => {
  try {
    const [receipts, profile, years, settings, tombs, plans] = await Promise.all([store.receipts(), store.get('profile'), store.get('years'), store.get('settings'), store.get('tombs'), store.get('plans')]);
    Object.assign(S, { receipts, years: years || {}, settings: settings || {}, tombs: tombs || [], plans: plans || {} }); if (profile) S.profile = profile;
  } catch (e) { console.error(e); setTimeout(() => toast('This browser is blocking storage, so receipts cannot be saved. Turn off private browsing.'), 500); }
  try { R = await loadRules(store); } catch (e) { view.innerHTML = `<p class="boot">${esc(e.message)}</p>`; return; }
  try { await purge(); } catch (e) { fail(e); }
  render(); if (!S.settings.started) welcome();
  if (!framed && 'serviceWorker' in navigator) {
    await navigator.serviceWorker.register('sw.js').catch(e => console.warn(e)); await navigator.serviceWorker.ready;
    // Fetch the reading engine in the background, so it works offline too.
    setTimeout(() => ['tesseract.min.js', 'worker.min.js', 'tesseract-core-simd-lstm.wasm.js', 'eng.traineddata'].reduce((p, f) => p.then(() => fetch('vendor/tesseract/' + f)).catch(() => {}), Promise.resolve()), 3000);
  }
})();
