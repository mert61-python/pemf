# -*- coding: utf-8 -*-
"""LE1 (istem 68 · Y329) — eşleştirme kaydı ve kimlik katmanının HATA / KENAR kolları (Y311 fark kapsamı %100; davranış iddialı).

Ana kapı backend/server/tests/test_LE1_LAN_only_paired_device_Y329.py davranışı uçtan sınar; burada: kayıt dosyası üretim yolu (veri kökü),
nesne olmayan kayıt (fail-closed), okuma hatasından sonra 30 sn yeniden deneme penceresi (istek yolunda disk G/Ç fırtınası yok),
sunucu profili / hata kolları (genel anahtar yenileme), eşleştirme kaydı denetlenemezken `check_token` (eşleştirme anahtarı GEÇMEZ),
durdurma gövdesi sınırları, liste / kaldırma uçlarının kayıt arızası (503, eylem iletisi), açılış geçişi (servis DÜŞMEZ).
GERÇEK: `pemf_backend.security.pairing`, `pemf_backend.security.auth`, uçlar (TestClient — loopback), `backend_service._lan_erisim_gecisi`. Sahte EN ALT: disk okuma.
"""

from __future__ import annotations

import json
import logging

import pytest
from fastapi.testclient import TestClient


@pytest.fixture
def es():
    from pemf_backend.security import pairing as eslesme

    eslesme._sifirla_test_icin()
    yield eslesme
    eslesme._sifirla_test_icin()


def test_KRITIK_kayit_URETIMDE_veri_kokunde_durur(es, monkeypatch):
    from pemf_backend.common import path_utils

    monkeypatch.setattr(es, "_dosya_yolu", None)
    assert es._dosya() == path_utils.get_app_data_directory() / es.KAYIT_ADI


def test_KARSIT_nesne_OLMAYAN_kayit_okunamaz_sayilir_anahtar_GECMEZ(es):
    p = es._dosya()
    p.write_text(json.dumps(["bozuk"]), encoding="utf-8")
    assert es.anahtar_gecerli("herhangi") is False
    with pytest.raises(es.KayitOkunamiyor):
        es.listele()


def test_KRITIK_okuma_hatasindan_sonra_30_sn_DISKE_gidilmez_sonra_yeniden_denenir(es, monkeypatch):
    p = es._dosya()
    p.write_text("{bozuk", encoding="utf-8")
    assert es.anahtar_gecerli("x") is False
    okuma = []
    _oku = es._oku

    def _sayan():
        okuma.append(1)
        return _oku()

    monkeypatch.setattr(es, "_oku", _sayan)
    assert es.anahtar_gecerli("x") is False and not okuma, "pencere içinde her istekte diske gidildi"
    monkeypatch.setattr(es, "_okuma_hatasi_zamani", es._okuma_hatasi_zamani - es._YENIDEN_DENE_SN - 1)
    p.write_text(json.dumps({"cihazlar": []}), encoding="utf-8")
    assert es.anahtar_gecerli("x") is False and okuma == [1]


def test_KARSIT_bos_ya_da_metin_disi_anahtar_GECMEZ(es):
    assert es.anahtar_gecerli("") is False and es.anahtar_gecerli(None) is False and es.anahtar_gecerli(123) is False


def test_KARSIT_ad_TEMIZLENIR_ve_kisaltilir(es):
    _, kayit = es.eslestir("Telefon\x00\x07 A" + "x" * 200)
    assert kayit["ad"].startswith("Telefon A") and len(kayit["ad"]) == es._AD_AZAMI and "\x00" not in kayit["ad"]


def test_KARSIT_genel_anahtar_SUNUCU_profilinde_yenilenmez_ve_HATA_servisi_dusurmez(es, monkeypatch):
    from pemf_backend.security import auth
    from pemf_backend.security import secrets_manager as sm

    monkeypatch.delenv("PEMF_API_TOKEN", raising=False)
    monkeypatch.setattr(auth, "_loopback_only_bind", lambda: True)
    assert es.genel_anahtari_bir_kez_yenile() == "atlandi:sunucu"
    monkeypatch.setattr(auth, "_loopback_only_bind", lambda: False)

    def _patla(*a, **k):
        raise OSError("sır deposu yazılamıyor")

    monkeypatch.setattr(sm, "set_secret", _patla)
    assert es.genel_anahtari_bir_kez_yenile() == "hata"
    assert es.genel_anahtari_bir_kez_yenile() == "hata", "işaret yazılmamalıydı (bir sonraki açılışta yeniden denenir)"


def test_KRITIK_eslesme_kaydi_DENETLENEMEZKEN_check_token_eslesme_anahtarini_GECIRMEZ(es, monkeypatch):
    from pemf_backend.security import auth

    anahtar, _ = es.eslestir("A")
    assert auth.check_token(anahtar) is True

    def _patla(*a, **k):
        raise RuntimeError("kayıt modülü bozuk")

    monkeypatch.setattr(es, "anahtar_gecerli", _patla)
    assert auth.check_token(anahtar) is False
    assert auth.check_token(auth.get_api_token()) is True  # genel anahtar yolu etkilenmez


@pytest.mark.parametrize(
    "govde,beklenen",
    [
        (b'{"command": "stop_all_coils"}', True),
        (b'{"command": " STOP_COIL ", "params": {"coil": 3}}', True),
        (b"", False),
        (b'{"command": "stop_all_coils", "x": "' + b"a" * 5000 + b'"}', False),
        (b"{bozuk", False),
        (b'["stop_all_coils"]', False),
        (b'{"command": "start_coil"}', False),
    ],
)
def test_KRITIK_durdurma_govdesi_SINIRLARI(govde, beklenen):
    from pemf_backend.security import auth

    assert auth.durdurma_komutu_mu(govde) is beklenen


def test_KARSIT_liste_ve_kaldirma_KAYIT_ARIZASINDA_503_eylem_iletisi(es, monkeypatch):
    from pemf_backend.api import api_server

    def _patla(*a, **k):
        raise es.KayitOkunamiyor("disk")

    monkeypatch.setattr(es, "listele", _patla)
    monkeypatch.setattr(es, "kaldir", _patla)
    c = TestClient(api_server.app, client=("127.0.0.1", 52201))
    for r in (c.get("/api/auth/eslesmis-cihazlar"), c.post("/api/auth/eslesmis-cihazlar/abc/kaldir", json={})):
        assert r.status_code == 503 and "yeniden başlatıp" in r.json()["detail"], r.text[:200]


def test_KARSIT_acilis_gecisi_HATADA_servisi_DURDURMAZ(es, monkeypatch, caplog):
    import pemf_backend.backend_service as bs

    lg = logging.getLogger("le1-gecis")
    monkeypatch.setattr(es, "genel_anahtari_bir_kez_yenile", lambda: "atlandi:yapildi")
    with caplog.at_level(logging.INFO, logger="le1-gecis"):
        bs._lan_erisim_gecisi(lg)
    assert "atlandi:yapildi" in caplog.text

    def _patla():
        raise RuntimeError("beklenmeyen")

    monkeypatch.setattr(es, "genel_anahtari_bir_kez_yenile", _patla)
    bs._lan_erisim_gecisi(lg)  # istisna DIŞARI ÇIKMAZ


def test_KARSIT_ACL_kilidi_DUSERSE_kayit_yine_yazilir_ve_UYARI_kok_nedenle(es, monkeypatch, caplog):
    from pemf_backend.security import file_acl

    def _patla(*a, **k):
        raise OSError("icacls yok")

    monkeypatch.setattr(file_acl, "lock_down_file", _patla)
    with caplog.at_level(logging.WARNING, logger="pemf_backend.security.pairing"):
        anahtar, _ = es.eslestir("A")
    es._sifirla_test_icin()
    assert es.anahtar_gecerli(anahtar) is True, "ACL düşünce kayıt yazılmadı"
    kayit = [r for r in caplog.records if "ACL kilidi" in r.getMessage()]
    assert kayit and kayit[0].exc_info, "uyarı kök nedeni (exc_info) taşımıyor"
