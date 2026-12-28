# -*- coding: utf-8 -*-
"""`test_stm_absent_log_on_state_change_summary_D210` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_root_isolation.py
"""

from __future__ import annotations

import logging
import threading
import time
import types
import uuid

import pytest

from pemf_testkit import cross as capraz

_YOK_PORT = "COM239"


@pytest.fixture
def ortam(monkeypatch):
    capraz.paket_yoksa_atla("serial")
    from serial.tools import list_ports

    if any(str(p.device).upper() == _YOK_PORT for p in list_ports.comports()):
        pytest.skip(f"{_YOK_PORT} bu makinede VAR — gerçek port açılmasın diye ölçüm atlandı")
    from pemf_backend.device import stm32_transport as st

    # "adim": her monotonic() çağrısında ilerleme (yalnız el sıkışma kolunda > 0 — bekleme/deneme/zaman aşımı döngüsü ilerlesin).
    saat = {"t": 1000.0, "adim": 0.0}

    def _simdi():
        saat["t"] += saat["adim"]
        return saat["t"]

    def _uyu(sn):
        saat["t"] += float(sn)

    monkeypatch.setattr(st, "time", types.SimpleNamespace(monotonic=_simdi, sleep=_uyu, time=time.time))
    monkeypatch.setattr(st, "FIXED_STM32_PORT", _YOK_PORT)
    monkeypatch.setattr(list_ports, "comports", lambda *a, **k: [])
    monkeypatch.setenv("PEMF_STM_PORT", _YOK_PORT)
    kayitlar: list[logging.LogRecord] = []

    class _Toplayici(logging.Handler):
        def emit(self, record):
            kayitlar.append(record)

    log = logging.getLogger("test.d210." + uuid.uuid4().hex)
    log.propagate = False
    log.setLevel(logging.DEBUG)
    log.addHandler(_Toplayici())
    return types.SimpleNamespace(st=st, saat=saat, log=log, kayitlar=kayitlar)


def _dene(o, tasima, n: int, adim: float = 3.05):
    sonuc = None
    for _ in range(n):
        o.saat["t"] += adim
        sonuc = tasima.open_and_handshake(stop_event=threading.Event())
    return sonuc


def _metinler(o) -> list[str]:
    return [r.getMessage() for r in o.kayitlar]
