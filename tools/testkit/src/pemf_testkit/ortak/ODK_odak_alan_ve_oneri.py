# -*- coding: utf-8 -*-
"""`test_ODK_odak_alan_ve_oneri` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

import json
import os

import numpy as np
import pytest

from pemf_testkit import kok

KOK = str(kok())
ORNEK = os.path.join(KOK, "backend", "server", "tests", "veri", "odak_kalibrasyon_ornek.json")


@pytest.fixture(scope="module")
def K():
    with open(ORNEK, encoding="utf-8") as fh:
        return json.load(fh)


@pytest.fixture(scope="module")
def A(K):
    from pemf_ai.odak.alan import AlanModeli

    return AlanModeli(K)


# ── öneri / fizik denetimi ─────────────────────────────────────────────────────────────────────────
def _plaka(merkez_b=(0.0, -165.0, 0.0), th=0.3, eksik=None, px=True):
    """Backend çerçevesinde 24 kuyu (A1..D6), ölçüm çerçevesinde merkez + yön θ ile."""
    from pemf_ai.odak.alan import olcum_to_backend

    m = np.array(merkez_b) * np.array([-1, 1, -1])
    out = []
    for r in range(4):
        for c in range(6):
            u, v = (c - 2.5) * 19.3, (r - 1.5) * 19.3
            du, dv = u * np.cos(th) - v * np.sin(th), u * np.sin(th) + v * np.cos(th)
            P = olcum_to_backend(np.array([m[0] + du, m[1], m[2] + dv]))
            e = f"{'ABCD'[r]}{c + 1}"
            if e != eksik:
                out.append({"etiket": e, "P": P.tolist(), "px": [100 + 40 * c, 50 + 40 * r] if px else None})
    return out


class _DogruModel:
    """Fizikle TAM tutan sahte model: tavan köşesinin yönünde, istenen dozu zaman domeninde veren genlik (doz başına)."""

    ozellik_ad = ["doz_mT"]

    def __init__(self, A, P_hedef, kimlik=None, olcek=1.0):
        from pemf_ai.odak.alan import ISARETLER

        self.A, self.MT = A, A.alan(np.asarray(P_hedef, float).reshape(-1, 3))
        B = np.linalg.norm(np.einsum("tij,vj->vti", self.MT, ISARETLER), axis=2).min(axis=1)
        self.u = ISARETLER[int(np.argmax(B))]
        self.kalibrasyon_kimligi = A.kalibrasyon_kimlik if kimlik is None else kimlik  # FT1: tablo kimliği ayrı
        self.olcek = olcek

    def ozellik(self, oz, M, doz_mT):
        return np.array([[doz_mT]])

    def tahmin(self, X):
        D = float(X[0, 0])
        lo, hi = 0.0, 1.0
        for _ in range(40):  # td dozu = D olacak ölçek (ikiye bölme)
            k = (lo + hi) / 2
            sd = self.A.isaretli_duty(self.u * k)
            if self.A.td_tepe(self.MT, sd).min() < D:
                lo = k
            else:
                hi = k
        return (self.u * hi * self.olcek / D)[None, :]


# ── ONNX model sarmalayıcısı ─────────────────────────────────────────────────────────────────────────
def _kucuk_onnx(dizin, kip, sinir=2.0, kimlik="k1"):
    import onnx
    from onnx import TensorProto, helper, numpy_helper

    W = numpy_helper.from_array(np.full((4, 7), 1.0, np.float32), "W")
    g = helper.make_graph(
        [helper.make_node("MatMul", ["x", "W"], ["y"])],
        "kucuk",
        [helper.make_tensor_value_info("x", TensorProto.FLOAT, [None, 4])],
        [helper.make_tensor_value_info("y", TensorProto.FLOAT, [None, 7])],
        [W],
    )
    m = helper.make_model(g, opset_imports=[helper.make_opsetid("", 12)])
    m.ir_version = 7
    onnx.save(m, os.path.join(dizin, f"model_{kip}.onnx"))
    with open(os.path.join(dizin, f"model_{kip}.json"), "w", encoding="utf-8") as fh:
        json.dump({"ozellik_ad": ["a", "doz_mT"], "kalibrasyon_kimligi": kimlik, "sinir": sinir}, fh)
