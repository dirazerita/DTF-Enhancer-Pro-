import { clamp, newImg, type Img } from './image.ts';

export type Shape = 'bulat' | 'elips' | 'belah' | 'kotak' | 'garis' | 'silang' | 'acak';
export type Mode = 'kaos' | 'transparan' | 'hemat' | 'satu' | 'cmyk';

export interface Halftone {
  mode: Mode;
  shape: Shape;
  lpi: number;
  angle: number;
  /** Warna kaos yang dijadikan lubang (mode kaos). */
  shirt: [number, number, number];
  /** Tinta di bawah nilai ini dibuang, 0..100 */
  lo: number;
  /** Tinta di atas nilai ini dicetak padat, 0..100 */
  hi: number;
  gamma: number;
  /** Titik lebih kecil dari ini (persen) dibuang; lubang sekecil itu ditutup. */
  minDot: number;
  /** Kepadatan untuk mode hemat tinta, 0..100 */
  density: number;
  ink: [number, number, number];
  hard: boolean;
}
export const HALFTONE: Halftone = {
  mode: 'kaos', shape: 'bulat', lpi: 35, angle: 22.5, shirt: [0, 0, 0], lo: 6, hi: 75, gamma: 1, minDot: 6, density: 75, ink: [17, 17, 17], hard: true,
};

const M = 64;
const spot: Record<Exclude<Shape, 'acak'>, (u: number, v: number) => number> = {
  bulat: (u, v) => -(Math.cos(2 * Math.PI * u) + Math.cos(2 * Math.PI * v)),
  elips: (u, v) => -(Math.cos(2 * Math.PI * u) + 0.62 * Math.cos(2 * Math.PI * v)),
  belah: (u, v) => { const a = Math.abs(u - Math.round(u)), b = Math.abs(v - Math.round(v)); return a + b; },
  kotak: (u, v) => Math.max(Math.abs(u - Math.round(u)), Math.abs(v - Math.round(v))),
  garis: (u, v) => Math.abs(v - Math.round(v)) + u * 0,
  silang: (u, v) => { const a = Math.abs(u - Math.round(u)), b = Math.abs(v - Math.round(v)); return Math.min(a, b) + 0.12 * Math.max(a, b); },
};

/** Matriks ambang: urutan nilai spot, jadi luas titik selalu sama dengan nilai tinta. */
const cache = new Map<string, Float32Array>();
function screen(shape: Exclude<Shape, 'acak'>): Float32Array {
  let t = cache.get(shape);
  if (t) return t;
  const f = spot[shape], v = new Float32Array(M * M);
  for (let y = 0; y < M; y++) for (let x = 0; x < M; x++) v[y * M + x] = f((x + 0.5) / M, (y + 0.5) / M);
  const order = Array.from(v.keys()).sort((a, b) => v[a] - v[b]);
  t = new Float32Array(M * M);
  order.forEach((p, i) => (t![p] = (i + 0.5) / (M * M)));
  cache.set(shape, t);
  return t;
}

/** Derau biru 64x64 (void and cluster yang disederhanakan) untuk raster acak. */
let blue: Float32Array | null = null;
function blueNoise(): Float32Array {
  if (blue) return blue;
  const n = M * M, e = new Float32Array(n), on = new Uint8Array(n), rank = new Float32Array(n);
  const K = 6, ker: [number, number, number][] = [];
  for (let y = -K; y <= K; y++) for (let x = -K; x <= K; x++) ker.push([x, y, Math.exp(-(x * x + y * y) / 4.5)]);
  let seed = 7;
  for (let i = 0; i < n; i++) { seed = (seed * 1103515245 + 12345) & 0x7fffffff; e[i] = (seed / 0x7fffffff) * 0.01; }
  for (let r = 0; r < n; r++) {
    let b = 0, m = Infinity;
    for (let i = 0; i < n; i++) if (!on[i] && e[i] < m) { m = e[i]; b = i; }
    on[b] = 1;
    rank[b] = (r + 0.5) / n;
    const bx = b % M, by = (b / M) | 0;
    for (const [x, y, w] of ker) e[(((by + y) & (M - 1)) * M) + ((bx + x) & (M - 1))] += w;
  }
  return (blue = rank);
}

type Thresh = (x: number, y: number) => number;
function threshold(shape: Shape, cell: number, angle: number): Thresh {
  if (shape === 'acak') {
    const t = blueNoise(), g = Math.max(1, Math.round(cell / 3));
    return (x, y) => t[(((y / g) | 0) & (M - 1)) * M + (((x / g) | 0) & (M - 1))];
  }
  const t = screen(shape), a = (angle * Math.PI) / 180, c = Math.cos(a) / cell, s = Math.sin(a) / cell;
  return (x, y) => {
    let u = x * c + y * s, v = -x * s + y * c;
    u = (u - Math.floor(u)) * M - 0.5; v = (v - Math.floor(v)) * M - 0.5;
    const x0 = Math.floor(u), y0 = Math.floor(v), fx = u - x0, fy = v - y0;
    const X0 = x0 & (M - 1), X1 = (x0 + 1) & (M - 1), Y0 = (y0 & (M - 1)) * M, Y1 = ((y0 + 1) & (M - 1)) * M;
    return (t[Y0 + X0] * (1 - fx) + t[Y0 + X1] * fx) * (1 - fy) + (t[Y1 + X0] * (1 - fx) + t[Y1 + X1] * fx) * fy;
  };
}

/** Tinta paling sedikit untuk membentuk warna p di atas kaos s. */
export function inkNeeded(p: ArrayLike<number>, i: number, s: ArrayLike<number>) {
  let a = 0;
  for (let c = 0; c < 3; c++) {
    const d = p[i + c] - s[c];
    const v = d > 0 ? d / Math.max(1, 255 - s[c]) : -d / Math.max(1, s[c]);
    if (v > a) a = v;
  }
  return a;
}

/** `dpi` adalah resolusi gambar masukan saat dicetak. */
export function halftone(src: Img, o: Halftone, dpi: number, progress?: (f: number) => void): Img {
  const { w, h, data: d } = src, out = newImg(w, h), q = out.data;
  const cell = Math.max(2, dpi / o.lpi);
  const lo = o.lo / 100, hi = Math.max(lo + 0.02, o.hi / 100), mn = o.minDot / 100;
  // Kemiringan ambang: satu piksel transisi bila tepi halus diminta.
  const soft = o.hard ? 0 : cell / 3;
  const cut = (cov: number, t: number) => (cov <= 0 ? 0 : cov >= 1 ? 1 : soft ? clamp((cov - t) * soft + 0.5, 0, 1) : cov > t ? 1 : 0);
  const shape = (v: number) => {
    v = clamp((v - lo) / (hi - lo), 0, 1);
    v = Math.pow(v, 1 / o.gamma);
    return v < mn ? 0 : v > 1 - mn ? 1 : v;
  };
  if (o.mode === 'cmyk') {
    const T = [15, 75, 0, 45].map((a) => threshold(o.shape, cell, a + o.angle - 22.5));
    const INK = [[0, 158, 224], [230, 0, 126], [255, 237, 0], [22, 22, 22]];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4, al = d[i + 3] / 255;
        if (al < 0.02) continue;
        const r = d[i] / 255, g = d[i + 1] / 255, b = d[i + 2] / 255, k = 1 - Math.max(r, g, b), kk = k * k;
        const n = 1 - kk || 1;
        const cov = [(1 - r - kk) / n, (1 - g - kk) / n, (1 - b - kk) / n, kk];
        let R = 255, G = 255, B = 255, A = 0;
        for (let c = 0; c < 4; c++) {
          const v = cut(shape(clamp(cov[c], 0, 1)) * al, T[c](x, y));
          if (!v) continue;
          A = Math.max(A, v);
          R *= 1 - v + (v * INK[c][0]) / 255; G *= 1 - v + (v * INK[c][1]) / 255; B *= 1 - v + (v * INK[c][2]) / 255;
        }
        q[i] = R; q[i + 1] = G; q[i + 2] = B; q[i + 3] = A * 255;
      }
      if (progress && (y & 255) === 0) progress(y / h);
    }
    return out;
  }
  const T = threshold(o.shape, cell, o.angle);
  const s = o.shirt;
  const darkShirt = s[0] * 0.3 + s[1] * 0.59 + s[2] * 0.11 < 110;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4, al = d[i + 3] / 255;
      if (al < 0.02) continue;
      let cov = 1;
      if (o.mode === 'kaos') cov = shape(inkNeeded(d, i, s));
      else if (o.mode === 'hemat') cov = o.density / 100;
      else if (o.mode === 'satu') {
        const L = (d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11) / 255;
        cov = shape(darkShirt ? L : 1 - L);
      }
      // Bagian setengah transparan (bayangan, pudar) menjadi titik; garis tepi biasa tetap mulus.
      const rim = al < 0.98 && isRim(d, w, h, x, y);
      if (rim && al < 0.5 && o.hard) continue;
      const full = cov * (rim || al > 0.98 ? 1 : al);
      const v = full >= 0.999 ? 1 : cut(full < mn ? 0 : full, T(x, y));
      if (!v) continue;
      if (o.mode === 'satu') { q[i] = o.ink[0]; q[i + 1] = o.ink[1]; q[i + 2] = o.ink[2]; }
      else if (o.mode === 'kaos' && cov < 0.999)
        for (let c = 0; c < 3; c++) q[i + c] = (d[i + c] - (1 - cov) * s[c]) / Math.max(cov, 0.12);
      else { q[i] = d[i]; q[i + 1] = d[i + 1]; q[i + 2] = d[i + 2]; }
      q[i + 3] = v * 255 * (rim && !o.hard ? al : 1);
    }
    if (progress && (y & 255) === 0) progress(y / h);
  }
  return out;
}

/** Tepi tajam: dalam 3 piksel ada bagian penuh dan bagian kosong sekaligus. */
function isRim(d: Uint8ClampedArray, w: number, h: number, x: number, y: number) {
  let lo = false, hi = false;
  for (let k = 1; k <= 3; k++)
    for (const [dx, dy] of [[k, 0], [-k, 0], [0, k], [0, -k]]) {
      const xx = x + dx, yy = y + dy;
      const a = xx < 0 || yy < 0 || xx >= w || yy >= h ? 0 : d[(yy * w + xx) * 4 + 3];
      if (a < 12) lo = true;
      if (a > 243) hi = true;
    }
  return lo && hi;
}

/** Persentase area yang tercetak, untuk memperkirakan pemakaian tinta. */
export function coverage(a: Img) {
  let s = 0;
  for (let i = 3; i < a.data.length; i += 4) s += a.data[i];
  return s / 255 / (a.w * a.h);
}
