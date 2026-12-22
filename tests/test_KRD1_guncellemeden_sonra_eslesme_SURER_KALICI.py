# -*- coding: utf-8 -*-
"""KRD-1 KALICI KAPI (istem 136 G1; sahip 21-12: "her güncellemede böyle mi olacak, kullanıcı dostu değil") — uygulama / paket
güncellemesinden sonra EŞLEŞME SÜRER. Yayın öncesi koşar (her tam süit; CI).

Backend yarısı (telefon yarısı: apps/ui `discovery.R4A4_KRD1.anahtarHalkasi.test.ts` — halka / anahtar / kimlik depolama adları + eski
tek yuvanın göçü):
- eşleştirme kaydı (`eslesmis_cihazlar.json`) ve cihaz Wi-Fi'si (`hotspot.json`) VERİ KÖKÜNDE / ProgramData'da durur, güncellemenin
  değiştirdiği paket köklerinde (`make_base_zip.APP_ROOTS` + `ADD_SCRIPTS`) DEĞİL;
- güncelleme sonrası açılış (önbellek boş, açılış geçişi `_lan_erisim_gecisi` İKİ kez — güncelleme + sonraki açılış) eşleşmiş telefonun
  anahtarını geçersiz KILMAZ; genel anahtar en çok BİR kez yenilenir (işaret kayıtta kalır).
GERÇEK: `servers.eslesme` (geçici veri kökü), `servers.auth.check_token`, `backend_service._lan_erisim_gecisi`, uygulama (TestClient).
Sahte EN ALT: eşleştirme kodu değeri + sır deposu yazımı (gerçek kasa AÇILMAZ).
"""

from __future__ import annotations

import ast
import logging
import re
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

KOK = Path(__file__).resolve().parents[1]
KOD = "K7M2Q9XA"
LAN = ("192.168.137.20", 52001)


@pytest.fixture
def o(monkeypatch, tmp_path):
    import servers.auth as auth
    from servers import api_server, eslesme
    from utils import path_utils
    from utils import secrets_manager as sm

    monkeypatch.delenv("PEMF_API_TOKEN", raising=False)
    monkeypatch.setattr(auth, "_require", True)
    monkeypatch.setattr(auth, "_loopback_only_bind", lambda: False)
    monkeypatch.setattr(eslesme, "_dosya_yolu", tmp_path / eslesme.KAYIT_ADI)
    eslesme._sifirla_test_icin()
    sirlar = {"pairing_code": KOD, "api_token": "genel-eski"}
    monkeypatch.setattr(sm, "get_secret", lambda k, *a, **kw: sirlar.get(k))
    monkeypatch.setattr(sm, "set_secret", lambda k, v, *a, **kw: sirlar.__setitem__(k, v))
    monkeypatch.setattr(auth, "_token", "genel-eski", raising=False)
    monkeypatch.setattr(path_utils, "get_pairing_code", lambda: KOD)
    try:
        yield type("O", (), {"api": api_server, "es": eslesme, "auth": auth, "sirlar": sirlar, "tmp": tmp_path})
    finally:
        eslesme._sifirla_test_icin()


def _liste_degeri(dosya: Path, ad: str) -> list:
    for dugum in ast.parse(dosya.read_text(encoding="utf-8")).body:
        if isinstance(dugum, ast.Assign) and any(isinstance(h, ast.Name) and h.id == ad for h in dugum.targets):
            # Liste yalnız sabitlerden oluşmuyor (ifadeler var) → içindeki TÜM metin sabitleri (kök yolları).
            return [n.value for n in ast.walk(dugum.value) if isinstance(n, ast.Constant) and isinstance(n.value, str)]
    raise AssertionError(f"{ad} bulunamadı: {dosya}")


def test_KRITIK_guncelleme_sonrasi_acilis_ESLESMIS_telefonun_anahtarini_gecersiz_KILMAZ(o):
    from backend_service import _lan_erisim_gecisi

    r = TestClient(o.api.app, client=LAN).post("/api/auth/exchange", json={"code": KOD, "ad": "Telefon A"})
    assert r.status_code == 200, r.text[:200]
    anahtar = r.json()["token"]
    log = logging.getLogger("krd1")
    for _ in range(2):  # güncellemeden sonraki ilk açılış + bir sonraki açılış
        o.es._sifirla_test_icin()  # süreç yeniden başladı: bellek önbelleği boş, kayıt diskten okunur
        _lan_erisim_gecisi(log)
        assert o.auth.check_token(anahtar), "güncelleme sonrası açılış eşleşmiş telefonun anahtarını geçersiz kıldı"
        r = TestClient(o.api.app, client=LAN).get("/api/system/info", headers={"X-API-Key": anahtar})
        assert r.status_code == 200, (r.status_code, r.text[:200])  # telefonun anahtar sınadığı uç (kimlik ister)
    assert o.es.genel_anahtari_bir_kez_yenile() == "atlandi:yapildi"  # genel anahtar en çok BİR kez yenilendi


def test_KRITIK_eslesme_kaydi_ve_hotspot_json_VERI_KOKUNDE_paket_koklerinde_DEGIL(o, monkeypatch):
    from utils import path_utils

    monkeypatch.setattr(o.es, "_dosya_yolu", None)
    assert o.es._dosya() == Path(path_utils.get_app_data_directory()) / "eslesmis_cihazlar.json"
    ps1 = (KOK / "scripts" / "start_hotspot.ps1").read_text(encoding="utf-8")
    assert re.search(r"\$HotspotConf\s*=\s*Join-Path\s+\$env:ProgramData\s+'PEMF_System\\hotspot\.json'", ps1), (
        "hotspot.json ProgramData'dan taşındı — güncelleme cihaz Wi-Fi parolasını (telefonların bağlantısını) sıfırlayabilir"
    )
    paket = KOK / "build_tools" / "make_base_zip.py"
    kokler = _liste_degeri(paket, "APP_ROOTS") + _liste_degeri(paket, "ADD_SCRIPTS")
    assert kokler, "paket kökleri okunamadı (kapı boşa ölçer)"
    yasak = ("eslesmis_cihazlar", "hotspot.json", "pemf_gui", "programdata", "api_token", "pairing_code")
    sizan = [k for k in kokler if any(y in str(k).lower() for y in yasak)]
    assert not sizan, f"güncelleme paketinin değiştirdiği köklerde veri / eşleşme dosyası: {sizan}"
