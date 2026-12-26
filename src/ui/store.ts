import { batch, computed, effect, signal } from '@preact/signals';
import { NO_ADJUST, type Adjust } from '../core/adjust.ts';
import { HALFTONE, type Halftone } from '../core/halftone.ts';
import { hexToRgb } from '../core/image.ts';
import { DEFAULT_MODEL, redraw, type Provider } from '../cloud.ts';
import { abort, call } from '../engine.ts';
import type { Backing, CutMethod, Info, Kind, OutputArgs } from '../protocol.ts';
import { lang, num, t, type Key } from './i18n.ts';

export type Stage = 'perjelas' | 'latar' | 'rapikan' | 'halftone' | 'vektor' | 'cetak';
export type View = 'banding' | 'dampingan' | 'kaos' | 'hasil';
export type Tool = 'geser' | 'hapus' | 'pulih' | 'tongkat';

const keep = <T,>(k: string, d: T) => {
  let v = d;
  try { const s = localStorage.getItem(`tt.${k}`); if (s !== null) v = JSON.parse(s); } catch { /* pakai bawaan */ }
  const s = signal<T>(v);
  effect(() => { const x = s.value; try { localStorage.setItem(`tt.${k}`, JSON.stringify(x)); } catch { /* penyimpanan penuh */ } });
  return s;
};
effect(() => localStorage.setItem('tt.lang', lang.value));

export const small = matchMedia('(max-width: 860px)');
export const phone = small.matches || (navigator.maxTouchPoints > 1 && Math.min(screen.width, screen.height) < 600);

export const theme = keep<'light' | 'dark'>('theme', 'light');
export const accent = keep('accent', '#e5431c');
export const device = keep<'auto' | 'cpu' | 'gpu'>('device', 'auto');
export const info = signal<Info | null>(null);
export const stage = signal<Stage>('perjelas');
export const view = signal<View>('banding');
export const tool = signal<Tool>('geser');
export const mat = keep('mat', 'kotak');
/** Alas di halaman halftone: warna kaos, karena lubang titik memang memperlihatkan kain. */
export const matHt = keep('matHt', 'kaos');
export const shirt = keep('shirt', '#16181a');
export const cropping = signal(false);
export const showSettings = signal(false);

export const kind = signal<Kind>('otomatis');
/** 0 = ikuti hasil analisis */
export const reduce = signal(0);
export const strength = signal(100);
export const enhanced = signal<{ w: number; h: number; ms: number; device: string } | null>(null);

export const method = signal<CutMethod>('otomatis');
export const tolerance = signal(35);
export const holes = signal(false);
export const flatten = signal(false);
export const cutState = signal<{ used: string; kept: number } | null>(null);
export const undoN = signal(0);
export const brushSize = signal(24);
export const wandTol = signal(18);
export const everywhere = signal(false);

export const adj = signal<Adjust>({ ...NO_ADJUST });
export const htOn = signal(false);
export const ht = signal<Halftone>({ ...HALFTONE });

export const SIZES: Record<string, [number, number]> = { 'A3+': [32.9, 48.3], A3: [29.7, 42], A4: [21, 29.7], A5: [14.8, 21], A6: [10.5, 14.8], '10 × 10': [10, 10] };
export const sizeName = keep('size', 'A3+');
export const customSize = keep<[number, number]>('custom', [28, 40]);
export const box = computed<[number, number]>(() => SIZES[sizeName.value] ?? customSize.value);
export const dpi = keep('dpi', 300);
export const trim = keep('trim', true);
export const page = signal(false);
export const crisp = signal(false);
export const backing = signal<Backing>('transparan');
export const backColour = signal('#ffd400');

export const svg = signal<{ svg: string; nodes: number; colours: { hex: string; share: number }[] } | null>(null);
export const hidden = signal<string[]>([]);
export const vecOpt = signal({ colours: 0, detail: 55, smooth: 40 });

export const provider = keep<Provider>('provider', 'openai');
export const keys = keep<Record<Provider, string>>('keys', { openai: '', gemini: '' });
export const models = keep<Record<Provider, string>>('models', { ...DEFAULT_MODEL });
export const exactText = signal('');
export const redrawNote = signal('');

export interface Busy { stage: string; f: number; since: number; at: number; stop?: () => void }
export const busy = signal<Busy | null>(null);
export const toast = signal<{ text: string; bad?: boolean; n: number } | null>(null);
let tn = 0;
export const say = (text: string, bad = false) => { const n = ++tn; toast.value = { text, bad, n }; setTimeout(() => { if (toast.value?.n === n) toast.value = null; }, bad ? 9000 : 4500); };

export const after = signal<{ bmp: ImageBitmap; outW: number; outH: number; ink: number; semi: number } | null>(null);
export const before = signal<ImageBitmap | null>(null);
/** Naik setiap kali isi gambar kerja berubah. */
const rev = signal(0);

export function duration(ms: number) {
  const s = Math.max(1, Math.round(ms / 1000));
  return s < 90 ? t('sec', { n: s }) : t('min', { n: num(s / 60, 1) });
}
function explain(e: unknown) {
  const m = e instanceof Error ? e.message : String(e);
  if (m === 'BATAL') return say(t('stopped'));
  const map: Record<string, Key> = { MEMORI: 'e_mem', MODEL: 'e_model', KEY: 'e_key', QUOTA: 'e_quota', NET: 'e_net' };
  say(m === 'EMPTY' ? t('e_empty', { m: '' }) : map[m] ? t(map[m]) : t('e_any', { m }), true);
}
const step = (s: string, f: number) => {
  const b = busy.value, n = performance.now();
  busy.value = { stage: s, f, since: b && b.stage === s ? b.since : n, at: n, stop: b?.stop };
};
async function work<T>(first: string, fn: () => Promise<T>, stop?: () => void): Promise<T | undefined> {
  if (busy.value) return;
  const n = performance.now();
  busy.value = { stage: first, f: 0, since: n, at: n, stop };
  try { return await fn(); } catch (e) { explain(e); } finally { busy.value = null; }
}

/** Sisi terpanjang yang dibutuhkan ukuran cetak, dibatasi kemampuan perangkat. */
export function targetPx() {
  const i = info.value;
  if (!i) return 2400;
  const fit = Math.min(box.value[0] / i.w, box.value[1] / i.h) * (dpi.value / 2.54);
  return Math.min(phone ? 2000 : 3200, Math.max(1200, Math.max(i.w, i.h) * fit));
}

export function outArgs(): OutputArgs {
  const s = stage.value, final = s === 'cetak' || s === 'halftone';
  return {
    boxW: box.value[0], boxH: box.value[1], dpi: dpi.value,
    trim: trim.value && s !== 'latar' && s !== 'perjelas', page: page.value && s === 'cetak', crisp: crisp.value && s === 'cetak',
    backing: s === 'cetak' ? backing.value : 'transparan', backColour: backColour.value,
    adjust: s === 'perjelas' || s === 'latar' ? NO_ADJUST : adj.value,
    halftone: htOn.value && final ? { ...ht.value, shirt: hexToRgb(shirt.value) } : null,
  };
}
const exportArgs = (): OutputArgs => ({ ...outArgs(), trim: trim.value, page: page.value, crisp: crisp.value, backing: backing.value, adjust: adj.value, halftone: htOn.value ? { ...ht.value, shirt: hexToRgb(shirt.value) } : null });

// ---- Pratinjau: kasar dulu supaya slider terasa langsung, lalu halus. ----
let timer = 0, running = false, dirty = false, fineTimer = 0;
const FINE = phone ? 1700 : 2800, DRAFT = phone ? 700 : 1000;
async function draw(max: number) {
  if (!info.value) return;
  if (running) { dirty = true; return; }
  running = true;
  try {
    const r = await call('render', { out: outArgs(), max });
    const b = await call('before', { max: 1600 });
    batch(() => { after.value?.bmp.close(); before.value?.close(); after.value = { bmp: r.bitmap, outW: r.outW, outH: r.outH, ink: r.ink, semi: r.semi }; before.value = b; });
  } catch (e) { explain(e); }
  running = false;
  if (dirty) { dirty = false; void draw(DRAFT); }
}
export function refresh(now = false) {
  clearTimeout(timer); clearTimeout(fineTimer);
  // Titik halftone harus dilihat pada ukuran sebenarnya, jadi langsung halus.
  const dots = !!outArgs().halftone;
  if (!dots) timer = window.setTimeout(() => void draw(DRAFT), now ? 0 : 16);
  fineTimer = window.setTimeout(() => void draw(dots ? (phone ? 2000 : 3600) : FINE), dots ? 140 : 420);
}
effect(() => { rev.value; outArgs(); if (info.value) refresh(); });
const touch = () => rev.value++;

// ---- Tindakan ----
export async function open(file: Blob, name = 'desain') {
  let bmp: ImageBitmap;
  try { bmp = await toBitmap(file); } catch { say(t('e_file'), true); return; }
  await work('siap', async () => {
    const i = await call('load', { bitmap: bmp, name: name.replace(/\.[^.]+$/, '') }, step, [bmp]);
    batch(() => fresh(i));
  });
}
function fresh(i: Info) {
  info.value = i; enhanced.value = null; svg.value = null; hidden.value = []; undoN.value = 0; reduce.value = 0; kind.value = 'otomatis';
  cutState.value = i.alpha ? { used: 'alpha', kept: 1 } : null;
  adj.value = { ...NO_ADJUST }; htOn.value = false; tool.value = 'geser'; cropping.value = false; stage.value = 'perjelas';
  if (view.value === 'kaos') view.value = 'banding';
  touch();
}
async function toBitmap(f: Blob): Promise<ImageBitmap> {
  if (f.type === 'image/svg+xml' || (f as File).name?.toLowerCase().endsWith('.svg')) {
    const url = URL.createObjectURL(new Blob([await f.text()], { type: 'image/svg+xml' }));
    const im = new Image();
    im.src = url;
    await im.decode();
    const w = im.naturalWidth || 1000, h = im.naturalHeight || 1000, s = 2400 / Math.max(w, h);
    const c = new OffscreenCanvas(Math.round(w * s), Math.round(h * s));
    c.getContext('2d')!.drawImage(im, 0, 0, c.width, c.height);
    URL.revokeObjectURL(url);
    return c.transferToImageBitmap();
  }
  return createImageBitmap(f, { imageOrientation: 'from-image' });
}
export const crop = (r: { x: number; y: number; w: number; h: number }) => work('siap', async () => { const i = await call('crop', r); batch(() => fresh(i)); });

const doEnhance = async () => {
  const r = await call('enhance', { kind: kind.value, reduce: reduce.value, strength: strength.value / 100, target: targetPx(), device: device.value }, step);
  enhanced.value = r; svg.value = null; undoN.value = 0;
  cutState.value = info.value?.alpha ? { used: 'alpha', kept: 1 } : null;
  touch();
  return r;
};
const doCut = async () => {
  const r = await call('cut', { method: method.value, tolerance: tolerance.value, holes: holes.value, flatten: flatten.value, device: device.value }, step);
  cutState.value = r; svg.value = null; undoN.value = 0;
  touch();
};
export const runEnhance = () => work('siap', async () => { const r = await doEnhance(); say(t('done_enhance', { t: duration(r.ms) })); }, abort);
export const runCut = () => work('potong', doCut);
export const runAuto = () => work('siap', async () => {
  const t0 = performance.now();
  await doEnhance();
  if (!info.value?.alpha) await doCut();
  say(t('done_enhance', { t: duration(performance.now() - t0) }));
}, abort);
export const runReset = () => work('siap', async () => { await call('reset', {}); enhanced.value = null; svg.value = null; undoN.value = 0; cutState.value = info.value?.alpha ? { used: 'alpha', kept: 1 } : null; touch(); });
export const runUncut = () => work('siap', async () => { await call('uncut', {}); cutState.value = null; undoN.value = 0; svg.value = null; touch(); });

export async function stroke(pts: [number, number][], r: number, restore: boolean) {
  try { await call('brush', { pts, r, restore }); cutState.value ??= { used: 'tangan', kept: 1 }; undoN.value++; svg.value = null; touch(); } catch (e) { explain(e); }
}
export const wandAt = (x: number, y: number) => work('potong', async () => {
  if (await call('wand', { x, y, tolerance: wandTol.value, everywhere: everywhere.value })) { cutState.value ??= { used: 'tangan', kept: 1 }; undoN.value++; svg.value = null; touch(); }
});
export async function undo() { if (!undoN.value || busy.value) return; undoN.value = await call('undo', {}); svg.value = null; touch(); }

export const runVector = () => work('vektor', async () => { svg.value = await call('vector', { opt: vecOpt.value, out: { ...outArgs(), trim: trim.value, adjust: adj.value } }, step); hidden.value = []; });

export function runRedraw() {
  const p = provider.value, key = keys.value[p].trim();
  if (!key) { say(t('needKey'), true); return; }
  const ac = new AbortController();
  return work('kirim', async () => {
    const i = info.value!;
    const image = await call('source', { max: 1536 });
    const r = await redraw({ provider: p, key, model: models.value[p].trim() || DEFAULT_MODEL[p], text: exactText.value, note: redrawNote.value, image, w: i.w, h: i.h }, ac.signal);
    const d = await call('redrawn', { bitmap: r.bitmap, target: targetPx() }, step, [r.bitmap]);
    enhanced.value = { w: d.w, h: d.h, ms: 0, device: p };
    svg.value = null; undoN.value = 0;
    if (d.alpha) cutState.value = { used: 'alpha', kept: 1 }; else { await doCut(); }
    touch();
  }, () => ac.abort());
}

const stamp = () => { const d = new Date(), p = (n: number) => String(n).padStart(2, '0'); return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`; };
const safe = (s: string) => s.replace(/[\\/:*?"<>|]+/g, '-').slice(0, 60) || 'desain';
function save(b: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(b);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  say(t('saved', { f: name }));
}
export const runExport = (type: 'png' | 'pdf') => work('susun', async () => {
  const o = exportArgs(), r = await call('exportImage', { out: o, type }, step);
  const mode = htOn.value ? 'halftone' : o.backing;
  save(r.blob, `${safe(info.value!.name)}-${mode}-${(r.w / dpi.value * 2.54).toFixed(1)}x${(r.h / dpi.value * 2.54).toFixed(1)}cm-${dpi.value}dpi-${stamp()}.${type}`);
});
export const runExportVector = (type: 'svg' | 'pdf' | 'eps') => work('simpan', async () => {
  const a = after.value, cm = a ? (a.outW / dpi.value) * 2.54 : box.value[0];
  save(await call('exportVector', { type, hidden: hidden.value, cm }), `${safe(info.value!.name)}-vektor-${stamp()}.${type}`);
});
