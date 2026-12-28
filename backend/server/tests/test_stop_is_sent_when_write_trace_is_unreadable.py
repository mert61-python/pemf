# -*- coding: utf-8 -*-
"""DS2 (2.4.4) — yazım izi okunamasa da STOP gider (Ö.4-Y8).

KUSUR: durdurma yolları "STOP porta yazıldı mı" raporu için çekirdeğin yazım izini STOP'tan ÖNCE okuyor; çekirdeğin kendisine erişim
hata verirse istisna dışarı çıkıyor, `stop_all_coils` / `update_coil(0)` HİÇ çağrılmıyordu (seans durdurma, seanssız durdurma, ACİL
DURDUR, "hepsini durdur" komutu, AI Pro döngüsünün kapanışı).
SÖZLEŞME: iz yalnız rapordur; okunamazsa günlüğe yazılır, STOP aynı çağrıda gider.
"""

from __future__ import annotations

import logging

import pytest

from pemf_testkit import ai_pro_aparati as ap


class _BrokenTrace:
    """Bobin komutları kaydedilir; çekirdek ve STOP sırası okunurken yükselir."""

    def __init__(self):
        self.stop_all = 0
        self.coils = []
        self.coils_state = {}

    @property
    def core(self):
        raise RuntimeError("seri çekirdek yeniden başlatılıyor")

    @property
    def son_stop_sirasi(self):
        raise RuntimeError("sıra okunamadı")

    def update_coil(self, cid, *a, start=True, **k):
        self.coils.append((cid, start))
        return True

    def calisan_bobin_durumu(self):
        return {}

    def stop_all_coils(self):
        self.stop_all += 1
        return True


@pytest.fixture
def rig(monkeypatch, tmp_path):
    ns = ap.kur(monkeypatch, tmp_path, dongu_noop=True)
    ns.hw = _BrokenTrace()
    monkeypatch.setattr(ns.api.state, "hardware", ns.hw)
    try:
        yield ns
    finally:
        ns.geri()
        ns.c.close()


def _session_stop(ns):
    assert ns.api._stop_session_coils(range(1, 8)) == []
    return [c for c, start in ns.hw.coils if not start] == list(range(1, 8))


def _stop_without_session(ns):
    ns.api._seanssiz_durdur()
    return ns.hw.stop_all == 1


def _emergency_stop(ns):
    ns.api._emergency_stop_all("test")
    return ns.hw.stop_all >= 1


def _stop_all_command(ns):
    answer = ns.c.post("/api/hardware/command", json={"command": "stop_all_coils", "payload": {}})
    assert answer.status_code == 200, answer.text
    return ns.hw.stop_all == 1


@pytest.mark.parametrize("stop", [_session_stop, _stop_without_session, _emergency_stop, _stop_all_command])
def test_stop_goes_out_even_if_the_write_trace_cannot_be_read(rig, caplog, stop):
    caplog.set_level(logging.WARNING)
    assert stop(rig), "STOP gönderilmedi"
    assert "STM yazim izi okunamadi (hw_yazim_isareti)" in caplog.text
    assert "STM yazim izi okunamadi (son_stop_sirasi)" in caplog.text


def test_hardware_without_a_trace_is_silent(rig, monkeypatch, caplog):
    """İz bildirmeyen donanım hata değildir: günlük kirlenmez, eski anlam ("kuyruğa verildi") korunur."""
    import types

    monkeypatch.setattr(rig.api.state, "hardware", types.SimpleNamespace(son_stop_sirasi=3))
    caplog.set_level(logging.WARNING)
    assert rig.api._stm_yazim_isareti_al() is None and rig.api._stm_son_stop_sirasi_al() is None
    assert rig.api._stm_stop_porta_yazildi_mi(None, None) is True
    assert "yazim izi" not in caplog.text
