# -*- coding: utf-8 -*-
"""INC-E-31 (1) (Y665, R4a-8 R4a8-1 / VG-2) — `/api/auth/eslesmis-cihazlar` eşleştirme kodunu hâlâ ORTAK `asyncio.to_thread` havuzundan
okuyordu. INC-D-28 yalnız `/api/health` ve `/api/system/info`'yu tek uçuşlu daemon'a (`system_router._eslesme_kodu_dongu_disi`) bağladı;
`EslesmisCihazlarKarti` bu ucu cihazın ekranında 5 sn'de bir çağırır → asılı diskte her yoklama bir havuz işçisini sonsuza dek tutar
(havuz tükenince öteki `to_thread` kullanıcıları — ACİL DURDUR yolundaki yazımlar dahil — bekler).
KURAL: aynı tek uçuşlu okuma + süre sınırı; sınırda / hatada `kod` alanı YOK (liste AYNEN döner, kod uydurulmaz); okuma bitince taze kod.
GERÇEK: uç (TestClient, yerel = cihazın kendi ekranı), `pemf_backend.security.eslesme` listesi (conftest veri kökü), tek uçuşlu okuyucu. Sahte: yalnız
`get_pairing_code` (asılı / sayaçlı).
"""

from __future__ import annotations

import threading
import time
from concurrent.futures import ThreadPoolExecutor

import pytest
from fastapi.testclient import TestClient

YEREL = ("127.0.0.1", 52712)
UC = "/api/auth/eslesmis-cihazlar"


@pytest.fixture(autouse=True)
def _son_bilinen_kod_yok(monkeypatch):
    """DS-14: okunamayan kodun yerine SON BİLİNEN kod gösterilir; buradaki sözleşme "hiç okunmadıysa kod yok" → her test boş başlar."""
    from pemf_backend.api import system_router

    monkeypatch.setattr(system_router, "_eslesme_son", (-1, None))


def test_KRITIK_INCE31_ASILI_kod_okumasi_ORTAK_havuzu_tuketmez_TEK_ucus_liste_yine_doner(monkeypatch):
    from pemf_backend.api import api_server, system_router
    from pemf_backend.common import path_utils

    birak = threading.Event()
    sayac: list = []

    def _asili():
        sayac.append(1)
        birak.wait(15)
        return "ABCD2345"

    monkeypatch.setattr(path_utils, "get_pairing_code", _asili)
    monkeypatch.setattr(system_router, "_eslesme_ucusta", None)
    try:
        t0 = time.monotonic()
        with ThreadPoolExecutor(6) as ex:
            yanitlar = list(
                ex.map(
                    lambda _: TestClient(api_server.app, client=YEREL, raise_server_exceptions=False).get(UC), range(6)
                )
            )
        gecen = time.monotonic() - t0
        assert all(y.status_code == 200 for y in yanitlar), [y.status_code for y in yanitlar]
        assert all("cihazlar" in y.json() and "kod" not in y.json() for y in yanitlar), (
            "asılı okumada kod uyduruldu / liste düştü"
        )
        assert len(sayac) == 1, (
            f"asılı okuma {len(sayac)} kez başlatıldı (her 5 sn'lik yoklama bir havuz işçisi tutuyor)"
        )
        assert gecen < 8.0, f"{gecen:.1f} sn — süre sınırı yok"
    finally:
        birak.set()
    # INC-E-34 (3) (Y679, erken inceleme E-G5b-5 X-1 ↔ INC-D-47): sabit 0,2 sn uyku yerine asılı okumanın geleceği KAPANANA dek bekle —
    # yükte okuyucu iş parçacığı geç zamanlanırsa taze istek uçuştaki ESKİ geleceği yeniden kullanır, `len(sayac) == 2` sahte kırmızı olurdu
    # (ürün doğru). D:G6a INCG1_6'da aynı tek uçuşlu geleceği paylaşan deseni düzeltmişti; bu kopya ona ulaşmıyordu.
    son = time.monotonic() + 10.0
    while (
        system_router._eslesme_ucusta is not None
        and not system_router._eslesme_ucusta.done()
        and time.monotonic() < son
    ):
        time.sleep(0.01)
    taze = TestClient(api_server.app, client=YEREL, raise_server_exceptions=False).get(UC).json()
    assert taze.get("kod") == "ABCD2345", (
        "okuma bitince sonraki yoklama taze kodu almalı (TE-8: ekran güncel kodu buradan alır)"
    )
    assert len(sayac) == 2


def test_KARSIT_INCE31_kod_okunamazsa_alan_YOK_liste_AYNEN(monkeypatch):
    from pemf_backend.api import api_server, system_router
    from pemf_backend.common import path_utils

    def _patla():
        raise OSError("okunamadı")

    monkeypatch.setattr(path_utils, "get_pairing_code", _patla)
    monkeypatch.setattr(system_router, "_eslesme_ucusta", None)
    y = TestClient(api_server.app, client=YEREL, raise_server_exceptions=False).get(UC)
    assert y.status_code == 200
    assert "cihazlar" in y.json() and "kod" not in y.json()
