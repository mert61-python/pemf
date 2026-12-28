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


@pytest.fixture(autouse=True)
def _son_bilinen_kod_yok(monkeypatch):
    """DS-14: okunamayan kodun yerine SON BİLİNEN kod gösterilir; buradaki sözleşme "hiç okunmadıysa kod yok" → her test boş başlar."""
    from pemf_backend.api import system_router

    monkeypatch.setattr(system_router, "_eslesme_son", (-1, None))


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
    from pemf_backend.api import api_server
    from pemf_backend.common import path_utils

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
    from pemf_backend.api import api_server
    from pemf_backend.common import path_utils

    def _patla():
        raise OSError("okunamadı")

    monkeypatch.setattr(path_utils, "get_pairing_code", _patla)
    yanit = TestClient(api_server.app, client=YEREL, raise_server_exceptions=False).get(uc)
    assert yanit.status_code == 200
    assert yanit.json()["pairingCode"] is None


@pytest.mark.parametrize("uc", ["/api/health", "/api/system/info"])
def test_INCD28_ASILI_kod_okumasi_ORTAK_havuzu_tuketmez_TEK_ucus_SURE_siniri(uc, monkeypatch):
    """INC-D-28 (erken inceleme D-G2a INCG16): INC-G1-6 okumayı ortak `asyncio.to_thread` havuzuna bağlamıştı → asılı diskte
    her sağlık yoklaması bir havuz işçisini sonsuza dek tutar (havuz tükenince öteki `to_thread` kullanıcıları da bekler). İSTENEN:
    `_saglik_db_durumu_dongu_disi` deseni — tek uçuşlu daemon + süre sınırı; sınırda `pairingCode` None, uç yine 200."""
    import threading
    import time
    from concurrent.futures import ThreadPoolExecutor

    from pemf_backend.api import api_server
    from pemf_backend.common import path_utils

    birak = threading.Event()
    sayac: list = []

    def _asili():
        sayac.append(1)
        birak.wait(15)
        return "ABCD2345"

    monkeypatch.setattr(path_utils, "get_pairing_code", _asili)
    try:
        t0 = time.monotonic()
        with ThreadPoolExecutor(6) as ex:
            yanitlar = list(
                ex.map(
                    lambda _: TestClient(api_server.app, client=YEREL, raise_server_exceptions=False).get(uc), range(6)
                )
            )
        gecen = time.monotonic() - t0
        assert all(y.status_code == 200 for y in yanitlar), [y.status_code for y in yanitlar]
        assert all(y.json()["pairingCode"] is None for y in yanitlar), "asılı okumada kod uyduruldu"
        assert len(sayac) == 1, f"asılı okuma {len(sayac)} kez başlatıldı (her yoklama bir işçi tutuyor)"
        assert gecen < 8.0, f"{gecen:.1f} sn — süre sınırı yok"
    finally:
        birak.set()
    # INC-D-47 (G5S-INCD28-T1): sabit 0,2 sn uyku yerine asılı okumanın geleceği KAPANANA dek bekle — yükte okuyucu iş parçacığı geç
    # zamanlanırsa taze istek uçuştaki ESKİ geleceği yeniden kullanıyor, `len(sayac) == 2` sahte kırmızı oluyordu (ürün doğru).
    from pemf_backend.api import system_router as _sr

    _son = time.monotonic() + 10.0
    while _sr._eslesme_ucusta is not None and not _sr._eslesme_ucusta.done() and time.monotonic() < _son:
        time.sleep(0.01)
    taze = TestClient(api_server.app, client=YEREL, raise_server_exceptions=False).get(uc)
    assert taze.json()["pairingCode"] == "ABCD2345", "okuma bitince sonraki yoklama taze kodu almalı"
    assert len(sayac) == 2


def test_INCD28_okuyucu_SystemExit_firlatsa_da_gelecek_SONUCLA_kapanir_kod_None(monkeypatch):
    """Okuyucu iş parçacığı `Exception` dışı bir şey fırlatsa (kapanışta SystemExit) da gelecek SONUÇLA (None) kapanır — istisna
    bekleyen uca taşınmaz (taşınsaydı `except Exception` onu yakalamaz, istek / olay döngüsü düşerdi)."""
    from pemf_backend.api import system_router
    from pemf_backend.common import path_utils

    def _cikis():
        raise SystemExit("kapanış")

    monkeypatch.setattr(path_utils, "get_pairing_code", _cikis)
    monkeypatch.setattr(system_router, "_eslesme_ucusta", None)
    try:
        sonuc = asyncio.run(system_router._eslesme_kodu_dongu_disi(sinir_sn=2.0))
    except BaseException as hata:  # noqa: B036 — SystemExit'in uca taşınması TAM OLARAK sınanan kusur
        raise AssertionError(f"okuyucunun {hata!r} istisnası bekleyen uca taşındı") from None
    assert sonuc is None
