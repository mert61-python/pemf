# Author: mertaygn, cglrgrkn
"""Y812 (2.4.5): kedi kesiti hesabı (`simulation/cat_field.py`) ve hesap sırası (`simulation/cat_runs.py`, `job_guard.py`).

Çözücü SAHTE bir gerçek süreçtir: ürünün yazdığı ağı okur, eksendeki kapalı formülle dolu bir `ring_t0001.vtu` yazar (ya da istenen biçimde
bozulur). Süreç açma, öldürme, geçici klasör, öncelik ve ortam gerçek. Gerçek Elmer 26.1 ile bu ağ dosyalarının ve sonucun hocanın koduyla
bayt bayt / fark 0 aynı olduğu elle ölçüldü (147E raporu).
"""

from __future__ import annotations

import json
import math
import os
import subprocess
import sys
import textwrap
import threading
import time
from pathlib import Path

import psutil
import pytest
from pemf_backend.common import hidden_process
from pemf_backend.simulation import cat_field, cat_runs, job_guard

SETTINGS = {"length": 350, "height": 150, "coil": "ring-200", "width": 120}
FAKE_SOLVER = textwrap.dedent(
    """
    import json, math, os, sys, time
    mode = open(sys.argv[1], encoding="utf-8").read().split(" ", 1)
    json.dump({"env": dict(os.environ), "cwd": os.getcwd(), "args": sys.argv[2:], "pid": os.getpid()}, open(mode[1], "w"))
    if mode[0] == "sleep":
        time.sleep(60)
    if mode[0] == "exit":
        sys.exit(3)
    radius = 0.13
    nodes = [line.split() for line in open("ring/mesh.nodes")]
    bz = lambda z: 2e-7 * math.pi * radius ** 2 / (radius ** 2 + z ** 2) ** 1.5 * (2 if mode[0] == "wrong" else 1)
    points = " ".join(f"{n[2]} {n[3]} 0" for n in nodes)
    flux = " ".join(f"0 {bz(float(n[3])):.17g} 0" for n in nodes)
    name = "temperature" if mode[0] == "nofield" else "magnetic flux density"
    text = (f'<VTKFile><UnstructuredGrid><Piece><Points><DataArray NumberOfComponents="3">{points}</DataArray></Points><PointData>'
            f'<DataArray Name="{name}" NumberOfComponents="3">{flux}</DataArray></PointData></Piece></UnstructuredGrid></VTKFile>')
    if mode[0] != "nofile":
        open("results/ring_t0001.vtu", "w").write(text[:200] if mode[0] == "cut" else text)
    print("WARNING:: residual did not converge fast")
    print("Elmer Solver: ALL DONE" if mode[0] != "unfinished" else "yarida")
    """
)


@pytest.fixture
def solver(monkeypatch, tmp_path):
    """Sahte çözücü: `solver.mode` davranışı, `solver.seen()` sürecin gördüğü ortam, `solver.options` açma seçenekleri."""

    class Fake:
        options: list = []
        # Elmer kendi klasörünün adını ANSI kod sayfasıyla okur; bu adın bütün harfleri hiçbir kod sayfasında birlikte yok
        home = tmp_path / "Юля 山 Ayşe" / "26.1"
        path = home / "bin" / "ElmerSolver.exe"

        def mode(self, name):
            (tmp_path / "mode").write_text(f"{name} {(tmp_path / 'seen.json').as_posix()}", encoding="utf-8")

        def seen(self, wait=20):
            end = time.monotonic() + wait
            while time.monotonic() < end:
                try:
                    return json.loads((tmp_path / "seen.json").read_text(encoding="utf-8"))
                except (OSError, ValueError):
                    time.sleep(0.02)
            raise AssertionError("çözücü başlamadı")

    fake = Fake()
    fake.options = []
    fake.mode("ok")
    script = tmp_path / "fake.py"
    script.write_text(FAKE_SOLVER, encoding="utf-8")
    fake.home.mkdir(parents=True)
    real = hidden_process.baslat

    def start(args, **options):
        fake.options.append(options)
        assert args[0] == str(fake.path)
        fake.process = real([sys.executable, str(script), str(tmp_path / "mode"), *args[1:]], **options)
        return fake.process

    monkeypatch.setattr(cat_runs.hidden_process, "baslat", start)
    return fake


@pytest.fixture
def make(solver):
    created = []

    def build(**options):
        runs = cat_runs.CatRuns(options.pop("solver", lambda: solver.path), **options)
        created.append(runs)
        return runs

    yield build
    for runs in created:
        runs.close()


def _wait(runs, run_id, states=("bitti", "hata", "vazgecildi"), seconds=30):
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        state = runs.status(run_id)
        if state["durum"] in states:
            return state
        time.sleep(0.02)
    raise AssertionError(runs.status(run_id))


def _idle(runs, seconds=20):
    end = time.monotonic() + seconds
    while runs.busy() and time.monotonic() < end:
        time.sleep(0.02)
    assert not runs.busy()


# ── ölçüler ve örnekleme ──
def test_settings_accept_the_contract_range_and_keep_the_teachers_order():
    assert cat_field.cat_settings({**SETTINGS, "height": 150.456}) == {
        "length": 350,
        "height": 150.46,
        "coil": "ring-200",
        "width": 120,
    }
    assert cat_field.cat_settings({"length": 150, "height": 300}) == {"length": 150, "height": 300, "coil": "reference"}
    assert "width" not in cat_field.cat_settings({"length": 600, "height": 60, "width": None})


@pytest.mark.parametrize(
    "body",
    [
        None,
        [],
        {},
        {"length": 149, "height": 100},
        {"length": 601, "height": 100},
        {"length": 300, "height": 59},
        {"length": 300, "height": 301},
        {"length": 300, "height": 100, "width": 49},
        {"length": 300, "height": 100, "width": 301},
        {"length": "300", "height": 100},
        {"length": True, "height": 100},
        {"length": float("nan"), "height": 100},
        {"length": 300, "height": 100, "coil": "ring-201"},
        {"length": 300, "height": 100, "coil": ["ring-200"]},
    ],
)
def test_settings_outside_the_limits_are_refused(body):
    with pytest.raises(ValueError):
        cat_field.cat_settings(body)


def test_case_carries_one_ampere_turn_over_the_winding(tmp_path):
    radii, heights = cat_field.prepare_case(tmp_path, SETTINGS)
    rows = [line.split() for line in (tmp_path / "ring" / "mesh.elements").read_text(encoding="utf-8").splitlines()]
    nodes = {
        n: (float(r), float(z))
        for n, _, r, z, _ in (
            line.split() for line in (tmp_path / "ring" / "mesh.nodes").read_text(encoding="utf-8").splitlines()
        )
    }
    area = 0.0
    for _, body, kind, a, _, c, _ in rows:
        assert kind == "404"
        if body == "2":
            area += (nodes[c][0] - nodes[a][0]) * (nodes[c][1] - nodes[a][1])
    density = float(
        (tmp_path / cat_field.CASE_FILE).read_text(encoding="utf-8").split("Current Density = Real ")[1].split()[0]
    )
    assert area * density == pytest.approx(1, rel=1e-9)
    header = (tmp_path / "ring" / "mesh.header").read_text(encoding="utf-8").split()
    edges = 2 * (len(radii) - 1 + len(heights) - 1)
    assert (
        [int(v) for v in header[:3]] == [len(nodes), len(rows), edges] == [len(radii) * len(heights), len(rows), edges]
    )
    boundary = [line.split() for line in (tmp_path / "ring" / "mesh.boundary").read_text(encoding="utf-8").splitlines()]
    assert len({frozenset(b[-2:]) for b in boundary}) == edges
    for *_, a, b in boundary:
        ends = [nodes[a], nodes[b]]
        assert any(all(e[i] == v for e in ends) for i, v in ((0, 0.0), (0, 0.8), (1, -0.75), (1, 0.75)))


def test_run_returns_the_teachers_result_shape_with_formula_values(make, solver):
    runs = make()
    run_id = runs.start(cat_field.cat_settings(SETTINGS))
    assert _wait(runs, run_id) == {"id": run_id, "durum": "bitti", "onunde": 0, "neden": ""}
    result = runs.result(run_id)
    assert list(result) == [
        "model",
        "settings",
        "width",
        "height",
        "extent",
        "values",
        "axisB",
        "axisCheck",
        "turns",
        "top",
        "warnings",
    ]
    assert len(result["values"]) == len(result["top"]["values"]) == 7000 and result["turns"] == 200
    assert result["axisB"] == pytest.approx(result["axisCheck"], rel=0.002)
    assert result["warnings"] == ["WARNING:: residual did not converge fast"]

    def formula(z):
        return 2e-7 * math.pi * 0.13**2 / (0.13**2 + z**2) ** 1.5 * 1e6

    # sahte alan yalnız yüksekliğe bağlı: ilk satır sırt (en uzak), son satır patiler (bobinden 30 mm)
    assert result["values"][0] == pytest.approx(formula(0.03 + 215 * 150 / 144_000), rel=0.002)
    assert result["values"][-1] == pytest.approx(formula(0.03), rel=0.002)
    assert result["top"]["heightMm"] == round(30 + 74 * 150 / 144, 1)
    assert result["top"]["values"][3500] == pytest.approx(formula(0.03 + 74 * 150 / 144_000), rel=0.002)
    json.dumps(result)


def test_without_width_there_is_no_top_section_and_a_foreign_mesh_is_refused(tmp_path):
    settings = cat_field.cat_settings({"length": 300, "height": 120})
    radii, heights = cat_field.prepare_case(tmp_path, settings)
    flux = "".join("0 1e-6 0 " for _ in range(len(radii) * len(heights)))

    def write(shift):
        points = "".join(f"{r + shift} {z} 0 " for z in heights for r in radii)
        (tmp_path / "results" / "ring_t0001.vtu").write_text(
            f"<V><UnstructuredGrid><Piece><Points><DataArray>{points}</DataArray></Points><PointData>"
            f'<DataArray Name="magnetic flux density">{flux}</DataArray></PointData></Piece></UnstructuredGrid></V>',
            encoding="utf-8",
        )

    write(1e-4)
    with pytest.raises(ValueError, match="mesh"):
        cat_field.read_map(tmp_path / "results", (radii, heights), settings)
    write(0)
    with pytest.raises(ValueError, match="check"):  # 1 µT'lik düz alan eksen denetiminden geçmez
        cat_field.read_map(tmp_path / "results", (radii, heights), settings)


def test_result_without_width_has_no_top(make, solver):
    runs = make()
    run_id = runs.start({"length": 300, "height": 120, "coil": "ring-200"})
    assert _wait(runs, run_id)["durum"] == "bitti" and runs.result(run_id)["top"] is None


# ── süreç ──
def test_KRITIK_solver_is_hidden_low_priority_single_thread_and_gets_no_secrets(make, solver, monkeypatch):
    monkeypatch.setenv("PEMF_GIZLI_ANAHTAR", "sir")
    runs = make()
    _wait(runs, runs.start(SETTINGS))
    seen, options = solver.seen(), solver.options[0]
    assert seen["args"] == [cat_field.CASE_FILE] and "PEMF_GIZLI_ANAHTAR" not in {k.upper() for k in seen["env"]}
    env = {k.upper(): v for k, v in seen["env"].items()}
    assert env["OMP_NUM_THREADS"] == env["OPENBLAS_NUM_THREADS"] == "1"
    assert env["PATH"].split(os.pathsep)[0] == str(solver.path.parent)
    assert options["stdin"] == subprocess.DEVNULL
    if os.name == "nt":
        assert options["creationflags"] == hidden_process.CREATE_NO_WINDOW | 0x4000
        assert env["PATH"].split(os.pathsep)[1:] == [os.path.join(os.environ["SYSTEMROOT"], "System32")]
    _idle(runs)
    assert list(solver.home.iterdir()) == [], "geçici klasör kaldı"


def test_KRITIK_solver_finds_its_files_when_the_install_path_is_outside_the_code_page(make, solver):
    """İNC E-1: Elmer `ELMER_HOME`u ANSI kod sayfasıyla okur; içinde yabancı harf varsa `elements.def`i bulamaz. Göreli yol verilir."""
    runs = make()
    assert _wait(runs, runs.start(SETTINGS))["durum"] == "bitti"
    seen = solver.seen()
    home = {k.upper(): v for k, v in seen["env"].items()}["ELMER_HOME"]
    assert home.isascii() and Path(seen["cwd"], home).resolve() == solver.home.resolve()


def test_folder_left_by_a_crash_is_removed_by_the_next_calculation(make, solver):
    left = solver.home / ".run_eski" / "results"
    left.mkdir(parents=True)
    (left / "ring_t0001.vtu").write_text("yarım", encoding="utf-8")
    keep = solver.home / "share"
    keep.mkdir()
    runs = make()
    assert _wait(runs, runs.start(SETTINGS))["durum"] == "bitti"
    _idle(runs)
    assert list(solver.home.iterdir()) == [keep]


@pytest.mark.parametrize("mode", ["exit", "unfinished", "nofile", "nofield", "cut", "wrong"])
def test_failed_solution_is_reported_and_cleaned(make, solver, mode):
    solver.mode(mode)
    runs = make()
    run_id = runs.start(SETTINGS)
    state = _wait(runs, run_id)
    assert (state["durum"], state["neden"], runs.result(run_id)) == ("hata", "cozucu", None)
    _idle(runs)
    assert list(solver.home.iterdir()) == []


def test_changed_or_missing_solver_is_not_run(make, solver):
    runs = make(solver=lambda: None)
    assert _wait(runs, runs.start(SETTINGS))["neden"] == "cozucu" and solver.options == []


def test_unexpected_error_does_not_stop_the_queue(make, solver):
    answers = [RuntimeError("beklenmeyen"), solver.path]

    def path():
        answer = answers.pop(0)
        if isinstance(answer, Exception):
            raise answer
        return answer

    runs = make(solver=path)
    first, second = runs.start(SETTINGS), runs.start(SETTINGS)
    assert _wait(runs, first)["neden"] == "cozucu" and _wait(runs, second)["durum"] == "bitti"


def test_time_limit_kills_the_solver(make, solver):
    solver.mode("sleep")
    runs = make(time_limit=0.5)
    state = _wait(runs, runs.start(SETTINGS))
    assert (state["durum"], state["neden"]) == ("hata", "zaman_asimi")
    assert solver.process.poll() is not None and list(solver.home.iterdir()) == []


def test_one_solver_at_a_time_in_arrival_order_and_the_queue_has_a_limit(make, solver):
    solver.mode("sleep")
    runs = make()
    first = runs.start(SETTINGS)
    solver.seen()
    waiting = [runs.start(SETTINGS) for _ in range(cat_runs.MAX_WAITING)]
    assert [runs.status(i)["onunde"] for i in (first, *waiting)] == [0, 1, 2, 3, 4, 5]
    assert {runs.status(i)["durum"] for i in waiting} == {"sirada"} and len(solver.options) == 1
    with pytest.raises(cat_runs.QueueFull):
        runs.start(SETTINGS)
    runs.cancel(waiting[0])
    assert runs.status(waiting[0])["durum"] == "vazgecildi" and runs.status(waiting[1])["onunde"] == 1
    solver.mode("ok")
    runs.cancel(first)
    assert runs.status(first)["durum"] == "vazgecildi" and runs.result(first) is None
    assert all(_wait(runs, i)["durum"] == "bitti" for i in waiting[1:])
    assert len(solver.options) == 1 + len(waiting[1:])
    runs.cancel(waiting[1])  # bitmiş hesapta etkisiz
    assert runs.status(waiting[1])["durum"] == "bitti" and runs.result(waiting[1])
    runs.cancel("yok")
    assert runs.status("yok") is None and runs.result("yok") is None


def test_cancel_kills_the_running_solver(make, solver):
    solver.mode("sleep")
    runs = make()
    run_id = runs.start(SETTINGS)
    pid = solver.seen()["pid"]
    runs.cancel(run_id)
    _idle(runs)
    assert not psutil.pid_exists(pid) and runs.status(run_id) == {
        "id": run_id,
        "durum": "vazgecildi",
        "onunde": 0,
        "neden": "",
    }
    assert list(solver.home.iterdir()) == []


def test_KRITIK_session_stops_waiting_and_running_calculations(make, solver, monkeypatch):
    monkeypatch.setattr(cat_runs, "BLOCK_CHECK_S", 0.1)
    session, checks = threading.Event(), []

    def blocked():
        checks.append(1)
        return session.is_set()

    solver.mode("sleep")
    runs = make(blocked=blocked)
    running, waiting = runs.start(SETTINGS), runs.start(SETTINGS)
    pid = solver.seen()["pid"]
    end = time.monotonic() + 20
    while len(checks) < 3 and time.monotonic() < end:
        time.sleep(0.02)
    # başlarken bir, hesap sürerken en az iki denetim: seans yokken hesap sürer
    assert len(checks) >= 3 and runs.status(running)["durum"] == "hesapliyor"
    session.set()
    for run_id in (running, waiting):
        state = _wait(runs, run_id)
        assert (state["durum"], state["neden"]) == ("hata", "seans")
    assert not psutil.pid_exists(pid) and len(solver.options) == 1


def test_only_the_last_results_are_kept(make, solver, monkeypatch):
    monkeypatch.setattr(cat_runs, "KEEP", 2)
    runs = make(solver=lambda: None)
    ids = []
    for _ in range(4):
        ids.append(runs.start(SETTINGS))
        _wait(runs, ids[-1])
    assert [runs.status(i) is not None for i in ids] == [False, False, True, True]


def test_KRITIK_close_kills_the_solver_and_takes_no_new_work(make, solver):
    solver.mode("sleep")
    runs = make()
    runs.start(SETTINGS)
    runs.start(SETTINGS)
    pid = solver.seen()["pid"]
    runs.close()
    assert not psutil.pid_exists(pid) and not runs.busy() and list(solver.home.iterdir()) == []
    with pytest.raises(cat_runs.QueueFull):
        runs.start(SETTINGS)
    make().close()  # hiç hesap başlamadan kapanış


def test_stuck_temporary_folder_does_not_block_the_queue(make, solver, monkeypatch):
    monkeypatch.setattr(cat_runs.shutil, "rmtree", lambda *a, **k: None)
    monkeypatch.setattr(cat_runs.time, "sleep", lambda _: None)
    runs = make()
    assert _wait(runs, runs.start(SETTINGS))["durum"] == "bitti"


# ── iş nesnesi ──
@pytest.mark.skipif(os.name != "nt", reason="Windows iş nesnesi")
def test_KRITIK_solver_dies_when_the_server_process_is_killed(tmp_path):
    child = tmp_path / "pid"
    code = (
        "import subprocess, sys, time\n"
        "from pemf_backend.simulation import job_guard\n"
        "p = subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(60)'], creationflags=0x08000000)\n"
        "assert job_guard.guard(p) and job_guard.guard(p) in (True, False)\n"
        f"open({str(child)!r}, 'w').write(str(p.pid))\n"
        "time.sleep(60)\n"
    )
    env = {**os.environ, "PYTHONPATH": os.pathsep.join(p for p in sys.path if p)}
    boot = "import os, sys; sys.path[:0] = os.environ['PYTHONPATH'].split(os.pathsep); exec(sys.argv[1])"
    parent = subprocess.Popen(
        [sys.executable, "-c", boot, code], env=env, creationflags=hidden_process.CREATE_NO_WINDOW
    )
    try:
        end = time.monotonic() + 40
        while not (child.exists() and child.read_text(encoding="utf-8")) and time.monotonic() < end:
            assert parent.poll() is None
            time.sleep(0.05)
        pid = int(child.read_text(encoding="utf-8"))
        assert psutil.pid_exists(pid)
    finally:
        parent.kill()
        parent.wait(10)
    end = time.monotonic() + 10
    while psutil.pid_exists(pid) and time.monotonic() < end:
        time.sleep(0.05)
    assert not psutil.pid_exists(pid), "sunucu ölünce çözücü yetim kaldı"


@pytest.mark.skipif(os.name != "nt", reason="Windows iş nesnesi")
def test_job_that_windows_refuses_raises(monkeypatch):
    monkeypatch.setattr(job_guard, "_EXTENDED_LIMIT_INFORMATION", 9999)
    with pytest.raises(OSError):
        job_guard._create_job()


def test_guard_failure_is_not_fatal(monkeypatch):
    if os.name == "nt":
        monkeypatch.setattr(job_guard, "_job", None)

        def fail():
            raise OSError("kurulamadı")

        monkeypatch.setattr(job_guard, "_create_job", fail)
        assert job_guard.guard(object()) is False

        class Kernel:
            @staticmethod
            def AssignProcessToJobObject(*_):  # noqa: N802
                return 0

        class Process:
            _handle = 1

        monkeypatch.setattr(job_guard, "_job", (Kernel, 1))
        assert job_guard.guard(Process()) is False
    monkeypatch.setattr(job_guard.os, "name", "posix")
    assert job_guard.guard(object()) is False
