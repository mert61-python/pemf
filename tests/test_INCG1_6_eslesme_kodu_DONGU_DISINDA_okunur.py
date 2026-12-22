"""INC-G1-6 (R243 erken inceleme `ZINCIR/R243/inceleme/G1.md`, Y582 · D:G2a) — `/api/health` ve `/api/system/info` eşleştirme
kodunu olay döngüsü DIŞINDA okur.

R4-A.3 (01a4147c) ile `path_utils.get_pairing_code` PermissionError'da `time.sleep` ile 50 kez yeniden deniyor (Windows'ta
≈ 0,8 sn'ye dek). İki `async def` uç bunu olay döngüsünde doğrudan çağırıyordu → o sürede aynı döngüdeki ACİL DURDUR
(`/api/hardware/emergency_stop`), `/api/session/stop` ve WS yayınları da bekliyordu. `auth_router._eslesmis_cihazlar` zaten
`asyncio.to_thread(get_pairing_code)` kullanıyor; iki uç da öyle (A-8 / A-9 ilkesi).
"""

import asyncio

import pytest
from fastapi.testclient import TestClient

YEREL = ("127.0.0.1", 52611)


def _kod_okuyucu(kayit: list):
    def _oku():
        try:
            asyncio.get_running_loop()
            kayit.append("OLAY_DONGUSU")
        except RuntimeError:
            kayit.append("is_parcacigi")
        return "ABCD2345"

    return _oku


@pytest.mark.parametrize("uc", ["/api/health", "/api/system/info"])
def test_eslesme_kodu_olay_dongusunde_OKUNMAZ_ve_ekrana_yine_gelir(uc, monkeypatch):
    from servers import api_server
    from utils import path_utils

    kayit: list = []
    monkeypatch.setattr(path_utils, "get_pairing_code", _kod_okuyucu(kayit))

    yanit = TestClient(api_server.app, client=YEREL, raise_server_exceptions=False).get(uc)

    assert yanit.status_code == 200
    assert kayit == ["is_parcacigi"], (
        f"{uc}: get_pairing_code olay döngüsünde çağrıldı ({kayit}) — PermissionError beklemesi ACİL DURDUR'u bekletir"
    )
    assert yanit.json()["pairingCode"] == "ABCD2345", "cihazın kendi ekranı kodu yine almalı"


@pytest.mark.parametrize("uc", ["/api/health", "/api/system/info"])
def test_kod_okunamazsa_alan_None_uc_yine_200(uc, monkeypatch):
    from servers import api_server
    from utils import path_utils

    def _patla():
        raise OSError("okunamadı")

    monkeypatch.setattr(path_utils, "get_pairing_code", _patla)
    yanit = TestClient(api_server.app, client=YEREL, raise_server_exceptions=False).get(uc)
    assert yanit.status_code == 200
    assert yanit.json()["pairingCode"] is None
