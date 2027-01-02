# Author: mertaygn, cglrgrkn
"""Süit her gece bir yıl ileri tarihte, karışık sırada ve başka saat diliminde de koşar (Y846-3): seneye kırılacak test bugün görünür.
İş akışı `nightly-conditions.yml` olağan işleri `kosul` girdisiyle çağırır; gerekli işlerin kendisi değişmez. Betik: `ci_conditions.py`."""

from __future__ import annotations

import ci_conditions as ck
import ci_flaky
import pytest
import yaml

from pemf_testkit import kok

W = kok() / ".github" / "workflows"
CAGRILAN = {"python": "tests.yml", "arayuz": "frontend.yml", "site": "site.yml"}


def _yml(ad: str) -> dict:
    d = yaml.safe_load((W / ad).read_text(encoding="utf-8"))
    return {**d, "on": d.get("on", d.get(True))}


GECE = _yml("nightly-conditions.yml")


def _cikti(tmp_path, *arg: str) -> dict:
    hedef = tmp_path / "cikti"
    hedef.unlink(missing_ok=True)
    assert ck.main([*arg, "--github-output", str(hedef)]) == 0
    return dict(s.split("=", 1) for s in hedef.read_text(encoding="utf-8").splitlines())


def test_KRITIK_olagan_gece_bir_yil_sonrasi_karisik_sira_ve_baska_dilim(tmp_path):
    bu, ertesi = (_cikti(tmp_path, "", "--tohum", t) for t in ("41", "42"))
    assert bu["python"] == "TESTKIT_CLOCK=+366d TESTKIT_SEED=41 TZ=NYC5EDT"
    assert ertesi["python"] != bu["python"], "her gece başka sıra"
    assert bu["arayuz"] == "TESTKIT_CLOCK=+366d TESTKIT_SEED=41 TZ=America/New_York", "arayüz de karışık sırada"


def test_istenen_kosul_aynen_gecer(tmp_path):
    saat = "TESTKIT_CLOCK=2027-12-31T23:59:59.7@test"
    assert _cikti(tmp_path, f"{saat} TZ=KIR-14") == {
        "python": f"{saat} TZ=KIR-14",
        "arayuz": f"{saat} TZ=Pacific/Kiritimati",
    }
    assert _cikti(tmp_path, "TESTKIT_SEED=7")["arayuz"] == "TESTKIT_SEED=7", "elle istenen sıra arayüze de geçer"
    env = tmp_path / "env"
    assert ck.main([f"{saat} TESTKIT_LOAD=8 PYTEST_XDIST_AUTO_NUM_WORKERS=8", "--github-env", str(env)]) == 0
    assert env.read_text(encoding="utf-8").splitlines() == [saat, "TESTKIT_LOAD=8", "PYTEST_XDIST_AUTO_NUM_WORKERS=8"]
    assert ck.main(["", "--github-env", str(env)]) == 0 and env.read_text(encoding="utf-8").count("\n") == 3, (
        "olağan koşu yazmaz"
    )


@pytest.mark.parametrize("kosul", ["PATH=/tmp", "TESTKIT_CLOCK=$(id)", "TESTKIT_SEED", "TZ=Mars1"])
def test_KRITIK_bilinmeyen_kosul_gecmez(kosul, tmp_path, capsys):
    hedef = tmp_path / "cikti"
    assert ck.main([kosul, "--github-output", str(hedef)]) == 2 and not hedef.exists()
    assert "koşul okunamadı" in capsys.readouterr().err


def test_KRITIK_gece_uc_sutu_da_kosulla_cagirir():
    assert GECE["on"]["schedule"] and "kosul" in GECE["on"]["workflow_dispatch"]["inputs"]
    isler = GECE["jobs"]
    assert isler["kosul"]["name"] == ci_flaky.KOSUL_ISI, "kararsız listesi atlanan geceyi bu iş adından tanır"
    assert isler["kosul"]["steps"][-1]["env"]["TOHUM"] == "${{ github.run_number }}"
    for ad, dosya in CAGRILAN.items():
        assert isler[ad]["needs"] == "kosul" and isler[ad]["uses"] == f"./.github/workflows/{dosya}"
        assert (
            isler[ad]["with"]["kosul"] == f"${{{{ needs.kosul.outputs.{'python' if ad == 'python' else 'arayuz'} }}}}"
        )
    assert isler["python"]["with"]["kip"] == "tam"


@pytest.mark.parametrize(
    "dosya,test", [("tests.yml", "Kritik-yol"), ("frontend.yml", "Unit tests"), ("site.yml", "Testler (vitest)")]
)
def test_KRITIK_kosul_testten_hemen_once_yazilir_olagan_kosuda_yazilmaz(dosya, test):
    """Kurulum ve indirme gerçek saatle koşar; `kosul` verilmeyen koşu (her itme) hiçbir ortam değişkeni görmez."""
    yml = _yml(dosya)
    assert yml["on"]["workflow_call"]["inputs"]["kosul"]["default"] == ""
    assert yml["concurrency"]["group"].endswith("${{ inputs.kosul }}"), (
        "koşullu koşu aynı dalın olağan koşusunu iptal eder"
    )
    adimlar = next(iter(yml["jobs"].values()))["steps"]
    kosul, kos = (next(i for i, a in enumerate(adimlar) if a.get("name", "").startswith(o)) for o in ("Koşul (", test))
    assert kosul == kos - 1 and adimlar[kosul]["env"] == {"KOSUL": "${{ inputs.kosul }}"}
    assert "TESTKIT_CLOCK" not in str(yml) and "TZ" not in yml.get("env", {})


def test_KRITIK_arayuz_sirasi_tohumla_karisir():
    kos = next(a["run"] for a in _yml("frontend.yml")["jobs"]["test"]["steps"] if a.get("name") == "Unit tests (jest)")
    assert (
        kos
        == "npm test -- --coverage --json --outputFile=coverage/jest-sonuc.json ${TESTKIT_SEED:+--randomize --seed=$TESTKIT_SEED}"
    )
    site = (kok() / "frontend/web/vite.config.ts").read_text(encoding="utf-8")
    assert (
        "sequence: process.env.TESTKIT_SEED ? { shuffle: true, seed: Number(process.env.TESTKIT_SEED) } : undefined,"
        in site
    )


def test_kararsiz_listesi_kirmizi_gecede_de_yazilir_ve_sonuclari_okuyabilir():
    is_ = GECE["jobs"]["kararsiz"]
    assert set(is_["needs"]) == {"karar", "python", "arayuz"} and is_["if"].startswith("always()")
    assert is_["permissions"] == {"contents": "read", "actions": "read"}
    eserler = {
        a["with"]["name"]: a["with"]["path"]
        for a in _yml("frontend.yml")["jobs"]["test"]["steps"]
        if "upload-artifact" in a.get("uses", "")
    }
    assert eserler[ci_flaky.ARAYUZ_ESERI] == f"frontend/ui/coverage/{ci_flaky.ARAYUZ_DOSYASI}"
