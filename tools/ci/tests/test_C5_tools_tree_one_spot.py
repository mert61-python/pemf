# -*- coding: utf-8 -*-
"""C5 (istem 91 · Y364-8 · PLAN-C §a) — `scripts/` + `build_tools/` + kök `i18n/` → TEK `tools/`; ürün betikleri → `backend/server/scripts/`.

Eski ADLARIN çalışan kodda kalmaması `test_moved_dir_not_in_live_code.py`'de. Buradakiler taşımadan sonra SESSİZCE bozulabilenler:
  · araçlar bir klasör DERİNE indi → `parents[1]` artık `tools/`dur: betik çökmez, yanlış (boş) ağacı tarar ve "temiz" der;
  · `tools/build` adı ruff / mypy'nin çapasız "build" dışlamasına takılır → derleme betikleri lint'ten habersiz düşer;
  · yayın zincirindeki `.ps1`'ler birbirini klasörler arası çağırır; iş akışlarının yolu yalnız CI'da görülürdü;
  · kurulum betiğinin depo kolu (`..\\..\\..\\infra\\deploy`) sahada kurulum dizininin DIŞINA (ör. `C:\\infra`) çıkmamalı.
"""

from __future__ import annotations

import ast
import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

from pemf_testkit import kok, suit_yolu_mu

KOK = kok()
ALT = {"build", "ci", "dev", "i18n", "python", "release", "testkit", "version"}
URUN_BETIKLERI = "backend/server/scripts/"


def _izlenen() -> list[str]:
    r = subprocess.run(["git", "-C", str(KOK), "ls-files", "-z"], capture_output=True, check=True, timeout=120)
    return [y.decode("utf-8") for y in r.stdout.split(b"\0") if y]


IZLENEN = _izlenen()
IZLENEN_KUME = set(IZLENEN)


def _yaml_yorumsuz(metin: str) -> str:
    return "\n".join(s for s in metin.splitlines() if not s.lstrip().startswith("#"))


# ---------------------------------------------------------------- ağaç
# (eski üç kökte izlenen dosya kalmaması: test_moved_dir_not_in_live_code)
def test_tools_agaci_BILINEN_alt_dizinler():
    ust = {y.split("/")[1] for y in IZLENEN if y.startswith("tools/")}
    # recovery.py + support_cli.py ÜRÜNDÜR (EXE alt komutları) → C8'de `pemf_backend` köküne taşındı
    assert ust == ALT | {"README.md", "__init__.py"}, ust


def test_paket_listesi_tools_alt_paketleriyle_AYNI():
    metin = (KOK / "pyproject.toml").read_text(encoding="utf-8")
    ilan = set(re.findall(r'"(tools(?:\.\w+)?)"', metin.split("[tool.setuptools.package-dir]")[0]))
    gercek = {"tools"} | {"tools." + a for a in ALT if f"tools/{a}/__init__.py" in IZLENEN_KUME}
    assert ilan == gercek and "tools.build" in gercek, (ilan, gercek)


# ---------------------------------------------------------------- lint / tip denetimi `tools/build`i görür
def test_KRITIK_ruff_tools_agacinin_TAMAMINI_gorur():
    r = subprocess.run(
        [sys.executable, "-m", "ruff", "check", "--show-files", "tools"],
        cwd=KOK, capture_output=True, text=True, encoding="utf-8", timeout=120,
    )  # fmt: skip
    assert r.returncode == 0, r.stderr[-500:]
    goren = {Path(s).resolve().relative_to(KOK).as_posix() for s in r.stdout.splitlines() if s.strip()}
    beklenen = {y for y in IZLENEN if y.startswith("tools/") and y.endswith(".py")}
    assert len(beklenen) > 60, "vakum"
    assert not beklenen - goren, f"ruff bu araçları SESSİZCE atlıyor: {sorted(beklenen - goren)[:8]}"


def test_KRITIK_mypy_dislamasi_tools_build_i_kapsamaz_kok_build_i_kapsar():
    m = re.search(r'(?ms)^\[tool\.mypy\].*?^exclude = "([^"]+)"', (KOK / "pyproject.toml").read_text(encoding="utf-8"))
    desen = re.compile(m.group(1))
    assert not desen.search("tools/build/make_base_zip.py")
    assert (
        desen.search("build/lib/x.py")
        and desen.search("backend/ai/src/pemf_ai/focus/x.py")
        and desen.search("frontend/ui/dist/x.py")
    )
    # C9: öneri paketi (eski kök `ai`) tip denetiminde KALIR
    assert not desen.search("backend/ai/src/pemf_ai/recommendation/x.py")


# ---------------------------------------------------------------- kök hesabı
_KOK_ADI = re.compile(r"_?(?:KOK|GUII|DEPO|ROOT|KOK_DIZINI)$")


def _py_kokleri(yol: Path, metin: str | None = None) -> dict[str, Path]:
    """Modül düzeyindeki `KOK = …__file__…` atamalarını modülü ÇALIŞTIRMADAN değerlendirir (araçların bir kısmı içe aktarılınca iş yapar)."""
    agac = ast.parse(metin if metin is not None else yol.read_text(encoding="utf-8"))
    ad_alani: dict = {"__file__": str(yol), "Path": Path, "os": os, "sys": sys, "re": re}
    bulunan = {}
    for d in agac.body:
        if isinstance(d, ast.FunctionDef) and d.name == "_depo_koku":
            exec(compile(ast.Module([d], []), str(yol), "exec"), ad_alani)  # noqa: S102 — deponun kendi işlevi
        if not (isinstance(d, ast.Assign) and len(d.targets) == 1 and isinstance(d.targets[0], ast.Name)):
            continue
        ad, ifade = d.targets[0].id, ast.unparse(d.value)
        if "__file__" in ifade or (ad != ifade and "HERE" in ifade):
            ad_alani[ad] = eval(compile(ast.Expression(d.value), str(yol), "eval"), ad_alani)  # noqa: S307
            if _KOK_ADI.match(ad):
                bulunan[ad] = Path(ad_alani[ad]).resolve()
    return bulunan


def test_KRITIK_araclarin_depo_koku_GERCEK_kok():
    kokler = {}
    for y in IZLENEN:
        if y.startswith("tools/") and y.endswith(".py") and not suit_yolu_mu(y):
            for ad, deger in _py_kokleri(KOK / y).items():
                kokler[f"{y}:{ad}"] = deger
    assert len(kokler) >= 45, f"vakum: yalnız {len(kokler)} kök bulundu"
    yanlis = {k: str(v) for k, v in kokler.items() if v != KOK}
    assert not yanlis, f"kök yanlış klasör (araç boş ağacı tarar, 'temiz' der): {yanlis}"


def test_KARSIT_bir_ust_dizin_eksik_sayan_kok_YAKALANIR():
    yol = KOK / "tools" / "ci" / "ornek.py"
    assert _py_kokleri(yol, "KOK = Path(__file__).resolve().parents[1]") == {"KOK": KOK / "tools"}
    assert _py_kokleri(yol, "HERE = Path(__file__).resolve().parent\nGUII = HERE.parents[1]") == {"GUII": KOK}


_PS_KOK = r"""
$ErrorActionPreference = 'Stop'
foreach ($dosya in $args[0].Split('|')) {
    $t = $null; $h = $null
    $ast = [System.Management.Automation.Language.Parser]::ParseFile($dosya, [ref]$t, [ref]$h)
    if ($h.Count) { "PARSE $dosya"; exit 3 }
    $dizin = Split-Path -Parent $dosya
    $KokOverride = $null
    foreach ($s in $ast.EndBlock.Statements) {
        if ($s -isnot [System.Management.Automation.Language.AssignmentStatementAst]) { continue }
        $ad = $s.Left.Extent.Text.TrimStart('$')
        if ($ad -notin 'ScriptDir', 'ToolsDir', 'GuiRoot', 'ProjectRoot', 'kok', 'Depo') { continue }
        $kod = $s.Right.Extent.Text.Replace('$MyInvocation.MyCommand.Path', "'$dosya'").Replace('$PSScriptRoot', "'$dizin'")
        $deger = & ([scriptblock]::Create($kod))
        Set-Variable -Name $ad -Value $deger
        if ($ad -notin 'ScriptDir', 'ToolsDir') { "$dosya>$deger" }
    }
}
"""


def _ps_kokleri(tmp: Path, dosyalar: list[Path]) -> dict[str, Path]:
    betik = tmp / "kok.ps1"
    betik.write_text(_PS_KOK, encoding="utf-8-sig")
    r = subprocess.run(
        ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(betik), "|".join(map(str, dosyalar))],
        capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120, env={**os.environ, "PSModulePath": ""},
    )  # fmt: skip
    assert r.returncode == 0, r.stdout[-800:] + r.stderr[-800:]
    return {Path(s.split(">")[0]).name: Path(s.split(">")[1]) for s in r.stdout.splitlines() if ">" in s}


@pytest.mark.skipif(sys.platform != "win32", reason="Windows PowerShell yok (yayın betikleri yalnız Windows'ta koşar)")
def test_KRITIK_yayin_ve_derleme_ps1_koku_GERCEK_kok(tmp_path):
    ps1 = [KOK / y for y in IZLENEN if y.startswith("tools/") and y.endswith(".ps1")]
    ornek = tmp_path / "a" / "b" / "c" / "yanlis.ps1"
    ornek.parent.mkdir(parents=True)
    ornek.write_text("$kok = Split-Path -Parent $PSScriptRoot\n", encoding="utf-8")
    kokler = _ps_kokleri(tmp_path, [*ps1, ornek])
    assert kokler.pop("yanlis.ps1") == tmp_path / "a" / "b", "karşıt: bir üst dizin eksik sayan betik ayırt edilemiyor"
    assert len(kokler) >= 11, f"vakum: {sorted(kokler)}"
    yanlis = {k: str(v) for k, v in kokler.items() if v != KOK}
    assert not yanlis, f"betik kökü yanlış: {yanlis}"


def test_KRITIK_ps1_lerin_cagirdigi_arac_betikleri_VAR():
    """`& (Join-Path $PSScriptRoot 'x.ps1')` ve `Join-Path $kok 'tools\\ci\\y.py'` — hedef yoksa yayın kapısı yayın GÜNÜ düşerdi."""
    yok, n = [], 0
    for y in IZLENEN:
        if not (y.startswith(("tools/", URUN_BETIKLERI)) and y.endswith(".ps1")):
            continue
        metin = (KOK / y).read_text(encoding="utf-8-sig", errors="replace")
        for taban, hedef in re.findall(r"Join-Path \$(\w+) [\"']([^\"'$]+\.(?:ps1|py|iss|spec))[\"']", metin):
            if taban in ("PSScriptRoot", "ScriptDir"):
                h = y.rsplit("/", 1)[0] + "/" + hedef.replace("\\", "/")
            elif taban.lower() in ("kok", "guiroot", "projectroot", "depo"):
                h = hedef.replace("\\", "/")
            else:
                continue
            n += 1
            if h not in IZLENEN_KUME:
                yok.append(f"{y} → {h}")
    assert n >= 18, f"vakum: {n}"
    assert not yok, yok


# ---------------------------------------------------------------- iş akışları (dal YEREL: CI'da henüz koşmadı)
def _akis_yollari(metin: str) -> set[str]:
    return set(
        re.findall(r"(?<![\w./-])((?:tools|backend/server/scripts)/[\w./-]+\.(?:py|ps1|sh|json|txt|cjs))\b", metin)
    )


def test_KRITIK_is_akislari_ve_pre_commit_VAR_olan_araci_cagirir():
    yok, n = [], 0
    for y in [y for y in IZLENEN if y.startswith(".github/workflows/")] + [
        "tools/ci/pre-commit-config.yaml",
        "tools/ci/ci_contract.json",
    ]:
        for yol in _akis_yollari((KOK / y).read_text(encoding="utf-8")):
            n += 1
            if yol not in IZLENEN_KUME:
                yok.append(f"{y} → {yol}")
    assert n >= 35, f"vakum: {n}"
    assert not yok, f"CI var olmayan betiği çağırıyor (yalnız CI'da görülürdü): {yok}"


def test_KRITIK_is_akisi_yol_suzgecleri_en_az_bir_dosyaya_UYAR():
    """`paths:` süzgecindeki ölü yol kırmızı vermez: iş SESSİZCE hiç tetiklenmez."""
    olu, n = [], 0
    for y in IZLENEN:
        if not y.startswith(".github/workflows/"):
            continue
        for liste in re.findall(
            r"(?m)^\s+paths:\s*\[([^\]]*)\]", _yaml_yorumsuz((KOK / y).read_text(encoding="utf-8"))
        ):
            for d in re.findall(r"[\"']([^\"']+)[\"']", liste):
                n += 1
                on = d.split("*")[0]
                if not (d in IZLENEN_KUME or ("*" in d and any(i.startswith(on) for i in IZLENEN))):
                    olu.append(f"{y}: {d}")
    assert n >= 20, f"vakum: {n}"
    assert not olu, olu


def test_KARSIT_eski_ve_olmayan_yol_AKISTA_YAKALANIR():
    assert _akis_yollari("run: python tools/ci/yok.py --x") == {"tools/ci/yok.py"}
    assert _akis_yollari("run: ./x/tools/ci/a.py") == set(), "başka ağacın `tools/`u sayılmamalı"


# ---------------------------------------------------------------- ürün betikleri
def test_KRITIK_urun_betikleri_paket_ve_kurucu_ICIN_yerinde():
    m = re.search(r"(?ms)^ADD_SCRIPTS = (\[.*?^\])", (KOK / "tools/build/make_base_zip.py").read_text(encoding="utf-8"))
    ekler = ast.literal_eval(m.group(1))
    iss = (KOK / "tools/build/PEMF_Backend_Setup.iss").read_text(encoding="utf-8-sig", errors="replace")
    kaynak = [y.replace("\\", "/") for y in re.findall(r'(?m)^Source: "\{#ProjectRoot\}\\([^"]+\.ps1)"', iss)]
    assert len(ekler) >= 6 and len(kaynak) >= 5, "vakum"
    yok = [a for a in [URUN_BETIKLERI + e for e in ekler] + kaynak if a not in IZLENEN_KUME]
    assert not yok, f"kurulum betiği pakete giremez: {yok}"
    assert (
        KOK / "tools" / "build" / re.search(r'#define ProjectRoot\s+"([^"]+)"', iss)[1].replace("\\", "/")
    ).resolve() == KOK


@pytest.mark.parametrize("betik", ["setup_services.ps1", "install_backend_service.ps1"])
def test_KRITIK_SAHADA_kurulum_dizini_DISINDAKI_profil_OKUNMAZ(tmp_path, betik):
    """Betik depodaki yerinde değilken (`<kurulum>\\scripts`) üç üst dizindeki `infra\\deploy` aday olamaz: `C:\\` köküne yönetici olmayan
    kullanıcı klasör açabilir, yükseltilmiş kurulum onun profilini okurdu."""
    from pemf_testkit.shared.C3_infra_setup_scripts_find_repo_profile import _bulunan

    app = tmp_path / "p" / "PEMF"
    dizin = app / "scripts"
    dizin.mkdir(parents=True)
    yabanci = tmp_path / "infra" / "deploy"
    yabanci.mkdir(parents=True)
    (yabanci / "device.env").write_text("PEMF_ENCRYPT_AT_REST=0\n", encoding="utf-8")
    assert (dizin / ".." / ".." / ".." / "infra" / "deploy" / "device.env").resolve().is_file(), "aparat"
    assert _bulunan(tmp_path, betik, app, dizin, "device") is None


@pytest.mark.skipif(sys.platform != "win32", reason="kurulum betikleri yalnız Windows'ta koşar")
def test_KRITIK_kurulum_betiklerinin_koku_DEPODA_depo_koku_SAHADA_kurulum_dizini(tmp_path):
    """`bin\\mosquitto` ikilisi, `PEMF_BUILD\\dist` EXE'si ve dağıtım profili bu kökten aranır: yanlış kök → "Bundle yok" / profil sessizce yok."""
    adlar = ("install_backend_service.ps1", "install_mosquitto_service.ps1")
    kurulum = tmp_path / "PEMF_Backend"
    satirlar = []
    for ad in adlar:
        kural = re.findall(r"^\$GuiRoot\s*=.*$", (KOK / URUN_BETIKLERI / ad).read_text(encoding="utf-8-sig"), re.M)
        assert len(kural) == 1, f"{ad}: $GuiRoot ataması {len(kural)} kez"
        for dizin in (KOK / "backend" / "server" / "scripts", kurulum / "scripts"):
            satirlar += [f"$ScriptDir = '{dizin}'", kural[0], '"KOK>$GuiRoot"']
    betik = tmp_path / "kokler.ps1"
    betik.write_text("\n".join(satirlar) + "\n", encoding="utf-8-sig")
    r = subprocess.run(
        ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(betik)],
        capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120, env={**os.environ, "PSModulePath": ""},
    )  # fmt: skip
    assert r.returncode == 0, r.stderr[-800:]
    kokler = [Path(x[4:]) for x in r.stdout.splitlines() if x.startswith("KOK>")]
    assert kokler == [KOK, kurulum] * len(adlar), kokler


_DIZEDE_YOL = re.compile(
    r"(?<![\w./\\<>{}-])((?:tools|backend[/\\]server)[/\\][\w./\\-]+\.(?:py|ps1|cjs|json|txt|spec|iss|csv))\b"
)
#: Pakette kurulu yakıcılar (`tools\\stlink`) ve git'e girmeyen parola dosyası — izlenen depo yolu değil.
_DEPO_DISI = ("tools/stlink/", "tools/stm32prog/", "tools/build/_static_password.py")


def _dizelerdeki_yollar(kaynak: str) -> set[str]:
    """Belge dizeleri DIŞINDAKİ metin sabitlerinde (operatöre basılan komutlar) anılan araç yolları."""
    agac = ast.parse(kaynak)
    belge = {
        id(d.body[0].value)
        for d in ast.walk(agac)
        if isinstance(d, (ast.Module, ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef))
        and d.body
        and isinstance(d.body[0], ast.Expr)
    }
    return {
        m.replace("\\.", ".").replace("\\", "/")  # `\\.` = regex metnindeki kaçışlı nokta
        for d in ast.walk(agac)
        if isinstance(d, ast.Constant) and isinstance(d.value, str) and id(d) not in belge
        for m in _DIZEDE_YOL.findall(d.value)
    }


def test_KRITIK_iletilerde_anilan_arac_yolu_DEPODA_VAR():
    """Operatöre "önce … çalıştırın" diyen hata iletileri normal koşuda basılmaz; yolu bayatsa ancak arıza anında fark edilirdi."""
    izlenen = set(IZLENEN)
    kotu, n = [], 0
    for y in IZLENEN:
        # test kodu (kökler + testkit) bilerek olmayan yol içeren sahte metinler taşır
        if suit_yolu_mu(y) or y.startswith("tools/testkit/"):
            continue
        if y.endswith(".py") and y.startswith(("tools/", "backend/server/src/pemf_backend/", "backend/ai/")):
            for yol in _dizelerdeki_yollar((KOK / y).read_text(encoding="utf-8-sig")):
                n += 1
                if yol not in izlenen and not yol.startswith(_DEPO_DISI):
                    kotu.append(f"{y}: {yol}")
    assert n > 40, f"vakum: {n} anış"
    assert not kotu, "iletide olmayan araç yolu:\n" + "\n".join(sorted(kotu))
    assert _dizelerdeki_yollar('"""tools/ci/belge.py"""\nprint("once: python tools\\\\dev\\\\yok.py --x")') == {
        "tools/dev/yok.py"
    }


def test_gate_defterleri_yeni_yerinde_okunur():
    for y in (
        "tools/ci/ci_contract.json",
        "tools/ci/package_path_base.json",
        "tools/ci/audit_debt.json",
        "tools/i18n/scope.json",
    ):
        assert json.loads((KOK / y).read_text(encoding="utf-8")), y
