// Minimal ZIP writer and reader (files are stored without compression, since photos are already compressed).
const T = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc = b => { let c = ~0; for (const x of b) c = T[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; };
export function zip(files) { // [{ name, bytes }]
  const out = [], dir = []; let at = 0;
  for (const f of files) {
    const name = new TextEncoder().encode(f.name), h = new DataView(new ArrayBuffer(30)), d = new DataView(new ArrayBuffer(46)), c = crc(f.bytes), n = f.bytes.length;
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x800, true); h.setUint16(12, 33, true); h.setUint32(14, c, true); h.setUint32(18, n, true); h.setUint32(22, n, true); h.setUint16(26, name.length, true);
    d.setUint32(0, 0x02014b50, true); d.setUint16(4, 20, true); d.setUint16(6, 20, true); d.setUint16(8, 0x800, true); d.setUint16(14, 33, true); d.setUint32(16, c, true); d.setUint32(20, n, true); d.setUint32(24, n, true); d.setUint16(28, name.length, true); d.setUint32(42, at, true);
    out.push(h, name, f.bytes); dir.push(d, name); at += 30 + name.length + n;
  }
  const size = dir.reduce((s, x) => s + x.byteLength, 0), e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, size, true); e.setUint32(16, at, true);
  return new Blob([...out, ...dir, e], { type: 'application/zip' });
}
export async function unzip(blob) {
  const b = new Uint8Array(await blob.arrayBuffer()), v = new DataView(b.buffer), out = {}; let e = b.length - 22;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('This is not a backup file from this app.');
  for (let i = v.getUint16(e + 10, true), p = v.getUint32(e + 16, true); i--;) {
    const n = v.getUint32(p + 24, true), l = v.getUint16(p + 28, true), o = v.getUint32(p + 42, true);
    if (v.getUint16(p + 10, true)) throw new Error('This backup was changed by another program and cannot be read.');
    const s = o + 30 + v.getUint16(o + 26, true) + v.getUint16(o + 28, true);
    out[new TextDecoder().decode(b.subarray(p + 46, p + 46 + l))] = b.slice(s, s + n);
    p += 46 + l + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return out;
}
