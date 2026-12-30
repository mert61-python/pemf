# Author: mertaygn, cglrgrkn
"""2.4.5 S (Y812-3) — Simülasyon sekmesinin canlı seans görünümü: cihazdaki bobin numarası ↔ Studio sahnesindeki bobin + yön.

Tek tablo `frontend/dema-simulator/src/coil-map.json`. Buradaki kapı tabloyu üç bağımsız kaynaktan yeniden hesaplar ve karşılaştırır:
  * ODAK kalibrasyonu (`esleme_gercek_cst`, `isaret`, `eylul_ref_yon_cst`) — hangi bobin nerede ve faz 0'da alanı hangi yöne,
  * dijital ikizin geometrisi (`coil_geometry.json`: CST merkezleri + sahibin cetvel ölçüsü),
  * hocanın kabin modeli (`upstream/model/cabinet.json`: merkez, eksen, artı akım yönü).
Tepe akımı da ürünün kendi R–L modeliyle (`pemf_ai.focus.field.rl_dalga_bicimi`) örnek değerler üzerinden eşlenir: örnek dosyası burada
Python'dan, `tests/live-current.test.ts` içinde TypeScript'ten denetlenir.
"""

from __future__ import annotations

import json
import math

import numpy as np
import pytest

from pemf_testkit import kok

KOK = kok()
STUDIO = KOK / "frontend" / "dema-simulator"
FIXTURE = STUDIO / "tests" / "peak-current.json"


def _json(path):
    return json.loads(path.read_text(encoding="utf-8"))


CALIBRATION = _json(KOK / "backend" / "server" / "tests" / "data" / "focus_calib_r1d_v13.json")
GEOMETRY = _json(KOK / "backend" / "ai" / "src" / "pemf_ai" / "focus" / "data" / "coil_geometry.json")
CABINET = _json(STUDIO / "upstream" / "model" / "cabinet.json")["coils"]
COIL_MAP = {row["device"]: row for row in _json(STUDIO / "src" / "coil-map.json")["coils"]}


def nearest(point, candidates) -> int:
    """En yakın adayın 1 tabanlı sırası; ikinci aday en az iki kat uzakta olmalı (kararsız eşleme kabul edilmez)."""
    order = sorted(range(len(candidates)), key=lambda i: math.dist(point, candidates[i]))
    assert math.dist(point, candidates[order[1]]) > 2 * math.dist(point, candidates[order[0]]), "eşleme kararsız"
    return order[0] + 1


def test_table_is_a_one_to_one_map_of_seven_coils():
    assert sorted(COIL_MAP) == [1, 2, 3, 4, 5, 6, 7]
    assert sorted(row["studio"] for row in COIL_MAP.values()) == [1, 2, 3, 4, 5, 6, 7]


@pytest.mark.parametrize("device", range(1, 8))
def test_position_matches_the_calibration(device):
    cst = CALIBRATION["esleme_gercek_cst"][str(device)]
    center = next(coil["merkez"] for coil in GEOMETRY["cstBobinler"] if coil["cst"] == cst)
    assert COIL_MAP[device]["studio"] == nearest(center, [coil["center"] for coil in CABINET])


@pytest.mark.parametrize("device", range(1, 8))
def test_position_matches_the_ruler_measurement(device):
    """Cetvel çerçevesi: x sağ, y yukarı, z ön. CST: X yükseklik, Y genişlik (+ sol), Z derinlik (+ ön)."""
    mid = (min(c["center"][0] for c in CABINET) + max(c["center"][0] for c in CABINET)) / 2
    seen = [[-c["center"][1], c["center"][0] - mid, c["center"][2]] for c in CABINET]
    assert COIL_MAP[device]["studio"] == nearest(GEOMETRY["cetvel"]["bobinler"][str(device)], seen)


@pytest.mark.parametrize("device", range(1, 8))
def test_flip_is_the_direction_difference_at_phase_zero(device):
    cst = CALIBRATION["esleme_gercek_cst"][str(device)]
    real = [CALIBRATION["isaret"][device - 1] * v for v in CALIBRATION["eylul_ref_yon_cst"][str(cst)]]
    coil = CABINET[COIL_MAP[device]["studio"] - 1]
    positive = [coil["sign"] if axis == coil["axis"] else 0 for axis in "xyz"]
    dot = sum(a * b for a, b in zip(real, positive))
    assert abs(dot) == 1, "bobin ekseni kalibrasyondaki yönle aynı doğrultuda değil"
    assert COIL_MAP[device]["flip"] is (dot < 0)


def test_current_examples_come_from_the_product_model():
    """Örnekler (tepe akım, en dik eğim) üründeki R–L dalgasından; model ya da sabitler değişirse örnek dosyası bayatlar ve KIRMIZI olur."""
    from pemf_ai.focus.field import rl_dalga_bicimi

    fixture = _json(FIXTURE)
    rl, drive = CALIBRATION["rl"], fixture["drive"]
    assert drive == {"volt": rl["V"], "ohm": rl["R_ohm"], "henry": rl["L_mH"] / 1000, "decay": rl["sonum_kati"]}
    assert {(row["bipolar"], row["frequency"]) for row in fixture["rows"]} >= {(True, 50), (False, 50), (True, 300)}
    for bipolar, frequency in sorted({(row["bipolar"], row["frequency"]) for row in fixture["rows"]}):
        rows = [row for row in fixture["rows"] if (row["bipolar"], row["frequency"]) == (bipolar, frequency)]
        _, peaks = rl_dalga_bicimi([row["duty"] for row in rows], bipolar, rl["V"], rl["R_ohm"], rl["L_mH"], frequency,
                                   rl["sonum_kati"], n_kayit=1000, tepe_dondur=True)  # fmt: skip
        assert [row["peak"] for row in rows] == pytest.approx([float(peak) for peak in peaks], rel=1e-4), (
            bipolar,
            frequency,
        )
        wave, peaks = rl_dalga_bicimi([row["duty"] for row in rows], bipolar, rl["V"], rl["R_ohm"], rl["L_mH"], frequency,
                                      rl["sonum_kati"], n_kayit=4000, n_ince=4000, periyot=6, tepe_dondur=True)  # fmt: skip
        steps = np.abs(np.diff(wave, axis=1)).max(axis=1) * np.asarray(peaks) * frequency * 4000
        assert [row["slope"] for row in rows] == pytest.approx(steps.tolist(), rel=1e-3), (bipolar, frequency)
