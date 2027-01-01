# -*- coding: utf-8 -*-
"""C0 → C9 (istem 91 · Y366-1 / Y366-8 · PLAN-C §b 5b) — ad alanı yayını: APP_ROOTS'ta YENİ kök `_internal/pemf_ai` + MEZAR TAŞI `_internal/ai_hub`.

NEDEN İKİSİ DE: (1) 2.4.5'ten eski başlatıcının geri alması yalnız YEDEKTEKİ kökleri geri koyar → bu yayından geri alınan bir kurulumda
yeni-yalnız `pemf_ai` diskte KALIR; geri dönülen sürümün sınırı o kökü taşımıyorsa içinde bayat `.pyd` birikir. Bu yüzden 2.4.0'dan
(Y1 "uyum yayını") beri her sürüm `pemf_ai` kökünü taşıdı. (2) Sahadaki kurulumda `_internal/ai_hub` DURUR; pakette olmadığı için kimse
üzerine yazmaz → sınırda KALMAZSA güncelleme onu yedeğe taşımaz, korumalı modüllerin eski kopyası diskte yaşar. Mezar taşı en az iki yayın
boyunca kalır (2.4.x'ten doğrudan geçen kurulumlar için). Rust tatbikatı:
`launcher/core/tests/upgrade_drill.rs::KRITIK_C0_ileri_kok_Y2den_GERI_ALINAN_kurulumda_bayat_pemf_ai_TEMIZLENIR` (ve ileri kök yokken).
Eski ad pakette HİÇ bulunmaz (yalnız sınırda).
"""

from __future__ import annotations

import json
import zipfile

from pemf_testkit import kok
from pemf_testkit.shared.C0_app_roots_next_root_Y1 import _app_roots

KOK = kok()

from tools.build import package_contract as ps  # noqa: E402

YENI = "PEMF_Backend/_internal/" + ps.KORUMALI_PAKET
ESKI = "PEMF_Backend/_internal/" + ps.ESKI_KORUMALI_PAKET


def test_KRITIK_yeni_kok_ve_MEZAR_TASI_APP_ROOTS_ta():
    kokler = _app_roots()
    assert (ps.KORUMALI_PAKET, ps.ESKI_KORUMALI_PAKET) == ("pemf_ai", "ai_hub")
    assert kokler.count(YENI) == 1, "korumalı paket app sınırında değil — güncelleme AI modüllerini yenilemez"
    assert kokler.count(ESKI) == 1, "mezar taşı yok — sahadaki `_internal/ai_hub` güncellemeden sonra diskte KALIR"


def test_KRITIK_iki_kok_da_RUST_tatbikat_sinirinda_ve_tatbikat_testi_VAR():
    rs = (KOK / "launcher" / "core" / "tests" / "upgrade_drill.rs").read_text(encoding="utf-8")
    sinir = rs[rs.index("const APP_ROOTS: &[&str] = &[") : rs.index("];", rs.index("const APP_ROOTS: &[&str] = &["))]
    assert f'"{YENI}"' in sinir and f'"{ESKI}"' in sinir
    for ad in (
        "fn KRITIK_C0_ileri_kok_Y2den_GERI_ALINAN_kurulumda_bayat_pemf_ai_TEMIZLENIR",
        "fn C0_ileri_kok_YOKKEN_de_bayat_pemf_ai_KALMAZ",
    ):
        assert ad in rs, f"tatbikat testi yok: {ad}"


def test_KRITIK_paket_sinir_dosyasi_iki_koku_da_TASIR_eski_ad_PAKETTE_YOK(tmp_path):
    from pemf_testkit.shared import make_base_zip_single_truth as mbz

    dist = mbz._sahte_dist(tmp_path)
    r = mbz._calistir(dist, cikti=tmp_path / "out")
    assert r.returncode == 0, r.stdout[-1500:]
    with zipfile.ZipFile(tmp_path / "out" / "base-app.zip") as z:
        sinir = json.loads(z.read("PEMF_Backend/_app_roots.json"))
        adlar = z.namelist()
    assert YENI in sinir["roots"] and ESKI in sinir["roots"]
    assert [a for a in adlar if a.startswith(YENI + "/")], "aparat: korumalı paket app katmanında değil"
    assert not [a for a in adlar if a.startswith(ESKI + "/")], "eski ad pakette — yalnız sınırda (mezar taşı) olmalı"
    with zipfile.ZipFile(tmp_path / "out" / "base-deps.zip") as z:
        assert not [a for a in z.namelist() if a.startswith((YENI, ESKI))]
