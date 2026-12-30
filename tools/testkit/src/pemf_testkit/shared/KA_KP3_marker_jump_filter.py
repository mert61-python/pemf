# -*- coding: utf-8 -*-
"""`test_KA_KP3_marker_jump_filter` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_root_isolation.py
"""

from __future__ import annotations

import pytest

from pemf_testkit import ka_fixture_helper as fy


def _kik():
    from pemf_backend.cabin import cabin_marker_pos

    return cabin_marker_pos


def _sd():
    from pemf_ai.cv_common import fixed_plane

    return fixed_plane


KARE = {
    "indeks": 0,
    "kimlik": {"ad": "Kabin Kamerası", "vidpid": "VID_046D&PID_0825"},
}  # 2.4.5: kimliksiz kamera otomatik yazmaz


@pytest.fixture()
def kok(monkeypatch, tmp_path):
    import pemf_backend.ai.ai_pro_target as hedef

    monkeypatch.setattr(hedef, "duzlem_veri_koku", lambda: tmp_path)
    izler = []
    monkeypatch.setattr(_kik(), "_denetim_izi", lambda olay, yuk: izler.append(olay) or True)
    _kik()._aday.clear()
    return {"yol": tmp_path, "izler": izler}


def _ref_yaz(kok) -> bytes:
    _sd().kaydet(kok["yol"], fy.kal_sozlugu("ref"))
    return _dosya(kok)


def _dosya(kok) -> bytes:
    return (kok["yol"] / "kabin_kalibrasyonu" / "duzlem_kalibrasyonu.json").read_bytes()
