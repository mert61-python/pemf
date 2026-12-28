# -*- coding: utf-8 -*-
"""FK1 c (istem 58) — SAHİBİN TEZGÂH FANTOMU ürünün fantom hattında: gerçek FK0 kareleri (03-12, `backend/ai/tests/kahin/fk0_2026_12_03/`) +
o günün sabit düzlem kalibrasyonu.

BULGU (ölçüldü, FK0 kaydı 238 kare): fantom (krem silikon 128 × 73 × 30 mm, üst yüzde 3 düz mavi dolgu, siyah çekirdek YOK, aralar 38–58
mm) hocanın v2 / v1 hattına uymuyordu → P1 / P2 durağan karelerin HİÇBİRİNDE hedef yoktu (`fantom_boyu_farkli`: "fantom" 246 × 202 mm
ya da tek tümörün çevresi ~21 mm). DÜZELTME: sabit düzlem + fantom ayarıyla AYAR GÜDÜMLÜ tespit (`phantom_cv_v3/ayar_gudumlu.py`) ve
boy / en girilmezse tezgâh fantomunun ölçüsü (`sabit_duzlem.VARSAYILAN_FANTOM_BOY_MM`).
KAPI: P1 / P2 / sensör yanında → 3 tümör, sürülebilir, konum FK0 kamera ölçümüne ≤ 5 mm · boş kabin ve karanlık → 0 hedef (KARŞIT) ·
hocanın yapılı v2 sonucu (siyah çekirdekli fantom) ve kalibrasyonsuz kip DEĞİŞMEZ (mevcut kâhin testleri).
Test kendi sayılarını taşır (mutasyon hedefinden OKUMAZ).
"""

from __future__ import annotations

import json
import shutil
from pathlib import Path

import numpy as np
import pytest

FK0 = Path(__file__).resolve().parent / "kahin" / "fk0_2026_12_03"
GERCEK_BOY = [128.3, 73.4]
#: FK0 kamera ölçümü (P1 / P2 30 kare ortancası, kabin mm: +X sol, +Z arka) — `DENETIM\odak\kesif_2026-12-03\fantom\fantom_olcu.json`.
TUMORLER = {
    "p1": [(149.9, 60.8), (89.1, 58.1), (121.3, 34.8)],
    "p2": [(28.5, 2.3), (-29.8, 1.1), (0.3, -23.5)],
    # P2 kare 21: siluet kubbe yan duvarıyla geniş — BGR GrabCut'ta kısa kenar 90 mm (boy engeli), Lab renk ağırlığıyla ayarda (ölçüldü)
    "p2b": [(28.5, 2.3), (-29.8, 1.1), (0.3, -23.5)],
    "sensor": [(28.5, 2.3), (-29.8, 1.1), (0.3, -23.5)],
}
KONUM_TOLERANSI_MM = 5.0


def _kare(ad):
    import cv2

    img = cv2.imdecode(np.fromfile(str(FK0 / f"{ad}.jpg"), dtype=np.uint8), cv2.IMREAD_COLOR)
    assert img is not None, ad
    return img


def _kok(tmp_path, fantom):
    from pemf_ai.cv_ortak import sabit_duzlem as sd

    shutil.copytree(FK0 / "kabin_kalibrasyonu", tmp_path / "kabin_kalibrasyonu")
    if fantom is not None:
        assert sd.fantom_ayari_yaz(tmp_path, fantom) is not None
    duz = sd.yukle(tmp_path)
    assert duz[0] is not None and not duz[1], duz[1]
    return duz


def _hat(duz):
    from pemf_ai.inference_em_fantom.phantom_cv_v3 import PhantomCvPipeline, load_cabin_config

    kam = json.loads((FK0 / "kabin_kamerasi.json").read_text(encoding="utf-8"))
    pl = PhantomCvPipeline(load_cabin_config(None), manual_fallback=False, duzlem=duz, kamera_indeksi=kam["indeks"])
    pl.kamera_kimligi = kam["kimlik"]
    return pl


def _hedefler(res):
    return [r.centroid_cabin_mm for r in (res.tumor_regions or []) if r.centroid_cabin_mm is not None]


@pytest.mark.parametrize("ad", ["p1", "p2", "p2b", "sensor"])
@pytest.mark.parametrize("boy", [GERCEK_BOY, None], ids=["boy_girildi", "boy_GIRILMEDI"])
def test_KRITIK_FK1_tezgah_fantomu_UC_tumor_SURULEBILIR_konum_FK0_olcumune_5mm(tmp_path, ad, boy):
    from pemf_ai.cv_ortak import pemf_kapisi

    ayar = {"kalinlik_mm": 30.0, "tumor_derinligi_mm": 7.5}
    if boy is not None:
        ayar["boy_mm"] = list(boy)
    res, _ = _hat(_kok(tmp_path, ayar)).process_image(_kare(ad))
    assert res.success, res.error
    assert res.phantom_detection["detect_method"] == "kd_ayar_gudumlu", res.phantom_detection
    kapi = pemf_kapisi.degerlendir(res, model="fantom")
    assert kapi["surulebilir"] is True, kapi["nedenler"]
    P = _hedefler(res)
    assert len(P) == 3, P
    for x, z in TUMORLER[ad]:
        d = min(float(np.hypot(p[0] - x, p[2] - z)) for p in P)
        assert d <= KONUM_TOLERANSI_MM, (ad, x, z, d, P)
    # hedef yüksekliği = üst yüz (taban + 30) − derinlik 7,5 → tabandan 22,5 mm
    from pemf_ai.cv_ortak import sabit_duzlem as sd

    taban = sd.DuzlemHaritasi(sd.yukle(tmp_path)[0]).taban_y_mm
    assert all(abs(float(p[1]) - (taban + 22.5)) < 0.5 for p in P), (taban, P)


@pytest.mark.parametrize("ad", ["bos", "karanlik"])
def test_KARSIT_FK1_bos_kabin_ve_KARANLIK_SIFIR_hedef(tmp_path, ad):
    from pemf_ai.cv_ortak import pemf_kapisi

    res, _ = _hat(_kok(tmp_path, {"kalinlik_mm": 30.0, "tumor_derinligi_mm": 7.5})).process_image(_kare(ad))
    assert res.success is False and _hedefler(res) == [], (res.error, _hedefler(res))
    if res.error and not res.error.startswith(("tumor_cluster_not_found", "phantom_not_detected")):
        assert pemf_kapisi.degerlendir(res, model="fantom", kosulsuz=True)["surulebilir"] is False


def test_KARSIT_FK1_fantom_AYARI_YOKSA_ayar_gudumlu_CALISMAZ_engel_ayni(tmp_path):
    """Kalınlık girilmemiş → ayar güdümlü tespit yok (hocanın yolu) ve 3c `fantom_ayari_yok` engeli AYNEN."""
    res, _ = _hat(_kok(tmp_path, None)).process_image(_kare("p2"))
    assert (res.phantom_detection or {}).get("detect_method") != "kd_ayar_gudumlu"
    assert _hedefler(res) == []
