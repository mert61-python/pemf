# Author: mertaygn, cglrgrkn
"""C10 (istem 91) — test, ölçtüğü kodun yanında durur; test kökleri TEK listededir (pyproject `testpaths`).

Dosya yanlış yere konunca hiçbir şey hata vermez: pytest onu toplamaz, CI parçalamaya girmez, süit yeşil biter. Kilitlenen yerler:

· izlenen (ve henüz eklenmemiş) her test dosyası bir test kökünün içinde; eski tek kök `tests/` geri gelmez
· pytest hedefsiz çağrıldığında köklerin HEPSİNDEN toplar (`norecursedirs`teki `build` adı `tools/build/tests`i düşürmez)
· lint her kökü görür (ruff `exclude`daki `firmware`, `frontend` gibi bir ad kökü sessizce dışarıda bırakırdı)
· hızlı küme her alanın kendi testlerini bulur · `test.ps1 -Alan` köklerin tamamını kapsar
· eski yol (`tests/<bugün başka yerde duran dosya>`) hiçbir metinde kalmaz (birleşen dal geri getirebilir)
"""

from __future__ import annotations

import importlib.util
import os
import re
import subprocess
import sys
from pathlib import Path

import pytest

from pemf_testkit import kok, suit_kokleri, suit_testleri, suit_yollari, suit_yolu_mu

if sys.version_info >= (3, 11):
    import tomllib as _toml
else:
    import tomli as _toml

KOK = kok()
KOKLER = suit_yollari()
_TEST_ADI = re.compile(r"(^|/)(test_[^/]*|[^/]*_test)\.py$")
#: Tarihli belge / üretilmiş taban: o günün yolunu taşır, düzeltilmez.
TARIHLI = (
    "CHANGELOG.md",
    "docs/",
    "tools/ci/gitleaks/.gitleaksignore",
    "tools/ci/package_path_base.json",  # üçüncü taraf paketlerin kendi `tests/` yolları
)


def _dosyalar(*desen: str) -> list[str]:
    """İzlenen + henüz eklenmemiş (yok sayılmayan) dosyalar, ağaçta duranlar."""
    r = subprocess.run(
        ["git", "-c", "core.quotepath=off", "ls-files", "-z", "-co", "--exclude-standard", "--", *desen],
        cwd=KOK,
        capture_output=True,
        timeout=180,
    )
    assert r.returncode == 0, r.stderr[-300:]
    return sorted({y for y in r.stdout.decode("utf-8").split("\0") if y and (KOK / y).is_file()})


def yersiz_testler(dosyalar: list[str]) -> list[str]:
    return [y for y in dosyalar if (_TEST_ADI.search(y) and not suit_yolu_mu(y)) or y.startswith("tests/")]


def test_KRITIK_her_test_dosyasi_bir_test_KOKUNDE_eski_kok_GERI_GELMEZ():
    dosyalar = _dosyalar("*.py", "tests")
    assert sum(bool(_TEST_ADI.search(y)) for y in dosyalar) > 1500, "KÖR TARAMA"
    assert yersiz_testler(dosyalar) == [], (
        "pytest bu dosyaları TOPLAMAZ. Testi ölçtüğü kodun yanına koyun (kural: tools/testkit/README.md «Yeni test nereye»): "
        + " · ".join(KOKLER)
    )


def test_ARAC_yersiz_test_GORULUR_kokteki_SUCLANMAZ():
    yersiz = ["tests/test_a.py", "tests/veri.json", "backend/server/src/test_b.py", "tools/ci/x_test.py", "test_c.py"]
    yerli = [f"{y}/test_a.py" for y in KOKLER] + ["tools/ci/ci_part.py", "backend/server/tests/data/x.json"]
    assert yersiz_testler(yersiz + yerli) == yersiz
    assert not suit_yolu_mu("tools/testkit/src/pemf_testkit/plugin.py"), (
        "testkit test KÖKÜ değil: betik / belge kapıları onu da tarar"
    )


def test_KRITIK_kokler_VAR_bos_degil_ic_ice_degil():
    assert len(KOKLER) == len(set(KOKLER)) >= 10
    for y, p in zip(KOKLER, suit_kokleri()):
        assert p.is_dir() and next(p.glob("test_*.py"), None), (
            f"{y}: boş / yok (pytest olmayan testpaths girdisini atlar)"
        )
        assert not (p / "__init__.py").exists(), f"{y}: paket yapılmış"
        assert not [z for z in KOKLER if z != y and z.startswith(f"{y}/")], y


def test_KRITIK_hedefsiz_pytest_HER_kokten_toplar(tmp_path):
    """Y30 ve CI toplama işi pytest'i hedefsiz çağırır; süzgeç (CH3) yalnız her kökün en küçük dosyasını içe aktarır."""
    ornekler = [min(k.glob("test_*.py"), key=lambda p: (p.stat().st_size, p.name)) for k in suit_kokleri()]
    beklenen = {p.relative_to(KOK).as_posix() for p in ornekler}
    liste = tmp_path / "liste.txt"
    liste.write_text("\n".join(sorted(beklenen)) + "\n", encoding="utf-8")
    ortam = {k: v for k, v in os.environ.items() if not k.startswith(("PYTEST_", "COV_CORE_", "COVERAGE_"))}
    r = subprocess.run(
        [sys.executable, "-m", "pytest", f"--ci-parca-dosyalari={liste}", "--collect-only", "-q"]
        + ["-p", "no:cacheprovider", f"--basetemp={tmp_path / 'bt'}"],
        cwd=KOK,
        env=ortam,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=300,
    )
    toplanan = {s.split("::", 1)[0].replace("\\", "/") for s in r.stdout.splitlines() if "::" in s}
    assert r.returncode == 0 and toplanan == beklenen, (beklenen - toplanan, r.stdout[-1500:], r.stderr[-500:])


def _disariyor(desen: str, yol: str) -> bool:
    """ruff `exclude`: eğik çizgisiz ad HER derinlikteki dizini, çizgili yol depo köküne göre dizini dışlar."""
    if "/" not in desen:
        return desen in yol.split("/")
    return f"{yol}/".startswith(desen.removeprefix("./").rstrip("/") + "/")


def test_KRITIK_lint_her_test_kokunu_GORUR():
    ruff = _toml.loads((KOK / "pyproject.toml").read_text(encoding="utf-8"))["tool"]["ruff"]
    disarida = {y: d for y in KOKLER for d in ruff["exclude"] if _disariyor(d, y)}
    assert disarida == {}, "ruff bu kökü hiç denetlemez"
    assert _disariyor("firmware", "firmware/tests") and _disariyor("./build", "build/x")
    assert not _disariyor("./build", "tools/build/tests") and not _disariyor("firmware/stm32_pemf", "firmware/tests")
    assert set(ruff["lint"]["per-file-ignores"]["**/tests/**"]) == {
        "F811",
        "F401",
    }  # fikstür gölgelemesi (test dosyaları)


def _hizli_kume():
    spec = importlib.util.spec_from_file_location("ci_hizli_kume_c10", KOK / "tools" / "ci" / "ci_quick_set.py")
    modul = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(modul)
    return modul


#: alanın bir ürün dosyası → o değişince hızlı kümeye kendi kökünden test girmeli
ALAN_ORNEGI = {
    "backend/server/tests": "backend/server/src/pemf_backend/security/auth.py",
    "backend/ai/tests": "backend/ai/src/pemf_ai/focus/well_e.py",
    "firmware/tests": "firmware/stm32_pemf/Core/Src/pemf_sensor.c",
    "frontend/ui/tests": "frontend/ui/src/screens/ControlScreen.tsx",
    "frontend/web/tests": "frontend/web/src/pages/Legal.tsx",
    "launcher/tests": "launcher/core/src/install.rs",
    "tools/build/tests": "tools/build/make_base_zip.py",
    "tools/ci/tests": "tools/ci/package_path_base.py",
    "tools/dev/tests": "tools/dev/product_cases.py",
    "tools/i18n/tests": "tools/i18n/pull.py",
}


def test_KRITIK_hizli_kume_HER_alanin_kendi_testini_bulur():
    hk = _hizli_kume()
    assert set(ALAN_ORNEGI) == set(KOKLER), "yeni kök: ürün dosyası örneği ekleyin"
    sabit = {p.relative_to(KOK).as_posix() for d in hk.SABIT for p in KOK.glob(d)}
    bos = [d for d in hk.SABIT if len(list(KOK.glob(d))) < (5 if "*" in d else 1)]  # yıldızsız satır = tek dosya
    assert not bos and len(sabit) >= 40, f"sabit kapılar (CI / i18n) kümeye girmiyor: {bos}"
    for test_koku, urun in ALAN_ORNEGI.items():
        assert (KOK / urun).is_file(), urun
        kendi = {t for t in set(hk.kume([urun])) - sabit if t.startswith(f"{test_koku}/")}
        assert kendi, f"{urun} değişince {test_koku} altından hiçbir test koşmaz"


def test_KRITIK_test_ps1_alanlari_testpaths_ile_AYNI():
    metin = (KOK / "tools/dev/test.ps1").read_text(encoding="utf-8-sig")
    tablo = re.search(r"\$AlanKok = @\{(.*?)\n\}", metin, re.S)[1]
    alanlar = dict(re.findall(r"^\s*(\w+)\s*=\s*@\(([^)]*)\)", tablo, re.M))
    yollar = [y.replace("\\", "/") for v in alanlar.values() for y in re.findall(r"'([^']+)'", v)]
    assert sorted(yollar) == sorted(KOKLER)
    gecerli = re.search(r"\[ValidateSet\(([^)]*)\)\]\s*\n\s*\[string\]\$Alan", metin)[1]
    assert set(re.findall(r"'(\w+)'", gecerli)) == set(alanlar)


def eski_yollar(metin: str, adlar: dict[str, str]) -> list[str]:
    """`tests/test_x.py` biçiminde depo köküne göre yazılmış, bugün başka yerde duran dosya anışları → `eski → yeni`. `<commit>:<yol>` anışı
    (`git show`) o commit'in yoludur, dokunulmaz."""
    return [
        f"tests/{m[1]} → {adlar[m[1]]}"
        for m in re.finditer(r"(?<![0-9a-f]{7}:)(?<![\w/\\.\-}>)*])tests/(test_\w+\.py)", metin)
        if m[1] in adlar
    ]


def test_KRITIK_eski_test_yolu_hicbir_metinde_KALMAZ():
    adlar = {p.name: p.relative_to(KOK).as_posix() for p in suit_testleri()}
    kotu, n = [], 0
    for y in _dosyalar():
        if y.startswith(TARIHLI) or Path(y).suffix.lower() in {
            ".png",
            ".jpg",
            ".ico",
            ".ttf",
            ".pdf",
            ".xlsx",
            ".zip",
            ".onnx",
        }:
            continue
        ham = (KOK / y).read_bytes()
        if b"tests/test_" not in ham:
            continue
        n += 1
        kotu += [f"{y}: {k}" for k in eski_yollar(ham.decode("utf-8", errors="replace"), adlar)]
    assert n > 300, f"KÖR TARAMA: {n} dosya"
    assert not kotu, "\n".join(kotu[:60])


@pytest.mark.parametrize(
    ("metin", "beklenen"),
    [
        ("Kapı: `tests/test_a.py`", 1),
        ("koş: tests/test_a.py::test_x", 1),
        ("Kapı: `tools/ci/tests/test_a.py`", 0),
        ("tests/test_olmayan.py", 0),
        ("[a](../tests/test_a.py)", 0),
        ("git show 83ee5d12:tests/test_a.py", 0),
    ],
)
def test_ARAC_eski_yol_tarayicisi(metin, beklenen):
    assert len(eski_yollar(metin, {"test_a.py": "tools/ci/tests/test_a.py"})) == beklenen
