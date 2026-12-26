import { clamp, newImg, resize, type Img } from './image.ts';
import { components } from './background.ts';

export interface Adjust {
  /** Geser tepi dalam piksel cetak 300 DPI, -3..+3 */
  edge: number;
  /** Haluskan garis tepi, 0..5 */
  smooth: number;
  specks: boolean;
  /** Hilangkan piksel setengah transparan. */
  hard: boolean;
  bright: number;
  contrast: number;
  sat: number;
}
export const NO_ADJUST: Adjust = { edge: 0, smooth: 0, specks: false, hard: false, bright: 0, contrast: 0, sat: 0 };

/** `unit` = panjang satu piksel cetak dalam piksel gambar ini. */
export function adjust(src: Img, a: Adjust, unit: number): Img {
  const o: Img = { w: src.w, h: src.h, data: new Uint8ClampedArray(src.data) };
  if (a.specks) dropSpecks(o);
  if (a.edge) moveEdge(o, a.edge * unit);
  if (a.smooth) smoothEdge(o, a.smooth * unit);
  if (a.hard) for (let i = 3; i < o.data.length; i += 4) o.data[i] = o.data[i] >= 128 ? 255 : 0;
  if (a.bright || a.contrast || a.sat) colour(o, a);
  return o;
}

function colour(o: Img, a: Adjust) {
  const g = Math.pow(2, -a.bright / 100);
  const c = a.contrast / 100, s = 1 + (a.sat / 100) * (a.sat > 0 ? 1.2 : 1);
  const k = c >= 0 ? 1 + c * 1.6 : 1 + c * 0.85;
  const lut = new Float32Array(256);
  for (let i = 0; i < 256; i++) lut[i] = clamp((Math.pow(i / 255, g) - 0.5) * k + 0.5, 0, 1) * 255;
  const d = o.data;
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    const r = lut[d[i]], gg = lut[d[i + 1]], b = lut[d[i + 2]], L = r * 0.3 + gg * 0.59 + b * 0.11;
    d[i] = L + (r - L) * s; d[i + 1] = L + (gg - L) * s; d[i + 2] = L + (b - L) * s;
  }
}

export function dropSpecks(o: Img) {
  const m = new Uint8Array(o.w * o.h);
  for (let i = 0; i < m.length; i++) m[i] = o.data[i * 4 + 3] > 20 ? 1 : 0;
  const min = Math.max(8, (Math.max(o.w, o.h) / 130) ** 2);
  components(m, o.w, o.h, (px) => { if (px.length < min) for (const i of px) o.data[i * 4 + 3] = 0; });
}

function alphaOf(o: Img) {
  const a = new Uint8ClampedArray(o.w * o.h);
  for (let i = 0; i < a.length; i++) a[i] = o.data[i * 4 + 3];
  return a;
}

/** Ciutkan atau lebarkan tepi. Langkah pecahan dicampur supaya geserannya halus. */
function moveEdge(o: Img, amount: number) {
  const { w, h } = o, grow = amount > 0;
  let left = Math.abs(amount), k = 0;
  let a = alphaOf(o);
  while (left > 0.01) {
    const t = Math.min(1, left);
    left -= t;
    const b = new Uint8ClampedArray(a.length), diag = k++ % 2 === 1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x;
      let v = a[i], from = -1;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if ((!dx && !dy) || (!diag && dx && dy)) continue;
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const j = yy * w + xx, n = a[j];
        if (grow ? n > v : n < v) { v = n; from = j; }
      }
      if (grow && from >= 0 && a[i] < 200) for (let c = 0; c < 3; c++) if (a[i] < 8) o.data[i * 4 + c] = o.data[from * 4 + c];
      b[i] = a[i] + (v - a[i]) * t;
    }
    a = b;
  }
  for (let i = 0; i < a.length; i++) o.data[i * 4 + 3] = a[i];
}

/** Buramkan alpha lalu pertegas lagi: gerigi hilang, garis tetap tajam. */
function smoothEdge(o: Img, r: number) {
  const { w, h } = o;
  const f = Math.max(0.5, r);
  let a = new Float32Array(w * h);
  for (let i = 0; i < a.length; i++) a[i] = o.data[i * 4 + 3];
  const R = Math.ceil(f * 1.5), ker = new Float32Array(2 * R + 1);
  let s = 0;
  for (let i = -R; i <= R; i++) s += ker[i + R] = Math.exp((-i * i) / (f * f));
  const pass = (src: Float32Array, dx: number, dy: number) => {
    const out = new Float32Array(src.length);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x, v0 = src[i];
      // Lewati bidang rata: hanya tepi yang perlu dihitung.
      const p = src[clamp(y - dy * R, 0, h - 1) * w + clamp(x - dx * R, 0, w - 1)], q = src[clamp(y + dy * R, 0, h - 1) * w + clamp(x + dx * R, 0, w - 1)];
      if (v0 === p && v0 === q && (v0 === 0 || v0 === 255) && flatAt(src, x, y, dx, dy, R)) { out[i] = v0; continue; }
      let v = 0;
      for (let k = -R; k <= R; k++) v += src[clamp(y + dy * k, 0, h - 1) * w + clamp(x + dx * k, 0, w - 1)] * ker[k + R];
      out[i] = v / s;
    }
    return out;
  };
  const flatAt = (src: Float32Array, x: number, y: number, dx: number, dy: number, n: number) => {
    const v = src[y * w + x];
    for (let k = -n + 1; k < n; k++) if (src[clamp(y + dy * k, 0, h - 1) * w + clamp(x + dx * k, 0, w - 1)] !== v) return false;
    return true;
  };
  a = pass(pass(a, 1, 0), 0, 1);
  const k = 1 + f * 0.9;
  for (let i = 0; i < a.length; i++) o.data[i * 4 + 3] = (a[i] - 127.5) * k + 127.5;
}

/** Pembesaran untuk cetak. `crisp` = Mode Tegas untuk logo dan desain datar. */
export function printScale(src: Img, w: number, h: number, crisp: boolean): Img {
  const up = resize(src, w, h, true);
  if (!crisp) return up;
  const f = Math.max(1, w / src.w), r = clamp(Math.round(f * 1.1), 1, 5);
  return shock(up, r);
}

/** Dorong tiap piksel ke warna terdekat dari dua sisi tepinya. */
function shock(a: Img, r: number): Img {
  const { w, h } = a, o = newImg(w, h), d = a.data;
  const lum = new Uint8Array(w * h);
  for (let i = 0; i < lum.length; i++) { const al = d[i * 4 + 3] / 255; lum[i] = (d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11) * al; }
  const lo = ext(lum, w, h, r, false), hi = ext(lum, w, h, r, true);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, span = hi[i] - lo[i], p = i * 4;
    let q = p;
    if (span > 18) {
      const t = (lum[i] - lo[i]) / span;
      // Ambil warna dari tetangga yang paling dekat ke sisi terdekat.
      const want = t < 0.5 ? lo[i] : hi[i];
      let best = 1e9;
      for (let k = 1; k <= r; k++) for (const [dx, dy] of DIR) {
        const xx = x + dx * k, yy = y + dy * k;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const j = yy * w + xx, e = Math.abs(lum[j] - want) + k * 2;
        if (e < best) { best = e; q = j * 4; }
      }
      const s = clamp(Math.abs(t - 0.5) * 5, 0, 1);
      for (let c = 0; c < 4; c++) o.data[p + c] = d[p + c] * (1 - s) + d[q + c] * s;
      if (d[p + 3] < 8 && d[q + 3] >= 8) for (let c = 0; c < 3; c++) o.data[p + c] = d[q + c];
      continue;
    }
    for (let c = 0; c < 4; c++) o.data[p + c] = d[p + c];
  }
  // Alpha ikut dipertegas.
  for (let i = 3; i < o.data.length; i += 4) { const v = o.data[i]; if (v && v !== 255) o.data[i] = (v - 127.5) * 2.2 + 127.5; }
  return o;
}
const DIR = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]];
function ext(s: Uint8Array, w: number, h: number, r: number, max: boolean) {
  const run = (a: Uint8Array, st: number, n: number, m: number, sm: number) => {
    const o = new Uint8Array(a.length);
    for (let l = 0; l < m; l++) for (let i = 0; i < n; i++) {
      let v = a[l * sm + i * st];
      for (let k = -r; k <= r; k++) { const j = i + k; if (j < 0 || j >= n) continue; const q = a[l * sm + j * st]; if (max ? q > v : q < v) v = q; }
      o[l * sm + i * st] = v;
    }
    return o;
  };
  return run(run(s, 1, w, h, w), w, h, w, 1);
}
