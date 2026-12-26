#!/usr/bin/env python3
"""Kecilkan model ONNX segmentasi untuk dibawa bersama aplikasi.

Pakai: python3 -I tools/shrink_model.py masuk.onnx keluar.onnx
- bobot Conv/MatMul besar disimpan int8 per kanal (perhitungan tetap float32)
- tetapan berisi bilangan bulat (grid, mask) disimpan int8/int16
- tensor kembar digabung, keluaran tambahan dibuang
"""
import collections, hashlib, sys
import numpy as np
import onnx
from onnx import TensorProto, helper as h, numpy_helper as nh

src, dst = sys.argv[1:3]
m = onnx.load(src)
g = m.graph
del g.output[1:]

seen, alias, uniq = {}, {}, []
for t in g.initializer:
    a = nh.to_array(t)
    k = (t.data_type, a.shape, hashlib.sha1(a.tobytes()).digest())
    if k in seen:
        alias[t.name] = seen[k]
    else:
        seen[k] = t.name
        uniq.append((t, a))
for n in g.node:
    for i, x in enumerate(n.input):
        if x in alias:
            n.input[i] = alias[x]
use = collections.defaultdict(list)
for n in g.node:
    for x in n.input:
        use[x].append(n.op_type)

keep, pre = [], []
for t, a in uniq:
    big = a.dtype == np.float32 and a.size > 4096
    if big and np.array_equal(a, np.round(a)) and np.abs(a).max() < 32768:
        ty = np.int8 if np.abs(a).max() < 128 else np.int16
        keep.append(nh.from_array(a.astype(ty), t.name + "_i"))
        pre.append(h.make_node("Cast", [t.name + "_i"], [t.name], to=TensorProto.FLOAT))
    elif big and a.ndim >= 2 and use[t.name] and set(use[t.name]) <= {"Conv", "MatMul", "Gemm", "ConvTranspose"}:
        ax = 0 if a.ndim == 4 else a.ndim - 1
        s = np.maximum(np.abs(a).max(axis=tuple(i for i in range(a.ndim) if i != ax)) / 127, 1e-12).astype("f")
        q = np.clip(np.round(a / s.reshape([-1 if i == ax else 1 for i in range(a.ndim)])), -127, 127).astype(np.int8)
        keep += [nh.from_array(q, t.name + "_q"), nh.from_array(s, t.name + "_s")]
        pre.append(h.make_node("DequantizeLinear", [t.name + "_q", t.name + "_s"], [t.name], axis=ax))
    else:
        keep.append(t)
nodes = pre + list(g.node)
del g.initializer[:], g.node[:]
g.initializer.extend(keep)
g.node.extend(nodes)
del g.value_info[:]
onnx.checker.check_model(m)
onnx.save(m, dst)
