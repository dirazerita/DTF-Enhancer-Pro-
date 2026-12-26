import { blurF, clamp, hasAlpha, newImg, resize, resizeF, type Img } from './image.ts';

/** Menjalankan satu ubin RGB planar 0..1 dan mengembalikan hasil 4x. */
export type RunTile = (model: string, x: Float32Array, w: number, h: number) => Promise<Float32Array>;

export interface Analysis {
  /** Berapa kali gambar bisa dikecilkan tanpa kehilangan detail. >1 berarti buram/hasil diperbesar. */
  softness: number;
  /** Bagian gambar yang berwarna datar, 0..1. */
  flat: number;
  kind: 'ilustrasi' | 'foto';
}

/** Batas kerusakan tepi yang masih dianggap tidak menghilangkan detail. */
const LIMIT = 0.045;

/** Ukur keburaman: kecilkan k kali, besarkan lagi, lalu lihat apakah detail tepi ikut hilang. */
export function analyse(img: Img): Analysis {
  const s = Math.min(1, 1400 / Math.max(img.w, img.h));
  const a = s < 1 ? resize(img, img.w * s, img.h * s) : img;
  const { w, h } = a;
  const L = new Float32Array(w * h);
  for (let i = 0; i < L.length; i++) {
    const al = a.data[i * 4 + 3] / 255;
    L[i] = (a.data[i * 4] * 0.3 + a.data[i * 4 + 1] * 0.59 + a.data[i * 4 + 2] * 0.11) * al + 255 * (1 - al);
  }
  // Pusatkan pada tepi terkuat; derau JPEG di bidang datar diabaikan.
  const g = new Float32Array(w * h);
  const hist = new Uint32Array(1024);
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      g[i] = Math.hypot(L[i + 1] - L[i - 1], L[i + w] - L[i - w]);
      hist[Math.min(1023, g[i] | 0)]++;
    }
  let need = Math.max(200, w * h * 0.03), t = 1023;
  while (t > 8 && need > 0) need -= hist[t--];
  // Nilai per petak, lalu ambil petak yang paling dirugikan: tulisan kecil tidak boleh dikorbankan.
  const B = 24, bw = Math.ceil(w / B), bh = Math.ceil(h / B);
  let softness = 1;
  for (const k of [1.5, 2, 2.5, 3, 3.5, 4, 5]) {
    const dw = Math.round(w / k), dh = Math.round(h / k);
    if (Math.max(dw, dh) < 160) break;
    const up = resizeF(resizeF(L, w, h, dw, dh, 1), dw, dh, w, h, 1);
    const e = new Float32Array(bw * bh), n = new Float32Array(bw * bh);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (g[i] <= t) continue;
      const q = ((y / B) | 0) * bw + ((x / B) | 0);
      e[q] += Math.abs(up[i] - L[i]); n[q] += g[i] + 4;
    }
    const v: number[] = [];
    for (let i = 0; i < e.length; i++) if (n[i] > 200) v.push(e[i] / n[i]);
    if (!v.length) break;
    v.sort((p, q) => p - q);
    const bad = v[Math.min(v.length - 1, Math.floor(v.length * 0.93))];
    if (bad > LIMIT) break;
    softness = k;
  }
  const art = isFlatArt(a);
  const kind = art > 0.88 ? 'ilustrasi' : 'foto';
  return { softness, flat: art, kind };
}

/** Ilustrasi/logo: bidang tenangnya hanya berisi sedikit warna. Derau JPEG diratakan lebih dulu. */
function isFlatArt(a: Img) {
  const { w, h } = a, h1 = new Map<number, number>(), step = Math.max(1, Math.floor(Math.sqrt((w * h) / 40000)));
  let n = 0;
  for (let y = 2; y < h - 2; y += step) for (let x = 2; x < w - 2; x += step) {
    const s = [0, 0, 0], q = [0, 0, 0];
    let al = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const p = ((y + j) * w + x + i) * 4;
      al += a.data[p + 3];
      for (let c = 0; c < 3; c++) { s[c] += a.data[p + c]; q[c] += a.data[p + c] ** 2; }
    }
    if (al < 9 * 200) continue;
    if (q[0] + q[1] + q[2] - (s[0] ** 2 + s[1] ** 2 + s[2] ** 2) / 9 > 9 * 3 * 90) continue; // tepi
    const k = ((s[0] / 90) << 10) | ((s[1] / 90) << 5) | (s[2] / 90);
    h1.set(k, (h1.get(k) ?? 0) + 1);
    n++;
  }
  // Warna yang bersebelahan dihitung satu kelompok.
  let left = n, got = 0;
  const e = [...h1.entries()].sort((x, y) => y[1] - x[1]);
  for (let g = 0; g < 12 && left > 0; g++) {
    const t = e.find((v) => v[1] > 0);
    if (!t) break;
    const [r0, g0, b0] = [t[0] >> 10, (t[0] >> 5) & 31, t[0] & 31];
    for (const v of e) if (Math.abs((v[0] >> 10) - r0) <= 1 && Math.abs(((v[0] >> 5) & 31) - g0) <= 1 && Math.abs((v[0] & 31) - b0) <= 1) { got += v[1]; left -= v[1]; v[1] = 0; }
  }
  return got / Math.max(1, n);
}

export interface Pass { model: string; w: number; h: number }

export interface PlanOpt {
  /** seimbang = model umum lalu model cepat, dipakai bila model ilustrasi terlalu berat. */
  kind: 'ilustrasi' | 'foto' | 'cepat' | 'seimbang';
  /** Gambar dikecilkan sebesar ini sebelum diperjelas. */
  reduce: number;
  /** Sisi terpanjang hasil yang dituju. */
  target: number;
}

/** Susun langkah: satu atau dua kali 4x sampai mencapai ukuran tujuan. */
export function plan(w: number, h: number, o: PlanOpt): Pass[] {
  const long = Math.max(w, h);
  let s = 1 / Math.max(1, o.reduce);
  s = Math.min(s, o.target / 4 / long); // tidak perlu memproses lebih dari yang dicetak
  s = Math.max(s, Math.min(1, 96 / long));
  const passes: Pass[] = [];
  let pw = Math.max(16, Math.round(w * s)), ph = Math.max(16, Math.round(h * s));
  const first = o.kind === 'cepat' ? 'sr-cepat' : o.kind === 'ilustrasi' ? 'sr-ilustrasi' : 'sr-umum';
  passes.push({ model: first, w: pw, h: ph });
  const out = Math.max(pw, ph) * 4;
  if (out < o.target * 0.8) {
    const s2 = Math.min(1, o.target / 4 / out);
    pw = Math.round(pw * 4 * s2);
    ph = Math.round(ph * 4 * s2);
    passes.push({ model: o.kind === 'foto' ? 'sr-umum' : 'sr-cepat', w: pw, h: ph });
  }
  return passes;
}

/** Perkiraan beban relatif per piksel masukan. */
export const COST: Record<string, number> = { 'sr-cepat': 0.6, 'sr-umum': 1, 'sr-ilustrasi': 5 };
export const planCost = (p: Pass[]) => p.reduce((s, q) => s + q.w * q.h * COST[q.model], 0);

const PAD = 10;
/** Ubin terbesar; model ilustrasi butuh memori jauh lebih banyak per piksel. */
const MAX_TILE: Record<string, number> = { 'sr-cepat': 320, 'sr-umum': 300, 'sr-ilustrasi': 190 };

async function upscale(planar: Float32Array, w: number, h: number, model: string, run: RunTile, tick: (px: number) => void) {
  const W = w * 4, H = h * 4;
  const out = new Float32Array(W * H * 3);
  // Bagi rata supaya tidak ada ubin yang sebagian besar isinya terbuang.
  const T = MAX_TILE[model], TW = Math.ceil(w / Math.ceil(w / T)), TH = Math.ceil(h / Math.ceil(h / T));
  for (let ty = 0; ty < h; ty += TH)
    for (let tx = 0; tx < w; tx += TW) {
      const cw = Math.min(TW, w - tx), chh = Math.min(TH, h - ty);
      const tw = TW + PAD * 2, th = TH + PAD * 2;
      const x = new Float32Array(tw * th * 3);
      for (let c = 0; c < 3; c++)
        for (let y = 0; y < th; y++) {
          const sy = mirror(ty - PAD + y, h) * w + c * w * h;
          const o = c * tw * th + y * tw;
          for (let i = 0; i < tw; i++) x[o + i] = planar[sy + mirror(tx - PAD + i, w)];
        }
      const r = await run(model, x, tw, th);
      const RW = tw * 4;
      for (let c = 0; c < 3; c++)
        for (let y = 0; y < chh * 4; y++) {
          const s = c * RW * th * 4 + (y + PAD * 4) * RW + PAD * 4;
          out.set(r.subarray(s, s + cw * 4), c * W * H + (ty * 4 + y) * W + tx * 4);
        }
      tick(cw * chh * COST[model]);
    }
  return out;
}
function mirror(i: number, n: number) {
  if (n === 1) return 0;
  const p = 2 * (n - 1);
  i = ((i % p) + p) % p;
  return i < n ? i : p - i;
}

/** Kembalikan warna rata-rata ke warna asli; model sering menggelapkan biru dan merah. */
function matchColour(out: Float32Array, W: number, H: number, ref: Float32Array, w: number, h: number) {
  for (let c = 0; c < 3; c++) {
    const o = out.subarray(c * W * H, (c + 1) * W * H);
    const small = new Float32Array(w * h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        let s = 0;
        for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) s += o[(y * 4 + j) * W + x * 4 + i];
        small[y * w + x] = ref[c * w * h + y * w + x] - s / 16;
      }
    const d = median3(small, w, h);
    const diff = blurF(d, w, h, 1.6);
    for (let y = 0; y < H; y++) {
      const fy = clamp((y + 0.5) / 4 - 0.5, 0, h - 1), y0 = fy | 0, y1 = Math.min(h - 1, y0 + 1), ay = fy - y0;
      for (let x = 0; x < W; x++) {
        const fx = clamp((x + 0.5) / 4 - 0.5, 0, w - 1), x0 = fx | 0, x1 = Math.min(w - 1, x0 + 1), ax = fx - x0;
        o[y * W + x] +=
          (diff[y0 * w + x0] * (1 - ax) + diff[y0 * w + x1] * ax) * (1 - ay) +
          (diff[y1 * w + x0] * (1 - ax) + diff[y1 * w + x1] * ax) * ay;
      }
    }
  }
}
/** Median 5x5 kasar: selisih di garis tepi (akibat penajaman) tidak dianggap pergeseran warna. */
function median3(s: Float32Array, w: number, h: number) {
  const o = new Float32Array(s.length), b = new Float32Array(13);
  const off = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [2, 0], [-2, 0], [0, 2], [0, -2], [1, 1], [-1, 1], [1, -1], [-1, -1]];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      for (let k = 0; k < 13; k++) b[k] = s[clamp(y + off[k][1], 0, h - 1) * w + clamp(x + off[k][0], 0, w - 1)];
      b.sort();
      o[y * w + x] = b[6];
    }
  return o;
}

export interface EnhanceOpt extends PlanOpt {
  /** 0..1, campuran hasil AI dengan pembesaran biasa. */
  strength: number;
}

export async function enhance(img: Img, opt: EnhanceOpt, run: RunTile, progress: (f: number) => void): Promise<Img> {
  const passes = plan(img.w, img.h, opt);
  const withA = hasAlpha(img);
  const total = planCost(passes) * (withA ? 1.25 : 1);
  let done = 0;
  const tick = (px: number) => progress(Math.min(0.99, (done += px) / total));

  const src = withA ? bleed(img) : img;
  let { w, h } = passes[0];
  let cur = toPlanar(src.w === w && src.h === h ? src : resize(src, w, h));
  for (const p of passes) {
    if (p.w !== w || p.h !== h) {
      cur = resizePlanar(cur, w, h, p.w, p.h);
      w = p.w; h = p.h;
    }
    const out = await upscale(cur, w, h, p.model, run, tick);
    matchColour(out, w * 4, h * 4, cur, w, h);
    cur = out;
    w *= 4; h *= 4;
  }
  const res = newImg(w, h);
  const n = w * h;
  for (let i = 0; i < n; i++) {
    res.data[i * 4] = cur[i] * 255;
    res.data[i * 4 + 1] = cur[n + i] * 255;
    res.data[i * 4 + 2] = cur[2 * n + i] * 255;
    res.data[i * 4 + 3] = 255;
  }
  if (opt.strength < 0.995) {
    const plain = resize(src, w, h);
    const t = opt.strength;
    for (let i = 0; i < res.data.length; i++) res.data[i] = res.data[i] * t + plain.data[i] * (1 - t);
  }
  if (withA) {
    // Alpha diperbesar dengan model cepat sebagai gambar abu-abu supaya tepinya tetap tegas.
    const p = passes[0];
    const small = resizeAlpha(img, p.w, p.h);
    const pl = new Float32Array(p.w * p.h * 3);
    for (let c = 0; c < 3; c++) pl.set(small, c * small.length);
    const a = await upscale(pl, p.w, p.h, 'sr-cepat', run, tick);
    const big = resizeF(a.subarray(0, p.w * p.h * 16), p.w * 4, p.h * 4, w, h, 1, true);
    for (let i = 0; i < n; i++) res.data[i * 4 + 3] = clamp((big[i] - 0.04) / 0.92, 0, 1) * 255;
  }
  progress(1);
  return res;
}

function toPlanar(a: Img) {
  const n = a.w * a.h, o = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    o[i] = a.data[i * 4] / 255;
    o[n + i] = a.data[i * 4 + 1] / 255;
    o[2 * n + i] = a.data[i * 4 + 2] / 255;
  }
  return o;
}
function resizePlanar(p: Float32Array, w: number, h: number, dw: number, dh: number) {
  const o = new Float32Array(dw * dh * 3);
  for (let c = 0; c < 3; c++) {
    const r = resizeF(p.subarray(c * w * h, (c + 1) * w * h), w, h, dw, dh, 1);
    for (let i = 0; i < r.length; i++) o[c * dw * dh + i] = clamp(r[i], 0, 1);
  }
  return o;
}
function resizeAlpha(a: Img, w: number, h: number) {
  const s = new Float32Array(a.w * a.h);
  for (let i = 0; i < s.length; i++) s[i] = a.data[i * 4 + 3] / 255;
  const r = resizeF(s, a.w, a.h, w, h, 1);
  for (let i = 0; i < r.length; i++) r[i] = clamp(r[i], 0, 1);
  return r;
}

/** Sebarkan warna desain ke area transparan supaya tidak ada tepi hitam/putih saat dibesarkan. */
export function bleed(a: Img): Img {
  const o = newImg(a.w, a.h);
  const lv: { w: number; h: number; d: Float32Array }[] = [];
  let w = a.w, h = a.h;
  let d = new Float32Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const al = a.data[i * 4 + 3] / 255;
    d[i * 4] = a.data[i * 4] * al; d[i * 4 + 1] = a.data[i * 4 + 1] * al; d[i * 4 + 2] = a.data[i * 4 + 2] * al; d[i * 4 + 3] = al;
  }
  lv.push({ w, h, d });
  while (w > 1 || h > 1) {
    const nw = (w + 1) >> 1, nh = (h + 1) >> 1, n = new Float32Array(nw * nh * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 4, q = ((y >> 1) * nw + (x >> 1)) * 4;
      for (let c = 0; c < 4; c++) n[q + c] += d[p + c] / 4;
    }
    w = nw; h = nh; d = n;
    lv.push({ w, h, d });
  }
  for (let k = lv.length - 2; k >= 0; k--) {
    const A = lv[k], B = lv[k + 1];
    for (let y = 0; y < A.h; y++) for (let x = 0; x < A.w; x++) {
      const p = (y * A.w + x) * 4, q = ((y >> 1) * B.w + (x >> 1)) * 4;
      const need = 1 - Math.min(1, A.d[p + 3]);
      if (need > 0 && B.d[q + 3] > 0) {
        const s = need / B.d[q + 3];
        for (let c = 0; c < 4; c++) A.d[p + c] += B.d[q + c] * s;
      }
    }
  }
  const t = lv[0].d;
  for (let i = 0; i < a.w * a.h; i++) {
    const s = 1 / Math.max(1e-4, t[i * 4 + 3]);
    o.data[i * 4] = t[i * 4] * s; o.data[i * 4 + 1] = t[i * 4 + 1] * s; o.data[i * 4 + 2] = t[i * 4 + 2] * s; o.data[i * 4 + 3] = 255;
  }
  return o;
}
