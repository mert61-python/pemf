# -*- coding: utf-8 -*-
"""CT2 c (istem 66 · Y326 katman 6) — HIZLI PUSH + GECE TAM: kip kararı, küme seçimi ve iş akışı ayrımı.

· TAM: gece (cron / `kip: tam` çağrısı) · elle `kip=tam` · production-hardening / main / master push'u · birleşme tabanı yok ·
  geniş etkili dosya (conftest, test yardımcıları, kilitler, tests.yml, CI betikleri, defter / taban, i18n kataloğu) · çok dosya
· HIZLI: kalan push — küme = değişen testler + değişen dosyanın adını anan testler + sabit CI / i18n kapıları
· iş akışı: tam adım (süitin tamamı, fail_under = 100) YALNIZ tam kipte; hızlı adım YALNIZ hızlı kipte ve paket toplamını ölçmez —
  `--cov-fail-under=0` YALNIZ orada; fark kapsamı %100 iki kipte de; defter tam kipte tam, hızlı kipte `--kismi`
· nightly.yml tests.yml'i `kip: tam` ile çağırır (gerekli DEĞİL)
"""

from __future__ import annotations

import importlib.util
import json
import re
import subprocess
from pathlib import Path

import pytest
import yaml

from pemf_testkit import kok, suit_testleri, temp_repo

KOK = kok()
W = KOK / ".github" / "workflows"
_spec = importlib.util.spec_from_file_location("ci_hizli_kume_ct2c", KOK / "tools" / "ci" / "ci_quick_set.py")
hk = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(hk)


@pytest.fixture
def sahte_git(monkeypatch):
    durum = {"taban": "a" * 40, "degisen": []}
    monkeypatch.setattr(hk, "birlesme_tabani", lambda onceki="": durum["taban"])
    monkeypatch.setattr(hk, "degisenler", lambda t: list(durum["degisen"]))
    return durum


@pytest.mark.parametrize(
    "olay,dal,istek",
    [
        ("schedule", "production-hardening", ""),
        ("push", "production-hardening", ""),
        ("push", "main", ""),
        ("push", "master", ""),
        ("workflow_dispatch", "duzeltme/x", "tam"),
        ("workflow_call", "main", "tam"),
    ],
)
def test_KRITIK_yayin_dali_gece_ve_istek_TAM(sahte_git, olay, dal, istek):
    sahte_git["degisen"] = ["backend/server/src/pemf_backend/security/auth.py"]
    assert hk.kip_belirle(olay, dal, istek)[0] == "tam"


@pytest.mark.parametrize(
    "dosya",
    [
        "backend/server/tests/conftest.py",
        "backend/ai/tests/yardimci.py",
        "conftest.py",
        "tools/testkit/src/pemf_testkit/plugin.py",
        "tools/testkit/src/pemf_testkit/shared/__init__.py",
        "tools/ci/ci_skipped_ledger.json",
        "tools/ci/cov_baseline.json",
        "pyproject.toml",
        "tools/python/pins/requirements-test.txt",
        "tools/build/myenv-requirements.txt",
        ".github/workflows/tests.yml",
        "tools/ci/ci_quick_set.py",
        "tools/ci/diff_cov.py",
        "tools/ci/ci_contract.json",
        "tools/i18n/scope.json",
        "backend/server/src/pemf_backend/backend_service.py",
    ],
)
def test_KRITIK_genis_etkili_dosya_TAM(sahte_git, dosya):
    sahte_git["degisen"] = [dosya, "backend/server/src/pemf_backend/security/auth.py"]
    kip, neden, _, _ = hk.kip_belirle("push", "duzeltme/x", "")
    assert kip == "tam" and dosya in neden, (kip, neden)


def test_KRITIK_taban_yoksa_ve_cok_dosyada_TAM(sahte_git):
    sahte_git["taban"] = None
    assert hk.kip_belirle("push", "duzeltme/x", "")[0] == "tam"
    sahte_git["taban"] = "b" * 40
    sahte_git["degisen"] = [f"backend/server/src/pemf_backend/common/m{i}.py" for i in range(hk.SINIR + 1)]
    assert hk.kip_belirle("push", "duzeltme/x", "")[0] == "tam"


def test_KRITIK_dar_degisiklik_HIZLI_kume_dogru(sahte_git):
    sahte_git["degisen"] = [
        "backend/server/src/pemf_backend/security/secrets_manager.py",
        "backend/server/tests/test_secrets_manager_linux_stable_machine_id_D412.py",
    ]
    kip, _, _, kume = hk.kip_belirle("push", "duzeltme/x", "")
    assert kip == "hizli"
    assert "backend/server/tests/test_secrets_manager_linux_stable_machine_id_D412.py" in kume
    anan = [t for t in kume if "secrets_manager" in (KOK / t).read_text(encoding="utf-8", errors="replace")]
    assert len(anan) >= 5, f"modülü anan testler kümeye girmedi: {len(anan)}"
    for sabit in (
        "tools/ci/tests/test_ci_workflow_gate.py",
        "tools/ci/tests/test_CT2c_ci_quick_set_mode.py",
        "tools/i18n/tests/test_i18n_same_K1.py",
    ):
        assert sabit in kume, sabit
    tum = len(suit_testleri())
    assert len(kume) < tum, "küme tam süite eşit — hızlı kip kazanç sağlamıyor"


def test_kume_ANAHTARI_init_ve_kisa_ad(tmp_path):
    assert hk.anahtar("backend/server/src/pemf_backend/security/auth.py") == "auth"
    assert hk.anahtar("backend/server/src/pemf_backend/api/__init__.py") == "api"
    assert hk.anahtar("firmware/stm32_pemf/Core/Src/main.c") == "main.c"
    temp_repo.suit_kur(tmp_path, "tests")
    (tmp_path / "tests" / "test_a.py").write_text("import zzmodul\n", encoding="utf-8")
    (tmp_path / "tests" / "test_b.py").write_text("x = 1\n", encoding="utf-8")
    assert "tests/test_a.py" in hk.kume(["pkg/zzmodul.py"], kok=tmp_path)
    assert "tests/test_b.py" not in hk.kume(["pkg/zzmodul.py"], kok=tmp_path)


def _testkitli_kok(tmp_path):
    ortak = tmp_path / "tools" / "testkit" / "src" / "pemf_testkit" / "shared"
    ortak.mkdir(parents=True)
    temp_repo.suit_kur(tmp_path, "tests")
    (ortak / "a.py").write_text("from pemf_testkit.shared import b\n", encoding="utf-8")
    (ortak / "b.py").write_text(
        "from pemf_testkit import firmware_host_rig as fha\nZZMODUL = 'zzmodul'\n", encoding="utf-8"
    )
    (ortak / "c.py").write_text(
        "from pemf_testkit.shared.c import x\n", encoding="utf-8"
    )  # kendine dönen zincir sonsuza girmez
    for ad, kaynak in (
        ("dolayli", "from pemf_testkit.shared.a import x\n"),
        ("dogrudan", "from pemf_testkit.firmware_loop_rig import (\n    x,\n)\n"),
        ("donen", "from pemf_testkit.shared import c, olmayan\n"),
        ("anan", "METIN = 'from pemf_testkit import firmware_host_rig'\n"),
    ):
        (tmp_path / "tests" / f"test_{ad}.py").write_text(kaynak, encoding="utf-8")
    return tmp_path


def test_KRITIK_kume_ORTAK_parcaya_tasinan_govdeyi_GORUR(tmp_path):
    """C7: gövdesi `pemf_testkit/shared/`a taşınan test, taşınan metnin andığı modül değişince (geçişli) yine kümeye girer."""
    kume = hk.kume(["pkg/zzmodul.py"], kok=_testkitli_kok(tmp_path))
    assert "tests/test_dolayli.py" in kume and not {"tests/test_donen.py", "tests/test_dogrudan.py"} & set(kume), kume


def test_KRITIK_firmware_testleri_APARATI_ortak_parcadan_alani_da_BULUR(tmp_path):
    assert hk.firmware_testleri(_testkitli_kok(tmp_path)) == ["tests/test_dogrudan.py", "tests/test_dolayli.py"]


def test_alan_karari(sahte_git):
    assert hk.alan_degisti("launcher", ["launcher/core/src/lib.rs"])
    assert not hk.alan_degisti("launcher", ["backend/server/src/pemf_backend/security/auth.py"])
    assert hk.alan_degisti("firmware", ["firmware/stm32_pemf/Core/Src/main.c"])
    assert hk.alan_degisti("firmware", ["firmware/tests/host/isr_run.c"])
    assert hk.alan_degisti("firmware", ["tools/ci/tests/test_CT1g_firmware_cov.py"])
    assert not hk.alan_degisti("firmware", ["tools/ci/tests/test_CT1c_ci_skipped_ledger_gate.py"])
    # C10: launcher/tests pytest'tir → yalnız o değişince ağır cargo adımı koşmaz; taban dosyası iki alanı da açar
    assert not hk.alan_degisti("launcher", ["launcher/tests/test_install_lock_in_all_flows.py"])
    assert all(hk.alan_degisti(a, ["tools/ci/cov_baseline.json"]) for a in ("launcher", "firmware"))
    assert hk.alan_degisti("firmware", ["tools/testkit/src/pemf_testkit/firmware_loop_rig.py"])


def test_main_github_env_yazar(sahte_git, tmp_path):
    env = tmp_path / "env"
    sahte_git["degisen"] = ["backend/server/src/pemf_backend/security/auth.py"]
    assert (
        hk.main(
            [
                "kip",
                "--olay",
                "push",
                "--dal",
                "duzeltme/x",
                "--github-env",
                str(env),
                "--kume-dosyasi",
                str(tmp_path / "k.txt"),
            ]
        )
        == 0
    )
    assert (
        "CI_KIP=hizli" in env.read_text(encoding="utf-8") and (tmp_path / "k.txt").read_text(encoding="utf-8").strip()
    )
    assert hk.main(["alan", "launcher", "--olay", "push", "--dal", "duzeltme/x", "--github-env", str(env)]) == 0
    assert "CI_ALAN=0" in env.read_text(encoding="utf-8")
    cikti = tmp_path / "out"
    alan = ["alan", "launcher", "--github-env", str(env), "--github-output", str(cikti)]
    assert hk.main([*alan, "--olay", "push", "--dal", "duzeltme/x"]) == 0
    assert hk.main([*alan, "--olay", "schedule"]) == 0
    assert env.read_text(encoding="utf-8").rstrip().endswith("CI_ALAN=1")
    assert cikti.read_text(encoding="utf-8") == "alan=0\nalan=1\n"


# ── dalın kendisine itme (2.4.5): taban = uç → itmeden önceki uç ─────────────────────────────────────────────────────────


@pytest.fixture
def pushed_branch(tmp_path, monkeypatch):
    """`origin/duzeltme/dalga-2` = HEAD olan depo (dalın kendisine itme); → (önceki uç, uç)."""
    repo = tmp_path / "depo"
    repo.mkdir()

    def git(*a):
        return subprocess.run(
            ["git", *a], cwd=repo, capture_output=True, text=True, check=True, encoding="utf-8", errors="replace"
        ).stdout.strip()

    git("init", "-q", "-b", "ana")
    for k, v in (("user.email", "t@t.invalid"), ("user.name", "t"), ("core.autocrlf", "false")):
        git("config", k, v)
    tips = []
    for name in ("once.py", "sonra.py"):
        (repo / name).write_text("x = 1\n", encoding="utf-8")
        git("add", "-A")
        git("commit", "-q", "-m", name)
        tips.append(git("rev-parse", "HEAD"))
    git("update-ref", "refs/remotes/origin/duzeltme/dalga-2", "HEAD")
    monkeypatch.setattr(hk, "KOK", repo)
    return tips


def test_CRITICAL_push_to_the_base_branch_compares_with_the_previous_tip(pushed_branch):
    """`dalga-2` itmesinde birleşme tabanı uçla aynıydı: "0 değişen dosya" → yalnız sabit kapılar koşup yeşil görünüyordu."""
    before, tip = pushed_branch
    assert hk.birlesme_tabani(before) == before
    assert hk.degisenler(before) == ["sonra.py"]
    kip, neden, degisen, _ = hk.kip_belirle("push", "duzeltme/dalga-2", "", onceki=before)
    assert (kip, degisen) == ("hizli", ["sonra.py"]) and before[:12] in neden


def _concurrency_group(ref: str, sha: str, olay: str = "push") -> str:
    """tests.yml `concurrency.group`un bu koşudaki değeri (`&&` / `||` Python'un and / or'u gibi işleneni döndürür)."""
    github = {"workflow": "critical-path-tests", "event_name": olay, "ref": f"refs/heads/{ref}", "sha": sha}

    def value(m):
        ifade = re.sub(r"github\.(\w+)", lambda g: repr(github[g[1]]), m[1]).replace(
            "inputs.kosul", "''"
        )  # olağan koşuda boş
        return str(eval(ifade.replace("&&", " and ").replace("||", " or "), {"__builtins__": {}}))

    return re.sub(r"\$\{\{(.+?)\}\}", value, _tests_yml()["concurrency"]["group"])


def _runs_that_survive(ref: str, tips: list[str]) -> list[str]:
    """Arka arkaya itmelerden GitHub'ın koşturdukları. Aynı grupta: `cancel-in-progress` açıksa yalnız sonuncu; kapalıysa süren + sonuncu
    (grupta tek bekleyen durur, yenisi onu iptal eder)."""
    gruplar: dict[str, list[str]] = {}
    for sha in tips:
        gruplar.setdefault(_concurrency_group(ref, sha), []).append(sha)
    iptal = _tests_yml()["concurrency"]["cancel-in-progress"]
    return [s for g in gruplar.values() for s in (g[-1:] if iptal or len(g) == 1 else [g[0], g[-1]])]


def _tests_yml() -> dict:
    return yaml.safe_load((W / "tests.yml").read_text(encoding="utf-8"))


@pytest.mark.parametrize("dal", ["duzeltme/dalga-2", "production-hardening", "feature/yayin-aday"])
def test_KRITIK_itme_ve_elle_kosu_birbirini_iptal_etmez(dal):
    """Y877: aynı uca düşen itme ve elle tam koşunun ikisi de sonuna kadar koşar; gerekli işlerin durumu iptalle kaybolmaz."""
    gruplar = {_concurrency_group(dal, "a" * 40, olay) for olay in ("push", "workflow_dispatch", "schedule")}
    assert len(gruplar) == 3, gruplar


def test_CRITICAL_back_to_back_pushes_leave_no_file_unmeasured(pushed_branch):
    """İNC G-1: `dalga-2`de her itme yalnız kendi farkını ölçer; iptal edilen (ya da sırada beklerken düşen) koşunun dosyaları hiç ölçülmüyordu."""

    def git(*a):
        return subprocess.run(
            ["git", *a], cwd=hk.KOK, capture_output=True, text=True, check=True, encoding="utf-8", errors="replace"
        ).stdout.strip()

    tips = [pushed_branch[1]]
    for name in ("itme1.py", "itme2.py", "itme3.py"):
        (hk.KOK / name).write_text("x = 1\n", encoding="utf-8")
        git("add", "-A")
        git("commit", "-q", "-m", name)
        tips.append(git("rev-parse", "HEAD"))
    measured = []
    for sha in _runs_that_survive("duzeltme/dalga-2", tips[1:]):
        git("checkout", "-q", "--detach", sha)
        git("update-ref", "refs/remotes/origin/duzeltme/dalga-2", sha)
        measured += hk.kip_belirle("push", "duzeltme/dalga-2", "", onceki=tips[tips.index(sha) - 1])[2]
    assert sorted(measured) == ["itme1.py", "itme2.py", "itme3.py"]


@pytest.mark.parametrize("ref", ["duzeltme/konu", "production-hardening"])
def test_other_branches_still_run_only_the_last_push(ref):
    """Yan dalda her koşu bütün dalı, yayın dalında bütün süiti ölçer: eskisini iptal etmek bir şey kaybettirmez."""
    assert _runs_that_survive(ref, ["a" * 40, "b" * 40, "c" * 40]) == ["c" * 40]


@pytest.mark.parametrize("before", ["", "0" * 40, "HEAD"], ids=["bos", "ilk-itme", "ayni-uc"])
def test_CRITICAL_unknown_previous_tip_runs_the_full_suite(pushed_branch, before):
    assert hk.birlesme_tabani(before) is None
    assert hk.kip_belirle("push", "duzeltme/dalga-2", "", onceki=before)[0] == "tam"


def test_side_branch_ignores_the_previous_tip(pushed_branch, monkeypatch):
    before, tip = pushed_branch
    monkeypatch.setattr(hk, "TABAN_ADAYLARI", ("origin/yok", before))
    assert hk.birlesme_tabani(tip) == before, "yan dalda taban birleşme tabanıdır: bütün dal ölçülür, son itme değil"


def test_CRITICAL_quick_mode_exports_its_base_for_diff_coverage(pushed_branch, tmp_path, capsys):
    before, _ = pushed_branch
    out = tmp_path / "out"
    argv = ["kip", "--olay", "push", "--github-output", str(out), "--kume-dosyasi", str(tmp_path / "k")]
    assert hk.main([*argv, "--dal", "duzeltme/dalga-2", "--onceki", before]) == 0
    assert hk.main([*argv, "--dal", "main", "--onceki", before]) == 0
    assert out.read_text(encoding="utf-8") == f"kip=hizli\ntaban={before}\nkip=tam\n", "tam kipte taban verilmez"


def test_CRITICAL_workflow_passes_previous_tip_and_quick_base():
    t = (W / "tests.yml").read_text(encoding="utf-8")
    isler = yaml.safe_load(t)["jobs"]
    assert len(re.findall(r"ci_quick_set\.py (?:kip|alan) ", t)) == t.count('--onceki "$CI_ONCEKI"') == 3
    assert isler["backend-parca"]["outputs"]["taban"] == "${{ steps.kip.outputs.taban }}"
    assert isler["backend"]["env"]["CI_FARK_TABANI"] == "${{ needs.backend-parca.outputs.taban }}"
    kilit = _adim("Kapsam kilidi (taban + fark kapsamı)", _birlestirme())
    assert '${CI_FARK_TABANI:+--taban "$CI_FARK_TABANI"}' in kilit["run"]


def test_CRITICAL_skipped_job_says_so_in_a_job_name():
    """Gerekli işlerin adı dal korumasında sabittir; atlama `CI özeti` işinin adında görünür."""
    isler = yaml.safe_load((W / "tests.yml").read_text(encoding="utf-8"))["jobs"]
    ad = isler["ozet"]["name"]
    for is_ in ("launcher", "firmware"):
        assert isler[is_]["outputs"] == {"alan": "${{ steps.alan.outputs.alan }}"}
        adim = next(s for s in isler[is_]["steps"] if s.get("id") == "alan")
        assert f"alan {is_} " in adim["run"] and adim["run"].endswith('--github-output "$GITHUB_OUTPUT"')
        assert f"needs.{is_}.outputs.alan == '0' && ' · {is_} testleri atlandı' || ''" in ad
        assert is_ in isler["ozet"]["needs"] and "atlandı" not in isler[is_]["name"]
    assert ad.startswith("${{ format('CI özeti{0}{1}', ") and ad.endswith(") }}")


def test_firmware_testleri_APARAT_kullananlar_CT1g_haric(tmp_path):
    liste = hk.firmware_testleri()
    assert (
        "firmware/tests/test_firmware_main_loop_UART_handoff_D1106.py" in liste
        and "firmware/tests/test_firmware_isr_host_PC.py" in liste
    )
    assert "tools/ci/tests/test_CT1g_firmware_cov.py" not in liste, "CT1g sahte .gcda yazar — gcov kökünü bozar"
    assert hk.main(["firmware-testleri", "--kume-dosyasi", str(tmp_path / "f.txt")]) == 0


# ── iş akışı ─────────────────────────────────────────────────────────────────


def _backend() -> list[dict]:
    """CH2 (istem 99 · Y438): kip + parça listesi + süit adımı PARÇA işinde."""
    return yaml.safe_load((W / "tests.yml").read_text(encoding="utf-8"))["jobs"]["backend-parca"]["steps"]


def _birlestirme() -> list[dict]:
    """CH2: kapsam ratcheti / kapsam kilidi / atlanan defteri BİRLEŞTİRME işinde (`backend (windows-latest)`)."""
    return yaml.safe_load((W / "tests.yml").read_text(encoding="utf-8"))["jobs"]["backend"]["steps"]


def _adim(ad: str, adimlar: list[dict] | None = None) -> dict:
    a = [s for s in (_backend() if adimlar is None else adimlar) if s.get("name") == ad]
    assert len(a) == 1, ad
    return a[0]


_KIP_ADIMI = "CI kipi (hızlı küme / tam süit / hedefli)"
GIRDI_ORTAMI = {
    "CI_TESTLER": "${{ inputs.testler }}",
    "CI_TABAN": "${{ inputs.taban }}",
    "CI_ONCEKI": "${{ github.event.before }}",
}


def test_KRITIK_tam_ve_hizli_adim_AYRIMI():
    """CH2: kip PARÇA LİSTESİNİ belirler (tam → bütün süit, hızlı / hedefli → `ci_kume.txt`); süit adımı tek ve her kipte aynı ortamla
    koşar. Paket toplamı YALNIZ tam kipte, birleştirme işinin kapsam kilidinde tabanla karşılaştırılır (Y439 toleransı); parça
    adımında `=0` (parça toplamı anlamsız), birleştirmenin `coverage report`unda iki kipte `--fail-under=0` (Y439 — R241 birleşimi)."""
    adimlar = _backend()
    kip_i = next(i for i, s in enumerate(adimlar) if s.get("name") == _KIP_ADIMI)
    liste = _adim("Parça listesi (dosya düzeyi, belirlenimci)")
    test = _adim("Kritik-yol testleri (parça)")
    assert kip_i < adimlar.index(liste) < adimlar.index(test)
    assert '[ "$CI_KIP" = tam ] || kume=(--kume ci_kume.txt)' in liste["run"], "hızlı / hedefli kip kümeyi parçalamıyor"
    assert test["if"] == "runner.os == 'Windows' && matrix.parca != 0 && env.CI_PARCA_BOS != '1'"
    assert "@ci_parca.txt" in test["run"] and "--cov " in test["run"] and "--cov-fail-under=0" in test["run"]
    assert "--junitxml=pytest-junit-parca${{ matrix.parca }}.xml" in test["run"]
    toplama = _adim("Toplama (düğüm listesi — KAYBOLAN test denetimi girdisi)")
    assert 'hedef=(); [ "$CI_KIP" = tam ] || hedef=(@ci_kume.txt)' in toplama["run"], (
        "toplama kipin kümesini toplamıyor"
    )
    assert {k: v for k, v in test["env"].items() if k != "COVERAGE_FILE"} == toplama["env"], (
        "toplama ve süit farklı ortam bayraklarıyla koşuyor (ZORUNLU kip ayrışır, toplanan düğümler farklı olur)"
    )
    disari = [
        s.get("name") for s in adimlar if "--cov-fail-under" in str(s.get("run", "")) and s.get("name") != test["name"]
    ]
    assert not disari, f"fail_under parça adımı DIŞINDA eziliyor: {disari}"
    # Y439 (istem 77 YC1c; R241'de CH2 parçalı düzene taşındı): birleştirmenin `coverage report`u iki kipte kapsam yüzünden düşmez;
    # paket toplamını "Kapsam kilidi" YALNIZ tam kipte tabanla karşılaştırır (hızlı / hedefli kipte `--yalniz-json`).
    rapor = _adim("Kapsam birleştirme + rapor (toplam kapsam kilidinde — Y439)", _birlestirme())
    satirlar = [s.strip() for s in rapor["run"].splitlines() if s.strip()]
    assert "python -m coverage report --fail-under=0" in satirlar and "CI_KIP" not in rapor["run"], rapor["run"]
    kilit = _adim("Kapsam kilidi (taban + fark kapsamı)", _birlestirme())
    assert (
        'if [ "$CI_KIP" = tam ]; then python tools/ci/cov_baseline_gate.py --json coverage.json; else '
        "python tools/ci/cov_baseline_gate.py --json coverage.json --yalniz-json; fi"
    ) in kilit["run"], "tam kipte paket toplamı (kapsam kilidi) karşılaştırılmıyor ya da hızlı kipte ölçülüyor"


def test_KRITIK_fark_kapsami_IKI_kipte_paket_toplami_YALNIZ_tamda():
    k = _adim("Kapsam kilidi (taban + fark kapsamı)", _birlestirme())
    assert k["if"] == "${{ !cancelled() }}", "kapsam kilidi kırmızı parçada da (teşhis) koşmalı"
    satirlar = [s for s in k["run"].splitlines() if s.strip()]
    assert re.search(
        r'if \[ "\$CI_KIP" = tam \]; then python tools/ci/cov_baseline_gate\.py --json coverage\.json; else .*--yalniz-json; fi',
        satirlar[0],
    )
    # fark kapsamı tam + hızlı kipte ENGELLEYİCİ; YALNIZ hedefli kipte (düşen testler) rapor — CH2
    assert re.fullmatch(
        r'python tools/ci/diff_cov\.py --covjson coverage\.json \$\{CI_FARK_TABANI:\+--taban "\$CI_FARK_TABANI"\} \|\| \{ \[ "\$CI_KIP" = hedefli \] && echo "[^"]*"; \}',
        satirlar[1].strip(),
    ), satirlar[1]


def test_KRITIK_defter_TAMDA_tam_HIZLIDA_kismi():
    b = _birlestirme()
    assert _adim("Atlanan defteri kapısı (CT1 c)", b)["if"] == "${{ !cancelled() && env.CI_KIP == 'tam' }}"
    h = _adim("Atlanan defteri kapısı — hızlı küme (kısmi)", b)
    assert h["if"] == "${{ !cancelled() && env.CI_KIP != 'tam' }}" and h["run"].endswith("--kismi")


def test_KRITIK_gece_TAM_kipte_cagirir_ve_tests_yml_cagrilabilir():
    gece = yaml.safe_load((W / "nightly.yml").read_text(encoding="utf-8"))
    tetik = gece.get("on", gece.get(True))
    assert tetik["schedule"][0]["cron"] and "workflow_dispatch" in tetik
    is_ = gece["jobs"]["tam"]
    assert (
        is_["uses"] == "./.github/workflows/tests.yml" and is_["with"]["kip"] == "tam" and is_["secrets"] == "inherit"
    )
    t = yaml.safe_load((W / "tests.yml").read_text(encoding="utf-8"))
    tt = t.get("on", t.get(True))
    assert tt["workflow_call"]["inputs"]["kip"]["default"] == "tam"
    assert "tam" in tt["workflow_dispatch"]["inputs"]["kip"]["options"]
    assert gece["concurrency"]["group"] != t["concurrency"]["group"], (
        "çağıran ve çağrılan aynı eşzamanlılık grubu → kilitlenir"
    )


def test_kip_adimi_olay_dal_istek_gecirir():
    a = _adim(_KIP_ADIMI)
    run = a["run"]
    for parca in (
        "${{ github.event_name }}",
        "${{ github.ref_name }}",
        "${{ inputs.kip }}",
        '"$GITHUB_ENV"',
        '"$GITHUB_OUTPUT"',
    ):
        assert parca in run, parca
    # CH2: serbest metin girdileri (testler / taban) komut satırına GÖMÜLMEZ — ortamdan (betik enjeksiyonu yok)
    assert "inputs.testler" not in run and "inputs.taban" not in run
    assert a["env"] == GIRDI_ORTAMI
    assert '--testler "$CI_TESTLER" --taban "$CI_TABAN"' in run


# ── CH2 (istem 99 · Y438): HEDEFLİ kip — kırmızı sonrası hızlı doğrulama ─────────────────────────────────────────────────────────


def test_KRITIK_hedefli_kip_testler_ve_TABANDAN_beri_degisenler(sahte_git, tmp_path):
    temp_repo.suit_kur(tmp_path, "tests", "tools/ci/tests")
    (tmp_path / "tools" / "ci" / "tests" / "test_ci_x.py").write_text("x = 1\n", encoding="utf-8")
    for ad in ("test_a.py", "test_b.py", "test_c.py"):
        (tmp_path / "tests" / ad).write_text("import modul_c\n" if ad == "test_c.py" else "x = 1\n", encoding="utf-8")
    sahte_git["degisen"] = ["backend/server/src/pemf_backend/modul_c.py"]
    neden, degisen, kume = hk.hedefli_kume("tests/test_a.py::test_bir tests/test_b.py", "b" * 40, tmp_path)
    assert kume == ["tests/test_a.py::test_bir", "tests/test_b.py", "tests/test_c.py", "tools/ci/tests/test_ci_x.py"], (
        kume
    )
    assert degisen == ["backend/server/src/pemf_backend/modul_c.py"] and "2 hedef" in neden
    _, degisen, kume = hk.hedefli_kume("tests/test_b.py tests/test_b.py", "", tmp_path)
    assert degisen == [] and kume == ["tests/test_b.py", "tools/ci/tests/test_ci_x.py"], (
        "taban yoksa yalnız testler + sabit kapılar"
    )


@pytest.mark.parametrize(
    "testler",
    [
        "tests/test_yok.py",
        "../dis/test_a.py",
        "tests/test_a.py;rm",
        "tests/test_a.txt",
        "C:/test_a.py",
        "tests/test_a.py::",
        "arac/test_kok_disi.py",
    ],
)
def test_KRITIK_hedefli_kip_GECERSIZ_hedef_REDDEDILIR(sahte_git, tmp_path, testler):
    temp_repo.suit_kur(tmp_path, "tests")
    for ad in ("tests/test_a.py", "arac/test_kok_disi.py"):  # ikincisi var ama bir test kökünde DEĞİL
        (tmp_path / ad).parent.mkdir(exist_ok=True)
        (tmp_path / ad).write_text("x = 1\n", encoding="utf-8")
    with pytest.raises(ValueError, match="geçersiz / bulunamayan"):
        hk.hedefli_kume(testler, "", tmp_path)


def test_KRITIK_hedefli_kip_BOS_girdide_DUSER_ve_main_2_doner(sahte_git, tmp_path, capsys):
    with pytest.raises(ValueError, match="gerekli"):
        hk.hedefli_kume("", "", tmp_path)
    assert hk.main(["kip", "--istek", "hedefli", "--github-env", str(tmp_path / "e")]) == 2
    assert "!!! hedefli kip" in capsys.readouterr().out and not (tmp_path / "e").exists()


def test_KRITIK_hedefli_kip_KUME_ve_CIKTI_yazar_kip_istekten(sahte_git, tmp_path):
    hedef = Path(__file__).relative_to(KOK).as_posix()
    env, cikti, kume = tmp_path / "env", tmp_path / "out", tmp_path / "kume.txt"
    kod = hk.main(
        ["kip", "--olay", "workflow_dispatch", "--dal", "production-hardening", "--istek", "hedefli", "--testler", hedef,
         "--github-env", str(env), "--github-output", str(cikti), "--kume-dosyasi", str(kume)]
    )  # fmt: skip
    assert kod == 0
    assert env.read_text(encoding="utf-8") == "CI_KIP=hedefli\n", "hedefli istek yayın dalında bile TAM'a dönmemeli"
    assert cikti.read_text(encoding="utf-8") == "kip=hedefli\n"
    assert hedef in kume.read_text(encoding="utf-8").splitlines()


def test_main_github_output_TAM_kipte_de_yazilir(sahte_git, tmp_path):
    assert (
        hk.main(
            ["kip", "--istek", "tam", "--github-output", str(tmp_path / "o"), "--kume-dosyasi", str(tmp_path / "k")]
        )
        == 0
    )
    assert (tmp_path / "o").read_text(encoding="utf-8") == "kip=tam\n" and not (tmp_path / "k").exists()


@pytest.mark.parametrize(
    "is_adi,alan_adi", [("launcher", "launcher"), ("firmware", "firmware")]
)  # fmt: skip
def test_KRITIK_hedefli_kipte_ALAN_adimi_testler_ve_TABAN_alir_is_DUSMEZ(sahte_git, tmp_path, is_adi, alan_adi):
    """CH2 (ölçüldü: hedefli koşu 47582067706) — launcher / firmware işlerinin `alan` adımı hedefli girdileri almıyordu → betik
    "--testler ya da --taban gerekli" diye 2 ile çıktı, iki iş 20–65 sn'de KIRMIZI (backend yeşilken koşu kırmızı). Adım kip adımıyla
    AYNI girdileri ortamdan alır (komut satırına gömülmez); hedefli kipte alan, kırmızı koşunun commit'inden beri değiştiyse koşar."""
    adimlar = yaml.safe_load((W / "tests.yml").read_text(encoding="utf-8"))["jobs"][is_adi]["steps"]
    a = next(s for s in adimlar if f"ci_quick_set.py alan {alan_adi}" in str(s.get("run", "")))
    assert a.get("env") == GIRDI_ORTAMI, a
    assert '--testler "$CI_TESTLER" --taban "$CI_TABAN"' in a["run"]
    assert "inputs.testler" not in a["run"] and "inputs.taban" not in a["run"]
    hedef = Path(__file__).relative_to(KOK).as_posix()
    yol = {"launcher": "launcher/core/src/lib.rs", "firmware": "firmware/stm32_pemf/Core/Src/main.c"}[alan_adi]
    for degisen, beklenen in (([], "0"), ([yol], "1")):
        sahte_git["degisen"] = degisen
        env = tmp_path / f"env_{beklenen}"
        argv = ["alan", alan_adi, "--olay", "workflow_dispatch", "--dal", "duzeltme/x", "--istek", "hedefli"]
        assert hk.main([*argv, "--testler", hedef, "--taban", "b" * 40, "--github-env", str(env)]) == 0
        assert env.read_text(encoding="utf-8") == f"CI_KIP=hedefli\nCI_ALAN={beklenen}\n", degisen


def test_KRITIK_is_akisi_hedefli_girdileri_ve_KARSILASTIRMA_parca_sayisi():
    t = yaml.safe_load((W / "tests.yml").read_text(encoding="utf-8"))
    g = t.get("on", t.get(True))["workflow_dispatch"]["inputs"]
    assert g["kip"]["options"] == ["otomatik", "tam", "hedefli"] and g["kip"]["default"] == "otomatik"
    assert (
        g["testler"]["type"] == g["taban"]["type"] == "string"
        and g["testler"]["default"] == g["taban"]["default"] == ""
    )
    assert g["parca_sayisi"]["options"] == ["6", "1"] and g["parca_sayisi"]["default"] == "6"


def test_sozlesme_gece_dosyasi_ayni():
    soz = json.loads((KOK / "tools" / "ci" / "ci_contract.json").read_text(encoding="utf-8"))
    assert (W / soz["gece"]["dosya"]).is_file()
