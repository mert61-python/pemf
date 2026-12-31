# -*- coding: utf-8 -*-
"""GI3 · GI2-C.1 (ORTA): Y30 yeşil-süit damgası (Y176) yalnız HEAD'e değil, süit anındaki İZLENEN çalışma ağacına da bağlı.

Önce: damga `{head, zaman, kip}` — süit X'te geçtikten sonra izlenen bir kaynak dosya DEĞİŞTİRİLİP (commit'siz) 24 sa içinde
`make_manifest.py` yayın dizinine yazınca damga "geçerli" sayılıyordu → test edilmemiş kod yeşil damgayla mühürlenebiliyordu.
Şimdi: `prerelease_suite.ps1` süit BAŞINDA `agac` = sha256(`git diff HEAD --binary`) yazar (süit sırasında değişirse damga YAZILMAZ);
`make_manifest.damga_hatasi` aynı özeti yeniden hesaplar — farklıysa / yoksa / okunamazsa GEÇERSİZ. İzlenmeyen dosya (derleme çıktısı)
özete girmez. Geçici git deposu + GERÇEK pwsh süit betiği; ağ YOK.
"""

from __future__ import annotations

import hashlib
import importlib.util
import json
import time
from pathlib import Path

import pytest

from pemf_testkit import kok
from pemf_testkit.shared.Y176_green_suite_stamp import (  # noqa: F401
    _GECEN,
    PWSH,
    _damga_yolu,
    _git,
    _head,
    _suit,
    _testler,
    depo,
)

KOK = kok()
BOS = hashlib.sha256(b"").hexdigest()


def _mm(d: Path):
    """Depodaki GERÇEK `tools/release/make_manifest.py` (kapsam ölçülsün); `damga_hatasi(kok=<geçici depo>)` geçici depoya bakar.
    `d` yalnız kopyanın aynı içerikte olduğunu kanıtlamak için."""
    assert (d / "tools" / "release" / "make_manifest.py").read_bytes() == (
        KOK / "tools" / "release" / "make_manifest.py"
    ).read_bytes()
    spec = importlib.util.spec_from_file_location(
        "make_manifest_gi3_c1", KOK / "tools" / "release" / "make_manifest.py"
    )
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


def _damga(d: Path, **ek) -> None:
    veri = {
        "head": _head(d),
        "zaman": int(time.time()),
        "kip": "TAM",
        "betik": "tools/release/prerelease_suite.ps1",
        **ek,
    }
    _damga_yolu(d).write_text(json.dumps(veri), encoding="utf-8")


def test_KRITIK_suitten_SONRA_izlenen_dosya_degisince_damga_GECERSIZ(depo):
    m = _mm(depo)
    _damga(depo, agac=BOS)
    assert m.damga_hatasi(depo, time.time()) is None  # temiz ağaç, aynı HEAD → geçerli (karşıt)
    (depo / "tools" / "release" / "make_manifest.py").write_text("# test edilmemis degisiklik\n", encoding="utf-8")
    neden = m.damga_hatasi(depo, time.time())
    assert neden and "agaci" in neden, f"izlenen dosya süitten sonra değişti ama damga GEÇERLİ sayıldı: {neden!r}"


def test_KRITIK_agac_ALANI_olmayan_eski_damga_GECERSIZ(depo):
    _damga(depo)  # GI3 öncesi süitin yazdığı biçim
    neden = _mm(depo).damga_hatasi(depo, time.time())
    assert neden and "agaci" in neden, neden


def test_KARSIT_izlenMEYEN_dosya_ozeti_degistirmez_ve_KIRLI_agac_ayni_kalirsa_gecerli(depo):
    m = _mm(depo)
    (depo / "dist").mkdir()
    (depo / "dist" / "paket.zip").write_bytes(b"x")  # derleme çıktısı (izlenmez)
    assert m._agac_ozeti(depo) == BOS
    (depo / "tools" / "release" / "make_manifest.py").write_text("# kirli ama SUIT BUNU test etti\n", encoding="utf-8")
    ozet = m._agac_ozeti(depo)
    assert ozet and ozet != BOS
    _damga(depo, agac=ozet)
    assert m.damga_hatasi(depo, time.time()) is None


def test_KRITIK_agac_OKUNAMAZSA_fail_closed(depo):
    m = _mm(depo)
    _damga(depo, agac=BOS)
    assert "okunamadi" in m.damga_hatasi(depo, time.time(), git_agaci=lambda k: None)
    assert m._agac_ozeti(depo.parent / "git-olmayan-dizin") is None


def test_agac_ozeti_git_BASLATILAMAZSA_None(depo, monkeypatch):
    m = _mm(depo)

    def patla(*a, **k):
        raise OSError("git yok")

    monkeypatch.setattr(m.subprocess, "run", patla)
    assert m._agac_ozeti(depo) is None


@pytest.mark.gercek_saat  # damgayı pwsh yazar
def test_KRITIK_GERCEK_suit_agaci_damgaya_yazar_python_ozetiyle_BAYT_BAYT_ayni(depo):
    (depo / "izlenen.txt").write_text("once\n", encoding="utf-8")
    _git(depo, "add", "izlenen.txt")
    _git(depo, "commit", "-q", "-m", "izlenen")
    # suit bu KİRLİ hali test eder; CRLF + NUL + UTF-8 baytları PowerShell'den bayt bayt geçmeli
    (depo / "izlenen.txt").write_bytes(b"kirli \xc3\xa7\r\nikili \x00 bayt\n")
    _testler(depo, _GECEN)
    r = _suit(depo)
    assert r.returncode == 0, (r.stdout + r.stderr)[-1200:]
    d = json.loads(_damga_yolu(depo).read_text(encoding="utf-8-sig"))
    m = _mm(depo)
    assert d.get("agac") == m._agac_ozeti(depo) != BOS, (d, m._agac_ozeti(depo))
    assert m.damga_hatasi(depo, time.time()) is None


def test_KRITIK_GERCEK_suit_SIRASINDA_izlenen_dosya_degisirse_damga_YAZILMAZ(depo):
    (depo / "izlenen.txt").write_text("once\n", encoding="utf-8")
    _git(depo, "add", "izlenen.txt")
    _git(depo, "commit", "-q", "-m", "izlenen")
    _testler(
        depo,
        "from pathlib import Path\n\ndef test_agaci_degistirir():\n    Path('izlenen.txt').write_text('sonra\\n')\n",
    )
    r = _suit(depo)
    assert r.returncode == 0, (r.stdout + r.stderr)[-1200:]
    assert not _damga_yolu(depo).exists(), f"süit sırasında izlenen dosya değişti ama damga YAZILDI:\n{r.stdout[-600:]}"
    assert "agaci" in r.stdout, r.stdout[-600:]
