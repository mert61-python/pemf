# Author: mertaygn, cglrgrkn
"""Y848 (2.4.5): ölçüsü yazılan kedide yedi bobinin elektrik alanı (`simulation/own_cat.py`, `induced_field.py`, `field_file.py`, sıradaki yeri).

Hesap GERÇEKTİR: paketteki ağ biçimlendirilir ve çözülür. Doğruluğu fizikle ölçülür (Faraday, kesitten geçen net akım); tam Elmer çözümüyle
karşılaştırma `frontend/dema-simulator/unit-fields/README.md`dedir. Sayfanın okuyucusu (`unit-fields.mjs`) aynı dosyayı açar.
"""

from __future__ import annotations

import json
import math
import os
import re
import shutil
import struct
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

import numpy as np
import pytest
from pemf_backend.common import subprocesses
from pemf_backend.simulation import cat_runs, field_file, induced_field, own_cat

from pemf_testkit import kok
from pemf_testkit.source_strip import bicimsiz

FOLDER = kok() / "frontend" / "dema-simulator" / "unit-fields"
MESH = FOLDER / own_cat.MESH_FILE
SHAPE = {"scale": [1.13, 1.3, 1.1], "shift": [20, -4]}


def _mesh():
    with np.load(MESH, allow_pickle=False) as data:
        return {name: data[name] for name in data.files}


@pytest.fixture(scope="module")
def solved():
    """(dosyaya giden alan [yer, bobin, nokta, 3], dosya, ilerleme)"""
    kept, steps = {}, []
    pack = field_file.pack

    def keep(fields, *rest):
        kept["fields"] = fields
        return pack(fields, *rest)

    field_file.pack = keep
    try:
        data = own_cat.solve(_mesh(), SHAPE, steps.append)
    finally:
        field_file.pack = pack
    return kept["fields"], data, steps


# ── biçim ──
def test_shape_rule_is_the_one_the_page_uses():
    """Ortak örnek: `frontend/dema-simulator/tests/own-cat.test.ts` aynı dosyayı `reshape` ile denetler."""
    cases = json.loads((FOLDER.parent / "tests" / "own-cat-cases.json").read_text("utf-8"))
    assert len(cases) >= 4
    for case in cases:
        np.testing.assert_allclose(own_cat.reshape(case["points"], case["scale"]), case["moved"], atol=1e-9)
    np.testing.assert_array_equal(own_cat.trunk_share([-150, 20, 95, 170, 233]), [1, 1, 0.5, 0, 0])


@pytest.mark.parametrize(
    "body",
    [
        None,
        [],
        {},
        {"scale": [1, 1, 1]},
        {"scale": [1, 1], "shift": [0, 0]},
        {"scale": "111", "shift": [0, 0]},
        {"scale": [1, 1, "1"], "shift": [0, 0]},
        {"scale": [1, True, 1], "shift": [0, 0]},
        {"scale": [0.49, 1, 1], "shift": [0, 0]},
        {"scale": [1, 1, 1.91], "shift": [0, 0]},
        {"scale": [1, float("nan"), 1], "shift": [0, 0]},
        {"scale": [1, 1, 1], "shift": [0, 151]},
    ],
)
def test_shape_outside_the_limits_is_refused(body):
    with pytest.raises(ValueError):
        own_cat.cat_shape(body)


def test_app_filters_the_page_with_the_same_limits():
    """Sayfanın isteğini uygulama da süzer (`studioBridge.ts`): iki yanın sınırı aynıdır."""
    text = (kok() / "frontend" / "ui" / "src" / "services" / "studioBridge.ts").read_text("utf-8")
    text = bicimsiz(text)
    limits = {
        name: json.loads(re.search(rf"const{name}=(\[.*?\])asconst;", text)[1])
        for name in ("SCALE_LIMITS", "SHIFT_LIMITS")
    }
    assert limits == {
        "SCALE_LIMITS": [list(pair) for pair in own_cat.SCALE_LIMITS],
        "SHIFT_LIMITS": [[-own_cat.SHIFT_LIMIT, own_cat.SHIFT_LIMIT]] * 2,
    }


def test_shape_keeps_only_the_known_fields():
    assert own_cat.cat_shape({**SHAPE, "patient": "x"}) == {"scale": [1.13, 1.3, 1.1], "shift": [20.0, -4.0]}


# ── alan ──
def test_KRITIK_mesh_belongs_to_the_shipped_cabinet_and_cat():
    import hashlib

    mesh, model = _mesh(), FOLDER.parent / "upstream" / "model"
    for name, digest in json.loads(str(mesh["sha256"])).items():
        assert hashlib.sha256((model / name).read_bytes()).hexdigest() == digest, (
            f"{name} değişti: ağ yeniden üretilmeli"
        )
    cabinet = json.loads((model / "cabinet.json").read_text("utf-8"))
    kept = json.loads(str(mesh["cabinet"]))
    assert kept == {name: cabinet[name] for name in kept} and len(kept["coils"]) == 7
    data = (FOLDER / "unit-fields.bin").read_bytes()
    header = json.loads(data[12 : 12 + struct.unpack("<I", data[8:12])[0]])
    assert header["points"] == {"surface": int(mesh["surface"]), "volume": len(mesh["points"]) - int(mesh["surface"])}


def _curl(cabinet, shape, k, placement, points, h=0.05):
    """B, vektör potansiyelinin kıvrımından (sonlu fark): kapalı biçimin iki yarısı birbirini tutar."""
    p = induced_field.PLACEMENTS[placement]
    grad = np.empty((len(points), 3, 3))
    for axis in range(3):
        step = np.eye(3)[axis] * h
        ahead, behind = (induced_field.coil_field(cabinet, k, p, points + s * step)[1] for s in (1, -1))
        grad[:, axis] = (ahead - behind) / (2 * h / 1000)
    return np.stack([grad[:, 1, 2] - grad[:, 2, 1], grad[:, 2, 0] - grad[:, 0, 2], grad[:, 0, 1] - grad[:, 1, 0]], 1)


def test_vector_potential_and_field_are_one_solution_also_inside_the_winding():
    cabinet = json.loads(str(_mesh()["cabinet"]))
    points = np.array([[0, -190, 0], [140, -150, 30], [-150, -250, 100.0]])
    for placement in (0, 1):
        for k in range(7):
            B = induced_field.coil_field(cabinet, k, induced_field.PLACEMENTS[placement], points)[0]
            np.testing.assert_allclose(_curl(cabinet, SHAPE, k, placement, points), B, rtol=2e-3, atol=1e-9)
    # sarımın içinde A sonlu ve sürekli, B merkeze doğru sıfıra iner
    rho = 0.12 + np.array([0, 0.0074999, 0.0075001])
    br, bz, a = induced_field._winding(rho, np.zeros(3), 0.12, 0.0075)
    assert np.isfinite(a).all() and abs(a[1] / a[2] - 1) < 1e-4 and abs(bz[0]) < 1e-3 * abs(bz[1])
    # içeride de B = rot A (kesite düzgün dağılmış akım; kenardaki alanın payı ~%5)
    step = 1e-6
    for dr, dz in ((0.003, 0), (-0.004, 0.002), (0, 0.005), (0.002, -0.006)):
        at = lambda r, z: induced_field._winding(np.array([r]), np.array([z]), 0.12, 0.0075)  # noqa: E731
        r = 0.12 + dr
        inner_r, inner_z, _ = (v[0] for v in at(r, dz))
        turn_z = ((r + step) * at(r + step, dz)[2][0] - (r - step) * at(r - step, dz)[2][0]) / (2 * step * r)
        turn_r = -(at(r, dz + step)[2][0] - at(r, dz - step)[2][0]) / (2 * step)
        assert math.hypot(turn_z - inner_z, turn_r - inner_r) < 0.1 * abs(bz[1])
    on_axis = induced_field._ring(np.array([0.0]), np.array([0.05]), 0.12)
    assert on_axis[0][0] == 0 and on_axis[2][0] == 0
    assert on_axis[1][0] == pytest.approx(induced_field.MU0 * 0.12**2 / (2 * (0.12**2 + 0.05**2) ** 1.5), rel=1e-9)


def test_KRITIK_field_obeys_faraday_and_no_current_leaves_a_cross_section(solved):
    """Biçimlendirilmiş kedinin alanı: (1) kapalı yolda e'nin toplamı yoldan geçen akıdır, (2) her kesitten geçen net akım sıfırdır."""
    fields, _, _ = solved
    mesh = _mesh()
    cabinet, count = json.loads(str(mesh["cabinet"])), int(mesh["surface"])
    volume = mesh["points"][count:].astype(float) / 100
    at = {tuple(p): i for i, p in enumerate(volume.astype(int).tolist())}
    moved = own_cat.reshape(volume, SHAPE["scale"])
    # yol: gövde ortasında standart ızgaranın x sabit karesi (64 × 64 mm), biçimlendirilmiş kedideki görüntüsü
    ys, zs = range(-223, -158, 4), range(-33, 32, 4)
    x = -1
    edge = (
        [(x, y, -33) for y in ys]
        + [(x, -159, z) for z in zs][1:]
        + [(x, y, 31) for y in reversed(ys)][1:]
        + [(x, -223, z) for z in reversed(zs)][1:]
    )
    path = [at[p] for p in edge]
    inner = np.array([(x, y + 2, z + 2) for y in ys[:-1] for z in zs[:-1]], float)
    for placement in range(2):
        shift = np.array([SHAPE["shift"][placement], 0, 0])
        for k in range(7):
            e = fields[placement, k, count:]
            line = sum((e[a] + e[b]) @ (moved[b] - moved[a]) / 2000 for a, b in zip(path, path[1:]))
            spots = own_cat.reshape(inner, SHAPE["scale"])
            B = induced_field.coil_field(cabinet, k, induced_field.PLACEMENTS[placement], spots + shift)[0]
            area = 16e-6 * SHAPE["scale"][1] * SHAPE["scale"][2]
            flux = B[:, 0].sum() * area
            size = np.abs(B).sum() / len(B) * area * len(B)
            assert abs(abs(line) - abs(flux)) < 0.03 * size, (placement, k, line, flux)
            for section in (-101, -41, 39, 83):
                through = e[volume[:, 0] == section, 0]
                assert abs(through.sum()) < 0.03 * np.abs(through).sum(), (placement, k, section)


def test_progress_only_grows_and_the_file_is_the_format_of_the_page(solved):
    fields, data, steps = solved
    assert steps == sorted(steps) and steps[0] >= 10 and steps[-1] <= 100 and data.startswith(field_file.MAGIC)
    node = shutil.which("node")
    assert node, "node gerekli (sayfanın okuyucusu)"
    script = (
        "const { decodeUnitFields } = await import(process.argv[1]); const bytes = [];"
        "for await (const part of process.stdin) bytes.push(part); const all = Buffer.concat(bytes);"
        "const f = await decodeUnitFields(all.buffer.slice(all.byteOffset, all.byteOffset + all.length));"
        "const e = f.fields('frame', 'E', 'volume', 1).re[6];"
        "console.log(JSON.stringify([f.header.shape, f.header.points, [...e.subarray(3 * 40000, 3 * 40003)]]))"
    )
    run = subprocess.run(
        [node, "--input-type=module", "-e", script, (FOLDER / "unit-fields.mjs").as_uri()],
        input=data,
        capture_output=True,
        timeout=60,
    )
    assert run.returncode == 0, run.stderr.decode("utf-8", "replace")[-2000:]
    shape, points, values = json.loads(run.stdout)
    mine = fields[0, 6, points["surface"] :] * 2e3 * math.pi
    assert shape == SHAPE and points["surface"] == 5424
    np.testing.assert_allclose(values, mine[40000:40003].ravel(), atol=0.01 * np.linalg.norm(mine, axis=1).mean())


def test_KRITIK_field_is_read_at_the_points_of_the_page():
    """Sayfanın her noktası ağda kendi yerinde okunur; yalnız yüzlü derinin az dışında kalan nokta deriye çekilir."""
    mesh = _mesh()
    corners, points = mesh["nodes"].astype(float)[mesh["tets"][mesh["found"]].astype(int)], mesh["points"] / 100
    weights = field_file.corner_weights(corners, points)
    assert weights.min() >= 0 and np.allclose(weights.sum(1), 1)
    off = np.linalg.norm(field_file.interpolate(corners, weights) - points, axis=1)
    assert np.quantile(off, 0.95) < 0.01 and off.max() < 2.5, (np.quantile(off, 0.95), off.max())


def test_solver_says_when_it_does_not_converge(monkeypatch):
    nodes = np.array([[0, 0, 0], [50, 0, 0], [0, 50, 0], [0, 0, 50], [50, 50, 50]], float)
    body = induced_field.Body(nodes, np.array([[0, 1, 2, 3], [1, 2, 3, 4]]))
    loads = np.random.default_rng(1).standard_normal((body.count, 2))
    loads -= loads.mean(0)
    phi = body.solve(loads)
    np.testing.assert_allclose(body.matrix @ phi, loads, atol=1e-7)
    monkeypatch.setattr(induced_field, "MAX_STEPS", 1)
    with pytest.raises(ArithmeticError):
        body.solve(loads)


def test_file_refuses_points_and_fields_it_cannot_store():
    grid = np.array([[0, 0, 0], [0, 0, 4], [0, 4, 0], [4, 0, 0]], float)
    skin = np.zeros((24, 3))
    fields = np.ones((2, 7, 28, 3))
    assert field_file.encode(fields, skin, grid)[0]
    for broken, words in (
        ((fields, skin, grid + [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0.5, 0, 0]]), "4 mm"),
        ((fields, skin, grid[::-1]), "sırası"),
        ((fields, skin + 400, grid), "yüzey"),
        ((np.where(np.arange(28)[:, None] == 0, 1e6, fields), skin, grid), "alan"),
    ):
        with pytest.raises(ValueError, match=words):
            field_file.encode(*broken)


# ── alt süreç ──
def test_subprocess_writes_the_result_only_when_it_is_whole(tmp_path, monkeypatch):
    monkeypatch.setattr(
        own_cat, "solve", lambda mesh, shape, progress: (progress(42), json.dumps([sorted(mesh)[0], shape]).encode())[1]
    )
    folder = tmp_path / "hesap"
    folder.mkdir()
    (folder / own_cat.SHAPE).write_text(json.dumps(SHAPE), encoding="utf-8")
    assert subprocesses.calistir([own_cat.SUBPROCESS, str(folder), str(MESH)]) == 0
    assert (folder / own_cat.PROGRESS).read_text(encoding="utf-8") == "42"
    assert json.loads((folder / own_cat.RESULT).read_bytes()) == ["cabinet", SHAPE]
    assert sorted(p.name for p in folder.iterdir()) == ["fields.bin", "progress", "shape.json"]


def _wait(runs, run_id, seconds=90):
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        state = runs.status(run_id)
        if state["durum"] in ("bitti", "hata", "vazgecildi"):
            return state
        time.sleep(0.02)
    raise AssertionError(runs.status(run_id))


@pytest.fixture
def temp(tmp_path, monkeypatch):
    """Sistemin geçici klasörü yerine boş klasör."""
    folder = tmp_path / "gecici"
    folder.mkdir()
    monkeypatch.setattr(tempfile, "tempdir", str(folder))
    return folder


@pytest.fixture
def make(temp, monkeypatch):
    """`make(code)`: alt süreç yerine bu Python parçası koşar (`sys.argv[1]` = klasör, `[2]` = ağ); `code` yoksa gerçek alt komut."""
    created, commands = [], []
    real = subprocesses.komut

    def build(code=None, **options):
        def command(name, *arguments):
            commands.append((name, *arguments))
            return real(name, *arguments) if code is None else [sys.executable, "-c", code, *arguments]

        monkeypatch.setattr(cat_runs, "komut", command)
        runs = cat_runs.CatRuns(lambda: None, **{"mesh": lambda: MESH, **options})
        created.append(runs)
        return runs

    build.commands = commands
    yield build
    for runs in created:
        runs.close()


OK = "import sys; from pathlib import Path; f = Path(sys.argv[1]); (f / 'fields.bin').write_bytes(b'alan')"


def test_KRITIK_real_subprocess_solves_the_cat_without_elmer(make, temp):
    """Uçtan uca: gerçek alt komut, gerçek ağ; geçici klasör kalmaz."""
    import base64

    runs = make()
    run_id = runs.start_own(own_cat.cat_shape(SHAPE))
    assert _wait(runs, run_id) == {"id": run_id, "durum": "bitti", "onunde": 0, "neden": "", "yuzde": 88}
    result = runs.result(run_id)
    data = base64.b64decode(result["alan"])
    assert (result["model"], result["bicim"]) == ("own-cat", SHAPE) and data.startswith(field_file.MAGIC)
    assert 1_000_000 < len(data) < 2_500_000 and list(temp.iterdir()) == []


def test_progress_is_reported_while_it_runs(make):
    code = (
        "import sys, time; from pathlib import Path; f = Path(sys.argv[1]);\n"
        "time.sleep(.3); (f / 'progress').write_text('x'); time.sleep(.3); (f / 'progress').write_text('37'); time.sleep(60)"
    )
    runs = make(code)
    run_id = runs.start_own(SHAPE)
    end = time.monotonic() + 30
    while runs.status(run_id)["yuzde"] != 37 and time.monotonic() < end:
        time.sleep(0.02)
    assert runs.status(run_id) == {"id": run_id, "durum": "hesapliyor", "onunde": 0, "neden": "", "yuzde": 37}
    runs.cancel(run_id)
    assert _wait(runs, run_id)["durum"] == "vazgecildi"


@pytest.mark.parametrize("code", ["import sys; sys.exit('ağ okunamadı')", "pass"])
def test_failed_calculation_says_why_and_leaves_nothing(make, temp, code):
    (temp / f"{cat_runs.OWN_FOLDER_PREFIX}eski").mkdir()
    keep = temp / "baska"
    keep.mkdir()
    runs = make(code)
    run_id = runs.start_own(SHAPE)
    state = _wait(runs, run_id)
    assert (state["durum"], state["neden"], runs.result(run_id)) == ("hata", "alan", None)
    runs.close()
    assert list(temp.iterdir()) == [keep]


def test_missing_mesh_and_running_ai_pro_start_nothing(make):
    runs = make(OK, mesh=lambda: None)
    assert _wait(runs, runs.start_own(SHAPE))["neden"] == "alan"
    runs = make(OK, blocked=lambda: True)
    assert _wait(runs, runs.start_own(SHAPE))["neden"] == "seans"
    assert make.commands == []


def test_KRITIK_ai_pro_stops_the_running_calculation(make, monkeypatch):
    monkeypatch.setattr(cat_runs, "BLOCK_CHECK_S", 0.05)
    session = threading.Event()
    runs = make("import time; time.sleep(60)", blocked=session.is_set)
    run_id = runs.start_own(SHAPE)
    end = time.monotonic() + 20
    while not make.commands and time.monotonic() < end:
        time.sleep(0.02)
    session.set()
    state = _wait(runs, run_id)
    assert (state["durum"], state["neden"]) == ("hata", "seans")


def test_process_is_low_priority_and_single_threaded(make):
    code = (
        "import json, os, sys, psutil; from pathlib import Path\n"
        "p = psutil.Process(); (Path(sys.argv[1]) / 'fields.bin').write_text(json.dumps([int(p.nice()), os.environ['OPENBLAS_NUM_THREADS'], sys.argv[2]]))"
    )
    import base64

    runs = make(code)
    run_id = runs.start_own(SHAPE)
    assert _wait(runs, run_id)["durum"] == "bitti"
    nice, threads, mesh = json.loads(base64.b64decode(runs.result(run_id)["alan"]))
    assert threads == "1" and Path(mesh) == MESH and make.commands[0][0] == own_cat.SUBPROCESS
    if os.name == "nt":
        assert nice == subprocesses.DUSUK_ONCELIK


def test_large_results_do_not_pile_up(make):
    runs = make(OK)
    ids = []
    for _ in range(cat_runs.KEEP_OWN + 2):
        ids.append(runs.start_own(SHAPE))
        _wait(runs, ids[-1])
    assert [runs.status(i) is not None for i in ids] == [False] + [True] * (cat_runs.KEEP_OWN + 1)
