import type { Op, Ops } from './protocol.ts';

type Wait = { ok: (v: never) => void; no: (e: Error) => void; on?: (stage: string, f: number) => void };
const waits = new Map<number, Wait>();
let next = 1;
let w: Worker;
function start() {
  w = new Worker(new URL('./engine.worker.ts', import.meta.url), { type: 'module' });
  w.onmessage = (e) => {
    const m = e.data, q = waits.get(m.id);
    if (!q) return;
    if ('progress' in m) return q.on?.(m.stage, m.progress);
    waits.delete(m.id);
    if (m.ok) q.ok(m.result as never);
    else q.no(new Error(m.error));
  };
  w.onerror = (e) => { for (const q of waits.values()) q.no(new Error(e.message || 'MESIN')); waits.clear(); };
}
start();
// Versi Windows mengirim saluran ke mesin hitung bawaan sistem.
window.addEventListener('message', (e) => { if (e.source === window && e.data === 'mesin' && e.ports[0]) w.postMessage({ id: 0, op: 'native' }, [e.ports[0]]); });
export function call<K extends Op>(op: K, args: Ops[K]['args'], on?: Wait['on'], transfer: Transferable[] = []): Promise<Ops[K]['ret']> {
  const id = next++;
  return new Promise((ok, no) => {
    waits.set(id, { ok: ok as never, no, on });
    w.postMessage({ id, op, args }, transfer);
  });
}
export const abort = () => w.postMessage({ id: 0, op: 'abort' });
