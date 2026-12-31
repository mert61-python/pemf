# -*- coding: utf-8 -*-
"""2-E incelemesi A-8 + A-9 (S-E2I.10) — sağlık ucu ve `recovery-status` tedavi DB'si G/Ç'sini olay döngüsünde YAPMAZ (Ö.4-Y8).

ÖLÇÜLEN KUSUR: `GET /api/health` (auth-muaf, arayüz ve launcher sık yoklar) `get_treatment_db(_app_data_dir())` (ilk çağrıda DB kurulumu:
`mkdir` + `sqlite3.connect` + şema) ve `_kayit_db_hazir()`ı, `GET /api/system/recovery-status` tedavi DB'si okumasını ve kod dosyası izini
OLAY DÖNGÜSÜNDE yapıyordu. Veri kökü asılı bir ağ sürücüsündeyse (ya da SQLite dosya açılışı takılırsa) döngü donar, ACİL DURDUR bekler.
Düzeltme: sağlık DB durumu C02 / E2-3.10 kalıbı — TEK-UÇUŞLU daemon iş parçacığı + `shield(wrap_future)` + süre sınırı (ortak havuzu
TÜKETMEZ: N eşzamanlı yoklama tek sorgu); süre dolarsa son tamamlanan sonuç, yoksa dürüst "yanıt vermiyor". `recovery-status` `to_thread`.
ÖLÇÜM: tek PAYLAŞILAN olay döngüsü (httpx ASGITransport), GERÇEK `HardwareController`; arıza EN ALT katta: test kökündeki dosyalar için
`sqlite3.connect` test bırakana dek takılır, sonra G/Ç hatası verir (asılı ağ sürücüsü benzetimi; WAL'da kilitçi EXCLUSIVE alamadığından kilit yerine bu kat).
"""

from __future__ import annotations

import asyncio
import sqlite3
import threading
import time

import pytest

from pemf_testkit import ai_pro_rig as ap
from pemf_testkit.time_limit import DUZENEK_SN, bekle, en_kisa

ASILI_SN = 10.0  # yanıt takılan bağlantıyı beklerse bu kadar sürer; beklemiyorsa test yanıt gelince bırakır


@pytest.fixture
def o(monkeypatch, tmp_path):
    from pemf_testkit.recorder_hardware import gercek_hc

    ns = ap.kur(monkeypatch, tmp_path)
    try:
        with gercek_hc() as hc:
            monkeypatch.setattr(ns.api.state, "hardware", hc)
            ns.hc = hc
            yield ns
    finally:
        getattr(ns, "birak", threading.Event()).set()
        ns.geri()


def _asili_kok(o, monkeypatch, tmp_path):
    """Veri kökü `tmp/asili`: oradaki her `sqlite3.connect` `birak` verilene dek takılır ve G/Ç hatası verir (öteki DB'ler — ACİL DURDUR yolu
    dahil — gerçek bağlantıyla sürer). `n` takılan, `biten` takılması sona eren çağrıları sayar: yanıt geldiğinde `biten` 0 ise yanıt
    takılan bağlantıyı BEKLEMEDİ. `yeniden()` sonraki deneme için takılmayı baştan kurar."""
    kok = tmp_path / "asili"
    kok.mkdir()
    orj = sqlite3.connect
    sayac = {"n": 0, "biten": 0, "birak": threading.Event(), "bitti": threading.Event()}
    o.birak = sayac["birak"]

    def _connect(yol, *a, **k):
        if str(yol).startswith(str(kok)):
            sayac["n"] += 1
            sayac["birak"].wait(ASILI_SN)
            sayac["biten"] += 1
            sayac["bitti"].set()
            raise sqlite3.OperationalError("disk I/O error (asili ag surucusu — aparat)")
        return orj(yol, *a, **k)

    monkeypatch.setattr(sqlite3, "connect", _connect)
    monkeypatch.setattr(o.api, "_app_data_dir", lambda: kok)

    def _yeniden():
        sayac.update(n=0, biten=0)
        sayac["birak"].clear()
        sayac["bitti"].clear()

    sayac["yeniden"] = _yeniden
    return sayac


def _istemci(o):
    import httpx

    return httpx.AsyncClient(
        transport=httpx.ASGITransport(app=o.api.app, client=("127.0.0.1", 50177)), base_url="http://cihaz", timeout=30
    )


def test_KRITIK_saglik_ve_recovery_yoklamalari_ASILI_DBde_beklerken_ACIL_DURDUR_gecikmez(o, monkeypatch, tmp_path):
    """MUTASYON: sağlık DB durumu yeniden satır içi → KIRMIZI; recovery-status satır içi → KIRMIZI."""
    sayac = _asili_kok(o, monkeypatch, tmp_path)

    async def _s():
        async with _istemci(o) as c:
            cagri = o.hc.stop_all_cagri
            t0 = time.monotonic()  # ⚠️ istekler kuyruğa girmeden ÖNCE (Ö.4-Y8 kapısının dersi)
            yoklamalar = [asyncio.create_task(c.get("/api/health")) for _ in range(10)]
            yoklamalar += [asyncio.create_task(c.get("/api/system/recovery-status")) for _ in range(3)]
            acil = asyncio.create_task(c.post("/api/hardware/emergency_stop"))
            r = await acil
            sure = time.monotonic() - t0
            beklenen, stop = sayac["biten"], o.hc.stop_all_cagri - cagri
            sayac["birak"].set()
            for t in yoklamalar:
                await t
            return r, sure, beklenen, stop

    def _dene():
        sayac["yeniden"]()
        r, sure, beklenen, stop = asyncio.run(_s())
        sayac["bitti"].wait(DUZENEK_SN)
        assert sayac["n"] >= 1, "aparat: asılı bağlantı hiç denenmedi (uç DB'ye dokunmadı mı?)"
        assert r.status_code == 200 and stop >= 1, f"ACİL DURDUR çalışmadı: {r.status_code} stop={stop}"
        assert beklenen == 0, "ACİL DURDUR yanıtı, yoklamaların takıldığı veritabanını bekledi (Ö.4-Y8)"
        return sure

    sure = en_kisa(_dene, 1.0, 3)
    assert sure < 1.0, (
        f"sağlık / recovery-status yoklamaları asılı DB'de beklerken ACİL DURDUR {sure:.2f} sn bekledi (Ö.4-Y8)"
    )


def test_KRITIK_saglik_ASILI_DBde_SURE_SINIRLI_ve_TEK_UCUS(o, monkeypatch, tmp_path):
    """10 eşzamanlı sağlık yoklaması: her biri süre sınırında döner (asılı sorguyu beklemez) ve asılı sorgu TEK kez başlar
    (ortak havuz tükenmez). Durum dürüst: dbReady BİLİNMİYOR (null) + neden — `false` DEĞİL: launcher güncelleme sonrası tek istekte
    `dbReady == false` görürse güncellemeyi GERİ ALIR (yavaş ama sağlam açılış yanlışlıkla geri alınırdı); null = bilinmiyor → normal onay.
    MUTASYON: tek-uçuş yok → KIRMIZI; süre dolunca `false` / `true` → KIRMIZI."""
    from pemf_backend.api import system_router as sr

    sayac = _asili_kok(o, monkeypatch, tmp_path)
    # ⚠️ Ölçüt SORGU sayısı (her sorgu kendi iş parçacığında): `connect` sayacı kör kalıyordu — `get_treatment_db`'nin kayıt kilidi
    # sorguları sıraya sokar, ölçüm anında yalnız ilki `connect`e ulaşmıştır (tek-uçuşsuz mutant YEŞİL kaldı — ölçüldü).
    orj = sr._saglik_db_durumu
    sorgu = {"n": 0}

    def _say(_api):
        sorgu["n"] += 1
        return orj(_api)

    monkeypatch.setattr(sr, "_saglik_db_durumu", _say)

    async def _s():
        async with _istemci(o) as c:
            t0 = time.monotonic()
            yanitlar = await asyncio.gather(*[c.get("/api/health") for _ in range(10)])
            sure, beklenen = time.monotonic() - t0, sayac["biten"]
            sayac["birak"].set()
            return yanitlar, sure, beklenen

    def _dene():
        sayac["yeniden"]()
        sorgu["n"] = 0
        yanitlar, sure, beklenen = asyncio.run(_s())
        sayac["bitti"].wait(DUZENEK_SN)
        assert bekle(lambda: sr._saglik_db_ucusta[1].done()), "aparat: önceki sorgu bitmedi"
        assert all(y.status_code == 200 for y in yanitlar)
        assert sayac["n"] >= 1 and beklenen == 0, "sağlık yoklaması asılı DB sorgusunu bekledi"
        assert sorgu["n"] == 1, (
            f"asılı DB sağlık sorgusu {sorgu['n']} kez başladı — tek-uçuş yok (iş parçacığı / havuz tükenir)"
        )
        g = yanitlar[0].json()
        assert g["dbReady"] is None and "yanıt vermiyor" in (g["dbSebep"] or ""), (
            f"asılı DB'de sağlık 'bilinmiyor' (null + neden) demiyor: {g.get('dbReady')!r} {g.get('dbSebep')!r}"
        )
        return sure

    sure = en_kisa(_dene, 3.5, 3)
    assert sure < 3.5, f"sağlık yoklaması kendi 2,5 sn'lik sınırında dönmedi ({sure:.2f} sn)"


def test_KARSIT_saglikli_DBde_saglik_GERCEK_durumu_soyler(o):
    from pemf_backend.api import system_router as sr

    sr._saglik_db_durumu(
        o.api
    )  # ilk açılış (tablolar kurulur) yavaş makinede ucun 2,5 sn'sini aşar; burada ölçülen o değil

    async def _s():
        async with _istemci(o) as c:
            return await c.get("/api/health")

    g = asyncio.run(_s()).json()
    assert g["dbReady"] is True and isinstance(g["atRestEncrypted"], bool), g
