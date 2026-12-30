# Author: mertaygn, cglrgrkn
"""2.4.5 S (Y812-3 · Y816) — Simülasyon sekmesi: cihazdaki bobin numarası ↔ Studio sahnesindeki bobin + yön + ölçüm kazancı; doluluktan akım.

Tek tablo `frontend/dema-simulator/src/coil-map.json`. Buradaki kapı tabloyu üç bağımsız kaynaktan yeniden hesaplar ve karşılaştırır:
  * ODAK kalibrasyonu (`esleme_gercek_cst`, `isaret`, `eylul_ref_yon_cst`) — hangi bobin nerede ve faz 0'da alanı hangi yöne,
  * dijital ikizin geometrisi (`coil_geometry.json`: CST merkezleri + sahibin cetvel ölçüsü),
  * hocanın kabin modeli (`upstream/model/cabinet.json`: merkez, eksen, artı akım yönü).
Kazanç (`gain`) = AI Pro'nun ölçümle ayarlı alanı ÷ hocanın ideal bobin alanı, aynı akımda, kedinin içinde; burada ürünün alan modelinden
yeniden hesaplanır. Kayıtlı tezgâh ölçümleriyle sınama: `test_studio_gain_bench.py`.
Akım, AI Pro'nun ölçülmüş doluluk eğrisidir (`src/drive-curve.json`): tablo kalibrasyonla birebir, örnekler ürünün alan modelinden
(`AlanModeli`). Örnek dosyası burada Python'dan, `tests/live-current.test.ts` içinde TypeScript'ten denetlenir.
"""

from __future__ import annotations

import json
import math

import numpy as np
import pytest
from scipy.special import ellipe, ellipk

from pemf_testkit import kok

KOK = kok()
STUDIO = KOK / "frontend" / "dema-simulator"
FIXTURE = STUDIO / "tests" / "peak-current.json"


def _json(path):
    return json.loads(path.read_text(encoding="utf-8"))


CALIBRATION = _json(KOK / "backend" / "server" / "tests" / "data" / "focus_calib_r1d_v13.json")
GEOMETRY = _json(KOK / "backend" / "ai" / "src" / "pemf_ai" / "focus" / "data" / "coil_geometry.json")
STUDIO_CABINET = _json(STUDIO / "upstream" / "model" / "cabinet.json")
CABINET = STUDIO_CABINET["coils"]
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


def points_inside_the_cat(step=8.0):
    """Kedi örneğinin içindeki noktalar (mm, kedi çerçevesi); parçalar hocanın kedi dosyasından."""
    axes = [np.arange(low, high, step) for low, high in ((-157, 236), (-267, -47), (-117, 118))]
    grid = np.stack(np.meshgrid(*axes, indexing="ij"), -1).reshape(-1, 3)
    inside = np.zeros(len(grid), bool)
    for _name, kind, parameters, _region in _json(STUDIO / "upstream" / "model" / "cat-sphinx.json")["parts"]:
        if kind == "sphere":
            inside |= np.linalg.norm(grid - parameters[0], axis=1) <= parameters[1]
            continue
        axis, center, span, *radii = ["y", *parameters] if kind == "cone" else parameters
        n = "xyz".index(axis)
        across = [i for i in range(3) if i != n]
        if kind == "spheroid":
            center = np.array(center)
            inside |= ((grid[:, n] - center[n]) / radii[0]) ** 2 + ((grid[:, across] - center[across]) ** 2).sum(
                1
            ) / span**2 <= 1
            continue
        t = (grid[:, n] - span[0]) / (span[1] - span[0])
        radius = radii[0] + (radii[-1] - radii[0]) * t
        inside |= (t >= 0) & (t <= 1) & (np.linalg.norm(grid[:, across] - center, axis=1) <= radius)
    return grid[inside]


def studio_field(coil, points):
    """Hocanın ideal bobini, 1 A: kabin noktalarında (mT, 3 bileşen). İnce halka, kapalı biçim."""
    n = "xyz".index(coil["axis"])
    u, w = (n + 1) % 3, (n + 2) % 3
    d, radius = points - np.array(coil["center"]), STUDIO_CABINET["radius"]
    rho, z = np.maximum(np.hypot(d[:, u], d[:, w]), 1e-9), d[:, n]
    outer, inner = (radius + rho) ** 2 + z**2, (radius - rho) ** 2 + z**2
    K, E = ellipk(1 - inner / outer), ellipe(1 - inner / outer)
    scale = coil["sign"] * 0.2 * STUDIO_CABINET["turns"] / np.sqrt(outer)
    radial = scale * z / rho * (-K + (radius**2 + rho**2 + z**2) / inner * E)
    field = np.empty_like(d)
    field[:, n] = scale * (K + (radius**2 - rho**2 - z**2) / inner * E)
    field[:, u], field[:, w] = radial * d[:, u] / rho, radial * d[:, w] / rho
    return field


def product_model(frequency=None, bipolar=True, table=None):
    from pemf_ai.focus.field import AlanModeli

    return AlanModeli(CALIBRATION, tablo=table, f_hz=frequency, bipolar=None if bipolar else [False] * 7)


def test_calibration_is_the_one_shipped_with_the_ai_models():
    from pemf_ai.focus.field import kalibrasyon_kimligi

    data = KOK / "backend" / "ai" / "src" / "pemf_ai" / "focus" / "data"
    assert (data / f"kal_{kalibrasyon_kimligi(CALIBRATION)}").is_dir(), "kazanç başka bir kalibrasyondan"


def test_gain_brings_every_coil_to_the_ai_pro_field_inside_the_cat():
    """Aynı akımda, Konum 2'deki kedinin içinde (alt bobinlerin üstünde): AI Pro ÷ Studio ortancası bobin başına 1 ± %1 (Y816 sınırı ±%10)."""
    from pemf_ai.focus.field import olcum_to_backend

    model, cat = product_model(), points_inside_the_cat()
    cabinet = np.stack(
        [cat[:, 1] + 115, -cat[:, 0], cat[:, 2]], 1
    )  # hocanın catToCabinet("coils") dönüşümü; kabin = CST çerçevesi
    bench = np.stack(
        [model.yc - cabinet[:, 1], cabinet[:, 0] - model.taban_cst_x + model.taban_y, cabinet[:, 2] - model.zc], 1
    )
    np.testing.assert_allclose(model.olcum_to_cst(bench), cabinet, atol=1e-9)
    field = model.alan(olcum_to_backend(bench))
    for device, row in COIL_MAP.items():
        ampere = CALIBRATION["duty_egrisi_olcum"]["tepe_akim_A"][device - 1][-1]
        ai_pro = field[:, :, device - 1] / ampere
        ideal = studio_field(CABINET[row["studio"] - 1], cabinet) * (-1 if row["flip"] else 1)
        ratio = np.linalg.norm(ai_pro, axis=1) / (row["gain"] * np.linalg.norm(ideal, axis=1))
        assert np.median(ratio) == pytest.approx(1, abs=0.01), f"bobin {device}: AI Pro ÷ Studio {np.median(ratio):.3f}"
        cosine = (ai_pro * ideal).sum(1) / np.linalg.norm(ai_pro, axis=1) / np.linalg.norm(ideal, axis=1)
        assert np.median(cosine) > 0.98, f"bobin {device}: yön ayrı"


def test_duty_curve_is_the_calibrated_one():
    curve = _json(STUDIO / "src" / "drive-curve.json")
    native, turned = CALIBRATION["duty_egrisi_olcum"], CALIBRATION["duty_egrisi_olcum_tek"]
    assert curve["frequency"] == CALIBRATION["rl"]["f_hz"]
    assert curve["duty"] == native["duty"] == turned["duty"]
    assert curve["native"] == native["tepe_akim_A"]
    assert curve["unipolar"] == turned["tepe_akim_A"][:5]
    assert curve["unipolarDecay"] == turned["sonum_kati_tek"]
    assert curve["correction"] == {key: row[:5] for key, row in turned["frek_duzeltme"].items()}


def current_examples():
    """(bobin, çift yönlü, frekans, doluluk) → ürünün alan modelindeki tepe akım (A) ve en dik eğim (A/sn)."""
    rl, rows = CALIBRATION["rl"], []
    for device, bipolar in ((1, True), (3, False), (6, False)):
        ampere = CALIBRATION["duty_egrisi_olcum"]["tepe_akim_A"][device - 1][-1]
        turned = not bipolar and device <= 5
        decay = CALIBRATION["duty_egrisi_olcum_tek"]["sonum_kati_tek"] if turned else rl["sonum_kati"]
        for frequency in (10, 50, 76, 100, 300):
            model = product_model(frequency, not turned, table={"kimlik": "tablosuz"})
            duties = (0.05, 0.17, 0.5)
            for duty, slope in zip(duties, steepest(duties, bipolar, frequency, decay), strict=True):
                peak = float(model.genlik([duty] * 7)[device - 1]) * ampere
                rows.append((device, bipolar, frequency, duty, peak, float(slope) * peak))
    return rows


def steepest(duties, bipolar, frequency, decay):
    """Tepesi 1 olan dalganın en dik eğimi (1/sn), ürünün dalga biçiminden; örnek aralığı en çok 6,25 µs (kenar %0,3 içinde)."""
    from pemf_ai.focus.field import rl_dalga_bicimi

    rl = CALIBRATION["rl"]
    count = max(2000, round(160_000 / frequency))
    wave = rl_dalga_bicimi(duties, bipolar, rl["V"], rl["R_ohm"], rl["L_mH"], frequency, decay, count, count, 6)
    return np.abs(np.diff(wave, axis=1)).max(axis=1) * frequency * count


def test_current_examples_come_from_the_product_model():
    """Örnekler (tepe akım, en dik eğim) ürünün alan modelinden; eğri, sabitler ya da frekans kuralı değişirse örnek dosyası bayatlar."""
    fixture, rl = _json(FIXTURE), CALIBRATION["rl"]
    drive = {"volt": rl["V"], "ohm": rl["R_ohm"], "henry": rl["L_mH"] / 1000, "decay": rl["sonum_kati"]}
    assert fixture["drive"] == drive
    for row, expected in zip(fixture["rows"], current_examples(), strict=True):
        assert (row["device"], row["bipolar"], row["frequency"], row["duty"]) == expected[:4]
        assert (row["peak"], row["slope"]) == pytest.approx(expected[4:], rel=1e-4), expected[:4]
