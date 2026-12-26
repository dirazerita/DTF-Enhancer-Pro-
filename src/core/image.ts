/** Gambar RGBA 8 bit, alpha tidak dikalikan (straight alpha). */
export interface Img {
  w: number;
  h: number;
  data: Uint8ClampedArray;
}

export const newImg = (w: number, h: number): Img => ({ w, h, data: new Uint8ClampedArray(w * h * 4) });
export const cloneImg = (a: Img): Img => ({ w: a.w, h: a.h, data: new Uint8ClampedArray(a.data) });
export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

export function hasAlpha(a: Img): boolean {
  for (let i = 3; i < a.data.length; i += 4) if (a.data[i] < 250) return true;
  return false;
}

const sinc = (x: number) => (x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x));
const lanczos = (x: number) => (Math.abs(x) >= 3 ? 0 : sinc(x) * sinc(x / 3));
const catmull = (x: number) => {
  x = Math.abs(x);
  return x < 1 ? 1.5 * x * x * x - 2.5 * x * x + 1 : x < 2 ? -0.5 * x * x * x + 2.5 * x * x - 4 * x + 2 : 0;
};

function weights(src: number, dst: number, soft: boolean) {
  const scale = src / dst;
  const f = Math.max(1, scale);
  const [k, r] = soft ? [catmull, 2 * f] : [lanczos, 3 * f];
  const n = Math.ceil(r) * 2 + 1;
  const start = new Int32Array(dst);
  const w = new Float32Array(dst * n);
  for (let i = 0; i < dst; i++) {
    const c = (i + 0.5) * scale - 0.5;
    const s = Math.ceil(c - r);
    start[i] = s;
    let sum = 0;
    for (let j = 0; j < n; j++) sum += w[i * n + j] = k((s + j - c) / f);
    for (let j = 0; j < n; j++) w[i * n + j] /= sum;
  }
  return { start, w, n };
}

/** Ubah ukuran bidang float (ch kanal berselang). */
export function resizeF(src: Float32Array, sw: number, sh: number, dw: number, dh: number, ch: number, soft = false) {
  const X = weights(sw, dw, soft);
  const tmp = new Float32Array(dw * sh * ch);
  for (let y = 0; y < sh; y++)
    for (let x = 0; x < dw; x++) {
      const o = (y * dw + x) * ch;
      for (let j = 0; j < X.n; j++) {
        const wt = X.w[x * X.n + j];
        if (wt === 0) continue;
        const sx = clamp(X.start[x] + j, 0, sw - 1);
        const p = (y * sw + sx) * ch;
        for (let c = 0; c < ch; c++) tmp[o + c] += src[p + c] * wt;
      }
    }
  const Y = weights(sh, dh, soft);
  const out = new Float32Array(dw * dh * ch);
  const row = dw * ch;
  for (let y = 0; y < dh; y++) {
    const o = y * row;
    for (let j = 0; j < Y.n; j++) {
      const wt = Y.w[y * Y.n + j];
      if (wt === 0) continue;
      const p = clamp(Y.start[y] + j, 0, sh - 1) * row;
      for (let i = 0; i < row; i++) out[o + i] += tmp[p + i] * wt;
    }
  }
  return out;
}

/** Ubah ukuran gambar RGBA; warna dihitung dengan alpha dikalikan supaya tepi tidak kotor. */
export function resize(a: Img, dw: number, dh: number, soft = false): Img {
  dw = Math.max(1, Math.round(dw));
  dh = Math.max(1, Math.round(dh));
  if (dw === a.w && dh === a.h) return cloneImg(a);
  // Diproses per pita baris supaya gambar besar tidak memakan memori berlebihan.
  const X = weights(a.w, dw, soft);
  const Y = weights(a.h, dh, soft);
  const out = newImg(dw, dh);
  const rows = new Map<number, Float32Array>();
  const free: Float32Array[] = [];
  const getRow = (sy: number) => {
    let r = rows.get(sy);
    if (r) return r;
    r = free.pop() ?? new Float32Array(dw * 4);
    r.fill(0);
    const base = sy * a.w * 4;
    const d = a.data;
    for (let x = 0; x < dw; x++) {
      const o = x * 4;
      let R = 0, G = 0, B = 0, A = 0;
      for (let j = 0; j < X.n; j++) {
        const wt = X.w[x * X.n + j];
        if (wt === 0) continue;
        const p = base + clamp(X.start[x] + j, 0, a.w - 1) * 4;
        const al = (d[p + 3] / 255) * wt;
        R += d[p] * al; G += d[p + 1] * al; B += d[p + 2] * al; A += al;
      }
      r[o] = R; r[o + 1] = G; r[o + 2] = B; r[o + 3] = A;
    }
    rows.set(sy, r);
    return r;
  };
  const acc = new Float32Array(dw * 4);
  for (let y = 0; y < dh; y++) {
    acc.fill(0);
    const lo = clamp(Y.start[y], 0, a.h - 1);
    for (const k of rows.keys()) if (k < lo) { free.push(rows.get(k)!); rows.delete(k); }
    for (let j = 0; j < Y.n; j++) {
      const wt = Y.w[y * Y.n + j];
      if (wt === 0) continue;
      const r = getRow(clamp(Y.start[y] + j, 0, a.h - 1));
      for (let i = 0; i < acc.length; i++) acc[i] += r[i] * wt;
    }
    const o = y * dw * 4;
    for (let x = 0; x < dw; x++) {
      const i = x * 4, al = acc[i + 3];
      if (al > 0.002) {
        out.data[o + i] = acc[i] / al;
        out.data[o + i + 1] = acc[i + 1] / al;
        out.data[o + i + 2] = acc[i + 2] / al;
        out.data[o + i + 3] = al * 255;
      }
    }
  }
  return out;
}

export function crop(a: Img, x: number, y: number, w: number, h: number): Img {
  const o = newImg(w, h);
  for (let r = 0; r < h; r++) o.data.set(a.data.subarray(((y + r) * a.w + x) * 4, ((y + r) * a.w + x + w) * 4), r * w * 4);
  return o;
}

/** Kotak terkecil yang memuat desain. null bila gambar kosong. */
export function alphaBox(a: Img, min = 12): { x: number; y: number; w: number; h: number } | null {
  let x0 = a.w, y0 = a.h, x1 = -1, y1 = -1;
  for (let y = 0; y < a.h; y++) {
    const r = y * a.w * 4 + 3;
    for (let x = 0; x < a.w; x++)
      if (a.data[r + x * 4] >= min) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        y1 = y;
      }
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/** Buram kotak tiga kali ~ gaussian. Satu kanal float. */
export function blurF(src: Float32Array, w: number, h: number, sigma: number): Float32Array {
  if (sigma < 0.3) return new Float32Array(src);
  if (sigma < 2.5) return gaussSmall(src, w, h, sigma);
  let a: Float32Array = new Float32Array(src);
  let b: Float32Array = new Float32Array(src.length);
  const r = Math.max(1, Math.round((Math.sqrt(4 * sigma * sigma + 1) - 1) / 2));
  for (let k = 0; k < 3; k++) {
    boxH(a, b, w, h, r);
    boxV(b, a, w, h, r);
  }
  return a;
}
function gaussSmall(src: Float32Array, w: number, h: number, s: number) {
  const r = Math.ceil(s * 3);
  const k = new Float32Array(2 * r + 1);
  let sum = 0;
  for (let i = -r; i <= r; i++) sum += k[i + r] = Math.exp((-i * i) / (2 * s * s));
  for (let i = 0; i < k.length; i++) k[i] /= sum;
  const t = new Float32Array(src.length), o = new Float32Array(src.length);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let v = 0;
      for (let i = -r; i <= r; i++) v += src[y * w + clamp(x + i, 0, w - 1)] * k[i + r];
      t[y * w + x] = v;
    }
  for (let y = 0; y < h; y++)
    for (let i = -r; i <= r; i++) {
      const p = clamp(y + i, 0, h - 1) * w, q = y * w, kk = k[i + r];
      for (let x = 0; x < w; x++) o[q + x] += t[p + x] * kk;
    }
  return o;
}
function boxH(a: Float32Array, b: Float32Array, w: number, h: number, r: number) {
  const n = 1 / (2 * r + 1);
  for (let y = 0; y < h; y++) {
    const o = y * w;
    let s = a[o] * (r + 1);
    for (let i = 1; i < r; i++) s += a[o + Math.min(i, w - 1)];
    for (let x = 0; x < w; x++) {
      s += a[o + Math.min(x + r, w - 1)];
      b[o + x] = s * n;
      s -= a[o + Math.max(x - r, 0)];
    }
  }
}
function boxV(a: Float32Array, b: Float32Array, w: number, h: number, r: number) {
  const n = 1 / (2 * r + 1);
  const s = new Float32Array(w);
  for (let x = 0; x < w; x++) {
    s[x] = a[x] * (r + 1);
    for (let i = 1; i < r; i++) s[x] += a[Math.min(i, h - 1) * w + x];
  }
  for (let y = 0; y < h; y++) {
    const p = Math.min(y + r, h - 1) * w, q = Math.max(y - r, 0) * w, o = y * w;
    for (let x = 0; x < w; x++) {
      s[x] += a[p + x];
      b[o + x] = s[x] * n;
      s[x] -= a[q + x];
    }
  }
}

export function hexToRgb(h: string): [number, number, number] {
  const n = parseInt(h.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export const rgbToHex = (r: number, g: number, b: number) =>
  '#' + [r, g, b].map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');
