# -*- coding: utf-8 -*-
"""CY2 (istem 70; koordinatör 01-12) — GERÇEK model ağırlığı yükleyen test dosyaları paralel süitte TEK işçide koşar.

ÖLÇÜLDÜ (GitHub run 46524565199 ↔ 46489450173, aynı kod tabanı ailesi, `-n 2 --dist loadgroup`, koşucu 16 GB): iki işçi gerçek-model
testlerini AYNI ANDA koşunca (gw0 CPN XAI, gw1 termal / Scratch) `test_xai_cell_score_target_cam_AI1_X5.py` 41 sn → 971 sn,
`test_scratch_real_model.py` 56 sn → 600 sn zaman sınırı (CY1 Y345-2), `test_ckd_xai_ESZAMANLI…` 32 → 71 sn; asılan iş parçacığının
tanısı: çalışma kümesi 0,38 GiB'a kırpılmış, özel bellek 9,54 GiB (sayfalama). Aynı turda E2_4_1 olay döngüsünde 1,06 sn duraklama.
Önlem (testin içeriği / eşiği / süresi AYNI): zamanlayıcı bu dosyaları TEK birim sayar (`tools/testkit/src/pemf_testkit/xdist_group.py` `GERCEK_MODEL_DOSYALARI`)
→ ağırlıkları yalnız bir işçi yükler. Düğüm kimliği DEĞİŞMEZ (işaret / `@grup` soneki YOK — OA24 / C2_3_5 kapıları).
Tamlık: `golden.artifact` geçitli (gerçek ağırlık ister) her test dosyası + Scratch gerçek-model dosyası listede olmalı.
"""

from __future__ import annotations

import re
from pathlib import Path

from pemf_testkit import kok, suit_testleri, xdist_group

KOK = kok()
_GOLDEN = re.compile(r"golden\.eser|from golden import")


def _golden_gecitli() -> set[str]:
    return {
        p.relative_to(KOK).as_posix()
        for p in suit_testleri()
        if p.name != Path(__file__).name and _GOLDEN.search(p.read_text(encoding="utf-8", errors="replace"))
    }


def test_KRITIK_gercek_model_dosyalari_TEK_zamanlama_birimi_kimlik_SONEKSIZ():
    liste = getattr(xdist_group, "GERCEK_MODEL_DOSYALARI", frozenset())
    assert (
        "backend/ai/tests/test_scratch_real_model.py" in liste
        and "backend/ai/tests/test_xai_cell_score_target_cam_AI1_X5.py" in liste
    ), (
        "gerçek-model dosyaları zamanlayıcıda tek birim DEĞİL — iki işçi ağırlıkları aynı anda yükler (16 GB koşucuda sayfalama)"
    )
    birimler = {xdist_group.kapsam(f"{d}::test_x") for d in liste}
    assert birimler == {xdist_group.GERCEK_MODEL}, birimler
    assert (
        xdist_group.kapsam("backend/ai/tests/test_scratch_real_model.py::test_KRITIK_gercek_model_24h_daha_kapali")
        == "gercek_model"
    )
    assert xdist_group.kapsam("tests/test_baska.py::test_y") == "tests/test_baska.py", (
        "listede olmayan dosya kendi birimi kalmalı"
    )
    assert xdist_group.kapsam("tests/test_b.py::test_2@seri") == "seri", "seri grubu bozuldu"


def test_KRITIK_golden_GECITLI_her_dosya_listede_ve_listedeki_her_dosya_VAR():
    liste = set(getattr(xdist_group, "GERCEK_MODEL_DOSYALARI", frozenset()))
    eksik = sorted(_golden_gecitli() - liste)
    assert not eksik, f"gerçek ağırlık isteyen (golden.artifact) dosya gerçek-model biriminde değil: {eksik}"
    yok = sorted(d for d in liste if not (KOK / d).is_file())
    assert not yok, f"listede olmayan dosya adı (taşınmış / silinmiş): {yok}"
