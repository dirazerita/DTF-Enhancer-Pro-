import { blurF, clamp, newImg, resize, resizeF, type Img } from './image.ts';
import { analyse, bleed } from './enhance.ts';

export interface Cut {
  /** Warna desain setelah sisa warna latar dibersihkan dari tepinya. */
  fg: Img;
  alpha: Uint8ClampedArray;
  /** Lubang dalam yang sengaja dibuang; penggabung tidak boleh menutupnya lagi. */
  hole?: Uint8Array;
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
/** Beda warna setelah latar diterangkan atau digelapkan sampai seterang piksel: lipatan kain mendekati nol, tinta tidak. */
function hueGap(r: number, g: number, b: number, R0: number, G0: number, B0: number) {
  const r1 = LUT[r | 0], g1 = LUT[g | 0], b1 = LUT[b | 0], r2 = LUT[R0 | 0], g2 = LUT[G0 | 0], b2 = LUT[B0 | 0];
  const k = (0.2126 * r1 + 0.7152 * g1 + 0.0722 * b1 + 0.003) / (0.2126 * r2 + 0.7152 * g2 + 0.0722 * b2 + 0.003);
  linDim(r1, g1, b1, GA); linDim(r2 * k, g2 * k, b2 * k, GB);
  return Math.hypot(GA[1] - GB[1], GA[2] - GB[2]) * 1.5;
}
const GA = [0, 0, 0], GB = [0, 0, 0];
function linDim(r: number, g: number, b: number, o: number[]) {
  const R = r + 0.014, G = g + 0.014, B = b + 0.014;
  const l = cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  o[1] = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  o[2] = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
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

/**
 * Penajaman AI menambah lingkar gelap atau terang di kain sekeliling tinta. Warna yang tidak pernah ada di sekitar titik
 * yang sama pada gambar asal dikembalikan ke rentang aslinya, supaya tidak terbaca sebagai tinta. Null bila gambar tidak diperbesar.
 */
export function dering(img: Img, src: Img, slack = 10): Img | null {
  const { w, h, data: d } = img, W = src.w, H = src.h, s = src.data;
  if (w * h < W * H * 1.7 || Math.abs(w / h / (W / H) - 1) > 0.02) return null;
  const lo = new Uint8ClampedArray(W * H * 3), hi = new Uint8ClampedArray(W * H * 3);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let c = 0; c < 3; c++) {
    let a = 255, b = 0;
    for (let yy = Math.max(0, y - 1); yy <= Math.min(H - 1, y + 1); yy++) for (let xx = Math.max(0, x - 1); xx <= Math.min(W - 1, x + 1); xx++) {
      const v = s[(yy * W + xx) * 4 + c];
      if (v < a) a = v;
      if (v > b) b = v;
    }
    lo[(y * W + x) * 3 + c] = a - slack; hi[(y * W + x) * 3 + c] = b + slack;
  }
  const out = newImg(w, h), e = out.data;
  for (let y = 0; y < h; y++) {
    const fy = clamp(((y + 0.5) * H) / h - 0.5, 0, H - 1), y0 = fy | 0, ty = fy - y0, r0 = y0 * W, r1 = Math.min(H - 1, y0 + 1) * W;
    for (let x = 0; x < w; x++) {
      const fx = clamp(((x + 0.5) * W) / w - 0.5, 0, W - 1), x0 = fx | 0, tx = fx - x0, x1 = Math.min(W - 1, x0 + 1), p = (y * w + x) * 4;
      const a = (r0 + x0) * 3, b = (r0 + x1) * 3, f = (r1 + x0) * 3, g = (r1 + x1) * 3, k1 = (1 - tx) * (1 - ty), k2 = tx * (1 - ty), k3 = (1 - tx) * ty, k4 = tx * ty;
      for (let c = 0; c < 3; c++) {
        const v = d[p + c], L = lo[a + c] * k1 + lo[b + c] * k2 + lo[f + c] * k3 + lo[g + c] * k4;
        if (v < L) { e[p + c] = L; continue; }
        const M = hi[a + c] * k1 + hi[b + c] * k2 + hi[f + c] * k3 + hi[g + c] * k4;
        e[p + c] = v > M ? M : v;
      }
      e[p + 3] = 255;
    }
  }
  return out;
}

/** Hapus latar polos atau kain dengan mengikuti warna latar setempat. `src`: gambar sebelum diperjelas, bila ada. */
export function cutByColour(img: Img, o: ColourOpt, sheet?: Sheet, src?: Img): Cut {
  const calm = src ? dering(img, src) : null, seen = calm ?? img;
  const { w, h } = img, long = Math.max(w, h), N = w * h;
  const ss = Math.min(1, 420 / long);
  const sm = resize(seen, w * ss, h * ss, true);
  const { map, plain } = localBackdrop(sm, o.tolerance, sheet?.w === sm.w && sheet.h === sm.h ? sheet : undefined);

  // `dist`: jarak ke warna latar di tempat itu. `tint` mengabaikan gelap-terang, jadi bayangan lipatan nyaris nol di sana.
  let T = 0.028 + (o.tolerance / 100) * 0.13;
  const T0 = T;
  const big = resizeF(map, sm.w, sm.h, w, h, 3, true);
  const dist = new Float32Array(N), tint = new Float32Array(N);
  const measure = (d: Uint8ClampedArray) => {
    const p3 = [0, 0, 0], q3 = [0, 0, 0];
    for (let i = 0; i < N; i++) {
      const r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2], R = clamp(big[i * 3], 0, 255), G = clamp(big[i * 3 + 1], 0, 255), B = clamp(big[i * 3 + 2], 0, 255);
      oklabDim(r, g, b, p3);
      oklabDim(R, G, B, q3);
      const dl = p3[0] - q3[0], da = (p3[1] - q3[1]) * 1.5, db = (p3[2] - q3[2]) * 1.5;
      dist[i] = Math.sqrt(dl * dl * 0.64 + da * da + db * db);
      tint[i] = Math.hypot(dl * 0.2, hueGap(r, g, b, R, G, B));
    }
  };
  // Lingkar penajaman: warnanya menyeberang ke sisi kain yang berlawanan dari tinta, atau di gambar asal memang masih kain.
  const ring = new Uint8Array(calm ? N : 0);
  measure(img.data);
  if (calm) {
    const d = img.data, e = calm.data, p3 = [0, 0, 0], q3 = [0, 0, 0];
    for (let i = 0; i < N; i++) {
      const p = i * 4;
      if (Math.abs(d[p] - e[p]) + Math.abs(d[p + 1] - e[p + 1]) + Math.abs(d[p + 2] - e[p + 2]) < 12) continue;
      const R = clamp(big[i * 3], 0, 255), G = clamp(big[i * 3 + 1], 0, 255), B = clamp(big[i * 3 + 2], 0, 255);
      oklabDim(e[p], e[p + 1], e[p + 2], p3);
      oklabDim(R, G, B, q3);
      const far = Math.hypot((p3[0] - q3[0]) * 0.8, (p3[1] - q3[1]) * 1.5, (p3[2] - q3[2]) * 1.5);
      const a0 = d[p] - R, a1 = d[p + 1] - G, a2 = d[p + 2] - B, b0 = e[p] - R, b1 = e[p + 1] - G, b2 = e[p + 2] - B;
      const across = a0 * b0 + a1 * b1 + a2 * b2 < 0.1 * Math.hypot(a0, a1, a2) * Math.hypot(b0, b1, b2);
      if (across || (far < T && far < dist[i])) { ring[i] = 1; tint[i] = Math.min(tint[i], across ? 0 : hueGap(e[p], e[p + 1], e[p + 2], R, G, B)); dist[i] = across ? 0 : far; }
    }
  }
  // Naik turunnya benang di bagian yang pasti kain.
  const weave = () => {
    const v: number[] = [];
    for (let i = 0, st = Math.max(1, Math.floor(N / 60000)); i < N; i += st) {
      const x = Math.min(sm.w - 1, ((i % w) * sm.w / w) | 0), y = Math.min(sm.h - 1, (((i / w) | 0) * sm.h / h) | 0);
      if (plain[y * sm.w + x]) v.push(dist[i]);
    }
    return v.length > 200 ? v.sort((p, q) => p - q)[Math.floor(v.length * 0.985)] : 0;
  };
  // Kain rajut atau bertekstur: cari batas pada gambar yang benangnya diratakan, dengan ambang lebih longgar.
  let rough = weave();
  if (rough > T * 0.8) {
    measure(soften(seen, long / 520).data);
    rough = weave();
    T = clamp(rough * 1.25, T, T * 2);
  }
  const bg = new Uint8Array(N), off = new Uint8Array(sheet ? N : 0);
  if (sheet) {
    // Di luar lembar kain (meja, dinding, tangan) semuanya latar.
    const f = resizeF(Float32Array.from(sheet.inside), sm.w, sm.h, w, h, 1, true);
    for (let i = 0; i < N; i++) if (f[i] < 0.98) off[i] = bg[i] = 1;
  }
  flood(dist, bg, w, h, T);
  sweep(seen, bg, w, h, T * 0.62, Math.round(long / 110));
  const hole = new Uint8Array(N);
  if (o.holes) {
    // Daerah tertutup hanya dibuang bila benar-benar sewarna latar.
    const inner = new Uint8Array(N);
    for (let i = 0; i < N; i++) inner[i] = !bg[i] && dist[i] < T * 0.75 ? 1 : 0;
    components(inner, w, h, (px) => {
      if (px.length < Math.max(12, (long / 260) ** 2)) return;
      for (const i of px) bg[i] = hole[i] = 1;
    });
  }
  // Garis lipatan yang tajam memanjang sampai tepi foto; warnanya kain yang lebih gelap atau terang, bukan tinta.
  const line = new Uint8Array(N);
  for (let i = 0; i < N; i++) line[i] = bg[i] ? 0 : 1;
  components(line, w, h, (px) => {
    let m = 0, rim = false;
    for (const i of px) { m += tint[i]; const x = i % w; if (x === 0 || x === w - 1 || i < w || i >= N - w || (sheet && (off[i - 1] || off[i + 1] || off[i - w] || off[i + w]))) rim = true; }
    if (rim && m / px.length < T0 * 0.45) for (const i of px) bg[i] = 1;
  });
  const speck = Math.max(6, (long / 220) ** 2);
  const near = nearDesign(bg, w, h, speck * 6);
  // Goresan tipis dan tulisan kecil sering lebih pudar dari ambang; warnanya tetap berbeda dari kain.
  const faint = new Uint8Array(N), soft = new Uint8Array(N);
  // Hanya di sekitar goresan yang jelas; derau JPEG dan sisa bayangan di luar itu tidak ikut.
  const top = maxAround(tint, w, h, Math.max(3, Math.round(long / 260)));
  for (let i = 0; i < N; i++) faint[i] = bg[i] && !off[i] && tint[i] > T0 * 0.42 && top[i] > T0 * 0.75 && tint[i] > top[i] * 0.25 && near(i) ? 1 : 0;
  components(faint, w, h, (px) => {
    if (px.length < speck * 0.5) return;
    let m = 0;
    for (const i of px) if (tint[i] > m) m = tint[i];
    if (m > T0 * 0.75) for (const i of px) { bg[i] = 0; soft[i] = 1; }
  });
  // Bintik kain yang tertinggal. Titik kecil di dekat desain (titik huruf i, bintang) dipertahankan bila warnanya jelas.
  const rest = new Uint8Array(N);
  for (let i = 0; i < N; i++) rest[i] = bg[i] ? 0 : 1;
  components(rest, w, h, (px) => {
    if (px.length > speck * 6) return;
    let m = 0, top = 0;
    for (const i of px) { m += dist[i]; if (dist[i] > top) top = dist[i]; }
    m /= px.length;
    const keep = near(px[0]) ? px.length >= speck * 0.12 && top > T * 1.5 : px.length >= speck && m >= T * 1.6;
    if (!keep) for (const i of px) bg[i] = 1;
  });

  letterHoles(img, bg, dist, T, hole, long);
  const cut = refine(img, bg, dist, big, Math.max(2, Math.round(long / 420)), soft, ring);
  if (o.flatten) flattenFolds(cut.fg, cut.alpha, big);
  cut.hole = hole;
  return cut;
}

/** Huruf lepas satu warna: isi lubangnya (A, O, R) adalah kain, bukan tinta. Mata tokoh atau pita berwarna-warni tidak disentuh. */
function letterHoles(img: Img, bg: Uint8Array, dist: Float32Array, T: number, hole: Uint8Array, long: number) {
  const { w, h, data: d } = img, N = w * h, ink = new Uint8Array(N), inner = new Uint8Array(N), lab = [0, 0, 0];
  for (let i = 0; i < N; i++) ink[i] = bg[i] ? 0 : 1;
  components(ink, w, h, (px) => {
    if (px.length > N * 0.02) return;
    let top = 0, inside = 0;
    for (const i of px) { if (dist[i] > top) top = dist[i]; }
    const low = Math.max(T * 0.75, top * 0.25);
    for (const i of px) if (dist[i] < low) inside++;
    if (!inside) return;
    const s = [0, 0, 0], q = [0, 0, 0];
    let n = 0;
    for (const i of px) if (dist[i] > top * 0.7) { oklabDim(d[i * 4], d[i * 4 + 1], d[i * 4 + 2], lab); n++; for (let k = 0; k < 3; k++) { s[k] += lab[k]; q[k] += lab[k] * lab[k]; } }
    const spread = Math.sqrt([0, 1, 2].reduce((v, k) => v + Math.max(0, q[k] / n - (s[k] / n) ** 2), 0));
    if (spread < 0.06) for (const i of px) if (dist[i] < low) inner[i] = 1;
  });
  components(inner, w, h, (px) => { if (px.length >= Math.max(6, (long / 520) ** 2)) for (const i of px) bg[i] = hole[i] = 1; });
}

/** Apakah sebuah titik berada di sekitar bagian desain yang cukup besar. */
function nearDesign(bg: Uint8Array, w: number, h: number, min: number) {
  const m = new Uint8Array(bg.length), c = 16, cw = Math.ceil(w / c), ch = Math.ceil(h / c), g = new Uint8Array(cw * ch);
  for (let i = 0; i < m.length; i++) m[i] = bg[i] ? 0 : 1;
  components(m, w, h, (px) => { if (px.length > min) for (const i of px) g[(((i / w) | 0) / c | 0) * cw + ((i % w) / c | 0)] = 1; });
  const wide = grow(g, cw, ch, Math.max(1, Math.round(Math.max(w, h) / 12 / c)), 1);
  return (i: number) => wide[(((i / w) | 0) / c | 0) * cw + ((i % w) / c | 0)] === 1;
}

/** Lembar kain yang terlihat utuh di dalam foto, misalnya kaos di atas meja. */
export interface Sheet { w: number; h: number; region: Uint8Array; inside: Uint8Array; share: number }

/** Cari bidang kain terbesar yang mengelilingi desain, untuk foto kaos yang latarnya ikut terlihat. */
export function findSheet(img: Img): Sheet | null {
  const ss = Math.min(1, 420 / Math.max(img.w, img.h)), sm = resize(img, img.w * ss, img.h * ss, true), { w, h } = sm, lab = toLab(sm);
  const seen = new Uint8Array(w * h);
  let best: Uint8Array | null = null, most = 0;
  for (let gy = 2; gy <= 10; gy++) for (let gx = 2; gx <= 10; gx++) {
    const s = Math.round((gy / 12) * h) * w + Math.round((gx / 12) * w);
    if (seen[s]) continue;
    const c = [lab[s * 3], lab[s * 3 + 1], lab[s * 3 + 2]];
    const m = creep(lab, w, h, c, c[0] - 0.2, c[0] + 0.2, 0.036, 0.075, [s]);
    let n = 0;
    for (let i = 0; i < m.length; i++) if (m[i]) { n++; seen[i] = 1; }
    if (n > most) { most = n; best = m; }
  }
  if (!best || most < w * h * 0.25) return null;
  // Isi lembar: semua yang terkurung kain, tidak tersambung ke tepi foto.
  const inside = new Uint8Array(w * h).fill(1), rest = new Uint8Array(w * h);
  for (let i = 0; i < rest.length; i++) rest[i] = best[i] ? 0 : 1;
  components(rest, w, h, (px) => {
    for (const i of px) { const x = i % w; if (x === 0 || x === w - 1 || i < w || i >= w * (h - 1)) { for (const j of px) inside[j] = 0; return; } }
  });
  const tight = erode(inside, w, h, 2);
  let k = 0;
  for (const v of tight) k += v;
  return k > w * h * 0.45 ? { w, h, region: best, inside: tight, share: k / (w * h) } : null;
}

function soften(a: Img, sigma: number): Img {
  const o = newImg(a.w, a.h), n = a.w * a.h;
  for (let k = 0; k < 3; k++) {
    const ch = new Float32Array(n);
    for (let i = 0; i < n; i++) ch[i] = a.data[i * 4 + k];
    const b = blurF(ch, a.w, a.h, sigma);
    for (let i = 0; i < n; i++) o.data[i * 4 + k] = b[i];
  }
  return o;
}

/** Peta warna latar resolusi kecil, diteruskan ke bawah desain. */
function localBackdrop(sm: Img, tol: number, sheet?: Sheet): { map: Float32Array; plain: Uint8Array } {
  const { w, h } = sm, idx = ring(w, h);
  let mask: Uint8Array = sheet?.region ?? new Uint8Array(0);
  // Benang kain rajut menghentikan rambatan; ulangi pada gambar yang lebih halus sampai bingkainya tertutup.
  for (const smooth of sheet ? [] : [0, 1.4, 2.6]) {
    const lab = toLab(smooth ? soften(sm, smooth) : sm);
    const c = [0, 1, 2].map((k) => median(idx.map((i) => lab[i * 3 + k])));
    const ok = idx.filter((i) => Math.hypot(lab[i * 3 + 1] - c[1], lab[i * 3 + 2] - c[2]) < 0.06);
    const Ls = ok.map((i) => lab[i * 3]).sort((a, b) => a - b);
    const lo = (Ls[Math.floor(Ls.length * 0.02)] ?? c[0]) - 0.05, hi = (Ls[Math.floor(Ls.length * 0.98)] ?? c[0]) + 0.05;
    // Merambat dari bingkai: tiap langkah dibandingkan dengan warna kain tepat di sebelahnya,
    // jadi gradasi lipatan ikut terbawa sedangkan garis desain menghentikannya.
    mask = creep(lab, w, h, c, lo - 0.06, hi + 0.06, 0.024 + (tol / 100) * 0.04, 0.05 + (tol / 100) * 0.08);
    let got = 0;
    const within = erode(mask, w, h, 2);
    for (const i of idx) got += within[i];
    if (got > idx.length * 0.6) break;
  }
  const er = plainOnly(sm, erode(mask, w, h, 2));
  const src = newImg(w, h);
  let n = 0;
  const put = (i: number) => { src.data.set(sm.data.subarray(i * 4, i * 4 + 3), i * 4); src.data[i * 4 + 3] = 255; };
  for (let i = 0; i < w * h; i++) if (er[i]) { put(i); n++; }
  if (n < 20) idx.forEach(put);
  const f = bleed(src);
  const map = new Float32Array(w * h * 3);
  for (let k = 0; k < 3; k++) {
    const ch = new Float32Array(w * h);
    for (let i = 0; i < ch.length; i++) ch[i] = f.data[i * 4 + k];
    const soft = blurF(ch, w, h, 0.8), wide = blurF(ch, w, h, 8);
    // Jauh di bawah desain pakai versi yang lebih halus.
    for (let i = 0; i < ch.length; i++) map[i * 3 + k] = er[i] ? soft[i] : wide[i] * 0.35 + soft[i] * 0.65;
  }
  return { map, plain: er };
}

/** Tulisan tipis tampak hampir sewarna kain setelah dikecilkan. Buang dari contoh kain apa yang warnanya menyimpang dari sekitarnya. */
function plainOnly(sm: Img, mask: Uint8Array) {
  const { w, h, data: d } = sm, N = w * h;
  let m = mask;
  for (const lim of [0.03, 0.022]) {
    const W = new Float32Array(N), ch = [0, 1, 2].map(() => new Float32Array(N));
    for (let i = 0; i < N; i++) if (m[i]) { W[i] = 1; for (let k = 0; k < 3; k++) ch[k][i] = d[i * 4 + k]; }
    const bw = blurF(W, w, h, 7), bc = ch.map((c) => blurF(c, w, h, 7));
    const odd = new Uint8Array(N);
    for (let i = 0; i < N; i++) if (m[i] && bw[i] > 1e-3) {
      const p = i * 4, q = [0, 1, 2].map((k) => clamp(bc[k][i] / bw[i], 0, 255));
      const dl = ((d[p] - q[0]) * 0.3 + (d[p + 1] - q[1]) * 0.59 + (d[p + 2] - q[2]) * 0.11) / 255;
      odd[i] = Math.hypot(dl * 0.15, hueGap(d[p], d[p + 1], d[p + 2], q[0], q[1], q[2])) > lim ? 1 : 0;
    }
    const o = new Uint8Array(N);
    for (let i = 0; i < N; i++) o[i] = m[i] && !odd[i] ? 1 : 0;
    m = o;
  }
  return m;
}

/** Nilai terbesar dalam kotak selebar 2r + 1. */
function maxAround(a: Float32Array, w: number, h: number, r: number) {
  const pass = (src: Float32Array, n: number, m: number, sn: number, sm: number) => {
    const o = new Float32Array(src.length), q = new Int32Array(n);
    for (let k = 0; k < m; k++) {
      const base = k * sm;
      let a0 = 0, a1 = 0;
      for (let i = 0; i < n + r; i++) {
        if (i < n) {
          const v = src[base + i * sn];
          while (a1 > a0 && src[base + q[a1 - 1] * sn] <= v) a1--;
          q[a1++] = i;
        }
        const c = i - r;
        if (c < 0) continue;
        while (q[a0] < c - r) a0++;
        o[base + c * sn] = src[base + q[a0] * sn];
      }
    }
    return o;
  };
  return pass(pass(a, w, h, 1, w), h, w, w, 1);
}

/** Lebarkan nilai v (0 atau 1) sejauh r piksel. */
function grow(m: Uint8Array, w: number, h: number, r: number, v: 0 | 1) {
  let a = m;
  for (let k = 0; k < r; k++) {
    const b = a.slice();
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (a[i] !== v && ((x > 0 && a[i - 1] === v) || (x < w - 1 && a[i + 1] === v) || (y > 0 && a[i - w] === v) || (y < h - 1 && a[i + w] === v))) b[i] = v;
    }
    a = b;
  }
  return a;
}

function creep(lab: Float32Array, w: number, h: number, c: number[], lo: number, hi: number, step: number, chroma: number, seeds?: number[]) {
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
  if (seeds) for (const i of seeds) go(i, -1);
  else {
    for (let x = 0; x < w; x++) { go(x, -1); go((h - 1) * w + x, -1); }
    for (let y = 0; y < h; y++) { go(y * w, -1); go(y * w + w - 1, -1); }
  }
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
  // Batas daerah yang sejak awal sudah ditandai latar ikut menjadi titik mulai.
  for (let i = 0; i < out.length; i++) if (!out[i] && ((i % w > 0 && out[i - 1]) || (i % w < w - 1 && out[i + 1]) || (i >= w && out[i - w]) || (i < w * (h - 1) && out[i + w]))) push(i);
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

/** Berapa piksel lebar peralihan dari latar ke warna penuh desain; gambar buram lebih lebar. */
function edgeWidth(bg: Uint8Array, dist: Float32Array, w: number, h: number, max: number) {
  const v: number[] = [], N = w * h;
  let seen = 0;
  for (let i = w; i < N - w; i++) {
    const x = i % w;
    if (bg[i] || x < 1 || x > w - 2) continue;
    const step = bg[i - 1] ? 1 : bg[i + 1] ? -1 : bg[i - w] ? w : bg[i + w] ? -w : 0;
    if (!step || seen++ % 7) continue;
    let k = 0, j = i;
    while (k < max) {
      const q = j + step;
      if (q < 0 || q >= N || bg[q] || dist[q] < dist[j] * 1.04) break;
      j = q; k++;
    }
    if (dist[j] > dist[i] * 1.15) v.push(k);
  }
  return v.length < 30 ? 1 : median(v);
}

/** Hitung tepi halus dan bersihkan sisa warna latar (halo) di garis batas. */
function refine(img: Img, bg: Uint8Array, dist: Float32Array, back: Float32Array, max: number, soft: Uint8Array, ring: Uint8Array): Cut {
  const { w, h } = img, N = w * h, d = img.data;
  const R = clamp(edgeWidth(bg, dist, w, h, max) + 1, 2, max);
  const alpha = new Uint8ClampedArray(N);
  const fg = newImg(w, h);
  fg.data.set(d);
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
  for (const i of front) if (bg[i]) { const x = i % w; if ((x > 0 && !bg[i - 1] && soft[i - 1]) || (x < w - 1 && !bg[i + 1] && soft[i + 1]) || (i >= w && !bg[i - w] && soft[i - w]) || (i < N - w && !bg[i + w] && soft[i + w])) soft[i] = 1; }
  for (let k = 2; k <= R; k++) {
    const nx: number[] = [];
    for (const i of front) {
      const x = i % w;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w])
        if (j >= 0 && j < N && !step[j] && (!bg[j] || k <= 2)) { step[j] = k; nx.push(j); band.push(j); if (soft[i] && bg[j]) soft[j] = 1; }
    }
    front = nx;
  }
  for (let i = 0; i < N; i++) if (soft[i] && !step[i] && !bg[i]) band.push(i);
  // Goresan pudar menyatu dengan derau JPEG di sekitarnya, jadi warna penuhnya dicari lebih jauh.
  const far = Math.max(R + 1, Math.round(Math.max(w, h) / 220));
  for (const i of band) {
    if (ring[i]) { alpha[i] = 0; continue; }
    const x = i % w, y = (i / w) | 0, p = i * 4;
    const B0 = back[i * 3], B1 = back[i * 3 + 1], B2 = back[i * 3 + 2];
    const u0 = d[p] - B0, u1 = d[p + 1] - B1, u2 = d[p + 2] - B2, u = Math.hypot(u0, u1, u2);
    // Bidang rata, bukan tanjakan tepi: tinta penuh walau di sebelahnya ada warna yang lebih kuat.
    if (!bg[i] && u > (soft[i] ? 45 : 30) && x > 1 && x < w - 2 && y > 1 && y < h - 2) {
      const gap = (k: number) => Math.hypot(d[p + k] - d[p - k], d[p + k + 1] - d[p - k + 1], d[p + k + 2] - d[p - k + 2]), lim = u * 0.2 + 3;
      if (gap(8) < lim && gap(w * 8) < lim && !(ring.length && (ring[i - 1] || ring[i + 1] || ring[i - w] || ring[i + w]))) continue;
    }
    const W = soft[i] || u < 40 ? far : R + 1, S = W > 12 ? 3 : W > 5 ? 2 : 1, E = Math.ceil(W / S) * S; // kisinya selalu melewati piksel ini sendiri
    // Warna penuh desain di sekitar: searah dengan warna piksel ini, tetapi paling jauh dari latar.
    let m = 0, peak = 0, pj = i, hit = false;
    for (let pass = 0; pass < 2; pass++) {
      if (pass && m === 0) { if (u < 40) alpha[i] = 0; break; }
      let F0 = 0, F1 = 0, F2 = 0, Q = 0, top = 0, all = 0;
      for (let dy = -E; dy <= E; dy += S) for (let dx = -E; dx <= E; dx += S) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const j = yy * w + xx;
        if (bg[j] || ring[j]) continue;
        const q = j * 4, v0 = d[q] - B0, v1 = d[q + 1] - B1, v2 = d[q + 2] - B2, v = Math.hypot(v0, v1, v2);
        if (v > all) all = v;
        if (!pass && v > peak && dx <= R + 1 && dx >= -R - 1 && dy <= R + 1 && dy >= -R - 1) { peak = v; pj = j; }
        if (u > 14 && v0 * u0 + v1 * u1 + v2 * u2 < 0.94 * u * v) continue;
        if (!pass) { if (v > top) top = v; continue; }
        if (v < m * 0.85) continue;
        const wt = 1 / (1 + dx * dx + dy * dy);
        F0 += d[q] * wt; F1 += d[q + 1] * wt; F2 += d[q + 2] * wt; Q += wt;
      }
      if (!pass) {
        m = top;
        if (ring.length && peak > 40) {
          // Sisa lingkar penajaman di sela tinta dan kain.
          const k = pj * 4;
          for (let dy = -2; dy <= 2 && !hit; dy++) for (let dx = -2; dx <= 2; dx++) if (x + dx >= 0 && x + dx < w && y + dy >= 0 && y + dy < h && ring[i + dy * w + dx]) { hit = true; break; }
          if (hit && u0 * (d[k] - B0) + u1 * (d[k + 1] - B1) + u2 * (d[k + 2] - B2) < 0.3 * u * peak) { alpha[i] = 0; break; }
        }
        if (soft[i] && ((u < all * 0.2 && u < 30) || (m < all * 0.45 && m < 45))) { alpha[i] = 0; break; }
        // Lingkar gelap hasil penajaman di sekeliling warna terang bukan bagian desain.
        if (m < all * 0.3 && m < 40) { alpha[i] = 0; break; }
        continue;
      }
      if (Q === 0) break;
      F0 /= Q; F1 /= Q; F2 /= Q;
      const v0 = F0 - B0, v1 = F1 - B1, v2 = F2 - B2, len = v0 * v0 + v1 * v1 + v2 * v2;
      if (len < 60) break;
      let a = clamp(((u0 * v0 + u1 * v1 + u2 * v2) / len - 0.12) / 0.76, 0, 1);
      const k0 = d[pj * 4] - B0, k1 = d[pj * 4 + 1] - B1, k2 = d[pj * 4 + 2] - B2, along = (u0 * k0 + u1 * k1 + u2 * k2) / Math.max(1, peak);
      if (hit || (step[i] === 1 && u < peak * 0.4) ? along < peak * 0.8 : u < peak * 0.62 && u * u - along * along < 24 * 24) {
        // Masih menanjak menuju warna yang jauh lebih kuat: ini tepi, bukan tinta gelap tersendiri.
        const cap = clamp(((hit || step[i] === 1 ? along : u) / peak - 0.12) / 0.76, 0, 1);
        if (cap < a) { a = cap; F0 = d[pj * 4]; F1 = d[pj * 4 + 1]; F2 = d[pj * 4 + 2]; }
      }
      alpha[i] = a * 255;
      if (a < 0.97) { fg.data[p] = F0; fg.data[p + 1] = F1; fg.data[p + 2] = F2; }
    }
  }
  // Titik tunggal yang berbeda sendiri dari delapan tetangganya diratakan; garis satu piksel tetap utuh.
  for (let pass = 0; pass < 2; pass++) {
    const at: number[] = [], to: number[] = [];
    for (const i of band) {
      const x = i % w;
      if (x < 1 || x > w - 2 || i < w || i >= N - w) continue;
      let lo = 255, lo2 = 255, hi = 0, hi2 = 0;
      for (let dy = -w; dy <= w; dy += w) for (let dx = -1; dx <= 1; dx++) if (dx || dy) {
        const v = alpha[i + dy + dx];
        if (v < lo) { lo2 = lo; lo = v; } else if (v < lo2) lo2 = v;
        if (v > hi) { hi2 = hi; hi = v; } else if (v > hi2) hi2 = v;
      }
      const a = alpha[i];
      if (a < lo2 || a > hi2) { at.push(i); to.push(a < lo2 ? lo2 : hi2); }
    }
    for (let k = 0; k < at.length; k++) alpha[at[k]] = to[k];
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

/** Keluaran model diregangkan menjadi 0..1. */
export function matteOutput(y: ArrayLike<number>) {
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < y.length; i++) { if (y[i] < lo) lo = y[i]; if (y[i] > hi) hi = y[i]; }
  return Float32Array.from(y, (v) => (v - lo) / (hi - lo + 1e-6));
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

/**
 * Gabungkan potongan AI dengan potongan warna. Model hanya mencari satu objek utama, jadi tulisan, hiasan yang terpisah,
 * dan ujung-ujung desain sering ikut dibuang. Sebaliknya metode warna membuang bagian objek yang sewarna latar.
 */
export function merge(img: Img, col: Cut, ai: Cut, matte: Float32Array, trust = false, photo = false, size = 1024): Cut | null {
  const { w, h } = img, s = Math.min(1, 800 / Math.max(w, h)), W = Math.max(1, Math.round(w * s)), H = Math.max(1, Math.round(h * s)), n = W * H;
  const small = (a: ArrayLike<number>) => resizeF(Float32Array.from(a), w, h, W, H, 1, true);
  const c = small(col.alpha), a = small(ai.alpha), P = resizeF(matte, size, size, W, H, 1, true), sm = resize(img, W, H, true);
  // 1. Bagian objek yang sewarna latar: daerah tebal yang diyakini AI dan sebagian besar tepinya menempel pada desain.
  const known = newImg(W, H);
  for (let i = 0; i < n; i++) if (c[i] < 3 && a[i] < 10) { known.data.set(sm.data.subarray(i * 4, i * 4 + 3), i * 4); known.data[i * 4 + 3] = 255; }
  const back = bleed(known).data, p3 = [0, 0, 0], q3 = [0, 0, 0];
  let add: Uint8Array = new Uint8Array(n);
  const hole = col.hole ? small(col.hole) : null;
  for (let i = 0; i < n; i++) add[i] = a[i] > 225 && c[i] < 30 && !(hole && hole[i] > 0.1) ? 1 : 0;
  const r = Math.max(2, Math.round(Math.max(W, H) / 160));
  // `trust`: desain nyaris sewarna kain, hanya AI yang masih melihatnya.
  if (!trust) {
    // Celah sempit di antara bagian desain hanya diisi bila warnanya masih bisa dibedakan dari latar.
    const thin = new Uint8Array(n), d = sm.data;
    for (let i = 0; i < n; i++) if (add[i]) {
      oklabDim(d[i * 4], d[i * 4 + 1], d[i * 4 + 2], p3); oklabDim(back[i * 4], back[i * 4 + 1], back[i * 4 + 2], q3);
      if (Math.hypot(p3[0] - q3[0], (p3[1] - q3[1]) * 1.5, (p3[2] - q3[2]) * 1.5) > 0.025) thin[i] = 1;
    }
    const slim = grow(grow(thin, W, H, 1, 0), W, H, 1, 1);
    add = grow(grow(add, W, H, r, 0), W, H, r, 1);
    for (let i = 0; i < n; i++) if (slim[i]) add[i] = 1;
  }
  if (!trust) components(add, W, H, (px) => {
    let p = 0, edge = 0, touch = 0;
    for (const i of px) {
      p += P[i];
      const x = i % W, y = (i / W) | 0;
      if (!(x === 0 || y === 0 || x === W - 1 || y === H - 1 || !add[i - 1] || !add[i + 1] || !add[i - W] || !add[i + W])) continue;
      edge++;
      let hit = false;
      for (let d = -r; d <= r && !hit; d++) {
        if (x + d < 0 || x + d >= W || c[i + d] > 200) hit = true;
        if (y + d < 0 || y + d >= H || c[i + d * W] > 200) hit = true;
      }
      if (hit) touch++;
    }
    if (px.length < n * 0.0004 || p / px.length < 0.68 || touch / edge < 0.55) for (const i of px) add[i] = 0;
  });
  // Garis luar gambar yang sewarna kain (garis hitam di kaos hitam): jauh di dalam objek menurut AI dan diapit bidang tinta yang lebar.
  // Sela rambut diapit helai tipis, celah antarhuruf dekat tepi objek; keduanya tidak ikut.
  const deep = new Uint8Array(n), fat = new Uint8Array(n);
  for (let i = 0; i < n; i++) { deep[i] = a[i] > 225 && P[i] > 0.8 ? 1 : 0; fat[i] = c[i] > 200 ? 1 : 0; }
  const core = grow(deep, W, H, Math.round(Math.max(W, H) / 60), 0), wide = blurF(Float32Array.from(grow(grow(fat, W, H, 3, 0), W, H, 3, 1)), W, H, Math.max(W, H) / 110);
  for (let i = 0; i < n; i++) if (core[i] && c[i] < 200 && wide[i] > 0.34 && !(hole && hole[i] > 0.1)) add[i] = 1;
  // 2. Bayangan benda: menurut AI bukan objek, warnanya latar yang digelapkan, dan tepinya memudar.
  const drop = shadow(sm, back, c, a, W, H);
  if (photo) {
    // Foto satu benda di latar polos: bila metode warna tidak menemukan apa pun di luar objek, tepi buatan AI lebih rapi.
    const body = new Uint8Array(n);
    for (let i = 0; i < n; i++) body[i] = a[i] > 60 || drop[i] ? 1 : 0;
    const wide = grow(body, W, H, 4, 1);
    let extra = 0;
    for (let i = 0; i < n; i++) if (c[i] > 170 && !wide[i]) extra++;
    if (extra < n * 0.0002) return null;
  }
  const up = (m: Uint8Array, g: number) => resizeF(blurF(Float32Array.from(grow(m, W, H, g, 1)), W, H, 1), W, H, w, h, 1, true);
  const A = up(add, 3), D = up(drop, 1);
  const alpha = new Uint8ClampedArray(col.alpha), fg = newImg(w, h);
  fg.data.set(col.fg.data);
  for (let i = 0; i < alpha.length; i++) {
    if (D[i] > 0.02) alpha[i] = Math.max(Math.min(alpha[i], ai.alpha[i]), alpha[i] * (1 - Math.min(1, D[i] * 1.6)));
    const v = ai.alpha[i] * Math.min(1, A[i] * 1.6);
    if (v > alpha[i]) { alpha[i] = v; const p = i * 4; for (let k = 0; k < 3; k++) fg.data[p + k] = ai.fg.data[p + k]; }
  }
  return { fg, alpha };
}

function shadow(sm: Img, b: Uint8ClampedArray, c: Float32Array, a: Float32Array, w: number, h: number) {
  const n = w * h, d = sm.data, lum = new Float32Array(n), out = new Uint8Array(n);
  for (let i = 0; i < n; i++) lum[i] = (d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11) / 255;
  const like = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (c[i] < 60 || a[i] > 90) continue;
    const p = i * 4, k = lum[i] / Math.max(0.02, (b[p] * 0.3 + b[p + 1] * 0.59 + b[p + 2] * 0.11) / 255);
    if (k > 0.35 && k < 0.99 && hueGap(d[p], d[p + 1], d[p + 2], b[p], b[p + 1], b[p + 2]) < 0.03) like[i] = 1;
  }
  components(like, w, h, (px) => {
    if (px.length < n * 0.0003) return;
    // Sisi yang menghadap latar: bayangan berubah pelan, bidang cetak berhenti tegas.
    let steep = 0, m = 0, obj = 0, open = 0, rim = 0;
    for (const i of px) {
      const x = i % w;
      if (x < 3 || x > w - 4 || i < w * 3 || i >= n - w * 3) continue;
      if (a[i - 3] > 200 || a[i + 3] > 200 || a[i - w * 3] > 200 || a[i + w * 3] > 200) { obj++; continue; }
      if (!like[i - 1] || !like[i + 1] || !like[i - w] || !like[i + w]) { rim++; if (c[i - 3] < 30 || c[i + 3] < 30 || c[i - w * 3] < 30 || c[i + w * 3] < 30) open++; }
      if (c[i - 1] > 60 && c[i + 1] > 60 && c[i - w] > 60 && c[i + w] > 60) continue;
      steep += Math.hypot(lum[i + 2] - lum[i - 2], lum[i + w * 2] - lum[i - w * 2]); m++;
    }
    if (obj > 4 && open > rim * 0.4 && m > 4 && steep / m < 0.075) for (const i of px) out[i] = 1;
  });
  return out;
}

/**
 * Rambut, bulu, dan ranting: model menandai seluruh gumpalannya sebagai objek, termasuk latar yang terlihat di sela helainya.
 * Latar ditelusuri dari luar, boleh meloncati helai tipis, lalu alfa helainya dihitung dari warna latar dan warna helai setempat.
 */
export function comb(img: Img, cut: Cut, plain: boolean): boolean {
  const { w, h } = img, s = Math.min(1, 1400 / Math.max(w, h)), W = Math.max(1, Math.round(w * s)), H = Math.max(1, Math.round(h * s)), n = W * H;
  const sm = resize(img, W, H, true), d = sm.data, a = resizeF(Float32Array.from(cut.alpha), w, h, W, H, 1, true);
  const B = new Float32Array(n * 3), got = new Uint8Array(n), q = new Int32Array(n), deep = new Uint16Array(n);
  let head = 0, tail = 0;
  const step = 16, reach = Math.round(Math.max(W, H) * 0.17), hop = Math.max(2, Math.round(Math.max(W, H) / 220));
  for (let i = 0; i < n; i++) if (a[i] < 6) {
    got[i] = 1;
    B[i * 3] = d[i * 4]; B[i * 3 + 1] = d[i * 4 + 1]; B[i * 3 + 2] = d[i * 4 + 2];
  }
  // Warna latar di dekat objek dirata-rata dulu supaya derau dan helai yang lepas tidak ikut menjadi contoh latar.
  const near = resize(sm, W / 8, H / 8, true), mask = resizeF(Float32Array.from(got), W, H, near.w, near.h, 1, true), clean = newImg(near.w, near.h);
  for (let i = 0; i < mask.length; i++) if (mask[i] > 0.999) { clean.data.set(near.data.subarray(i * 4, i * 4 + 3), i * 4); clean.data[i * 4 + 3] = 255; }
  const base = resize(bleed(clean), W, H, true).data;
  for (let i = 0; i < n; i++) if (got[i]) {
    const x = i % W;
    B[i * 3] = base[i * 4]; B[i * 3 + 1] = base[i * 4 + 1]; B[i * 3 + 2] = base[i * 4 + 2];
    if ((x > 0 && !got[i - 1]) || (x < W - 1 && !got[i + 1]) || (i >= W && !got[i - W]) || (i < n - W && !got[i + W])) q[tail++] = i;
  }
  const out = got.slice();
  const away = (i: number, j: number) => Math.hypot(d[j * 4] - B[i * 3], d[j * 4 + 1] - B[i * 3 + 1], d[j * 4 + 2] - B[i * 3 + 2]);
  while (head < tail) {
    const i = q[head++], x = i % W, y = (i / W) | 0;
    if (deep[i] >= reach) continue;
    for (let k = 0; k < 4; k++) {
      const dx = k === 0 ? 1 : k === 1 ? -1 : 0, dy = k === 2 ? 1 : k === 3 ? -1 : 0;
      for (let t = 1; t <= hop; t++) {
        const X = x + dx * t, Y = y + dy * t;
        if (X < 0 || Y < 0 || X >= W || Y >= H) break;
        const j = Y * W + X;
        if (got[j]) break;
        if (away(i, j) > step) continue;
        got[j] = 1; deep[j] = deep[i] + t; q[tail++] = j;
        for (let c = 0; c < 3; c++) B[j * 3 + c] = B[i * 3 + c] * 0.85 + d[j * 4 + c] * 0.15;
        break;
      }
    }
  }
  const gap = new Uint8Array(n);
  for (let i = 0; i < n; i++) gap[i] = got[i] && !out[i] ? 1 : 0;
  // Bidang luas yang sewarna latar adalah bagian objek (baju putih di latar putih), bukan sela rambut.
  const r = Math.max(4, Math.round(Math.max(W, H) / 75)), wide = grow(grow(gap, W, H, r, 0), W, H, r + 2, 1);
  // Sela rambut selalu berselang-seling dengan helai yang jelas berbeda dari latar.
  for (let i = 0; i < n; i++) if (wide[i]) gap[i] = 0;
  const ref = newImg(W, H);
  for (let i = 0; i < n; i++) if (got[i]) { ref.data[i * 4] = B[i * 3]; ref.data[i * 4 + 1] = B[i * 3 + 1]; ref.data[i * 4 + 2] = B[i * 3 + 2]; ref.data[i * 4 + 3] = 255; }
  const back = bleed(ref);
  const G = new Float32Array(n), K = new Float32Array(n), M = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    G[i] = gap[i];
    const p = i * 4;
    const v = Math.hypot(d[p] - back.data[p], d[p + 1] - back.data[p + 1], d[p + 2] - back.data[p + 2]);
    if (!out[i]) { if (v > 60) K[i] = 1; else if (v > step) M[i] = 1; }
  }
  const sg = Math.max(W, H) / 160, mg = blurF(G, W, H, sg), mk = blurF(K, W, H, sg), mm = blurF(M, W, H, sg);
  for (let i = 0; i < n; i++) if (gap[i] && !(mg[i] > 0.06 && mk[i] > 0.12 && mk[i] > mm[i] * (plain ? 0.6 : 1.2))) gap[i] = 0;
  // Cirinya rambut: selanya kecil-kecil dan rapat. Kilau helm, celah tangan, atau hiasan yang warnanya mirip latar tidak begitu.
  let count = 0;
  components(grow(gap, W, H, 3, 1), W, H, (px) => {
    let g = 0, e = 0, k = 0;
    for (const i of px) { k += K[i]; if (!gap[i]) continue; g++; if (!gap[i - 1] || !gap[i + 1] || !gap[i - W] || !gap[i + W]) e++; }
    if (px.length > n * 0.0006 && e > g * 0.6 && k > px.length * 0.26) { count += g; return; }
    for (const i of px) gap[i] = 0;
  });
  if (count < n * 0.0004) return false;
  const zone = resizeF(blurF(Float32Array.from(grow(gap, W, H, 2, 1)), W, H, 1), W, H, w, h, 1, true), bk = resize(back, w, h, true).data;
  const src = img.data, R = Math.max(2, Math.round(3 / s)), S = R > 4 ? 2 : 1;
  for (let i = 0; i < w * h; i++) {
    const z = Math.min(1, zone[i] * 1.5);
    if (z < 0.03 || cut.alpha[i] < 3) continue;
    const x = i % w, y = (i / w) | 0, p = i * 4, b0 = bk[p], b1 = bk[p + 1], b2 = bk[p + 2];
    const u0 = src[p] - b0, u1 = src[p + 1] - b1, u2 = src[p + 2] - b2, u = Math.hypot(u0, u1, u2);
    let top = 0, tj = p;
    for (let dy = -R; dy <= R; dy += S) for (let dx = -R; dx <= R; dx += S) {
      const X = x + dx, Y = y + dy;
      if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
      const j = (Y * w + X) * 4, v = Math.hypot(src[j] - b0, src[j + 1] - b1, src[j + 2] - b2);
      if (v > top) { top = v; tj = j; }
    }
    const v0 = src[tj] - b0, v1 = src[tj + 1] - b1, v2 = src[tj + 2] - b2;
    const al = top < 24 ? 0 : clamp(((u0 * v0 + u1 * v1 + u2 * v2) / (top * top) - 0.08) / 0.8, 0, 1);
    const A = (al * z + (1 - z)) * 255;
    if (A < cut.alpha[i]) {
      cut.alpha[i] = A;
      for (let c = 0; c < 3; c++) cut.fg.data[p + c] = u > top * 0.85 ? src[p + c] : src[tj + c];
    }
  }
  return true;
}

export type Method = 'otomatis' | 'warna' | 'ai';
/** Cara yang akhirnya dipakai. kain: lembar kaos ditemukan di dalam foto. gabungan: AI dilengkapi warna latar. */
export type Used = 'warna' | 'kain' | 'ai' | 'gabungan';

/**
 * Hapus latar. `src` adalah gambar asli (untuk mengenali latar), `img` gambar kerja yang dipotong.
 * AI tidak pernah dipakai sendirian bila latarnya bisa diikuti dari warnanya, supaya tulisan dan hiasan tidak ikut hilang.
 */
export async function removeBackground(img: Img, src: Img, method: Method, o: ColourOpt, runMatte: () => Promise<Float32Array>): Promise<{ cut: Cut; used: Used }> {
  const flat = analyse(src).flat, even = inspect(src).uniform;
  // Foto berlatar buram bisa tampak seragam di bingkainya; hanya gambar rata yang boleh lolos dengan nilai rendah.
  const framed = even > (flat > 0.88 ? 0.78 : 0.96);
  // Desain rata di latar seragam tidak butuh AI, jadi laptop lama tidak perlu menunggu.
  let quick: Cut | null = null;
  if (method === 'warna' || (method === 'otomatis' && framed && flat > 0.965)) {
    const sheet = framed ? null : findSheet(img);
    quick = cutByColour(img, o, sheet ?? undefined, src);
    let kept = 0;
    for (let i = 0; i < quick.alpha.length; i += 11) if (quick.alpha[i] > 127) kept++;
    // Hampir tidak ada yang tersisa: warna desainnya mirip kain, jadi AI ikut dimintai pendapat.
    if (method === 'warna' || kept * 11 > quick.alpha.length * 0.03) return { cut: quick, used: sheet ? 'kain' : 'warna' };
  }
  const matte = await runMatte(), ai = cutByMatte(img, matte);
  if (framed) {
    const col = quick ?? cutByColour(img, o, undefined, src);
    // Bila sebagian besar objek menurut AI ikut terbuang, warna objek dan latarnya memang serupa: pakai semua temuan AI.
    let n = 0, lost = 0;
    for (let i = 0; i < ai.alpha.length; i += 7) if (ai.alpha[i] > 230) { n++; if (col.alpha[i] < 60) lost++; }
    const cut = merge(img, col, ai, matte, lost > n * 0.5, flat < 0.965);
    const done = cut ?? ai;
    comb(img, done, true);
    return { cut: done, used: cut ? 'gabungan' : 'ai' };
  }
  const sheet = findSheet(img);
  if (sheet) {
    const P = resizeF(matte, 1024, 1024, sheet.w, sheet.h, 1, true);
    let n = 0, inside = 0, cloth = 0;
    for (let i = 0; i < P.length; i++) if (P[i] > 0.5) { n++; inside += sheet.inside[i]; cloth += sheet.region[i]; }
    const onCloth = cloth < n * 0.35;
    if ((inside > n * 0.7 && onCloth) || flat > 0.88) {
      const col = cutByColour(img, o, sheet, src);
      return { cut: (onCloth && merge(img, col, ai, matte)) || col, used: 'kain' };
    }
  }
  comb(img, ai, false);
  return { cut: ai, used: 'ai' };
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
