# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""TY2d (istem 85 · Y424 · BI-A4) — AI Pro seansı (`start_ai_session`) BAŞLARKEN Sürüş Kipi isteği kayda (`session_parameters.surus_kipi`)
yazılır; yalnız 1–5'ten biri tek yönlüyse (çift yönlü seansın kaydı BİREBİR). Detay / CSV / PDF model tahmini bununla (ayrıntı:
`test_TY2d_seans_ayrinti_SURUS_KIPI_tek_yonlu_model_Y424.py`). Düzenek `test_KP_api_server_ai_seans_kalanlar` (sahte tedavi DB'si)."""

from __future__ import annotations

import logging
from types import SimpleNamespace

import pytest

from pemf_testkit.ortak.KP_api_server_ai_seans_kalanlar import _ai_baslat, _Db, ortam  # noqa: F401  aynı düzenek


def _donanim(maske):
    return SimpleNamespace(surus_kipi_istegi=lambda: maske)


@pytest.mark.parametrize("maske,beklenen", [(0x1F, "31"), (0x01, "1"), (0x60, None), (0, None)])
def test_KRITIK_TY2d_AI_Pro_seansi_BASLARKEN_surus_kipi_KAYDA(ortam, monkeypatch, maske, beklenen):  # noqa: F811
    a = ortam.a
    db = _Db()
    monkeypatch.setattr(a, "_get_treatment_db", lambda: db)
    monkeypatch.setattr(a.state, "hardware", _donanim(maske))
    with a._session_lock:
        a._active_session["is_active"] = False
    _ai_baslat(a, kayit={"hedef": "Kuyu B3", "frek_hz": 100.0, "doz_mT": 1.42})
    yazilan = [x for x in db.cagri if x[0] == "set_session_parameter" and x[2] == "surus_kipi"]
    assert yazilan == ([("set_session_parameter", 501, "surus_kipi", beklenen)] if beklenen else []), db.cagri


def test_KARSIT_TY2d_AI_Pro_donanim_YOKSA_kip_yazilmaz(ortam, monkeypatch):  # noqa: F811
    a = ortam.a
    db = _Db()
    monkeypatch.setattr(a, "_get_treatment_db", lambda: db)
    with a._session_lock:
        a._active_session["is_active"] = False
    _ai_baslat(a)
    assert not [x for x in db.cagri if x[0] == "set_session_parameter" and x[2] == "surus_kipi"], db.cagri


def test_TY2d_AI_Pro_kip_YAZILAMAZSA_seans_YINE_baslar(ortam, monkeypatch, caplog):  # noqa: F811
    a = ortam.a
    db = _Db("set_session_parameter")
    monkeypatch.setattr(a, "_get_treatment_db", lambda: db)
    monkeypatch.setattr(a.state, "hardware", _donanim(0x1F))
    with a._session_lock:
        a._active_session["is_active"] = False
    caplog.set_level(logging.WARNING)
    sid = _ai_baslat(a, kayit={"hedef": "Kuyu B3", "frek_hz": 100.0, "doz_mT": 1.42})
    assert sid.startswith("ai_") and a._active_session["db_session_id"] == 501
    assert ("set_session_parameter", 501, "surus_kipi", "31") in db.cagri
    assert any("TY2d" in r.getMessage() for r in caplog.records), [r.getMessage() for r in caplog.records]
