# -*- coding: utf-8 -*-
"""`test_OF1e_decision_table_flag_board_manifest_flasher_rule` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_root_isolation.py
"""

from __future__ import annotations

import copy
import importlib
from types import SimpleNamespace

import pytest

from pemf_testkit.recorder_hardware import gercek_hc


@pytest.fixture(scope="module")
def hc():
    with gercek_hc(stm_cevrimici=True) as h:
        yield h


@pytest.fixture()
def ortam(monkeypatch, tmp_path, hc):
    from pemf_backend.api import api_server as api
    from pemf_backend.device import live_state as ls

    fm = importlib.import_module("pemf_backend.update.firmware_manager")
    sy = importlib.import_module("pemf_backend.update.stm_flash")
    durum_temiz = copy.deepcopy(fm._durum)
    monkeypatch.setattr(fm.um, "get_current_version", lambda: "1.9.56")
    monkeypatch.setattr(fm, "_yedek_dizini", lambda: tmp_path / "firmware_yedek")
    monkeypatch.setattr(sy, "CLI_ARAMA", (tmp_path / "ST_yok",))
    monkeypatch.setitem(api._active_session, "is_active", False)
    # birleştirme 01-12: CY2 c2 (IG948) süit geneli ağ yalıtımı — manifest ağ kolunu ölçen bu kapı anahtarı KENDİSİ kaldırır
    monkeypatch.delenv(fm.MANIFEST_AG_ANAHTARI, raising=False)
    monkeypatch.setattr(api.state, "hardware", hc)
    with ls._live_state_lock:
        eski_kg = ls._live_state.get("kartGuncelleme", "YOK")
        eski_bobin = copy.deepcopy(ls._live_state["coils"])
        for c in ls._live_state["coils"].values():
            c["running"] = False
    try:
        yield SimpleNamespace(fm=fm, sy=sy, api=api, ls=ls, hc=hc, mp=monkeypatch, tmp=tmp_path)
    finally:
        with ls._live_state_lock:
            ls._live_state["coils"].clear()
            ls._live_state["coils"].update(eski_bobin)
            if eski_kg == "YOK":
                ls._live_state.pop("kartGuncelleme", None)
            else:
                ls._live_state["kartGuncelleme"] = eski_kg
        with fm._durum_kilidi:
            fm._durum.clear()
            fm._durum.update(durum_temiz)


class _Yanit:
    def __init__(self, veri: bytes):
        self._v, self.headers = veri, {"Content-Length": str(len(veri))}

    def read(self, n=-1):
        v, self._v = (self._v, b"") if n is None or n < 0 else (self._v[:n], self._v[n:])
        return v

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False
