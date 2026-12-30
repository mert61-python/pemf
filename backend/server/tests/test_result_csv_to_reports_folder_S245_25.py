# -*- coding: utf-8 -*-
"""2.4.5 #25 — petri / fantom sonucunun CSV'si `PEMF Vet\\Raporlar` klasörüne yazılır ve yeri söylenir (Y331 / Y342 kalıbı).

ÖLÇÜLEN KUSUR: ekrandaki [CSV indir] dosyayı tarayıcı indirmesiyle veriyordu → bilgisayarda İndirilenler klasörüne düşüyor, nereye
gittiği yazmıyordu; öteki dışa aktarmaların hepsi Raporlar klasöründeydi. Tabloyu ekran üretir (dile göre ayraç), sunucu yalnız yazar.
GERÇEK: uygulama, uç, `_diske_kaydet`. Sahte: Raporlar klasörünün yeri (gerçek eve yazılmaz).
"""

from __future__ import annotations

import json

import pytest
from fastapi.testclient import TestClient

UC = "/api/history/csv_kaydet"
CIHAZ = ("127.0.0.1", 53251)


@pytest.fixture
def uc(monkeypatch, tmp_path):
    import pemf_backend.session.session_field_log as sak
    from pemf_backend.api import api_server as api

    hedef = tmp_path / "Raporlar"
    hedef.mkdir()
    monkeypatch.setattr(sak, "raporlar_dizini", lambda: (hedef, "test"))
    return type("U", (), {"api": api, "hedef": hedef})


def _dosyalar(uc) -> list:
    return sorted(p.name for p in uc.hedef.iterdir())


def test_KRITIK_25_cihazin_ekranindan_CSV_Raporlar_klasorune_yazilir_yeri_doner(uc):
    c = TestClient(uc.api.app, client=CIHAZ)
    r = c.post(UC, json={"ad": "petri-kuyular.csv", "metin": "kuyu;alan (mm²)\r\n1;12,5\r\n"})
    assert r.status_code == 200, r.text[:200]
    d = r.json()
    assert (d["status"], d["ad"], d["yol"]) == ("success", "petri-kuyular.csv", str(uc.hedef / "petri-kuyular.csv")), d
    # Türkçe Excel harfleri bozmasın: BOM'lu UTF-8, satır sonları olduğu gibi
    assert (uc.hedef / "petri-kuyular.csv").read_bytes() == "\ufeffkuyu;alan (mm²)\r\n1;12,5\r\n".encode("utf-8")


def test_KRITIK_25_ikinci_indirme_ilkinin_USTUNE_yazmaz(uc):
    c = TestClient(uc.api.app, client=CIHAZ)
    adlar = [c.post(UC, json={"ad": "petri-kuyular.csv", "metin": f"{i}\r\n"}).json()["ad"] for i in range(2)]
    assert len(set(adlar)) == 2 and _dosyalar(uc) == sorted(adlar), adlar


@pytest.mark.parametrize(
    ("ad", "yazilan"),
    [
        ("..\\..\\Startup\\x.bat", "x.bat.csv"),
        ("../../x.exe", "x.exe.csv"),
        ("C:\\Windows\\x.csv", "x.csv"),
        ("petri.csv.lnk", "petri.csv.lnk.csv"),
        ("x", "x.csv"),
    ],
)
def test_KRITIK_25_ad_KLASORDEN_CIKAMAZ_uzanti_hep_csv(uc, ad, yazilan):
    c = TestClient(uc.api.app, client=CIHAZ)
    r = c.post(UC, json={"ad": ad, "metin": "a\r\n"})
    assert r.status_code == 200, r.text[:200]
    assert _dosyalar(uc) == [r.json()["ad"]] == [yazilan], (r.json(), _dosyalar(uc))
    assert not list(uc.hedef.parent.glob("*.*")), "dosya Raporlar klasörünün dışına yazıldı"


def test_KARSIT_25_AG_istemcisi_bu_bilgisayara_YAZAMAZ(uc):
    c = TestClient(uc.api.app, client=("192.168.137.22", 53252))
    r = c.post(UC, json={"ad": "petri-kuyular.csv", "metin": "a\r\n"})
    assert r.status_code == 200 and r.json() == {"status": "uzak"} and _dosyalar(uc) == [], r.text[:200]


@pytest.mark.parametrize("basliklar", [{}, {"Content-Type": "text/plain"}])
def test_KARSIT_25_BASIT_POST_dosya_YAZDIRAMAZ(uc, basliklar):
    """Ön-uçuşsuz istek (başka bir sayfa cihazın tarayıcısından gönderebilir) reddedilir."""
    c = TestClient(uc.api.app, client=CIHAZ)
    r = c.post(UC, content=json.dumps({"ad": "a.csv", "metin": "b"}).encode(), headers=basliklar)
    assert r.status_code == 422 and _dosyalar(uc) == [], r.text[:200]


def test_KARSIT_25_sinirsiz_ve_bos_govde_REDDEDILIR(uc):
    c = TestClient(uc.api.app, client=CIHAZ)
    for govde in ({"ad": "a.csv", "metin": "x" * 1_000_001}, {"ad": "a.csv", "metin": ""}, {"ad": "", "metin": "a"}):
        assert c.post(UC, json=govde).status_code == 422
    assert _dosyalar(uc) == []


@pytest.mark.parametrize(("dil", "parca"), [("tr", "Raporlar klasörüne yazılamadı"), ("en", "Could not write")])
def test_25_YAZILAMAZSA_eylem_soyleyen_hata(uc, monkeypatch, dil, parca):
    from pemf_backend.api import history_router

    def _patla(*_a):
        raise PermissionError("salt okunur")

    monkeypatch.setattr(history_router, "_diske_kaydet", _patla)
    r = TestClient(uc.api.app, client=CIHAZ).post(UC, json={"ad": "a.csv", "metin": "b"}, headers={"X-PEMF-Dil": dil})
    assert r.status_code == 500 and parca in r.json()["detail"], r.text[:300]
