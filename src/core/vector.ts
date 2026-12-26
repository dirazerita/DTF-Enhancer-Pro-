import { blurF, clamp, resize, rgbToHex, type Img } from './image.ts';
import { oklabDim } from './background.ts';

export interface VectorOpt {
  /** 0 = otomatis */
  colours: number;
  /** 0..100, makin besar makin banyak bentuk kecil dipertahankan */
  detail: number;
  /** 0..100 */
  smooth: number;
}
export type Pt = [number, number];
/** M titik awal lalu deretan kurva (c1, c2, akhir). Garis lurus: `line`. */
export interface Path { start: Pt; seg: { line?: boolean; c1: Pt; c2: Pt; p: Pt }[] }
export interface Layer { hex: string; rgb: [number, number, number]; paths: Path[]; share: number }
export interface Vector { w: number; h: number; layers: Layer[]; nodes: number }

export function vectorise(src: Img, o: VectorOpt, progress: (f: number) => void): Vector {
  const work = Math.round(1100 + o.detail * 11);
  const s = work / Math.max(src.w, src.h);
  const a = s < 1 || s > 1.05 ? resize(src, src.w * s, src.h * s, true) : src;
  const { w, h } = a, N = w * h;
  const lab = new Float32Array(N * 3);
  const solid = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    solid[i] = a.data[i * 4 + 3] >= 128 ? 1 : 0;
    oklabDim(a.data[i * 4], a.data[i * 4 + 1], a.data[i * 4 + 2], lab, i * 3);
  }
  // Piksel di tengah bidang warna; piksel tepi hanyalah campuran dua warna.
  const calm = new Uint8Array(N);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (!solid[i]) continue;
    let g = 0;
    for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [-1, 1]]) {
      const x0 = clamp(x - dx, 0, w - 1), y0 = clamp(y - dy, 0, h - 1), x1 = clamp(x + dx, 0, w - 1), y1 = clamp(y + dy, 0, h - 1);
      const p = y0 * w + x0, q = y1 * w + x1;
      if (!solid[p] || !solid[q]) { g = 1; break; }
      g = Math.max(g, Math.hypot(lab[p * 3] - lab[q * 3], lab[p * 3 + 1] - lab[q * 3 + 1], lab[p * 3 + 2] - lab[q * 3 + 2]));
    }
    calm[i] = g < 0.035 ? 1 : 0;
  }
  progress(0.08);
  const pal = palette(lab, a, solid, calm, o.colours);
  progress(0.25);
  if (!pal.length) return { w: src.w, h: src.h, layers: [], nodes: 0 };

  const label = assign(lab, solid, calm, pal, w, h);
  progress(0.4);
  const minArea = Math.max(4, Math.round(Math.pow(1 - o.detail / 100, 1.5) * 90 + 8));
  settle(label, lab, pal, w, h, 0.6 + (o.smooth / 100) * 1.2);
  despeckle(label, w, h, minArea);
  const { other, mix } = rims(label, lab, pal, a, w, h);
  progress(0.5);

  const area = new Float64Array(pal.length);
  for (let i = 0; i < N; i++) if (label[i] >= 0) area[label[i]]++;
  const order = pal.map((_, i) => i).filter((i) => area[i] > 0).sort((x, y) => area[y] - area[x]);
  const rank = new Int16Array(pal.length).fill(-1);
  order.forEach((c, i) => (rank[c] = i));
  const total = order.reduce((t, c) => t + area[c], 0);

  const layers: Layer[] = [];
  let nodes = 0;
  const sigma = 0.45 + (o.smooth / 100) * 1.1, tol = 0.25 + (o.smooth / 100) * 0.9;
  const k = src.w / w, ky = src.h / h;
  order.forEach((c, r) => {
    const f = new Float32Array((w + 2) * (h + 2));
    const W = w + 2;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const q = other[i];
      if (label[i] === c) { f[(y + 1) * W + x + 1] = q === -2 || (q >= 0 && rank[q] > r) ? 1 : Math.max(0.501, 1 - mix[i]); continue; }
      // Sedikit menumpuk di bawah lapisan di atasnya supaya tidak ada celah.
      if (label[i] >= 0 && rank[label[i]] > r && near(label, w, h, x, y, c)) f[(y + 1) * W + x + 1] = 1;
      else if (q === c) f[(y + 1) * W + x + 1] = Math.min(0.499, mix[i]);
    }
    const g = blurF(f, W, h + 2, sigma);
    const paths: Path[] = [];
    for (const poly of contours(g, W, h + 2)) {
      if (Math.abs(polyArea(poly)) < minArea * 0.6) continue;
      const p = fit(poly, tol);
      for (const q of [p.start, ...p.seg.flatMap((z) => [z.c1, z.c2, z.p])]) { q[0] = (q[0] - 0.5) * k; q[1] = (q[1] - 0.5) * ky; }
      nodes += p.seg.length;
      paths.push(p);
    }
    if (paths.length) layers.push({ hex: rgbToHex(...pal[c].rgb), rgb: pal[c].rgb, paths, share: area[c] / total });
    progress(0.5 + (0.5 * (r + 1)) / order.length);
  });
  return { w: src.w, h: src.h, layers, nodes };
}

function near(l: Int16Array, w: number, h: number, x: number, y: number, c: number) {
  for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
    const xx = x + dx, yy = y + dy;
    if (dx * dx + dy * dy <= 5 && xx >= 0 && yy >= 0 && xx < w && yy < h && l[yy * w + xx] === c) return true;
  }
  return false;
}

/** Tarik-menarik antara warna piksel dan suara tetangganya: garis batas menjadi rata tanpa menghapus garis tipis. */
function settle(l: Int16Array, lab: Float32Array, pal: Swatch[], w: number, h: number, pull: number) {
  const R = 2, K = pal.length, vote = new Float32Array(K), wt: number[] = [];
  for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) wt.push(Math.exp(-(dx * dx + dy * dy) / 3));
  let sum = 0;
  for (const v of wt) sum += v;
  for (let it = 0; it < 4; it++) {
    const src = l.slice();
    for (let y = R; y < h - R; y++) for (let x = R; x < w - R; x++) {
      const i = y * w + x, me = src[i];
      if (me < 0 || (src[i - 1] === me && src[i + 1] === me && src[i - w] === me && src[i + w] === me)) continue;
      vote.fill(0);
      let k = 0;
      for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++, k++) { const c = src[i + dy * w + dx]; if (c >= 0) vote[c] += wt[k]; }
      let m = Infinity;
      const d = (c: number) => { const p = pal[c].lab; return Math.sqrt((lab[i * 3] - p[0]) ** 2 + (lab[i * 3 + 1] - p[1]) ** 2 + (lab[i * 3 + 2] - p[2]) ** 2); };
      for (let c = 0; c < K; c++) if (vote[c]) {
        // Selisih warna dibandingkan dengan kontras; semakin tegas warnanya semakin sulit dikalahkan tetangga.
        const e = d(c) * 5 - (vote[c] / sum) * pull;
        if (e < m) { m = e; l[i] = c; }
      }
    }
  }
}

/** Di garis batas, warna piksel menunjukkan letak batas yang sebenarnya di dalam piksel itu. */
function rims(l: Int16Array, lab: Float32Array, pal: Swatch[], a: Img, w: number, h: number) {
  const other = new Int16Array(l.length).fill(-2), mix = new Float32Array(l.length), near4 = [-1, 1, -w, w];
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x, me = l[i];
    let o = -2, best = 0;
    for (const s of near4) {
      const c = l[i + s];
      if (c === me) continue;
      let n = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (l[i + dy * w + dx] === c) n++;
      if (n > best) { best = n; o = c; }
    }
    if (o === -2) continue;
    other[i] = o;
    const al = a.data[i * 4 + 3] / 255;
    if (me === -1) { mix[i] = al; continue; }
    if (o === -1) { mix[i] = 1 - al; continue; }
    const p = pal[me].lab, q = pal[o].lab, v = [q[0] - p[0], q[1] - p[1], q[2] - p[2]];
    const len = v[0] * v[0] + v[1] * v[1] + v[2] * v[2];
    mix[i] = len > 1e-6 ? clamp(((lab[i * 3] - p[0]) * v[0] + (lab[i * 3 + 1] - p[1]) * v[1] + (lab[i * 3 + 2] - p[2]) * v[2]) / len, 0, 0.5) : 0;
  }
  return { other, mix };
}

interface Swatch { lab: [number, number, number]; rgb: [number, number, number]; n: number }

function palette(lab: Float32Array, a: Img, solid: Uint8Array, calm: Uint8Array, want: number): Swatch[] {
  // Histogram kasar di ruang OKLab lalu k-means.
  const bins = new Map<number, number[]>();
  let calmN = 0, solidN = 0;
  for (let i = 0; i < solid.length; i++) { calmN += calm[i]; solidN += solid[i]; }
  if (!solidN) return [];
  const useCalm = calmN > solidN * 0.15;
  let total = 0;
  for (let i = 0; i < solid.length; i++) {
    if (!solid[i] || (useCalm && !calm[i])) continue;
    const L = lab[i * 3], A = lab[i * 3 + 1], B = lab[i * 3 + 2];
    const key = ((L * 40) | 0) * 10000 + (((A + 0.5) * 50) | 0) * 100 + (((B + 0.5) * 50) | 0);
    let b = bins.get(key);
    if (!b) bins.set(key, (b = [0, 0, 0, 0, 0, 0, 0]));
    b[0] += L; b[1] += A; b[2] += B; b[3]++; b[4] += a.data[i * 4]; b[5] += a.data[i * 4 + 1]; b[6] += a.data[i * 4 + 2];
    total++;
  }
  const P = [...bins.values()].map((b) => ({ lab: [b[0] / b[3], b[1] / b[3], b[2] / b[3]] as [number, number, number], n: b[3], rgb: [b[4], b[5], b[6]] }));
  const d2 = (x: number[], y: number[]) => (x[0] - y[0]) ** 2 + (x[1] - y[1]) ** 2 + (x[2] - y[2]) ** 2;
  const K = Math.min(P.length, want || 28);
  // Pusat awal: terjauh dan terberat, hasilnya selalu sama untuk gambar yang sama.
  P.sort((x, y) => y.n - x.n);
  const C: [number, number, number][] = [[...P[0].lab]];
  const best = P.map((p) => d2(p.lab, C[0]));
  while (C.length < K) {
    let m = -1, mi = 0;
    for (let i = 0; i < P.length; i++) { const v = best[i] * Math.pow(P[i].n / total, 0.45); if (v > m) { m = v; mi = i; } }
    if (m <= 1e-7) break;
    C.push([...P[mi].lab]);
    for (let i = 0; i < P.length; i++) best[i] = Math.min(best[i], d2(P[i].lab, P[mi].lab));
  }
  let S: Swatch[] = [];
  for (let it = 0; it < 14; it++) {
    const acc = C.map(() => [0, 0, 0, 0, 0, 0, 0]);
    for (const p of P) {
      let m = Infinity, mi = 0;
      for (let c = 0; c < C.length; c++) { const v = d2(p.lab, C[c]); if (v < m) { m = v; mi = c; } }
      const q = acc[mi];
      for (let c = 0; c < 3; c++) { q[c] += p.lab[c] * p.n; q[c + 4] += p.rgb[c]; }
      q[3] += p.n;
    }
    S = [];
    acc.forEach((q, c) => { if (q[3]) { C[c] = [q[0] / q[3], q[1] / q[3], q[2] / q[3]]; S.push({ lab: C[c], n: q[3], rgb: [q[4] / q[3], q[5] / q[3], q[6] / q[3]] }); } });
  }
  // Satukan warna yang hampir sama dan warna yang terlalu sedikit.
  const minD = want ? 0.012 : 0.056;
  for (;;) {
    let m = Infinity, x = -1, y = -1;
    for (let i = 0; i < S.length; i++) for (let j = i + 1; j < S.length; j++) { const v = d2(S[i].lab, S[j].lab); if (v < m) { m = v; x = i; y = j; } }
    if (x < 0 || Math.sqrt(m) > minD) break;
    const A = S[x], B = S[y], n = A.n + B.n;
    const mix = (p: number[], q: number[]) => p.map((v, c) => (v * A.n + q[c] * B.n) / n) as [number, number, number];
    S[x] = { lab: mix(A.lab, B.lab), rgb: mix(A.rgb, B.rgb), n };
    S.splice(y, 1);
  }
  return S.filter((s) => s.n / total > (want ? 0.0002 : 0.0006)).sort((p, q) => q.n - p.n);
}

function assign(lab: Float32Array, solid: Uint8Array, calm: Uint8Array, pal: Swatch[], w: number, h: number) {
  const N = w * h, l = new Int16Array(N).fill(-1);
  const d = (i: number, c: number) => {
    const p = pal[c].lab;
    return (lab[i * 3] - p[0]) ** 2 + (lab[i * 3 + 1] - p[1]) ** 2 + (lab[i * 3 + 2] - p[2]) ** 2;
  };
  const nearest = (i: number) => {
    let m = Infinity, b = 0;
    for (let c = 0; c < pal.length; c++) { const v = d(i, c); if (v < m) { m = v; b = c; } }
    return [b, m];
  };
  for (let i = 0; i < N; i++) if (calm[i]) l[i] = nearest(i)[0];
  // Piksel tepi hanya boleh memilih warna yang memang ada di sebelahnya.
  const base = l.slice(), seen = new Uint8Array(pal.length), R = 3;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (!solid[i] || calm[i]) continue;
    seen.fill(0);
    let any = false;
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
      const c = base[yy * w + xx];
      if (c >= 0) { seen[c] = 1; any = true; }
    }
    const [nb, nm] = nearest(i);
    let m = Infinity, b = nb;
    if (any) for (let c = 0; c < pal.length; c++) if (seen[c]) { const v = d(i, c); if (v < m) { m = v; b = c; } }
    // Garis tipis tidak punya bagian tengah: terima warna lain bila sangat cocok.
    l[i] = !any || nm < 0.0012 || nm < m * 0.12 ? nb : b;
  }
  return l;
}

function despeckle(l: Int16Array, w: number, h: number, min: number) {
  const seen = new Uint8Array(l.length), st = new Int32Array(l.length);
  for (let s = 0; s < l.length; s++) {
    if (seen[s] || l[s] < 0) continue;
    const c = l[s], nb = new Map<number, number>();
    let n = 1, q = 0;
    st[0] = s; seen[s] = 1;
    while (q < n) {
      const i = st[q++], x = i % w;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
        if (j < 0 || j >= l.length) continue;
        if (l[j] === c) { if (!seen[j]) { seen[j] = 1; st[n++] = j; } }
        else nb.set(l[j], (nb.get(l[j]) ?? 0) + 1);
      }
    }
    if (n >= min || !nb.size) continue;
    let b = -1, m = -1;
    for (const [k, v] of nb) if (v > m) { m = v; b = k; }
    for (let i = 0; i < n; i++) l[st[i]] = b;
  }
}

/** Marching squares pada nilai 0.5; tiap garis tertutup, titik di antara piksel. */
function contours(f: Float32Array, w: number, h: number): Pt[][] {
  const next = new Map<number, number[]>();
  // Kunci sisi: 2*i = sisi mendatar dari titik i ke kanan, 2*i+1 = sisi tegak ke bawah.
  const add = (a: number, b: number) => { const v = next.get(a); if (v) v.push(b); else next.set(a, [b]); };
  for (let y = 0; y < h - 1; y++) for (let x = 0; x < w - 1; x++) {
    const i = y * w + x;
    const a = f[i] >= 0.5, b = f[i + 1] >= 0.5, c = f[i + w + 1] >= 0.5, d = f[i + w] >= 0.5;
    const k = (a ? 8 : 0) | (b ? 4 : 0) | (c ? 2 : 0) | (d ? 1 : 0);
    if (k === 0 || k === 15) continue;
    const T = 2 * i, R = 2 * (i + 1) + 1, B = 2 * (i + w), L = 2 * i + 1;
    // Bagian dalam selalu di sisi kanan arah jalan.
    switch (k) {
      case 1: add(B, L); break;
      case 2: add(R, B); break;
      case 3: add(R, L); break;
      case 4: add(T, R); break;
      case 5: add(T, L); add(B, R); break;
      case 6: add(T, B); break;
      case 7: add(T, L); break;
      case 8: add(L, T); break;
      case 9: add(B, T); break;
      case 10: add(L, B); add(R, T); break;
      case 11: add(R, T); break;
      case 12: add(L, R); break;
      case 13: add(B, R); break;
      case 14: add(L, B); break;
    }
  }
  const at = (e: number): Pt => {
    const i = e >> 1, x = i % w, y = (i / w) | 0;
    if (e & 1) { const p = f[i], q = f[i + w]; return [x, y + (0.5 - p) / (q - p)]; }
    const p = f[i], q = f[i + 1];
    return [x + (0.5 - p) / (q - p), y];
  };
  const out: Pt[][] = [];
  for (const s of next.keys()) {
    let e = s;
    const poly: Pt[] = [];
    for (;;) {
      const v = next.get(e);
      if (!v || !v.length) break;
      poly.push(at(e));
      e = v.pop()!;
      if (e === s) break;
    }
    if (poly.length > 3) out.push(poly);
  }
  return out;
}

export function polyArea(p: Pt[]) {
  let s = 0;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) s += p[j][0] * p[i][1] - p[i][0] * p[j][1];
  return s / 2;
}

/** Cocokkan garis tertutup dengan kurva Bezier; sudut tajam dipertahankan. */
function fit(poly: Pt[], tol: number): Path {
  const n = poly.length;
  // Sudut: arah masuk dan keluar dibandingkan pada jarak beberapa piksel.
  const ang = new Float32Array(n);
  const walk = (i: number, dir: number, dist: number): Pt => {
    let d = 0, j = i;
    for (let k = 0; k < n; k++) {
      const m = (j + dir + n) % n;
      d += Math.hypot(poly[m][0] - poly[j][0], poly[m][1] - poly[j][1]);
      j = m;
      if (d >= dist) break;
    }
    return poly[j];
  };
  const reach = Math.min(5, n / 8);
  for (let i = 0; i < n; i++) {
    const p = walk(i, -1, reach), q = walk(i, 1, reach), c = poly[i];
    const a = [c[0] - p[0], c[1] - p[1]], b = [q[0] - c[0], q[1] - c[1]];
    ang[i] = Math.abs(Math.atan2(a[0] * b[1] - a[1] * b[0], a[0] * b[0] + a[1] * b[1]));
  }
  const corners: number[] = [];
  const win = Math.max(2, Math.round(reach));
  for (let i = 0; i < n; i++) {
    if (ang[i] < 0.72) continue;
    let top = true;
    for (let k = -win; k <= win && top; k++) { const v = ang[(i + k + n) % n]; if (v > ang[i] || (v === ang[i] && k < 0)) top = false; }
    if (top) corners.push(i);
  }
  // Ratakan getaran sebesar piksel di antara sudut-sudut; titik sudut sendiri tidak bergerak.
  const fixed = new Uint8Array(n);
  for (const c of corners) fixed[c] = 1;
  for (let it = 0; it < 6 && n > 24; it++) {
    const q = poly;
    poly = q.map((p, i) => {
      if (fixed[i]) return p;
      const a = q[(i + n - 1) % n], b = q[(i + 1) % n];
      return [p[0] * 0.5 + (a[0] + b[0]) * 0.25, p[1] * 0.5 + (a[1] + b[1]) * 0.25];
    });
  }
  if (corners.length === 0) corners.push(0);
  const closedSmooth = corners.length === 1 && ang[corners[0]] < 0.72;
  const path: Path = { start: [...poly[corners[0]]], seg: [] };
  for (let c = 0; c < corners.length; c++) {
    const i0 = corners[c], i1 = corners[(c + 1) % corners.length];
    const pts: Pt[] = [];
    for (let i = i0; ; i = (i + 1) % n) {
      pts.push(poly[i]);
      if (i === i1 && pts.length > 1) break;
      if (pts.length > n + 1) break;
    }
    let t0: Pt | undefined, t1: Pt | undefined;
    if (closedSmooth) { const w = Math.min(8, n / 8), a = walk(i0, -1, w), b = walk(i0, 1, w), t = unit([b[0] - a[0], b[1] - a[1]]); t0 = t; t1 = [-t[0], -t[1]]; }
    fitRun(pts, tol, path.seg, t0, t1);
  }
  return path;
}

const unit = (v: Pt): Pt => { const l = Math.hypot(v[0], v[1]) || 1; return [v[0] / l, v[1] / l]; };
/** Arah garis dirata-ratakan atas beberapa piksel supaya getaran kecil tidak memecah kurva. */
function tangent(p: Pt[], from: number, dir: 1 | -1): Pt {
  const reach = Math.max(2, Math.min(9, p.length >> 2));
  let x = 0, y = 0;
  for (let k = 1; k <= reach; k++) { const q = p[clamp(from + dir * k, 0, p.length - 1)]; x += q[0] - p[from][0]; y += q[1] - p[from][1]; }
  return unit([x, y]);
}

function fitRun(p: Pt[], tol: number, out: Path['seg'], t0?: Pt, t1?: Pt, depth = 0) {
  const n = p.length, a = p[0], b = p[n - 1];
  if (n === 2) { out.push(lineTo(a, b)); return; }
  // Lurus?
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (len > 1e-6) {
    let m = 0;
    for (const q of p) m = Math.max(m, Math.abs((b[0] - a[0]) * (a[1] - q[1]) - (a[0] - q[0]) * (b[1] - a[1])) / len);
    if (m < tol * 0.75) { out.push(lineTo(a, b)); return; }
  }
  t0 ??= tangent(p, 0, 1);
  t1 ??= tangent(p, n - 1, -1);
  let u = new Float64Array(n);
  for (let i = 1; i < n; i++) u[i] = u[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
  const L = u[n - 1];
  for (let i = 0; i < n; i++) u[i] /= L;
  let worst = 0, at = n >> 1;
  for (let it = 0; it < 4; it++) {
    const [c1, c2] = solve(p, u, t0, t1, L);
    worst = 0;
    for (let i = 1; i < n - 1; i++) {
      const q = bez(a, c1, c2, b, u[i]), e = Math.hypot(q[0] - p[i][0], q[1] - p[i][1]);
      if (e > worst) { worst = e; at = i; }
    }
    if (worst < tol) { out.push({ c1, c2, p: [...b] }); return; }
    if (worst > tol * 12) break;
    const v = new Float64Array(n);
    v[n - 1] = 1;
    for (let i = 1; i < n - 1; i++) v[i] = clamp(newton(a, c1, c2, b, p[i], u[i]), 0, 1);
    u = v;
  }
  if (depth > 40 || at < 1 || at > n - 2) at = n >> 1;
  const span = Math.max(2, Math.min(10, at, n - 1 - at));
  let tx = 0, ty = 0;
  for (let k = 1; k <= span; k++) { const l = p[Math.max(0, at - k)], r = p[Math.min(n - 1, at + k)]; tx += l[0] - r[0]; ty += l[1] - r[1]; }
  const t = unit([tx, ty]);
  fitRun(p.slice(0, at + 1), tol, out, t0, t, depth + 1);
  fitRun(p.slice(at), tol, out, [-t[0], -t[1]], t1, depth + 1);
}
const lineTo = (a: Pt, b: Pt) => ({ line: true, c1: [...a] as Pt, c2: [...b] as Pt, p: [...b] as Pt });
function bez(a: Pt, b: Pt, c: Pt, d: Pt, t: number): Pt {
  const m = 1 - t, x = m * m * m, y = 3 * m * m * t, z = 3 * m * t * t, w = t * t * t;
  return [a[0] * x + b[0] * y + c[0] * z + d[0] * w, a[1] * x + b[1] * y + c[1] * z + d[1] * w];
}
function solve(p: Pt[], u: Float64Array, t0: Pt, t1: Pt, L: number): [Pt, Pt] {
  const a = p[0], b = p[p.length - 1];
  let c00 = 0, c01 = 0, c11 = 0, x0 = 0, x1 = 0;
  for (let i = 0; i < p.length; i++) {
    const t = u[i], m = 1 - t, b0 = m * m * m, b1 = 3 * m * m * t, b2 = 3 * m * t * t, b3 = t * t * t;
    const A0 = [t0[0] * b1, t0[1] * b1], A1 = [t1[0] * b2, t1[1] * b2];
    c00 += A0[0] * A0[0] + A0[1] * A0[1]; c01 += A0[0] * A1[0] + A0[1] * A1[1]; c11 += A1[0] * A1[0] + A1[1] * A1[1];
    const X = p[i][0] - a[0] * (b0 + b1) - b[0] * (b2 + b3), Y = p[i][1] - a[1] * (b0 + b1) - b[1] * (b2 + b3);
    x0 += A0[0] * X + A0[1] * Y; x1 += A1[0] * X + A1[1] * Y;
  }
  const det = c00 * c11 - c01 * c01;
  let r = det ? (x0 * c11 - x1 * c01) / det : 0, s = det ? (c00 * x1 - c01 * x0) / det : 0;
  if (r < L * 0.01 || s < L * 0.01 || r > L * 1.5 || s > L * 1.5) r = s = L / 3;
  return [[a[0] + t0[0] * r, a[1] + t0[1] * r], [b[0] + t1[0] * s, b[1] + t1[1] * s]];
}
function newton(a: Pt, b: Pt, c: Pt, d: Pt, p: Pt, t: number) {
  const q = bez(a, b, c, d, t), m = 1 - t;
  const d1 = [0, 1].map((k) => 3 * (m * m * (b[k] - a[k]) + 2 * m * t * (c[k] - b[k]) + t * t * (d[k] - c[k])));
  const d2 = [0, 1].map((k) => 6 * (m * (c[k] - 2 * b[k] + a[k]) + t * (d[k] - 2 * c[k] + b[k])));
  const num = (q[0] - p[0]) * d1[0] + (q[1] - p[1]) * d1[1];
  const den = d1[0] ** 2 + d1[1] ** 2 + (q[0] - p[0]) * d2[0] + (q[1] - p[1]) * d2[1];
  return den ? t - num / den : t;
}

// ---- Keluaran ----
const n2 = (v: number) => String(Math.round(v * 100) / 100);
export function pathData(ps: Path[]) {
  let s = '';
  for (const p of ps) {
    s += `M${n2(p.start[0])} ${n2(p.start[1])}`;
    for (const g of p.seg) s += g.line ? `L${n2(g.p[0])} ${n2(g.p[1])}` : `C${n2(g.c1[0])} ${n2(g.c1[1])} ${n2(g.c2[0])} ${n2(g.c2[1])} ${n2(g.p[0])} ${n2(g.p[1])}`;
    s += 'Z';
  }
  return s;
}
export function toSvg(v: Vector, wcm?: number) {
  const size = wcm ? ` width="${n2(wcm * 10)}mm" height="${n2((wcm * 10 * v.h) / v.w)}mm"` : ` width="${v.w}" height="${v.h}"`;
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg"${size} viewBox="0 0 ${v.w} ${v.h}">\n` +
    v.layers.map((l, i) => `<g id="warna-${i + 1}-${l.hex.slice(1)}" fill="${l.hex}" fill-rule="evenodd"><path d="${pathData(l.paths)}"/></g>`).join('\n') + '\n</svg>\n';
}
function ops(v: Vector, k: number, H: number, eps: boolean) {
  const X = (p: Pt) => `${n2(p[0] * k)} ${n2(H - p[1] * k)}`;
  const [m, l, c, z, f] = eps ? ['moveto', 'lineto', 'curveto', 'closepath', 'eofill'] : ['m', 'l', 'c', 'h', 'f*'];
  return v.layers.map((L) =>
    `${L.rgb.map((q) => String(+(clamp(q, 0, 255) / 255).toFixed(4))).join(' ')} ${eps ? 'setrgbcolor newpath' : 'rg'}\n` +
    L.paths.map((p) => `${X(p.start)} ${m}\n` + p.seg.map((g) => (g.line ? `${X(g.p)} ${l}` : `${X(g.c1)} ${X(g.c2)} ${X(g.p)} ${c}`)).join('\n') + `\n${z}`).join('\n') + `\n${f}`).join('\n');
}
export function toEps(v: Vector, wcm: number) {
  const W = (wcm / 2.54) * 72, k = W / v.w, H = v.h * k;
  return `%!PS-Adobe-3.0 EPSF-3.0\n%%BoundingBox: 0 0 ${Math.ceil(W)} ${Math.ceil(H)}\n%%HiResBoundingBox: 0 0 ${n2(W)} ${n2(H)}\n%%Creator: Tinta Tajam\n%%LanguageLevel: 2\n%%EndComments\ngsave\n${ops(v, k, H, true)}\ngrestore\nshowpage\n%%EOF\n`;
}
export function vectorPdfContent(v: Vector, wcm: number) {
  const W = (wcm / 2.54) * 72, k = W / v.w, H = v.h * k;
  return { W, H, content: ops(v, k, H, false) };
}
