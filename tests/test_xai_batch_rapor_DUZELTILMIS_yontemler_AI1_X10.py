# -*- coding: utf-8 -*-
"""AI1.X10 — `scripts/xai_batch_rapor.py` (guii'nin TEK toplu XAI CLI'ı) düzeltilmiş yöntemleri kullanır; hocanın `xai_run.py`'si guii'ye
ikinci CLI olarak GİRMEZ.

ÖLÇÜLEN DURUM (2026-10-11; `DUZELTME-AI1.md` X10): `--xai-method` varsayılanı `gradcam++` termale (tek lojitte sınıf-duyarsız — X1) ve sese
(bazı örneklerde boş harita — X7) ZORLANIYORDU; EM toplu yolu (`_run_xai_em` → `batch_xai`) eski duyarlılığı (ileri fark, organ kesirli,
öğrenilmemiş/alan işareti yok) ve `nsamples=60` SHAP'ı kullanıyordu — 6 özellikte 62 koalisyonun altında rastgele örnekleme: aynı noktanın
SHAP'ı tek başına ve yığın sonunda FARKLI (ölçüldü: x katkısı 0,000187 ↔ 0,000059; 200'de birebir).
"""

from __future__ import annotations

import ast
import importlib.util
import sys
from pathlib import Path
from types import SimpleNamespace

import capraz
import numpy as np
import pytest

KOK = Path(__file__).resolve().parents[1]
F = ["x", "y", "z", "organ_id", "achieved_B", "duty_sum"]


@pytest.fixture(scope="module")
def cli():
    spec = importlib.util.spec_from_file_location("xai_batch_rapor_ai1", KOK / "scripts" / "xai_batch_rapor.py")
    m = importlib.util.module_from_spec(spec)
    sys.modules["xai_batch_rapor_ai1"] = m
    spec.loader.exec_module(m)
    return m


def test_KRITIK_cli_xai_method_VARSAYILANI_zorlamaz():
    agac = ast.parse((KOK / "scripts" / "xai_batch_rapor.py").read_text(encoding="utf-8"))
    cagri = next(
        c
        for c in ast.walk(agac)
        if isinstance(c, ast.Call)
        and getattr(c.func, "attr", "") == "add_argument"
        and c.args
        and getattr(c.args[0], "value", None) == "--xai-method"
    )
    varsayilan = next(k.value for k in cagri.keywords if k.arg == "default")
    assert isinstance(varsayilan, ast.Constant) and varsayilan.value is None, "toplu CLI termal/ses yöntemini ZORLUYOR"


def test_KRITIK_termal_ve_ses_MODUL_varsayilanina_devreder(cli, monkeypatch, tmp_path):
    import subprocess

    import utils.ses_kalitesi as sk

    import ai_hub.cat_thermal.inference_cat_thermal as ict
    import ai_hub.inference_cat_sound.inference_cat_sound as ics

    cagri = []
    monkeypatch.setattr(ict, "xai_termal_isi_haritasi", lambda *a, **k: cagri.append(("termal", a, k)) or {})
    monkeypatch.setattr(ics, "xai_ses_isi_haritasi", lambda *a, **k: cagri.append(("ses", a, k)) or {})
    monkeypatch.setattr(subprocess, "run", lambda *a, **k: SimpleNamespace(returncode=0, stderr=b""))
    monkeypatch.setattr(sk, "wav_rms_dbfs", lambda yol: -12.0)
    monkeypatch.setattr(sk, "sessiz_mi", lambda rms: False)
    cli._gorsel_explain_fn("termal", None)(tmp_path / "t.jpg")
    cli._ses_kapili_explain(tmp_path / "s.mp3", None)
    for ad, a, k in cagri:
        assert "method" not in k and len(a) <= 2, f"{ad}: yöntem verilmediği halde zorlandı: {a} {k}"
    cagri.clear()
    cli._gorsel_explain_fn("termal", "gradcam")(tmp_path / "t.jpg")
    cli._ses_kapili_explain(tmp_path / "s.mp3", "hirescam")
    assert [(a[2] if len(a) > 2 else k.get("method")) for _, a, k in cagri] == ["gradcam", "hirescam"], (
        "açık yöntem seçimi geçmedi"
    )


_REF = {
    "min": np.array([-100, -100, -100, 0, 0.0009, 1.0]),
    "max": np.array([100, 100, 100, 0, 0.0011, 3.0]),
    "std": np.array([40.0, 40.0, 40.0, 0.0, 5e-5, 0.4]),
    "mean": np.zeros(6),
}
_REF_STATS = {
    "std": _REF["std"],
    "background": np.random.default_rng(7).uniform(_REF["min"], _REF["max"], size=(12, 6)),
}
