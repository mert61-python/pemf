"""GI3 · GI2-A.3 (= GI2-B.1, YÜKSEK): ACİL DURDUR mandalı kuruluyken geliştirici modülü Sıfırla'sız BAŞLATILAMAZ (Y4 / Ö.4-Y8).

Önce: `POST /api/moduller/baslat` mandalı hiç denetlemiyordu → GERÇEK `/api/hardware/emergency_stop` sonrası 200 ve modül sürücüsüne
`baslat` gidiyordu (gerçek kartlı modül `PEMF_MODULLER_KOKU` ile takılınca doğrudan bobin). Şimdi: HC'nin START kapısıyla aynı karar
(`estop_latch.baslatma_engeli`) → 409 `{"kod": "acilDurdurMandali"}`; sürücüye `baslat` GİTMEZ. STOP / durdur / bırak kapılanmaz.
Sahte yalnız EN ALT katta: modül sürücü ALT SÜRECİ. Mandal, yönetici, uçlar gerçek.
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient


class _Surec:
    son = None

    def __init__(self, klasor):
        self.giden = []
        _Surec.son = self

    def baslat(self):
        self.giden.append("ac")

    def canli(self):
        return True

    def oldu_mu(self, bekle_s=0.3):
        return False

    def istek(self, islem, ayar=None, zaman_asimi=2.0):
        self.giden.append(islem)
        return {"tamam": True, "durum": {}}

    def acil_durdur(self):
        self.giden.append("ACIL")
        return True

    def kapat(self):
        self.giden.append("kapat")


@pytest.fixture
def ortam(monkeypatch, tmp_path):
    from pemf_backend.api import api_server
    from pemf_backend.device import estop_latch
    from pemf_backend.modules import module_manager, module_registry
    from pemf_backend.modules.module_manager import ModulYoneticisi

    monkeypatch.setattr(module_registry, "gorunur_mu", lambda: True)
    monkeypatch.setattr(
        module_registry,
        "bul",
        lambda k: (tmp_path / k, {"kimlik": k, "sinirlar": {"frekans_hz": [1, 500], "duty_yuzde": [0, 50]}}),
    )
    yon = ModulYoneticisi(surec_sinifi=_Surec, kalp_aralik_s=3600)
    monkeypatch.setattr(module_manager, "_yonetici", yon)
    estop_latch.sifirla("gi3-a3-once")
    try:
        yield TestClient(api_server.app, client=("127.0.0.1", 50222)), estop_latch
    finally:
        yon.birak()
        estop_latch.sifirla("gi3-a3-sonra")


def test_ACIL_DURDUR_sonrasi_sifirlasiz_modul_BASLATILAMAZ_durdur_ACIK(ortam):
    c, mandal = ortam
    assert c.post("/api/moduller/ornek/sec", json={}).status_code == 200
    e = c.post("/api/hardware/emergency_stop", json={})
    assert mandal.mandalli_mi(), f"ön koşul: ACİL DURDUR mandalı kurulmadı (uç {e.status_code})"

    r = c.post("/api/moduller/baslat", json={})
    assert r.status_code == 409, r.text
    assert r.json()["detail"]["kod"] == "acilDurdurMandali"
    assert "baslat" not in _Surec.son.giden, _Surec.son.giden

    # STOP tarafı mandala BAĞLANMAZ (Ö.4-Y8): durdur ve bırak mandal kuruluyken de çalışır.
    assert c.post("/api/moduller/durdur", json={}).status_code == 200
    assert "durdur" in _Surec.son.giden


def test_KARSIT_sifirla_sonrasi_modul_baslar(ortam):
    c, mandal = ortam
    assert c.post("/api/moduller/ornek/sec", json={}).status_code == 200
    c.post("/api/hardware/emergency_stop", json={})
    mandal.sifirla("gi3-a3-karsit")
    r = c.post("/api/moduller/baslat", json={})
    assert r.status_code == 200, r.text
    assert "baslat" in _Surec.son.giden


def test_UCUSTAKI_baslatma_arada_STOP_gelince_BAYAT_niyet_reddedilir(ortam, monkeypatch):
    """HC ile aynı nesil kapısı: istek VARIŞTA damgalanır; işlenirken STOP (nesil artışı) gelirse — mandal kurulmasa da — bobin başlamaz."""
    c, mandal = ortam
    assert c.post("/api/moduller/ornek/sec", json={}).status_code == 200
    from pemf_backend.modules import module_registry

    def _arada_stop():
        mandal.nesil_artir()  # eşzamanlı bir STOP isteğinin etkisi (mandala dokunmaz)
        return True

    monkeypatch.setattr(module_registry, "gorunur_mu", _arada_stop)
    assert not mandal.mandalli_mi()
    r = c.post("/api/moduller/baslat", json={})
    assert r.status_code == 409 and r.json()["detail"]["kod"] == "baslatmaIptal", r.text
    assert "baslat" not in _Surec.son.giden


def test_kapanis_mandali_da_modul_baslatmayi_engeller(ortam, monkeypatch):
    c, mandal = ortam
    assert c.post("/api/moduller/ornek/sec", json={}).status_code == 200
    monkeypatch.setitem(mandal._durum, "kapanis", True)
    r = c.post("/api/moduller/baslat", json={})
    assert r.status_code == 409 and r.json()["detail"]["kod"] == "acilDurdurMandali"
    assert "baslat" not in _Surec.son.giden
