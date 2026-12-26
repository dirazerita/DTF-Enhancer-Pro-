// Salin berkas WASM ONNX Runtime ke public/ort supaya aplikasi berjalan tanpa internet.
import { copyFileSync, mkdirSync } from 'node:fs';
const src = new URL('../node_modules/onnxruntime-web/dist/', import.meta.url), dst = new URL('../public/ort/', import.meta.url);
mkdirSync(dst, { recursive: true });
for (const f of ['ort-wasm-simd-threaded', 'ort-wasm-simd-threaded.asyncify']) for (const e of ['mjs', 'wasm']) copyFileSync(new URL(`${f}.${e}`, src), new URL(`${f}.${e}`, dst));
