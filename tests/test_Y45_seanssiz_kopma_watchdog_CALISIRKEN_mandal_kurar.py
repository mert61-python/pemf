# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""Y45 (sahip, 1-C §9 S1) — STM kopması ya da firmware watchdog'u anında HERHANGİ bir bobin çalışıyorsa (seans olsun
olmasın, elle başlatılmış dahil) ACİL DURDUR MANDALI KURULUR; boştayken kurulmaz. Mandal STOP'tan ÖNCE, kapısız.

ÖLÇÜLEN KUSUR (1-C inceleme i3-F-7): kopma / watchdog `_emergency_stop_all`'a YALNIZ AKTİF STM SEANSINDA gidiyordu.
Seanssız elle sürüşte kart koptuğunda ya da watchdog düştüğünde HC sıfırlanıyor ve nesil artıyordu ama mandal KURULMUYOR,
yeni START Sıfırla'sız kabul ediliyordu (Y4: "bilinçli sıfırla olmadan hiçbir START").

Kapı: GERÇEK `HeadlessCore._set_stm_connected` / `_handle_stm_line` → GERÇEK olay veriyolu + `_register_event_bus_handlers`
→ GERÇEK `HardwareController` (`kayitci_donanim.gercek_hc`). Sıra kaydı: `estop_mandali.mandalla` ile HC STOP'u
(`on_disconnect` / `stop_all_coils`) aynı listeye yazılır.
"""

from __future__ import annotations

from pemf_testkit import kok
from pemf_testkit.ortak.Y45_seanssiz_kopma_watchdog_CALISIRKEN_mandal_kurar import _B, _sur, _watchdog_satiri, ortam
from pemf_testkit.topoloji import ESP_BOBIN

_KOK = kok()


def _mandal_stoptan_once(sira) -> bool:
    m = next(i for i, (t, _n) in enumerate(sira) if t == "mandal")
    s = next(i for i, (t, _n) in enumerate(sira) if t == "stop")
    return m < s


def test_KRITIK_seanssiz_elle_suruste_STM_kopmasi_mandal_kurar_STOPtan_ONCE(ortam):
    o = ortam
    _sur(o)
    o.core._set_stm_connected(False)
    assert o.mandal.mandalli_mi() is True, "seanssiz surus sirasinda STM koptu ama mandal KURULMADI (Y45)"
    assert _mandal_stoptan_once(o.sira), f"mandal STOP'tan SONRA kuruldu: {o.sira}"
    # Kart geri gelince yeni START Sıfırla'sız GEÇMEZ (Y4).
    o.core._set_stm_connected(True)
    assert o.hc.update_coil(_B, 100.0, 40.0, 0.0, 5, start=True) is False, "mandalliyken START kabul edildi"
    o.mandal.sifirla("operator")
    assert o.hc.update_coil(_B, 100.0, 40.0, 0.0, 5, start=True) is True, "Sifirla sonrasi yeni START reddedildi"


def test_KRITIK_seanssiz_elle_suruste_firmware_watchdog_mandal_kurar_STOPtan_ONCE(ortam):
    o = ortam
    _sur(o)
    o.core._handle_stm_line(_watchdog_satiri(), None)
    assert o.mandal.mandalli_mi() is True, "seanssiz surus sirasinda watchdog dustu ama mandal KURULMADI (Y45)"
    assert _mandal_stoptan_once(o.sira), f"mandal STOP'tan SONRA kuruldu: {o.sira}"
    assert o.hc.update_coil(_B, 100.0, 40.0, 0.0, 5, start=True) is False, "mandalliyken START kabul edildi"


def test_KRITIK_yalniz_ESP_slotu_calisirken_kopma_da_mandal_kurar(ortam):
    """ "HERHANGİ bir bobin": STM bobinleri boşta, ESP slotu canlı durumda çalışıyor."""
    o = ortam
    with o.ls._live_state_lock:
        o.ls._live_state["coils"][ESP_BOBIN - 1]["running"] = True
    o.core._set_stm_connected(False)
    assert o.mandal.mandalli_mi() is True


def test_KARSIT_bostayken_kopma_ve_watchdog_mandal_KURMAZ(ortam):
    o = ortam
    o.core._set_stm_connected(False)
    assert o.mandal.mandalli_mi() is False, "bostayken kartin cikip takilmasi mandal kurdu (Y45: kurmamali)"
    o.core._set_stm_connected(True)
    o.core._handle_stm_line(_watchdog_satiri(), None)
    assert o.mandal.mandalli_mi() is False, "bostayken watchdog mandal kurdu"
    assert o.hc.update_coil(_B, 100.0, 40.0, 0.0, 5, start=True) is True


def test_KRITIK_calisan_bobin_durumu_OKUNAMAZSA_kopmada_mandal_KURULUR(ortam, monkeypatch):
    """1-E incelemesi (i-2.1): `_herhangi_bobin_calisiyor` durumu okuyamazsa ÇALIŞIYOR saymalı (fail-safe: yanlış mandalın
    bedeli bir Sıfırla, kaçan mandal Y4'ü deler). "Okunamazsa çalışmıyor" mutantı mevcut 26 dosyada 295/295 YEŞİL kalıyordu."""

    class _OkunamayanHC:
        @property
        def coils_state(self):
            raise RuntimeError("bobin durumu okunamadi (aparat)")

        def on_disconnect(self):
            return True

        def stop_all_coils(self):
            return True

    o = ortam
    monkeypatch.setattr(o.api.state, "hardware", _OkunamayanHC())
    o.core._set_stm_connected(False)
    assert o.mandal.mandalli_mi() is True, "calisan bobin durumu okunamadi ve mandal KURULMADI (fail-open)"
