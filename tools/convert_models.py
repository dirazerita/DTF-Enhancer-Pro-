#!/usr/bin/env python3
"""Ubah bobot Real-ESRGAN (.pth, BSD-3-Clause) menjadi ONNX tanpa PyTorch.

Pakai:  python3 -I tools/convert_models.py <folder .pth> <folder keluaran>
Berkas .pth dibaca dengan unpickler terbatas: hanya tensor, tidak ada kode yang dijalankan.
"""
import collections, io, os, pickle, sys, zipfile
import numpy as np
import onnx
from onnx import TensorProto, helper, numpy_helper

DT = {"FloatStorage": np.float32, "HalfStorage": np.float16, "LongStorage": np.int64}


def load_pth(path):
    zf = zipfile.ZipFile(path)
    pkl = next(n for n in zf.namelist() if n.endswith("data.pkl"))
    root = pkl[: -len("data.pkl")]

    def rebuild(storage, offset, size, stride, *_):
        name, key = storage
        arr = np.frombuffer(zf.read(f"{root}data/{key}"), dtype=DT[name])[offset:]
        if not size:
            return arr[0].copy()
        return np.lib.stride_tricks.as_strided(arr, size, [s * arr.itemsize for s in stride]).copy()

    class U(pickle.Unpickler):
        def find_class(self, module, name):
            if (module, name) == ("collections", "OrderedDict"):
                return collections.OrderedDict
            if (module, name) == ("torch._utils", "_rebuild_tensor_v2"):
                return rebuild
            if module == "torch" and name in DT:
                return name
            raise pickle.UnpicklingError(f"tidak diizinkan: {module}.{name}")

        def persistent_load(self, pid):
            return (pid[1], pid[2])

    d = U(io.BytesIO(zf.read(pkl))).load()
    return d.get("params_ema", d.get("params", d))


class G:
    def __init__(self):
        self.n, self.init, self.k = [], [], 0

    def const(self, arr, name):
        self.init.append(numpy_helper.from_array(np.asarray(arr), name))
        return name

    def op(self, t, inp, **a):
        self.k += 1
        o = f"t{self.k}"
        self.n.append(helper.make_node(t, inp, [o], **a))
        return o

    def conv(self, x, p, key):
        w = p[f"{key}.weight"].astype(np.float32)
        a = self.const(w, f"{key}.weight")
        b = self.const(p[f"{key}.bias"].astype(np.float32), f"{key}.bias")
        return self.op("Conv", [x, a, b], kernel_shape=[3, 3], pads=[1, 1, 1, 1])

    def up(self, x, s, name):
        r = self.const(np.array([1, 1, s, s], np.float32), name)
        return self.op("Resize", [x, "", r], mode="nearest", nearest_mode="floor",
                       coordinate_transformation_mode="asymmetric")

    def save(self, out, path, scale):
        self.n[-1].output[0] = "output"
        f = lambda n, m: helper.make_tensor_value_info(n, TensorProto.FLOAT, [1, 3, f"h{m}", f"w{m}"])
        g = helper.make_graph(self.n, "sr", [f("input", "")], [f("output", scale)], self.init)
        m = helper.make_model(g, opset_imports=[helper.make_opsetid("", 13)], ir_version=8)
        onnx.checker.check_model(m)
        onnx.save(m, path)
        print(path, os.path.getsize(path))


def srvgg(p, path):
    g = G()
    ids = sorted({int(k.split(".")[1]) for k in p})
    x = "input"
    for i in ids:
        w = p[f"body.{i}.weight"]
        if w.ndim == 4:
            x = g.conv(x, p, f"body.{i}")
        else:
            x = g.op("PRelu", [x, g.const(w.astype(np.float32).reshape(-1, 1, 1), f"body.{i}.slope")])
    x = g.op("DepthToSpace", [x], blocksize=4, mode="CRD")
    x = g.op("Add", [x, g.up("input", 4, "s4")])
    g.save(x, path, 4)


def rrdb(p, path, blocks=6):
    g = G()
    c = lambda v, n: g.const(np.array(v, np.float32), n)
    beta = c(0.2, "beta")
    lr = lambda x: g.op("LeakyRelu", [x], alpha=0.2)
    feat = g.conv("input", p, "conv_first")
    x = feat
    for b in range(blocks):
        o = x
        for r in (1, 2, 3):
            xs = [x]
            for j in range(1, 6):
                inp = xs[0] if j == 1 else g.op("Concat", list(xs), axis=1)
                y = g.conv(inp, p, f"body.{b}.rdb{r}.conv{j}")
                xs.append(lr(y) if j < 5 else y)
            x = g.op("Add", [g.op("Mul", [xs[5], beta]), x])
        x = g.op("Add", [g.op("Mul", [x, beta]), o])
    x = g.op("Add", [g.conv(x, p, "conv_body"), feat])
    x = lr(g.conv(g.up(x, 2, "u1"), p, "conv_up1"))
    x = lr(g.conv(g.up(x, 2, "u2"), p, "conv_up2"))
    x = g.conv(lr(g.conv(x, p, "conv_hr")), p, "conv_last")
    g.save(x, path, 4)


if __name__ == "__main__":
    src, dst = sys.argv[1:3]
    os.makedirs(dst, exist_ok=True)
    gen, wdn = (load_pth(f"{src}/realesr-general{s}-x4v3.pth") for s in ("", "-wdn"))
    # Campuran 50:50 (deep network interpolation) = cukup bersih tanpa menghapus tekstur.
    srvgg(collections.OrderedDict((k, gen[k] * .5 + wdn[k] * .5) for k in gen), f"{dst}/sr-umum.onnx")
    srvgg(load_pth(f"{src}/realesr-animevideov3.pth"), f"{dst}/sr-cepat.onnx")
    rrdb(load_pth(f"{src}/RealESRGAN_x4plus_anime_6B.pth"), f"{dst}/sr-ilustrasi.onnx")
