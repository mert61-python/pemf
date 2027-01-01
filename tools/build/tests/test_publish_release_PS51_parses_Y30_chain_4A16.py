# -*- coding: utf-8 -*-
r"""4A-1.6 (A1 incelemesi; 4-B ile) — Y30'un taşıyıcısı `publish_release.ps1` Windows PowerShell 5.1'de AYRIŞTIRILAMIYOR.

ÖLÇÜLEN (A1, 2026-10-11; `_inceleme/kayit/k3_ps51_ayristir.txt`, `k3_sonda.txt`): dosya BOM'suz UTF-8 ve `:49`daki çift tırnaklı
dizgede `—` (U+2014) var. 5.1 BOM'suz betiği ANSI (cp1254/1252) okur → E2 80 94 baytlarının sonuncusu `”` (U+201D) olur ve
PowerShell bunu TIRNAK sayar → "The string is missing the terminator" (2 ayrıştırma hatası). `KULLANIM` satırı betiği
`.\tools\release\publish_release.ps1` diye çağırıyor (Windows'un varsayılan kabuğu 5.1). Gölgeli publish 5.1'de: süit rc 3 ve rc 0'da
kayıt BOŞ (süit hiç çağrılmaz), rc 9 — betik hiç başlamaz (fail-closed: yayın da olmaz). D4.10 kapısı yalnız pwsh'ta ölçüyor.
`prerelease_suite.ps1` (BOM'lu) 5.1'de ayrışır ve çıkış kodlarını pwsh ile AYNI taşır (0/1/5/3 ölçüldü).

Kapı: (1) 5.1 ayrıştırıcısı publish + süit betiğinde 0 hata; (2) gölgeli publish 5.1'de: süit rc 3 → kayıt YALNIZ `SUIT`, rc 9 "Y30";
süit rc 0 → `SUIT` → `GIT credential fill` (D4.10'un pwsh kapısının 5.1 ikizi).
"""

from __future__ import annotations

import os
import shutil
import subprocess
from pathlib import Path

import pytest

from pemf_testkit import cross as capraz
from pemf_testkit import kok
from pemf_testkit.shared.prerelease_suite_Y30_D410 import _publish_golge

KOK = kok()
BETIKLER = KOK / "tools" / "release"
_PS51 = shutil.which("powershell.exe")

pytestmark = pytest.mark.skipif(
    (os.name != "nt" or not _PS51) and not capraz.ZORUNLU, reason="Windows PowerShell 5.1 yalnız Windows'ta"
)


def _bom(yol: Path, metin: str) -> None:
    yol.write_bytes(b"\xef\xbb\xbf" + metin.encode("utf-8"))


def test_KRITIK_publish_ve_suit_betigi_PS51_ayristiricisinda_HATASIZ(tmp_path):
    betik = (
        "foreach ($d in $args) { $t = $null; $e = $null; "
        "[void][System.Management.Automation.Language.Parser]::ParseFile($d, [ref]$t, [ref]$e); "
        "Write-Host ('AYRISTIR ' + $e.Count + ' ' + (Split-Path -Leaf $d)) }"
    )
    _bom(tmp_path / "a.ps1", betik)
    r = subprocess.run(
        [
            _PS51,
            "-NoProfile",
            "-NonInteractive",
            "-ExecutionPolicy",
            "Bypass",
            "-File",
            str(tmp_path / "a.ps1"),
            str(BETIKLER / "publish_release.ps1"),
            str(BETIKLER / "prerelease_suite.ps1"),
            str(BETIKLER / "run_gates.ps1"),
        ],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=180,
    )
    satirlar = [s for s in r.stdout.splitlines() if s.startswith("AYRISTIR")]
    assert len(satirlar) == 3, r.stdout + r.stderr
    hatali = [s for s in satirlar if not s.startswith("AYRISTIR 0 ")]
    assert not hatali, f"Windows PowerShell 5.1 betiği AYRIŞTIRAMIYOR (BOM'suz UTF-8 + ASCII dışı): {hatali}"


def test_KRITIK_PS51_publish_SUIT_GECMEZSE_durur_GECERSE_ilerler(tmp_path):
    rc3, k3, c3 = _publish_golge(tmp_path, suit_rc=3, kabuk=_PS51)
    assert k3 == ["CI", "MT", "SUIT"] and rc3 == 9 and "Y30" in c3, (
        f"5.1: süit düşünce yalnız kapılar + Y30 bekleniyordu: rc={rc3} {k3}\n{c3[-600:]}"
    )
    rc0, k0, c0 = _publish_golge(tmp_path, suit_rc=0, kabuk=_PS51)
    assert k0 == ["CI", "MT", "SUIT", "GIT credential fill .CI.MT.SUIT"], (
        f"5.1: süit geçince kapılar → GIT bekleniyordu: rc={rc0} {k0}\n{c0[-600:]}"
    )
