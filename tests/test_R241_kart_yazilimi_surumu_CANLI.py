# -*- coding: utf-8 -*-
"""İstem 110 R1 (tezgâh 09-12, sahip: "DDS v2.6 / uyum satırı nerede?") — kart yazılımı SÜRÜMÜ canlı durumda (`stmUyum.surum`).

ÖLÇÜLEN KUSUR: 2.4.0 arayüzü kart yazılımı sürümünü HİÇBİR yerde göstermiyordu (uyum bandı yalnız UYUMSUZken); çekirdek kartın
kimliğini (banner / Y68 kimlik yanıtı) okuyor ama `hardware.stm.uyum` olayı ve canlı durum sürümü taşımıyordu; uyum kararı aynı kalıp
sürüm değişince (ör. v2.6 → v2.7 yakma) olay hiç yayınlanmıyordu. Düzeltme (yalnız-ek): olay + canlı durum `surum` (kartın beyanı,
ör. "DDS v2.3"; kimlik yoksa ""), değişim denetimi sürümü de kapsar. Ayarlar › Sistem Bilgisi bunu "Kart yazılımı" satırında gösterir.
Kapı: GERÇEK `HeadlessCore` uyum kararı (TD1 düzeneği) + GERÇEK `api_server._handle_backend_event` → `live_state`.
"""

from __future__ import annotations

from test_TD1_kart_paket_uyumu_Y68 import (  # noqa: F401 — düzenek (fikstür)
    YENI_KIMLIK,
    _besle,
    _uyum_olaylari,
    cekirdek,
)


def test_KRITIK_uyum_olayi_kartin_SURUMUNU_tasir(cekirdek):  # noqa: F811
    _besle(cekirdek, YENI_KIMLIK)
    son = _uyum_olaylari(cekirdek)[-1]
    assert son["uyumlu"] is True and son["surum"] == "DDS v2.3", son
    assert cekirdek.stm_uyum_surum == "DDS v2.3"


def test_KRITIK_ayni_uyumda_SURUM_degisince_olay_yeniden_yayinlanir(cekirdek):  # noqa: F811
    _besle(cekirdek, YENI_KIMLIK)
    once = len(_uyum_olaylari(cekirdek))
    _besle(cekirdek, YENI_KIMLIK.replace("DDS v2.3", "DDS v2.6"))
    olaylar = _uyum_olaylari(cekirdek)
    assert len(olaylar) == once + 1 and olaylar[-1]["uyumlu"] is True and olaylar[-1]["surum"] == "DDS v2.6"
    _besle(cekirdek, YENI_KIMLIK.replace("DDS v2.3", "DDS v2.6"))  # aynı kimlik → olay YOK (değişmediyse yayınlamaz)
    assert len(_uyum_olaylari(cekirdek)) == once + 1


def test_KARSIT_kimlik_okunamazsa_surum_BOS(cekirdek):  # noqa: F811
    cekirdek._stm_kimligi_okunamadi()
    assert _uyum_olaylari(cekirdek)[-1]["surum"] == ""


def test_KRITIK_canli_durum_surumu_tasir_eski_olay_bos_surum(monkeypatch):
    from servers import api_server as api
    from servers import live_state

    monkeypatch.setattr(live_state, "_ws_broadcast_sync", lambda m: None)
    monkeypatch.setitem(live_state._live_state, "stmUyum", None)

    class _Olay:
        event_type = "hardware.stm.uyum"
        data = {"uyumlu": True, "kod": None, "sebep": "", "mesaj": "", "surum": "DDS v2.6"}

    api._handle_backend_event(_Olay())
    assert live_state._build_ws_snapshot()["stmUyum"]["surum"] == "DDS v2.6"
    _Olay.data = {"uyumlu": None, "kod": "FW-KIMLIK", "sebep": "x", "mesaj": "y"}  # sürüm alanı olmayan (eski) olay
    api._handle_backend_event(_Olay())
    assert live_state._build_ws_snapshot()["stmUyum"]["surum"] == ""
