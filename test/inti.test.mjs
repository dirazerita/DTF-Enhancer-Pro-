import assert from 'node:assert/strict';
import test from 'node:test';
import { adjust, NO_ADJUST } from '../src/core/adjust.ts';
import { cutByColour, inspect, wand } from '../src/core/background.ts';
import { toPdf, toPng } from '../src/core/encode.ts';
import { analyse, enhance, plan } from '../src/core/enhance.ts';
import { coverage, HALFTONE, halftone, inkNeeded } from '../src/core/halftone.ts';
import { alphaBox, newImg, resize } from '../src/core/image.ts';
import { polyArea, toEps, toSvg, vectorise } from '../src/core/vector.ts';
import { outSize, prompt, ratio } from '../src/cloud.ts';

const paint = (w, h, f) => { const a = newImg(w, h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) a.data.set(f(x, y), (y * w + x) * 4); return a; };
const disc = (w, h, r, inside, outside) => paint(w, h, (x, y) => { const d = r - Math.hypot(x - w / 2 + 0.5, y - h / 2 + 0.5), t = Math.max(0, Math.min(1, d + 0.5)); return [0, 1, 2].map((c) => inside[c] * t + outside[c] * (1 - t)).concat(255); });

test('ubah ukuran menjaga warna rata dan alpha', () => {
  const a = paint(50, 40, () => [200, 30, 60, 255]);
  for (const [w, h] of [[173, 131], [21, 17]]) { const b = resize(a, w, h); assert.equal(b.w, w); assert.deepEqual([...b.data.slice(400, 404)], [200, 30, 60, 255]); }
  const half = paint(40, 40, (x) => (x < 20 ? [255, 0, 0, 255] : [0, 0, 0, 0]));
  const b = resize(half, 160, 160);
  for (let i = 0; i < b.data.length; i += 4) if (b.data[i + 3] > 40) assert.ok(b.data[i] > 250, 'tepi transparan tidak menggelap');
});

test('hapus latar kain berlipat: desain utuh, latar habis, tepi tanpa halo', () => {
  const W = 300, H = 300;
  const a = disc(W, H, 80, [230, 60, 30], [0, 0, 0]);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4, t = Math.max(0, Math.min(1, 80 - Math.hypot(x - 149.5, y - 149.5) + 0.5)), L = 1 + 0.25 * Math.sin(x / 22 + y / 40);
    const s = [70 * L, 90 * L, 150 * L];
    for (let c = 0; c < 3; c++) a.data[i + c] = [230, 60, 30][c] * t + s[c] * (1 - t);
  }
  assert.ok(inspect(a).uniform > 0.9);
  const { fg, alpha } = cutByColour(a, { tolerance: 35, holes: false, flatten: false });
  let bad = 0, halo = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const d = Math.hypot(x - 149.5, y - 149.5), i = y * W + x;
    if (d < 77 && alpha[i] < 250) bad++;
    if (d > 83 && alpha[i] > 5) bad++;
    if (alpha[i] > 60 && fg.data[i * 4 + 2] > 80) halo++;
  }
  assert.equal(bad, 0);
  assert.ok(halo < 20, `halo ${halo}`);
});

test('lubang dalam hanya dibuang bila diminta', () => {
  const a = paint(200, 200, (x, y) => { const d = Math.hypot(x - 100, y - 100); return d < 70 && d > 30 ? [20, 60, 160, 255] : [255, 255, 255, 255]; });
  const at = (c) => c.alpha[100 * 200 + 100];
  assert.equal(at(cutByColour(a, { tolerance: 35, holes: false, flatten: false })), 255);
  assert.equal(at(cutByColour(a, { tolerance: 35, holes: true, flatten: false })), 0);
});

test('tongkat warna hanya memilih daerah yang terhubung', () => {
  const a = paint(60, 20, (x) => (x < 20 || x >= 40 ? [255, 0, 0, 255] : [0, 0, 255, 255]));
  const al = new Uint8ClampedArray(1200).fill(255), n = (s) => s.reduce((p, c) => p + c, 0);
  assert.equal(n(wand(a, al, 5, 5, 18, true)), 400);
  assert.equal(n(wand(a, al, 5, 5, 18, false)), 800);
});

test('geser tepi dan piksel setengah transparan', () => {
  const a = paint(100, 100, (x, y) => { const t = Math.max(0, Math.min(1, 30 - Math.hypot(x - 49.5, y - 49.5) + 0.5)); return [200, 100, 50, t * 255]; });
  const area = (i) => coverage(i) * 1e4, base = area(a);
  assert.ok(area(adjust(a, { ...NO_ADJUST, edge: -2 }, 1)) < base * 0.9);
  const g = adjust(a, { ...NO_ADJUST, edge: 2 }, 1);
  assert.ok(area(g) > base * 1.1);
  for (let i = 0; i < g.data.length; i += 4) if (g.data[i + 3] > 200) assert.ok(g.data[i] > 190, 'warna ikut melebar');
  const h = adjust(a, { ...NO_ADJUST, hard: true }, 1);
  for (let i = 3; i < h.data.length; i += 4) assert.ok(h.data[i] === 0 || h.data[i] === 255);
});

test('halftone: luas titik sama dengan nilai tinta', () => {
  for (const shape of ['bulat', 'elips', 'belah', 'kotak', 'garis', 'silang', 'acak']) for (const v of [0.25, 0.5, 0.75]) {
    const a = paint(400, 400, () => [Math.round(v * 255), 0, 0, 255]);
    const r = halftone(a, { ...HALFTONE, shape, shirt: [0, 0, 0], lo: 0, hi: 100, minDot: 0, lpi: 30 }, 300);
    assert.ok(Math.abs(coverage(r) - v) < 0.025, `${shape} ${v} ${coverage(r)}`);
    for (let i = 0; i < r.data.length; i += 4) if (r.data[i + 3]) { assert.equal(r.data[i + 3], 255); assert.ok(r.data[i] > 245, 'warna titik dicerahkan supaya rata-ratanya kembali ke warna asli'); }
  }
});
test('halftone: warna kaos menjadi lubang, warna penuh tetap padat', () => {
  const o = { ...HALFTONE, shirt: [255, 255, 255] };
  assert.equal(coverage(halftone(paint(50, 50, () => [255, 255, 255, 255]), o, 300)), 0);
  assert.equal(coverage(halftone(paint(50, 50, () => [0, 0, 0, 255]), o, 300)), 1);
  assert.ok(Math.abs(inkNeeded([128, 128, 128], 0, [0, 0, 0]) - 0.5) < 0.01);
});

test('vektor: lingkaran tetap lingkaran dan luasnya sama', () => {
  const a = disc(400, 400, 120, [220, 40, 40], [255, 255, 255]);
  const v = vectorise(a, { colours: 0, detail: 55, smooth: 40 }, () => {});
  assert.equal(v.layers.length, 2);
  const red = v.layers.find((l) => l.rgb[0] > 200 && l.rgb[1] < 80), p = red.paths[0];
  assert.ok(p.seg.length <= 24, `titik ${p.seg.length}`);
  const pts = [];
  let q = p.start;
  for (const s of p.seg) { for (let t = 0; t < 1; t += 0.05) { const m = 1 - t; pts.push([0, 1].map((k) => m ** 3 * q[k] + 3 * m * m * t * s.c1[k] + 3 * m * t * t * s.c2[k] + t ** 3 * s.p[k])); } q = s.p; }
  assert.ok(Math.abs(Math.abs(polyArea(pts)) / (Math.PI * 120 ** 2) - 1) < 0.01);
  for (const [x, y] of pts) assert.ok(Math.abs(Math.hypot(x - 200, y - 200) - 120) < 1.2);
  assert.match(toSvg(v, 10), /width="100mm"/);
  assert.match(toEps(v, 10), /^%!PS-Adobe-3\.0 EPSF-3\.0/);
});

test('PNG menyimpan 300 DPI, PDF seukuran cetak', async () => {
  const a = paint(300, 150, (x) => [x % 256, 90, 10, x < 150 ? 255 : 0]);
  const b = new Uint8Array(await (await toPng(a, 300)).arrayBuffer()), s = Buffer.from(b);
  assert.equal(s.readUInt32BE(16), 300);
  const p = s.indexOf('pHYs');
  assert.equal(s.readUInt32BE(p + 4), 11811);
  assert.equal(s[p + 12], 1);
  const pdf = Buffer.from(await (await toPdf(a, 300)).arrayBuffer()).toString('latin1');
  assert.match(pdf, /MediaBox\[0 0 72\.000 36\.000\]/);
  assert.match(pdf, /SMask 6 0 R/);
});

test('rencana perjelas: cukup besar untuk cetak, tidak berlebihan', () => {
  const p = plan(300, 300, { kind: 'ilustrasi', reduce: 1, target: 3200 });
  assert.equal(p.length, 2);
  assert.ok(p.at(-1).w * 4 >= 3100 && p.at(-1).w * 4 <= 3300);
  assert.equal(plan(2000, 2000, { kind: 'foto', reduce: 1, target: 3200 }).length, 1);
});
test('ubin digabung tanpa garis sambungan dan warna rata tidak bergeser', async () => {
  const a = paint(330, 210, (x, y) => [120 + x / 4, 80, 60 + y / 4, 255]);
  const near = async (_m, x, w, h) => { const o = new Float32Array(w * h * 48); for (let c = 0; c < 3; c++) for (let y = 0; y < h * 4; y++) for (let i = 0; i < w * 4; i++) o[c * w * h * 16 + y * w * 4 + i] = x[c * w * h + (y >> 2) * w + (i >> 2)] * 0.9; return o; };
  const r = await enhance(a, { kind: 'foto', reduce: 1, target: 1320, strength: 1 }, near, () => {});
  assert.equal(r.w, 1320);
  for (const [x, y] of [[100, 100], [599, 419], [601, 421], [1200, 800]]) { const i = (y * r.w + x) * 4; assert.ok(Math.abs(r.data[i] - (120 + x / 16)) < 5 && Math.abs(r.data[i + 1] - 80) < 4, `${x},${y}: ${r.data.slice(i, i + 3)}`); }
});
test('gambar tajam tidak dikecilkan, gambar buram dikenali', () => {
  const sharp = paint(500, 500, (x, y) => (((x / 25) | 0) + ((y / 25) | 0)) % 2 ? [255, 255, 255, 255] : [20, 20, 20, 255]);
  assert.equal(analyse(sharp).softness, 1);
  assert.ok(analyse(resize(resize(sharp, 125, 125), 500, 500, true)).softness >= 2);
  assert.equal(alphaBox(newImg(10, 10)), null);
});

test('permintaan gambar ulang mengikuti batas layanan', () => {
  for (const [w, h] of [[100, 100], [4000, 300], [300, 4000], [1079, 1515]]) {
    const [W, H] = outSize(w, h).split('x').map(Number);
    assert.ok(W % 16 === 0 && H % 16 === 0 && Math.max(W, H) <= 3840 && W * H >= 655360 && W * H <= 8294400 && W / H <= 3.05 && H / W <= 3.05, `${W}x${H}`);
  }
  assert.equal(ratio(1080, 1440), '3:4');
  assert.match(prompt({ text: 'KOPI, TEH', note: '' }, true), /"KOPI", "TEH"/);
});
