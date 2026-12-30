# -*- coding: utf-8 -*-
"""Y312 · YGH (istem 59, sahip 20-11 "CI paraleli de zincire") — GitHub CI backend testleri Y30 gibi PARALEL koşar:
`pytest -n auto --dist loadgroup` (YS1b · Y320: yalnız Windows ürün hattı — `ubuntu-latest` kopyası kalktı).

NEDEN `--dist loadgroup` ŞART: `tools/testkit/src/pemf_testkit/plugin.py` `pytest_xdist_make_scheduler` depo zamanlayıcısını YALNIZ loadgroup'ta döndürür
(`tools/testkit/src/pemf_testkit/xdist_group.py`: dosya birimi + `xdist_group("seri")` tek işçide). Yalnız `-n` (= `--dist load`) bir dosyanın testlerini
işçilere BÖLER → dosya içi sıraya dayanan iki kollu kapılar ve modül fikstürleri bozulur.

KAPI:
  · iş akışı: her işletim sisteminin TEK süit adımı `-n auto` + `--dist loadgroup` taşır, `-p no:xdist` yok; `-rfEs`, junit ve
    (Windows) `--cov` yerinde (ayrıntıları kendi kapıları kilitler) · pytest-xdist + execnet test bağımlılıklarında SABİT sürümle ve CI
    bunları pytest adımından ÖNCE kurar · backend iş zaman aşımı ≥ 60 dk (25 dk ~790 testlik süitten kalmaydı).
  · uçtan uca (gerçek xdist + pytest-cov, 2 işçi, depo zamanlayıcısıyla): iki dosya farklı işçide koşar; işçilerde yürüyen kod kapsamda
    BİRLEŞİR (%100); paralel koşunun junit'ini `tools/ci/ci_sqlcipher_skip_gate.py` OKUR ("sqlcipher" nedenli atlama → 1; o test
    çıkarılınca → 0).
  · ölçüm körlüğü (C10): coverage.py izleme kararını dosya başına İLK yürütmede, çerçevenin `__name__`ine göre verir. Ürün dosyasını adsız ya
    da takma adla yürüten bir kapı, aynı işçide sonra koşan testlerin o dosyadaki bütün satırlarını ölçüm DIŞI bırakır (satırlar koşar, kapsam %0).
"""

from __future__ import annotations

import importlib.util
import os
import re
import shlex
import subprocess
import sys
import xml.etree.ElementTree as ET

import yaml

from pemf_testkit import TESTKIT_YOLU, kok
from pemf_testkit import cross as capraz

KOK = kok()
IS_AKISI = KOK / ".github" / "workflows" / "tests.yml"
ATLAMA_KAPISI = KOK / "tools" / "ci" / "ci_sqlcipher_skip_gate.py"
#: matrix `os` → `runner.os`
_ISLETIM = {"ubuntu-latest": "Linux", "windows-latest": "Windows"}


def _backend() -> dict:
    """CH2 (istem 99 · Y438): süit parça işinde koşar (`backend-parca`; her parça kendi makinesinde `-n auto --dist loadgroup`)."""
    return yaml.safe_load(IS_AKISI.read_text(encoding="utf-8"))["jobs"]["backend-parca"]


#: CH2: parça işinin süit adımı (kendi dosya listesi — tam süitin birleşimi toplama + sayım denetimiyle kilitli)
_PARCA_TESTI = "python tools/ci/ci_limited_token.py pytest @ci_parca.txt"


def _kapsar(adim: dict, isletim: str) -> bool:
    """Adımın `if:` koşulu bu işletim sisteminde koşar mı? (Yalnız iş akışındaki basit biçimler.)"""
    kosul = str(adim.get("if", "")).strip()
    # YS1g: junit eseri adımı `if: always()` — her işletim sisteminde (kırmızıda da) koşar.
    if not kosul or kosul in ("always()", "${{ always() }}"):
        return True
    # CT2 c: kip / alan koşulları (`env.CI_KIP == 'tam'` …) işletim sisteminden BAĞIMSIZ — OS kısmı ayrıca değerlendirilir.
    # CH2: parça indisi, boş parça ve önbellek isabeti koşulları da OS'tan bağımsız.
    kosul = re.sub(
        r"\s*&&\s*(?:matrix\.parca\s*(?:==|!=)\s*0|env\.CI_PARCA_BOS\s*!=\s*'1'|steps\.\w+\.outputs\.cache-hit\s*!=\s*'true')",
        "",
        kosul,
    )
    if re.fullmatch(r"env\.CI_PARCA_BOS\s*!=\s*'1'", kosul):
        return True
    kosul = re.sub(r"\s*&&\s*env\.CI_(?:KIP|ALAN)\s*(?:==|!=)\s*'\w+'\s*$", "", kosul)
    if re.fullmatch(r"env\.CI_(?:KIP|ALAN)\s*(?:==|!=)\s*'\w+'", kosul):
        return True
    m = re.fullmatch(r"runner\.os\s*(==|!=)\s*'(\w+)'", kosul)
    assert m, f"tanınmayan adım koşulu (kapı genişletilmeli): {kosul!r}"
    return (m.group(2) == isletim) == (m.group(1) == "==")


def _deger(argumanlar: list[str], bayrak: str) -> str | None:
    """`-n auto` / `-n=auto` / `--dist loadgroup` / `--dist=loadgroup` biçimlerinden bayrağın değeri (yoksa None)."""
    for i, a in enumerate(argumanlar):
        if a == bayrak and i + 1 < len(argumanlar):
            return argumanlar[i + 1]
        if a.startswith(bayrak + "="):
            return a.split("=", 1)[1]
    return None


#: YS1i: süit UAC-süzgeçli belirteçle koşar (tools/ci/ci_limited_token.py) — bu önek pytest argümanlarının ÖNÜNDE; kapı pytest kısmını
#: ölçer (önekin varlığını tools/ci/tests/test_ci_limited_token_YS1i.py kilitler).
_KISITLI_ONEK = ["python", "tools/ci/ci_limited_token.py"]


def _oneksiz(a: list[str]) -> list[str]:
    return a[len(_KISITLI_ONEK) :] if a[: len(_KISITLI_ONEK)] == _KISITLI_ONEK else a


def _pytest_adimlari() -> dict[str, list[str]]:
    is_ = _backend()
    sonuc: dict[str, list[str]] = {}
    for os_adi in [is_["runs-on"]]:
        isletim = _ISLETIM[os_adi]
        adimlar = [a for a in is_["steps"] if _kapsar(a, isletim) and str(a.get("run", "")).startswith(_PARCA_TESTI)]
        assert len(adimlar) == 1, f"{isletim}: tam olarak bir parça pytest adımı bekleniyordu, bulunan {len(adimlar)}"
        sonuc[isletim] = _oneksiz(shlex.split(str(adimlar[0]["run"])))
    return sonuc


def test_KRITIK_CI_pytest_adimi_PARALEL_loadgroup_YALNIZ_windowsta_Y320():
    """MUTASYON: `-n auto`yu silmek · `--dist loadgroup` → `load` · `-p no:xdist` eklemek · matrise `ubuntu-latest`i geri koymak
    (Y320: CI yalnız Windows ürün hattı) → KIRMIZI."""
    adimlar = _pytest_adimlari()
    assert set(adimlar) == {"Windows"}, f"backend matrisi yalnız windows-latest olmalı (Y320): {sorted(adimlar)}"
    for isletim, a in adimlar.items():
        assert a[:2] == ["pytest", "@ci_parca.txt"], f"{isletim}: {a[:4]}"
        assert _deger(a, "-n") == "auto", f"{isletim}: `-n auto` yok — CI SERİ koşar (YGH)"
        assert _deger(a, "--dist") == "loadgroup", (
            f"{isletim}: `--dist loadgroup` değil ({_deger(a, '--dist')!r}) — depo zamanlayıcısı (dosya birimi + seri grubu, "
            "tools/testkit/src/pemf_testkit/xdist_group.py) DEVREYE GİRMEZ, dosyalar işçilere bölünür"
        )
        assert not any(x == "no:xdist" or x.endswith("no:xdist") for x in a), f"{isletim}: xdist kapatılmış"
        assert "-rfEs" in a and any(x.startswith("--junitxml") for x in a), f"{isletim}: -rfEs / junit kayboldu"
    assert "--cov" in adimlar["Windows"], "Windows adımında kapsam ratcheti (--cov) kayboldu"


def test_KRITIK_backend_isi_ZAMAN_ASIMI_tam_suite_yeter():
    """25 dk (10-08, ~790 test) bugünkü ~12 800 testlik kapsamlı Windows adımına paralelde de yetmez → iş zaman aşımıyla düşerdi."""
    dakika = int(_backend()["timeout-minutes"])
    assert dakika >= 60, f"backend iş zaman aşımı {dakika} dk — tam süit (paralel, 4 çekirdekli koşucu, --cov) sığmaz"


def test_KRITIK_xdist_ve_execnet_SABIT_surumle_ve_CI_pytestten_ONCE_kurar():
    req = (KOK / "tools/python/pins/requirements-test.txt").read_text(encoding="utf-8")
    assert re.search(r"^pytest-xdist==\d", req, re.M), "pytest-xdist test bağımlılıklarında SABİT değil"
    assert re.search(r"^execnet==\d", req, re.M), "execnet (xdist süreç köprüsü) test bağımlılıklarında SABİT değil"
    adimlar = _backend()["steps"]
    kur = [
        i
        for i, a in enumerate(adimlar)
        if "pip install -r tools/python/pins/requirements-test.txt" in str(a.get("run", ""))
    ]
    pyt = [i for i, a in enumerate(adimlar) if str(a.get("run", "")).startswith(_PARCA_TESTI)]
    assert kur and pyt, f"kurulum {kur} / pytest {pyt} adımı bulunamadı"
    assert max(kur) < min(pyt), "test bağımlılıkları (xdist) pytest adımından SONRA kuruluyor"


_MODUL = """\
def a():
    return 1


def b():
    return 2
"""
_TEST_1 = """\
import pemf_y312_cov


def test_a1():
    assert pemf_y312_cov.a() == 1


def test_a2():
    assert pemf_y312_cov.a() == 1
"""
_TEST_2 = """\
import pytest
import pemf_y312_cov


def test_b():
    assert pemf_y312_cov.b() == 2


def test_sqlcipher_kolu():
    pytest.skip("sqlcipher3 yok - gercek baglayici kolu")
"""
_CONFTEST = """\
import sys
import pytest
sys.path.insert(0, {testkit!r})
from pemf_testkit import xdist_group


@pytest.hookimpl(optionalhook=True, tryfirst=True)
def pytest_xdist_make_scheduler(config, log):
    return xdist_group.zamanlayici(config, log)
"""


def _atlama_kapisi():
    spec = importlib.util.spec_from_file_location("ci_sqlcipher_atlama_kapisi", ATLAMA_KAPISI)
    modul = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(modul)
    return modul


def test_KRITIK_UCTAN_UCA_paralel_kapsam_BIRLESIR_ve_junit_atlama_kapisinca_OKUNUR(tmp_path, capsys):
    capraz.paket_yoksa_atla("xdist", sebep="pytest-xdist (tools/python/pins/requirements-test.txt) — paralel CI")
    capraz.paket_yoksa_atla(
        "pytest_cov", sebep="pytest-cov (tools/python/pins/requirements-test.txt) — CI kapsam adımı"
    )
    d = tmp_path / "proje"
    d.mkdir()
    (d / "pytest.ini").write_text("[pytest]\n", encoding="utf-8")
    (d / "conftest.py").write_text(_CONFTEST.format(testkit=str(TESTKIT_YOLU)), encoding="utf-8")
    (d / "pemf_y312_cov.py").write_text(_MODUL, encoding="utf-8")
    (d / "test_1.py").write_text(_TEST_1, encoding="utf-8")
    (d / "test_2.py").write_text(_TEST_2, encoding="utf-8")
    junit = tmp_path / "junit.xml"
    # Dış koşunun pytest / kapsam değişkenleri iç koşuya SIZMASIN (CI Windows adımı --cov altında koşar; COVERAGE_FILE ortak veri dosyası).
    env = {k: v for k, v in os.environ.items() if not k.startswith(("PYTEST_", "COV_CORE_", "COVERAGE_"))}
    env["PYTHONDONTWRITEBYTECODE"] = "1"
    r = subprocess.run(
        [sys.executable, "-m", "pytest", "-n", "2", "--dist", "loadgroup", "-v", "-rfEs", "-p", "no:cacheprovider",
         "--cov=pemf_y312_cov", "--cov-report=term", f"--junitxml={junit}"],
        cwd=d, env=env, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=300,
    )  # fmt: skip
    cikti = r.stdout + r.stderr
    assert r.returncode == 0 and re.search(r"\b3 passed, 1 skipped\b", cikti), f"rc={r.returncode}\n{cikti[-2500:]}"
    isci = {
        ad: m.group(1)
        for ad in ("test_1.py::test_a1", "test_2.py::test_b")
        if (m := re.search(r"\[(gw\d+)\] \[\s*\d+%\] PASSED " + re.escape(ad) + r"\b", cikti))
    }
    assert len(isci) == 2 and isci["test_1.py::test_a1"] != isci["test_2.py::test_b"], (
        f"iki dosya FARKLI işçide koşmadı — kapsam birleşimi kanıtlanamaz: {isci}\n{cikti[-2500:]}"
    )
    toplam = re.search(r"^TOTAL\s+(\d+)\s+(\d+)\s+(\d+)%", cikti, re.M)
    assert toplam and toplam.group(2) == "0" and toplam.group(3) == "100", (
        f"işçi kapsamları BİRLEŞMEDİ (a() ve b() ayrı işçilerde koştu): {toplam and toplam.group(0)}\n{cikti[-2500:]}"
    )
    kapi = _atlama_kapisi()
    sayi, atlananlar = kapi.sqlcipher_atlamalari(str(junit))
    assert sayi == 4 and len(atlananlar) == 1 and "test_sqlcipher_kolu" in atlananlar[0], (sayi, atlananlar)
    assert kapi.main([str(junit)]) == 1
    # KARŞIT: o test çıkarılınca aynı paralel junit 0 verir (1'i başka bir öğe üretmiyor).
    agac = ET.parse(junit)
    for ebeveyn in agac.getroot().iter():
        for tc in [c for c in ebeveyn if c.tag == "testcase" and c.get("name") == "test_sqlcipher_kolu"]:
            ebeveyn.remove(tc)
    temiz = tmp_path / "junit_temiz.xml"
    agac.write(temiz, encoding="utf-8")
    assert kapi.main([str(temiz)]) == 0
    capsys.readouterr()


def test_KRITIK_urun_dosyasini_YURUTEN_kapi_sonraki_testlerin_OLCUMUNU_KORLETMEZ(tmp_path):
    """C10 tam süitinde C8 kapısı `support_cli.py`yi adsız yürüttü → aynı işçideki KP3 testlerinin 14 satırı "koşmadı" sayıldı. Sıra bilerek ters:
    önce ürün dosyasını kendisi yürüten kapılar, sonra o dosyaları ölçen testler."""
    capraz.paket_yoksa_atla(
        "pytest_cov", sebep="pytest-cov (tools/python/pins/requirements-test.txt) — CI kapsam adımı"
    )
    import coverage

    c8 = "tools/ci/tests/test_C8_backend_tree_one_spot.py::"
    sira = [
        # C12: `tools/build/package_contract.py` içe aktarılırken `package_paths.py`yi yürütür
        "tools/ci/tests/test_C9_ai_tree_one_spot.py::test_KRITIK_kapsam_kapisi_oneriyi_AI_tabanina_SAYMAZ",
        c8 + "test_KRITIK_depo_koku_isareti_HER_betikte_sunucu_paketini_arar_yoksa_REDDEDER",
        c8 + "test_KRITIK_ai_hub_agirligi_YOKSA_indirici_YENI_adiyla_cagrilir",
        "backend/server/tests/test_KP3_be_support_package_paths.py::test_depo_koku_donmus_ve_isaretsiz_ve_sys_path",
        "backend/ai/tests/test_KI_G5_beside_module_weight_integrity_src_run.py"
        "::test_KRITIK_modul_yaninda_agirlik_YOKSA_COZUCUDEN_gelen_yol_kullanilir_ASIL_dosya",
        "backend/server/tests/test_C12_model_name_code_folder_both_ways.py",
    ]
    veri = tmp_path / "kapsam"
    env = {k: v for k, v in os.environ.items() if not k.startswith(("PYTEST_", "COV_CORE_", "COVERAGE_"))}
    r = subprocess.run(
        [sys.executable, "-m", "pytest", "-q", "-p", "no:cacheprovider", f"--basetemp={tmp_path / 'bt'}", "--cov", "--cov-report=",
         "--cov-fail-under=0", *sira],
        cwd=KOK, env=env | {"COVERAGE_FILE": str(veri)}, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=300,
    )  # fmt: skip
    assert r.returncode == 0 and "14 passed" in r.stdout, (r.stdout + r.stderr)[-2500:]
    d = coverage.CoverageData(str(veri))
    d.read()
    olculen = {f.replace("\\", "/").rsplit("/", 1)[1]: len(d.lines(f)) for f in d.measured_files()}
    kor = [y for y in ("support_cli.py", "inference_cat_disease.py", "package_paths.py") if not olculen.get(y)]
    assert not kor, f"koştuğu hâlde ölçülmeyen ürün dosyası: {kor} (yürüten kapı dosyanın gerçek modül adını vermeli)"
