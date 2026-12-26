// Uji asap untuk paket jadi: `"Tinta Tajam" --uji <folder>`. Memakai gambar contoh bawaan dan antarmuka yang sama dengan pengguna.
exports.run = (app, win, fs) => {
  const path = require('node:path');
  const dir = process.argv[process.argv.indexOf('--uji') + 1];
  fs.mkdirSync(dir, { recursive: true });
  const log = [], t0 = Date.now(), note = (k, v) => { log.push({ k, v, t: Date.now() - t0 }); console.log(k, v); };
  const js = (s) => win.webContents.executeJavaScript(s, true);
  const wait = async (cond, ms, what) => { const e = Date.now() + ms; for (;;) { if (await js(`!!(${cond})`)) return; if (Date.now() > e) throw new Error(`Terlalu lama: ${what}`); await new Promise((r) => setTimeout(r, 200)); } };
  const idle = async (ms, what) => { await new Promise((r) => setTimeout(r, 300)); await wait('!document.querySelector(".busy")', ms, what); await new Promise((r) => setTimeout(r, 1500)); };
  const press = (text) => js(`(()=>{const b=[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(text)});if(!b||b.disabled)throw new Error('tombol '+${JSON.stringify(text)});b.click()})()`);
  const shot = async (n) => { try { fs.writeFileSync(path.join(dir, `${n}.png`), (await win.webContents.capturePage()).toPNG()); } catch (e) { note('gambar layar gagal', String(e)); } };
  const saved = [];
  win.webContents.session.on('will-download', (_e, i) => { const f = path.join(dir, i.getFilename()); i.setSavePath(f); i.once('done', (_x, s) => saved.push([f, s])); });
  const got = async (n) => { const e = Date.now() + 90000; while (saved.length < n) { if (Date.now() > e) throw new Error('Berkas tidak tersimpan'); await new Promise((r) => setTimeout(r, 200)); } const [f, s] = saved[n - 1]; note('tersimpan', `${path.basename(f)} ${s} ${fs.statSync(f).size}`); if (s !== 'completed') throw new Error(s); };
  win.webContents.on('console-message', (e) => { if (e.level === 'error') note('konsol', e.message); });
  (async () => {
    let ok = false;
    try {
      await wait('document.querySelector(".drop")', 30000, 'halaman awal');
      note('gpu', await js('(async()=>{const a=await navigator.gpu?.requestAdapter().catch(()=>null);return a?`${a.info?.vendor} ${a.info?.architecture} ${a.info?.description}`:"tidak ada"})()'));
      const merek = await js('JSON.stringify([...document.querySelectorAll("footer .brand, dialog .brand")].map(e=>[e.textContent,e.querySelector("a").href]))');
      if (merek !== JSON.stringify(Array(2).fill(['Dibuat Oleh : Harindra Darmawan. Powered By Vibetool.Id', 'https://vibetool.id/']))) throw new Error('garis merek berubah: ' + merek);
      note('garis merek', 'ada');
      await press('Coba dengan contoh'); await wait('document.querySelector(".stage")', 30000, 'contoh'); await idle(60000, 'contoh');
      const t = Date.now();
      await press('Perjelas dan hapus latar'); await idle(420000, 'perjelas');
      note('perjelas dan hapus latar (ms)', Date.now() - t);
      const m = await js('document.querySelector(".app").dataset.mesin');
      note('mesin', m); await shot('1-hasil');
      if (!m?.startsWith('sistem')) throw new Error('mesin bawaan sistem tidak terpakai');
      await press('Halftone'); await js('document.querySelector(".panel .check input").click()'); await idle(60000, 'halftone'); await shot('2-halftone');
      await js('document.querySelector(".panel .check input").click()');
      await press('Vektor'); await press('Ubah ke vektor'); await idle(120000, 'vektor'); await shot('3-vektor');
      await press('Simpan SVG'); await got(1); await idle(30000, 'svg');
      await press('Cetak'); await idle(30000, 'cetak'); await shot('4-cetak');
      await js('[...document.querySelectorAll(".acts button")][0].click()'); await got(2); await idle(90000, 'png');
      await press('Simpan PDF'); await got(3);
      await press('Latar'); await press('AI objek'); await press('Hapus latar'); const t3 = Date.now(); await idle(120000, 'AI objek'); note('AI objek (ms)', Date.now() - t3); await shot('5-ai');
      const cara = await js('document.querySelector(".panel .status")?.textContent');
      note('cara hapus latar', cara);
      if (!/tulisan dan bagian kecil/.test(cara ?? '')) throw new Error('AI objek tidak dilengkapi warna latar');
      ok = !(await js('!!document.querySelector(".toast.bad")'));
    } catch (e) { note('GAGAL', String(e?.message ?? e)); await shot('gagal'); }
    note('lulus', ok);
    fs.writeFileSync(path.join(dir, 'laporan.json'), JSON.stringify(log, null, 1));
    app.exit(ok ? 0 : 1);
  })();
};
