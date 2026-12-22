# -*- coding: utf-8 -*-
"""SHP-19 (istem 136 G1; canlı günlük: `device_registry_secret AYRIŞMASI` uyarısı HER açılışta — 11-12'den beri 11 kez, 14-11'den beri açık).

KÖK: veri kökü (`pemf_secrets.json`) ile makine deposu (`device_identity.json`) farklı sır taşıyınca `get_secret` MAKİNE DEPOSUNU döndürüyor
(doğru — bulut TOFU mührü onunla; kaldır-kur'da korunan kaynak o, saha bulgusu 2026-08-29) ama veri kökündeki kopyayı EŞİTLEMİYORDU →
her açılışta aynı ayrışma, aynı uyarı (alarm körlüğü).
DÜZELTME: makine deposu OTORİTE KALIR (bulut sırrı DEĞİŞMEZ — değişseydi uzaktan erişim `secret_mismatch` olurdu); veri kökü kopyası bir
kez makine deposunun değerine eşitlenir, uyarı yalnız o açılışta yazılır.
HER TUR AYRI SÜREÇTE (modül önbelleği ölçümü kirletmesin — `test_bulut_kimlik_kaliciligi` dersi). Gerçek: `utils.secrets_manager`.
"""

from __future__ import annotations

import logging
import subprocess
import sys
from pathlib import Path

import pytest

_KOK = Path(__file__).resolve().parents[1]
_UYARI = "device_registry_secret AYRIŞMASI"

_TUR = """
import sys, os, hashlib
sys.path.insert(0, r"{kok}")
sys.path.insert(0, os.path.join(r"{kok}", "apps", "backend"))
os.environ["PEMF_DATA_DIR"] = sys.argv[1]
os.environ["PEMF_DEVICE_IDENTITY_DIR"] = sys.argv[2]
os.environ.pop("PEMF_DEVICE_REGISTRY_SECRET", None)
from utils.secrets_manager import get_secret
print(hashlib.sha256(get_secret("device_registry_secret").encode()).hexdigest()[:16])
"""


def _tur(veri_koku: Path, depo: Path) -> tuple[str, str]:
    """Temiz süreçte sırrı çöz → (özet, stderr — uyarılar `logging` son çare işleyicisiyle buraya düşer)."""
    depo.mkdir(parents=True, exist_ok=True)
    r = subprocess.run(
        [sys.executable, "-X", "utf8", "-c", _TUR.format(kok=str(_KOK)), str(veri_koku), str(depo)],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=180,
    )
    assert r.returncode == 0, f"tur başarısız: {r.stderr[-600:]}"
    return r.stdout.strip().splitlines()[-1], r.stderr


def test_KRITIK_ayrisma_BIR_KEZ_uyarir_veri_koku_makine_deposuna_ESITLENIR_bulut_sirri_DEGISMEZ(tmp_path):
    kok_a, depo_a, kok_b, depo_b = tmp_path / "kokA", tmp_path / "depoA", tmp_path / "kokB", tmp_path / "depoB"
    sir_a, _ = _tur(kok_a, depo_a)  # cihaz A: veri kökü + depo AYNI sır
    sir_b, _ = _tur(kok_b, depo_b)  # makine deposu B: başka sır
    assert sir_a != sir_b  # aparat: iki kaynak gerçekten farklı
    # Ayrışma: veri kökü A'nın sırrını, makine deposu B'ninkini taşıyor.
    ilk, ilk_hata = _tur(kok_a, depo_b)
    assert ilk == sir_b, "ayrışmada makine deposu otorite değil → kaldır-kur bulut sırrını değiştirir (secret_mismatch)"
    assert _UYARI in ilk_hata, "ayrışma ilk açılışta günlüğe yazılmadı (aparat)"
    ikinci, ikinci_hata = _tur(kok_a, depo_b)
    assert ikinci == sir_b
    assert _UYARI not in ikinci_hata, "ayrışma uyarısı HER açılışta yineleniyor — veri kökü eşitlenmedi"
    # Veri kökü artık makine deposunun değerini taşıyor: boş bir depoyla açılınca da aynı bulut sırrı (taşıma yolu).
    ucuncu, _ = _tur(kok_a, tmp_path / "depoBos")
    assert ucuncu == sir_b


def test_KARSIT_kaynaklar_ayniysa_UYARI_yok_sir_ayni(tmp_path):
    kok, depo = tmp_path / "kok", tmp_path / "depo"
    s1, _ = _tur(kok, depo)
    s2, hata = _tur(kok, depo)
    assert s1 == s2 and _UYARI not in hata


# ── Süreç içi (fark kapsamı + yazım hatası kolu): `test_KP_secrets_manager_hata_kollari` düzeneği ─────────────────────────────────────
@pytest.fixture
def sm_ortam(monkeypatch, tmp_path):
    import utils.file_acl as fa
    import utils.secrets_manager as sm

    (tmp_path / "veri" / "PEMF_GUI").mkdir(parents=True)
    monkeypatch.setenv("PEMF_DATA_DIR", str(tmp_path / "veri"))
    monkeypatch.setenv("APPDATA", str(tmp_path / "appdata"))
    monkeypatch.setenv("PEMF_DEVICE_IDENTITY_DIR", str(tmp_path / "makine"))
    monkeypatch.delenv("PEMF_DEVICE_REGISTRY_SECRET", raising=False)
    monkeypatch.setattr(sm, "_cache", None)
    monkeypatch.setattr(sm, "_dir_hardened", True)
    monkeypatch.setattr(sm, "_sertlestirme_sonraki", 0.0)
    monkeypatch.setattr(fa, "lock_down_file", lambda p, **k: True)
    monkeypatch.setattr(fa, "lock_down_dir", lambda p, **k: True)
    ilk = sm.get_secret("device_registry_secret")
    sm._kimlik_deposu_yaz("makine-deposundaki-otorite-sir")  # ayrışma: depo başka sır taşıyor
    monkeypatch.setattr(sm, "_cache", None)
    return sm, ilk


def test_KRITIK_surec_ici_ayrismada_veri_koku_ESITLENIR_ikinci_okumada_UYARI_yok(sm_ortam, monkeypatch, caplog):
    sm, ilk = sm_ortam
    with caplog.at_level(logging.INFO, logger=sm.logger.name):
        assert sm.get_secret("device_registry_secret") == "makine-deposundaki-otorite-sir" != ilk
    assert any(_UYARI in r.getMessage() for r in caplog.records)
    assert any("eşitlendi" in r.getMessage() for r in caplog.records)
    caplog.clear()
    monkeypatch.setattr(sm, "_cache", None)  # yeni açılış
    with caplog.at_level(logging.INFO, logger=sm.logger.name):
        assert sm.get_secret("device_registry_secret") == "makine-deposundaki-otorite-sir"
    assert not any(_UYARI in r.getMessage() for r in caplog.records)


def test_KARSIT_esitleme_YAZIMI_duserse_makine_deposu_yine_doner_uyari_gunlukte(sm_ortam, monkeypatch, caplog):
    sm, _ = sm_ortam

    def _yazilamaz(_doc):
        raise OSError("disk kilitli")

    monkeypatch.setattr(sm, "_save", _yazilamaz)
    with caplog.at_level(logging.WARNING, logger=sm.logger.name):
        assert sm.get_secret("device_registry_secret") == "makine-deposundaki-otorite-sir"
    assert any("eşitlenemedi" in r.getMessage() for r in caplog.records)
