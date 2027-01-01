# -*- coding: utf-8 -*-
"""Yara modeli yüklenirken Python'un çöp toplaması sunucuyu (ACİL DURDUR yanıtı dahil) duraklatmaz; model bırakılınca bellek yine boşalır.

Ölçü (28-12): yüklemede 6 tam toplama, en uzunu 193 ms; ACİL DURDUR yanıtının en uzunu 195–248 → 109–145 ms."""

from __future__ import annotations

import gc
import weakref

import pytest
from pemf_ai import loading_gc
from pemf_ai.inference_scratch_assay import inference_scratch_assay as m


@pytest.fixture(autouse=True)
def _restore_gc():
    gc.unfreeze()  # aynı süreçte önce koşan bir test gerçek modeli yüklemiş olabilir
    yield
    gc.enable()
    gc.unfreeze()


class _Cycle:
    """Yalnız döngüsel toplamayla silinen nesne (gerçek model de böyle: `birak()` notu)."""

    def __init__(self):
        self.me = self


def _many_objects():
    """Tam toplamayı tetikleyecek kadar yaşayan nesne (kapalı değilken 2. kuşak toplaması koşar)."""
    return [[i] for i in range(400_000)]


def _full_collections(action) -> int:
    seen = []

    def note(phase, info):
        if phase == "start" and info["generation"] == 2:
            seen.append(1)

    gc.freeze()  # tam toplama "yeni nesne > yaşayanların dörtte biri" iken koşar: süitin o ana dek biriktirdiği yığın eşiği yükseltmesin
    gc.collect()
    gc.callbacks.append(note)
    try:
        action()
    finally:
        gc.callbacks.remove(note)
    return len(seen)


@pytest.mark.parametrize("path", ["isit", "scratch_analiz"])
def test_loading_the_wound_model_runs_no_full_collection(monkeypatch, path, tmp_path):
    kept = []

    class _Model:
        device = "cpu"

        def __init__(self):
            kept.append(_many_objects())

        def predict(self, *a, **k):
            raise RuntimeError("yükleme bitti")

    monkeypatch.setattr(m, "CellSegmentationPredictor", _Model)
    monkeypatch.setattr(m, "_PREDICTOR_CACHE", {})
    assert _full_collections(lambda: kept.append(_many_objects())) > 0, "düzenek toplamayı tetiklemiyor"

    frozen_before = []

    def load():
        frozen_before.append(gc.get_freeze_count())
        if path == "isit":
            assert m.isit() == "cpu"
            return
        import cv2
        import numpy as np

        image = tmp_path / "a.png"
        cv2.imwrite(str(image), np.full((64, 80, 3), 120, np.uint8))
        with pytest.raises(RuntimeError, match="yükleme bitti"):
            m.scratch_analiz(str(image))

    assert _full_collections(load) == 0
    assert gc.isenabled(), "toplama açık bırakılmadı"
    assert gc.get_freeze_count() - frozen_before[0] >= 390_000, (
        "yüklenen nesneler taranmaya devam ediyor (ilk toplama hepsini tarar)"
    )


def test_a_failed_load_restores_collection(monkeypatch):
    def broken():
        raise RuntimeError("dosya bozuk")

    monkeypatch.setattr(m, "CellSegmentationPredictor", broken)
    monkeypatch.setattr(m, "_PREDICTOR_CACHE", {})
    assert m.isit() is None
    assert gc.isenabled() and gc.get_freeze_count() == 0


def test_a_disabled_collector_stays_disabled():
    gc.disable()
    with loading_gc.quiet():
        assert not gc.isenabled()
    assert not gc.isenabled()


def test_releasing_the_model_frees_it_although_it_was_frozen(monkeypatch):
    with loading_gc.quiet():
        model = _Cycle()
    gone = weakref.ref(model)
    monkeypatch.setattr(m, "_PREDICTOR_CACHE", {"cpn": model})
    monkeypatch.setattr("pemf_ai.model_thread.return_memory", lambda *_a: None)
    del model
    gc.collect()
    assert gone() is not None
    assert m.birak() is True
    assert gone() is None, "dondurulan model bellekten çıkmadı"


@pytest.mark.parametrize("job", ["_kilit_direncli_sil", "_kilit_direncli_tasi", "_tasi_yeniden_dene"])
def test_the_database_still_gets_past_a_handle_forgotten_during_loading(monkeypatch, tmp_path, job):
    """Dosyayı kilitleyen yetim bağlantı model yüklenirken dondurulmuş olsa da silme / taşıma ikinci denemede geçer."""
    from pemf_backend.database import sqlcipher_util as su

    source, target = tmp_path / "a.db", tmp_path / "b.db"
    source.write_bytes(b"x")
    with loading_gc.quiet():
        handle = _Cycle()
    gone = weakref.ref(handle)
    del handle
    tries = []

    def locked(real):
        def run(*a, **k):
            tries.append(1)
            if gone() is not None:
                raise PermissionError(13, "dosya kullanımda")
            return real(*a, **k)

        return run

    monkeypatch.setattr(su.os, "remove", locked(su.os.remove))
    monkeypatch.setattr(su.shutil, "move", locked(su.shutil.move))
    monkeypatch.setattr("time.sleep", lambda s: None)
    getattr(su, job)(str(source), *([] if job.endswith("sil") else [str(target)]))
    assert len(tries) == 2 and not source.exists() and target.exists() is not job.endswith("sil")
