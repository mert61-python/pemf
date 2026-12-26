# -*- coding: utf-8 -*-
"""INC-E-9 (E:G4a erken incelemesi G4a-4 · R243 E:G4b) — hotspot betiğinin ProgramData'ya yazdığı HER dosya kaldırma envanterinde.

R4b-F.1 (G4a) `C:\\ProgramData\\PEMF_System\\hotspot_durum.json`u ekledi (kullanıcının kendi hotspot ADINI taşır) ama ne kaldırma envanterine
(`backend/server/scripts/pemf_footprint.ps1` — teardown raporu + temizlik TEK kaynağı) ne Inno `[UninstallDelete]`e (`tools/build/PEMF_Backend_Setup.iss`)
girdi; kaldırmadan sonra kalıyordu (hotspot.json ikisinde de vardı). KAPI betiği okur: `Join-Path $env:ProgramData 'PEMF_System\\…'` ile
kurulan her yol iki listede de olmalı; LOCALAPPDATA kopyaları kullanıcı başına `AppData\\Local\\PEMF_System` satırıyla kapsanır.
"""

from __future__ import annotations

import re
from pathlib import Path

KOK = Path(__file__).resolve().parents[1]
BETIK = KOK / "backend" / "server" / "scripts" / "start_hotspot.ps1"
AYAK_IZI = KOK / "backend" / "server" / "scripts" / "pemf_footprint.ps1"
INNO = KOK / "tools" / "build" / "PEMF_Backend_Setup.iss"


def _programdata_yollari() -> set[str]:
    metin = BETIK.read_text(encoding="utf-8-sig")
    yollar = set(re.findall(r"Join-Path \$env:ProgramData '(PEMF_System\\[^']+)'", metin))
    assert {"PEMF_System\\hotspot.json", "PEMF_System\\hotspot_durum.json"} <= yollar, yollar  # aparat: desen kaymadı
    return yollar


def _uninstall_delete() -> list[str]:
    satirlar = INNO.read_bytes().decode("utf-8", errors="replace").splitlines()
    bolum, sonuc = "", []
    for s in satirlar:
        t = s.strip()
        if t.startswith("[") and t.endswith("]"):
            bolum = t.lower()
        elif bolum == "[uninstalldelete]" and t and not t.startswith(";"):
            sonuc.append(t)
    return sonuc


def test_KRITIK_INCE9_ProgramData_hotspot_dosyalari_AYAK_IZI_envanterinde():
    metin = AYAK_IZI.read_text(encoding="utf-8-sig")
    eksik = [
        y
        for y in sorted(_programdata_yollari())
        if not re.search(
            r"@\{\s*Kind\s*=\s*'Abs';\s*Path\s*=\s*'C:\\ProgramData\\"
            + re.escape(y)
            + r"';[^}]*Kvkk\s*=\s*\$false\s*\}",
            metin,
        )
    ]
    assert not eksik, f"kaldırma envanterinde (pemf_footprint.ps1) eksik: {eksik} — kaldırmadan sonra kalır"
    assert re.search(r"Kind\s*=\s*'PerUser';\s*Path\s*=\s*'AppData\\Local\\PEMF_System'", metin), (
        "LOCALAPPDATA kopyaları kapsanmıyor"
    )


def test_KRITIK_INCE9_ProgramData_hotspot_dosyalari_INNO_UninstallDelete_te():
    girdiler = _uninstall_delete()
    eksik = [
        y
        for y in sorted(_programdata_yollari())
        if not any(
            re.fullmatch(r'Type:\s*files;\s*Name:\s*"\{commonappdata\}\\' + re.escape(y) + '"', g) for g in girdiler
        )
    ]
    assert not eksik, f"Inno [UninstallDelete] eksik: {eksik}"
