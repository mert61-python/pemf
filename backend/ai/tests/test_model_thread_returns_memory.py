# Author: mertaygn, cglrgrkn
"""2.4.5 · YT-16 — ağır torch modeli kendi iş parçacığında yüklenir, koşar ve bırakılır; bellek ancak böyle işletim sistemine döner
(`pemf_ai/model_thread.py`). Son test gerçek torch ayırıcısıyla ölçer; ötekiler sahte modelle."""

import contextvars
import subprocess
import sys
import threading
import time
import types
import weakref

import pytest
from pemf_ai import model_thread
from pemf_ai.model_thread import ModelThread

from pemf_testkit import kok


class _Model:
    """Gerçek model gibi başvuru döngüsü taşır: yalnız sayaçla silinmez."""

    def __init__(self):
        self.self = self


@pytest.fixture
def torch(monkeypatch):
    calls = []
    fake = types.SimpleNamespace(
        cuda=types.SimpleNamespace(is_available=lambda: False),
        empty=lambda size: calls.append((threading.current_thread().name, size)),
    )
    monkeypatch.setitem(sys.modules, "torch", fake)
    monkeypatch.setattr(model_thread, "WAIT_S", 0.0)
    return calls


def test_every_job_runs_in_the_same_thread_with_the_callers_context():
    language = contextvars.ContextVar("language", default="tr")
    language.set("en")
    t = ModelThread("model")
    seen = [t.run(lambda: (threading.get_ident(), threading.current_thread().daemon, language.get())) for _ in range(3)]
    assert len(set(seen)) == 1 and seen[0][0] != threading.get_ident() and seen[0][1:] == (True, "en")


def test_first_jobs_that_arrive_together_open_one_thread(monkeypatch):
    def _slow(**kw):
        time.sleep(0.05)
        return threading.Thread(**kw)

    monkeypatch.setattr(model_thread, "threading", types.SimpleNamespace(**{**vars(threading), "Thread": _slow}))
    t, gate, seen = ModelThread("model"), threading.Barrier(6), []

    def ask():
        gate.wait(5)
        seen.append(t.run(threading.get_ident))

    callers = [threading.Thread(target=ask) for _ in range(6)]
    [c.start() for c in callers]
    [c.join(5) for c in callers]
    assert len(seen) == 6 and len(set(seen)) == 1


def test_error_reaches_the_caller_and_the_thread_lives_on():
    t = ModelThread("model")
    with pytest.raises(ZeroDivisionError):
        t.run(lambda: 1 / 0)
    assert t.run(lambda a, b=0: a + b, 2, b=3) == 5


def test_job_that_starts_another_job_does_not_wait_for_itself():
    t, seen = ModelThread("model"), []
    caller = threading.Thread(target=lambda: seen.append(t.run(lambda: t.run(lambda: 7))), daemon=True)
    caller.start()
    caller.join(5)
    assert seen == [7], "iş kendi bitişini bekliyor"


def test_waiting_thread_keeps_nothing_of_the_last_job():
    t, model = ModelThread("model"), _Model()
    model.self = None
    gone = weakref.ref(model)
    assert t.run(lambda m: m is not None, model)
    assert t.run(lambda: True)  # iş parçacığı önceki işi bitirdi, sıradakini bekliyor
    del model
    assert gone() is None


def test_release_drops_the_model_in_its_own_thread_and_gives_the_memory_back(torch, monkeypatch):
    t, lock = ModelThread("model"), threading.Lock()
    where = []
    collect = model_thread.loading_gc.collect
    monkeypatch.setattr(
        model_thread.loading_gc, "collect", lambda: where.append(threading.current_thread().name) or collect()
    )
    cache = {"m": _Model()}
    gone = weakref.ref(cache["m"])
    assert t.release(cache, "m", lock) is True
    assert cache == {} and gone() is None and where == ["model"] and not lock.locked()
    assert torch == [("model", 20_000_000)] * 4


def test_release_does_nothing_while_the_model_is_busy_or_missing(torch):
    t, lock, cache = ModelThread("model"), threading.Lock(), {}
    assert t.release(cache, "m", lock) is False and not lock.locked()
    cache["m"] = _Model()
    with lock:
        assert t.release(cache, "m", lock) is False
    assert "m" in cache and torch == []


def test_release_without_torch_does_not_import_it(monkeypatch):
    monkeypatch.delitem(sys.modules, "torch", raising=False)
    assert ModelThread("model").release({"m": _Model()}, "m", threading.Lock()) is True
    assert "torch" not in sys.modules


def test_new_analysis_stops_the_waiting_rounds(monkeypatch):
    order = []
    monkeypatch.setattr(model_thread.time, "sleep", lambda s: order.append(s))
    fake = types.SimpleNamespace(empty=order.append)
    model_thread.return_memory(fake, stop=lambda: len(order) >= 3)
    assert order == [1.0, 20_000_000, 1.0]


def test_wound_model_is_loaded_warmed_and_run_in_its_own_thread(monkeypatch, tmp_path):
    """Yükleme ya da analiz istek iş parçacığında koşarsa bırakma belleği geri verdiremez."""
    import cv2
    import numpy as np
    from pemf_ai.inference_scratch_assay import inference_scratch_assay as wound

    where = []

    class _Predictor:
        device = "cpu"

        def __init__(self):
            where.append(("yükle", threading.current_thread().name, wound._KILIT.locked()))

        def predict(self, *_a, **_k):
            where.append(("koş", threading.current_thread().name, wound._KILIT.locked()))
            zeros = ("coverage_ratio", "cell_area_mean", "cell_area_median", "score_mean", "score_min")
            return {"n_cells": 0, "image_shape": [64, 64], **dict.fromkeys(zeros, 0)}

    monkeypatch.setattr(wound, "_PREDICTOR_CACHE", {})
    monkeypatch.setattr(wound, "CellSegmentationPredictor", _Predictor)
    picture = tmp_path / "a.png"
    cv2.imwrite(str(picture), np.zeros((64, 64, 3), np.uint8))
    assert wound.scratch_analiz(str(picture))["n_cells"] == 0
    wound._PREDICTOR_CACHE.clear()
    assert wound.isit() == "cpu" and wound.scratch_analiz(str(picture))["device"] == "cpu"
    own = "yara-modeli"
    assert where == [("yükle", own, True), ("koş", own, True), ("yükle", own, True), ("koş", own, True)]
    assert not wound._KILIT.locked()


_REAL = """
import sys, threading
sys.path.insert(0, sys.argv[1])
import psutil, torch
from pemf_ai.model_thread import ModelThread
private = lambda: psutil.Process().memory_info().private / 2**20
cache, lock, model = {}, threading.Lock(), ModelThread("model")
def load(): cache["m"] = [torch.ones(300_000) for _ in range(400)]
model.run(load)
full = private()
assert model.release(cache, "m", lock)
print(round(full - private()))
"""


@pytest.mark.skipif(sys.platform != "win32", reason="torch'un bu ayırıcısı yalnız Windows paketinde")
def test_CRITICAL_real_allocator_gives_the_memory_back():
    """400 × 1,2 MB ağırlık (458 MB). Başka iş parçacığında bırakılınca geri dönen ~0'dı."""
    r = subprocess.run(
        [sys.executable, "-c", _REAL, str(kok() / "backend/ai/src")],
        capture_output=True,
        text=True,
        timeout=120,
        encoding="utf-8",
        errors="replace",
    )
    assert r.returncode == 0, r.stderr[-800:]
    assert int(r.stdout) > 350, f"458 MB ağırlıktan yalnız {r.stdout.strip()} MB geri döndü"
