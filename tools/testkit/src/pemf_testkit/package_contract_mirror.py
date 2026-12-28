# -*- coding: utf-8 -*-
"""C0 (Y364 · PLAN-C §b C0-2) — spec'i GEÇİCİ AYNA proje kökünde koşan testlerin ortak düzeneği.

Spec artık paket içi yolları tek tablodan okur (`tools/build/package_contract.py` → `backend/server/src/pemf_backend/common/package_paths.py`) ve git'te
izlenen ZORUNLU girdilerden biri yoksa derlemeyi DURDURUR. Ayna kök bu ikisini taşımazsa spec ilk satırlarda düşer ve testin asıl
ölçtüğü dal (D4.27 / 4B-2.5 / Y369) hiç koşmaz. Düzenek: tablo + sözleşme + depo kökü işareti KOPYALANIR; zorunlu girdiler (dizin
→ boş dizin, dosya → gerçeğinin kopyası) ayna kökte YOKSA kurulur — testin kendi koyduğu girdiye dokunulmaz.
"""

from __future__ import annotations

import shutil
from pathlib import Path

from pemf_testkit import kok

KOK = kok()

_SOZLESME_DOSYALARI = (
    "tools/build/package_contract.py",
    "backend/server/src/pemf_backend/common/package_paths.py",
    "pyproject.toml",
)


def sozlesme_aynasi(ayna: Path) -> Path:
    """Ayna köke paket sözleşmesini ve eksik zorunlu girdileri kur; ayna kökü döner."""
    import importlib.util

    for rel in _SOZLESME_DOSYALARI:
        hedef = ayna / rel
        if not hedef.exists():
            hedef.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(KOK / rel, hedef)
    tanim = importlib.util.spec_from_file_location(
        "_ayna_paket_sozlesmesi", KOK / "tools" / "build" / "package_contract.py"
    )
    ps = importlib.util.module_from_spec(tanim)
    tanim.loader.exec_module(ps)
    for rel in [rel for rel, _hedef in ps.ZORUNLU_GIRDILER] + [ps.EXE_SIMGESI]:
        gercek, kopya = KOK / rel, ayna / rel
        if kopya.exists():
            continue
        if gercek.is_dir():
            kopya.mkdir(parents=True)
        else:
            kopya.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(gercek, kopya)
    return ayna
