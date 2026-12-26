/** Menjalankan model ONNX di perangkat pengguna: prosesor (WASM) atau grafis (WebGPU). */
type Ort = typeof import('onnxruntime-web/wasm');
type Session = import('onnxruntime-web/wasm').InferenceSession;
export type Device = 'auto' | 'cpu' | 'gpu';

let base = './';
export const setBase = (b: string) => (base = b);
let cpu: Promise<Ort> | null = null, gpu: Promise<Ort> | null = null;

function setup(o: Ort, file: string) {
  o.env.wasm.wasmPaths = { mjs: new URL(`${base}ort/${file}.mjs`, self.location.origin).href, wasm: new URL(`${base}ort/${file}.wasm`, self.location.origin).href };
  const hw = navigator.hardwareConcurrency || 2;
  o.env.wasm.numThreads = self.crossOriginIsolated ? Math.max(1, Math.min(8, hw <= 4 ? hw - 1 || 1 : Math.ceil(hw / 2))) : 1;
  o.env.logLevel = 'error';
  return o;
}
const loadCpu = () => (cpu ??= import('onnxruntime-web/wasm').then((m) => setup(m as unknown as Ort, 'ort-wasm-simd-threaded')));
const loadGpu = () => (gpu ??= import('onnxruntime-web/webgpu').then((m) => setup(m as unknown as Ort, 'ort-wasm-simd-threaded.asyncify')));

/** Versi Windows: hitungan dijalankan di luar peramban, sekitar tiga kali lebih cepat daripada WASM. */
let native: MessagePort | null = null, nid = 0;
const waits = new Map<number, { ok: (d: Float32Array) => void; no: (e: Error) => void }>();
export function useNative(port: MessagePort) {
  port.onmessage = (e: MessageEvent<{ id: number; data?: Float32Array; error?: string; ready?: boolean }>) => {
    if (e.data.ready) { native = port; return; }
    const w = waits.get(e.data.id);
    waits.delete(e.data.id);
    if (e.data.data) w?.ok(e.data.data); else w?.no(new Error(e.data.error ?? 'NATIVE'));
  };
  port.start();
}
const askNative = (name: string, on: 'cpu' | 'gpu', x: Float32Array, dims: number[]) => new Promise<Float32Array>((ok, no) => {
  const id = ++nid;
  waits.set(id, { ok, no });
  native!.postMessage({ id, name, on, x, dims });
});

const files = new Map<string, Promise<ArrayBuffer>>();
export type OnLoad = (loaded: number, total: number) => void;
function fetchModel(name: string, on: OnLoad) {
  let f = files.get(name);
  if (!f) {
    f = (async () => {
      const r = await fetch(new URL(`${base}models/${name}.onnx`, self.location.origin));
      if (!r.ok || !r.body) throw new Error('MODEL');
      const total = Number(r.headers.get('content-length')) || 0, rd = r.body.getReader();
      const parts: Uint8Array[] = [];
      let n = 0;
      for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); n += value.length; on(n, total); }
      const b = new Uint8Array(n);
      let o = 0;
      for (const p of parts) { b.set(p, o); o += p.length; }
      return b.buffer;
    })();
    f.catch(() => files.delete(name));
    files.set(name, f);
  }
  return f;
}

const sessions = new Map<string, Promise<{ o: Ort; s: Session }>>();
function open(name: string, on: 'cpu' | 'gpu', load: OnLoad) {
  const key = `${on}:${name}`;
  let s = sessions.get(key);
  if (!s) {
    s = (async () => {
      const o = await (on === 'gpu' ? loadGpu() : loadCpu());
      const bytes = await fetchModel(name, load);
      return { o, s: await o.InferenceSession.create(new Uint8Array(bytes.slice(0)), { executionProviders: [on === 'gpu' ? 'webgpu' : 'wasm'], graphOptimizationLevel: 'all' }) };
    })();
    s.catch(() => sessions.delete(key));
    sessions.set(key, s);
  }
  return s;
}
/** Model latar memakan memori besar; lepas setelah dipakai. */
export async function release(name: string) {
  native?.postMessage({ release: name });
  for (const d of ['cpu', 'gpu'] as const) {
    const s = sessions.get(`${d}:${name}`);
    if (s) { sessions.delete(`${d}:${name}`); await (await s).s.release(); }
  }
  files.delete(name);
}

async function exec(name: string, on: 'cpu' | 'gpu', x: Float32Array, dims: number[], load: OnLoad) {
  if (native) return askNative(name, on, x, dims);
  const { o, s } = await open(name, on, load);
  const t = new o.Tensor('float32', x, dims);
  const r = await s.run({ [s.inputNames[0]]: t }, [s.outputNames[0]]);
  const out = r[s.outputNames[0]];
  const data = (await out.getData()) as Float32Array;
  out.dispose?.();
  return data;
}

let gpuOk: Promise<boolean> | null = null;
function hasGpu() {
  if (native) return Promise.resolve(true);
  return (gpuOk ??= (async () => {
    const g = (navigator as unknown as { gpu?: { requestAdapter(o?: object): Promise<{ info?: { isFallbackAdapter?: boolean; architecture?: string; description?: string }; isFallbackAdapter?: boolean } | null> } }).gpu;
    if (!g) return false;
    const a = await g.requestAdapter({ powerPreference: 'high-performance' }).catch(() => null);
    return !!a && !a.isFallbackAdapter && !a.info?.isFallbackAdapter && !/swiftshader|llvmpipe|basic render/i.test(`${a.info?.architecture} ${a.info?.description}`);
  })());
}

/** Pilihan perangkat per model. "auto" menguji satu ubin di keduanya: hasil harus sama dan yang tercepat dipakai. */
const chosen = new Map<string, 'cpu' | 'gpu'>();
export async function pick(name: string, want: Device, load: OnLoad): Promise<'cpu' | 'gpu'> {
  if (want === 'cpu') return 'cpu';
  const key = `${want}:${name}`, c = chosen.get(key);
  if (c) return c;
  let d: 'cpu' | 'gpu' = 'cpu';
  if (want === 'gpu' || (await hasGpu())) {
    try {
      const n = 180, x = new Float32Array(3 * n * n);
      for (let i = 0; i < x.length; i++) x[i] = 0.5 + 0.4 * Math.sin((i % n) * 0.21) * Math.cos((((i / n) | 0) % n) * 0.13);
      const time = async (on: 'cpu' | 'gpu') => {
        await exec(name, on, x, [1, 3, n, n], load);
        const t = performance.now(), r = await exec(name, on, x, [1, 3, n, n], load);
        return { ms: performance.now() - t, r };
      };
      const p = await time('cpu');
      // Kartu grafis yang butuh waktu jauh lebih lama tidak ditunggu.
      const g = await Promise.race([time('gpu'), new Promise<never>((_, no) => setTimeout(() => no(new Error('LAMBAT')), 9000 + p.ms * 4))]);
      let e = 0;
      for (let i = 0; i < g.r.length; i += 7) e += Math.abs(g.r[i] - p.r[i]);
      const same = e / (g.r.length / 7) < 0.01;
      d = same && (want === 'gpu' || g.ms < p.ms * 0.9) ? 'gpu' : 'cpu';
    } catch { d = 'cpu'; }
  }
  chosen.set(key, d);
  return d;
}

export async function run(name: string, on: 'cpu' | 'gpu', x: Float32Array, dims: number[], load: OnLoad): Promise<Float32Array> {
  if (on === 'gpu') {
    try { return await exec(name, 'gpu', x, dims, load); }
    catch { for (const k of chosen.keys()) if (k.endsWith(`:${name}`)) chosen.set(k, 'cpu'); }
  }
  return exec(name, 'cpu', x, dims, load);
}

export const engineName = () => (native ? 'sistem' : 'wasm');
