import type { Img } from './image.ts';

type Bytes = Uint8Array<ArrayBuffer>;
const enc = new TextEncoder();
let table: Uint32Array | null = null;
function crc(parts: Uint8Array[]) {
  if (!table) {
    table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; table[n] = c >>> 0; }
  }
  let c = 0xffffffff;
  for (const p of parts) for (let i = 0; i < p.length; i++) c = table[(c ^ p[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
const u32 = (n: number): Bytes => new Uint8Array([n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);

/** Padatkan baris piksel dengan saringan PNG, mengalir supaya gambar besar tidak menumpuk di memori. */
async function deflateRows(w: number, h: number, bpp: number, fill: (y: number, row: Uint8Array) => void, progress?: (f: number) => void): Promise<Bytes[]> {
  const cs = new CompressionStream('deflate');
  const wr = cs.writable.getWriter();
  const chunks: Bytes[] = [];
  const reading = (async () => {
    const rd = cs.readable.getReader();
    for (;;) { const { done, value } = await rd.read(); if (done) break; chunks.push(value as Bytes); }
  })();
  const n = w * bpp;
  let prev = new Uint8Array(n), cur = new Uint8Array(n);
  const BLK = Math.max(1, Math.floor(1 << 20) / (n + 1) | 0);
  for (let y0 = 0; y0 < h; y0 += BLK) {
    const rows = Math.min(BLK, h - y0), buf = new Uint8Array(rows * (n + 1));
    for (let r = 0; r < rows; r++) {
      fill(y0 + r, cur);
      const o = r * (n + 1);
      // Pilih antara "Sub" dan "Up", mana yang lebih kecil.
      let s1 = 0, s2 = 0;
      for (let i = 0; i < n; i += 5) {
        const a = (cur[i] - (i >= bpp ? cur[i - bpp] : 0)) & 255, b = (cur[i] - prev[i]) & 255;
        s1 += a < 128 ? a : 256 - a; s2 += b < 128 ? b : 256 - b;
      }
      if (s1 < s2) { buf[o] = 1; for (let i = 0; i < n; i++) buf[o + 1 + i] = cur[i] - (i >= bpp ? cur[i - bpp] : 0); }
      else { buf[o] = 2; for (let i = 0; i < n; i++) buf[o + 1 + i] = cur[i] - prev[i]; }
      const t = prev; prev = cur; cur = t;
    }
    await wr.write(buf);
    progress?.((y0 + rows) / h);
  }
  await wr.close();
  await reading;
  return chunks;
}

export async function toPng(a: Img, dpi: number, progress?: (f: number) => void): Promise<Blob> {
  const data = await deflateRows(a.w, a.h, 4, (y, row) => {
    row.set(a.data.subarray(y * a.w * 4, (y + 1) * a.w * 4));
    for (let i = 3; i < row.length; i += 4) if (!row[i]) row[i - 3] = row[i - 2] = row[i - 1] = 0;
  }, progress);
  const out: Bytes[] = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])];
  const chunk = (type: string, body: Bytes[]) => {
    const t = enc.encode(type) as Bytes;
    out.push(u32(body.reduce((s, b) => s + b.length, 0)), t, ...body, u32(crc([t, ...body])));
  };
  chunk('IHDR', [u32(a.w), u32(a.h), new Uint8Array([8, 6, 0, 0, 0])]);
  chunk('sRGB', [new Uint8Array([0])]);
  const ppm = Math.round(dpi / 0.0254);
  chunk('pHYs', [u32(ppm), u32(ppm), new Uint8Array([1])]);
  chunk('tEXt', [enc.encode('Software\0Tinta Tajam') as Bytes]);
  for (const c of data) chunk('IDAT', [c]);
  chunk('IEND', []);
  return new Blob(out, { type: 'image/png' });
}

class Pdf {
  parts: Bytes[] = [];
  at: number[] = [];
  len = 0;
  raw(b: Bytes | string) { const x = typeof b === 'string' ? (enc.encode(b) as Bytes) : b; this.parts.push(x); this.len += x.length; }
  obj(n: number, dict: string, stream?: Bytes[]) {
    this.at[n] = this.len;
    this.raw(`${n} 0 obj\n`);
    if (stream) { this.raw(`<<${dict}/Length ${stream.reduce((s, b) => s + b.length, 0)}>>\nstream\n`); stream.forEach((s) => this.raw(s)); this.raw('\nendstream'); }
    else this.raw(`<<${dict}>>`);
    this.raw('\nendobj\n');
  }
  done() {
    const x = this.len, n = this.at.length;
    this.raw(`xref\n0 ${n}\n0000000000 65535 f \n`);
    for (let i = 1; i < n; i++) this.raw(String(this.at[i]).padStart(10, '0') + ' 00000 n \n');
    this.raw(`trailer\n<</Size ${n}/Root 1 0 R/Info 9 0 R>>\nstartxref\n${x}\n%%EOF\n`);
    return new Blob(this.parts, { type: 'application/pdf' });
  }
}
function pdfHead(W: number, H: number, res: string) {
  const p = new Pdf();
  p.raw('%PDF-1.4\n'); p.raw(new Uint8Array([37, 226, 227, 207, 211, 10]));
  p.obj(1, '/Type/Catalog/Pages 2 0 R');
  p.obj(2, '/Type/Pages/Kids[3 0 R]/Count 1');
  p.obj(3, `/Type/Page/Parent 2 0 R/MediaBox[0 0 ${W.toFixed(3)} ${H.toFixed(3)}]/Resources<<${res}>>/Contents 4 0 R/Group<</S/Transparency/CS/DeviceRGB>>`);
  return p;
}

/** PDF satu halaman seukuran cetak, transparansi tetap ada. */
export async function toPdf(a: Img, dpi: number, progress?: (f: number) => void): Promise<Blob> {
  const W = (a.w / dpi) * 72, H = (a.h / dpi) * 72;
  const p = pdfHead(W, H, '/XObject<</I 5 0 R>>');
  p.obj(4, '', [enc.encode(`q ${W.toFixed(3)} 0 0 ${H.toFixed(3)} 0 0 cm /I Do Q`) as Bytes]);
  const rgb = await deflateRows(a.w, a.h, 3, (y, row) => {
    let i = y * a.w * 4;
    for (let x = 0; x < a.w; x++, i += 4) { const v = a.data[i + 3] ? 1 : 0; row[x * 3] = a.data[i] * v; row[x * 3 + 1] = a.data[i + 1] * v; row[x * 3 + 2] = a.data[i + 2] * v; }
  }, (f) => progress?.(f * 0.7));
  const mask = await deflateRows(a.w, a.h, 1, (y, row) => { let i = y * a.w * 4 + 3; for (let x = 0; x < a.w; x++, i += 4) row[x] = a.data[i]; }, (f) => progress?.(0.7 + f * 0.3));
  const dp = (c: number) => `/Filter/FlateDecode/DecodeParms<</Predictor 15/Colors ${c}/BitsPerComponent 8/Columns ${a.w}>>`;
  p.obj(5, `/Type/XObject/Subtype/Image/Width ${a.w}/Height ${a.h}/ColorSpace/DeviceRGB/BitsPerComponent 8/SMask 6 0 R${dp(3)}`, rgb);
  p.obj(6, `/Type/XObject/Subtype/Image/Width ${a.w}/Height ${a.h}/ColorSpace/DeviceGray/BitsPerComponent 8${dp(1)}`, mask);
  p.obj(7, ''); p.obj(8, '');
  p.obj(9, '/Producer(Tinta Tajam)');
  return p.done();
}

export async function vectorPdf(W: number, H: number, content: string): Promise<Blob> {
  const z = new Response(new Blob([content]).stream().pipeThrough(new CompressionStream('deflate')));
  const p = pdfHead(W, H, '');
  p.obj(4, '/Filter/FlateDecode', [new Uint8Array(await z.arrayBuffer())]);
  for (const n of [5, 6, 7, 8]) p.obj(n, '');
  p.obj(9, '/Producer(Tinta Tajam)');
  return p.done();
}
