// Loads the yearly tax rules. New years arrive as new files in rules/, so the app itself does not change.
export function checkRules(r, ya) {
  const e = [], ids = new Set(), num = v => typeof v === 'number' && v >= 0;
  if (r?.schema !== 1) return ['Unknown schema'];
  if (r.ya !== ya) e.push(`Year is ${r.ya}, expected ${ya}`);
  if (!Array.isArray(r.bands) || r.bands.at(-1)?.[0] !== null) e.push('Tax bands must end with an open band');
  else r.bands.forEach(([to, rate], i) => { if (!num(rate) || rate > 60 || (i && to !== null && to <= r.bands[i - 1][0]) || (i && rate < r.bands[i - 1][1])) e.push(`Tax band ${i + 1} is wrong`); });
  if (!num(r.family?.self) || !num(r.rebate?.upTo) || !num(r.nonResidentRate)) e.push('Missing family, rebate or non-resident figures');
  if (!r.sources?.length) e.push('No sources');
  if (!r.business?.small || !r.business.expenses?.length || !r.business.assets?.length || !r.business.none) e.push('Missing business section');
  if (!r.categories?.length || !r.groups?.length) return [...e, 'Missing categories or groups'];
  const groups = new Set(r.groups.map(g => g.id));
  for (const g of r.groups) if (!num(g.cap) && !num(g.capPct)) e.push(`Group ${g.id} has no limit`);
  for (const c of [...r.groups, ...r.categories, ...(r.business?.expenses || []), ...(r.business?.assets || []), ...(r.business?.none || [])]) {
    if (ids.has(c.id)) e.push(`Duplicate id ${c.id}`); ids.add(c.id);
    if (!c.name) e.push(`${c.id} has no name`);
    if (c.group && !groups.has(c.group)) e.push(`${c.id} is in unknown group ${c.group}`);
    if (c.kind === 'none' && !c.why) e.push(`${c.id} does not say why`);
    if (c.kind === 'relief' && !c.group && !num(c.cap)) e.push(`${c.id} has no limit`);
  }
  return e;
}

const KEY = 'rules-cache';
export async function loadRules(store) {
  let index, all = {}, online = false, serverDate = null, problem = '';
  try {
    const res = await fetch('./rules/index.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error('rules index ' + res.status);
    index = await res.json(); online = !res.headers.get('x-from-cache');
    serverDate = online ? res.headers.get('date') : null;
    for (const y of index.years) {
      const f = await fetch('./rules/' + y.file + '?rev=' + y.rev);
      if (!f.ok) { problem = `Rules for ${y.ya} did not load.`; continue; }
      const r = await f.json(), errors = checkRules(r, y.ya);
      if (errors.length) problem = `Rules for ${y.ya} were skipped because the file has a mistake.`; else all[y.ya] = r;
    }
  } catch { problem = 'You are offline, so the app is using the rules it saved earlier.'; }
  const saved = await store.get(KEY).catch(() => null);
  if (saved) { all = { ...saved.all, ...all }; index ||= saved.index; }
  if (!Object.keys(all).length) throw new Error('The tax rules could not be loaded. Connect to the internet and open the app again.');
  await store.set(KEY, { index, all, at: online ? Date.now() : saved?.at }).catch(() => {});
  const years = Object.keys(all).map(Number).sort();
  const pick = ya => all[ya] || all[ya > years.at(-1) ? years.at(-1) : years[0]];
  return { index, all, years, pick, exact: ya => !!all[ya], online, serverDate, problem, checkedAt: online ? Date.now() : saved?.at };
}
