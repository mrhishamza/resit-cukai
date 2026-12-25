// Turns raw receipt text into shop, date, total and a suggested category. Pure functions.
const MONTHS = { jan: 1, feb: 2, mar: 3, mac: 3, apr: 4, may: 5, mei: 5, jun: 6, jul: 7, aug: 8, ogo: 8, ogos: 8, sep: 9, oct: 10, okt: 10, nov: 11, dec: 12, dis: 12 };
const p2 = n => String(n).padStart(2, '0');

function validDate(y, m, d, today) {
  if (y < 100) y += 2000;
  const t = new Date(y, m - 1, d);
  if (t.getMonth() !== m - 1 || t.getDate() !== d || y < 2000) return null;
  const s = `${y}-${p2(m)}-${p2(d)}`;
  return s <= today ? s : null;
}

export function findDate(text, today) {
  const hits = [];
  const add = (i, v) => { if (v) { const line = text.slice(text.lastIndexOf('\n', i) + 1, i + 24); hits.push({ v, i, score: /date|tarikh/i.test(line) ? 1 : 0 }); } };
  for (const m of text.matchAll(/\b(20\d\d)[\/\-.](\d{1,2})[\/\-.](\d{1,2})\b/g)) add(m.index, validDate(+m[1], +m[2], +m[3], today));
  for (const m of text.matchAll(/\b(\d{1,2})[\/\-.](\d{1,2})[\/\-.](20\d\d|\d\d)\b/g)) add(m.index, validDate(+m[3], +m[2], +m[1], today));
  for (const m of text.matchAll(/\b(\d{1,2})[ \-\/]?([A-Za-z]{3,9})[ \-\/,]*(20\d\d|\d\d)\b/g)) {
    const mo = MONTHS[m[2].toLowerCase()] || MONTHS[m[2].slice(0, 3).toLowerCase()];
    if (mo) add(m.index, validDate(+m[3], mo, +m[1], today));
  }
  hits.sort((a, b) => b.score - a.score || a.i - b.i);
  return hits[0]?.v || null;
}

const money = s => [...s.matchAll(/(\d{1,3}(?:[, ]\d{3})+|\d+)\s?[.,]\s?(\d{2})(?!\d)/g)].map(m => +(m[1].replace(/[, ]/g, '') + '.' + m[2]));
const SKIP = /sub\s?-?total|total\s*(qty|quantity|item|saving|disc|point|tax|gst|sst)|(tax|sst|gst|discount|diskaun|saving|jimat)\s*total|jumlah\s*(kuantiti|item|diskaun|cukai)|change|baki|cash|tunai|tendered|rounding|pelarasan/i;
const TIERS = [/grand\s*total|jumlah\s*besar|amount\s*(due|payable)|total\s*(amount\s*)?(due|payable|sales|incl)|nett?\s*(total|amount)|jumlah\s*(perlu\s*)?(bayar|dibayar)|total\s*rm|total\s*\(?(myr|rm)/i, /\bt[o0]ta[l1i]\b|\bjumlah\b|\bamount\b|\bamaun\b/i];

export function findTotal(text) {
  const lines = text.split(/\n/).map(l => l.trim()).filter(Boolean);
  for (const tier of TIERS) {
    const found = [];
    lines.forEach((l, i) => {
      if (!tier.test(l) || SKIP.test(l)) return;
      const here = money(l), next = here.length || !lines[i + 1] || SKIP.test(lines[i + 1]) ? [] : money(lines[i + 1]);
      const v = (here.length ? here : next).at(-1);
      if (v) found.push(v);
    });
    if (found.length) return { amount: Math.max(...found), sure: true };
  }
  const all = lines.filter(l => !SKIP.test(l)).flatMap(money);
  return all.length ? { amount: Math.max(...all), sure: false } : { amount: null, sure: false };
}

const DULL = /^(tax\s*)?invoice|receipt|resit|invois|cash\s*bill|welcome|selamat|thank|terima|date|tarikh|tel|fax|gst|sst|reg|no\.?\s|table|cashier/i;
export function findShop(text) {
  const lines = text.split(/\n/).map(l => l.replace(/[^\p{L}\p{N}&'’.\-()\/ ]/gu, ' ').replace(/\s+/g, ' ').trim());
  const good = lines.slice(0, 10).filter(l => (l.match(/\p{L}/gu) || []).length >= 4 && !DULL.test(l) && (l.match(/\p{L}/gu) || []).length / l.length > 0.5);
  const s = good.find(l => /sdn|bhd|enterprise|trading|klinik|kedai|farmasi|pharmacy|hospital/i.test(l)) || good[0] || '';
  return s.replace(/\s*\(?\d{5,}.*$/, '').slice(0, 60).trim();
}

const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export function suggest(text, shop, categories, limit = 3) {
  const hay = ` ${text.toLowerCase().replace(/\s+/g, ' ')} `, top = ` ${(shop || '').toLowerCase()} `;
  return categories.map(c => {
    let score = 0;
    for (const w of c.words || []) {
      const re = new RegExp(`(^|[^\\p{L}\\p{N}])${esc(w)}${w.length > 5 ? '' : '(?![\\p{L}\\p{N}])'}`, 'u');
      if (re.test(hay)) score += w.includes(' ') ? 3 : w.length > 4 ? 2 : 1;
      if (re.test(top)) score += 2;
    }
    return { id: c.id, score };
  }).filter(x => x.score).sort((a, b) => b.score - a.score).slice(0, limit);
}

export function parseReceipt(text, today) {
  const t = findTotal(text);
  return { shop: findShop(text), date: findDate(text, today), amount: t.amount, sure: t.sure };
}
