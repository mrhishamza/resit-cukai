// Google Drive backup. Uses the "drive.file" permission: the app can only see files it created itself.
import { GOOGLE_CLIENT_ID } from '../config.js';
const SCOPE = 'https://www.googleapis.com/auth/drive.file', API = 'https://www.googleapis.com/drive/v3/files', UP = 'https://www.googleapis.com/upload/drive/v3/files';
let token = null, until = 0;
export const available = () => !!GOOGLE_CLIENT_ID;
export const connected = () => !!token && Date.now() < until;
// Fetch Google's script early: iPhones block the sign-in window if anything slow happens between the tap and the window.
let gsi;
export const preload = () => gsi ||= new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.onload = ok; s.onerror = () => { gsi = null; no(new Error('Google sign-in could not load. Check your internet connection.')); }; document.head.append(s); });
export async function connect() {
  if (connected()) return;
  if (!self.google?.accounts) await preload();
  await new Promise((ok, no) => self.google.accounts.oauth2.initTokenClient({
    client_id: GOOGLE_CLIENT_ID, scope: SCOPE,
    callback: r => r.access_token ? (token = r.access_token, until = Date.now() + (r.expires_in - 60) * 1000, ok()) : no(new Error('Google Drive was not connected.')),
    error_callback: () => no(new Error('The Google sign-in window was closed.')),
  }).requestAccessToken({ prompt: '' }));
}
async function call(url, opt = {}) {
  const r = await fetch(url, { ...opt, headers: { Authorization: 'Bearer ' + token, ...opt.headers } });
  if (r.status === 401) token = null;
  if (!r.ok) throw Object.assign(new Error(r.status === 401 ? 'Google signed you out. Tap back up again.' : `Google Drive answered with error ${r.status}.`), { status: r.status });
  return r;
}
const json = (body, method = 'POST') => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
async function find(tag) {
  const q = `appProperties has { key='resitcukai' and value='${tag}' } and trashed=false`;
  return (await (await call(`${API}?q=${encodeURIComponent(q)}&fields=files(id)&orderBy=createdTime&pageSize=1`)).json()).files[0]?.id;
}
async function folder(tag, name, parent) {
  return await find(tag) || (await (await call(API + '?fields=id', json({ name, mimeType: 'application/vnd.google-apps.folder', appProperties: { resitcukai: tag }, ...(parent ? { parents: [parent] } : {}) }))).json()).id;
}
async function upload(meta, blob) {
  const b = 'resit' + Math.random().toString(36).slice(2);
  const body = new Blob([`--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${b}\r\nContent-Type: ${blob.type}\r\n\r\n`, blob, `\r\n--${b}--`]);
  return (await (await call(UP + '?uploadType=multipart&fields=id', { method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + b }, body })).json()).id;
}

// Combines two copies. The newest edit wins, and a deletion wins over any older edit.
export function merge(a, b) {
  const tombs = {}, receipts = {}, years = { ...a.years };
  for (const t of [...(a.tombs || []), ...(b.tombs || [])]) tombs[t.id] = { ...tombs[t.id], ...t, driveId: t.driveId || tombs[t.id]?.driveId, at: Math.max(t.at, tombs[t.id]?.at || 0) };
  for (const r of [...(b.receipts || []), ...(a.receipts || [])]) {
    const old = receipts[r.id];
    receipts[r.id] = !old || r.updated >= old.updated ? { ...r, driveId: r.driveId || old?.driveId } : { ...old, driveId: old.driveId || r.driveId };
  }
  for (const [id, t] of Object.entries(tombs)) if (receipts[id]) { if (receipts[id].updated > t.at) { if (!t.gone) receipts[id].driveId ||= t.driveId; delete tombs[id]; } else { t.driveId ||= receipts[id].driveId; delete receipts[id]; } }
  for (const [y, v] of Object.entries(b.years || {})) if (!years[y] || (v.updated || 0) > (years[y].updated || 0)) years[y] = v;
  const profile = (b.profile?.updated || 0) > (a.profile?.updated || 0) ? b.profile : a.profile;
  return { profile, years, receipts: Object.values(receipts), tombs: Object.values(tombs) };
}

// Two-way sync. io = { local(), apply(state), file(id), saveFile(receipt, blob), uploaded(receipt) }
export async function sync(io, step = () => {}) {
  const root = await folder('root', 'Resit Cukai'), dataId = await find('data');
  const remote = dataId ? await (await call(`${API}/${dataId}?alt=media`)).json() : {};
  const m = merge(await io.local(), remote);
  await io.apply(m);
  const folders = {}, yearFolder = async ya => folders[ya] ||= await folder('ya' + ya, 'YA ' + ya, root);
  let done = 0, missing = 0;
  for (const r of m.receipts) {
    step(++done, m.receipts.length);
    const ya = r.date.slice(0, 4), file = await io.file(r.id);
    if (!r.driveId && file) {
      r.driveId = await upload({ name: `${r.date} ${r.shop || 'Receipt'} RM${(+r.amount).toFixed(2)}.${file.type === 'application/pdf' ? 'pdf' : 'jpg'}`.replace(/[\\/]/g, '-'), parents: [await yearFolder(ya)], appProperties: { resitcukai: 'r-' + r.id } }, file);
      r.driveYa = ya; await io.uploaded(r);
    } else if (r.driveId && r.driveYa && r.driveYa !== ya) {
      await call(`${API}/${r.driveId}?addParents=${await yearFolder(ya)}&removeParents=${await yearFolder(r.driveYa)}`, json({}, 'PATCH'));
      r.driveYa = ya; await io.uploaded(r);
    }
    if (!file && r.driveId) {
      try { await io.saveFile(r, await (await call(`${API}/${r.driveId}?alt=media`)).blob()); }
      catch (e) { if (e.status !== 404) throw e; missing++; }
    }
  }
  for (const t of m.tombs) if (t.driveId && !t.gone) {
    try { await call(`${API}/${t.driveId}`, { method: 'DELETE' }); } catch (e) { if (e.status !== 404) throw e; }
    t.gone = true;
  }
  await io.apply(m);
  const body = new Blob([JSON.stringify({ app: 'resit-cukai', version: 1, ...m })], { type: 'application/json' });
  if (dataId) await call(`${UP}/${dataId}?uploadType=media`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body });
  else await upload({ name: 'resit-cukai-data.json', parents: [root], appProperties: { resitcukai: 'data' } }, body);
  return { total: m.receipts.length, missing };
}
