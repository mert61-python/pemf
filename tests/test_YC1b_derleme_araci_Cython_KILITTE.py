# -*- coding: utf-8 -*-
"""YC1b (istem 77 · CI tam kip `3e4ae26d`, 05-12) — derleme aracının (compile_pyd) 3. taraf içe aktarımları DERLEME KİLİDİNDE.

`build_tools/compile_pyd.py` (EXE kod koruması; `scripts/build_backend_exe.ps1`) `main()`'de Cython ister. Cython derleme
yorumlayıcısında kurulu (3.2.4) ama `build_tools/myenv-requirements.txt`'te YOKTU → kilitten kurulan her ortam (CI backend / firmware
işleri `pip install --no-deps -r build_tools/myenv-requirements.txt`, `scripts/bootstrap.ps1`) Cython'suz kalıyordu: CI
`PEMF_CAPRAZ_KAYNAK_ZORUNLU=1` kipinde C0 koruma kapısının 5 testi KIRMIZI ("isteğe bağlı paket yok: Cython"); yeni derleme makinesi
kod korumasını derleyemezdi. Kural: compile_pyd'nin içe aktardığı her 3. taraf modül kilitte sabitli (sürümü kurulu sürümle aynı —
`test_YH_D2_*`). Önce-KIRMIZI: `3e4ae26d` kilidinde `eksikler()` → ["Cython"] (rapor YC1b).
"""

from __future__ import annotations

import ast
import sys
from pathlib import Path

KOK = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(KOK / "scripts"))
import kilit_denetimi as kd  # noqa: E402

COMPILE_PYD = KOK / "build_tools" / "compile_pyd.py"
#: içe aktarılan üst modül → dağıtım adı (eşleme yoksa modül adının kendisi; `kd.ad` biçimine çevrilir)
DAGITIM = {"Cython": "cython"}
#: depo içi üst düzey paketler — 3. taraf değil
DEPO = {"build_tools", "scripts"}


def dis_ithalatlar(yol: Path) -> set[str]:
    """Dosyadaki (işlev içindekiler DAHİL) mutlak içe aktarımların standart kütüphane / depo dışı üst modülleri."""
    adlar: set[str] = set()
    for d in ast.walk(ast.parse(yol.read_text(encoding="utf-8"))):
        if isinstance(d, ast.Import):
            adlar |= {a.name.split(".")[0] for a in d.names}
        elif isinstance(d, ast.ImportFrom) and d.level == 0 and d.module:
            adlar.add(d.module.split(".")[0])
    return {a for a in adlar if a not in sys.stdlib_module_names and a != "__future__" and a not in DEPO}


def eksikler(kilit: dict[str, str], yol: Path = COMPILE_PYD) -> list[str]:
    return sorted(m for m in dis_ithalatlar(yol) if kd.ad(DAGITIM.get(m, m)) not in kilit)


def test_KRITIK_compile_pyd_dis_ithalatlari_DERLEME_KILIDINDE():
    assert "Cython" in dis_ithalatlar(COMPILE_PYD), "aparat: compile_pyd Cython'u içe aktarmıyor — kapı kör"
    eksik = eksikler(kd.sabitler(kd.KILIT))
    assert eksik == [], (
        f"compile_pyd'nin istediği {eksik} build_tools/myenv-requirements.txt'te YOK — kilitten kurulan ortam (CI, bootstrap) "
        "derleyemez; kurulu sürümle sabitle"
    )


def test_KARSIT_Cython_satiri_kilitten_cikarsa_KIRMIZI(tmp_path):
    satirlar = kd.KILIT.read_text(encoding="utf-8").splitlines()
    kalan = [s for s in satirlar if not s.lower().startswith("cython==")]
    assert len(kalan) == len(satirlar) - 1, "aparat: kilitte tek Cython satırı beklenir"
    p = tmp_path / "kilit.txt"
    p.write_text("\n".join(kalan) + "\n", encoding="utf-8")
    assert eksikler(kd.sabitler(p)) == ["Cython"]


def test_KARSIT_islev_icindeki_ithalat_ve_goreli_ithalat_ayirt_edilir(tmp_path):
    p = tmp_path / "arac.py"
    p.write_text(
        "import os\nfrom . import yerel\nfrom build_tools.x import y\n\ndef f():\n    import numpy.linalg\n",
        encoding="utf-8",
    )
    assert dis_ithalatlar(p) == {"numpy"}
    assert eksikler({"numpy": "1"}, p) == [] and eksikler({}, p) == ["numpy"]


def test_KRITIK_CI_backend_ve_firmware_isleri_KILIDI_kurar():
    yml = (KOK / ".github" / "workflows" / "tests.yml").read_text(encoding="utf-8")
    assert yml.count("pip install --no-deps -r build_tools/myenv-requirements.txt") >= 2, (
        "CI backend + firmware işleri derleme kilidini kurmuyor — Cython kilitte olsa da koşucuya gelmez"
    )
