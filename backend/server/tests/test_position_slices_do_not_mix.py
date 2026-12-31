# -*- coding: utf-8 -*-
"""BG6: seans içinde kabin sensörü taşınınca iki konumun ölçümü birbirine karışmaz.

Telemetri dakikada bir ortalama satırı yazar. Sensör 40. saniyede taşınınca o dakikanın satırı iki konumun ortasıydı ve YENİ konuma
yazılıyordu: A = 1 mT, B = 3 mT iken "B" 2 mT civarı görünüyordu."""

from __future__ import annotations

import time

import pytest


@pytest.fixture
def o(monkeypatch, tmp_path):
    from pemf_backend.api import history_router

    from pemf_testkit import ai_pro_rig as ap
    from pemf_testkit.recorder_hardware import gercek_hc

    o = ap.kur(monkeypatch, tmp_path)
    o.api.app.dependency_overrides[history_router.get_db] = lambda: o.db
    try:
        with gercek_hc() as hc:
            monkeypatch.setattr(o.api.state, "hardware", hc)
            o.hc = hc
            yield o
            o.c.post("/api/session/stop")
    finally:
        o.api.app.dependency_overrides.pop(history_router.get_db, None)
        o.air._ai_loop_active = False
        o.geri()


def _measure(o, mt: float, n: int = 10) -> None:
    """Kabin sensörü `n` kez `mt` ölçtü: dakika toplayıcısına, telemetri döngüsünün yazdığı gibi."""
    from pemf_backend.cabin.cabin_sensor import MLX_KANALI

    with o.api._minute_acc_lock:
        acc = o.api._minute_acc.setdefault(
            MLX_KANALI,
            {
                "n": 0,
                "t_sum": 0.0,
                "i_sum": 0.0,
                "b_sum": 0.0,
                "amb_sum": 0.0,
                "t_n": 0,
                "i_n": 0,
                "b_n": 0,
                "amb_n": 0,
            },
        )
        acc["n"] += n
        acc["b_n"] += n
        acc["b_sum"] += n * mt


def test_moving_the_sensor_mid_minute_keeps_both_positions_clean(o, monkeypatch):
    from pemf_backend.cabin import sensor_pos as sk

    monkeypatch.setattr(sk, "nokta_tahmini", lambda P, b: None)
    body = {"coil_ids": [1], "frequency": 100, "duty": 40, "phase": 0, "duration_minutes": 5, "mode": "Manuel"}
    assert o.c.post("/api/session/start", json={**body, "patient_name": "Boncuk"}).status_code == 200
    with o.api._session_lock:
        sid = o.api._active_session["db_session_id"]
    move = "/api/session/sensor_konumu"
    # Sensör konum girilmeden de ölçer; ölçmese yavaş makinede (> 1 sn) ilk konumun satırı seans başından başlamış sayılır.
    # Beklemeler: girişler Windows saatinin aynı adımına (15,6 ms) düşmesin.
    _measure(o, 9.0)
    time.sleep(0.05)
    assert o.c.post(move, json={"solCm": 10, "onCm": 10, "yukseklikCm": 2}).status_code == 200
    _measure(o, 1.0)
    time.sleep(0.05)
    assert o.c.post(move, json={"solCm": 30, "onCm": 20, "yukseklikCm": 2}).status_code == 200
    _measure(o, 3.0, n=4)
    time.sleep(0.05)
    assert o.c.post("/api/session/stop").status_code == 200
    slices = {s["sol_cm"]: s for s in o.c.get(f"/api/history/{sid}/details").json()["konum_dilimleri"] if s["sol_cm"]}
    assert (slices[10.0]["ortalama_mt"], slices[10.0]["olcum_sayisi"]) == (1.0, 1)
    assert (slices[30.0]["ortalama_mt"], slices[30.0]["olcum_sayisi"]) == (3.0, 1), "son kısmi dakika kayboldu"


def _row(ts, mt, n=60, coil="6"):
    return {"coil_id": coil, "sample_ts": ts, "magnetic_field_mt": mt, "sample_count": n}


def test_a_row_that_spans_the_move_belongs_to_neither_position():
    """2.4.4 öncesi kayıt: satır 60. saniyede yazıldı, sensör 40.'da taşındı → iki konuma da yazılmaz."""
    from pemf_backend.cabin.sensor_pos import _dilim_ornekleri

    rows = [_row(120, 3.0), _row(60, 2.0)]  # sıra veritabanına bağlı değil
    assert _dilim_ornekleri(rows, 0, 0, 40, False) == []
    assert _dilim_ornekleri(rows, 0, 40, 200, True) == [(3.0, 60.0)]


def test_only_readable_cabin_sensor_rows_count():
    from pemf_backend.cabin.sensor_pos import _dilim_ornekleri

    rows = [
        _row(10, 9.0, coil="1"),
        _row(None, 9.0),
        _row(20, None),
        _row(30, 1.0, n=None),
        _row(40, 2.0, n=0),
        _row(210, 4.0, n=5),
    ]
    assert _dilim_ornekleri(rows, 0, 0, 200, False) == [(1.0, 1.0), (2.0, 1.0)]
    # bitişten hemen sonra yazılan son kısmi satır, son dilimindir; penceresi taşan satır girmez
    assert _dilim_ornekleri([_row(195, 5.0), *rows[-1:]], 0, 100, 200, True) == [(5.0, 60.0), (4.0, 5.0)]


def test_a_short_last_row_weighs_as_much_as_it_measured():
    from pemf_backend.cabin.sensor_pos import _ort

    assert _ort([1.0, 3.0], [30.0, 10.0]) == 1.5
    assert _ort([1.0, 3.0]) == 2.0
    assert _ort([]) is None
