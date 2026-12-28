# -*- coding: utf-8 -*-
"""D4.13 (B-3.95) — şifreli (`.pyenc`) olarak sevk edilen bir pemf_ai modülü `__file__`'ı TANIMLI yüklenir.

ARIZA: `security/encrypted_import.EncryptedFinder` spec'i `spec_from_loader(..., origin=...)` ile kuruyordu → `has_location`
False, içe aktarma düzeneği `__file__`'ı ATAMIYOR. pemf_ai modüllerinin çoğu yan dosyalarını `Path(__file__).parent`
ile bulur → Cython'da düşüp `.pyenc` yedek katmanına giren bir modül import anında `NameError: __file__` ile ölür:
build'in AI hazırlık kapısı KIRMIZI yanar (envanterdeki modül), envanter dışı lazy import edilen bir yardımcı ise sahaya
kaçar. Bugün sevk ağacında 0 `.pyenc` → tetik yok; katman `build_backend_exe.ps1`'de .pyd derlenemeyince devreye girer.

Ölçüm: GERÇEK `tools/build/encrypt_sources.py` (alt süreç, test parolası `PEMF_SOURCE_KEY`) sentetik bir
`dist/PEMF_Backend/_internal/pemf_ai` ağacını şifreler (düz `.py` silinir, `__init__.py` düz kalır); ardından TEMİZ bir alt
süreçte GERÇEK `pemf_backend.security.encrypted_import.install()` (üretimdeki gibi `sys.meta_path` SONUNA) kurulur ve modül içe aktarılır.
Modül, modül düzeyinde `Path(__file__)` ile yan veri dosyasını okur ve göreli import yapar.
"""

from __future__ import annotations

from pathlib import Path

from pemf_testkit import kok
from pemf_testkit.shared.encrypted_module_knows_file_path_D413 import _ice_aktar, _sifreli_dist

KOK = kok()


def test_KRITIK_sifreli_modul___file___ile_YAN_DOSYASINI_bulur_B3_95(tmp_path):
    paket = _sifreli_dist(tmp_path)
    s = _ice_aktar(tmp_path, paket)
    assert s.get("kurulu") is True, f"şifreli yükleyici kurulmadı: {s}"
    assert "hata" not in s, (
        f"Path(__file__) kullanan şifreli modül import'ta öldü ({s.get('hata')}) — Cython'da düşüp .pyenc katmanına giren "
        "bir pemf_ai modülü sahada/AI kapısında ölü doğar"
    )
    assert s["veri"] == "0.42" and s["yardimci"] == "yardimci-sifreli", s


def test_KRITIK___file___diskteki_pyenc_dosyasini_gosterir(tmp_path):
    paket = _sifreli_dist(tmp_path)
    s = _ice_aktar(tmp_path, paket)
    assert "hata" not in s, s.get("hata")
    dosya = Path(s["file"])
    assert dosya.suffix == ".pyenc" and dosya.is_file(), f"__file__ diskte var olan .pyenc'i göstermiyor: {s['file']!r}"
    assert dosya.resolve() == (paket / "yol_modulu.pyenc").resolve()
    assert Path(s["kok"]) == paket.resolve()
    assert s["has_location"] is True and s["origin"] == s["file"], s
    assert s["yardimci_file"] and Path(s["yardimci_file"]).name == "yardimci.pyenc", s
