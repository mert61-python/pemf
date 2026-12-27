# -*- coding: utf-8 -*-
"""`test_INCE7_hotspot_gocu_UYGULANINCA_yazilir_ve_KILIT` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

import hashlib
import subprocess
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pytest

from pemf_testkit.hotspot_winrt_sahte import PS51, SahteMakine


@pytest.fixture
def m(tmp_path):
    return SahteMakine(tmp_path)


def _kilit_adi(m: SahteMakine) -> str:
    yol = str(m.pd / "PEMF_System" / "hotspot.json").lower()
    return "Local\\PEMF-Hotspot-" + hashlib.sha256(yol.encode("utf-8")).hexdigest().upper()[:16]


def _tutucu(m: SahteMakine, birak: bool = True) -> tuple[subprocess.Popen, Path, Path]:
    """Kilidi alır, `birak_iste` gelene dek TUTAR (süre yok; güvenlik tavanı 120 sn), sonra bırakır ya da BIRAKMADAN çıkar (terk)."""
    tutuyor, birak_iste, birakti = m.tmp / "tutuyor.txt", m.tmp / "birak_iste.txt", m.tmp / "birakti.txt"
    son = (
        f"[System.IO.File]::WriteAllText('{birakti}', [string][DateTime]::UtcNow.Ticks); $k.ReleaseMutex()"
        if birak
        else "exit 0"
    )
    komut = (
        f"$k = New-Object System.Threading.Mutex($false, '{_kilit_adi(m)}'); [void]$k.WaitOne(); "
        f"[System.IO.File]::WriteAllText('{tutuyor}', 'x'); $n = 0; "
        f"while (-not (Test-Path -LiteralPath '{birak_iste}') -and $n -lt 6000) {{ [System.Threading.Thread]::Sleep(20); $n++ }}; {son}"
    )
    p = subprocess.Popen([str(PS51), "-NoProfile", "-NonInteractive", "-Command", komut])
    assert _bekle(tutuyor.exists, 60), "kilit tutucu süreç başlamadı (aparat)"
    return p, birak_iste, birakti


def _bekle(kosul, sn: float = 240.0) -> bool:
    son = time.monotonic() + sn
    while time.monotonic() < son:
        if kosul():
            return True
        time.sleep(0.02)
    return bool(kosul())


def _kos_arkada(ex: ThreadPoolExecutor, m: SahteMakine, isaret: Path, *a, **k):
    return ex.submit(m.kos, *a, ortam_ek={"SAHTE_KILIT_ISARETI": str(isaret)}, **k)
