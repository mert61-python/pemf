"""C1 (istem 91 · Y364-6 · Y365 · PLAN-C §e) — kök `setup.ps1` / `test.ps1` + CI TEK KAYNAK (`tools/ci/ci_contract.json`).

NEDEN: temiz `git clone`'dan tek komutla kurulum (bugüne dek Python'u kuran adım yoktu — bootstrap uyarıp exit 0 dönüyordu) ve CI ile
AYNI test bayrakları. Kapılar: (1) setup.ps1 ve test.ps1 Windows PowerShell 5.1'de koşar (yeni makinede pwsh 7 yok) — BOM'lu, PS7'ye özgü
işleç yok; (2) SHA-256'sı tutmayan Python zip'i / bayat paket / kaynaksız çevrimdışı kip KIRMIZI ve hiçbir şey kurulmaz; (3) kilitsha8
PowerShell ve Python'da AYNI; (4) test.ps1'in pytest / cargo / jest / vitest komutları tests.yml · frontend.yml · site.yml ile aynı ve
bayraklar ci_contract.json'dan; Node / ARM sürümü CI ile aynı kaynaktan; (5) npm ci node_modules BAĞINI (junction) boşaltmasın.
"""

from __future__ import annotations

import importlib.util
import json
import os
import re
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

import pytest

from pemf_testkit import cross as capraz
from pemf_testkit import kok

KOK = kok()
WF = KOK / ".github" / "workflows"
CI = json.loads((KOK / "tools" / "ci" / "ci_contract.json").read_text(encoding="utf-8"))
PS51 = shutil.which("powershell.exe")
pytestmark = pytest.mark.skipif(sys.platform != "win32", reason="Windows PowerShell 5.1 yalnız Windows")


def _ps(betik: Path, *arg: str, timeout: int = 300) -> subprocess.CompletedProcess:
    if not PS51:
        capraz.atla("Windows PowerShell 5.1 (powershell.exe) yok")  # ZORUNLU kipte DÜŞER (D5-F)
    ortam = {k: v for k, v in os.environ.items() if k.upper() != "PSMODULEPATH"}  # pwsh 7'nin modül yolu 5.1'i bozar
    return subprocess.run([PS51, "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", str(betik), *arg],
                          capture_output=True, text=True, encoding="utf-8", errors="replace", env=ortam, timeout=timeout)  # fmt: skip


def _kilit_hashle():
    tanim = importlib.util.spec_from_file_location("_c1_kh_kur", KOK / "tools" / "python" / "lock_hash.py")
    m = importlib.util.module_from_spec(tanim)
    tanim.loader.exec_module(m)
    return m


# ---------------------------------------------------------------- CI tek kaynak
def test_tests_yml_pytest_ve_cargo_bayraklari_sozlesmeden():
    t = (WF / "tests.yml").read_text(encoding="utf-8")
    satirlar = [s for s in t.splitlines() if re.search(r"^\s*run: .*\bpytest @", s)]
    assert len(satirlar) == 2, "tests.yml'de iki pytest komutu (backend parçaları — CH2 · kart yazılımı) bekleniyordu"
    for s in satirlar:
        parcalar = s.split()
        konum = [parcalar.index(b) for b in CI["pytest_bayraklari"] if b in parcalar]
        assert len(konum) == len(CI["pytest_bayraklari"]) and konum == sorted(konum), f"bayrak eksik / sıra farklı: {s}"
    assert re.search(r"run: cargo " + re.escape(" ".join(CI["cargo_test"])) + r"\s*$", t, re.M)


def test_node_ve_arm_surumu_sozlesmeden():
    for ad in ("tests.yml", "frontend.yml", "site.yml", "security.yml"):
        for v in re.findall(r'node-version:\s*"([^"]+)"', (WF / ad).read_text(encoding="utf-8")):
            assert v == CI["ci_node"], f"{ad} node {v} ≠ ci_contract ci_node {CI['ci_node']}"
    assert f"/{CI['ci_arm_gcc']}/" in (WF / "tests.yml").read_text(encoding="utf-8")


@pytest.mark.parametrize("ad", ["tools/dev/setup.ps1", "tools/dev/test.ps1", "tools/release/offline_package.ps1"])
def test_PS51_uyumu_BOM_ve_PS7_isleci_yok(ad):
    b = (KOK / ad).read_bytes()
    assert b[:3] == b"\xef\xbb\xbf", f"{ad} BOM'suz — Windows PowerShell 5.1 Türkçe karakterleri ANSI okur"
    kod = "\n".join(s.split("#", 1)[0] for s in b[3:].decode("utf-8").splitlines() if not s.lstrip().startswith("#"))
    kod = re.sub(r"'[^'\n]*'|\"[^\"\n]*\"", "''", kod)
    for islec in ("??", "?.", "&&", "||"):
        assert islec not in kod, f"{ad}: PS7'ye özgü işleç {islec!r}"


# ---------------------------------------------------------------- test.ps1
def test_test_ps1_kuru_CI_komutlari():
    r = _ps(KOK / "tools/dev/test.ps1", "-Kuru")
    assert r.returncode == 0, r.stdout[-800:] + r.stderr[-800:]
    o = r.stdout
    assert "-m pytest " + " ".join(CI["pytest_bayraklari"]) + " --junitxml=pytest-junit.xml" in o
    assert "(launcher) cargo " + " ".join(CI["cargo_test"]) in o
    assert o.count("npm test -- --coverage") == 2
    r = _ps(KOK / "tools/dev/test.ps1", "-Kuru", "-Alan", "launcher")
    assert "cargo test" in r.stdout and "npm test" not in r.stdout
    assert re.findall(r"-m pytest (\S+) ", r.stdout) == [r"launcher\tests"], "alan kendi test kökünü koşar"
    r = _ps(KOK / "tools/dev/test.ps1", "-Kuru", "-Hizli")
    assert "ci_quick_set.py kip --olay push" in r.stdout and "@" in r.stdout
    r = _ps(KOK / "tools/dev/test.ps1", "-Kuru", "-Alan", "firmware")
    assert "firmware-testleri" in r.stdout and "cargo" not in r.stdout and r"pytest firmware\tests " in r.stdout


# ---------------------------------------------------------------- setup.ps1
def test_kur_ps1_kilitsha8_PowerShell_ile_Python_AYNI():
    r = _ps(KOK / "tools/dev/setup.ps1", "-KilitSha8Yaz")
    assert r.returncode == 0 and r.stdout.strip().splitlines()[-1] == _kilit_hashle().kilitsha8(KOK)


PYXY = f"python{sys.version_info[0]}{sys.version_info[1]}"  # gömülü dağıtımın dosya adı kökü (python311)
SURUM = json.loads((KOK / "tools" / "python" / "python-version.json").read_text(encoding="utf-8"))


def _paket(dizin: Path, sha8: str, zip_icerik: bytes) -> Path:
    (dizin / "python").mkdir(parents=True)
    (dizin / "paket.json").write_text(json.dumps({"kilitsha8": sha8}), encoding="utf-8")
    (dizin / "python" / SURUM["gomulu_zip"]["ad"]).write_bytes(zip_icerik)
    return dizin


def test_kur_ps1_SHA_tutmayan_python_zipi_KURULMAZ(tmp_path):
    sha8 = _kilit_hashle().kilitsha8(KOK)
    paket = _paket(tmp_path / "paket", sha8, b"PK\x05\x06" + b"\0" * 18)  # geçerli ama YANLIŞ zip
    kok = tmp_path / "kok"
    r = _ps(KOK / "tools/dev/setup.ps1", "-Kok", str(kok), "-Kaynak", str(paket), "-Cevrimdisi", "-YalnizPython")
    assert r.returncode == 1, r.stdout[-1500:]
    assert "TUTMADI" in r.stdout and "EYLEM" in r.stdout
    assert not (kok / "python.exe").exists() and not (kok / f"{PYXY}._pth").exists()


def test_kur_ps1_parcalardan_acar_sonra_SHA_denetler(tmp_path):
    sha8 = _kilit_hashle().kilitsha8(KOK)
    ham = _paket(tmp_path / "ham", sha8, b"yanlis")
    kaynak = tmp_path / "kaynak"
    kaynak.mkdir()
    with zipfile.ZipFile(kaynak / f"pemf-cevrimdisi-{sha8}-p1.zip", "w") as z:
        for p in ham.rglob("*"):
            if p.is_file():
                z.write(p, p.relative_to(ham).as_posix())
    kok = tmp_path / "kok"
    r = _ps(KOK / "tools/dev/setup.ps1", "-Kok", str(kok), "-Kaynak", str(kaynak), "-Cevrimdisi", "-YalnizPython")
    assert r.returncode == 1 and "TUTMADI" in r.stdout
    assert (kok / ".kur-paket" / sha8 / "paket.json").is_file(), "parçalar KÖK\\.kur-paket\\<kilitsha8>'e açılmalı"


def test_kur_ps1_BAYAT_paket_ve_kaynaksiz_cevrimdisi_KIRMIZI(tmp_path):
    paket = _paket(tmp_path / "paket", "00000000", b"x")
    r = _ps(
        KOK / "tools/dev/setup.ps1", "-Kok", str(tmp_path / "k1"), "-Kaynak", str(paket), "-Cevrimdisi", "-YalnizPython"
    )
    # Yalnız "BAYAT" yetmez: pytest geçici dizini test adını taşır (…_BAYAT_…) ve setup.ps1 KÖK yolunu basar → mutant 23/24 sağ kalmıştı.
    assert r.returncode == 1 and "BAYAT: paket kilitsha8=00000000" in r.stdout, r.stdout[-1200:]
    r = _ps(KOK / "tools/dev/setup.ps1", "-Kok", str(tmp_path / "k2"), "-Cevrimdisi", "-YalnizPython")
    assert r.returncode == 1 and "-Kaynak" in r.stdout
    r = _ps(
        KOK / "tools/dev/setup.ps1", "-Kok", str(tmp_path / "k3"), "-Kaynak", str(tmp_path / "bos"), "-YalnizPython"
    )
    assert r.returncode == 1 and "paketi yok" in r.stdout
    assert not any((tmp_path / d).exists() for d in ("k1/python.exe", "k2/python.exe", "k3/python.exe"))


def test_kur_ps1_npm_BAG_korumasi_bag_denetimi_npm_cidan_ONCE():
    s = (KOK / "tools/dev/setup.ps1").read_bytes()[3:].decode("utf-8")
    govde = s[
        s.index("function NpmKur") : s.index(
            "# ---------------------------------------------------------------- 5. cargo"
        )
    ]
    assert govde.index("BagMi (Join-Path $d 'node_modules')") < govde.index("Kos 'npm'"), (
        "junction denetimi npm ci'dan ÖNCE olmalı"
    )
    assert "continue" in govde[govde.index("BagMi (Join-Path $d 'node_modules')") : govde.index("Kos 'npm'")]


def test_kur_ps1_SadeceDogrula_yazmaz_ve_bagi_gosterir(tmp_path):
    depo = tmp_path / "kok" / "guii"
    for g in ("tools/dev/setup.ps1", "tools/python/lock_hash.py", "tools/python/python-version.json", "tools/ci/ci_contract.json",
              "tools/build/myenv-requirements.txt", "tools/python/pins/requirements-test.txt", "tools/python/pins/requirements-dev.txt", "tools/python/pins/requirements.txt",
              *[f"tools/python/lock/{k}.txt" for k in ("runtime", "test", "dev", "build")]):  # fmt: skip
        (depo / g).parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(KOK / g, depo / g)
    hedef = tmp_path / "bos_hedef"
    hedef.mkdir()
    (depo / "frontend" / "ui").mkdir(parents=True)
    bag = depo / "frontend" / "ui" / "node_modules"
    subprocess.run(["cmd", "/c", "mklink", "/J", str(bag), str(hedef)], check=True, capture_output=True)
    try:
        once = sorted(str(p) for p in tmp_path.rglob("*"))
        r = _ps(depo / "tools/dev/setup.ps1", "-SadeceDogrula", "-Kok", str(Path(sys.executable).parent), "-ModelAtla")
        assert "node_modules frontend\\ui: bağ (junction)" in r.stdout, r.stdout[-1500:]
        assert "[TAMAM] Python sürümü" in r.stdout and "[TAMAM] kilit kuralları" in r.stdout
        assert sorted(str(p) for p in tmp_path.rglob("*")) == once, "-SadeceDogrula diske YAZMAMALI"
    finally:
        os.rmdir(bag)  # yalnız bağı kaldır (hedefe dokunmaz)


_SPYDER = r"C:\sahte\spyder-6\Lib;C:\sahte\spyder-6\DLLs"
_DLL_ERROR = "ImportError: DLL load failed while importing _ssl"
_HOOK_CONFIG = "tools/ci/pre-commit-config.yaml"


def _hook_step(tmp_path, *, install=0, run=0, output="Passed", registry=(), offline=False):
    """setup.ps1'in GERÇEK işlevleri (AST'den yüklenir) sahte Python'la; → (pre-commit satırı, çalışan komutlar). Gerçek kanca kurulmaz."""
    (tmp_path / "depo" / ".git").mkdir(parents=True)
    log = tmp_path / "log.txt"
    fake = tmp_path / "python.cmd"
    fake.write_text(
        f"@echo off\r\necho %*>>\"{log}\"\r\n"
        f'if "%4"=="install" exit /b {install}\r\n'
        f'if "%4"=="run" (echo {output}& exit /b {run})\r\nexit /b 0\r\n',
        encoding="utf-8",
    )
    regs = ", ".join(f"'{r}'" for r in registry)
    betik = tmp_path / "dene.ps1"
    betik.write_text(
        "$ErrorActionPreference='Stop'; Set-StrictMode -Version 2; [Console]::OutputEncoding=[Text.Encoding]::UTF8\n"
        f"$a=[Management.Automation.Language.Parser]::ParseFile('{KOK / 'tools/dev/setup.ps1'}',[ref]$null,[ref]$null)\n"
        "foreach($f in $a.FindAll({param($n) $n -is [Management.Automation.Language.FunctionDefinitionAst]},$false)){. ([scriptblock]::Create($f.Extent.Text))}\n"
        "$Surum=[pscustomobject]@{python='3.11.9'}; $null = KayittakiPythonYollari\n"
        f"function KayittakiPythonYollari {{ return @({regs}) }}\n"
        f"$Sonuc=New-Object System.Collections.ArrayList; $Depo='{tmp_path / 'depo'}'; $Py='{fake}'; $KancaAyari='{_HOOK_CONFIG}'; $Cevrimdisi=${str(offline).lower()}\n"
        "GitKur; $s=@($Sonuc | Where-Object { $_.Ad -eq 'pre-commit' }); 'SATIR|' + $s.Count + '|' + $s[0].Durum + '|' + $s[0].Ayrinti\n",
        encoding="utf-8-sig",
    )
    r = _ps(betik)
    satir = [s for s in r.stdout.splitlines() if s.startswith("SATIR|")]
    assert len(satir) == 1, r.stdout + r.stderr
    _, adet, durum, ayrinti = satir[0].split("|", 3)
    assert adet == "1", "tek satır yazılmalı"
    return durum, ayrinti, [s.strip() for s in log.read_text(encoding="utf-8").splitlines()]


def test_CRITICAL_setup_tries_the_hook_after_installing_it(tmp_path):
    durum, ayrinti, komutlar = _hook_step(tmp_path)
    assert (durum, "çalışıyor" in ayrinti) == ("TAMAM", True)
    assert komutlar[:2] == [
        f"-I -m pre_commit install -c {_HOOK_CONFIG}",
        f"-I -m pre_commit run -c {_HOOK_CONFIG} --files pyproject.toml",
    ]
    betik = (KOK / "tools/dev/setup.ps1").read_text(encoding="utf-8-sig")
    assert f"$KancaAyari = '{_HOOK_CONFIG}'" in betik and (KOK / _HOOK_CONFIG).is_file()


def test_CRITICAL_setup_names_the_registry_python_that_breaks_the_hook(tmp_path):
    durum, ayrinti, _ = _hook_step(tmp_path, run=1, output=_DLL_ERROR, registry=(_SPYDER,))
    assert durum == "KIRMIZI" and _SPYDER in ayrinti and "EYLEM" in ayrinti and "pre_commit install" in ayrinti


@pytest.mark.parametrize(("offline", "expected"), [(False, "KIRMIZI"), (True, "UYARI")])
def test_setup_shows_why_the_hook_failed(tmp_path, offline, expected):
    durum, ayrinti, _ = _hook_step(tmp_path, run=3, output="fatal: baglanti yok", registry=(_SPYDER,), offline=offline)
    assert durum == expected and "çıkış 3" in ayrinti and "fatal: baglanti yok" in ayrinti and _SPYDER not in ayrinti


def test_setup_does_not_try_a_hook_that_was_not_installed(tmp_path):
    durum, ayrinti, komutlar = _hook_step(tmp_path, install=5)
    assert (durum, ayrinti) == ("KIRMIZI", "install çıkış 5") and not [k for k in komutlar if " run " in k]


def _cargo_step(tmp_path, existing=None, times=1):
    """setup.ps1'in GERÇEK CargoKur'u geçici kökte `times` kez; → (her koşunun durumu, cargo ayarının son hâli)."""
    paket, kok = tmp_path / "paket", tmp_path / "kok"
    (paket / "cargo-vendor" / "crate").mkdir(parents=True)
    (paket / "cargo-vendor.toml").write_text('[source.vendored]\ndirectory = "{VENDOR}"\n', encoding="utf-8")
    ayar = kok / ".cargo" / "config.toml"
    ayar.parent.mkdir(parents=True)
    if existing is not None:
        ayar.write_text(existing, encoding="utf-8")
    betik = tmp_path / "cargo.ps1"
    betik.write_text(
        "$ErrorActionPreference='Stop'; Set-StrictMode -Version 2; [Console]::OutputEncoding=[Text.Encoding]::UTF8\n"
        f"$a=[Management.Automation.Language.Parser]::ParseFile('{KOK / 'tools/dev/setup.ps1'}',[ref]$null,[ref]$null)\n"
        "foreach($f in $a.FindAll({param($n) $n -is [Management.Automation.Language.FunctionDefinitionAst]},$false)){. ([scriptblock]::Create($f.Extent.Text))}\n"
        f"$Kok='{kok}'; $Cevrimdisi=$true; $Sonuc=New-Object System.Collections.ArrayList\n"
        f"1..{times} | ForEach-Object {{ CargoKur '{paket}' }}; $Sonuc | ForEach-Object {{ 'SATIR|' + $_.Durum }}\n",
        encoding="utf-8-sig",
    )
    r = _ps(betik)
    durumlar = [s.split("|")[1] for s in r.stdout.splitlines() if s.startswith("SATIR|")]
    assert len(durumlar) == times, r.stdout + r.stderr
    return durumlar, ayar.read_text(encoding="utf-8")


@pytest.mark.parametrize("existing", [None, "# kur.ps1 (C1) — eski ad\n"], ids=["clean", "written-by-old-name"])
def test_CRITICAL_offline_setup_can_run_twice(tmp_path, existing):
    """Betik kendi yazdığı cargo ayarını tanır (adı `kur.ps1` iken yazılmışsa da): ikinci çevrimdışı kurulum kırmızı vermez."""
    durumlar, ayar = _cargo_step(tmp_path, existing, times=2)
    assert durumlar == ["TAMAM", "TAMAM"] and "setup.ps1 (C1)" in ayar and "/kok/.cargo-vendor" in ayar


def test_setup_does_not_overwrite_a_foreign_cargo_config(tmp_path):
    assert _cargo_step(tmp_path, "[build]\njobs = 2\n") == (["KIRMIZI"], "[build]\njobs = 2\n")


def test_bootstrap_python_yoksa_EYLEM_ve_cikis_1():
    s = (KOK / "tools" / "dev" / "bootstrap.ps1").read_bytes()[3:].decode("utf-8")
    assert "$script:PythonEksik = $true" in s and s.rstrip().endswith("if ($script:PythonEksik) { exit 1 }")
    assert "Err \"Embedded python yok ($embPy). EYLEM: depo kokunden .\\tools\\dev\\setup.ps1" in s


def test_kur_ps1_kilitsha8_CRLF_klonda_da_AYNI(tmp_path):
    """autocrlf=true klonunda kilit dosyaları CRLF olur — paket adı (kilitsha8) yine aynı çıkmalı (yoksa paket BAYAT sanılır)."""
    depo = tmp_path / "guii"
    for g in (
        "tools/dev/setup.ps1",
        "tools/python/python-version.json",
        "tools/ci/ci_contract.json",
        *[f"tools/python/lock/{k}.txt" for k in ("runtime", "test", "dev", "build")],
        *[yol for _etiket, yol, *_ in _kilit_hashle().EK_KILITLER],
    ):
        (depo / g).parent.mkdir(parents=True, exist_ok=True)
        b = (KOK / g).read_bytes()
        crlf = g.endswith((".txt", "package-lock.json", ".lock"))
        (depo / g).write_bytes(b.replace(b"\r\n", b"\n").replace(b"\n", b"\r\n") if crlf else b)
    assert b"\r\n" in (depo / "tools/python/lock/runtime.txt").read_bytes()
    r = _ps(depo / "tools/dev/setup.ps1", "-KilitSha8Yaz")
    assert r.returncode == 0 and r.stdout.strip().splitlines()[-1] == _kilit_hashle().kilitsha8(
        KOK
    ) == _kilit_hashle().kilitsha8(depo)


def test_kur_ps1_var_olan_FARKLI_surum_Pythonun_ustune_YAZMAZ(tmp_path):
    """Sahte depo python-version.json'u 3.11.99 der; geçici KÖK'te gerçek ürün yorumlayıcısının KOPYASI var → KIRMIZI, hiçbir şey kurulmaz."""
    depo = tmp_path / "kok" / "guii"
    for g in (
        "tools/dev/setup.ps1",
        "tools/ci/ci_contract.json",
        *[f"tools/python/lock/{k}.txt" for k in ("runtime", "test", "dev", "build")],
    ):
        (depo / g).parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(KOK / g, depo / g)
    s = json.loads((KOK / "tools/python/python-version.json").read_text(encoding="utf-8"))
    s["python"] = "3.11.99"
    (depo / "tools/python/python-version.json").write_text(json.dumps(s), encoding="utf-8")
    kok = tmp_path / "kok"
    kaynak = Path(sys.executable).parent
    for ad in ("python.exe", f"{PYXY}.dll", "python3.dll", f"{PYXY}.zip", "vcruntime140.dll", "vcruntime140_1.dll"):
        if (kaynak / ad).exists():
            shutil.copyfile(kaynak / ad, kok / ad)
    (kok / f"{PYXY}._pth").write_text(f"{PYXY}.zip\n.\n", encoding="ascii")
    once = sorted(str(p) for p in kok.rglob("*"))
    r = _ps(depo / "tools/dev/setup.ps1", "-YalnizPython")
    assert r.returncode == 1 and "ÜSTÜNE YAZMAZ" in r.stdout.upper().replace("USTUNE", "ÜSTÜNE"), r.stdout[-1200:]
    assert sorted(str(p) for p in kok.rglob("*")) == once, "farklı sürüm Python varken hiçbir dosya yazılmamalı"
