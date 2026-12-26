import { blurF, clamp, newImg, resize, resizeF, type Img } from './image.ts';
import { bleed } from './enhance.ts';

export interface Cut {
  /** Warna desain setelah sisa warna latar dibersihkan dari tepinya. */
  fg: Img;
  alpha: Uint8ClampedArray;
}

const LUT = new Float32Array(256);
for (let i = 0; i < 256; i++) LUT[i] = i <= 10 ? i / 255 / 12.92 : Math.pow((i / 255 + 0.055) / 1.055, 2.4);
const cbrt = Math.cbrt;
export function oklab(r: number, g: number, b: number, o: Float32Array | number[], k = 0) {
  const R = LUT[r | 0], G = LUT[g | 0], B = LUT[b | 0];
  const l = cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  o[k] = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  o[k + 1] = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  o[k + 2] = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
}
/** Seperti oklab, tetapi beda warna di daerah nyaris hitam diredam: derau foto di sana tidak terlihat mata. */
export function oklabDim(r: number, g: number, b: number, o: Float32Array | number[], k = 0) {
  const R = LUT[r | 0] + 0.014, G = LUT[g | 0] + 0.014, B = LUT[b | 0] + 0.014;
  const l = cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  o[k] = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  o[k + 1] = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  o[k + 2] = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
}
function toLab(a: Img) {
  const o = new Float32Array(a.w * a.h * 3);
  for (let i = 0, p = 0; i < o.length; i += 3, p += 4) oklabDim(a.data[p], a.data[p + 1], a.data[p + 2], o, i);
  return o;
}
const median = (v: number[]) => v.sort((a, b) => a - b)[v.length >> 1] ?? 0;

export interface Backdrop {
  /** Seberapa seragam bingkai gambar, 0..1. Di atas 0.8 aman memakai metode warna. */
  uniform: number;
  fabric: boolean;
  colour: [number, number, number];
}

function ring(w: number, h: number) {
  const t = Math.max(2, Math.round(Math.min(w, h) * 0.03));
  const idx: number[] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (x < t || y < t || x >= w - t || y >= h - t) idx.push(y * w + x);
  return idx;
}

/** Kenali latar dari bingkai gambar: polos, kain berlipat, atau foto. */
export function inspect(img: Img): Backdrop {
  const s = 300 / Math.max(img.w, img.h);
  const a = resize(img, img.w * s, img.h * s, true);
  const lab = toLab(a), idx = ring(a.w, a.h);
  const mL = median(idx.map((i) => lab[i * 3])), ma = median(idx.map((i) => lab[i * 3 + 1])), mb = median(idx.map((i) => lab[i * 3 + 2]));
  let ok = 0, sp = 0;
  for (const i of idx) {
    const dc = Math.hypot(lab[i * 3 + 1] - ma, lab[i * 3 + 2] - mb), dl = Math.abs(lab[i * 3] - mL);
    if (dc < 0.045 && dl < 0.17) { ok++; sp += dl; }
  }
  const px = (c: number) => median(idx.map((i) => a.data[i * 4 + c]));
  return { uniform: ok / idx.length, fabric: sp / Math.max(1, ok) > 0.012, colour: [px(0), px(1), px(2)] };
}

export interface ColourOpt {
  /** 0..100 */
  tolerance: number;
  /** Buang juga daerah tertutup di dalam desain yang warnanya sama dengan latar. */
  holes: boolean;
  /** Ratakan bayangan lipatan kain pada desain. */
  flatten: boolean;
}

/** Hapus latar polos atau kain dengan mengikuti warna latar setempat. */
export function cutByColour(img: Img, o: ColourOpt): Cut {
  const { w, h } = img, long = Math.max(w, h), N = w * h;
  const ss = Math.min(1, 420 / long);
  const sm = resize(img, w * ss, h * ss, true);
  const map = localBackdrop(sm, o.tolerance);

  // Jarak setiap piksel ke warna latar di tempat itu.
  const T = 0.028 + (o.tolerance / 100) * 0.13;
  const big = resizeF(map, sm.w, sm.h, w, h, 3, true);
  const dist = new Float32Array(N);
  const p3 = [0, 0, 0], q3 = [0, 0, 0];
  for (let i = 0; i < N; i++) {
    oklabDim(img.data[i * 4], img.data[i * 4 + 1], img.data[i * 4 + 2], p3);
    oklabDim(clamp(big[i * 3], 0, 255), clamp(big[i * 3 + 1], 0, 255), clamp(big[i * 3 + 2], 0, 255), q3);
    const dl = (p3[0] - q3[0]) * 0.8, da = (p3[1] - q3[1]) * 1.5, db = (p3[2] - q3[2]) * 1.5;
    dist[i] = Math.sqrt(dl * dl + da * da + db * db);
  }
  const bg = new Uint8Array(N);
  flood(dist, bg, w, h, T);
  sweep(img, bg, w, h, T * 0.62, Math.round(long / 110));
  if (o.holes) {
    // Daerah tertutup hanya dibuang bila benar-benar sewarna latar.
    const inner = new Uint8Array(N);
    for (let i = 0; i < N; i++) inner[i] = !bg[i] && dist[i] < T * 0.75 ? 1 : 0;
    components(inner, w, h, (px) => {
      if (px.length < Math.max(12, (long / 260) ** 2)) return;
      for (const i of px) bg[i] = 1;
    });
  }
  // Bintik kain yang tertinggal.
  const rest = new Uint8Array(N);
  for (let i = 0; i < N; i++) rest[i] = bg[i] ? 0 : 1;
  const speck = Math.max(6, (long / 220) ** 2);
  components(rest, w, h, (px) => {
    if (px.length > speck * 6) return;
    let m = 0;
    for (const i of px) m += dist[i];
    if (px.length < speck || m / px.length < T * 1.6) for (const i of px) bg[i] = 1;
  });

  const cut = refine(img, bg, dist, big, Math.max(2, Math.round(long / 900)));
  if (o.flatten) flattenFolds(cut.fg, cut.alpha, big);
  return cut;
}

/** Peta warna latar resolusi kecil, diteruskan ke bawah desain. */
function localBackdrop(sm: Img, tol: number): Float32Array {
  const { w, h } = sm, lab = toLab(sm), idx = ring(w, h);
  const c = [0, 1, 2].map((k) => median(idx.map((i) => lab[i * 3 + k])));
  const ok = idx.filter((i) => Math.hypot(lab[i * 3 + 1] - c[1], lab[i * 3 + 2] - c[2]) < 0.06);
  const Ls = ok.map((i) => lab[i * 3]).sort((a, b) => a - b);
  const lo = (Ls[Math.floor(Ls.length * 0.02)] ?? c[0]) - 0.05, hi = (Ls[Math.floor(Ls.length * 0.98)] ?? c[0]) + 0.05;
  // Merambat dari bingkai: tiap langkah dibandingkan dengan warna kain tepat di sebelahnya,
  // jadi gradasi lipatan ikut terbawa sedangkan garis desain menghentikannya.
  const mask = creep(lab, w, h, c, lo - 0.06, hi + 0.06, 0.024 + (tol / 100) * 0.04, 0.05 + (tol / 100) * 0.08);
  let map = new Float32Array(0);
  const er = erode(mask, w, h, 2);
  const src = newImg(w, h);
  let n = 0;
  const put = (i: number) => { src.data.set(sm.data.subarray(i * 4, i * 4 + 3), i * 4); src.data[i * 4 + 3] = 255; };
  for (let i = 0; i < w * h; i++) if (er[i]) { put(i); n++; }
  if (n < 20) idx.forEach(put);
  const f = bleed(src);
  map = new Float32Array(w * h * 3);
  for (let k = 0; k < 3; k++) {
    const ch = new Float32Array(w * h);
    for (let i = 0; i < ch.length; i++) ch[i] = f.data[i * 4 + k];
    const soft = blurF(ch, w, h, 0.8), wide = blurF(ch, w, h, 8);
    // Jauh di bawah desain pakai versi yang lebih halus.
    for (let i = 0; i < ch.length; i++) map[i * 3 + k] = er[i] ? soft[i] : wide[i] * 0.35 + soft[i] * 0.65;
  }
  return map;
}

function creep(lab: Float32Array, w: number, h: number, c: number[], lo: number, hi: number, step: number, chroma: number) {
  const N = w * h, out = new Uint8Array(N), ref = new Float32Array(N * 3), q = new Int32Array(N);
  let n = 0, k = 0;
  const go = (i: number, from: number) => {
    if (out[i]) return;
    const p = i * 3, L = lab[p], a = lab[p + 1], b = lab[p + 2];
    if (L < lo || L > hi || Math.hypot(a - c[1], b - c[2]) > chroma) return;
    const r = from < 0 ? -1 : from * 3;
    if (r >= 0 && Math.hypot(L - ref[r], (a - ref[r + 1]) * 1.5, (b - ref[r + 2]) * 1.5) > step) return;
    for (let j = 0; j < 3; j++) ref[p + j] = r < 0 ? lab[p + j] : ref[r + j] * 0.6 + lab[p + j] * 0.4;
    out[i] = 1; q[n++] = i;
  };
  for (let x = 0; x < w; x++) { go(x, -1); go((h - 1) * w + x, -1); }
  for (let y = 0; y < h; y++) { go(y * w, -1); go(y * w + w - 1, -1); }
  while (k < n) {
    const i = q[k++], x = i % w;
    if (x > 0) go(i - 1, i);
    if (x < w - 1) go(i + 1, i);
    if (i >= w) go(i - w, i);
    if (i < w * (h - 1)) go(i + w, i);
  }
  return out;
}

/** Lanjutkan beberapa piksel dari batas latar, dibandingkan dengan warna kain tepat di sebelahnya. */
function sweep(img: Img, bg: Uint8Array, w: number, h: number, T: number, reach: number) {
  const N = w * h, d = img.data, ref = new Map<number, [number, number, number]>(), lab = [0, 0, 0], q = [0, 0, 0];
  let front: number[] = [];
  for (let i = 0; i < N; i++) {
    if (!bg[i]) continue;
    const x = i % w;
    if ((x > 0 && !bg[i - 1]) || (x < w - 1 && !bg[i + 1]) || (i >= w && !bg[i - w]) || (i < N - w && !bg[i + w])) {
      // Rata-rata latar beberapa piksel di belakang batas.
      let r = 0, g = 0, b = 0, n = 0;
      const y = (i / w) | 0;
      for (let dy = -4; dy <= 4; dy += 2) for (let dx = -4; dx <= 4; dx += 2) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h || !bg[yy * w + xx]) continue;
        const p = (yy * w + xx) * 4;
        r += d[p]; g += d[p + 1]; b += d[p + 2]; n++;
      }
      ref.set(i, [r / n, g / n, b / n]);
      front.push(i);
    }
  }
  for (let k = 0; k < reach && front.length; k++) {
    const next: number[] = [];
    for (const i of front) {
      const x = i % w, c = ref.get(i)!;
      oklabDim(c[0], c[1], c[2], q);
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
        if (j < 0 || j >= N || bg[j]) continue;
        const p = j * 4;
        oklabDim(d[p], d[p + 1], d[p + 2], lab);
        if (Math.hypot((lab[0] - q[0]) * 0.8, (lab[1] - q[1]) * 1.5, (lab[2] - q[2]) * 1.5) > T) continue;
        bg[j] = 1;
        ref.set(j, [c[0] * 0.92 + d[p] * 0.08, c[1] * 0.92 + d[p + 1] * 0.08, c[2] * 0.92 + d[p + 2] * 0.08]);
        next.push(j);
      }
    }
    front = next;
  }
}

function flood(d: Float32Array, out: Uint8Array, w: number, h: number, T: number) {
  const st = new Int32Array(w * h);
  let n = 0;
  const push = (i: number) => { if (!out[i] && d[i] < T) { out[i] = 1; st[n++] = i; } };
  for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
  while (n) {
    const i = st[--n], x = i % w;
    if (x > 0) push(i - 1);
    if (x < w - 1) push(i + 1);
    if (i >= w) push(i - w);
    if (i < w * (h - 1)) push(i + w);
  }
}

/** Telusuri daerah terhubung (8 arah). */
export function components(m: Uint8Array, w: number, h: number, cb: (px: Int32Array) => void) {
  const seen = new Uint8Array(m.length), st = new Int32Array(m.length);
  for (let s = 0; s < m.length; s++) {
    if (!m[s] || seen[s]) continue;
    let n = 1, q = 0;
    st[0] = s; seen[s] = 1;
    while (q < n) {
      const i = st[q++], x = i % w, y = (i / w) | 0;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= w) continue;
          const j = yy * w + xx;
          if (m[j] && !seen[j]) { seen[j] = 1; st[n++] = j; }
        }
      }
    }
    cb(st.subarray(0, n));
  }
}

function erode(m: Uint8Array, w: number, h: number, r: number) {
  let a: Uint8Array = m;
  for (let k = 0; k < r; k++) {
    const b = new Uint8Array(m.length);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x;
      b[i] = a[i] && (x === 0 || a[i - 1]) && (x === w - 1 || a[i + 1]) && (y === 0 || a[i - w]) && (y === h - 1 || a[i + w]) ? 1 : 0;
    }
    a = b;
  }
  return a;
}

/** Hitung tepi halus dan bersihkan sisa warna latar (halo) di garis batas. */
function refine(img: Img, bg: Uint8Array, dist: Float32Array, back: Float32Array, r: number): Cut {
  const { w, h } = img, N = w * h;
  const alpha = new Uint8ClampedArray(N);
  const fg = newImg(w, h);
  fg.data.set(img.data);
  // Langkah ke batas, dari dua sisi.
  const step = new Uint8Array(N);
  let front: number[] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    alpha[i] = bg[i] ? 0 : 255;
    fg.data[i * 4 + 3] = 255;
    if ((x > 0 && bg[i - 1] !== bg[i]) || (x < w - 1 && bg[i + 1] !== bg[i]) || (y > 0 && bg[i - w] !== bg[i]) || (y < h - 1 && bg[i + w] !== bg[i])) { step[i] = 1; front.push(i); }
  }
  const band = front.slice();
  for (let k = 2; k <= r; k++) {
    const nx: number[] = [];
    for (const i of front) {
      const x = i % w;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w])
        if (j >= 0 && j < N && !step[j] && (!bg[j] || k <= 2)) { step[j] = k; nx.push(j); band.push(j); }
    }
    front = nx;
  }
  const R = r + 1;
  for (const i of band) {
    const x = i % w, y = (i / w) | 0;
    // Warna desain di sekitar: piksel yang paling berbeda dari latar.
    let m = 0;
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
      const j = yy * w + xx;
      if (!bg[j] && dist[j] > m) m = dist[j];
    }
    if (m === 0) continue;
    let F0 = 0, F1 = 0, F2 = 0, W = 0;
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
      const j = yy * w + xx;
      if (bg[j] || dist[j] < m * 0.72) continue;
      const wt = 1 / (1 + dx * dx + dy * dy), p = j * 4;
      F0 += img.data[p] * wt; F1 += img.data[p + 1] * wt; F2 += img.data[p + 2] * wt; W += wt;
    }
    F0 /= W; F1 /= W; F2 /= W;
    const p = i * 4, B0 = back[i * 3], B1 = back[i * 3 + 1], B2 = back[i * 3 + 2];
    const v0 = F0 - B0, v1 = F1 - B1, v2 = F2 - B2, len = v0 * v0 + v1 * v1 + v2 * v2;
    if (len < 60) continue;
    let a = ((img.data[p] - B0) * v0 + (img.data[p + 1] - B1) * v1 + (img.data[p + 2] - B2) * v2) / len;
    a = clamp((a - 0.12) / 0.76, 0, 1);
    alpha[i] = a * 255;
    if (a < 0.97) { fg.data[p] = F0; fg.data[p + 1] = F1; fg.data[p + 2] = F2; }
  }
  return { fg, alpha };
}

/** Bagi warna desain dengan terang-gelap kain di sekitarnya. */
function flattenFolds(fg: Img, alpha: Uint8ClampedArray, back: Float32Array) {
  const N = alpha.length;
  let s = 0, n = 0;
  const lum = (i: number) => back[i * 3] * 0.3 + back[i * 3 + 1] * 0.59 + back[i * 3 + 2] * 0.11;
  for (let i = 0; i < N; i += 17) { s += lum(i); n++; }
  const ref = s / n, trust = clamp((ref - 8) / 50, 0, 1);
  for (let i = 0; i < N; i++) {
    if (!alpha[i]) continue;
    const g = 1 + (clamp((ref + 4) / (lum(i) + 4), 0.6, 1.8) - 1) * trust;
    const p = i * 4;
    fg.data[p] *= g; fg.data[p + 1] *= g; fg.data[p + 2] *= g;
  }
}

/** Masukan model: RGB 1024x1024. */
export function matteInput(img: Img, mean: number[], std: number[], size = 1024) {
  const a = resize(img, size, size, true), n = size * size, x = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) x[c * n + i] = (a.data[i * 4 + c] / 255 - mean[c]) / std[c];
  return x;
}

/** Model kadang ragu di bagian gelap objek. Tegaskan isi dan luar; hanya pita di sekitar garis tepi yang boleh setengah transparan. */
function settle(P: Float32Array, w: number, h: number) {
  const n = w * h, on = new Uint8Array(n), off = new Uint8Array(n);
  let area = 0;
  for (let i = 0; i < n; i++) { on[i] = P[i] >= 0.45 ? 1 : 0; area += on[i]; }
  components(on, w, h, (px) => { if (px.length < Math.max(area * 0.004, 40)) for (const i of px) on[i] = 0; });
  for (let i = 0; i < n; i++) off[i] = 1 - on[i];
  components(off, w, h, (px) => { if (px.length < Math.max(area * 0.01, 60)) for (const i of px) on[i] = 1; });
  const f = new Float32Array(n);
  for (let i = 0; i < n; i++) f[i] = on[i];
  const near = blurF(f, w, h, Math.max(w, h) / 170), o = new Float32Array(n);
  for (let i = 0; i < n; i++) o[i] = near[i] > 0.93 ? 1 : near[i] < 0.07 ? 0 : clamp((P[i] - 0.15) / 0.7, 0, 1);
  return o;
}

/** Terapkan matte dari model: rapikan mengikuti tepi gambar lalu bersihkan halo. */
export function cutByMatte(img: Img, matte: Float32Array, size = 1024): Cut {
  const { w, h } = img, s = Math.min(1, 1500 / Math.max(w, h));
  const gw = Math.round(w * s), gh = Math.round(h * s);
  const g = resize(img, gw, gh, true), n = gw * gh;
  const I = new Float32Array(n);
  for (let i = 0; i < n; i++) I[i] = (g.data[i * 4] * 0.3 + g.data[i * 4 + 1] * 0.59 + g.data[i * 4 + 2] * 0.11) / 255;
  const P = settle(resizeF(matte, size, size, gw, gh, 1, true), gw, gh);
  // Guided filter.
  const sg = Math.max(1.2, Math.max(gw, gh) / 500), eps = 0.0008;
  const mul = (a: Float32Array, b: Float32Array) => { const o = new Float32Array(n); for (let i = 0; i < n; i++) o[i] = a[i] * b[i]; return o; };
  const mI = blurF(I, gw, gh, sg), mP = blurF(P, gw, gh, sg), cI = blurF(mul(I, I), gw, gh, sg), cIP = blurF(mul(I, P), gw, gh, sg);
  const A = new Float32Array(n), B = new Float32Array(n);
  for (let i = 0; i < n; i++) { A[i] = (cIP[i] - mI[i] * mP[i]) / (cI[i] - mI[i] * mI[i] + eps); B[i] = mP[i] - A[i] * mI[i]; }
  const a2 = blurF(A, gw, gh, sg), b2 = blurF(B, gw, gh, sg);
  const AB = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { AB[i * 3] = a2[i]; AB[i * 3 + 1] = b2[i]; AB[i * 3 + 2] = P[i]; }
  const F = resizeF(AB, gw, gh, w, h, 3, true);
  const alpha = new Uint8ClampedArray(w * h);
  for (let i = 0; i < alpha.length; i++) {
    const L = (img.data[i * 4] * 0.3 + img.data[i * 4 + 1] * 0.59 + img.data[i * 4 + 2] * 0.11) / 255;
    const q = F[i * 3] * L + F[i * 3 + 1], m = F[i * 3 + 2];
    const e = 1 - Math.abs(2 * clamp(m, 0, 1) - 1); // hanya percaya penghalus di dekat tepi
    alpha[i] = clamp((q * e + m * (1 - e) - 0.08) / 0.84, 0, 1) * 255;
  }
  // Warna latar di sekitar tepi, untuk dibuang dari piksel setengah transparan.
  const known = newImg(gw, gh);
  for (let i = 0; i < n; i++) if (P[i] < 0.04) { known.data.set(g.data.subarray(i * 4, i * 4 + 3), i * 4); known.data[i * 4 + 3] = 255; }
  const bgc = resize(bleed(known), w, h, true);
  const fg = newImg(w, h);
  fg.data.set(img.data);
  for (let i = 0; i < alpha.length; i++) {
    const p = i * 4, a = alpha[i] / 255;
    fg.data[p + 3] = 255;
    if (a > 0.03 && a < 0.98) for (let c = 0; c < 3; c++) fg.data[p + c] = (img.data[p + c] - (1 - a) * bgc.data[p + c]) / Math.max(a, 0.25);
  }
  return { fg, alpha };
}

/** Tongkat warna: pilih daerah sewarna yang terhubung dengan titik klik. */
export function wand(img: Img, alpha: Uint8ClampedArray, x: number, y: number, tol: number, connected = true): Uint8Array {
  const { w, h } = img, s = y * w + x, sel = new Uint8Array(w * h), c = [0, 0, 0], q = [0, 0, 0];
  oklab(img.data[s * 4], img.data[s * 4 + 1], img.data[s * 4 + 2], c);
  const T = 0.02 + (tol / 100) * 0.2;
  const hit = (i: number) => {
    if (!alpha[i]) return false;
    oklab(img.data[i * 4], img.data[i * 4 + 1], img.data[i * 4 + 2], q);
    return Math.hypot(q[0] - c[0], q[1] - c[1], q[2] - c[2]) < T;
  };
  if (!alpha[s]) return sel;
  if (!connected) { for (let i = 0; i < sel.length; i++) sel[i] = hit(i) ? 1 : 0; return sel; }
  const st = new Int32Array(w * h);
  let n = 1;
  st[0] = s; sel[s] = 1;
  const push = (i: number) => { if (!sel[i] && hit(i)) { sel[i] = 1; st[n++] = i; } };
  while (n) {
    const i = st[--n], xx = i % w;
    if (xx > 0) push(i - 1);
    if (xx < w - 1) push(i + 1);
    if (i >= w) push(i - w);
    if (i < w * (h - 1)) push(i + w);
  }
  return sel;
}
