# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""2.4.5 #2 — «internetsiz açılışı sil» bildirimi sunucu çökse de başlatıcıya ulaşır.

ÖNCE: bildirim yalnız sunucunun belleğindeydi, başlatıcı onu ~60 sn'de bir okur. O arada sunucu çöküp yeniden açılırsa bildirim kayboluyor,
değişen şifrenin ESKİSİ (ya da çıkış yapan hesap) o bilgisayarda internetsiz açmayı sürdürüyordu.
SÖZLEŞME (Rust eşi `offline_account.rs`): başlatıcı `PEMF_CEVRIMDISI_SIL_DOSYASI` ile bir yol verir; sunucu oraya `{hesabın özeti: an}` yazar.
Özet = kırpılmış, küçük harfe çevrilmiş (ASCII) e-postanın SHA-256'sı; e-posta, şifre ve jeton diske YAZILMAZ. Çıkışta ayrıca `cikis: an`
yazılır (147U/2): başlatıcı «Beni hatırla» kaydını yalnız onu görünce siler. Şifre değişikliği o anahtarı YAZMAZ, kullanıcı içeride kalır.
"""

import hashlib
import json
import logging
import time

import pytest
from fastapi.testclient import TestClient

UC = "/api/auth/desktop-session"
JETONLU = {"access_token": "SAHTE-A", "refresh_token": "SAHTE-R", "email": "vet@klinik.com", "expires_at": 1893456000}


VET_OZETI = "0a64d6e52ed51f746fd78c0b7c26ce41b5cd4d5a1e3cb23827f7fef2545663ca"  # aynı değer Rust testinde


def _ozet(eposta: str) -> str:
    return hashlib.sha256(eposta.encode()).hexdigest()


@pytest.fixture
def kok(tmp_path):
    (tmp_path / "kurulum").mkdir()
    return tmp_path / "kurulum"


@pytest.fixture
def c(kok, monkeypatch):
    from pemf_backend.api import api_server, auth_router

    monkeypatch.setenv("PEMF_CEVRIMDISI_SIL_DOSYASI", str(kok / "isaret.json"))
    auth_router._desktop_session.clear()
    yield TestClient(api_server.app, client=("127.0.0.1", 1234))
    auth_router._desktop_session.clear()


@pytest.mark.parametrize("yol", ["sifre", "cikis"])
def test_KRITIK_bildirimden_sonra_sunucu_COKSE_DE_iz_diskte_KALIR_ve_kisisel_bilgi_TASIMAZ(c, kok, yol):
    from pemf_backend.api import auth_router

    once = int(time.time())
    c.post(UC, json={**JETONLU, "email": " Vet@Klinik.com "})
    assert not (kok / "isaret.json").exists(), "olağan devir işaret bıraktı"
    if yol == "sifre":
        c.post(UC, json={**JETONLU, "cevrimdisi_sil": " Vet@Klinik.com "})
    else:
        c.delete(UC)
    auth_router._desktop_session.clear()  # sunucu çöktü, yeniden açıldı: bellek boş
    assert c.get(UC).json() == {}
    ham = (kok / "isaret.json").read_text(encoding="utf-8")
    isaret = json.loads(ham)
    assert set(isaret) == ({VET_OZETI} if yol == "sifre" else {VET_OZETI, "cikis"}), (
        "çıkış, şifre değişikliğinden ayırt edilemiyor"
    )
    assert all(type(an) is int and once <= an <= time.time() for an in isaret.values())
    assert not [x for x in ("klinik", "SAHTE") if x.lower() in ham.lower()]
    assert [p.name for p in kok.iterdir()] == ["isaret.json"], "geçici dosya kaldı"


def test_KRITIK_baslatici_okumadan_gelen_ikinci_hesap_birinciyi_DUSURMEZ_bozuk_isaret_yenilenir(c, kok):
    (kok / "isaret.json").write_text("[bozuk", encoding="utf-8")
    c.post(UC, json={**JETONLU, "cevrimdisi_sil": "a@k.tr"})
    c.post(UC, json={**JETONLU, "cevrimdisi_sil": "b@k.tr"})
    assert set(json.loads((kok / "isaret.json").read_text(encoding="utf-8"))) == {_ozet("a@k.tr"), _ozet("b@k.tr")}
    (kok / "isaret.json").write_text("[]", encoding="utf-8")
    c.post(UC, json={**JETONLU, "cevrimdisi_sil": "c@k.tr"})
    assert set(json.loads((kok / "isaret.json").read_text(encoding="utf-8"))) == {_ozet("c@k.tr")}


@pytest.mark.parametrize("islem", ["okuma", "yazma"])
def test_KRITIK_Z4_baslatici_isareti_OKURKEN_gelen_bildirim_bekler_iki_hesap_da_KALIR(c, kok, monkeypatch, islem):
    """2.4.5 #Z4: başlatıcı okurken dosyayı kapalı tutar (kaybolan bildirim olmasın diye). Sunucu bekleyip yeniden dener; okunamayan işareti
    «yok» sayıp üstüne yazmaz."""
    from pemf_backend.api import auth_router

    c.post(UC, json={**JETONLU, "cevrimdisi_sil": "a@k.tr"})
    kapali = [PermissionError(13, "kapali")] * 3

    def _once_kapali(gercek, kosul):
        def _cagir(*a, **k):
            if kapali and kosul(a):
                raise kapali.pop()
            return gercek(*a, **k)

        return _cagir

    if islem == "okuma":
        monkeypatch.setattr(auth_router, "open", _once_kapali(open, lambda a: len(a) == 1), raising=False)
    else:
        monkeypatch.setattr(auth_router.os, "replace", _once_kapali(auth_router.os.replace, lambda _a: True))
    c.post(UC, json={**JETONLU, "cevrimdisi_sil": "b@k.tr"})
    assert not kapali, "aparat: dosya hiç kapalı görülmedi"
    assert set(json.loads((kok / "isaret.json").read_text(encoding="utf-8"))) == {_ozet("a@k.tr"), _ozet("b@k.tr")}


def test_KARSIT_yol_verilmemisse_ya_da_YAZILAMIYORSA_cikis_yine_OLUR_gunluk_hesabi_soylemez(
    c, kok, monkeypatch, caplog
):
    c.post(UC, json=JETONLU)
    monkeypatch.setenv("PEMF_CEVRIMDISI_SIL_DOSYASI", str(kok / "yok" / "isaret.json"))
    with caplog.at_level(logging.DEBUG):
        assert c.delete(UC).json() == {"ok": True}
    gunluk = "\n".join(r.getMessage() for r in caplog.records)
    assert "isareti diske yazilamadi" in gunluk and "klinik" not in gunluk
    assert c.get(UC).json()["cevrimdisi_sil"] == "vet@klinik.com", "bellekteki bildirim kayboldu"
    monkeypatch.delenv("PEMF_CEVRIMDISI_SIL_DOSYASI")  # eski başlatıcı: bugünkü davranış
    assert c.post(UC, json={**JETONLU, "cevrimdisi_sil": "a@k.tr"}).status_code == 200
    assert list(kok.iterdir()) == []
