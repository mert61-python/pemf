# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""2.4.5 #40 — başlatıcının internetsizken yerelde açtığı hesabın devri ve o hakkın geri alınması.

SÖZLEŞME: `{"cevrimdisi": true, "email": …}` jetonsuz kabul edilir ve GET ile aynen okunur. Çıkış yapan, şifresi değişen ya da silinen
hesap `cevrimdisi_sil` + `cevrimdisi_sil_an` ile başlatıcıya bildirilir; başlatıcı ~60 sn'de bir okuduğu için araya giren yeni devir
bildirimi DÜŞÜRMEZ.
"""

import logging
import time

import pytest
from fastapi.testclient import TestClient

UC = "/api/auth/desktop-session"
JETONLU = {"access_token": "SAHTE-A", "refresh_token": "SAHTE-R", "email": "vet@klinik.com", "expires_at": 1893456000}
YEREL = {"cevrimdisi": True, "email": "vet@klinik.com"}


@pytest.fixture
def c():
    from pemf_backend.api import api_server, auth_router

    auth_router._desktop_session.clear()
    yield TestClient(api_server.app, client=("127.0.0.1", 1234))
    auth_router._desktop_session.clear()


def test_KRITIK_yerelde_acilan_hesap_JETONSUZ_devredilir_ve_gunluge_YAZILMAZ(c, caplog):
    with caplog.at_level(logging.DEBUG):
        assert c.post(UC, json=YEREL).status_code == 200
        assert c.get(UC).json() == YEREL
    assert "vet@klinik.com" not in "\n".join(r.getMessage() for r in caplog.records)


@pytest.mark.parametrize(
    "govde",
    [
        {"cevrimdisi": True},
        {"cevrimdisi": True, "email": " "},
        {"cevrimdisi": "true", "email": "a@k.tr"},
        {"email": "a@k.tr"},
    ],
)
def test_KRITIK_eksik_ya_da_isaretsiz_govde_422_ve_oturum_ACILMAZ(c, govde):
    assert c.post(UC, json=govde).status_code == 422
    assert c.get(UC).json() == {}


def test_KRITIK_yerel_devir_GERCEK_oturumu_EZMEZ_gercek_giris_yerelin_YERINI_ALIR(c):
    c.post(UC, json=YEREL)
    c.post(UC, json=JETONLU)
    assert c.get(UC).json() == JETONLU
    assert c.post(UC, json={"cevrimdisi": True, "email": "baska@klinik.com"}).status_code == 200
    assert c.get(UC).json() == JETONLU


def test_KRITIK_cikis_yapan_hesabin_adi_sonraki_girise_ragmen_BASLATICIYA_ulasir(c):
    once = int(time.time())
    c.post(UC, json=JETONLU)
    c.delete(UC)
    c.delete(UC)  # ikinci çıkış (oturum yok) bildirimi silmez
    veri = c.get(UC).json()
    an = veri.pop("cevrimdisi_sil_an")
    assert veri == {"cikis": True, "cevrimdisi_sil": "vet@klinik.com"} and once <= an <= time.time()
    c.post(UC, json={**JETONLU, "email": "ikinci@klinik.com"})
    veri = c.get(UC).json()
    assert "cikis" not in veri and veri["email"] == "ikinci@klinik.com"
    assert (veri["cevrimdisi_sil"], veri["cevrimdisi_sil_an"]) == ("vet@klinik.com", an)


def test_KRITIK_sifre_degisikligi_bildirimi_jeton_yenilemesinde_DUSMEZ_8KB_siniri_gecerli(c):
    c.post(UC, json={**JETONLU, "cevrimdisi_sil": "vet@klinik.com"})
    c.post(UC, json={**JETONLU, "access_token": "SAHTE-YENI"})
    veri = c.get(UC).json()
    assert veri["access_token"] == "SAHTE-YENI" and veri["cevrimdisi_sil"] == "vet@klinik.com"
    assert c.post(UC, json={**JETONLU, "cevrimdisi_sil": "x" * 9000}).status_code == 413
    assert c.post(UC, json={"cevrimdisi": True, "email": "x" * 9000}).status_code == 413
