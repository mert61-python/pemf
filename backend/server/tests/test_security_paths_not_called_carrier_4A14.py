# -*- coding: utf-8 -*-
"""4A-1.4 (A1 incelemesi) — D4.11'de kaldırılan `GUVENLIK_YOLLARI` hâlâ "garanti/taşıyıcı" diye anılıyor mu? (BAYAT BELGE)

ÖLÇÜLEN (A1, 2026-10-11): `launcher/core/src/install.rs:155-156` (jeton bayrağının doc-yorumu): "SEANS / ACIL DURDUR / SENSOR
IZLEME HICBIR KOSULDA KAPILANMAZ — bu, jeton modulunun kendi `GUVENLIK_YOLLARI` listesiyle garanti altinda". Liste D4.11'de
silindi (zaten üretimde hiç eşleşmiyordu); bayrağı açacak kişiye YANLIŞ taşıyıcıyı gösterir. 4-A belge düzeltmesi yalnız
Python/Markdown/device.env'e baktı (`.rs` atlandı).

Kapı: izlenen her dosyada `GUVENLIK_YOLLARI` geçişi YALNIZ geçmiş-anlatımı yapan bilinen dosyalarda olabilir (tarihli anlık
görüntü `docs/open-items-2026-09-12.md` dahil). Başka her geçiş KIRMIZI. `git ls-files` kümesinde okunur (temiz ağaç ölçümü).
"""

from __future__ import annotations

import subprocess
from pathlib import Path

from pemf_testkit import kok

KOK = kok()
_GECMIS_ANLATAN = {
    "backend/server/src/pemf_backend/security/token.py",
    "docs/TOKEN-SYSTEM.md",
    "docs/open-items-2026-09-12.md",  # tarihli anlık görüntü (4-A açık #9)
    "backend/server/tests/test_token_balance_visibility.py",
    "backend/server/tests/test_token_gate_on_all_routes_safety_ends_free_D411.py",
    "backend/server/tests/test_token_manager.py",
    "backend/server/tests/test_security_paths_not_called_carrier_4A14.py",  # bu kapının kendisi
    "tools/ci/ci_part_times.json",  # CI parça süre tablosu (CH2): yalnız bu kapının DOSYA ADINI taşır, anlatım değil
    "tools/ci/test_yerlesimi.json",  # test dosyası → hedef klasör tablosu (C7): aynı biçimde yalnız dosya adı
}


def _gecen_dosyalar() -> set[str]:
    r = subprocess.run(
        ["git", "-c", "core.quotepath=off", "grep", "-l", "GUVENLIK_YOLLARI"],
        cwd=KOK,
        capture_output=True,
        text=True,
        encoding="utf-8",
        timeout=120,
    )
    assert r.returncode in (0, 1), r.stderr
    return {s.strip() for s in r.stdout.splitlines() if s.strip() and not Path(s.strip()).name.startswith("test_zz_")}


def test_KRITIK_kaldirilan_GUVENLIK_YOLLARI_baska_dosyada_TASIYICI_diye_anilmaz():
    fazla = sorted(_gecen_dosyalar() - _GECMIS_ANLATAN)
    assert not fazla, (
        f"kaldırılan `GUVENLIK_YOLLARI` şu dosyalarda hâlâ anılıyor: {fazla} — tedavi/E-stop serbestliğinin taşıyıcısı "
        "`security/token.py::_islem_turu` + `_SERBEST_AI_UCLARI` (D4.11)"
    )


def test_KARSIT_olcucu_KOR_degil_jeton_py_gecmis_notu_bulunur():
    assert "backend/server/src/pemf_backend/security/token.py" in _gecen_dosyalar()
