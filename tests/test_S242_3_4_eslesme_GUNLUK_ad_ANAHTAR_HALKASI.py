# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""S-242.3 / S-242.4 / TE-2 / TE-13 (saha 11-12 + tezgâh 15-12) — eşleşme günlüğü, cihaz adı, son görülme, anahtar halkası kimliği.

KÖK (TE-2, istem 120 R1 — kanıt zinciri `DENETIM\\YAYIN-242.md` R1 S-242.3): telefon anahtarı TEK yuvada saklıyordu → B ile eşleşmek A'nın
anahtarını eziyordu (12-01 PC → 09-12 17:26 LattePanda eşleşmesi → 11-12 11:56 PC 401 → 12:01 PC eşleşmesi → 15-12 20:16 LattePanda 401).
Backend ve paket güncellemesi anahtarı GEÇERSİZ KILMIYOR — burada "güncelleme taklidi" bunu kanıtlar; düzeltme telefonda (anahtar halkası,
jest `anahtarHalkasi.S242_3.TE2.test.ts`) ve takas yanıtı anahtarın sahibini söyler (`deviceId`).
SÖZLEŞME:
  (e) başarılı eşleşme INFO "Eşleştirildi: <kısa kimlik> <ad>" — anahtar / özet / kod YAZILMAZ;
  S-242.4 istemcinin `ad`ı YALNIZ geçerliyse saklanır (metin, 1–64, denetim / biçim karakteri yok) — değilse eski davranış (User-Agent);
  eşleşme ad yüzünden REDDEDİLMEZ; TE-13 liste `sonGorulme` taşır (bellek; istek yolunda disk YOK; diske aralıklı); (f) kayıt SİLİNMEZ.
GERÇEK: uygulama (TestClient), `pemf_backend.security.eslesme` (geçici veri kökü) — LE1 düzeneği. Sahte yalnız EN ALTTA (kod değeri, cihaz kimliği).
"""

from __future__ import annotations

import hashlib
import logging

import pytest

from pemf_testkit.ortak.LE1_LAN_YALNIZ_eslestirilmis_cihaz_Y329 import (  # noqa: F401  LE1 düzeneği
    KOD,
    LAN,
    LAN2,
    YEREL,
    o,
)


def _takas(o, ad=None, adres=LAN, ua="okhttp/4.12.0"):  # noqa: F811
    govde = {"code": KOD} if ad is None else {"code": KOD, "ad": ad}
    r = o.c(adres).post("/api/auth/exchange", json=govde, headers={"user-agent": ua})
    assert r.status_code == 200, r.text[:200]
    return r.json()


def test_KRITIK_S242_3e_basarili_eslesme_GUNLUKTE_anahtar_ozet_kod_YOK(o, caplog):  # noqa: F811
    with caplog.at_level(logging.INFO, logger="pemf_backend.security.eslesme"):
        j = _takas(o, "samsung SM-S918B")
    satirlar = [r.getMessage() for r in caplog.records if r.name == "pemf_backend.security.eslesme"]
    assert f"Eşleştirildi: {j['cihaz']['kimlik'][:8]} samsung SM-S918B" in satirlar, satirlar
    tum = "\n".join(r.getMessage() for r in caplog.records)
    for sir in (j["token"], hashlib.sha256(j["token"].encode()).hexdigest(), KOD, j["eslestirmeSirri"]):
        assert sir not in tum, "günlüğe sır yazıldı"


def test_S242_3e_adsiz_eslesme_satiri_TIRE(o, caplog):  # noqa: F811
    with caplog.at_level(logging.INFO, logger="pemf_backend.security.eslesme"):
        _, kayit = o.es.eslestir("")
    assert f"Eşleştirildi: {kayit['kimlik'][:8]} -" in [r.getMessage() for r in caplog.records]


def test_KRITIK_TE2_takas_yaniti_anahtarin_SAHIBI_cihaz_kimligini_tasir(o, monkeypatch):  # noqa: F811
    from pemf_backend.common import path_utils

    monkeypatch.setattr(path_utils, "get_unique_device_id", lambda: "lp-5a24")
    j = _takas(o, "A")
    assert j.get("deviceId") == "lp-5a24", (
        "takas yanıtı anahtarın sahibi cihazı söylemiyor (telefon halkaya bağlayamaz)"
    )

    def _dusen():
        raise OSError("kimlik okunamadı")

    monkeypatch.setattr(path_utils, "get_unique_device_id", _dusen)
    assert _takas(o, "B", LAN2).get("deviceId") == "", (
        "kimlik okunamayınca alan boş olmalı"
    )  # kimlik yoksa takas yine OLUR (telefon tek yuva davranışına düşer)


def test_KRITIK_TE2_GUNCELLEME_taklidi_onceki_eslesme_GECERLI_kalir(o):  # noqa: F811
    """Paket güncellemesi = süreç yeniden başlar (bellek boş) + açılışta `genel_anahtari_bir_kez_yenile` (Y329). İkisi de cihaza özel
    anahtarı GEÇERSİZ KILMAZ — 15-12 401'inin kökü güncelleme değil (telefonun tek yuvası)."""
    a = _takas(o, "Telefon A")["token"]
    for _ in range(2):  # ilk geçiş (genel anahtar yenilenir) + sonraki güncelleme (işaret var → atlanır)
        o.es._sifirla_test_icin()
        assert o.es.genel_anahtari_bir_kez_yenile() in ("yenilendi", "atlandi:yapildi")
        assert o.c(LAN).get("/api/patients", headers={"X-API-Key": a}).status_code == 200
    assert [c["ad"] for c in o.es.listele()] == ["Telefon A"]  # (f) kayıt SİLİNMEDİ


@pytest.mark.parametrize(
    "ad, beklenen",
    [
        ("samsung SM-S918B", "samsung SM-S918B"),
        ("  Ön masa tableti  ", "Ön masa tableti"),
        ("x" * 64, "x" * 64),
        ("x" * 65, "okhttp/4.12.0"),  # > 64 → saklanmaz, eski davranış
        ("Tel\x07efon", "okhttp/4.12.0"),  # denetim karakteri
        ("Tel‮efon", "okhttp/4.12.0"),  # biçim karakteri (sağdan-sola geçersiz kılma)
        ("   ", "okhttp/4.12.0"),
        (123, "okhttp/4.12.0"),
        (None, "okhttp/4.12.0"),
    ],
)
def test_KRITIK_S242_4_istemci_ADI_dogrulanir_gecersizde_eslesme_REDDEDILMEZ(o, ad, beklenen):  # noqa: F811
    j = _takas(o, ad)
    assert j["cihaz"]["ad"] == beklenen and j["token"], j["cihaz"]


def test_KRITIK_TE13_SON_GORULME_ayirt_eder_istek_yolunda_DISK_yok_aralikli_kalici(o, monkeypatch):  # noqa: F811
    a = _takas(o, "A")
    b = _takas(o, "B", LAN2)
    dosya = o.tmp / o.es.KAYIT_ADI
    once = dosya.read_bytes()
    assert o.c(LAN).get("/api/patients", headers={"X-API-Key": a["token"]}).status_code == 200
    assert dosya.read_bytes() == once, "istek yolunda kayıt diske yazıldı"
    liste = {c["ad"]: c for c in o.c(YEREL).get("/api/auth/eslesmis-cihazlar").json()["cihazlar"]}
    assert liste["A"]["sonGorulme"] and liste["B"]["sonGorulme"] == "", liste  # B'nin anahtarı hiç kullanılmadı
    assert dosya.read_bytes() != once, "son görülme diske işlenmedi (yeniden başlatmada kaybolur)"
    # Aralık dolmadan yeni görülme diske YAZILMAZ (ekran açıkken 5 sn'lik yoklama dosyayı dövmesin)
    yazilan = dosya.read_bytes()
    assert o.c(LAN2).get("/api/patients", headers={"X-API-Key": b["token"]}).status_code == 200
    assert o.es.listele()[1]["sonGorulme"], "bellekteki görülme listede yok"
    assert dosya.read_bytes() == yazilan, "aralık dolmadan son görülme yeniden yazıldı"
    o.es._sifirla_test_icin()  # yeniden başlatma: bellek boş — diske işlenen A kalır, B (yazılmamış) boş
    liste = {c["ad"]: c for c in o.es.listele()}
    assert liste["A"]["sonGorulme"] and liste["B"]["sonGorulme"] == "", liste
    assert o.es.kaldir(b["cihaz"]["kimlik"]) and [c["ad"] for c in o.es.listele()] == ["A"]
