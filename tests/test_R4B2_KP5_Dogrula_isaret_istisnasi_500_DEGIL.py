# -*- coding: utf-8 -*-
"""R4-B.2 (istem 120 R2 · 2.4.1 R4 mercek B) — KP5 DOĞRULA: İŞARET POZU İSTİSNASI 500 DEĞİL, EYLEM SÖYLEYEN İLETİ.

KUSUR: KA KP5 Doğrula her basışta kabin işaret pozunu tazeler (`kabin_isaret_konumu.guncelle`); `guncelle` yalnız kilit-meşgul ve tanım /
iç-parametre / yazım OSError'larını yakalıyor, çözücü (`poz_coz` / `kal_kur` / `undistort`) istisnası dışarı çıkıyordu → Doğrula
(plaka ızgarası, KP1 / KP2 geri bildirimi, kalibrasyon sihirbazı) "Sunucu hatası (beklenmeyen)" 500 — KP5 öncesi bu yardımcı adım yoktu,
Doğrula çalışırdı. `surus_karesi` / `kameradan_dene` aynı çağrıyı zaten sarıyor.
SÖZLEŞME: istisna Doğrula karesini düşürmez (plaka ızgarası son kayıtlı kabin konumuyla işlenir), yanıt `isaret.neden = "hata"` + istek
dilinde EYLEM metni ("İşaretleri denetle"; sürerse yeniden başlat) döner, günlüğe iz + kaybedilen yetenek (KÖR handler değil). GERÇEK uç,
GERÇEK tezgâh karesi (KA fikstürü); sahte yalnız EN ALT katta (çözücü `_guncelle` istisna atar).
"""

from __future__ import annotations

import base64
import logging

import cv2
import pytest

from pemf_testkit import i18n_yardimci as iy
from pemf_testkit import ka_fikstur_yardimci as fy


def _kare():
    b = fy.kare(fy.DOGRU[0])
    return b if b.shape[1] == 1920 else cv2.resize(b, (1920, 1080))


@pytest.fixture
def ortam(monkeypatch, tmp_path):
    import pemf_backend.ai.ai_pro_hedef as hedef
    import pemf_backend.api.settings_router as sr
    from fastapi.testclient import TestClient
    from pemf_backend.api import api_server as apis
    from pemf_backend.cabin import kabin_isaret_konumu as kik
    from pemf_backend.cabin import kabin_kamerasi as kk

    monkeypatch.setenv("PEMF_ARASTIRMA_AIPRO", "1")
    monkeypatch.setattr(hedef, "duzlem_veri_koku", lambda: tmp_path)
    monkeypatch.setattr(sr, "_ai_kamerasi_mesgul", lambda: False)
    monkeypatch.setattr(kk, "secili_kamera", lambda: {"indeks": 0, "kimlik": None, "kaynak": "ayar"})
    _ok, t = cv2.imencode(".jpg", _kare())
    b64 = base64.b64encode(t.tobytes()).decode()
    monkeypatch.setattr(
        kk,
        "kare_al",
        lambda *a, **k: {"indeks": 0, "kimlik": None, "genislik": 1920, "yukseklik": 1080, "image_base64": b64},
    )
    return TestClient(apis.app, raise_server_exceptions=False), kik


@pytest.mark.parametrize("istisna", [ValueError("poz çözülemedi"), RuntimeError("cv2 solvePnP")])
@pytest.mark.parametrize("dil", ["tr", "en"])
def test_KRITIK_isaret_cozucu_istisnasi_Dogrula_karesini_DUSURMEZ_eylem_soyler(
    ortam, monkeypatch, caplog, istisna, dil
):
    c, kik = ortam

    def _at(*a, **k):
        raise istisna

    monkeypatch.setattr(kik, "_guncelle", _at)
    with caplog.at_level(logging.WARNING):
        r = c.post("/api/ai/pro/kalibrasyon/kare", json={}, headers={"Accept-Language": dil, "X-PEMF-Dil": dil})
    assert r.status_code == 200, f"Doğrula karesi işaret istisnasında düştü: {r.status_code} {r.text[:300]}"
    g = r.json()
    assert g["kareKimligi"] and g["image_base64"], "kare dönmedi"
    assert "plaka" in g and isinstance(g["plaka"].get("bulundu"), bool), f"plaka ızgarası işlenmedi: {g.get('plaka')}"
    beklenen = iy.katalog("sunucu", dil)["ai.kalibrasyon.isaret.neden.hata"]
    assert g["isaret"] == {"gecerli": False, "neden": "hata", "eylem": beklenen, "yazildi": False}, g["isaret"]
    kayit = [k for k in caplog.records if "işaret pozu tazelenemedi" in k.getMessage()]
    assert kayit and kayit[0].exc_info and kayit[0].exc_info[1] is istisna, "günlükte iz (exc_info) yok — KÖR handler"
    assert "son kayıtlı" in kayit[0].getMessage(), "günlük kaybedilen yeteneği söylemiyor"


def test_KARSIT_isaret_cozumu_basariliysa_ozet_AYNEN(ortam, monkeypatch):
    c, kik = ortam
    ozet = {"gecerli": True, "neden": None, "eylem": None, "yazildi": False, "gorunen": 9, "toplam": 9}
    monkeypatch.setattr(kik, "_guncelle", lambda *a, **k: dict(ozet))
    g = c.post("/api/ai/pro/kalibrasyon/kare", json={}).json()
    assert g["isaret"]["gecerli"] is True and g["isaret"]["neden"] is None and g["isaret"]["gorunen"] == 9, g["isaret"]


def test_eylem_metni_gercek_dugmeyi_ve_yeniden_baslatmayi_soyler():
    for dil, dugme in (("tr", "İşaretleri denetle"), ("en", "Check markers")):
        m = iy.katalog("sunucu", dil)["ai.kalibrasyon.isaret.neden.hata"]
        assert f"'{dugme}'" in m and dugme in iy.katalog("arayuz", dil).values(), f"{dil}: {m}"
