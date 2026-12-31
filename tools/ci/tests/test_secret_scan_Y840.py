# Author: mertaygn, cglrgrkn
"""Y840 (2.4.5): sır taraması ayarı kökten çıkınca kanca ve CI özel kuralları koşmaya DEVAM eder.

gitleaks `.gitleaks.toml`u ve `.gitleaksignore`u kendiliğinden yalnız depo kökünde arar; bulamazsa sessizce varsayılan kurallarla tarar.
Ölçü: YALNIZ bizim özel kuralımızın gördüğü sahte değer (düşük entropili WiFi parolası) geçici depoda (a) kancanın gerçek komutuyla,
(b) CI betiğiyle yakalanır; varsayılan kurallarla yakalanmaz (karşıt). Sahte değer çalışma anında kurulur, çıktıya basılmaz.
"""

from __future__ import annotations

import importlib.util
import json
import re
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

from pemf_testkit import cross as capraz
from pemf_testkit import gitleaks_binary, kok

KOK = kok()
KANCA_AYARI = "tools/ci/pre-commit-config.yaml"
_s = importlib.util.spec_from_file_location("secret_scan_y840", KOK / "tools/ci/secret_scan.py")
ss = importlib.util.module_from_spec(_s)
_s.loader.exec_module(ss)

KURAL = "pemf-firmware-secrets-h-gercek-deger"


def _git(depo: Path, *arg: str) -> str:
    r = subprocess.run(
        ["git", "-c", "user.name=t", "-c", "user.email=t@ornek.invalid", "-c", "commit.gpgsign=false", *arg],
        cwd=depo, capture_output=True, text=True, encoding="utf-8", check=True, timeout=60,
    )  # fmt: skip
    return r.stdout.strip()


def _commit(depo: Path, ad: str, icerik: str) -> str:
    (depo / ad).parent.mkdir(parents=True, exist_ok=True)
    (depo / ad).write_text(icerik, encoding="utf-8")
    _git(depo, "add", ad)
    _git(depo, "commit", "-q", "-m", ad)
    return _git(depo, "rev-parse", "HEAD")


def _sizinti() -> str:
    return "static const char* " + "WIFI_PASS_" + 'CONST = "' + "parola" + '123";\n'


@pytest.fixture()
def depo(tmp_path):
    """Üç commit: ilk · sahte sızıntı · temiz son. Ayar dosyaları deponun gerçek yerinde."""
    d = tmp_path / "depo"
    d.mkdir()
    _git(d, "init", "-q", "-b", "main", ".")
    for y in (ss.AYAR, ss.YOKSAY):
        (d / y).parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(KOK / y, d / y)
    ilk = _commit(d, "a.txt", "ilk\n")
    sizinti = _commit(d, "firmware/x/Secrets.h", _sizinti())
    _commit(d, "a.txt", "son\n")
    return d, ilk, sizinti


def _ci(monkeypatch, tmp_path, d: Path, olay_adi: str | None, olay: dict | None = None) -> int:
    for k in ("GITHUB_EVENT_NAME", "GITHUB_EVENT_PATH", "GITLEAKS_CONFIG", "GITLEAKS_CONFIG_TOML"):
        monkeypatch.delenv(k, raising=False)
    if olay_adi:
        dosya = tmp_path / "olay.json"
        dosya.write_text(json.dumps(olay or {}), encoding="utf-8")
        monkeypatch.setenv("GITHUB_EVENT_NAME", olay_adi)
        monkeypatch.setenv("GITHUB_EVENT_PATH", str(dosya))
    return ss.main(["--gitleaks", gitleaks_binary.gerekli()], kok=d)


def _kanca_argumanlari() -> list[str]:
    yaml = capraz.paket_yoksa_atla("yaml", sebep="pyyaml yok")
    c = yaml.safe_load((KOK / KANCA_AYARI).read_text(encoding="utf-8"))
    (h,) = [h for r in c["repos"] for h in r["hooks"] if h["id"] == "gitleaks"]
    return h.get("args", [])


def _kanca(d: Path, arg: list[str]) -> int:
    """gitleaks'in yayımladığı kancanın komutu (`.pre-commit-hooks.yaml` entry) + bizim `args`imiz."""
    k = [gitleaks_binary.gerekli(), "git", "--pre-commit", "--redact", "--staged", "--verbose", *arg]
    return subprocess.run(k, cwd=d, capture_output=True, timeout=120).returncode


def test_CRITICAL_ci_catches_leak_only_our_rule_sees(monkeypatch, tmp_path, depo, capfd):
    d, ilk, sizinti = depo
    assert _ci(monkeypatch, tmp_path, d, "push", {"before": ilk}) == 1
    cikti = capfd.readouterr().out
    assert KURAL in cikti and f"{ilk[:12]}..HEAD" in cikti
    assert "parola" + "123" not in cikti, "sahte değer çıktıya basıldı"
    assert _ci(monkeypatch, tmp_path, d, "push", {"before": sizinti}) == 0, "itmede yalnız yeni commit'ler taranır"
    # Karşıt: aynı aralık varsayılan kurallarla temiz görünür, yani yakalayan bizim ayarımız.
    r = subprocess.run([gitleaks_binary.gerekli(), "git", "--redact", f"--log-opts={ilk}..HEAD"], cwd=d, timeout=120)
    assert r.returncode == 0


def test_CRITICAL_full_history_when_no_usable_base(monkeypatch, tmp_path, depo):
    d, _ilk, sizinti = depo
    for olay_adi, olay in (
        ("workflow_dispatch", {}),
        ("schedule", {}),
        ("push", {"before": "0" * 40}),  # yeni dal
        ("push", {}),
        ("push", {"before": "ab" * 20}),  # geçmişi yeniden yazan itme: eski uç depoda yok
        (None, None),
    ):
        assert _ci(monkeypatch, tmp_path, d, olay_adi, olay) == 1, f"{olay_adi} {olay}: bütün geçmiş taranmadı"
    assert ss.aralik_basi("pull_request", {"pull_request": {"base": {"sha": sizinti}}}, d) == sizinti


def test_CRITICAL_ignore_list_is_used(monkeypatch, tmp_path, depo):
    """Yoksayma listesi açık yolla okunur: commit'e bağlı parmak izi bulguyu düşürür (gece taraması bunsuz hep kırmızıydı)."""
    d, ilk, sizinti = depo
    with (d / ss.YOKSAY).open("a", encoding="utf-8") as f:
        f.write(f"{sizinti}:firmware/x/Secrets.h:{KURAL}:1\n")
    assert _ci(monkeypatch, tmp_path, d, "push", {"before": ilk}) == 0


@pytest.mark.parametrize("ad", [ss.AYAR, ss.YOKSAY])
def test_CRITICAL_missing_config_stops_ci(monkeypatch, tmp_path, depo, capsys, ad):
    d, _ilk, sizinti = depo
    (d / ad).unlink()
    assert _ci(monkeypatch, tmp_path, d, "push", {"before": sizinti}) == 2, "ayarsız tarama temiz saydı"
    assert ad in capsys.readouterr().out


def test_CRITICAL_hook_catches_leak_only_our_rule_sees(depo):
    d, _ilk, _sizinti_sha = depo
    arg = _kanca_argumanlari()
    assert _kanca(d, arg) == 0, "temiz sahne kırmızı"
    (d / "firmware/y").mkdir()
    (d / "firmware/y/Secrets.h").write_text(_sizinti(), encoding="utf-8")
    _git(d, "add", "firmware/y/Secrets.h")
    assert _kanca(d, arg) == 1, "kanca özel kuralın gördüğü değeri kaçırdı"
    assert _kanca(d, []) == 0, "karşıt: varsayılan kurallar da görüyor, ölçü bizim ayarımızı sınamıyor"
    (d / ss.AYAR).unlink()
    assert _kanca(d, arg) != 0, "ayar yolu bozukken kanca yeşil"


def test_CRITICAL_hook_and_ci_name_the_same_existing_files():
    arg = _kanca_argumanlari()
    assert arg == ["--config", ss.AYAR, "--gitleaks-ignore-path", ss.YOKSAY]
    assert all((KOK / y).is_file() for y in (ss.AYAR, ss.YOKSAY))


def test_CRITICAL_ci_job_runs_the_script_with_pinned_binary():
    yaml = capraz.paket_yoksa_atla("yaml", sebep="pyyaml yok")
    is_ = yaml.safe_load((KOK / ".github/workflows/tests.yml").read_text(encoding="utf-8"))["jobs"]["sir-taramasi"]
    al, indir, tara = is_["steps"]
    assert al["with"]["fetch-depth"] == 0
    assert tara["run"] == 'python3 tools/ci/secret_scan.py --gitleaks "$RUNNER_TEMP/gitleaks"'
    assert (
        "github.com/gitleaks/gitleaks/releases/download/v${SURUM}/" in indir["run"] and "sha256sum -c" in indir["run"]
    )
    assert indir["run"].startswith("set -euo pipefail\n") and len(indir["env"]["OZET"]) == 64
    # Kancayla aynı ana.ara sürüm: iki kapının varsayılan kural kümesi ayrışmasın
    rev = gitleaks_binary._yapilandirilmis_rev()
    assert rev and rev.lstrip("v").split(".")[:2] == indir["env"]["SURUM"].split(".")[:2], (rev, indir["env"]["SURUM"])


def test_CRITICAL_redact_hides_the_value_in_every_custom_rule():
    """gitleaks ilk yakalayan parantezi sır sayar, `--redact` yalnız onu gizler: özel kuralda yakalayan parantez değeri günlüğe bastırır."""
    if sys.version_info >= (3, 11):
        import tomllib as toml
    else:
        import tomli as toml
    kurallar = toml.loads((KOK / ss.AYAR).read_text(encoding="utf-8"))["rules"]
    assert len(kurallar) >= 5, f"kör tarama: {len(kurallar)}"
    assert [k["id"] for k in kurallar if re.compile(k["regex"]).groups] == []
