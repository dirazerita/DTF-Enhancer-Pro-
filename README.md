# Tinta Tajam

Studio penyiapan desain sablon DTF: memperjelas gambar buram, menghapus latar, membuat halftone, mengubah ke vektor, lalu menyimpan PNG atau PDF siap cetak 300 DPI. Berjalan di browser HP dan PC, dan sebagai aplikasi Windows. Gambar diolah di perangkat pemakai, tanpa server dan tanpa biaya per gambar.

"Tinta Tajam" adalah nama sementara. Ganti di `package.json`, `index.html`, `public/manifest.webmanifest`, `src/ui/app.tsx`, dan `src/core/encode.ts`.

## Mencoba

**Windows.** Buka tab [Actions](../../actions), pilih "Bangun" yang terbaru, unduh `TintaTajam-Windows`. Isinya pemasang (Setup) dan versi tanpa pasang (Portable). Windows menampilkan peringatan SmartScreen karena aplikasinya belum ditandatangani: pilih *More info*, lalu *Run anyway*.

**Web.** Unduh `TintaTajam-Web` dari tempat yang sama, lalu unggah isinya ke folder mana pun di hosting (misalnya `public_html/tinta` di Hostinger). Wajib HTTPS. Tidak butuh PHP atau database. Setelah dibuka sekali, aplikasi bisa dipakai tanpa internet dan dipasang ke layar utama HP.

**Dari kode.** Node 22:

```
npm ci
npm run dev        # versi web di http://localhost:5173
npm run desktop    # versi desktop
```

## Isi aplikasi

| Halaman | Fungsi |
|---|---|
| Perjelas | Cek DPI dan ukuran cetak maksimal, perbesar 4× sampai 16× dengan AI, pengenal tingkat keburaman, satu tombol "Perjelas dan hapus latar", gambar ulang lewat OpenAI atau Gemini dengan kunci sendiri |
| Latar | Otomatis, polos/kain (mengikuti lipatan kaos), AI cepat, AI teliti, lubang dalam, ratakan bayangan lipatan, kuas hapus/pulihkan, klik warna, urungkan |
| Rapikan | Geser tepi −3 sampai +3 px, haluskan, buang bintik, hilangkan piksel setengah transparan, terang, kontras, saturasi |
| Halftone | Lima jenis raster, tujuh bentuk titik, 15 sampai 65 LPI, sudut, warna kaos |
| Vektor | Jumlah warna, detail, kehalusan; simpan SVG, PDF, EPS |
| Cetak | A3+, A3, A4, A5, A6, 10 × 10 cm, ukuran sendiri; 150/300/600 DPI; potong pas desain; Mode Tegas; latar transparan, asli, hijau, hitam, putih, atau warna lain; PNG dan PDF |

Tampilan: geser sebelum/sesudah, berdampingan, hasil, dan di kaos. Bahasa Indonesia dan Inggris, terang dan gelap, enam warna aksen.

## Kecepatan

Diukur di komputer uji 4 inti tanpa kartu grafis, foto kaos 620 × 700 px menjadi 3.200 px, termasuk hapus latar: sekitar 13 detik di versi desktop, 16 detik di browser. Laptop lama akan lebih lama. Bila ada kartu grafis yang mendukung, aplikasi menguji satu ubin lebih dulu dan hanya memakainya bila hasilnya sama dan lebih cepat. "AI teliti" memakai model yang jauh lebih berat.

## Susunan kode

- `src/core/` algoritma murni tanpa ketergantungan: `enhance`, `background`, `adjust`, `halftone`, `vector`, `encode`
- `src/engine.worker.ts` penyimpan keadaan gambar, berjalan di Web Worker
- `src/ort.ts` pemilih mesin hitung (prosesor, WebGPU, atau ONNX Runtime bawaan sistem di versi desktop)
- `src/cloud.ts` gambar ulang lewat layanan luar; hanya berjalan setelah tombolnya ditekan
- `src/ui/` tampilan (Preact)
- `desktop/` pembungkus Electron; `mesin.cjs` menjalankan model di proses terpisah, `uji.cjs` uji asap paket
- `tools/` konversi model
- `test/` uji algoritma: `npm test`

## Lisensi

Daftar model dan pustaka beserta lisensinya ada di [LISENSI-PIHAK-KETIGA.md](LISENSI-PIHAK-KETIGA.md). Baca bagian "Yang perlu diketahui sebelum dijual". Repositori ini belum memuat lisensi untuk kodenya sendiri, jadi hak ciptanya tetap pada pemilik repositori.
