"""C1 (istem 91 · PLAN-C §d C1 "B §d 13 satır") — makineye özel / depo dışına bağlı çalışan araç satırları (yeni uçta yeniden ölçüldü).

#1  tools/i18n/common.py TR tabanı `~/Desktop/DENETIM/…` → PEMF_I18N_TABAN > KÖK\\DENETIM (Y355 tek kök; worktree KÖK\\is\\<ad>) > Masaüstü
#2–4 tools/build/gui.code-workspace (ölü conda yolu, kullanıcı adı) — zaten silinmişti; geri gelmesin
#5  pre-commit CHANGELOG kancası PATH'teki python'a SESSİZ düşüyordu → tek çözücü, bulunamazsa DÜŞER (CI'da setup-python)
#6  bootstrap.ps1 Python yoksa uyarı + exit 0 → EYLEM + exit 1 (tools/ci/tests/test_C1_portability_setup.py)
#7–9 build_backend_exe.ps1 ölü myenv adayları · #11 build_installer.ps1 ölü adaylar + PATH python · #13 install_backend_service.ps1 ölü C:\\PEMF_BUILD
#12 build_apk.ps1 kısa kök ortamdan (PEMF_APK_KISA_DIZIN; varsayılan C:\\pb — MAX_PATH için bilerek)
#10 backend/server/tests/test_verify_interpreter_real_D6_40.py `..\\python.exe` — belge biçimi dizesi, makine yolu değil (değişmedi)
"""

from __future__ import annotations

import importlib.util
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

import pytest
import yaml

from pemf_testkit import cross as capraz
from pemf_testkit import kok

KOK = kok()


def _ps1(goreli: str) -> str:
    return (KOK / goreli).read_bytes().decode("utf-8-sig").replace("\r\n", "\n")


# ---------------------------------------------------------------- #1 TR tabanı
@pytest.fixture
def ortak():
    tanim = importlib.util.spec_from_file_location("_c1_i18n_ortak", KOK / "tools" / "i18n" / "common.py")
    m = importlib.util.module_from_spec(tanim)
    tanim.loader.exec_module(m)
    return m


def _taban(yol: Path) -> Path:
    p = yol / "DENETIM" / "I18N" / "taban-tr-metinler.json"
    p.parent.mkdir(parents=True)
    p.write_text("{}", encoding="utf-8")
    return p


def test_1_TR_tabani_sirasi(ortak, tmp_path, monkeypatch):
    monkeypatch.delenv("PEMF_I18N_TABAN", raising=False)
    monkeypatch.setattr(Path, "home", classmethod(lambda cls: tmp_path / "ev"))
    kok = tmp_path / "KOK"
    monkeypatch.setattr(ortak, "KOK", kok / "is" / "c1")  # worktree düzeni
    beklenen_masaustu = tmp_path / "ev" / "Desktop" / "DENETIM" / "I18N" / "taban-tr-metinler.json"
    assert ortak.varsayilan_taban() == beklenen_masaustu, "hiçbiri yoksa Masaüstü yolu döner (HU-242.4; kapı 'yok' der)"
    masaustu = _taban(tmp_path / "ev" / "Desktop")
    assert ortak.varsayilan_taban() == masaustu
    ust = _taban(kok)
    assert ortak.varsayilan_taban() == ust, "worktree KÖK\\is\\<ad> → KÖK\\DENETIM (Masaüstünden önce)"
    yakin = _taban(kok / "is")
    assert ortak.varsayilan_taban() == yakin
    monkeypatch.setenv("PEMF_I18N_TABAN", str(tmp_path / "ozel.json"))
    assert ortak.varsayilan_taban() == tmp_path / "ozel.json"


# ---------------------------------------------------------------- #2–4
def test_2_4_olu_conda_calisma_alani_geri_gelmez():
    assert not (KOK / "tools" / "build" / "gui.code-workspace").exists()
    r = subprocess.run(
        ["git", "-C", str(KOK), "grep", "-l", "-I", "-F", r".conda\envs\gui\python.exe", "--", ".", ":!docs"],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    assert r.stdout.strip() in ("", "tools/ci/tests/test_C1_portability_section_B_rows.py"), r.stdout


# ---------------------------------------------------------------- #5 pre-commit kancası (gerçek bash)
def test_5_pre_commit_yapilandirmasi_GECERLI_YAML():
    """Plain YAML skaler içinde ': ' kancayı değil BÜTÜN pre-commit'i kırar (C1'de yakalandı)."""
    c = yaml.safe_load((KOK / "tools/ci/pre-commit-config.yaml").read_text(encoding="utf-8"))
    assert any(h["id"] == "gitleaks" for r in c["repos"] for h in r["hooks"])


def _kanca() -> str:
    c = yaml.safe_load((KOK / "tools/ci/pre-commit-config.yaml").read_text(encoding="utf-8"))
    (h,) = [h for r in c["repos"] for h in r["hooks"] if h["id"] == "changelog-surum-kapisi"]
    m = re.fullmatch(r"bash -c '(.*)'", h["entry"], re.S)
    assert m, h["entry"]
    return m.group(1)


def _gercek_python_kopyasi(hedef: Path, kaynak: Path | None = None) -> dict[str, str]:
    """Koşan yorumlayıcının kopyası `hedef/python.exe`; dönen değer kopyanın koşması için gereken ORTAM. Gömülü Python'da (`._pth` var)
    kitaplık zip'i kopyalanır, ortam boş. Kurulu Python'da (CI koşucusu) `Lib` kopyalanmaz → `PYTHONHOME` asıl kuruluma bakar."""
    kaynak = kaynak or Path(sys.base_prefix)
    pth = sorted(kaynak.glob("python3*._pth"))
    hedef.mkdir(parents=True, exist_ok=True)
    for p in [kaynak / "python.exe", *kaynak.glob("python3*.dll"), *kaynak.glob("vcruntime140*.dll")]:
        shutil.copyfile(p, hedef / p.name)
    for p in pth:
        shutil.copyfile(p.with_suffix(".zip"), hedef / f"{p.stem}.zip")
        (hedef / p.name).write_text(f"{p.stem}.zip\n.\n", encoding="ascii")
    return {} if pth else {"PYTHONHOME": str(kaynak)}


def test_5_python_kopyasi_GOMULU_ve_KURULU_duzende_kosacak_ortami_verir(tmp_path):
    """CI koşucusunun Python'u gömülü değil (`._pth` yok, `Lib` yanında): ortam verilmezse kopya "Python path configuration" ile ölür."""
    for ad, dosyalar in {
        "gomulu": ("python.exe", "python310.dll", "python3.dll", "python310.zip", "python310._pth"),
        "kurulu": ("python.exe", "python311.dll", "python3.dll", "vcruntime140.dll", "Lib/os.py"),
    }.items():
        for d in dosyalar:
            (tmp_path / ad / d).parent.mkdir(parents=True, exist_ok=True)
            (tmp_path / ad / d).write_text(d, encoding="ascii")
    g, k = tmp_path / "g", tmp_path / "k"
    assert _gercek_python_kopyasi(g, tmp_path / "gomulu") == {}
    assert (g / "python310._pth").read_text(encoding="ascii") == "python310.zip\n.\n"
    assert {p.name for p in g.iterdir()} == {
        "python.exe",
        "python310.dll",
        "python3.dll",
        "python310.zip",
        "python310._pth",
    }
    assert _gercek_python_kopyasi(k, tmp_path / "kurulu") == {"PYTHONHOME": str(tmp_path / "kurulu")}
    assert {p.name for p in k.iterdir()} == {"python.exe", "python311.dll", "python3.dll", "vcruntime140.dll"}


BASH = shutil.which("bash")


@pytest.mark.skipif(sys.platform != "win32", reason="Git Bash + gömülü Python yalnız Windows")
def test_5_kanca_tek_cozucu_sessiz_dusus_yok(tmp_path):
    if not BASH:
        capraz.atla("bash (Git Bash) yok — pre-commit kancası bash -c ile koşar")  # ZORUNLU kipte DÜŞER (D5-F)
    kanca = _kanca()
    depo = tmp_path / "is" / "x" / "guii"
    (depo / "tools" / "ci").mkdir(parents=True)
    (depo / "tools" / "ci" / "changelog_version.py").write_text(
        "import sys; print('KANCA', sys.executable)", encoding="utf-8"
    )
    sahte_bin = tmp_path / "bin"
    sahte_bin.mkdir()
    (sahte_bin / "python").write_text("#!/bin/sh\necho CI-PYTHON\n", encoding="ascii", newline="\n")
    temel = {k: v for k, v in os.environ.items() if k not in ("PEMF_PYTHON", "CI")}
    temel["PATH"] = str(sahte_bin) + os.pathsep + temel["PATH"]

    def kos(**ek):
        return subprocess.run(
            [BASH, "-c", kanca],
            cwd=depo,
            capture_output=True,
            text=True,
            env={**temel, **ek},
            timeout=60,
            encoding="utf-8",
            errors="replace",
        )

    r = kos()
    assert r.returncode == 1 and "Python yok" in r.stdout, "aday yokken PATH'teki python'a SESSİZCE düşmemeli"
    r = kos(CI="true")
    assert r.returncode == 0 and "CI-PYTHON" in r.stdout
    r = kos(PEMF_PYTHON=sys.executable)
    assert r.returncode == 0 and "KANCA" in r.stdout
    ortam = _gercek_python_kopyasi(tmp_path / "is")  # worktree: ../../python.exe
    r = kos(**ortam)
    assert r.returncode == 0 and f"kanca {tmp_path / 'is' / 'python.exe'}".lower() in r.stdout.lower(), (
        r.stdout,
        r.stderr,
    )
    ortam = _gercek_python_kopyasi(tmp_path / "is" / "x")  # ../python.exe ÖNCE
    r = kos(**ortam)
    assert r.returncode == 0 and f"kanca {tmp_path / 'is' / 'x' / 'python.exe'}".lower() in r.stdout.lower(), (
        r.stdout,
        r.stderr,
    )


# ---------------------------------------------------------------- #7–9 · #11 · #13 · #12 (statik; mutant = eski satır geri gelir)
def test_7_9_build_backend_exe_olu_myenv_yok_PEMF_PYTHON_ve_EYLEM():
    s = _ps1("tools/build/build_backend_exe.ps1")
    blok = s[s.index("# --- 1. Yorumlayıcı seç") : s.index("Info \"Yorumlayıcı: $PY\"")]
    assert "myenv" not in blok.split("\n", 2)[2], "ölü myenv adayı geri geldi"
    assert "if ($env:PEMF_PYTHON) { $cands += $env:PEMF_PYTHON }" in blok
    assert (
        '$cands += (Join-Path $EmbRoot "python.exe")' in blok
        and "EYLEM: depo kökünden .\\tools\\dev\\setup.ps1" in blok
    )


def test_11_build_installer_olu_aday_ve_PATH_python_yok():
    s = _ps1("tools/build/build_installer.ps1")
    blok = s[s.index("$PythonCandidates = @()") : s.index("$env:PYTHONNOUSERSITE")]
    blok = "\n".join(x for x in blok.splitlines() if not x.lstrip().startswith("#")) + "\n"
    for olu in ("build_envs", 'myenv\\Scripts\\python.exe"),', '    "python"\n'):
        assert olu not in blok, f"ölü aday geri geldi: {olu!r}"
    assert "$env:PEMF_PYTHON" in blok


def test_13_install_backend_service_olu_C_PEMF_BUILD_adayi_yok():
    s = _ps1("backend/server/scripts/install_backend_service.ps1")
    (satir,) = [x for x in s.splitlines() if x.startswith("$ExePath     = @(")]
    assert "C:\\PEMF_BUILD" not in satir and "$GuiRoot\\PEMF_BUILD\\dist\\PEMF_Backend\\PEMF_Backend.exe" in satir


def test_12_build_apk_kisa_kok_ortamdan_varsayilan_C_pb():
    s = _ps1("tools/build/build_apk.ps1")
    assert '[string]$ShortDir = $(if ($env:PEMF_APK_KISA_DIZIN) { $env:PEMF_APK_KISA_DIZIN } else { "C:\\pb" }),' in s


@pytest.mark.skipif(sys.platform != "win32", reason="PS 5.1 yalnız Windows")
def test_12_build_apk_parametre_ifadesi_PS51de_degerlenir(tmp_path):
    if not shutil.which("powershell.exe"):
        capraz.atla("Windows PowerShell 5.1 yok")
    s = _ps1("tools/build/build_apk.ps1")
    param = s[s.index("param(") : s.index(")\n", s.index("[switch]$RemoveScratch")) + 2]
    surucu = tmp_path / "p.ps1"
    surucu.write_text(param + "\nWrite-Output \"KISA=$ShortDir\"\n", encoding="utf-8-sig")
    ortam = {k: v for k, v in os.environ.items() if k.upper() != "PSMODULEPATH"}
    for deger, beklenen in ((None, "KISA=C:\\pb"), ("D:\\k", "KISA=D:\\k")):
        e = dict(ortam)
        e.pop("PEMF_APK_KISA_DIZIN", None)
        if deger:
            e["PEMF_APK_KISA_DIZIN"] = deger
        r = subprocess.run(["powershell.exe", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", str(surucu)],
                           capture_output=True, text=True, env=e, timeout=120, encoding="utf-8", errors="replace")  # fmt: skip
        assert r.stdout.strip() == beklenen, r.stdout + r.stderr
