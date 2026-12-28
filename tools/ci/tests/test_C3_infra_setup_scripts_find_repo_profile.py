# -*- coding: utf-8 -*-
"""C3 (istem 91 · PLAN-C §a, 2026-12-26) — `supabase/` · `deploy/` · `docker/` → `infra/`; kurulum betikleri DEPODAN koşunca profili bulur.

RİSK (sessiz): üç kurulum betiği dağıtım profilini üç yerde arar — pakette `_internal\\deploy`, EXE yanında `deploy`, depoda betiğin üst
dizini. Depo kolu taşımada unutulursa hata her betikte başka türlü saklanır: `setup_services.ps1` yalnız UYARI yazıp temel ortamla kurar
(at-rest şifreleme bayrağı profilden gelmez), `install_mosquitto_service.ps1` profili yok sayıp ESP kipini makine ortamından okur (1883
kuralı yanlış daralır). Paket kolları (`_internal\\deploy`, EXE yanı) DEĞİŞMEZ — sahadaki kurulum onları kullanır ve ÖNCELİKLİDİR.

Ölçüm: betiklerin KENDİ arama kodu (işlev / atama ifadesi) PowerShell ayrıştırıcısıyla çekilir, izin listesiyle denetlenir ve koşturulur;
betiklerin kendisi KOŞTURULMAZ (servis / güvenlik duvarına dokunmaz).
"""

from __future__ import annotations

import subprocess
import sys

import pytest

from pemf_testkit import cross as capraz
from pemf_testkit import kok
from pemf_testkit.shared.C3_infra_setup_scripts_find_repo_profile import BETIKLER, _bulunan

if sys.platform != "win32":
    capraz.atla("PowerShell betik anlamı Windows'ta ölçülür")

from pemf_testkit.shared.install_backend_service_FW_rule_by_content_D5H1 import (  # noqa: E402
    IZIN_PS,
    betik_fonksiyonu,
    ps_dizi,
)
from pemf_testkit.shared.setup_services_firewall_proof import PWSH, _ps_lit, _pwsh_file  # noqa: E402

if PWSH is None:
    capraz.atla("pwsh (PowerShell 7) bulunamadı")

KOK = kok()
DEPO_PROFILI = KOK / "infra" / "deploy"

#: betik → `-Mode` değerleri (ValidateSet)
KIPLER = [
    ("setup_services.ps1", "device"),
    ("setup_services.ps1", "server"),
    ("setup_services.ps1", "staging"),
    ("install_backend_service.ps1", "device"),
    ("install_backend_service.ps1", "server"),
    ("install_mosquitto_service.ps1", "device"),
    ("install_mosquitto_service.ps1", "server"),
]


@pytest.mark.parametrize(("betik", "mode"), KIPLER, ids=[f"{b.split('_')[0]}_{b.split('_')[1]}-{m}" for b, m in KIPLER])
def test_KRITIK_betik_DEPODAN_kosunca_infra_deploy_PROFILINI_bulur(tmp_path, betik, mode):
    app = KOK if betik == "install_mosquitto_service.ps1" else tmp_path / "bos_kurulum"
    bulunan = _bulunan(tmp_path, betik, app, BETIKLER, mode)
    beklenen = DEPO_PROFILI / f"{mode}.env"
    assert beklenen.is_file(), f"aparat: {beklenen} yok"
    assert bulunan == beklenen.resolve(), (
        f"{betik} -Mode {mode} depodan koşunca dağıtım profilini bulamıyor: {bulunan} (beklenen {beklenen}) — profil sessizce "
        "yok sayılır (at-rest şifreleme / ESP kipi makine ortamına düşer)"
    )


@pytest.mark.parametrize("betik", sorted({b for b, _ in KIPLER}))
def test_KRITIK_PAKET_profili_depo_koluna_USTUN_ve_yolu_AYNI(tmp_path, betik):
    """Sahadaki kurulum: `_internal\\deploy` > EXE yanı `deploy` > depo kolu — sıra ve paket yolları taşımadan ETKİLENMEZ."""
    app = tmp_path / "kurulum"
    dizin = app / "backend" / "server" / "scripts"
    dizin.mkdir(parents=True)
    kollar = [app / "infra" / "deploy", app / "deploy", app / "_internal" / "deploy"]  # en düşük öncelikten yükseğe
    for no, kol in enumerate(kollar):
        kol.mkdir(parents=True)
        (kol / "device.env").write_text(f"PEMF_KOL={no}\n", encoding="utf-8")
        calisma = tmp_path / f"k{no}"
        calisma.mkdir()
        bulunan = _bulunan(calisma, betik, app, dizin, "device")
        assert bulunan == (kol / "device.env").resolve(), f"{betik}: {kol} varken {bulunan} seçildi"


def test_KRITIK_eski_kok_dizinler_DEPODA_YOK_infra_altinda_VAR():
    r = subprocess.run(["git", "ls-files", "-z"], cwd=KOK, capture_output=True, timeout=120)
    assert r.returncode == 0, "git ls-files düştü"
    izlenen = [y.decode("utf-8") for y in r.stdout.split(b"\x00") if y]
    kalan = [y for y in izlenen if y.startswith(("supabase/", "deploy/", "docker/"))]
    assert not kalan, f"C3 taşımasından sonra eski kökte izlenen dosya: {kalan} (yeri `infra/`)"
    for ad in ("supabase", "deploy", "docker"):
        assert any(y.startswith(f"infra/{ad}/") for y in izlenen), f"infra/{ad}/ altında izlenen dosya yok"
