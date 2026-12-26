# -*- coding: utf-8 -*-
"""C0 (istem 91 · Y366-8 · PLAN-C §b 5b) — APP_ROOTS İLERİ KÖKÜ `PEMF_Backend/_internal/pemf_ai` (Y1 "uyum yayını" = 2.4.0).

NEDEN: Y2 "ad alanı yayını" korumalı paketi `_internal/ai_hub` → `_internal/pemf_ai` taşır. Başlatıcının geri alması (`flow.rs`) yalnız
YEDEKTEKİ kökleri geri koyar → Y2'den geri alınan bir kurulumda yeni-yalnız `pemf_ai` diskte KALIR. Geri dönülen sürümün sınırı o kökü
taşımıyorsa dizin sınır DIŞINDA kalır, sonraki güncellemede silinmez, içinde bayat `.pyd` birikir. Bu yüzden Y2'den ÖNCE en az bir
yayın ileri kökü taşır (bu sürümde pakette YOK → başlatıcı atlar, zararsız). Rust tatbikatı:
`launcher/core/tests/upgrade_drill.rs::KRITIK_C0_ileri_kok_Y2den_GERI_ALINAN_kurulumda_bayat_pemf_ai_TEMIZLENIR` (+ KARŞIT).
BUGÜNKÜ YÜKLEME BİREBİR: eski kök ÖNCE, katman ataması değişmez (pakette `pemf_ai` yolu yok).
"""

from __future__ import annotations

import ast
import json
import sys
import zipfile
from pathlib import Path

KOK = Path(__file__).resolve().parents[1]
for _y in (KOK, KOK / "tests"):
    if str(_y) not in sys.path:
        sys.path.insert(0, str(_y))

from tools.build import paket_sozlesmesi as ps  # noqa: E402

ILERI = "PEMF_Backend/_internal/" + ps.ILERI_KORUMALI_PAKET
ESKI = "PEMF_Backend/_internal/" + ps.KORUMALI_PAKET


def _app_roots() -> list[str]:
    agac = ast.parse((KOK / "tools" / "build" / "make_base_zip.py").read_text(encoding="utf-8"))
    ad_alani: dict = {}
    for d in agac.body:
        if (
            isinstance(d, ast.Assign)
            and isinstance(d.targets[0], ast.Name)
            and d.targets[0].id in ("APP_ROOTS_FILE", "ADD_SCRIPTS", "APP_ROOTS")
        ):
            ad_alani[d.targets[0].id] = eval(compile(ast.Expression(d.value), "make_base_zip", "eval"), {}, ad_alani)  # noqa: S307
    return ad_alani["APP_ROOTS"]


def test_KRITIK_ileri_kok_APP_ROOTS_ta_ve_ESKI_kokten_SONRA():
    kokler = _app_roots()
    assert ILERI in kokler, "APP_ROOTS'ta Y1 ileri kökü yok — Y2'den geri alınan kurulumda pemf_ai sınır dışında kalır"
    assert ESKI in kokler and kokler.index(ESKI) < kokler.index(ILERI), (
        "eski kök ÖNCE kalmalı (bugünkü yükleme birebir)"
    )
    assert kokler.count(ILERI) == 1 and ps.ILERI_KORUMALI_PAKET != ps.KORUMALI_PAKET


def test_KRITIK_ileri_kok_RUST_tatbikat_sinirinda_ve_tatbikat_testi_VAR():
    rs = (KOK / "launcher" / "core" / "tests" / "upgrade_drill.rs").read_text(encoding="utf-8")
    sinir = rs[rs.index("const APP_ROOTS: &[&str] = &[") : rs.index("];", rs.index("const APP_ROOTS: &[&str] = &["))]
    assert f'"{ILERI}"' in sinir
    for ad in (
        "fn KRITIK_C0_ileri_kok_Y2den_GERI_ALINAN_kurulumda_bayat_pemf_ai_TEMIZLENIR",
        "fn KARSIT_C0_ileri_kok_YOKKEN_bayat_pemf_ai_KALIR",
    ):
        assert ad in rs, f"tatbikat testi yok: {ad}"


def test_KRITIK_paket_sinir_dosyasi_ileri_koku_TASIR_katmanlar_DEGISMEZ(tmp_path):
    import test_make_base_zip_single_truth as mbz

    dist = mbz._sahte_dist(tmp_path)
    r = mbz._calistir(dist, cikti=tmp_path / "out")
    assert r.returncode == 0, r.stdout[-1500:]
    with zipfile.ZipFile(tmp_path / "out" / "base-app.zip") as z:
        sinir = json.loads(z.read("PEMF_Backend/_app_roots.json"))
        adlar = z.namelist()
    assert ILERI in sinir["roots"] and sinir["roots"].index(ESKI) < sinir["roots"].index(ILERI)
    assert not [a for a in adlar if a.startswith(ILERI + "/")], "bu sürümde pakette pemf_ai olmamalı (yalnız sınırda)"
    with zipfile.ZipFile(tmp_path / "out" / "base-deps.zip") as z:
        assert not [a for a in z.namelist() if a.startswith(ILERI)]
