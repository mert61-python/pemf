# Author: mertaygn, cglrgrkn
"""Y802 (2.4.5 #G9): kökten taşınan beş dosyanın ESKİ yolu hiçbir izlenen dosyada kalmaz.

Taşınan: `requirements*.txt` → `tools/python/pins/` · `BUILD.md` → `docs/` · `THIRD_PARTY_LICENSES.md` → `docs/licenses/`.
Eski yolu okuyan bir betik ancak koştuğu gün düşer (paketleme, iş akışı, taze makine kurulumu); belgedeki eski yol da açılmaz. Bu yüzden
kod, yorum ve belge birlikte taranır. Dokunulmayanlar: tarihî kayıtlar (o günün durumu) ve kurulu üründeki adlar (`PEMF_Backend/…`).
"""

from __future__ import annotations

import re
import subprocess
from pathlib import Path

import pytest

from pemf_testkit import kok
from pemf_testkit.source_strip import bicimsiz_desen

KOK = kok()
TASINAN = {
    "requirements.txt": "tools/python/pins/requirements.txt",
    "requirements-dev.txt": "tools/python/pins/requirements-dev.txt",
    "requirements-test.txt": "tools/python/pins/requirements-test.txt",
    "BUILD.md": "docs/BUILD.md",
    "THIRD_PARTY_LICENSES.md": "docs/licenses/THIRD_PARTY_LICENSES.md",
}
#: O günün durumunu anlatan tarihî kayıtlar.
TARIHI = re.compile(
    r"^(?:docs/(?:CHANGELOG|audit-[^/]+|REPO-AUDIT-[^/]+|FAULT-LIST|PEMF_SYSTEM_REPORT|research-[^/]+|scratch-integration-plan|"
    r"xai-integration-plan)\.md)$"
)
#: Kaynak yolu OLMAYAN ad (kurulu ürünün / paketin içindeki ad): dosya → metinde geçen parça (satıra bölünmüş olabilir).
PAKET_ICI = {
    "tools/build/make_base_zip.py": (
        "LISANS_DOSYALARI = ['THIRD_PARTY_LICENSES.md'",
        "APP katmaninda (THIRD_PARTY_LICENSES.md",
    ),
    "tools/build/tests/test_OYZ4_TA_license_texts_in_pack_and_setup.py": ('LISANSLAR = ("THIRD_PARTY_LICENSES.md"',),
    "tools/build/stlink_dosyalari.json": (
        "kaynak teklifi THIRD_PARTY_LICENSES.md LGPL",
        "doc/LICENSE-stlink.md + THIRD_PARTY_LICENSES.md",
    ),
    "tools/ci/package_path_base.json": ('"THIRD_PARTY_LICENSES.md",',),
    "launcher/app/tauri.conf.json": ('": "THIRD_PARTY_LICENSES.md"',),
}
BU_DOSYA = "tools/ci/tests/test_moved_root_files_old_path_gone.py"
_AD = r"(requirements(?:-dev|-test)?\.txt|BUILD\.md|THIRD_PARTY_LICENSES\.md)(?![\w-])"
#: Önünde yol parçası olmayan ad depo kökünü gösterir; `myenv-requirements.txt` ve `tools/python/lock/test.txt` başka dosyadır.
YALIN = re.compile(r"(?<![\w./\\*-])" + _AD)
GORELI = re.compile(r"(?<![\w./\\])((?:\.\.?/)+)" + _AD)


def _izlenen() -> list[str]:
    c = subprocess.run(["git", "ls-files", "-z"], cwd=KOK, capture_output=True, timeout=120)
    if c.returncode != 0:
        pytest.skip("PLATFORM: git deposu değil")
    return [x.decode("utf-8") for x in c.stdout.split(b"\x00") if x]


def _komsu_mu(kok: Path, rel: str, ad: str) -> bool:
    """Aynı ya da üst klasörde (depo kökü hariç) o adda dosya varsa yalın ad onu gösterir: `docs/` içinde `BUILD.md`. `upstream/` altındaki üst kaynak kopyası kendi deposunun yollarını anar."""
    return "/upstream/" in rel or any((kok / ust / ad).is_file() for ust in Path(rel).parents if ust != Path("."))


def _muafsiz(rel: str, metin: str) -> str:
    """Muaf parçanın YALNIZ kendisi düşer (metnin kalanı, ör. Tauri kaynağı, yine aranır); satır sayısı korunur."""
    for p in PAKET_ICI.get(rel, ()):
        metin = bicimsiz_desen(p).sub(lambda m: "\n" * m.group().count("\n"), metin)
    return metin


def _eski_yol_mu(rel: str, satir: str) -> bool:
    derinlik = rel.count("/")
    for m in GORELI.finditer(satir):
        if m.group(1) == "../" * derinlik or (m.group(1) == "./" and not derinlik):
            return True
    return any(not _komsu_mu(KOK, rel, m.group(1)) for m in YALIN.finditer(satir))


def _kalanlar(dosyalar: list[str]) -> list[str]:
    kalan = []
    for rel in dosyalar:
        if rel == BU_DOSYA or TARIHI.match(rel):
            continue
        try:
            metin = (KOK / rel).read_text(encoding="utf-8")
        except (OSError, UnicodeDecodeError):
            continue  # ikili dosya ya da silinmiş yol
        if not any(ad in metin for ad in TASINAN):
            continue
        satirlar = _muafsiz(rel, metin).split("\n")
        kalan += [f"{rel}:{i}: {s.strip()[:120]}" for i, s in enumerate(satirlar, 1) if _eski_yol_mu(rel, s)]
    return kalan


def test_CRITICAL_old_root_paths_are_gone():
    dosyalar = _izlenen()
    assert len(dosyalar) > 1500, f"tarama çok dar ({len(dosyalar)})"
    yerinde_degil = [y for y in TASINAN.values() if not (KOK / y).is_file()]
    kokte = [e for e in TASINAN if (KOK / e).exists()]
    assert not yerinde_degil and not kokte, f"yeni yerinde yok: {yerinde_degil} · hâlâ kökte: {kokte}"
    kalan = _kalanlar(dosyalar)
    assert not kalan, (
        f"kökten taşınan dosyaların eski yolu duruyor ({len(kalan)}). Yeni yerler: {TASINAN}\n" + "\n".join(kalan)
    )


@pytest.mark.parametrize(
    ("rel", "satir"),
    [
        (".github/workflows/tests.yml", "          pip install -r requirements-test.txt"),
        ("tools/build/x.py", 'req = KOK / "requirements.txt"'),
        ("tools/dev/bootstrap.ps1", r"Warn '-> pip install -r requirements-dev.txt'"),
        ("tools/README.md", "Rehber: [BUILD.md](../BUILD.md)"),
        ("docs/README.md", "Rehber: [`../BUILD.md`](../BUILD.md)"),
        ("README.md", "[lisanslar](./THIRD_PARTY_LICENSES.md)"),
        ("launcher/app/tauri.conf.json", '      "../../THIRD_PARTY_LICENSES.md": "THIRD_PARTY_LICENSES.md",'),
        ("tools/build/make_base_zip.py", "open('THIRD_PARTY_LICENSES.md')"),
        ("tools/python/lock_hash.py", 'd["uretim"] = kok / "requirements.txt"'),
    ],
)
def test_old_path_forms_are_caught(rel, satir):
    assert _eski_yol_mu(rel, _muafsiz(rel, satir)), f"kapı KAÇIRIYOR: {rel}: {satir}"


@pytest.mark.parametrize(
    ("rel", "satir"),
    [
        (".github/workflows/tests.yml", "pip install -r tools/python/pins/requirements-test.txt"),
        ("tools/dev/setup.ps1", r'-r "tools\python\pins\requirements-test.txt"'),
        ("tools/dev/bootstrap.ps1", r"-r tools\build\myenv-requirements.txt"),
        ("docs/README.md", "Rehber: [`BUILD.md`](BUILD.md)"),
        ("tools/README.md", "Rehber: [docs/BUILD.md](../docs/BUILD.md)"),
        ("launcher/app/tauri.conf.json", '"../../docs/licenses/THIRD_PARTY_LICENSES.md": "THIRD_PARTY_LICENSES.md",'),
        ("launcher/core/tests/upgrade_drill.rs", '    "PEMF_Backend/THIRD_PARTY_LICENSES.md",'),
        ("tools/build/make_base_zip.py", "LISANS_DOSYALARI = ['THIRD_PARTY_LICENSES.md']"),
        ("tools/build/make_base_zip.py", 'LISANS_DOSYALARI = [\n    "THIRD_PARTY_LICENSES.md",\n]'),
        ("tools/python/lock_hash.py", '    "test": "pins/requirements-test.txt kapanışının kilit DIŞI kısmı",'),
        ("frontend/dema-simulator/upstream/README.md", "python -m pip install -r requirements.txt"),
    ],
)
def test_new_path_and_installed_names_are_not_flagged(rel, satir):
    assert not any(_eski_yol_mu(rel, s) for s in _muafsiz(rel, satir).split("\n")), f"yanlış kırmızı: {rel}: {satir}"


def test_exemptions_are_still_needed():
    """Muafiyet bayatlamaz: satırı kalkan dosyanın muafiyeti de silinir."""
    for rel, parcalar in PAKET_ICI.items():
        metin = (KOK / rel).read_text(encoding="utf-8")
        for p in parcalar:
            assert YALIN.search(p) and bicimsiz_desen(p).search(metin), f"{rel}: muaf satır artık yok: {p}"
