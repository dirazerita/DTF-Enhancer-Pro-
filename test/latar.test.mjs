// Hapus latar tidak boleh membuang bagian desain. Memakai model yang sama dengan aplikasi.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { inflateSync } from 'node:zlib';
import * as ort from 'onnxruntime-node';
import { cutByColour, matteInput, matteOutput, removeBackground } from '../src/core/background.ts';
import { blurF, newImg, resize } from '../src/core/image.ts';

function png(f) {
  const b = readFileSync(new URL(f, import.meta.url)), idat = [];
  let w = 0, h = 0;
  for (let p = 8; p < b.length;) { const n = b.readUInt32BE(p), t = b.toString('latin1', p + 4, p + 8), d = b.subarray(p + 8, p + 8 + n); if (t === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); assert.deepEqual([d[8], d[9], d[12]], [8, 2, 0]); } if (t === 'IDAT') idat.push(d); p += 12 + n; }
  const r = inflateSync(Buffer.concat(idat)), s = w * 3, o = newImg(w, h), prev = new Uint8Array(s), cur = new Uint8Array(s);
  for (let y = 0; y < h; y++) {
    const q = y * (s + 1), f = r[q];
    for (let x = 0; x < s; x++) {
      const a = x > 2 ? cur[x - 3] : 0, u = prev[x], c = x > 2 ? prev[x - 3] : 0, e = a + u - c, pa = Math.abs(e - a), pb = Math.abs(e - u), pc = Math.abs(e - c);
      cur[x] = r[q + 1 + x] + (f === 1 ? a : f === 2 ? u : f === 3 ? (a + u) >> 1 : f === 4 ? (pa <= pb && pa <= pc ? a : pb <= pc ? u : c) : 0);
    }
    for (let x = 0; x < w; x++) o.data.set([cur[x * 3], cur[x * 3 + 1], cur[x * 3 + 2], 255], (y * w + x) * 4);
    prev.set(cur);
  }
  return o;
}
let sess;
const matte = (img) => async () => {
  sess ??= await ort.InferenceSession.create(new URL('../public/models/bg-cepat.onnx', import.meta.url).pathname.replace(/^\/(\w:)/, '$1'));
  const x = new ort.Tensor('float32', matteInput(img, [0.5, 0.5, 0.5], [1, 1, 1]), [1, 3, 1024, 1024]);
  return matteOutput((await sess.run({ [sess.inputNames[0]]: x }))[sess.outputNames[0]].data);
};
const O = { tolerance: 35, holes: false, flatten: false };
const share = (ids, f) => ids.filter(f).length / ids.length;

test('contoh OMBAK SELATAN: tulisan, sudut matahari, dan pita utuh di semua cara', async () => {
  const src = png('contoh.png'), img = resize(src, src.w * 2, src.h * 2), { w, h, data: d } = img;
  const text = [], ray = [], ribbon = [], shirt = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2], sx = x / 2, sy = y / 2, R = Math.hypot(sx - 310, sy - 285);
    if (sy > 582 && sy < 618 && r > 175 && g > 120) text.push(i);
    if (R > 183 && R < 200 && sy < 470 && r > 200 && g > 120 && b < 90) ray.push(i);
    if (sy > 484 && sy < 548 && sx > 105 && sx < 515) ribbon.push(i);
    if (sy > 645 || (R > 225 && sy < 460)) shirt.push(i);
  }
  assert.ok(text.length > 4000 && ray.length > 4000);
  for (const method of ['ai', 'otomatis', 'warna']) {
    const { cut } = await removeBackground(img, src, method, O, matte(img)), on = (i) => cut.alpha[i] > 200;
    assert.ok(share(text, on) > 0.99, `${method}: tulisan ${share(text, on)}`);
    assert.ok(share(ray, on) > 0.99, `${method}: sudut matahari ${share(ray, on)}`);
    assert.ok(share(ribbon, on) > 0.999, `${method}: pita ${share(ribbon, on)}`);
    assert.ok(share(shirt, (i) => cut.alpha[i] > 20) < 0.001, `${method}: sisa kaos ${share(shirt, (i) => cut.alpha[i] > 20)}`);
  }
});

// Desain buatan: bulatan besar, baris tulisan tipis yang terpisah, dan bintang kecil, di atas kain berlipat.
function shirt(cloth, main, ink, scene) {
  const w = 700, h = 800, a = newImg(w, h), part = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, L = 1 + 0.16 * Math.sin(x / 34 + y / 60) + 0.07 * Math.sin(x / 13 - y / 90);
    let c = cloth, k = 0;
    if (Math.hypot(x - 350, y - 300) < 150) { c = main; k = 1; }
    const col = (x - 150) % 14;
    if (y > 560 && y < 584 && x > 150 && x < 550 && (col < 4 || (y < 565 && col < 11))) { c = ink; k = 2; }
    if (Math.hypot(x - 130, y - 180) < 9 || Math.hypot(x - 590, y - 420) < 8) { c = ink; k = 3; }
    const out = scene && (x < 45 || x > 655 || y < 30);
    if (out) { c = (x + y) % 90 < 45 ? [150, 95, 50] : [205, 160, 110]; k = 0; }
    for (let q = 0; q < 3; q++) a.data[i * 4 + q] = c[q] * (out ? 1 : L);
    a.data[i * 4 + 3] = 255; part[i] = out ? 9 : k;
  }
  for (let q = 0; q < 3; q++) { const f = blurF(Float32Array.from({ length: w * h }, (_, i) => a.data[i * 4 + q]), w, h, 0.9); for (let i = 0; i < f.length; i++) a.data[i * 4 + q] = f[i]; }
  return { a, part };
}
// Meniru model yang hanya menemukan bulatan besar, seperti yang terjadi pada gambar pengguna.
const onlyDisc = async () => Float32Array.from({ length: 1 << 20 }, (_, i) => (Math.hypot(((i % 1024) / 1024) * 700 - 350, ((i >> 10) / 1024) * 800 - 300) < 149 ? 1 : 0));

for (const [name, cloth, main, ink] of [['hitam', [34, 35, 38], [240, 170, 40], [235, 235, 230]], ['putih', [225, 227, 230], [30, 110, 160], [40, 40, 44]], ['merah', [165, 28, 32], [245, 200, 70], [250, 205, 90]], ['kuning', [235, 190, 30], [40, 40, 44], [150, 25, 25]]])
  for (const scene of [false, true]) test(`kaos ${name}${scene ? ' di atas meja' : ''}: tulisan tipis dan hiasan terpisah tidak ikut terhapus`, async () => {
    const { a, part } = shirt(cloth, main, ink, scene);
    const { cut, used } = await removeBackground(a, a, 'ai', O, onlyDisc);
    assert.equal(used, scene ? 'kain' : 'gabungan');
    for (const [k, what, min] of [[1, 'bulatan', 0.985], [2, 'tulisan', 0.93], [3, 'hiasan', 0.93]]) {
      const ids = []; part.forEach((v, i) => { if (v === k) ids.push(i); });
      const s = share(ids, (i) => cut.alpha[i] > 100);
      assert.ok(s > min, `${what} tersisa ${s}`);
    }
    let far = 0, left = 0;
    for (let i = 0; i < part.length; i++) { const y = (i / 700) | 0; if (part[i] === 9 || (part[i] === 0 && (y > 620 || (y > 480 && y < 540)))) { far++; if (cut.alpha[i] > 30) left++; } }
    assert.ok(left / far < 0.002, `sisa kain ${left / far}`);
  });

test('foto satu benda memakai tepi AI apa adanya; bagian sewarna latar tidak berlubang', async () => {
  // Benda bergradasi, setengahnya nyaris sewarna latar, dengan bayangan lembut.
  const w = 600, h = 600, a = newImg(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const R = Math.hypot(x - 300, y - 300), i = (y * w + x) * 4, sh = 1 - 0.3 * Math.max(0, 1 - Math.hypot(x - 320, y - 330) / 210);
    const n = Math.sin(x * 0.9) * Math.cos(y * 0.7) * 14, c = R < 160 ? [90 + (x - 140) * 0.45 + n, 70 + (x - 140) * 0.5 + n, 60 + (y - 140) * 0.5 + n] : [214 * sh, 216 * sh, 219 * sh];
    a.data.set([...c, 255], i);
  }
  const m = async () => Float32Array.from({ length: 1 << 20 }, (_, i) => (Math.hypot(((i % 1024) / 1024) * 600 - 300, ((i >> 10) / 1024) * 600 - 300) < 160 ? 1 : 0));
  const { cut } = await removeBackground(a, a, 'ai', O, m);
  let hole = 0, extra = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const R = Math.hypot(x - 300, y - 300), v = cut.alpha[y * w + x]; if (R < 154 && v < 240) hole++; if (R > 168 && v > 30) extra++; }
  assert.equal(hole, 0);
  assert.ok(extra < 200, `bayangan tersisa ${extra}`);
});

test('lubang huruf terbuka sendiri, pupil mata tokoh tetap tercetak', () => {
  // Kiri: huruf O satu warna. Kanan: kepala besar dengan mata putih berpupil hitam. Kaos hitam.
  const w = 900, h = 500, a = newImg(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = Math.hypot(x - 120, y - 250), k = Math.hypot(x - 580, y - 250), e = Math.hypot(x - 580, y - 220);
    const c = o < 34 && o > 16 ? [240, 180, 40] : k < 190 ? (e < 18 ? [30, 31, 34] : e < 45 ? [245, 245, 245] : [220, 110, 40]) : [30, 31, 34];
    a.data.set([...c, 255], (y * w + x) * 4);
  }
  const { alpha } = cutByColour(a, O);
  assert.equal(alpha[250 * w + 120], 0);
  assert.equal(alpha[250 * w + 145], 255);
  assert.equal(alpha[220 * w + 580], 255);
});

test('pengaburan tidak mengubah terang gambar, berapa pun lebarnya', () => {
  for (const s of [0.8, 2, 2.6, 4, 9]) { const b = blurF(new Float32Array(120 * 90).fill(100), 120, 90, s); for (const v of b) assert.ok(Math.abs(v - 100) < 0.01, `sigma ${s}: ${v}`); }
});

test('lubang dalam yang diminta tidak ditutup lagi oleh AI', async () => {
  const w = 300, a = newImg(w, w);
  for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) { const R = Math.hypot(x - 150, y - 150); a.data.set(R < 100 && R > 50 ? [20, 60, 160, 255] : [250, 250, 250, 255], (y * w + x) * 4); }
  const m = async () => Float32Array.from({ length: 1 << 20 }, (_, i) => (Math.hypot(((i % 1024) / 1024) * 300 - 150, ((i >> 10) / 1024) * 300 - 150) < 100 ? 1 : 0));
  const at = async (holes) => (await removeBackground(a, a, 'ai', { ...O, holes }, m)).cut.alpha[150 * w + 150];
  assert.equal(await at(true), 0);
  assert.equal(await at(false), 255);
  assert.equal(cutByColour(a, { ...O, holes: true }).alpha[150 * w + 150], 0);
});

const paint = (w, h, f) => { const a = newImg(w, h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) a.data.set([...f(x, y), 255], (y * w + x) * 4); return a; };
const always = (f) => async () => Float32Array.from({ length: 1 << 20 }, (_, i) => (f((i % 1024) / 1024, (i >> 10) / 1024) ? 1 : 0));

test('lingkar gelap hasil penajaman tidak ikut tercetak, garis luar yang memang ada tetap utuh', () => {
  const cloth = [185, 28, 32], ink = [245, 190, 60], bar = (x, y) => y > 60 && y < 140 && x > 40 && x < 260 && (x - 40) % 44 < 22;
  const src = paint(300, 200, (x, y) => (bar(x, y) ? ink : cloth)), img = resize(src, 900, 600);
  // Lingkar tiruan: kain di sekitar tinta digelapkan, seperti yang dilakukan model penajam.
  const near = blurF(Float32Array.from({ length: 900 * 600 }, (_, i) => (bar(Math.floor((i % 900) / 3), Math.floor(i / 900 / 3)) ? 1 : 0)), 900, 600, 5);
  const halo = [], core = [];
  for (let i = 0; i < 540000; i++) {
    const x = i % 900, y = (i / 900) | 0, on = bar(Math.floor(x / 3), Math.floor(y / 3));
    if (!on && near[i] > 0.08 && near[i] < 0.4) { for (let c = 0; c < 3; c++) img.data[i * 4 + c] = [80, 2, 24][c]; halo.push(i); }
    if (on && near[i] > 0.75) core.push(i);
  }
  const cut = cutByColour(img, O, undefined, src);
  assert.ok(share(halo, (i) => cut.alpha[i] > 60) < 0.03, `lingkar ${share(halo, (i) => cut.alpha[i] > 60)}`);
  assert.ok(share(core, (i) => cut.alpha[i] > 250) > 0.995, 'isi huruf harus pekat');
  // Garis gelap yang sama, tetapi sudah ada di gambar asal: itu bagian desain.
  const real = resize(img, 300, 200, true), kept = cutByColour(img, O, undefined, real);
  assert.ok(share(halo, (i) => kept.alpha[i] > 200) > 0.9, `garis ${share(halo, (i) => kept.alpha[i] > 200)}`);
});

test('desain yang nyaris sewarna kain tidak habis di mode Otomatis', async () => {
  const on = (x, y) => y > 220 && y < 330 && x > 120 && x < 580 && x % 60 < 26;
  const img = paint(700, 800, (x, y) => (on(x, y) ? [52, 53, 60] : [32, 33, 39])), id = [];
  for (let i = 0; i < 560000; i++) if (on(i % 700, (i / 700) | 0)) id.push(i);
  const { cut } = await removeBackground(img, img, 'otomatis', O, always((x, y) => on(Math.floor(x * 700), Math.floor(y * 800))));
  assert.ok(share(id, (i) => cut.alpha[i] > 180) > 0.9, `tersisa ${share(id, (i) => cut.alpha[i] > 180)}`);
});

test('garis hitam di antara bidang warna tetap ada di kaos hitam, sela rambut di latar polos terbuka', async () => {
  const cols = [[230, 80, 50], [250, 190, 60], [60, 150, 120]], disc = (x, y) => Math.hypot(x - 350, y - 400) < 240;
  const art = paint(700, 800, (x, y) => (disc(x, y) && x % 48 > 6 && y % 48 > 6 ? cols[((x / 48) | 0) % 3] : [24, 24, 28])), line = [];
  for (let i = 0; i < 560000; i++) { const x = i % 700, y = (i / 700) | 0; if (Math.hypot(x - 350, y - 400) < 200 && (x % 48 < 4 || y % 48 < 4)) line.push(i); }
  const a = (await removeBackground(art, art, 'ai', O, always((x, y) => disc(x * 700, y * 800)))).cut;
  assert.ok(share(line, (i) => a.alpha[i] > 200) > 0.95, `garis ${share(line, (i) => a.alpha[i] > 200)}`);

  // Kepala dengan helai tipis ke segala arah; model menganggap seluruh gumpalannya objek.
  const hair = (x, y) => { const r = Math.hypot(x - 350, y - 400), t = Math.atan2(y - 400, x - 350); return r < 120 || (r < 270 && Math.abs(Math.sin(t * 75 + r / 40)) * (r / 75) < 1.4); };
  const pic = paint(700, 800, (x, y) => (hair(x, y) ? [48, 32, 26] : [206, 209, 213])), gap = [], head = [];
  for (let i = 0; i < 560000; i++) {
    const x = i % 700, y = (i / 700) | 0, r = Math.hypot(x - 350, y - 400);
    if (r < 110) head.push(i);
    if (r > 150 && r < 250 && !hair(x, y) && !hair(x + 1, y) && !hair(x - 1, y) && !hair(x, y + 1) && !hair(x, y - 1)) gap.push(i);
  }
  const b = (await removeBackground(pic, pic, 'ai', O, always((x, y) => Math.hypot(x * 700 - 350, y * 800 - 400) < 262))).cut;
  assert.ok(share(gap, (i) => b.alpha[i] < 60) > 0.85, `sela ${share(gap, (i) => b.alpha[i] < 60)}`);
  assert.ok(share(head, (i) => b.alpha[i] > 250) > 0.999, 'kepala harus utuh');
});
