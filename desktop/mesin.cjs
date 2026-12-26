// Proses terpisah: menjalankan model dengan ONNX Runtime bawaan sistem operasi.
const path = require('node:path');
const os = require('node:os');
const dir = process.argv[2];
const NAMES = new Set(['sr-cepat', 'sr-umum', 'sr-ilustrasi', 'bg-cepat', 'bg-teliti']);
let ort = null;
try { ort = require('onnxruntime-node'); } catch (e) { console.error('ONNX Runtime tidak bisa dimuat:', e.message); }

const open = new Map();
function session(name, on) {
  const k = `${on}:${name}`;
  if (!open.has(k)) {
    // Setengah jumlah utas = jumlah inti fisik pada kebanyakan laptop.
    const cores = os.cpus().length, threads = cores <= 4 ? cores : Math.ceil(cores / 2);
    const p = ort.InferenceSession.create(path.join(dir, `${name}.onnx`), on === 'gpu'
      ? { executionProviders: ['dml'], enableMemPattern: false, executionMode: 'sequential' }
      : { executionProviders: ['cpu'], intraOpNumThreads: threads, graphOptimizationLevel: 'all' });
    p.catch(() => open.delete(k));
    open.set(k, p);
  }
  return open.get(k);
}
// Antrean terpisah: percobaan kartu grafis yang lambat tidak boleh menahan prosesor.
const chain = { cpu: Promise.resolve(), gpu: Promise.resolve() };
process.parentPort.on('message', (m) => {
  const port = m.ports[0];
  if (!port) return;
  port.on('message', ({ data: q }) => {
    if (q.release) { for (const on of ['cpu', 'gpu']) { const s = open.get(`${on}:${q.release}`); if (s) { open.delete(`${on}:${q.release}`); chain[on] = chain[on].then(async () => (await s).release()).catch(() => {}); } } return; }
    const line = q.on === 'gpu' ? 'gpu' : 'cpu';
    chain[line] = chain[line].then(async () => {
      try {
        if (!NAMES.has(q.name)) throw new Error('MODEL');
        if (q.on === 'gpu' && process.platform !== 'win32') throw new Error('GPU');
        const s = await session(q.name, q.on);
        const r = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', q.x, q.dims) }, [s.outputNames[0]]);
        port.postMessage({ id: q.id, data: new Float32Array(r[s.outputNames[0]].data) });
      } catch (e) { port.postMessage({ id: q.id, error: String(e.message ?? e) }); }
    });
  });
  port.start();
  if (ort) port.postMessage({ ready: true });
});
