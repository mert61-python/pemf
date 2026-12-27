# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""BI2 · BI-A3 (istem 94 bağımsız inceleme) — "Parametreleri Uygula" (`/api/coil/batch`) bobin başına 0 Hz → bobin DURUR ve
koşu kaydı KAPANIR.

ÖLÇÜLEN HATA (BI1, `4fb5187f`): arayüz frekansı SINIRLAMAZ (`therapyLimits` — sahip kararı) → seans sürerken bobin kartına 0
yazılıp "Parametreleri Uygula" → `/api/coil/batch` `start: true` + `bobin_parametreleri[b].frequency = 0`. 0 Hz denetimi yalnız
GÖVDE `freq`'ine bakıyordu: `update_coil` 0 Hz'i bobin için STOP yapar (A-05) ve False döner, ama `payload.start` True olduğundan
`_finish_coil_run` ÇAĞRILMAZDI → bobin durmuş, koşu kaydı seans sonuna dek AÇIK → geçmiş / PDF bobini seans boyu sürülmüş
gösterir (D1.68 sınıfı).

Düzenek KT1 kapısıyla AYNI: GERÇEK `/api/session/start` + `/api/coil/batch` + GERÇEK `HardwareController` (kayıtçı kuyruk) + tmp
tedavi DB'si (koşu kayıtları).
"""

from __future__ import annotations

import time

from pemf_testkit.ortak.KT1_seans_bobin_basina_parametre_TEK_paket_Y395 import (  # noqa: F401  aynı düzenek
    _BOBINLER,
    _govde,
    ortam,
)


def _acik_kosular(db) -> set:
    with db._get_connection() as conn:
        return {
            int(r[0])
            for r in conn.execute("SELECT coil_id FROM session_coil_runs WHERE ended_epoch IS NULL").fetchall()
        }


def _bekle(kosul, s=3.0):
    son = time.monotonic() + s
    while time.monotonic() < son:
        if kosul():
            return True
        time.sleep(0.05)
    return kosul()


def test_BI2_A3_batch_bobin_basina_SIFIR_HZ_bobin_durur_KOSU_KAYDI_KAPANIR(ortam):
    api, hc, db, c, _y = ortam
    b1, b2 = _BOBINLER[0], _BOBINLER[1]
    assert c.post("/api/session/start", json=_govde([b1, b2])).status_code == 200
    assert _bekle(lambda: _acik_kosular(db) >= {b1, b2}), _acik_kosular(db)
    r = c.post(
        "/api/coil/batch",
        json={"coil_ids": [b1, b2], "freq": 100, "duty": 25, "phase": 0, "duration": 300, "start": True,
              "bobin_parametreleri": [{"coil_id": b1, "frequency": 0, "duty": 25, "phase": 0},
                                      {"coil_id": b2, "frequency": 100, "duty": 25, "phase": 0}]},
    )  # fmt: skip
    assert r.status_code == 200, r.text[:300]
    assert hc.coils_state[b1]["is_running"] is False, "0 Hz bobin durmadı"  # donanım: park edildi (A-05)
    assert hc.coils_state[b2]["is_running"] is True
    # koşu kaydı donanımla tutarlı: duran bobinin kaydı kapanır, süren bobininki açık kalır
    assert _bekle(lambda: b1 not in _acik_kosular(db), 2.0), f"durmuş bobin {b1} koşu kaydı AÇIK: {_acik_kosular(db)}"
    assert b2 in _acik_kosular(db), "0 Hz OLMAYAN bobinin koşu kaydı kapanmamalı"


def test_BI2_A3_KARSIT_bobin_basina_SIFIR_OLMAYAN_frekans_kaydi_KAPATMAZ(ortam):
    """Karşıt: bobin başına değerler 0 değil → iki bobin de sürer, iki kayıt da AÇIK (yeni kol yalnız tam 0 Hz'de)."""
    api, hc, db, c, _y = ortam
    b1, b2 = _BOBINLER[0], _BOBINLER[1]
    assert c.post("/api/session/start", json=_govde([b1, b2])).status_code == 200
    assert _bekle(lambda: _acik_kosular(db) >= {b1, b2}), _acik_kosular(db)
    r = c.post(
        "/api/coil/batch",
        json={"coil_ids": [b1, b2], "freq": 100, "duty": 25, "phase": 0, "duration": 300, "start": True,
              "bobin_parametreleri": [{"coil_id": b1, "frequency": 120, "duty": 25, "phase": 0},
                                      {"coil_id": b2, "frequency": 100, "duty": 25, "phase": 0}]},
    )  # fmt: skip
    assert r.status_code == 200, r.text[:300]
    assert hc.coils_state[b1]["is_running"] is True and hc.coils_state[b2]["is_running"] is True
    time.sleep(0.3)
    assert _acik_kosular(db) >= {b1, b2}, _acik_kosular(db)


def test_BI2_A3_TABAN_govde_SIFIR_HZ_yolu_kaydi_kapatir(ortam):
    """Taban: gövde frekansı 0 Hz (eski yol) → batch STOP olarak işler, kayıt kapanır."""
    api, hc, db, c, _y = ortam
    b1 = _BOBINLER[0]
    assert c.post("/api/session/start", json=_govde([b1])).status_code == 200
    assert _bekle(lambda: b1 in _acik_kosular(db))
    r = c.post(
        "/api/coil/batch", json={"coil_ids": [b1], "freq": 0, "duty": 25, "phase": 0, "duration": 300, "start": True}
    )
    assert r.status_code == 200 and hc.coils_state[b1]["is_running"] is False
    assert _bekle(lambda: b1 not in _acik_kosular(db), 2.0), _acik_kosular(db)
