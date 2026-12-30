# Author: mertaygn, cglrgrkn
"""Y816 (2.4.5) — Studio'nun bobin kazançları (`coil-map.json` `gain`) kayıtlı tezgâh ölçümleriyle tutar.

Studio ideal bobinin formülüyle hesaplar; kazanç onu AI Pro'nun ölçümle ayarlı alanına getirir. Ölçüm: `ta2_meas.csv` (297 MLX satırı, AI Pro
kalibrasyonunun kabul verisi). Ölçüm modeli `test_R1d_Y529_field_calib_MLX_accept.py` ile aynı: gürültü payı κ·h, ısınma çarpanı, ürünün dalgası.
"""

from __future__ import annotations

import csv
import json

import numpy as np
import pytest
from scipy.special import ellipe, ellipk

from pemf_testkit import kok

ROOT = kok()
STUDIO = ROOT / "frontend" / "dema-simulator"
KAPPA = 0.8434
COILS = range(7)


def _ring(cabinet, coil, p):
    """İnce halka, 1 A: noktadaki alan (mT, kabin eksenleri)."""
    n = "xyz".index(coil["axis"])
    u, w = (n + 1) % 3, (n + 2) % 3
    d, R = p - np.array(coil["center"], float), cabinet["radius"]
    rho, z = max(np.hypot(d[u], d[w]), 1e-9), d[n]
    outer, inner = (R + rho) ** 2 + z * z, (R - rho) ** 2 + z * z
    K, E = ellipk(1 - inner / outer), ellipe(1 - inner / outer)
    scale = coil["sign"] * cabinet["turns"] * 0.2 / np.sqrt(outer)
    B = np.zeros(3)
    B[n] = scale * (K + (R * R - rho * rho - z * z) / inner * E)
    radial = scale * z / rho * (-K + (R * R + rho * rho + z * z) / inner * E)
    B[u], B[w] = radial * d[u] / rho, radial * d[w] / rho
    return B


@pytest.fixture(scope="module")
def bench():
    from pemf_ai.focus.field import AlanModeli, backend_to_olcum

    calibration = json.loads((ROOT / "backend/server/tests/data/focus_calib_r1d_v13.json").read_text("utf-8"))
    cabinet = json.loads((STUDIO / "upstream/model/cabinet.json").read_text("utf-8"))
    coils = sorted(json.loads((STUDIO / "src/coil-map.json").read_text("utf-8"))["coils"], key=lambda c: c["device"])
    amps = [row[-1] for row in calibration["duty_egrisi_olcum"]["tepe_akim_A"]]
    with open(ROOT / "backend/ai/tests/fixtures/ta2/ta2_meas.csv", encoding="utf-8") as stream:
        rows = list(csv.DictReader(stream, delimiter=";"))
    models, ideal, waves, noise, duty = {}, [], [], [], []
    for row in rows:
        key = float(row["f_hz"]), int(row["kip_maskesi"])
        if key not in models:
            models[key] = AlanModeli(calibration, f_hz=key[0], bipolar=[False] * 7 if key[1] == 0x7F else None)
        point = models[key].olcum_to_cst(backend_to_olcum([float(row[f"P_{e}"]) for e in "xyz"]))
        ideal.append(np.stack([(-1 if c["flip"] else 1) * a * _ring(cabinet, cabinet["coils"][c["studio"] - 1], point) for c, a in zip(coils, amps)], 1))  # fmt: skip
        d, phase = (np.array([float(row[f"{name}{c + 1}"]) for c in COILS]) for name in ("duty", "faz"))
        reverse = np.abs(np.mod(phase - (d.max() - d) * 360, 360) - 180) < 90
        waves.append(models[key]._td_dalga(np.where(reverse, -d, d), True))
        noise.append([KAPPA * float(row[f"h_{e}"]) for e in "xyz"])
        duty.append(d)
    measured, warm = (np.array([float(row[name]) for row in rows]) for name in ("mlx_mT", "isi"))
    ideal, waves, noise, duty = map(np.array, (ideal, waves, noise, duty))

    def ratio(gain):
        """ölçüm ÷ Studio, satır başına"""
        field = np.abs(np.einsum("nij,njk->nik", ideal * np.asarray(gain), waves)).max(2)
        return measured / (np.linalg.norm(field + noise, axis=1) * warm)

    return ratio, [c["gain"] for c in coils], duty


def test_gain_brings_studio_to_the_bench_measurements(bench):
    ratio, gain, duty = bench
    error = np.abs(ratio(gain) - 1)
    assert np.median(error) <= 0.075 and np.mean(error <= 0.10) >= 0.6, (np.median(error), np.mean(error <= 0.10))
    alone = (duty > 0).sum(1) == 1
    for c in COILS:  # ±%10; bobin 2 zayıf alanda %10,7 (0,3 mT üstünde tutuyor)
        middle = np.median(ratio(gain)[alone & (duty[:, c] > 0)])
        assert abs(middle - 1) <= (0.12 if c == 1 else 0.10), f"bobin {c + 1}: ölçüm ÷ Studio {middle:.3f}"


def test_ideal_coils_or_the_unshifted_first_coil_do_not_pass(bench):
    ratio, gain, _duty = bench
    assert np.median(np.abs(ratio([1.0] * 7) - 1)) > 0.12
    assert np.median(np.abs(ratio([0.673, *gain[1:]]) - 1)) > 0.09  # AI Pro'nun bobin 1 ötelemesi sayılmazsa
