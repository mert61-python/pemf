# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""BETİK ALT SÜRECİ — `tools/{dev,build,ci,release}/*.py` betiklerini conftest yolları OLMADAN, yalıtılmış ortamda koşturan yardımcı.

⚠️ BU DOSYA BİR TEST DEĞİL, YARDIMCIDIR (`topology.py` deseni): adı `test_*` olmadığı için pytest
onu TOPLAMAZ.

NEDEN: `tools/testkit/src/pemf_testkit/plugin.py` süreç yoluna depo kökü + `backend/server/src/pemf_backend` ekler; bir betiği süreç İÇİNDE
çağıran test, betiğin KENDİ yol kurulumu bozuk olsa da YEŞİL kalır. F4 artığı betikler tam böyle
haftalarca ölü kaldı (D0Ö.19/20/21). Davranış kolları ALT SÜREÇTE koşmalı.

⚠️ GÜVENLİK: ortam İZİN LİSTESİDİR — tüm `PEMF_*`/`SUPABASE_*` dışarıda; APPDATA, LOCALAPPDATA,
PROGRAMDATA, USERPROFILE, HOME, TEMP verilen sahte kökte; kasa null. Test bekçisi alt sürece
GEÇMEZ: bu yardımcıyla ağ gerektiren hiçbir şey koşturulmamalı.

⚠️ SINIRI (D0Ö.20 ek): bu bir ORTAM YÖNLENDİRMESİDİR, işletim sistemi engeli DEĞİL — alt süreç aynı
kullanıcı belirteciyle koşar. Gerçek `C:\\ProgramData\\PEMF_System\\PEMF_GUI` sırlarından yalnız
yollarını ORTAM DEĞİŞKENLERİNDEN türeten betikler korunur. Yolu SABİT kodlayan betik
(ör. `tools/dev/supabase_sql.py` `_sir_dosyalari`) bu yardımcıyla KOŞTURULMAZ. "Kasa null" yalnız
python-keyring'i kapsar (cmdkey / win32cred kapsam dışı).
"""

from __future__ import annotations

import importlib.util
import os
import subprocess
import sys
from pathlib import Path

from pemf_testkit import kok

KOK = kok()
#: C5: betiklerin durduğu gruplar; ad TAM BİR grupta bulunmalı (`betik_yolu`).
BETIK_GRUPLARI = tuple(KOK / "tools" / g for g in ("dev", "build", "ci", "release"))

#: Alt sürece taşınan ortam — yalnız işletim sistemi/yorumlayıcı için gerekenler.
TASINAN = (
    "SYSTEMROOT",
    "SYSTEMDRIVE",
    "WINDIR",
    "COMSPEC",
    "PATHEXT",
    "PATH",
    "NUMBER_OF_PROCESSORS",
    "PROCESSOR_ARCHITECTURE",
    "OS",
)


def yalitik_ortam(kok: Path) -> dict:
    """İzin-listeli alt süreç ortamı; kullanıcı/makine kökleri `kok` altında sahte dizinler."""
    env = {k: os.environ[k] for k in TASINAN if k in os.environ}
    for ad in ("APPDATA", "LOCALAPPDATA", "PROGRAMDATA", "USERPROFILE", "HOME", "TEMP", "TMP"):
        yol = kok / ad.lower()
        yol.mkdir(parents=True, exist_ok=True)
        env[ad] = str(yol)
    env.update(
        {
            "PYTHONIOENCODING": "utf-8",
            "PYTHONDONTWRITEBYTECODE": "1",
            "PYTHON_KEYRING_BACKEND": "keyring.backends.null.Keyring",
        }
    )
    assert not [k for k in env if k.upper().startswith(("PEMF_", "SUPABASE_"))]
    return env


def kostur(arg: list[str], cwd: Path, env: dict, sure: float = 300) -> subprocess.CompletedProcess:
    return subprocess.run(
        [sys.executable, *arg],
        cwd=str(cwd),
        env=env,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=sure,
    )


def betik_yolu(ad: str) -> Path:
    """`<ad>.py` → grubundaki yolu; yok / iki grupta birden → AssertionError (yanlış kopya ölçülmesin)."""
    bulunan = [p for g in BETIK_GRUPLARI if (p := g / f"{ad}.py").is_file()]
    assert len(bulunan) == 1, f"{ad}.py tools/ altında tek yerde olmalı: {bulunan}"
    return bulunan[0]


def betik_modulu(ad: str):
    """Betiği süreç İÇİNE modül olarak yükle (⚠️ conftest yolları VAR — yalnız mantık kolları için)."""
    spec = importlib.util.spec_from_file_location(f"betik_kapi_{ad}", betik_yolu(ad))
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m
