# -*- coding: utf-8 -*-
"""D6.05 (B-2.22) — güven sınırı belgeleri VARSAYILAN kurulumun gerçeğini anlatsın.

🔴 ÖLÇÜLEN DURUM (HEAD ebf1c3fe, 2026-10-28):
  · `backend/server/src/pemf_backend/api/README.md` `patient_router.py` satırı "(hasta-auth guard)" diyordu — `_enforce_patient_auth`
    yalnız `PEMF_REQUIRE_PATIENT_AUTH=1` iken çalışır, varsayılan `"0"`: ayrı bir operatör kapısı yok.
    Okuyan, hasta uçlarının ona dayandığını sanıyordu. Kliniğin TAMAMINI silme ise yalnız cihazın kendisinden (A-03).
  · `docs/ARCHITECTURE.md` "LAN (güvenli) — auth-muaf" diyordu — ayrıcalıklı sınıf (`security/auth.is_privileged_request`:
    dışa/içe aktarma, AI log silme, operatör kaydı) LAN'da da loopback ya da token ister.
  · 2.4.5 #G8: LE1 (2.4.0) klinik ağının toptan muafiyetini kaldırdı; iki belge "LAN güvenilir, token'sız" demeyi sürdürüyordu.
  · ARCHITECTURE hasta/seans satırı "at-rest şifreli + PII maskeleme" diyordu — maskeleme varsayılan KAPALI
    (`thdb_pii.py` `PEMF_MASK_HISTORY_PII` varsayılanı `"0"`, opt-in — sahip kararı; geri EKLENMEZ: varsayılan-açık YAPILMAZ).

Kapı varsayılanları ÜRÜN KAYNAĞINDAN okur VE testte PİNLER: varsayılan değişirse belge de güncellenmeli (kırmızı).
"""

from __future__ import annotations

import re
from pathlib import Path

from pemf_backend.common.path_utils import kaynak_kokunu_bul

KOK = Path(kaynak_kokunu_bul(__file__))
SRV_README = KOK / "backend" / "server" / "src" / "pemf_backend" / "api" / "README.md"
ARCH = KOK / "docs" / "ARCHITECTURE.md"
PATIENT_ROUTER = KOK / "backend" / "server" / "src" / "pemf_backend" / "api" / "patient_router.py"
THDB_PII = KOK / "backend" / "server" / "src" / "pemf_backend" / "database" / "thdb_pii.py"
AUTH = KOK / "backend" / "server" / "src" / "pemf_backend" / "security" / "auth.py"


def _oku(p: Path) -> str:
    return p.read_text(encoding="utf-8")


def _varsayilan(kaynak: Path, bayrak: str) -> str:
    bulunan = set(re.findall(r'os\.getenv\(\s*"' + re.escape(bayrak) + r'"\s*,\s*"([^"]*)"\s*\)', _oku(kaynak)))
    assert len(bulunan) == 1, f"{kaynak.name}: {bayrak} varsayılanı tek olmalı, bulunan {bulunan}"
    return bulunan.pop()


def _tek_satir(metin: str, anahtar: str) -> str:
    s = [x for x in metin.splitlines() if anahtar in x]
    assert len(s) == 1, f"'{anahtar}' satırı tam 1 kez olmalı, {len(s)}"
    return s[0]


def test_varsayilanlar_PINLI():
    assert _varsayilan(PATIENT_ROUTER, "PEMF_REQUIRE_PATIENT_AUTH") == "0", (
        "hasta-auth varsayılanı değişti — servers/README ve ARCHITECTURE güncellenmeli"
    )
    assert _varsayilan(THDB_PII, "PEMF_MASK_HISTORY_PII") == "0", (
        "PII maskesi varsayılanı değişti — ARCHITECTURE güncellenmeli (sahip kararı: varsayılan KAPALI)"
    )
    a = _oku(AUTH)
    assert "def is_privileged_request" in a and "def cihazin_kendisinden_mi" in a


def test_servers_readme_hasta_auth_VARSAYILAN_KAPALI_der():
    s = _tek_satir(_oku(SRV_README), "| `patient_router.py` |")
    assert "(hasta-auth guard)" not in s, (
        "servers/README: 'hasta-auth guard' varsayılan kurulumda YOK (PEMF_REQUIRE_PATIENT_AUTH=0)"
    )
    for b in (
        "PEMF_REQUIRE_PATIENT_AUTH=1",
        "VARSAYILAN KAPALI",
        "LE1",
        "eşleştirme",
        "A-03",
        "cihazin_kendisinden_mi",
    ):
        assert b in s, f"servers/README patient_router satırı '{b}' içermeli"
    assert "token'sız erişir" not in s, "LAN'daki istemci hasta uçlarına anahtarsız ERİŞEMEZ (LE1)"


def test_architecture_LAN_siniri_AYRICALIKLI_sinifi_anar():
    s = _tek_satir(_oku(ARCH), "1. **LAN")
    for b in ("is_privileged_request", "A-03", "delete_all"):
        assert b in s, f"ARCHITECTURE LAN satırı '{b}' içermeli"


def test_architecture_klinik_agi_ESLESTIRME_ister_durdurma_ANAHTARSIZ_der():
    """LE1: anahtarsız durdurma uçları koddan okunur; liste değişirse belge de güncellenir."""
    from pemf_backend.security import auth

    s = _tek_satir(_oku(ARCH), "1. **LAN")
    assert auth.lan_istegi_mi("192.168.1.20") and not auth.is_exempt("/api/patients")
    for b in ("lan_istegi_mi", "LE1", "/api/auth/exchange", "/api/auth/token", *auth._EXEMPT_EXACT):
        assert b in s, f"ARCHITECTURE LAN satırı '{b}' içermeli"
    assert "auth-muaf" not in s and "güvenilir sayılır" not in s, "klinik ağı toptan muaf DEĞİL (LE1)"


def test_architecture_PII_maskesi_OPT_IN_der():
    s = _tek_satir(_oku(ARCH), "| Hasta/seans |")
    assert not re.search(r"\+ PII maskeleme\s*\|", s), (
        "ARCHITECTURE: PII maskeleme varsayılan KAPALI — koşulsuz anılmaz"
    )
    for b in ("PEMF_MASK_HISTORY_PII=1", "opt-in", "VARSAYILAN KAPALI", "A-09"):
        assert b in s, f"ARCHITECTURE hasta/seans satırı '{b}' içermeli"
