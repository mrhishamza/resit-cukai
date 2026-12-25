// On-phone storage (IndexedDB). Receipt details, receipt files and settings live in separate tables.
let opening;
const open = () => opening ||= new Promise((ok, no) => {
  const q = indexedDB.open('resit-cukai', 1);
  q.onupgradeneeded = () => { q.result.createObjectStore('receipts', { keyPath: 'id' }); q.result.createObjectStore('files'); q.result.createObjectStore('kv'); };
  q.onsuccess = () => ok(q.result); q.onerror = () => { opening = null; no(q.error); };
});
async function tx(names, mode, work) {
  const db = await open();
  return new Promise((ok, no) => {
    const t = db.transaction(names, mode); let out;
    t.oncomplete = () => ok(out instanceof IDBRequest ? out.result : out); t.onabort = t.onerror = () => no(t.error);
    out = work(...names.map(n => t.objectStore(n)));
  });
}
export const store = {
  get: k => tx(['kv'], 'readonly', s => s.get(k)),
  set: (k, v) => tx(['kv'], 'readwrite', s => { s.put(v, k); }),
  receipts: () => tx(['receipts'], 'readonly', s => s.getAll()),
  // Files are kept as raw bytes, because some iPhone versions lose stored Blob objects.
  file: async id => { const f = await tx(['files'], 'readonly', s => s.get(id)); return f?.bytes ? new Blob([f.bytes], { type: f.type }) : null; },
  save: async (r, blob) => {
    const f = blob && { bytes: await blob.arrayBuffer(), type: blob.type };
    return tx(['receipts', 'files'], 'readwrite', (a, b) => { a.put(r); if (f) b.put(f, r.id); });
  },
  // Removes receipts and records the deletion in one step, so the Drive copies can be deleted at the next sync.
  remove: (list, tombs) => tx(['receipts', 'files', 'kv'], 'readwrite', (a, b, k) => { for (const r of list) { a.delete(r.id); b.delete(r.id); } k.put(tombs, 'tombs'); }),
};
