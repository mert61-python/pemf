# Author: mertaygn, cglrgrkn
"""2.4.5 · YT-16 / Y850 — boşta kalan ağır modeller bellekten bırakılır (`ai/idle_models.py`, `api/ai_router.py`).

Kabin bilgisayarının belleği 8 GB; bütün analizler bir kez çalışınca sunucu ~8 GB ayırıyor, yalnız yara modelini bırakıyordu. Yara modelinin
kendi yolu `test_INCD20_…`de. 15 dk ve 60 sn TEST SABİTİDİR (üründen okunmaz). Modeller sahte; gerçek bellek ölçümü
`test_model_thread_returns_memory.py`de."""

import sys
import threading
import time
import types

import pytest
from pemf_backend.ai import idle_models
from pemf_backend.ai.idle_models import IdleModel
from pemf_backend.api import ai_router as air
from pemf_backend.api import api_server as api

IDLE_S = 15 * 60


class _Timer:
    made: list = []

    def __init__(self, seconds, target):
        self.seconds, self.target, self.started = seconds, target, False
        _Timer.made.append(self)

    def start(self):
        self.started = True


@pytest.fixture
def timers(monkeypatch):
    _Timer.made = []
    monkeypatch.setattr(idle_models, "threading", types.SimpleNamespace(Timer=_Timer, Lock=threading.Lock))
    return lambda: [t.seconds for t in _Timer.made]


@pytest.fixture
def models(monkeypatch, timers):
    """Temiz önbellek ve sayaçlar; bobin sürülmüyor."""
    monkeypatch.setattr(air, "_models", {})
    for idle in (*air._bosta_modeller.values(), air._patoloji_aciklama_bosta):
        monkeypatch.setattr(idle, "last", 0.0)
        monkeypatch.setattr(idle, "timer", None)
    monkeypatch.setattr(air, "_ai_loop_active", False)
    monkeypatch.setattr(air, "_ai_hazirlik_active", False)
    monkeypatch.setattr(api, "_active_session", {"is_active": False})
    monkeypatch.setitem(api._live_state, "coils", {i: {"id": i + 1, "running": False} for i in range(8)})
    return air._models


def _grow_old(idle):
    idle.last = time.monotonic() - IDLE_S - 1


HEAVY = ["histopath", "em_petri_cv", "cat_organ"]


@pytest.mark.parametrize("key", HEAVY)
def test_CRITICAL_heavy_model_is_released_after_its_last_use(models, timers, key):
    model = air._get_or_load_model(key, object)
    assert air._get_or_load_model(key, lambda: pytest.fail("yüklü model yeniden yüklendi")) is model
    assert timers() == [IDLE_S] and _Timer.made[0].started and _Timer.made[0].daemon
    idle = air._bosta_modeller[key]
    _grow_old(idle)
    idle.check()
    assert models == {} and timers() == [IDLE_S] and idle.timer is None
    assert air._get_or_load_model(key, lambda: "yeni") == "yeni"  # sıradaki analiz yeniden yükler


@pytest.mark.parametrize("key", ["thermal", "landmark", "retic", "cat_sound", "kidney_ct"])
def test_small_everyday_models_stay_loaded(models, timers, key):
    air._get_or_load_model(key, object)
    assert key in models and timers() == []


def test_model_used_in_the_meantime_waits_for_the_rest_of_its_time(models, timers):
    air._get_or_load_model("histopath", object)
    idle = air._bosta_modeller["histopath"]
    idle.last = time.monotonic() - 60
    idle.check()
    assert "histopath" in models and IDLE_S - 120 < timers()[-1] <= IDLE_S - 60
    assert len(timers()) == 2 and idle.timer is _Timer.made[-1]


@pytest.mark.parametrize("driving", ["session", "coil", "ai_pro", "ai_pro_prepares"])
def test_CRITICAL_nothing_is_released_while_a_coil_is_driven(models, timers, monkeypatch, driving):
    air._get_or_load_model("em_petri_cv", object)
    idle = air._bosta_modeller["em_petri_cv"]
    _grow_old(idle)
    with monkeypatch.context() as m:
        if driving == "session":
            m.setattr(api, "_active_session", {"is_active": True})
        elif driving == "coil":
            m.setitem(api._live_state, "coils", {0: {"id": 1, "running": True}})
        else:
            m.setattr(air, "_ai_loop_active" if driving == "ai_pro" else "_ai_hazirlik_active", True)
        idle.check()
        assert "em_petri_cv" in models and timers() == [IDLE_S, 60.0]
    idle.check()
    assert models == {}


def test_model_being_loaded_is_not_waited_for(models, timers):
    """Yükleyici süreç geneli kilidi tutar; zamanlayıcı beklemez, sonra yeniden dener."""
    air._get_or_load_model("histopath", object)
    idle, hold, held = air._bosta_modeller["histopath"], threading.Event(), threading.Event()

    def _loading():
        with air._model_lock:
            held.set()
            hold.wait(10)

    t = threading.Thread(target=_loading)
    t.start()
    try:
        assert held.wait(5)
        _grow_old(idle)
        t0 = time.monotonic()
        idle.check()
        assert time.monotonic() - t0 < 2 and "histopath" in models and timers() == [IDLE_S, 60.0]
    finally:
        hold.set()
        t.join(5)


def test_model_that_is_already_gone_arms_nothing(models, timers):
    idle = air._bosta_modeller["histopath"]
    idle.check()
    assert timers() == [] and air._onbellekten_birak("histopath") is False


def test_use_reported_during_the_release_keeps_one_timer(timers):
    """Olay döngüsü bırakma sürerken kullanım bildirebilir: kilidi beklemez, zamanlayıcı bir tanedir."""
    seen = []

    def _release():
        seen.append(idle.lock.locked())
        if not seen[-1]:
            idle.used()
        return False

    idle = IdleModel("m", 1, lambda: True, _release, lambda: False)
    idle.check()
    assert seen == [False] and timers() == [IDLE_S]


def test_cat_organ_release_also_drops_the_three_sessions_of_the_pipeline(models, monkeypatch):
    from pemf_ai.inference_cat_organ.lib import runners

    monkeypatch.setattr(runners, "_ORT_SESS", {"poz|cpu": object()})
    monkeypatch.setattr(runners, "_YOLO_MODEL", {"seg|cpu": object()})
    models["histopath"] = models["cat_organ"] = object()
    assert air._onbellekten_birak("histopath") is True and runners._ORT_SESS and runners._YOLO_MODEL
    assert air._onbellekten_birak("cat_organ") is True and not runners._ORT_SESS and not runners._YOLO_MODEL


# ── patoloji açıklaması (torch modeli, kendi iş parçacığında) ──
@pytest.fixture
def pathology(models, monkeypatch):
    from pemf_ai import model_thread
    from pemf_ai.inference_renal_histopath_kmc import inference_renal_histopath_kmc as irh

    monkeypatch.setattr(irh, "_XAI_PT_CACHE", {})
    monkeypatch.setattr(model_thread, "WAIT_S", 0.0)
    fake = types.SimpleNamespace(cuda=types.SimpleNamespace(is_available=lambda: False), empty=lambda n: None)
    monkeypatch.setitem(sys.modules, "torch", fake)
    return irh


def test_pathology_explanation_model_is_released(pathology, timers):
    idle = air._patoloji_aciklama_bosta
    idle.used()
    pathology._XAI_PT_CACHE["kmc"] = object()
    _grow_old(idle)
    with pathology._XAI_KILIT:  # açıklama sürüyor
        idle.check()
    assert "kmc" in pathology._XAI_PT_CACHE and timers() == [IDLE_S, 60.0]
    idle.check()
    assert pathology._XAI_PT_CACHE == {} and len(timers()) == 2
    idle.check()  # yokken
    assert len(timers()) == 2


@pytest.mark.parametrize("works", [True, False])
def test_asking_for_the_explanation_counts_as_use(pathology, timers, monkeypatch, works):
    import asyncio

    import numpy as np

    async def _image(*_a, **_k):
        return np.zeros((32, 32, 3), np.uint8)

    result = {"top_1_class": "grade0", "top_1_prob": 0.9, "top_k": [], "probabilities": {}}
    monkeypatch.setattr(air, "ai_service_enabled", lambda: False)
    monkeypatch.setattr(air, "_decode_image", _image)
    air._models["histopath"] = types.SimpleNamespace(predict=lambda *_a, **_k: result)
    answer = {"xai_image_base64": "a", "xai_disagreement_base64": "b"}
    monkeypatch.setattr(pathology, "xai_histopat_isi_haritasi", lambda _p: answer if works else 1 / 0)
    plain = asyncio.run(air.analyze_histopath(file=None, image_base64="x", explain=False))
    assert plain["status"] == "success" and air._patoloji_aciklama_bosta.last == 0.0
    r = asyncio.run(air.analyze_histopath(file=None, image_base64="x", explain=True))
    assert ("xai_error" in r) is not works and air._patoloji_aciklama_bosta.last > 0
    assert timers() == [IDLE_S, IDLE_S]  # sınıflandırıcı ve açıklama modeli ayrı sayılır


# ── bellek azsa beklenmez ──
@pytest.fixture
def memory(monkeypatch):
    """Boş bellek (GB): her bırakmada `gain` kadar artar."""
    state = types.SimpleNamespace(free=2.0, log=[])

    def _model(name, gain=1.0, loaded=True, busy=False, fail=False, size=3):
        def _release():
            state.log.append(name)
            state.free += gain
            return 1 / 0 if fail else True

        return IdleModel(name, size, lambda: loaded, _release, lambda: busy)

    monkeypatch.setattr(idle_models, "free_memory", lambda: None if state.free is None else state.free * 2**30)
    state.model = _model
    return state


def test_CRITICAL_low_memory_releases_the_others_until_there_is_room(memory, caplog):
    loading = memory.model("yüklenecek")
    others = [
        memory.model("arızalı", gain=0, fail=True),
        memory.model("yok", loaded=False),
        memory.model("süren", busy=True),
    ]
    others += [loading, memory.model("a"), memory.model("b"), memory.model("c")]
    idle_models.make_room(others, loading)
    assert memory.log == ["arızalı", "a", "b"]  # 3 GB'lık model + 1 GB pay: 2 + 1 + 1 yeter, üçüncüsü yüklü kalır
    assert "arızalı" in caplog.text


@pytest.mark.parametrize("free", [4.0, None])
def test_enough_or_unknown_memory_releases_nothing(memory, free):
    memory.free = free
    idle_models.make_room([memory.model("a")], memory.model("yüklenecek"))
    assert memory.log == []


@pytest.mark.parametrize(("free", "left"), [(3.5, {"cat_organ", "em_petri_cv"}), (1.2, {"em_petri_cv"})])
def test_CRITICAL_small_model_pushes_the_others_out_only_when_it_does_not_fit(models, timers, monkeypatch, free, left):
    """8 GB'lık kabin bilgisayarında boşta ~3,5 GB vardır: petri sığar, kedi organ atılmaz (iki analiz arasında gidip gelen her seferinde
    yüklemeyi beklerdi)."""
    monkeypatch.setattr(idle_models, "free_memory", lambda: int(free * 2**30))
    models["cat_organ"] = "yüklü"
    air._get_or_load_model("em_petri_cv", lambda: "petri")
    assert set(models) == left


class _ReleasedOnceSeen(dict):
    """«Var mı» sorusunun hemen ardından bırakılan model."""

    def __contains__(self, key):
        return self.pop(key, None) is not None


def test_CRITICAL_model_released_between_the_look_and_the_read_does_not_fail_the_analysis(models, timers, monkeypatch):
    monkeypatch.setattr(air, "_models", _ReleasedOnceSeen(histopath="eski"))
    assert air._get_or_load_model("histopath", lambda: "yeni") in ("eski", "yeni")


@pytest.mark.parametrize("cache", [dict, _ReleasedOnceSeen])
def test_CRITICAL_model_loaded_by_another_request_meanwhile_is_used(models, timers, monkeypatch, cache):
    """Yer açılırken aynı modeli başka istek yükledi: ikinci kopya yüklenmez."""
    found = cache()
    monkeypatch.setattr(air, "_models", found)
    monkeypatch.setattr(air, "_yer_ac", lambda _m: found.update(histopath="ötekinin"))
    assert air._get_or_load_model("histopath", lambda: pytest.fail("ikinci kopya")) == "ötekinin"


def test_free_memory_is_the_real_one(monkeypatch):
    import psutil  # yalnız testte: ürün paketine girmez

    free = idle_models.free_memory()
    if sys.platform == "win32":
        assert free == pytest.approx(psutil.virtual_memory().available, rel=0.25)
    monkeypatch.setattr(idle_models, "sys", types.SimpleNamespace(platform="linux"))
    assert idle_models.free_memory() is None


def test_each_heavy_model_makes_room_only_when_it_has_to_be_loaded(pathology, timers, monkeypatch):
    """Dört yükleme yolu: ortak yükleyici, patoloji açıklaması, yara analizi, yara ısıtması. Yüklü modelde yer açılmaz."""
    import asyncio

    import numpy as np
    from pemf_ai.inference_scratch_assay import inference_scratch_assay as wound

    rooms = []
    monkeypatch.setattr(air, "make_room", lambda models, loading: rooms.append((loading.name, len(list(models)))))

    async def _image(*_a, **_k):
        return np.zeros((32, 32, 3), np.uint8)

    result = {"top_1_class": "g", "top_1_prob": 0.9, "top_k": [], "probabilities": {}}
    monkeypatch.setattr(air, "ai_service_enabled", lambda: False)
    monkeypatch.setattr(air, "_decode_image", _image)
    monkeypatch.setattr(air._scratch_bosta, "used", lambda: None)
    monkeypatch.setattr(wound, "_PREDICTOR_CACHE", {})
    monkeypatch.setattr(wound, "scratch_analiz", lambda *_a, **_k: {"n_cells": 1})
    monkeypatch.setattr(wound, "isit", lambda: rooms.append("ısındı"))
    maps = {"xai_image_base64": "a", "xai_disagreement_base64": "b"}
    monkeypatch.setattr(pathology, "xai_histopat_isi_haritasi", lambda _p: maps)

    def _analyses():
        rooms.clear()
        air._get_or_load_model("histopath", lambda: types.SimpleNamespace(predict=lambda *_a, **_k: result))
        asyncio.run(air.analyze_histopath(file=None, image_base64="x", explain=True))
        asyncio.run(
            air.analyze_scratch(
                file=None, image_base64="x", scratch_yonu="dikey", pixel_mm=0.0016, explain=False, xai_method="hirescam"
            )
        )
        return list(rooms)

    assert _analyses() == [("histopath", 5), ("patoloji-aciklama", 5), ("scratch", 5)]
    pathology._XAI_PT_CACHE["kmc"] = wound._PREDICTOR_CACHE["cpn"] = object()
    assert _analyses() == []
    air._scratch_isit()
    assert rooms == [("scratch", 5), "ısındı"]


def test_asking_whether_a_model_is_loaded_does_not_import_its_package(monkeypatch):
    for name in ("inference_scratch_assay", "inference_renal_histopath_kmc"):
        monkeypatch.delitem(sys.modules, f"pemf_ai.{name}.{name}", raising=False)
        if parent := sys.modules.get(f"pemf_ai.{name}"):
            monkeypatch.delattr(parent, name, raising=False)
    assert air._scratch_yuklu() is False and air._patoloji_aciklama_yuklu() is False
    assert not [
        m for m in sys.modules if m.endswith(("assay.inference_scratch_assay", "kmc.inference_renal_histopath_kmc"))
    ]
