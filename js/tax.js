// Tax engine. Pure functions with no browser or storage access, so tests can run them in Node.
// All tax figures come from rules/yaXXXX.json. No rate or limit belongs in this file.

export const sen = n => Math.round((+n || 0) * 100) / 100;

export function taxOn(income, bands) {
  let tax = 0, from = 0;
  for (const [to, rate] of bands) {
    const top = to ?? Infinity;
    if (income > from) tax += (Math.min(income, top) - from) * rate / 100;
    from = top;
  }
  return sen(tax);
}

export function bandOf(income, bands) {
  const i = bands.findIndex(([to]) => to === null || income <= to);
  return { index: i, rate: bands[i][1], from: i ? bands[i - 1][0] : 0, to: bands[i][0] };
}

export function findCategory(rules, id) {
  const b = rules.business;
  return [...rules.categories, ...b.expenses, ...b.assets, ...b.none].find(c => c.id === id);
}

// Can this receipt count at all? Limits are handled separately in allocate().
export function eligibility(rules, r, profile) {
  const c = findCategory(rules, r.cat);
  if (!c) return { state: 'check', why: 'Choose what this receipt is for.' };
  if (c.kind === 'none') return { state: 'no', why: c.why };
  if (c.kind === 'expense' || c.kind === 'asset') {
    if (profile.work === 'employed') return { state: 'no', why: 'Business costs only count if you run a business. You can change this under More, About you.' };
    if (c.small && r.amount > rules.business.small.each)
      return { state: 'no', why: `This costs more than RM${rules.business.small.each.toLocaleString('en-MY')}, so choose the matching asset type instead.` };
    if (c.ask && r.answer == null) return { state: 'check', why: 'Answer the question to see the result.' };
    return { state: 'yes' };
  }
  if (profile.resident === false && c.kind !== 'gift') return { state: 'no', why: 'Non-residents cannot claim reliefs or rebates.' };
  if (c.who?.length && !c.who.includes(r.who || 'self')) return { state: 'no', why: 'The relief does not cover this family member.' };
  if (c.ask && r.answer == null) return { state: 'check', why: 'Answer the question to see the result.' };
  if (c.ask && r.answer === false) return { state: 'no', why: 'It does not meet the condition for this relief.' };
  return { state: 'yes' };
}

const capOf = (node, aggregate) => node.capPct != null ? sen(aggregate * node.capPct / 100) : node.cap ?? Infinity;

// Shares each limit out in date order. Returns the amount counted per claim and the amount used per limit.
export function allocate(rules, claims, profile, aggregate) {
  const groups = Object.fromEntries(rules.groups.map(g => [g.id, g]));
  const used = {}, counted = new Map();
  const ordered = [...claims].sort((a, b) => (b.manual ? 1 : 0) - (a.manual ? 1 : 0) || String(a.date).localeCompare(String(b.date)) || (a.added || 0) - (b.added || 0));
  for (const r of ordered) {
    const c = findCategory(rules, r.cat);
    if (!c || !['relief', 'gift', 'rebate'].includes(c.kind)) continue;
    if (!r.manual && eligibility(rules, r, profile).state !== 'yes') { counted.set(r.id, 0); continue; }
    const chain = [c, ...(c.group ? [groups[c.group]] : [])];
    const room = Math.min(...chain.map(n => capOf(n, aggregate) - (used[n.id] || 0)));
    const take = sen(Math.max(0, Math.min(+r.amount || 0, room)));
    for (const n of chain) used[n.id] = sen((used[n.id] || 0) + take);
    counted.set(r.id, take);
  }
  return { used, counted };
}

// Capital allowance for one asset in a given year of assessment.
export function assetCost(rules, r) {
  const c = findCategory(rules, r.cat);
  const cap = c.capYes ? (r.answer ? c.capYes : c.capNo) : Infinity;
  return sen(Math.min(r.amount, cap));
}
export function assetAllowance(rules, r, ya) {
  const c = findCategory(rules, r.cat), k = ya - yaOf(r), share = (r.share ?? 100) / 100;
  if (!c || c.kind !== 'asset' || k < 0) return 0;
  if (c.small) return k === 0 ? sen(r.amount * share) : 0;
  const cost = assetCost(rules, r), first = cost * (c.first + c.yearly) / 100, each = cost * c.yearly / 100;
  const before = k === 0 ? 0 : Math.min(cost, first + each * (k - 1));
  return sen(Math.min(k === 0 ? first : each, cost - before) * share);
}
export function assetLastYear(rules, r) {
  const c = findCategory(rules, r.cat);
  if (!c || c.kind !== 'asset' || c.small) return yaOf(r);
  return yaOf(r) + Math.max(0, Math.ceil((100 - c.first) / c.yearly - 1e-9) - 1);
}

export const yaOf = r => +String(r.date).slice(0, 4);

// data = { salary (monthly), bonus, other, sales, otherExpenses, otherAllowances, paid, manual: {catId: amount} }
export function compute({ rules, rulesFor = () => rules, profile, data, receipts, extra = {} }) {
  const n = v => Math.max(0, +v || 0);
  const ya = rules.ya, runsBiz = profile.work !== 'employed', hasJob = profile.work !== 'business';
  const mine = receipts.filter(r => yaOf(r) === ya);
  const employment = hasJob ? sen(n(data.salary) * 12 + n(data.bonus)) : 0;
  const other = n(data.other);

  let expenses = 0, allowances = 0, smallUsed = 0;
  const counted = new Map();
  if (runsBiz) {
    expenses = n(data.otherExpenses) + n(extra.expense);
    for (const r of mine) {
      const c = findCategory(rules, r.cat);
      if (c?.kind !== 'expense') continue;
      const v = sen(r.amount * (r.share ?? 100) / 100 * c.pct / 100);
      expenses += v; counted.set(r.id, v);
    }
    allowances = n(data.otherAllowances) + n(extra.allowance);
    for (const r of receipts) {
      const rr = rulesFor(yaOf(r)), c = rr && findCategory(rr, r.cat);
      if (c?.kind !== 'asset' || eligibility(rr, r, profile).state !== 'yes') continue;
      let v = assetAllowance(rr, r, ya);
      if (c.small && v) { v = Math.min(v, sen(rules.business.small.year - smallUsed)); smallUsed += v; }
      allowances += v;
      if (yaOf(r) === ya) counted.set(r.id, v);
    }
  }
  const adjusted = runsBiz ? sen(n(data.sales) - expenses) : 0;
  const allowanceUsed = sen(Math.min(Math.max(0, adjusted), allowances));
  const business = sen(Math.max(0, adjusted) - allowanceUsed);
  const loss = sen(Math.max(0, -adjusted));
  const aggregate = sen(employment + other + business);

  const manual = Object.entries(data.manual || {}).filter(([, v]) => n(v)).map(([cat, v]) => ({ id: 'm:' + cat, cat, amount: n(v), manual: true, date: '' }));
  if (hasJob && employment && data.manual?.epf == null) manual.push({ id: 'm:epf', cat: 'epf', amount: sen(employment * 0.11), manual: true, estimated: true, date: '' });
  const resident = profile.resident !== false;
  const usable = resident ? manual : manual.filter(m => findCategory(rules, m.cat)?.kind === 'gift');
  const a = allocate(rules, [...usable, ...mine], profile, aggregate);
  for (const [k, v] of a.counted) counted.set(k, v);

  const sumKind = kind => sen([...a.counted].reduce((t, [id, v]) => {
    const claim = usable.find(m => m.id === id) || mine.find(r => r.id === id);
    return t + (findCategory(rules, claim.cat).kind === kind ? v : 0);
  }, 0));
  const cappedGifts = rules.groups.find(g => g.capPct != null);
  const gifts = sen(sumKind('gift') + n(extra.gift) + Math.min(n(extra.cappedGift), Math.max(0, capOf(cappedGifts, aggregate) - (a.used[cappedGifts.id] || 0))));
  const spending = sen(sumKind('relief') + (resident ? n(extra.relief) : 0)), zakat = sen(sumKind('rebate') + (resident ? n(extra.zakat) : 0));

  const family = [];
  if (resident) {
    const f = rules.family, spouseClaim = profile.married && profile.spouseIncome === false;
    family.push(['You and dependent relatives', f.self]);
    if (profile.disabled) family.push(['You are registered as disabled', f.disabled]);
    if (spouseClaim) family.push(['Spouse with no income', f.spouse]);
    if (profile.married && profile.spouseDisabled) family.push(['Disabled spouse', f.spouseDisabled]);
    for (const [k, label] of [['kidsU18', 'Children under 18'], ['kidsStudy', 'Children 18+ in college or university'], ['kidsDisabled', 'Disabled children'], ['kidsDisabledStudy', 'Disabled children 18+ in college or university']])
      if (n(profile[k])) family.push([label, f[k] * n(profile[k])]);
  }
  const familyTotal = family.reduce((t, x) => t + x[1], 0);
  const totalIncome = sen(Math.max(0, aggregate - loss - gifts));
  const chargeable = sen(Math.max(0, totalIncome - familyTotal - spending));
  const gross = resident ? taxOn(chargeable, rules.bands) : sen(chargeable * rules.nonResidentRate / 100);
  let lowIncome = 0;
  if (resident && chargeable <= rules.rebate.upTo) {
    lowIncome = rules.rebate.self + (profile.married && profile.spouseIncome === false ? rules.rebate.spouse : 0);
  }
  const rebates = sen(Math.min(gross, lowIncome + zakat));
  const tax = sen(gross - rebates);
  return {
    ya, employment, other, business, adjusted, expenses: sen(expenses), allowances: sen(allowances), allowanceUsed,
    allowanceForward: sen(allowances - allowanceUsed), loss, aggregate, gifts, spending, zakat, family, familyTotal, chargeable, gross, lowIncome, smallUsed: sen(smallUsed),
    rebates, tax, paid: n(data.paid), balance: sen(tax - n(data.paid)),
    band: resident ? bandOf(chargeable, rules.bands) : { rate: rules.nonResidentRate, index: -1 },
    used: a.used, counted, epfEstimated: manual.some(m => m.estimated),
  };
}

// A first home is either in one price range or the other, never both.
export const oneOf = { housing_a: 'housing_b', housing_b: 'housing_a' };
// Every bar on the planning screen: what is claimed (used), the most that can count (cap), and what is left.
export function limits(input) {
  const { rules, profile } = input, t = compute(input), out = [];
  const add = (n, cap, used, type) => { if (cap > 0) out.push({ id: n.id, name: n.name, cap: sen(cap), used: sen(Math.min(used, cap)), left: sen(Math.max(0, cap - used)), type }); };
  if (profile.work !== 'employed') {
    add({ id: 'biz_cost', name: 'Business costs' }, Math.max(+input.data.sales || 0, t.expenses), t.expenses, 'expense');
    add({ id: 'biz_small', name: 'Small business equipment' }, rules.business.small.year, t.smallUsed, 'allowance');
  }
  for (const g of rules.groups) add(g, capOf(g, t.aggregate), t.used[g.id] || 0, g.capPct != null ? 'cappedGift' : 'relief');
  for (const c of rules.categories) {
    if (c.group || (c.payroll && c.id !== 'epf')) continue;
    const used = t.used[c.id] || 0;
    if (t.used[oneOf[c.id]] > 0) continue;
    if (c.kind === 'relief') add(c, c.cap, used, 'relief');
    // Zakat can only cancel tax that is owed. A gift without a limit can at most cancel all income.
    if (c.kind === 'rebate') add(c, Math.max(0, t.gross - Math.min(t.gross, t.lowIncome)), used, 'zakat');
    if (c.kind === 'gift') add(c, c.cap ?? t.aggregate, used, 'gift');
  }
  return out;
}
// "What if I spend this?" plan = { barId: amount }. Nothing here changes the real figures.
export function whatIf(input, plan = {}) {
  const extra = {}; let spend = 0;
  for (const n of limits(input)) { const v = Math.min(n.left, Math.max(0, +plan[n.id] || 0)); extra[n.type] = (extra[n.type] || 0) + v; spend += v; }
  const now = compute(input), then = compute({ ...input, extra });
  return { spend: sen(spend), now: now.tax, then: then.tax, saves: sen(now.tax - then.tax), rate: then.band.rate };
}

// Tax saved by this year's receipts: the same sum with and without them.
export function savedByReceipts(input) {
  const without = compute({ ...input, receipts: input.receipts.filter(r => yaOf(r) !== input.rules.ya) });
  return sen(without.tax - compute(input).tax);
}

// The answer shown for one receipt, given everything already saved.
export function verdict(input, draft) {
  const { rules, profile } = input, c = findCategory(rules, draft.cat);
  const e = eligibility(rules, draft, profile);
  if (e.state !== 'yes') return { ...e, counts: 0, saves: 0 };
  const others = input.receipts.filter(r => r.id !== draft.id);
  const before = compute({ ...input, receipts: others }), after = compute({ ...input, receipts: [...others, draft] });
  const amount = +draft.amount || 0, saves = sen(before.tax - after.tax);
  if (c.kind === 'expense' || c.kind === 'asset') {
    const counts = after.counted.get(draft.id) || 0;
    return { state: !amount || counts >= amount - 0.005 ? 'yes' : counts > 0 ? 'part' : 'full', counts, saves, kind: c.kind, forward: c.kind === 'asset' && !c.small };
  }
  const total = c.kind === 'gift' ? 'gifts' : c.kind === 'rebate' ? 'zakat' : 'spending';
  const counts = sen(after[total] - before[total]);
  const group = rules.groups.find(g => g.id === c.group);
  const nodes = [c, group].filter(Boolean).filter(x => x.cap != null || x.capPct != null)
    .map(x => ({ name: x.name, cap: capOf(x, after.aggregate), left: sen(capOf(x, after.aggregate) - (after.used[x.id] || 0)) }))
    .sort((a, b) => a.left - b.left);
  return { state: !amount || counts >= amount - 0.005 ? 'yes' : counts > 0 ? 'part' : 'full', counts, saves, kind: c.kind, limit: nodes[0] };
}

// ---- 7-year retention ----
// LHDN counts 7 years from the end of the year the return is filed, not from the receipt date.
export function keepUntil(r, { rulesFor, years = {}, keepYears = 7 }) {
  const rules = rulesFor(yaOf(r)), last = rules ? assetLastYear(rules, r) : yaOf(r);
  return Math.max(...[yaOf(r), last].map(y => Math.max(y + 1, +years[y]?.filedYear || 0))) + keepYears; // keep to 31 Dec of this year
}
export const isExpired = (r, today, ctx) => !ctx.years?.[yaOf(r)]?.hold && +today.slice(0, 4) > keepUntil(r, ctx);
