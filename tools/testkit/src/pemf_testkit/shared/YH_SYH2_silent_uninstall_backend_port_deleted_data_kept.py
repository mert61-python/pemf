# -*- coding: utf-8 -*-
"""`test_YH_SYH2_silent_uninstall_backend_port_deleted_data_kept` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_root_isolation.py
"""

from __future__ import annotations

import os
import re
from pathlib import Path

import pytest

from pemf_testkit import kok, nsis_rig

KOK = kok()
HOOKS = KOK / "launcher" / "app" / "windows" / "hooks.nsi"


def _makensis() -> str | None:
    adaylar = [os.environ.get("PEMF_MAKENSIS", "")]
    if os.environ.get("LOCALAPPDATA"):
        adaylar.append(str(Path(os.environ["LOCALAPPDATA"]) / "tauri" / "NSIS" / "makensis.exe"))
    return next((a for a in adaylar if a and Path(a).is_file()), None)


def _post_govdesi(metin: str) -> str:
    m = re.search(r"^!macro\s+NSIS_HOOK_POSTUNINSTALL\s*$(.*?)^!macroend\s*$", metin, flags=re.M | re.S)
    assert m, "hooks.nsi'de NSIS_HOOK_POSTUNINSTALL makrosu yok"
    return m.group(1)


def _kanca_kopyasi(hedef: Path, sahte_yerel: Path, sahte_dolasan: Path) -> None:
    metin = HOOKS.read_text(encoding="utf-8")
    metin = metin.replace("$LOCALAPPDATA", str(sahte_yerel)).replace("$APPDATA", str(sahte_dolasan))
    metin = re.sub(
        r"^(\s*)(DeleteRegKey|DeleteRegValue)\b.*$", r'\1DetailPrint "kayit-defteri-atlandi"', metin, flags=re.M
    )
    # GÜVENLİK ÖN DENETİMİ — koşturulacak gövde (POSTUNINSTALL) gerçek kaynağa dokunamaz. Tam yorum satırları (`;`) komut değildir
    # (gövdenin açıklaması PREUNINSTALL'ın `taskkill`ini anar); satır sonu yorumları bilerek TARANIR (ihtiyatlı).
    govde = "\n".join(s for s in _post_govdesi(metin).splitlines() if not s.lstrip().startswith(";"))
    yasak = [
        y
        for y in (
            "$LOCALAPPDATA",
            "$APPDATA",
            "$PROFILE",
            "$PROGRAMFILES",
            "$DESKTOP",
            "$SMPROGRAMS",
            "DeleteRegKey",
            "DeleteRegValue",
            "nsExec",
            "ExecWait",
            "taskkill",
            "Stop-Process",
        )
        if y in govde
    ]
    if yasak:
        pytest.fail(f"kanca kopyası GÜVENLİ DEĞİL, koşturulmadı: {yasak}")
    hedef.write_text(metin, encoding=nsis_rig.BETIK_KODLAMASI)


_VERI_KOKU = "C:\\ProgramData\\PEMF_System\\PEMF_GUI"


def _kur(tmp: Path) -> dict[str, Path]:
    kur, yerel, dolasan = tmp / "kur", tmp / "yerel", tmp / "dolasan"
    for d in (kur / "runtime", kur / "ai_models", yerel / "PEMF_System", dolasan / "com.pemfmedical.vetclient"):
        d.mkdir(parents=True, exist_ok=True)
    (kur / "backend.port").write_text("8123", encoding="ascii")
    (kur / "veri_koku.txt").write_bytes(_VERI_KOKU.encode("utf-16-le"))
    (kur / "installed_packages.json").write_text('{"app": "a"}', encoding="utf-8")
    (kur / "auth_session.bin").write_bytes(b"\x01\x02")
    (kur / "runtime" / "r.txt").write_text("r", encoding="utf-8")
    (kur / "ai_models" / "m.bin").write_bytes(b"m")
    (yerel / "PEMF_System" / "hotspot.log").write_text("h", encoding="utf-8")
    (dolasan / "com.pemfmedical.vetclient" / "x.txt").write_text("x", encoding="utf-8")
    return {"kur": kur, "yerel": yerel, "dolasan": dolasan}


def _korunanlar_yerinde(d: dict[str, Path]) -> list[str]:
    beklenen = [
        d["kur"] / "installed_packages.json",
        d["kur"] / "auth_session.bin",
        d["kur"] / "runtime" / "r.txt",
        d["kur"] / "ai_models" / "m.bin",
        d["yerel"] / "PEMF_System" / "hotspot.log",
        d["dolasan"] / "com.pemfmedical.vetclient" / "x.txt",
    ]
    return [str(p) for p in beklenen if not p.exists()]
