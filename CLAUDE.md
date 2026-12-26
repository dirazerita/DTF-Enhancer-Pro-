# Catatan kerja

- Teks antarmuka berbahasa Indonesia dan Inggris, keduanya di `src/ui/i18n.ts`.
- Algoritma di `src/core/` tidak boleh menyentuh DOM supaya bisa diuji dengan `node --test`.
- Perubahan pada `enhance.ts` atau `background.ts`: lihat hasilnya dengan mata pada foto kaos hitam, putih, dan kuning; angka saja tidak cukup. Jangan menaikkan batas `LIMIT`, tulisan kecil akan rusak.
- Uji asap paket: `npm run build && npx electron . --uji keluar/uji` (tangkapan layar dan berkas simpan ada di folder itu).
- Nama aplikasi: Tinta Tajam (dipilih pemilik).
- Rilis GitHub hanya dibuat bila diminta pemilik: jalankan alur "Bangun" secara manual dengan masukan `tag`.
- Garis merek pemilik "Dibuat Oleh : Harindra Darmawan. Powered By Vibetool.Id" tampil di kaki aplikasi dan di Pengaturan, sama persis di kedua bahasa. Garis ini tidak ikut ke berkas yang disimpan pengguna.
- Hapus latar: `removeBackground` menggabungkan AI dengan warna latar. AI tidak boleh dipakai sendirian pada desain di latar yang bisa diikuti warnanya; `test/latar.test.mjs` menjaga hal ini dengan model asli. `dering` membuang lingkar penajaman dengan membandingkan gambar asal, `comb` membuka sela rambut, dan `merge` menjaga garis luar yang sewarna kain.
