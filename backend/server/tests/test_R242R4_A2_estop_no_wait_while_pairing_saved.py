# -*- coding: utf-8 -*-
"""R4-A.2 (istem 120 R4, 2.4.2 bağımsız incelemesi) — EŞLEŞME KAYDI DİSKE YAZILIRKEN ACİL DURDUR BEKLEMEZ (Ö.4-Y8).

KÖK: S-242.4 (2.4.2) "Eşleşmiş cihazlar" listesini açık tutan ekranda son görülme zamanlarını aralıklı olarak diske yazar (`listele` → `_yaz`:
fsync + `icacls`, ürün tavanı 10 sn) — `_kilit` ALTINDA. Kimlik ara katmanı eşleşmiş telefonun her isteğinde OLAY DÖNGÜSÜNDE
`anahtar_gecerli` → `_liste` ile aynı kilidi istiyordu → döngü durur, o anda basılan ACİL DURDUR da işlenmezdi.
SÖZLEŞME: dolu önbellek sorguda KİLİTSİZ okunur (başvuru atomik; yazım bitince yenisiyle değişir). Güvenlik AYNEN: yazım / kaldırma kilitli,
`kaldir` döndükten sonra anahtar GEÇMEZ, önbellek yokken okuma kilitli + fail-closed.
Sıra olaylarla kurulur (süre eşiği YOK): disk adımı, test bırakana dek bekletilir. GERÇEK uygulama (ASGI), gerçek ara katman, gerçek uçlar."""

from __future__ import annotations

import asyncio
import threading

import httpx
import pytest

LAN = ("192.168.137.71", 52711)
YEREL = ("127.0.0.1", 52712)
#: Hatalı üründe döngü ancak disk adımı kendiliğinden bitince açılır — test asılı kalmasın.
AZAMI_BEKLEME_S = 4.0


@pytest.fixture()
def yavas_yazim(monkeypatch):
    """`_yaz`ın ACL adımı `birak` verilene dek sürer (yavaş disk / takılan icacls); `girdi` = yazım kilidi tutuyor."""
    from pemf_backend.security import file_acl
    from pemf_backend.security import pairing as eslesme

    girdi, birak, bitti = threading.Event(), threading.Event(), threading.Event()
    gercek = file_acl.lock_down_file

    def _acl(p, **k):
        if "eslesmis_cihazlar" not in str(p) or not girdi_acik.is_set():
            return gercek(p, **k)
        girdi.set()
        birak.wait(AZAMI_BEKLEME_S)
        bitti.set()
        return True

    girdi_acik = threading.Event()
    monkeypatch.setattr(file_acl, "lock_down_file", _acl)
    monkeypatch.setattr(eslesme, "_SON_GORULME_YAZ_SN", 0.0)
    yield {"ac": girdi_acik.set, "girdi": girdi, "birak": birak, "bitti": bitti}
    birak.set()


def test_KRITIK_kayit_yazilirken_telefon_istegi_ACIL_DURDURu_BEKLETMEZ(monkeypatch, yavas_yazim):
    """MUTASYON: `_liste`deki kilitsiz önbellek okuması silinirse → ACİL DURDUR yazım bitene dek yanıt alamaz → KIRMIZI."""
    import pemf_backend.security.auth as auth
    from pemf_backend.api import api_server
    from pemf_backend.device import estop_latch
    from pemf_backend.security import pairing as eslesme

    monkeypatch.setattr(auth, "_require", True)
    anahtar, _kayit = eslesme.eslestir("telefon")
    basliklar = {"X-API-Key": anahtar}
    sonuc: dict = {}

    async def _kos():
        def istemci(adres):
            return httpx.AsyncClient(
                transport=httpx.ASGITransport(app=api_server.app, client=adres), base_url="http://t", timeout=30
            )

        async with istemci(YEREL) as ekran, istemci(LAN) as telefon:
            r = await telefon.get("/api/system/info", headers=basliklar)  # son görülme belleğe düşer → liste yazacak
            assert r.status_code == 200, r.text[:200]
            yavas_yazim["ac"]()
            liste = asyncio.create_task(ekran.get("/api/auth/eslesmis-cihazlar"))
            assert await asyncio.to_thread(yavas_yazim["girdi"].wait, 10), (
                "liste yoklaması diske yazmadı — senaryo kurulmadı"
            )
            tel = asyncio.create_task(telefon.get("/api/system/info", headers=basliklar))
            await asyncio.sleep(0)  # telefon isteği ACİL DURDUR'dan ÖNCE ara katmana girer
            acil = await ekran.post("/api/hardware/emergency_stop", json={})
            sonuc.update(durum=acil.status_code, yazim_bitmisti=yavas_yazim["bitti"].is_set())
            yavas_yazim["birak"].set()
            sonuc["liste"], sonuc["tel"] = [x.status_code for x in await asyncio.gather(liste, tel)]

    try:
        asyncio.run(_kos())
        assert estop_latch.mandalli_mi(), "ACİL DURDUR mandallanmadı"
    finally:
        estop_latch.sifirla("test R4-A.2")
    assert sonuc["yazim_bitmisti"] is False, (
        "ACİL DURDUR, eşleşme kaydının diske yazılmasını BEKLEDİ (olay döngüsü kilitte)"
    )
    assert sonuc["durum"] == 200 and sonuc["liste"] == 200 and sonuc["tel"] == 200, sonuc


def test_KRITIK_kaldirilan_cihaz_kaldir_DONDUKTEN_sonra_GECMEZ_kalan_gecer(yavas_yazim):
    """Kilitsiz okuma güvenliği gevşetmez: kaldırma yazımı sürerken kalan cihaz geçer (beklemez); `kaldir` dönünce kaldırılan GEÇMEZ."""
    from pemf_backend.security import pairing as eslesme

    a, ka = eslesme.eslestir("kaldirilacak")
    b, _kb = eslesme.eslestir("kalan")
    yavas_yazim["ac"]()
    donus: list = []
    t = threading.Thread(target=lambda: donus.append(eslesme.kaldir(ka["kimlik"])), daemon=True)
    t.start()
    assert yavas_yazim["girdi"].wait(10)
    kalan: list = []
    s = threading.Thread(target=lambda: kalan.append(eslesme.anahtar_gecerli(b)), daemon=True)
    s.start()
    s.join(AZAMI_BEKLEME_S / 2)
    assert kalan == [True] and not yavas_yazim["bitti"].is_set(), "sorgu yazım kilidini bekledi"
    yavas_yazim["birak"].set()
    t.join(10)
    assert donus == [True]
    assert eslesme.anahtar_gecerli(a) is False and eslesme.anahtar_gecerli(b) is True


def test_onbellek_YOKKEN_sorgu_diskten_KILITLE_okur_bozuk_kayitta_FAIL_CLOSED():
    """Kısa yol yalnız DOLU önbellekte: ilk sorgu diskten okur; bozuk kayıtta hiçbir anahtar geçmez."""
    from pemf_backend.security import pairing as eslesme

    anahtar, _k = eslesme.eslestir("telefon")
    p = eslesme._dosya()
    saglam = p.read_bytes()
    try:
        eslesme._sifirla_test_icin()
        assert eslesme.anahtar_gecerli(anahtar) is True
        p.write_bytes(b"{bozuk")
        eslesme._sifirla_test_icin()
        assert eslesme.anahtar_gecerli(anahtar) is False
    finally:
        p.write_bytes(saglam)
        eslesme._sifirla_test_icin()
