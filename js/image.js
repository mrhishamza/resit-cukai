// Photo handling and on-phone text recognition. Photos are never uploaded for reading.
async function decode(blob) {
  try { return await createImageBitmap(blob, { imageOrientation: 'from-image' }); } catch { /* older iPhones: use an <img> */ }
  const url = URL.createObjectURL(blob);
  try { const i = new Image(); i.src = url; await i.decode(); return i; } finally { setTimeout(() => URL.revokeObjectURL(url), 5000); }
}
function draw(img, max, filter) {
  const w = img.width || img.naturalWidth, h = img.height || img.naturalHeight, k = Math.min(1, max / Math.max(w, h));
  const c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k);
  const x = c.getContext('2d', { willReadFrequently: !!filter });
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
  if (filter) { // compare each dot with the brightness around it, so faded print, shadows and dark tables all come out clean
    const W = c.width, H = c.height, d = x.getImageData(0, 0, W, H), p = d.data, g = new Uint8Array(W * H), sum = new Float64Array((W + 1) * (H + 1));
    for (let i = 0; i < g.length; i++) g[i] = p[i * 4] * .3 + p[i * 4 + 1] * .59 + p[i * 4 + 2] * .11;
    for (let y = 0; y < H; y++) for (let X = 0, row = 0; X < W; X++) { row += g[y * W + X]; sum[(y + 1) * (W + 1) + X + 1] = sum[y * (W + 1) + X + 1] + row; }
    const R = Math.max(12, Math.round(Math.max(W, H) / 50));
    for (let y = 0; y < H; y++) {
      const t = Math.max(0, y - R), b = Math.min(H, y + R + 1);
      for (let X = 0; X < W; X++) {
        const l = Math.max(0, X - R), r = Math.min(W, X + R + 1), mean = (sum[b * (W + 1) + r] - sum[t * (W + 1) + r] - sum[b * (W + 1) + l] + sum[t * (W + 1) + l]) / ((b - t) * (r - l));
        const i = (y * W + X) * 4, v = Math.max(0, Math.min(255, (g[y * W + X] / (mean + 1) - .6) / .33 * 255));
        p[i] = p[i + 1] = p[i + 2] = v;
      }
    }
    x.putImageData(d, 0, 0);
  }
  return c;
}
// Returns a small JPEG for keeping and a high-contrast picture for reading.
export async function prepare(blob) {
  const img = await decode(blob);
  const keep = await new Promise(r => draw(img, 1800).toBlob(r, 'image/jpeg', .82));
  if (!keep) throw new Error('This photo could not be opened.');
  return { keep, read: draw(img, 2200, true) };
}

let worker, onStep = () => {};
const at = p => new URL('vendor/tesseract/' + p, document.baseURI).href;
async function start() {
  if (!self.Tesseract) await new Promise((ok, no) => { const s = document.createElement('script'); s.src = at('tesseract.min.js'); s.onload = ok; s.onerror = () => no(new Error('reader')); document.head.append(s); });
  return self.Tesseract.createWorker('eng', 1, {
    workerPath: at('worker.min.js'), corePath: at('').replace(/\/$/, ''), langPath: at('').replace(/\/$/, ''),
    gzip: false, workerBlobURL: false, cacheMethod: 'none', errorHandler: () => {},
    logger: m => onStep(m.status === 'recognizing text' ? m.progress : 0),
  });
}
export async function read(canvas, step) {
  onStep = step || onStep;
  const limit = new Promise((_, no) => setTimeout(() => no(new Error('timeout')), 90000));
  try {
    worker ||= start();
    const { data } = await Promise.race([worker.then(w => w.recognize(canvas)), limit]);
    return data.text;
  } catch (e) { worker?.then(w => w.terminate()).catch(() => {}); worker = null; throw e; }
}
