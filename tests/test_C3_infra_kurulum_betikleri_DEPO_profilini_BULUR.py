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
from pathlib import Path

import capraz
import pytest

if sys.platform != "win32":
    capraz.atla("PowerShell betik anlamı Windows'ta ölçülür")

from test_install_backend_service_FW_kurali_ICERIKLE_D5H1 import IZIN_PS, betik_fonksiyonu, ps_dizi  # noqa: E402
from test_setup_services_firewall_kaniti import PWSH, _ps_lit, _pwsh_file  # noqa: E402

if PWSH is None:
    capraz.atla("pwsh (PowerShell 7) bulunamadı")

KOK = Path(__file__).resolve().parents[1]
BETIKLER = KOK / "backend" / "server" / "scripts"
DEPO_PROFILI = KOK / "infra" / "deploy"
_KOMUT = ("Join-Path", "Test-Path", "Where-Object", "Select-Object")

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

_ATAMA_CEK = """
@@IZIN_PS@@
$t = $null; $h = $null
$ast = [System.Management.Automation.Language.Parser]::ParseFile(@@BETIK@@, [ref]$t, [ref]$h)
if ($h.Count) { Write-Output "PARSE-ERROR"; exit 3 }
$a = @($ast.EndBlock.Statements | Where-Object {
    $_ -is [System.Management.Automation.Language.AssignmentStatementAst] -and $_.Left.Extent.Text -eq '$ProfilDosyasi' })
if ($a.Count -ne 1) { Write-Output "ATAMA-SAYISI $($a.Count)"; exit 4 }
$ihlal = _IzinDisi $a[0] @@KOMUT@@ @()
if ($ihlal) { Write-Output ("IZIN-DISI " + $ihlal); exit 5 }
[System.IO.File]::WriteAllText(@@CIKTI@@, $a[0].Extent.Text, [System.Text.UTF8Encoding]::new($false))
Write-Output "OK"
"""


def _arama_kodu(tmp: Path, betik: str, app: Path, betik_dizini: Path, mode: str) -> str:
    """Betiğin kendi profil araması → `$ProfilDosyasi` (kurulum dizini `app`, betiğin durduğu dizin `betik_dizini`)."""
    if betik != "install_mosquitto_service.ps1":
        islev = betik_fonksiyonu(tmp, "Get-PemfProfilEnvDosyasi", BETIKLER / betik, _KOMUT, ())
        return f"{islev}\n$ProfilDosyasi = Get-PemfProfilEnvDosyasi {_ps_lit(app)} '{mode}' {_ps_lit(betik_dizini)}\n"
    cikti = tmp / "atama.txt"
    r = _pwsh_file(
        tmp,
        "cek_atama.ps1",
        _ATAMA_CEK.replace("@@IZIN_PS@@", IZIN_PS)
        .replace("@@BETIK@@", _ps_lit(BETIKLER / betik))
        .replace("@@KOMUT@@", ps_dizi(_KOMUT))
        .replace("@@CIKTI@@", _ps_lit(cikti)),
    )
    assert r.returncode == 0 and "OK" in r.stdout, (
        f"{betik}: $ProfilDosyasi ataması çekilemedi (rc={r.returncode}): {r.stdout}{r.stderr}"
    )
    # Bu betikte iki kök birdir: `$GuiRoot` = betiğin üst dizini (depoda depo kökü, kurulumda EXE dizini).
    return f"$GuiRoot = {_ps_lit(app)}\n$Mode = '{mode}'\n{cikti.read_text(encoding='utf-8')}\n"


def _bulunan(tmp: Path, betik: str, app: Path, betik_dizini: Path, mode: str) -> Path | None:
    r = _pwsh_file(
        tmp, "ara.ps1", _arama_kodu(tmp, betik, app, betik_dizini, mode) + 'Write-Output "BULUNAN=$ProfilDosyasi"\n'
    )
    assert r.returncode == 0 and "BULUNAN=" in r.stdout, f"sürücü düştü (rc={r.returncode}): {r.stdout}{r.stderr}"
    yol = r.stdout.split("BULUNAN=")[1].strip()
    return Path(yol).resolve() if yol else None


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
