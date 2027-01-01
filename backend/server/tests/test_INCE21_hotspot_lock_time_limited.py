# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""INC-E-21 (R4 artımlı R4a-4 GY-3 · Y634 · R243 E:G5-H) — `backend/server/scripts/start_hotspot.ps1` hotspot kilidi SÜRESİZ tutulamaz.

ÖLÇÜLEN: INC-E-7'nin adlandırılmış kilidi süreç ömrü boyunca tutuluyor; kilit İÇİNDEKİ WinRT beklemeleri (`AsTask(...).Wait(-1)` — açılış
`AwaitResult` / `AwaitAction`, kapanış `$bekle`) SÜRESİZDİ ve bekleyen koşu 130 sn bekliyordu (backend açılış koşusunun 120 sn bütçesinden
UZUN). Asılı bir StartTethering / ConfigureAccessPoint kilidi sonsuza dek tutar, sonraki HER bekçi koşusu "atlandı" der, hotspot kapanırsa
yeniden başlatmaya dek açılmazdı (2.4.2'de kilit yoktu; sonraki koşu kendini onarıyordu). Artık: kilit beklemesi ≤ 60 sn, her WinRT
beklemesi `Wait-PemfGorev` ile üst sınırlı (aşılırsa istisna → olağan hata kolu); iki sınırın toplamı backend bütçesine sığar.
Davranış: `Wait-PemfGorev` betikten AYNEN çıkarılıp PS 5.1'de bitmeyen / biten .NET görevleriyle koşturulur (gerçek WinRT gerekmez).
"""

from __future__ import annotations

import os
import re
import subprocess
import time

import pytest

from pemf_testkit import kok

KOK = kok()
PS1 = KOK / "backend" / "server" / "scripts" / "start_hotspot.ps1"
BACKEND = KOK / "backend" / "server" / "src" / "pemf_backend" / "backend_service.py"


def _betik() -> str:
    return PS1.read_text(encoding="utf-8-sig")


def _sayi(ad: str) -> int:
    m = re.search(rf"^\${ad}\s*=\s*(\d+)\s*$", _betik(), re.M)
    assert m, f"${ad} tanımı yok"
    return int(m.group(1))


def test_KRITIK_INCE21_kilit_icinde_SURESIZ_WinRT_beklemesi_YOK():
    metin = _betik()
    assert "Wait(-1)" not in metin, "süresiz WinRT beklemesi geri geldi (asılı koşu kilidi sonsuza dek tutar)"
    # Görev beklemeleri TEK yerde, üst sınırla: AwaitResult / AwaitAction / kapanış `$bekle` hepsi Wait-PemfGorev'i çağırır.
    assert len(re.findall(r"\$nt\.Wait\(", metin)) == 1, "WinRT görevi Wait-PemfGorev dışında bekleniyor"
    for ad in ("function AwaitResult", "function AwaitAction", "$bekle = {"):
        satir = next(s for s in metin.splitlines() if ad in s)
        assert "Wait-PemfGorev $nt" in satir, (ad, satir)


def test_KRITIK_INCE21_kilit_beklemesi_EN_COK_60_sn_ve_sinirlar_BACKEND_butcesine_sigar():
    kilit, winrt = _sayi("KilitBeklemeMs"), _sayi("script:WinRtBeklemeMs")
    assert kilit <= 60000, f"kilit beklemesi {kilit} ms > 60 sn"
    assert "WaitOne($KilitBeklemeMs)" in _betik()
    assert 1000 <= winrt <= 30000, winrt
    m = re.search(r"def _start_hotspot_safe.*?timeout=(\d+)", BACKEND.read_text(encoding="utf-8"), re.S)
    assert m, "backend hotspot bütçesi bulunamadı"
    assert (kilit + winrt) / 1000 < int(m.group(1)), (
        "kilit beklemesi + bir WinRT beklemesi backend açılış bütçesini aşar"
    )


def _ps(govde: str) -> subprocess.CompletedProcess:
    islev = re.search(r"^function Wait-PemfGorev\(\$nt\) \{\n.*?\n\}\n", _betik(), re.M | re.S)
    assert islev, "Wait-PemfGorev tanımı bulunamadı"
    kod = (
        "$ErrorActionPreference = 'Stop'\n$script:WinRtBeklemeMs = 300\nfunction Get-PemfKalanMs { 60000 }\n"
        + islev.group(0)
        + govde
    )
    return subprocess.run(
        ["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", kod],
        capture_output=True,
        text=True,
        timeout=60,
        creationflags=0x08000000,
        encoding="utf-8",
        errors="replace",
    )


@pytest.mark.skipif(os.name != "nt", reason="Windows yok")
def test_KRITIK_INCE21_BITMEYEN_WinRT_gorevi_sinirda_istisna_verir():
    t0 = time.monotonic()
    r = _ps(
        "$t = (New-Object 'System.Threading.Tasks.TaskCompletionSource[bool]').Task\n"
        "try { Wait-PemfGorev $t; 'BEKLEDI-BITTI' } catch { 'ISTISNA ' + $_.Exception.Message }\n"
    )
    assert "ISTISNA" in r.stdout and "sn'de bitmedi" in r.stdout, (r.stdout, r.stderr[-400:])
    assert "BEKLEDI-BITTI" not in r.stdout
    assert time.monotonic() - t0 < 30, "üst sınır uygulanmadı (süresiz bekledi)"


@pytest.mark.skipif(os.name != "nt", reason="Windows yok")
def test_KARSIT_INCE21_BITEN_gorev_istisnasiz_gecer():
    r = _ps("$t = [System.Threading.Tasks.Task]::FromResult(7)\nWait-PemfGorev $t; 'TAMAM ' + $t.Result\n")
    assert "TAMAM 7" in r.stdout, (r.stdout, r.stderr[-400:])
