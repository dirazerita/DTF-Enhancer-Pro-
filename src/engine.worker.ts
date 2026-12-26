import { adjust, printScale } from './core/adjust.ts';
import { cutByColour, cutByMatte, inspect, matteInput, wand, type Cut } from './core/background.ts';
import { toPdf, toPng, vectorPdf } from './core/encode.ts';
import { analyse, enhance, plan, type EnhanceOpt } from './core/enhance.ts';
import { coverage, halftone } from './core/halftone.ts';
import { alphaBox, clamp, crop, hasAlpha, hexToRgb, newImg, resize, type Img } from './core/image.ts';
import { toEps, toSvg, vectorise, vectorPdfContent, type Vector } from './core/vector.ts';
import * as ort from './ort.ts';
import type { Info, Op, Ops, OutputArgs } from './protocol.ts';

ort.setBase(import.meta.env.BASE_URL);

let name = '';
let orig: Img | null = null, base: Img | null = null, cut: Cut | null = null, vec: Vector | null = null;
let version = 0;
let shownBox: { x: number; y: number; w: number; h: number } | null = null;
let undo: { box: [number, number, number, number]; a: Uint8ClampedArray; c: Uint8ClampedArray }[] = [];
let abort = false;

class Stop extends Error { constructor() { super('BATAL'); } }
const need = () => { if (!orig || !base) throw new Error('KOSONG'); return { orig, base }; };
const say = (id: number, stage: string, f: number, extra?: string) => postMessage({ id, progress: f, stage, extra });
const breathe = () => new Promise<void>((r) => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); r(); }; c.port2.postMessage(0); });

function fromBitmap(b: ImageBitmap, max = 0): Img {
  const s = max ? Math.min(1, max / Math.max(b.width, b.height)) : 1;
  const w = Math.max(1, Math.round(b.width * s)), h = Math.max(1, Math.round(b.height * s));
  const c = new OffscreenCanvas(w, h), g = c.getContext('2d', { willReadFrequently: true })!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(b, 0, 0, w, h);
  b.close();
  return { w, h, data: g.getImageData(0, 0, w, h).data };
}
const toBitmap = (a: Img) => createImageBitmap(new ImageData(a.data as Uint8ClampedArray<ArrayBuffer>, a.w, a.h));

function info(): Info {
  const o = orig!, a = analyse(o), al = hasAlpha(o), i = al ? { uniform: 0, fabric: false } : inspect(o);
  return { name, w: o.w, h: o.h, softness: a.softness, kind: a.kind, uniform: i.uniform, fabric: i.fabric, alpha: al };
}
function setBaseImg(b: Img) {
  base = b;
  cut = hasAlpha(b) ? fromAlpha(b) : null;
  undo = [];
  version++;
}
function fromAlpha(b: Img): Cut {
  const alpha = new Uint8ClampedArray(b.w * b.h), fg = newImg(b.w, b.h);
  fg.data.set(b.data);
  for (let i = 0; i < alpha.length; i++) { alpha[i] = b.data[i * 4 + 3]; fg.data[i * 4 + 3] = 255; }
  return { fg, alpha };
}

/** Desain hasil potongan pada resolusi kerja. */
function composed(raw = false): Img {
  const { base } = need();
  if (!cut || raw) return base;
  const o: Img = { w: base.w, h: base.h, data: new Uint8ClampedArray(cut.fg.data) };
  for (let i = 0; i < cut.alpha.length; i++) o.data[i * 4 + 3] = cut.alpha[i];
  return o;
}
let small: { v: number; max: number; raw: boolean; img: Img } | null = null;
function composedAt(max: number, raw: boolean): Img {
  const { base } = need(), long = Math.max(base.w, base.h);
  if (long <= max) return composed(raw);
  if (!small || small.v !== version || small.max !== max || small.raw !== raw) {
    const s = max / long;
    small = { v: version, max, raw, img: resize(composed(raw), base.w * s, base.h * s, true) };
  }
  return small.img;
}

/** Hitung ukuran cetak lalu susun gambar akhir. `max` membatasi sisi terpanjang untuk pratinjau. */
function build(o: OutputArgs, max: number, id = -1): { img: Img; outW: number; outH: number; ink: number; semi: number } {
  const { base } = need();
  const raw = o.backing === 'asli', working = max ? composedAt(Math.min(max, 4096), raw) : composed(raw);
  // Potong ruang kosong memakai alpha sebelum penyesuaian agar bingkai tidak melompat saat slider digeser.
  let box = { x: 0, y: 0, w: working.w, h: working.h };
  if (o.trim && cut && o.backing !== 'asli') box = alphaBox(working) ?? box;
  shownBox = { x: box.x / working.w, y: box.y / working.h, w: box.w / working.w, h: box.h / working.h };
  const px = (cm: number) => Math.max(1, Math.round((cm / 2.54) * o.dpi));
  const PW = px(o.boxW), PH = px(o.boxH), fit = Math.min(PW / box.w, PH / box.h);
  const outW = Math.max(1, Math.round(box.w * fit)), outH = Math.max(1, Math.round(box.h * fit));
  const unit = 1 / fit; // piksel cetak -> piksel kerja
  let a = working;
  if (box.w !== working.w || box.h !== working.h) a = crop(working, box.x, box.y, box.w, box.h);
  a = adjust(a, o.adjust, unit);
  const s = max ? Math.min(1, max / Math.max(outW, outH)) : 1;
  const w = Math.max(1, Math.round(outW * s)), h = Math.max(1, Math.round(outH * s));
  // Pratinjau tidak perlu dibesarkan melebihi resolusi yang ada.
  const enlarge = !max || o.crisp || o.halftone ? true : Math.max(w, h) < Math.max(a.w, a.h);
  if (enlarge) a = printScale(a, w, h, o.crisp);
  if (o.adjust.hard) for (let i = 3; i < a.data.length; i += 4) a.data[i] = a.data[i] >= 128 ? 255 : 0;
  if (o.halftone) a = halftone(a, o.halftone, o.dpi * (a.w / outW), id < 0 ? undefined : (f) => say(id, 'halftone', f));
  const ink = coverage(a), semi = semiShare(a);
  const back = o.backing === 'hijau' ? [0, 177, 64] : o.backing === 'hitam' ? [0, 0, 0] : o.backing === 'putih' ? [255, 255, 255] : o.backing === 'lain' ? hexToRgb(o.backColour) : null;
  if (back) flatten(a, back);
  if (o.page) {
    const k = a.w / outW, W = Math.round(PW * k), H = Math.round(PH * k), p = newImg(W, H);
    if (back) for (let i = 0; i < p.data.length; i += 4) { p.data[i] = back[0]; p.data[i + 1] = back[1]; p.data[i + 2] = back[2]; p.data[i + 3] = 255; }
    const x = Math.max(0, (W - a.w) >> 1), y = Math.max(0, (H - a.h) >> 1);
    for (let r = 0; r < Math.min(a.h, H); r++) p.data.set(a.data.subarray(r * a.w * 4, (r * a.w + Math.min(a.w, W)) * 4), ((y + r) * W + x) * 4);
    return { img: p, outW: PW, outH: PH, ink, semi };
  }
  return { img: a, outW, outH, ink, semi };
}
/** Bagian piksel tercetak yang alphanya setengah-setengah. */
function semiShare(a: Img) {
  let s = 0, n = 0;
  for (let i = 3; i < a.data.length; i += 4) { const v = a.data[i]; if (v > 8) { n++; if (v < 235) s++; } }
  return n ? s / n : 0;
}
function flatten(a: Img, b: ArrayLike<number>) {
  for (let i = 0; i < a.data.length; i += 4) {
    const t = a.data[i + 3] / 255;
    for (let c = 0; c < 3; c++) a.data[i + c] = a.data[i + c] * t + b[c] * (1 - t);
    a.data[i + 3] = 255;
  }
}

function snapshot(x0: number, y0: number, x1: number, y1: number) {
  const c = cut!, W = base!.w, w = x1 - x0, h = y1 - y0;
  const a = new Uint8ClampedArray(w * h), col = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    const s = (y0 + y) * W + x0;
    a.set(c.alpha.subarray(s, s + w), y * w);
    col.set(c.fg.data.subarray(s * 4, (s + w) * 4), y * w * 4);
  }
  undo.push({ box: [x0, y0, w, h], a, c: col });
  let bytes = undo.reduce((n, u) => n + u.a.length * 5, 0);
  while (undo.length > 1 && (undo.length > 30 || bytes > 220e6)) bytes -= undo.shift()!.a.length * 5;
}
function ensureCut() {
  if (!cut) { const b = need().base; const fg: Img = { w: b.w, h: b.h, data: new Uint8ClampedArray(b.data) }; cut = { fg, alpha: new Uint8ClampedArray(b.w * b.h).fill(255) }; }
  return cut;
}

type H = { [K in Op]: (a: Ops[K]['args'], id: number) => Ops[K]['ret'] | Promise<Ops[K]['ret']> };
const handlers: H = {
  load({ bitmap, name: n }) {
    name = n;
    orig = fromBitmap(bitmap, 5000);
    vec = null; small = null;
    setBaseImg(orig);
    return info();
  },
  crop(r) {
    const o = need().orig;
    const x = clamp(Math.round(r.x * o.w), 0, o.w - 8), y = clamp(Math.round(r.y * o.h), 0, o.h - 8);
    orig = crop(o, x, y, clamp(Math.round(r.w * o.w), 8, o.w - x), clamp(Math.round(r.h * o.h), 8, o.h - y));
    setBaseImg(orig);
    return info();
  },
  async enhance(a, id) {
    const o = need().orig, t0 = performance.now(), inf = analyse(o);
    const reduce = a.reduce > 0 ? a.reduce : inf.softness;
    const opt: EnhanceOpt = { kind: a.kind === 'otomatis' ? inf.kind : a.kind, reduce, target: a.target, strength: a.strength };
    if (a.kind === 'otomatis' && opt.kind === 'ilustrasi') {
      // Model ilustrasi lima kali lebih berat; di gambar besar hasilnya hampir sama dengan model umum.
      const p = plan(o.w, o.h, opt)[0];
      if (p.w * p.h > (ort.engineName() === 'sistem' ? 130e3 : 45e3)) opt.kind = 'seimbang';
    }
    const dev = new Map<string, 'cpu' | 'gpu'>();
    const load = (n: number, t: number) => say(id, 'model', t ? n / t : 0);
    for (const p of plan(o.w, o.h, opt)) if (!dev.has(p.model)) { say(id, 'siap', 0); dev.set(p.model, await ort.pick(p.model, a.device, load)); }
    const r = await enhance(o, opt, async (m, x, w, h) => {
      await breathe();
      if (abort) throw new Stop();
      return ort.run(m, dev.get(m) ?? 'cpu', x, [1, 3, h, w], load);
    }, (f) => say(id, 'perjelas', f));
    setBaseImg(r);
    return { w: r.w, h: r.h, ms: performance.now() - t0, device: `${ort.engineName()}:${[...new Set(dev.values())].join('+')}` };
  },
  async redrawn({ bitmap, target }, id) {
    const o = fromBitmap(bitmap), al = hasAlpha(o);
    const load = (n: number, t: number) => say(id, 'model', t ? n / t : 0);
    const r = Math.max(o.w, o.h) > target * 0.8 ? o : await enhance(o, { kind: 'cepat', reduce: 1, target, strength: 1 }, (m, x, w, h) => ort.run(m, 'cpu', x, [1, 3, h, w], load), (f) => say(id, 'perjelas', f));
    setBaseImg(r);
    return { w: r.w, h: r.h, alpha: al };
  },
  reset() { setBaseImg(need().orig); },
  async cut(a, id) {
    const b = need().base, g = inspect(need().orig), photo = analyse(need().orig).kind === 'foto';
    const used = a.method === 'otomatis' ? (g.uniform > (photo ? 0.96 : 0.82) ? 'warna' : 'ai-cepat') : a.method;
    let c: Cut;
    say(id, 'potong', 0.1);
    await breathe();
    if (used === 'warna') c = cutByColour(b, a);
    else {
      const m = used === 'ai-teliti' ? 'bg-teliti' : 'bg-cepat';
      const x = used === 'ai-teliti' ? matteInput(b, [0.485, 0.456, 0.406], [0.229, 0.224, 0.225]) : matteInput(b, [0.5, 0.5, 0.5], [1, 1, 1]);
      say(id, 'potong', 0.2);
      const y = await ort.run(m, 'cpu', x, [1, 3, 1024, 1024], (n, t) => say(id, 'model', t ? n / t : 0));
      say(id, 'potong', 0.8);
      const o = new Float32Array(1024 * 1024);
      if (used === 'ai-teliti') { let lo = Infinity, hi = -Infinity; for (const v of y) { if (v < lo) lo = v; if (v > hi) hi = v; } const logit = lo < -0.01 || hi > 1.01; for (let i = 0; i < o.length; i++) o[i] = logit ? 1 / (1 + Math.exp(-y[i])) : y[i]; }
      else { let lo = Infinity, hi = -Infinity; for (let i = 0; i < o.length; i++) { if (y[i] < lo) lo = y[i]; if (y[i] > hi) hi = y[i]; } for (let i = 0; i < o.length; i++) o[i] = (y[i] - lo) / (hi - lo + 1e-6); }
      if (used === 'ai-teliti') await ort.release(m);
      c = cutByMatte(b, o);
    }
    cut = c; undo = []; version++;
    let n = 0;
    for (let i = 0; i < c.alpha.length; i += 4) if (c.alpha[i] > 20) n++;
    return { used, kept: n / (c.alpha.length / 4) };
  },
  uncut() { cut = null; undo = []; version++; },
  brush(s) {
    const b = need().base, c = ensureCut(), W = b.w, H = b.h;
    // Titik datang relatif terhadap gambar yang tampil (sesudah dipotong pas desain).
    const q = shownBox ?? { x: 0, y: 0, w: 1, h: 1 };
    const pts = s.pts.map(([x, y]) => [(q.x + x * q.w) * W, (q.y + y * q.h) * H]);
    const r = Math.max(1.5, s.r * q.w * W);
    const x0 = clamp(Math.floor(Math.min(...pts.map((p) => p[0])) - r - 2), 0, W), x1 = clamp(Math.ceil(Math.max(...pts.map((p) => p[0])) + r + 2), 0, W);
    const y0 = clamp(Math.floor(Math.min(...pts.map((p) => p[1])) - r - 2), 0, H), y1 = clamp(Math.ceil(Math.max(...pts.map((p) => p[1])) + r + 2), 0, H);
    if (x1 <= x0 || y1 <= y0) return;
    snapshot(x0, y0, x1, y1);
    const w = x1 - x0, m = new Float32Array(w * (y1 - y0));
    pts.forEach((p, i) => {
      const a = pts[Math.max(0, i - 1)], vx = p[0] - a[0], vy = p[1] - a[1], L = vx * vx + vy * vy;
      const lx0 = clamp(Math.floor(Math.min(a[0], p[0]) - r - 1), x0, x1), lx1 = clamp(Math.ceil(Math.max(a[0], p[0]) + r + 1), x0, x1);
      const ly0 = clamp(Math.floor(Math.min(a[1], p[1]) - r - 1), y0, y1), ly1 = clamp(Math.ceil(Math.max(a[1], p[1]) + r + 1), y0, y1);
      for (let y = ly0; y < ly1; y++) for (let x = lx0; x < lx1; x++) {
        const t = L ? clamp(((x - a[0]) * vx + (y - a[1]) * vy) / L, 0, 1) : 0;
        const d = r - Math.hypot(x - a[0] - vx * t, y - a[1] - vy * t) + 0.5;
        const k = (y - y0) * w + x - x0;
        if (d > m[k]) m[k] = Math.min(1, d);
      }
    });
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const v = m[(y - y0) * w + x - x0];
      if (v <= 0) continue;
      const i = y * W + x;
      if (s.restore) {
        if (c.alpha[i] < 255) for (let k = 0; k < 3; k++) c.fg.data[i * 4 + k] = b.data[i * 4 + k];
        c.alpha[i] = Math.max(c.alpha[i], v * 255);
      } else c.alpha[i] = Math.min(c.alpha[i], (1 - v) * 255);
    }
    version++;
  },
  wand({ x, y, tolerance, everywhere }) {
    const b = need().base, c = ensureCut(), q = shownBox ?? { x: 0, y: 0, w: 1, h: 1 };
    const px = clamp(Math.round((q.x + x * q.w) * b.w), 0, b.w - 1), py = clamp(Math.round((q.y + y * q.h) * b.h), 0, b.h - 1);
    const sel = wand(c.fg, c.alpha, px, py, tolerance, !everywhere);
    let x0 = b.w, y0 = b.h, x1 = 0, y1 = 0, n = 0;
    for (let i = 0; i < sel.length; i++) if (sel[i]) { const X = i % b.w, Y = (i / b.w) | 0; n++; if (X < x0) x0 = X; if (X >= x1) x1 = X + 1; if (Y < y0) y0 = Y; if (Y >= y1) y1 = Y + 1; }
    if (!n) return 0;
    x0 = Math.max(0, x0 - 2); y0 = Math.max(0, y0 - 2); x1 = Math.min(b.w, x1 + 2); y1 = Math.min(b.h, y1 + 2);
    snapshot(x0, y0, x1, y1);
    // Lebarkan satu-dua piksel supaya sisa tepi berwarna sama ikut hilang.
    const g = Math.max(1, Math.round(Math.max(b.w, b.h) / 1600));
    for (let Y = y0; Y < y1; Y++) for (let X = x0; X < x1; X++) {
      const i = Y * b.w + X;
      if (sel[i]) { c.alpha[i] = 0; continue; }
      let hit = 0;
      for (let k = 1; k <= g && !hit; k++) if ((X >= k && sel[i - k]) || (X + k < b.w && sel[i + k]) || (Y >= k && sel[i - k * b.w]) || (Y + k < b.h && sel[i + k * b.w])) hit = k;
      if (hit) c.alpha[i] = Math.min(c.alpha[i], hit < g ? 0 : 110);
    }
    version++;
    return n / sel.length;
  },
  undo() {
    const u = undo.pop();
    if (u && cut) {
      const [x, y, w, h] = u.box, W = base!.w;
      for (let r = 0; r < h; r++) { cut.alpha.set(u.a.subarray(r * w, (r + 1) * w), (y + r) * W + x); cut.fg.data.set(u.c.subarray(r * w * 4, (r + 1) * w * 4), ((y + r) * W + x) * 4); }
      version++;
    }
    return undo.length;
  },
  before({ max }) {
    // Gambar asli pada bingkai yang sama dengan hasil, supaya bisa dibandingkan.
    const o = need().orig, q = shownBox ?? { x: 0, y: 0, w: 1, h: 1 };
    const x = clamp(Math.round(q.x * o.w), 0, o.w - 1), y = clamp(Math.round(q.y * o.h), 0, o.h - 1);
    let a = crop(o, x, y, clamp(Math.round(q.w * o.w), 1, o.w - x), clamp(Math.round(q.h * o.h), 1, o.h - y));
    const s = Math.min(1, max / Math.max(a.w, a.h));
    if (s < 1) a = resize(a, a.w * s, a.h * s, true);
    return toBitmap(a);
  },
  async render({ out, max }, id) {
    const r = build(out, max, out.halftone ? id : -1);
    return { bitmap: await toBitmap(r.img), w: r.img.w, h: r.img.h, outW: r.outW, outH: r.outH, ink: r.ink, semi: r.semi };
  },
  async source({ max }) {
    const o = need().orig, s = Math.min(1, max / Math.max(o.w, o.h));
    return toPng(s < 1 ? resize(o, o.w * s, o.h * s) : o, 72);
  },
  async exportImage({ out, type }, id) {
    say(id, 'susun', 0.05);
    await breathe();
    const r = build(out, 0, id);
    const f = (p: number) => say(id, 'simpan', p);
    const blob = type === 'png' ? await toPng(r.img, out.dpi, f) : await toPdf(r.img, out.dpi, f);
    return { blob, w: r.img.w, h: r.img.h };
  },
  vector({ opt, out }, id) {
    const r = build({ ...out, halftone: null, page: false, crisp: false }, 2600);
    vec = vectorise(r.img, opt, (f) => say(id, 'vektor', f));
    return { svg: toSvg(vec), nodes: vec.nodes, colours: vec.layers.map((l) => ({ hex: l.hex, share: l.share })) };
  },
  async exportVector({ type, hidden, cm }) {
    if (!vec) throw new Error('KOSONG');
    const v: Vector = { ...vec, layers: vec.layers.filter((l) => !hidden.includes(l.hex)) };
    if (type === 'svg') return new Blob([toSvg(v, cm)], { type: 'image/svg+xml' });
    if (type === 'eps') return new Blob([toEps(v, cm)], { type: 'application/postscript' });
    const p = vectorPdfContent(v, cm);
    return vectorPdf(p.W, p.H, p.content);
  },
};

let queue: Promise<unknown> = Promise.resolve();
self.onmessage = (e: MessageEvent<{ id: number; op: Op | 'abort' | 'native'; args: never }>) => {
  const { id, op, args } = e.data;
  if (op === 'abort') { abort = true; return; }
  if (op === 'native') { ort.useNative(e.ports[0]); return; }
  queue = queue.then(async () => {
    abort = false;
    try {
      const r = await (handlers[op] as (a: never, id: number) => unknown)(args, id);
      const t: Transferable[] = [];
      if (r instanceof ImageBitmap) t.push(r);
      else if (r && typeof r === 'object' && 'bitmap' in r) t.push(r.bitmap as ImageBitmap);
      postMessage({ id, ok: true, result: r }, { transfer: t });
    } catch (x) {
      const m = x instanceof Error ? x.message : String(x);
      postMessage({ id, ok: false, error: /memory|allocation|Array buffer/i.test(m) ? 'MEMORI' : m });
    }
  });
};
