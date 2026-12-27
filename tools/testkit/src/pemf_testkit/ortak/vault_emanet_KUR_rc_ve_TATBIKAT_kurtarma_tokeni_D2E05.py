# -*- coding: utf-8 -*-
"""`test_vault_emanet_KUR_rc_ve_TATBIKAT_kurtarma_tokeni_D2E05` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

import json
import sys

import pytest
from cryptography.fernet import Fernet

from pemf_testkit.betik_alt_sureci import betik_modulu
from pemf_testkit.sahte_vault_sunucusu import SahteVault, sqlcipher_mod

KOK = "kok-sahte-d2e05"
KURTARMA = "kurtarma-sahte-d2e05"
IPTAL = "iptal-sahte-d2e05"
SQL_ANAHTARI = "d2e05-sql-anahtari"
ON_YIL_SN = 10 * 365 * 24 * 3600


def _sqlcipher():
    return sqlcipher_mod()


@pytest.fixture()
def ortam(tmp_path, monkeypatch):
    """Sentetik kökler (PROGRAMDATA / APPDATA / PEMF_DATA_DIR klon TEMP'inde) + sentetik Vault kurtarma dosyası."""
    for ad in ("PROGRAMDATA", "APPDATA"):
        (tmp_path / ad.lower()).mkdir()
        monkeypatch.setenv(ad, str(tmp_path / ad.lower()))
    monkeypatch.setenv("PEMF_DATA_DIR", str(tmp_path / "veri"))
    ve = betik_modulu("vault_emanet")
    dosya = tmp_path / "pemf-vault-kurtarma.json"
    dosya.write_text(json.dumps({"root_token": KOK, "keys_base64": ["sahte"]}), encoding="utf-8")
    monkeypatch.setattr(ve, "KURTARMA_DOSYASI", dosya)
    return ve, tmp_path


def _kos(ve, monkeypatch, capsys, adres: str, *arg: str) -> tuple[int, str]:
    monkeypatch.setattr(ve, "ADRES", adres)
    monkeypatch.setattr(ve, "_KURTARMA_TOKENI", None, raising=False)
    monkeypatch.setattr(sys, "argv", ["vault_emanet.py", *arg])
    try:
        rc = ve.main()
        mesaj = ""
    except SystemExit as e:
        rc = e.code if isinstance(e.code, int) else 1
        mesaj = "" if isinstance(e.code, int) or e.code is None else str(e.code)
    c = capsys.readouterr()
    return rc, c.out + c.err + mesaj


def _vault(**k) -> SahteVault:
    emanet = {"auto.sqlcipher_key": SQL_ANAHTARI, "auto.patient_fernet_key": Fernet.generate_key().decode()}
    return SahteVault(kok=KOK, kurtarma=KURTARMA, iptal=IPTAL, emanet=emanet, **k)
