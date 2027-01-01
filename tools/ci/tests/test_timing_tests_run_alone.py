# -*- coding: utf-8 -*-
"""DS-20 (R4-E.1): gerçek saatle ölçen test (`xdist_group("tek_basina")`) paralel süitte öteki bütün işçiler bitince tek başına koşar.
DS-19 (INC-M-3 (6)): gerçek model dosyası bitince süreç boyu model önbellekleri boşalır."""

from __future__ import annotations

import gc
import os
import subprocess
import sys
from types import SimpleNamespace
from unittest.mock import Mock

import pytest

from pemf_testkit import TESTKIT_YOLU, kok, model_memory, xdist_group
from pemf_testkit import cross as capraz

CONFTEST = """\
import sys
import pytest
sys.path.insert(0, {testkit!r})
from pemf_testkit import xdist_group


@pytest.hookimpl(optionalhook=True, tryfirst=True)
def pytest_xdist_make_scheduler(config, log):
    return xdist_group.zamanlayici(config, log)
"""

BUSY = """\
import os, time, pytest
{mark}

@pytest.mark.parametrize("i", range({count}))
def test_it(i):
    start = time.time()
    time.sleep({seconds})
    with open(os.path.join(os.environ["ALONE_LOG"], f"{name}_{{i}}.txt"), "w") as f:
        f.write(f"{{start}} {{time.time()}}")
"""
MARK = 'pytestmark = pytest.mark.xdist_group("tek_basina")'


def _run(tmp_path, files, workers=3) -> dict[str, tuple[float, float]]:
    capraz.paket_yoksa_atla("xdist", sebep="pytest-xdist (tools/python/pins/requirements-test.txt) — paralel süit")
    d, log = tmp_path / "suite", tmp_path / "log"
    d.mkdir()
    log.mkdir()
    (d / "pytest.ini").write_text("[pytest]\n", encoding="utf-8")
    (d / "conftest.py").write_text(CONFTEST.format(testkit=str(TESTKIT_YOLU)), encoding="utf-8")
    for name, count, seconds in files:
        mark = MARK if name.startswith("alone") else ""
        code = BUSY.format(mark=mark, count=count, seconds=seconds, name=name)
        (d / f"test_{name}.py").write_text(code, encoding="utf-8")
    env = {k: v for k, v in os.environ.items() if not k.startswith("PYTEST_")}
    env.update(ALONE_LOG=str(log), PYTHONDONTWRITEBYTECODE="1")
    r = subprocess.run(
        [sys.executable, "-m", "pytest", "-n", str(workers), "--dist", "loadgroup", "-p", "no:cacheprovider", "-q"],
        cwd=d, env=env, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=240,
    )  # fmt: skip
    total = sum(count for _name, count, _s in files)
    assert r.returncode == 0 and f"{total} passed" in r.stdout, f"rc={r.returncode}\n{(r.stdout + r.stderr)[-2500:]}"
    return {p.stem: tuple(float(x) for x in p.read_text(encoding="utf-8").split()) for p in log.glob("*.txt")}


@pytest.mark.parametrize(
    "files, workers",
    [
        # süre ölçen dosya ADIYLA ilk sırada, ötekiler farklı uzunlukta (bir işçi erken biter ve bekler)
        ([("alone", 2, 0.2), ("b", 3, 0.5), ("c", 6, 0.05), ("d", 1, 1.0), ("e", 4, 0.1)], 3),
        # işçi sayısı ≥ birim sayısı: ilk dağıtımda da verilmez
        ([("alone", 1, 0.2), ("b", 2, 0.6)], 3),
        ([("alone", 2, 0.1)], 2),
    ],
    ids=["busy", "few-units", "only-alone"],
)
def test_a_timing_test_starts_after_every_other_worker_is_done(tmp_path, files, workers):
    spans = _run(tmp_path, files, workers)
    others = [end for name, (_start, end) in spans.items() if not name.startswith("alone")]
    alone = [start for name, (start, _end) in spans.items() if name.startswith("alone")]
    assert alone and min(alone) >= max(others, default=0), spans


def test_work_of_a_crashed_worker_is_not_run_next_to_the_timing_test():
    """Çöken işçinin işi kuyruğun sonuna geri eklenir; sıra yine süre ölçende değil onda."""
    capraz.paket_yoksa_atla("xdist", sebep="pytest-xdist (tools/python/pins/requirements-test.txt) — paralel süit")
    config = SimpleNamespace(getvalue=lambda name: "loadgroup" if name == "dist" else ["popen"], option=SimpleNamespace(tx=["popen"], maxprocesses=None, numprocesses=1))  # fmt: skip
    s = xdist_group.zamanlayici(config, None)
    sent = []
    node = Mock(shutting_down=False, send_runtest_some=sent.append)
    s.assigned_work[node] = {}
    s.registered_collections[node] = ["t.py::a@tek_basina", "u.py::b"]
    s.workqueue["tek_basina"] = {"t.py::a@tek_basina": False}
    s.workqueue["u.py"] = {"u.py::b": False}
    s._assign_work_unit(node)
    assert sent == [[1]] and list(s.workqueue) == ["tek_basina"]


def test_the_emergency_stop_timing_file_runs_alone():
    path = "backend/server/tests/test_R4B4_TE10_AI_Pro_preview_no_estop_wait.py"
    assert f'pytestmark = pytest.mark.xdist_group("{xdist_group.TEK_BASINA}")' in (kok() / path).read_text(
        encoding="utf-8"
    )


# ---------------------------------------------------------------- model belleği


@pytest.fixture
def caches(monkeypatch):
    big = {"model": bytearray(1000)}
    modules = {
        "pemf_ai.sahte_modul": SimpleNamespace(_XAI_PT_CACHE=dict(big), _PREDICTOR_CACHE={}, _other=dict(big)),
        "pemf_ai_service.predictors": SimpleNamespace(_cache=dict(big)),
        "pemf_backend.api.ai_router": SimpleNamespace(_models=dict(big)),
        "baska_paket.pemf_ai": SimpleNamespace(_cache=dict(big), _models=dict(big)),
    }
    for name in list(sys.modules):
        if name.split(".", 1)[0] in ("pemf_ai", "pemf_ai_service"):
            monkeypatch.delitem(sys.modules, name)
    for name, module in modules.items():
        monkeypatch.setitem(sys.modules, name, module)
    return modules


def test_leaving_a_model_file_empties_only_the_model_caches(caches, monkeypatch):
    calls = []
    monkeypatch.setattr(gc, "unfreeze", lambda: calls.append("unfreeze"))
    monkeypatch.setattr(gc, "collect", lambda *a: calls.append("collect"))
    heavy, other = "backend/ai/tests/test_scratch_real_model.py", "backend/ai/tests/test_renal_xai.py"
    assert model_memory.release_after(heavy, heavy) == []  # aynı dosyanın testleri modeli paylaşır
    assert model_memory.release_after("backend/ai/tests/test_x.py", None) == []  # model dosyası değil
    assert calls == [] and caches["pemf_ai_service.predictors"]._cache
    assert model_memory.release_after(heavy, other) == [
        "pemf_ai.sahte_modul._XAI_PT_CACHE",
        "pemf_ai_service.predictors._cache",
        "pemf_backend.api.ai_router._models",
    ]
    assert calls == ["unfreeze", "collect"]
    assert caches["pemf_ai.sahte_modul"]._other and caches["baska_paket.pemf_ai"]._cache, "ilgisiz sözlük boşaltıldı"
    assert model_memory.release_after(other, None) == [] and len(calls) == 2, "boşken yeniden toplama yapıldı"


def test_every_model_cache_in_the_product_is_known():
    """Yeni bir model modülü önbelleğine başka ad verirse işçi belleği yeniden büyür."""
    import re

    pattern = re.compile(r"^(_\w*(?:PT_CACHE|PREDICTOR_CACHE)|_cache|_models)\b[^=\n]*= \{\}", re.M)
    src = kok() / "backend" / "ai" / "src"
    files = [p for p in src.rglob("*.py")] + [kok() / "backend/server/src/pemf_backend/api/ai_router.py"]
    names = {m.group(1) for p in files for m in pattern.finditer(p.read_text(encoding="utf-8"))}
    assert names == set(model_memory.CACHE_NAMES)


def test_the_suite_calls_it_between_files(monkeypatch, request):
    seen = []
    monkeypatch.setattr(model_memory, "release_after", lambda *a: seen.append(a))
    plugin = sys.modules["pemf_testkit.plugin"]
    item = SimpleNamespace(nodeid="backend\\ai\\tests\\test_a.py::test_x[1::2]")
    plugin.pytest_runtest_teardown(item, SimpleNamespace(nodeid="b.py::t"))
    plugin.pytest_runtest_teardown(item, None)
    assert seen == [("backend/ai/tests/test_a.py", "b.py"), ("backend/ai/tests/test_a.py", None)]
    assert plugin.pytest_runtest_teardown.pytest_impl["trylast"] is True
