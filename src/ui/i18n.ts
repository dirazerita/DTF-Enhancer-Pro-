import { signal } from '@preact/signals';

const id = {
  tagline: 'Studio siap cetak DTF',
  // tahap
  s_perjelas: 'Perjelas', s_latar: 'Latar', s_rapikan: 'Rapikan', s_halftone: 'Halftone', s_vektor: 'Vektor', s_cetak: 'Cetak',
  // masuk
  dropTitle: 'Taruh desain di sini', dropText: 'Pilih berkas, seret ke jendela ini, atau tekan Ctrl+V.', choose: 'Pilih gambar', sample: 'Coba dengan contoh',
  dropFormats: 'PNG, JPG, WebP, GIF, BMP, atau SVG. Gambar diolah di perangkat ini dan tidak diunggah.',
  replace: 'Ganti gambar', cropBtn: 'Potong foto', cropHelp: 'Seret kotak di sekitar desain, lalu tekan Potong.', cropDo: 'Potong', cancel: 'Batal',
  // analisis
  size: 'Ukuran asli', maxPrint: 'Cetak tajam sampai', atSize: 'Di ukuran {s}', dpiLow: 'Kurang untuk dicetak. Perjelas dulu.', dpiMid: 'Cukup, tetapi lebih baik diperjelas.', dpiOk: 'Sudah cukup tajam untuk dicetak.',
  soft: 'Gambar ini buram: detail aslinya setara {w} × {h} px.',
  // perjelas
  auto: 'Perjelas dan hapus latar', autoHint: 'Satu kali tekan, lalu periksa hasilnya.', onlyEnhance: 'Perjelas saja', again: 'Proses ulang',
  kind: 'Jenis gambar', k_otomatis: 'Otomatis', k_ilustrasi: 'Ilustrasi, logo', k_foto: 'Foto', k_cepat: 'Paling cepat',
  rescue: 'Tingkat keburaman', rescueAuto: 'otomatis ({n}×)', rescueHint: 'Naikkan bila hasil masih buram, turunkan bila detail kecil hilang.', strength: 'Kekuatan', device: 'Mesin hitung', d_auto: 'Otomatis', d_cpu: 'Prosesor', d_gpu: 'Kartu grafis', advanced: 'Pengaturan lanjutan',
  resetImg: 'Kembali ke gambar asli',
  // redraw
  redraw: 'Gambar ulang lewat internet', redrawText: 'Untuk gambar yang terlalu rusak. Gambar dikirim ke layanan pilihanmu dan ditagih ke akunmu di sana. Periksa huruf dan logonya, karena AI bisa mengubah bentuk.', provider: 'Layanan', apiKey: 'Kunci API', keyHint: 'Disimpan di perangkat ini saja.', model: 'Model', exactText: 'Tulisan pada desain', exactHint: 'Misalnya: MANCING MANIA, SURABAYA', note: 'Permintaan tambahan', redrawDo: 'Kirim dan gambar ulang', needKey: 'Isi kunci API dulu.',
  // latar
  method: 'Cara menghapus', m_otomatis: 'Otomatis', m_warna: 'Polos / kain', m_ai: 'AI objek',
  h_otomatis: 'Memilih sendiri dari warna latar, lembar kaos, dan AI. Tulisan dan hiasan kecil ikut dijaga.', h_warna: 'Mengikuti warna latar di tepi gambar, termasuk kain kaos yang berlipat.', h_ai: 'Mencari objek utama, lalu mengembalikan tulisan dan bagian desain yang terlewat. Cocok untuk foto.',
  tolerance: 'Toleransi warna', holes: 'Lubangi bagian dalam yang sewarna latar', holesHint: 'Untuk lubang huruf dan celah. Matikan bila ada putih atau hitam yang harus tetap tercetak.', flatten: 'Ratakan bayangan lipatan kaos', cutDo: 'Hapus latar', uncut: 'Batalkan hapus latar',
  usedColour: 'Dihapus berdasarkan warna latar.', usedAi: 'Dihapus dengan AI pencari objek.', usedBoth: 'Dihapus dengan AI, dilengkapi warna latar supaya tulisan dan bagian kecil tetap ada.', usedSheet: 'Kaosnya ditemukan di dalam foto, jadi hanya desain di atasnya yang disisakan.', usedAlpha: 'Gambar ini sudah tanpa latar.', usedHand: 'Dipotong dengan tangan.',
  fix: 'Perbaiki dengan tangan', t_geser: 'Geser', t_hapus: 'Hapus', t_pulih: 'Pulihkan', t_tongkat: 'Klik warna', brush: 'Ukuran kuas', wandTol: 'Rentang warna', everywhere: 'Di seluruh gambar', undo: 'Urungkan',
  // rapikan
  edges: 'Tepi', edge: 'Geser tepi', edgeHint: 'Minus menciutkan, plus melebarkan.', smooth: 'Haluskan', specks: 'Buang bintik kecil', hard: 'Hilangkan piksel setengah transparan', hardHint: 'Mencegah kabut putih di pinggir hasil DTF.', colours: 'Warna', bright: 'Terang', contrast: 'Kontras', sat: 'Saturasi', resetAdj: 'Kembalikan semua',
  // halftone
  htOn: 'Pakai halftone', htWhat: 'Jenis raster', x_kaos: 'Lubangi warna kaos', x_transparan: 'Hanya bagian pudar', x_hemat: 'Kurangi tinta merata', x_satu: 'Satu warna', x_cmyk: 'Titik CMYK',
  i_kaos: 'Warna yang sama dengan kaos menjadi lubang, gradasi menjadi titik. Hasil lentur dan tidak seperti stiker.', i_transparan: 'Bayangan dan tepi pudar diubah menjadi titik padat yang bisa dicetak DTF.', i_hemat: 'Seluruh desain diberi celah supaya lebih tipis di kain.', i_satu: 'Gelap-terang menjadi titik satu warna tinta.', i_cmyk: 'Gaya cetak koran dengan empat warna tinta.',
  shape: 'Bentuk titik', bulat: 'Bulat', elips: 'Elips', belah: 'Belah ketupat', kotak: 'Kotak', garis: 'Garis', silang: 'Silang', acak: 'Acak',
  shirt: 'Warna kaos', lpi: 'Kerapatan', angle: 'Sudut', lo: 'Mulai tercetak', hi: 'Menjadi padat', gamma: 'Terang titik', minDot: 'Titik terkecil', density: 'Tinta', ink: 'Warna tinta', hardDot: 'Titik tegas untuk printer DTF', inkUse: 'Area tercetak {n}%', dotSize: 'Titik {a} mm pada {b} LPI',
  // vektor
  vecDo: 'Ubah ke vektor', nColours: 'Jumlah warna', autoN: 'otomatis', detail: 'Detail', curve: 'Kehalusan kurva', vecStat: '{n} warna, {m} titik', vecHint: 'Paling cocok untuk logo, tulisan, dan ilustrasi. Klik warna untuk menyembunyikannya.', saveSvg: 'Simpan SVG', savePdfV: 'Simpan PDF', saveEps: 'Simpan EPS', vecOpen: 'SVG dan PDF bisa dibuka di CorelDRAW, Illustrator, dan Inkscape.',
  // cetak
  printSize: 'Ukuran cetak', custom: 'Ukuran sendiri', width: 'Lebar', height: 'Tinggi', result: 'Hasil {w} × {h} cm, {x} × {y} px', trim: 'Potong pas desain', page: 'Kanvas seukuran kertas', crisp: 'Mode Tegas untuk logo dan desain datar', crispHint: 'Garis dibuat setegas mungkin. Kurang cocok untuk foto.', backing: 'Latar hasil', b_transparan: 'Transparan', b_asli: 'Asli', b_hijau: 'Hijau', b_hitam: 'Hitam', b_putih: 'Putih', b_lain: 'Lain', dpi: 'Resolusi', savePng: 'Simpan PNG {d} DPI', savePdf: 'Simpan PDF', check: 'Pemeriksaan sebelum cetak',
  c_bg: 'Latar belum dihapus.', c_semi: 'Ada piksel setengah transparan. Aktifkan penghilangnya di Rapikan.', c_res: 'Resolusi efektif hanya {n} DPI pada ukuran ini.', c_ok: 'Siap dicetak pada ukuran ini.', c_ht: 'Halftone aktif dan ikut tersimpan.',
  // tampilan
  v_banding: 'Geser', v_dampingan: 'Berdampingan', v_kaos: 'Di kaos', v_hasil: 'Hasil', before: 'Sebelum', after: 'Sesudah', fit: 'Pas', shirtColour: 'Warna kaos', matColour: 'Alas',
  // umum
  settings: 'Pengaturan', theme: 'Tampilan', light: 'Terang', dark: 'Gelap', accent: 'Warna aksen', lang: 'Bahasa', close: 'Tutup', stop: 'Hentikan', panel: 'Pengaturan',
  p_siap: 'Menyiapkan mesin', p_model: 'Memuat model', p_perjelas: 'Memperjelas gambar', p_potong: 'Memisahkan desain dari latar', p_halftone: 'Menyusun titik', p_vektor: 'Menelusuri bentuk', p_susun: 'Menyusun ukuran cetak', p_simpan: 'Menulis berkas', p_kirim: 'Menunggu layanan menggambar ulang', left: 'sisa sekitar {t}', sec: '{n} detik', min: '{n} menit',
  done_enhance: 'Selesai dalam {t}.', saved: '{f} tersimpan.', stopped: 'Dihentikan.',
  e_file: 'Berkas ini tidak bisa dibuka sebagai gambar.', e_mem: 'Memori perangkat tidak cukup. Coba ukuran cetak yang lebih kecil atau tutup aplikasi lain.', e_model: 'Berkas model tidak ditemukan. Periksa sambungan atau pasang ulang.', e_any: 'Gagal: {m}', e_key: 'Kunci API ditolak layanan.', e_quota: 'Kuota atau saldo di layanan itu habis.', e_net: 'Layanan tidak bisa dihubungi. Periksa internet.', e_empty: 'Layanan tidak mengirim gambar. {m}',
};
type Key = keyof typeof id;
const en: Record<Key, string> = {
  tagline: 'DTF print-ready studio',
  s_perjelas: 'Restore', s_latar: 'Background', s_rapikan: 'Clean up', s_halftone: 'Halftone', s_vektor: 'Vector', s_cetak: 'Print',
  dropTitle: 'Drop a design here', dropText: 'Choose a file, drag it into this window, or press Ctrl+V.', choose: 'Choose image', sample: 'Try a sample', dropFormats: 'PNG, JPG, WebP, GIF, BMP or SVG. Images are processed on this device and never uploaded.',
  replace: 'Replace image', cropBtn: 'Crop photo', cropHelp: 'Drag a box around the design, then press Crop.', cropDo: 'Crop', cancel: 'Cancel',
  size: 'Original size', maxPrint: 'Prints sharp up to', atSize: 'At {s}', dpiLow: 'Too low for print. Restore it first.', dpiMid: 'Usable, but restoring will help.', dpiOk: 'Sharp enough to print.', soft: 'This image is soft: its real detail equals {w} × {h} px.',
  auto: 'Restore and remove background', autoHint: 'One press, then check the result.', onlyEnhance: 'Restore only', again: 'Run again', kind: 'Image type', k_otomatis: 'Automatic', k_ilustrasi: 'Illustration, logo', k_foto: 'Photo', k_cepat: 'Fastest',
  rescue: 'Softness', rescueAuto: 'automatic ({n}×)', rescueHint: 'Raise it if the result is still blurry, lower it if small details vanish.', strength: 'Strength', device: 'Compute', d_auto: 'Automatic', d_cpu: 'Processor', d_gpu: 'Graphics card', advanced: 'Advanced settings', resetImg: 'Back to the original',
  redraw: 'Redraw over the internet', redrawText: 'For images that are too damaged. The image is sent to the service you choose and billed to your account there. Check lettering and logos, because AI can change shapes.', provider: 'Service', apiKey: 'API key', keyHint: 'Stored on this device only.', model: 'Model', exactText: 'Text in the design', exactHint: 'For example: FISHING CLUB, SURABAYA', note: 'Extra instructions', redrawDo: 'Send and redraw', needKey: 'Enter an API key first.',
  method: 'Removal method', m_otomatis: 'Automatic', m_warna: 'Plain / fabric', m_ai: 'AI object', h_otomatis: 'Decides by itself from the backdrop colour, the shirt and the AI. Lettering and small parts are protected.', h_warna: 'Follows the backdrop colour along the border, including creased shirt fabric.', h_ai: 'Finds the main object, then brings back lettering and design parts it missed. Good for photos.',
  tolerance: 'Colour tolerance', holes: 'Cut out enclosed areas in the backdrop colour', holesHint: 'For letter counters and gaps. Turn off when white or black must stay printed.', flatten: 'Even out shirt fold shadows', cutDo: 'Remove background', uncut: 'Undo background removal', usedColour: 'Removed by backdrop colour.', usedAi: 'Removed with the object-finding AI.', usedBoth: 'Removed with AI plus the backdrop colour, so lettering and small parts stay.', usedSheet: 'The shirt was found in the photo, so only the design on it is kept.', usedAlpha: 'This image already has no background.', usedHand: 'Cut by hand.',
  fix: 'Touch up by hand', t_geser: 'Move', t_hapus: 'Erase', t_pulih: 'Restore', t_tongkat: 'Click colour', brush: 'Brush size', wandTol: 'Colour range', everywhere: 'Across the whole image', undo: 'Undo',
  edges: 'Edges', edge: 'Shift edge', edgeHint: 'Minus shrinks, plus grows.', smooth: 'Smooth', specks: 'Drop small specks', hard: 'Remove half-transparent pixels', hardHint: 'Prevents white haze around DTF prints.', colours: 'Colour', bright: 'Brightness', contrast: 'Contrast', sat: 'Saturation', resetAdj: 'Reset all',
  htOn: 'Use halftone', htWhat: 'Screen type', x_kaos: 'Knock out shirt colour', x_transparan: 'Faded parts only', x_hemat: 'Reduce ink evenly', x_satu: 'Single ink', x_cmyk: 'CMYK dots', i_kaos: 'Anything in the shirt colour becomes a hole, gradients become dots. The print stays soft, not like a sticker.', i_transparan: 'Shadows and faded edges become solid dots that DTF can print.', i_hemat: 'Opens gaps across the design so it sits lighter on fabric.', i_satu: 'Tones become dots of one ink colour.', i_cmyk: 'Newsprint look with four process inks.',
  shape: 'Dot shape', bulat: 'Round', elips: 'Ellipse', belah: 'Diamond', kotak: 'Square', garis: 'Line', silang: 'Cross', acak: 'Random', shirt: 'Shirt colour', lpi: 'Frequency', angle: 'Angle', lo: 'Starts printing', hi: 'Turns solid', gamma: 'Dot gain', minDot: 'Smallest dot', density: 'Ink', ink: 'Ink colour', hardDot: 'Hard dots for DTF printers', inkUse: 'Printed area {n}%', dotSize: '{a} mm dots at {b} LPI',
  vecDo: 'Convert to vector', nColours: 'Colours', autoN: 'automatic', detail: 'Detail', curve: 'Curve smoothness', vecStat: '{n} colours, {m} nodes', vecHint: 'Best for logos, lettering and illustration. Click a colour to hide it.', saveSvg: 'Save SVG', savePdfV: 'Save PDF', saveEps: 'Save EPS', vecOpen: 'SVG and PDF open in CorelDRAW, Illustrator and Inkscape.',
  printSize: 'Print size', custom: 'Custom size', width: 'Width', height: 'Height', result: 'Result {w} × {h} cm, {x} × {y} px', trim: 'Trim to design', page: 'Canvas as large as the paper', crisp: 'Crisp mode for logos and flat art', crispHint: 'Makes edges as firm as possible. Not for photos.', backing: 'Output background', b_transparan: 'Transparent', b_asli: 'Original', b_hijau: 'Green', b_hitam: 'Black', b_putih: 'White', b_lain: 'Other', dpi: 'Resolution', savePng: 'Save PNG {d} DPI', savePdf: 'Save PDF', check: 'Pre-print check',
  c_bg: 'The background has not been removed.', c_semi: 'There are half-transparent pixels. Turn on their removal in Clean up.', c_res: 'Effective resolution is only {n} DPI at this size.', c_ok: 'Ready to print at this size.', c_ht: 'Halftone is on and will be saved.',
  v_banding: 'Slide', v_dampingan: 'Side by side', v_kaos: 'On shirt', v_hasil: 'Result', before: 'Before', after: 'After', fit: 'Fit', shirtColour: 'Shirt colour', matColour: 'Mat',
  settings: 'Settings', theme: 'Appearance', light: 'Light', dark: 'Dark', accent: 'Accent colour', lang: 'Language', close: 'Close', stop: 'Stop', panel: 'Settings',
  p_siap: 'Preparing', p_model: 'Loading model', p_perjelas: 'Restoring image', p_potong: 'Separating design from background', p_halftone: 'Placing dots', p_vektor: 'Tracing shapes', p_susun: 'Building print size', p_simpan: 'Writing file', p_kirim: 'Waiting for the service to redraw', left: 'about {t} left', sec: '{n} seconds', min: '{n} minutes', done_enhance: 'Finished in {t}.', saved: '{f} saved.', stopped: 'Stopped.',
  e_file: 'This file cannot be opened as an image.', e_mem: 'Not enough memory. Try a smaller print size or close other apps.', e_model: 'Model file not found. Check the connection or reinstall.', e_any: 'Failed: {m}', e_key: 'The service rejected the API key.', e_quota: 'Quota or balance at that service has run out.', e_net: 'The service cannot be reached. Check the internet.', e_empty: 'The service returned no image. {m}',
};
export type { Key };
export const lang = signal<'id' | 'en'>((localStorage.getItem('tt.lang') as 'id' | 'en') || 'id');
export function t(k: Key, v?: Record<string, string | number>) {
  let s = (lang.value === 'en' ? en : id)[k];
  if (v) for (const n in v) s = s.replace(`{${n}}`, String(v[n]));
  return s;
}
export const num = (n: number, d = 0) => n.toLocaleString(lang.value === 'id' ? 'id-ID' : 'en-US', { maximumFractionDigits: d, minimumFractionDigits: 0 });
