# -*- coding: utf-8 -*-
"""Y782 — KISA ölçüm (yavaş bilgisayarda AI Pro sürüşü): süre kısalır, KONUM aynı kalır, kapılar gevşemez.

Kısaltma: petri tek kademe + tek küçük ECC, YOLO adayı yok · fantomda en son hangi yolla bulunduysa önce o, gövde kaba (tümör konumu
gövdeden gelmez) · kedide işaret aynı görüntüde iki kez aranmaz, segmentasyon modeli bir kez yüklenir (bu ikisi tam ölçümde de geçerli) ·
önizlemede yalnız gösterilen panel çizilir. Kareler GERÇEK kabin kareleri (petri 09-12, fantom FK0 03-12). Süre ölçümü: `DENETIM\\SURUM-244.md` DS4.
Test kendi sınırlarını taşır (mutasyon hedefinden OKUMAZ).
"""

from __future__ import annotations

import json
import shutil
import sys
import threading
from pathlib import Path
from types import SimpleNamespace

import cv2
import numpy as np
import pytest

from pemf_testkit import ka_fikstur_yardimci as fy
from pemf_testkit import kok
from pemf_testkit.ortak.kedi_organ_KABIN_yapilandirmasi_YUKLENEMEZSE_kalibrasyonsuz import (  # noqa: F401 — düzenek
    IMG,
    ongorucu,
)
from pemf_testkit.ortak.R242_TE6b_fazla_isik_plaka_kademesi import P_KARELER, _hat

FK0 = Path(__file__).resolve().parent / "kahin" / "fk0_2026_12_03"
#: Kuyu aralığı 19,3 mm; 1 mm = aralığın ~%5'i (sürüş hedefi değişmez). Tümörlerin en yakın arası 38 mm.
PETRI_LIMIT_MM = 1.0
PHANTOM_LIMIT_MM = 1.0


def _largest_shift(full: dict, short: dict) -> float:
    assert set(full) == set(short) and full, (sorted(full), sorted(short))
    return max(float(np.linalg.norm(np.asarray(full[k]) - np.asarray(short[k]))) for k in full)


# ── petri ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
def _wells(result) -> dict:
    return {w.well_id: w.centroid_cabin_mm for w in result.wells if w.centroid_cabin_mm is not None}


def _short(line, last_step=None, lost=0):
    from pemf_ai.inference_petri_dish.petri_cv_v2 import plate_grid

    line.kisa_olcum = True
    line.kademe_sirasi = plate_grid.kisa_kademe_sirasi(last_step, lost)
    return line


@pytest.mark.parametrize("name", [*fy.DOGRU[1:], *P_KARELER])
def test_short_plate_measurement_finds_the_same_wells(tmp_path, name):
    line = _hat(tmp_path)
    full, _ = line.process_image(fy.kare(name))
    assert full.success and len(_wells(full)) >= 18, (full.error, len(_wells(full)))  # kalanı kabin tablosunun dışında
    short, _ = _short(line, line.kabul_kademesi).process_image(fy.kare(name))
    assert short.success and short.plate["geometri"]["gecti"] is True, short.error
    assert _largest_shift(_wells(full), _wells(short)) <= PETRI_LIMIT_MM


def test_a_short_measurement_that_misses_finds_the_plate_with_the_next_step(tmp_path):
    """Işık değişti: ilk kademe kapıdan geçmez, sıradaki ölçüm bir sonraki kademeyle AYNI kuyuları bulur (tek ölçüm kaybı)."""
    line, frame = _hat(tmp_path), fy.kare(fy.YANLIS[2])
    full, _ = line.process_image(frame)
    first, _ = _short(line, None, 0).process_image(frame)
    second, _ = _short(line, None, 1).process_image(frame)
    assert full.success and not first.success and second.success, (full.error, first.error, second.error)
    assert _largest_shift(_wells(full), _wells(second)) <= PETRI_LIMIT_MM


@pytest.mark.parametrize("name", ["02_bos_P__b_odak_150", fy.KARANLIK, fy.YANLIS[1]])
def test_short_plate_measurement_does_not_accept_more(tmp_path, name):
    """Boş / karanlık kabin ve döndürülmüş ya da örtülü plaka: tam ölçümün reddettiğini kısa ölçüm de reddeder."""
    line = _hat(tmp_path)
    full, _ = line.process_image(fy.kare(name))
    short = [_short(line, None, lost).process_image(fy.kare(name))[0] for lost in (0, 1)]
    assert not full.success and not any(s.success for s in short), (full.error, [s.error for s in short])


def test_short_plate_measurement_builds_one_grid_and_skips_the_well_model(tmp_path, monkeypatch):
    from pemf_ai.inference_petri_dish.petri_cv_v2 import plate_grid

    grids, eccs = [], []
    real_grid, real_ecc = plate_grid.detect_plate_wells, plate_grid.cv2.findTransformECC

    def _ecc(template, target, warp, motion, criteria, *a):
        eccs.append((max(target.shape), criteria[1]))
        return real_ecc(template, target, warp, motion, criteria, *a)

    def _no_model(*_a, **_k):
        raise AssertionError("kısa ölçümde kuyu modeli koşmaz")

    monkeypatch.setattr(plate_grid, "detect_plate_wells", lambda *a, **k: grids.append(1) or real_grid(*a, **k))
    monkeypatch.setattr(plate_grid.cv2, "findTransformECC", _ecc)
    monkeypatch.setattr(plate_grid, "_yolo_candidates", _no_model)
    result, _ = _short(_hat(tmp_path)).process_image(fy.kare(fy.DOGRU[1]))
    assert result.success, result.error
    # tek varsayım hizalanır (düz başlangıçta iki adım: afin + perspektif); 500 px / 50 yineleme ölçülmüş süre — doğruluk dengesi
    assert len(grids) == 1 and 1 <= len(eccs) <= 2, (grids, eccs)
    assert all(size <= 501 and rounds == 50 for size, rounds in eccs), eccs


def test_short_measurement_tries_the_next_step_only_after_a_loss():
    from pemf_ai.inference_petri_dish.petri_cv_v2.plate_grid import kisa_kademe_sirasi

    assert [kisa_kademe_sirasi(2, n) for n in range(4)] == [(2,), (0,), (2,), (0,)]
    assert [kisa_kademe_sirasi(None, n) for n in range(3)] == [(0,), (1,), (0,)]


def test_blue_pixels_are_counted_the_same(tmp_path):
    """Mavi maske karede bir kez hesaplanır: kuyu başına sayı, maskeyi her kuyuda yeniden hesaplayan eski yolla aynı."""
    line = _hat(tmp_path)
    image = np.random.default_rng(4).integers(0, 256, (90, 120, 3), np.uint8)
    image[20:60, 30:90] = (200, 60, 30)
    mask = np.zeros(image.shape[:2], np.uint8)
    cv2.circle(mask, (60, 45), 25, 255, -1)
    blue = line._blue_mask(image)
    old_way = int(((blue > 0) & (mask > 0)).sum())
    assert 0 < old_way < int((mask > 0).sum())
    assert line._count_cancer_pixels(blue, mask) == old_way


# ── fantom ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
def _phantom_line(tmp_path):
    from pemf_ai.cv_ortak import sabit_duzlem as sd
    from pemf_ai.inference_em_fantom.phantom_cv_v3 import PhantomCvPipeline, load_cabin_config

    shutil.copytree(FK0 / "kabin_kalibrasyonu", tmp_path / "kabin_kalibrasyonu")
    setting = {"kalinlik_mm": 30.0, "tumor_derinligi_mm": 7.5, "boy_mm": [128.3, 73.4]}
    assert sd.fantom_ayari_yaz(tmp_path, setting) is not None
    camera = json.loads((FK0 / "kabin_kamerasi.json").read_text(encoding="utf-8"))
    line = PhantomCvPipeline(
        load_cabin_config(None), manual_fallback=False, duzlem=sd.yukle(tmp_path), kamera_indeksi=camera["indeks"]
    )
    line.kamera_kimligi = camera["kimlik"]
    return line


def _fk0(name):
    return cv2.imdecode(np.fromfile(str(FK0 / f"{name}.jpg"), np.uint8), cv2.IMREAD_COLOR)


def _tumors(result) -> dict:
    return {r.tumor_id: r.centroid_cabin_mm for r in result.tumor_regions if r.centroid_cabin_mm is not None}


@pytest.mark.parametrize("name", ["p1", "p2", "p2b", "sensor"])
def test_short_phantom_measurement_finds_the_same_tumors(tmp_path, monkeypatch, name):
    from pemf_ai.cv_ortak import pemf_kapisi
    from pemf_ai.inference_em_fantom.phantom_cv_v3 import ayar_gudumlu, pipeline

    line = _phantom_line(tmp_path)
    full, _ = line.process_image(_fk0(name))
    assert full.phantom_detection["detect_method"] == "kd_ayar_gudumlu" and len(_tumors(full)) == 3

    sizes = []
    real_cut = ayar_gudumlu.cv2.grabCut

    def _cut(img, mask, rect, bgd, fgd, rounds, mode):
        sizes.append((max(img.shape[:2]), rounds))
        return real_cut(img, mask, rect, bgd, fgd, rounds, mode)

    def _other_search(*_a, **_k):
        raise AssertionError("fantom ayarla bulunduysa ikinci arama koşmaz")

    monkeypatch.setattr(ayar_gudumlu.cv2, "grabCut", _cut)
    monkeypatch.setattr(pipeline, "detect_phantom_tumors", _other_search)
    line.kisa_olcum = line.ayar_gudumlu_once = True
    short, _ = line.process_image(_fk0(name))
    assert short.phantom_detection["detect_method"] == "kd_ayar_gudumlu"
    assert pemf_kapisi.degerlendir(short, model="fantom")["surulebilir"] is True
    assert _largest_shift(_tumors(full), _tumors(short)) <= PHANTOM_LIMIT_MM
    assert sizes and all(size <= 241 and rounds == 3 for size, rounds in sizes), sizes


@pytest.mark.parametrize("first", [True, False], ids=["same_way_first", "other_way_first"])
@pytest.mark.parametrize("name", ["bos", "karanlik"])
def test_short_phantom_measurement_finds_nothing_in_an_empty_cabin(tmp_path, name, first):
    line = _phantom_line(tmp_path)
    line.kisa_olcum, line.ayar_gudumlu_once = True, first
    result, _ = line.process_image(_fk0(name))
    assert not result.success and _tumors(result) == {}, result.error


def test_short_phantom_measurement_falls_back_to_the_other_search(tmp_path, monkeypatch):
    """Ayarlı arama bu karede bulamazsa ötekine düşülür; ayarlı arama aynı karede ikinci kez koşmaz."""
    from pemf_ai.inference_em_fantom.phantom_cv_v3 import pipeline

    line = _phantom_line(tmp_path)
    calls = []
    real = pipeline.detect_phantom_tumors
    monkeypatch.setattr(line, "_ayar_gudumlu", lambda *_a: calls.append("setting"))
    monkeypatch.setattr(pipeline, "detect_phantom_tumors", lambda *a: calls.append("other") or real(*a))
    line.kisa_olcum = line.ayar_gudumlu_once = True
    line.process_image(_fk0("p2"))
    assert calls == ["setting", "other"]
    calls.clear()
    line.kisa_olcum = False  # tam ölçümde sıra değişmedi
    line.process_image(_fk0("p2"))
    assert calls == ["other", "setting"]


# ── önizleme ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────
@pytest.mark.parametrize("model", ["petri", "fantom"])
def test_the_single_preview_panel_is_the_same_picture(tmp_path, model):
    if model == "petri":
        line, frame, panel = _hat(tmp_path), fy.kare(fy.DOGRU[0]), "04_classify"
    else:
        line, frame, panel = _phantom_line(tmp_path), _fk0("p2"), "04_tumors"
    result, ctx = line.process_image(frame)
    one = line.render_panels(ctx, result, only=panel)
    everything = line.render_panels(ctx, result)
    assert list(one) == [panel] and len(everything) == 7
    assert np.array_equal(one[panel], everything[panel])


# ── kedi ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
class _Model:
    made: list = []

    def __init__(self, path, task):
        self.path, self.runs = path, 0
        _Model.made.append(self)

    def predict(self, **kw):
        self.runs += 1
        return [(self, kw)]


@pytest.fixture()
def yolo(monkeypatch):
    from pemf_ai.inference_cat_organ.lib import runners

    monkeypatch.setattr(_Model, "made", [])
    monkeypatch.setitem(sys.modules, "ultralytics", SimpleNamespace(YOLO=_Model))
    monkeypatch.setattr(runners, "_YOLO_MODEL", {})
    monkeypatch.setattr(runners, "_YOLO_KILIT", threading.Lock())
    return runners


def test_the_segmentation_model_is_loaded_once_per_file_and_device(yolo):
    first, _ = yolo._yolo_predict(Path("a.onnx"), device="cpu", source="1")
    again, kw = yolo._yolo_predict(Path("a.onnx"), device="cpu", source="2")
    assert first is again and first.runs == 2 and kw["source"] == "2"
    assert yolo._yolo_predict(Path("a.onnx"), device="0")[0] is not first
    assert yolo._yolo_predict(Path("b.onnx"), device="cpu")[0] is not first
    assert len(_Model.made) == 3


def test_a_busy_segmentation_model_is_not_waited_for(yolo):
    shared, _ = yolo._yolo_predict(Path("a.onnx"), device="cpu")
    with yolo._YOLO_KILIT:
        own, _ = yolo._yolo_predict(Path("a.onnx"), device="cpu")
    assert own is not shared and shared.runs == 1
    assert yolo._yolo_predict(Path("a.onnx"), device="cpu")[0] is shared, "kendi kopyası paylaşılanın yerine geçmez"


def test_a_failing_segmentation_run_releases_the_shared_model(yolo, monkeypatch):
    def _broken(self, **_kw):
        raise ValueError("bozuk kare")

    with monkeypatch.context() as mp:
        mp.setattr(_Model, "predict", _broken)
        with pytest.raises(ValueError):
            yolo._yolo_predict(Path("a.onnx"), device="cpu")
    assert not yolo._YOLO_KILIT.locked()


@pytest.mark.parametrize("marker", [True, False], ids=["marker", "no_marker"])
def test_the_marker_is_searched_once_per_picture(ongorucu, monkeypatch, marker):  # noqa: F811
    from pemf_ai.inference_cat_organ.lib import pipeline as lp
    from pemf_ai.inference_cat_organ.lib import qr

    searches, solves = [], []
    real_search, real_solve = qr.detect_aruco_marker, lp._run_perspective_pipeline
    for module in (qr, lp):
        monkeypatch.setattr(module, "detect_aruco_marker", lambda *a, **k: searches.append(1) or real_search(*a, **k))
    monkeypatch.setattr(lp, "_run_perspective_pipeline", lambda **k: solves.append(1) or real_solve(**k))
    picture = IMG if marker else str(kok() / "backend/ai/src/pemf_ai/cat_landmark/results/00000005_020.jpg")
    organs = ongorucu("var").predict(picture, render=False)["organs"]
    assert organs and {o["calibrated"] for o in organs.values()} == {marker}
    assert (len(searches), len(solves)) == (1, 1 if marker else 0)
