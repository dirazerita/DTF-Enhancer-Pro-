# Komponen pihak ketiga

Kode aplikasi ini ditulis sendiri. Komponen berikut dipakai sesuai lisensinya. Semua lisensi di tabel ini mengizinkan pemakaian komersial asalkan teks lisensinya disertakan.

## Model AI

| Berkas | Asal | Lisensi | Pemegang hak |
|---|---|---|---|
| `sr-umum.onnx` | Real-ESRGAN `realesr-general-x4v3` dan `realesr-general-wdn-x4v3`, dicampur 50:50 | BSD-3-Clause | © 2021 Xintao Wang |
| `sr-cepat.onnx` | Real-ESRGAN `realesr-animevideov3` | BSD-3-Clause | © 2021 Xintao Wang |
| `sr-ilustrasi.onnx` | Real-ESRGAN `RealESRGAN_x4plus_anime_6B` | BSD-3-Clause | © 2021 Xintao Wang |
| `bg-cepat.onnx` | IS-Net `isnet-general-use` (DIS), lewat rilis rembg | Apache-2.0 | Xuebin Qin dkk. |

Perubahan yang dibuat: bobot Real-ESRGAN dikonversi ke ONNX (`tools/convert_models.py`), model latar diperkecil ke int8 (`tools/shrink_model.py`).

**Yang perlu diketahui sebelum dijual.** IS-Net dirilis pembuatnya dengan Apache-2.0, yang mengizinkan pemakaian komersial. Namun induk model ini dilatih dengan kumpulan gambar DIS5K, dan syarat pemakaian kumpulan gambar itu hanya untuk penelitian. Apakah syarat data latih ikut mengikat model hasil latihannya belum punya jawaban hukum yang pasti. Metode "Polos / kain" tidak memakai model sama sekali. Bila ingin menghindari keraguan ini, hapus `public/models/bg-cepat.onnx` dan pilihan "AI objek" di `src/ui/panels.tsx`.

## Pustaka

| Pustaka | Lisensi |
|---|---|
| ONNX Runtime (web dan node), termasuk DirectML di Windows | MIT; DirectML.dll memakai ketentuan distribusi Microsoft |
| Preact, Preact Signals | MIT |
| Electron, Chromium | MIT, BSD, dan lainnya (berkas lisensi ikut di dalam paket) |
| Huruf Bricolage Grotesque, Instrument Sans | SIL Open Font License 1.1 |

## BSD 3-Clause License (Real-ESRGAN)

Copyright (c) 2021, Xintao Wang. All rights reserved.

Redistribution and use in source and binary forms, with or without modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this list of conditions and the following disclaimer.
2. Redistributions in binary form must reproduce the above copyright notice, this list of conditions and the following disclaimer in the documentation and/or other materials provided with the distribution.
3. Neither the name of the copyright holder nor the names of its contributors may be used to endorse or promote products derived from this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

## MIT License (ONNX Runtime © Microsoft Corporation; Preact © 2015-present Jason Miller; Electron © Electron contributors)

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

## Teks lengkap di folder `lisensi/`

| Komponen | Berkas |
|---|---|
| IS-Net | `Apache-2.0.txt` |
| ONNX Runtime | `ONNX-Runtime-MIT.txt`, `ONNX-Runtime-ThirdPartyNotices.txt` |
| DirectML (versi Windows) | `DirectML.txt`, `DirectML-ThirdPartyNotices.txt` |
| Preact, Preact Signals | `Preact-MIT.txt`, `Preact-Signals-MIT.txt` |
| Huruf | `OFL-Bricolage-Grotesque.txt`, `OFL-Instrument-Sans.txt` |

Lisensi Electron dan Chromium ada di folder aplikasi Windows: `LICENSE.electron.txt` dan `LICENSES.chromium.html`.
