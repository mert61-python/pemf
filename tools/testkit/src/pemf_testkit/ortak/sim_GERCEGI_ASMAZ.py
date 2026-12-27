# -*- coding: utf-8 -*-
"""`test_sim_GERCEGI_ASMAZ` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

import pytest


@pytest.fixture()
def izole_sim(monkeypatch):
    """(api, live_state) — esp KAPALI, paylaşılan durum sonradan GERİ YÜKLENİR."""
    import copy

    from pemf_backend.api import api_server as api
    from pemf_backend.device import live_state

    monkeypatch.setattr(live_state, "esp_etkin", lambda: False)
    monkeypatch.setattr(api.live_state, "esp_etkin", lambda: False, raising=False)
    with api._live_state_lock:
        yedek = copy.deepcopy(api._live_state)
    try:
        yield api, live_state
    finally:
        with api._live_state_lock:
            api._live_state.clear()
            api._live_state.update(yedek)


def _yayin_kaydedicisini_bagla(monkeypatch, kaydet) -> list[str]:
    """Asıl WS yayın işlevini (`live_state._ws_broadcast_sync`) taşıyan HER modül özniteliğini `kaydet`e bağla; bağlananları döndür.

    ⚠️ D5.58 TUR 3b (çürütme 3 b8): kaydedici yalnız `api._ws_broadcast_sync` TAKMA ADINA yamanıyordu — sim STM sıcaklığını asıl işlevle
    (`live_state._ws_broadcast_sync(...)`, üretimde arayüze GİDER) yayınlasa bütün D5.58 kolları YEŞİLDİ (127 passed; ölçüldü). Artık
    `sys.modules`'taki her modülün `__dict__`'inde asıl işleve bağlı ad (ör. `pemf_backend.device.live_state`, `pemf_backend.api.api_server`, işlev içi
    `from pemf_backend.api.api_server import _ws_broadcast_sync` çağrı anında buradan çözülür) kaydediciye bağlanır — sahte EN ALT katta.
    Modül `__getattr__`'ı tetiklenmez (`__dict__` okunur). Öncül: en az `pemf_backend.device.live_state` + `pemf_backend.api.api_server` bağlandı."""
    import sys

    from pemf_backend.device import live_state

    asil = live_state._ws_broadcast_sync
    baglanan: list[str] = []
    for ad, mod in list(sys.modules.items()):
        sozluk = getattr(mod, "__dict__", None)
        if isinstance(sozluk, dict) and sozluk.get("_ws_broadcast_sync") is asil:
            monkeypatch.setattr(mod, "_ws_broadcast_sync", kaydet)
            baglanan.append(ad)
    assert {"pemf_backend.device.live_state", "pemf_backend.api.api_server"} <= set(baglanan), (
        f"aparat: yayın kaydedicisi asıl işlevin takma adlarına bağlanamadı: {baglanan}"
    )
    return baglanan


def _tek_tur(api, monkeypatch, yayin_kancasi=None) -> list[dict]:
    """Sim döngüsünü BİR TUR koştur, yayınları döndür.

    ⚠️ D1.41 (B-10.257): `time.sleep` eskiden SÜREÇ GENELİNDE `KeyboardInterrupt` fırlatan bir lambdaya
    yamanıyordu — yama penceresinde uyumaya giren HER iş parçacığı (çalışıyorsa gerçek `session-watchdog`:
    süre dolunca bobini durduran TEK yazılım mekanizması) KeyboardInterrupt ile ÖLÜYOR, sonraki testler
    watchdog'suz koşuyordu. Artık yalnız BU iş parçacığının uykusu turu bitirir; diğerleri gerçek uykuyu görür.
    Kapı: `test_KRITIK_tek_tur_yamasi_BASKA_is_parcacigini_OLDURMEZ`."""
    import threading
    import time as _gercek_time

    ana = threading.current_thread()
    gercek_uyku = _gercek_time.sleep

    def _uyku(sn):
        if threading.current_thread() is ana:
            raise KeyboardInterrupt
        return gercek_uyku(sn)

    yayinlar: list[dict] = []

    def _yayin(m):
        yayinlar.append(m)
        if yayin_kancasi:
            yayin_kancasi()

    _yayin_kaydedicisini_bagla(monkeypatch, _yayin)
    monkeypatch.setattr(_gercek_time, "sleep", _uyku)
    try:
        api._hardware_simulation_loop()
    except KeyboardInterrupt:
        pass
    finally:
        monkeypatch.setattr(_gercek_time, "sleep", gercek_uyku)
    return yayinlar
