# -*- coding: utf-8 -*-
"""S-KT1d.4 (istem 110 R1 · Y425) — "Bobin Ayarlarıyla Başlat"ta 0 Hz ile PARK edilen bobinin kart süresi seans süresini UZATMAZ.

ÖLÇÜLEN KUSUR (KT1d raporu, bilgi): seans süresi kapsamdaki bobinlerin EN UZUN kart süresiydi — park bobin (0 Hz = o bobin için STOP,
A-05 · KT1d) de sayılıyordu: park bobin 5 dk, sürülen bobin 2 dk → seans 5 dk, son 3 dk HİÇBİR bobin sürülmeden "aktif" (süre bekçisi,
kayıt, canlı kart ve geçmiş 5 dk der). Düzeltme: süre hesabında park bobin sayılmaz; hepsi park ise seans zaten geri alınır (KT1d3).
Kapı: GERÇEK `/api/session/start` + GERÇEK `HardwareController` (kayıtçı kuyruk) + tmp tedavi DB'si (KT1b düzeneği). Sahte: MQTT + saat.
"""

from __future__ import annotations

import pytest
from test_KT1b_iki_baslat_bobin_basina_sure_Y402 import (  # noqa: F401 — düzenek (fikstür) paylaşılır
    _BOBINLER,
    _govde,
    ortam,
)


def _satir(b: int, frekans: float, dk: int) -> dict:
    return {"coil_id": b, "frequency": frekans, "duty": 25, "phase": 0, "duration_minutes": dk}


def test_KRITIK_park_bobinin_uzun_karti_seans_suresini_UZATMAZ(ortam):  # noqa: F811
    o = ortam
    b1, b2 = _BOBINLER[:2]
    r = o.c.post(
        "/api/session/start", json=_govde([b1, b2], [_satir(b1, 100, 2), _satir(b2, 0, 5)], duration_minutes=5)
    )
    assert r.status_code == 200, r.text[:300]
    assert o.api._active_session["duration_minutes"] == 2, "park (0 Hz) bobinin 5 dk'lık kartı seansı uzattı"


def test_KARSIT_surulen_bobinlerin_EN_UZUNU_seans_suresi_kalir(ortam):  # noqa: F811
    o = ortam
    b1, b2, b3 = _BOBINLER[:3]
    satirlar = [_satir(b1, 100, 2), _satir(b2, 147, 4), _satir(b3, 0, 9)]
    r = o.c.post("/api/session/start", json=_govde([b1, b2, b3], satirlar, duration_minutes=9))
    assert r.status_code == 200, r.text[:300]
    assert o.api._active_session["duration_minutes"] == 4


@pytest.mark.parametrize("ust_satir_hz", [0, 100])
def test_KARSIT_listede_olmayan_bobin_UST_SATIRIN_frekansiyla_park_sayilir_ya_da_surulur(ortam, ust_satir_hz):  # noqa: F811
    """Satırı olmayan bobin üst satırın değerini alır (KT1): üst satır 0 Hz → o bobin de park (süresi sayılmaz)."""
    o = ortam
    b1, b2 = _BOBINLER[:2]
    r = o.c.post(
        "/api/session/start",
        json=_govde([b1, b2], [_satir(b1, 100, 3)], frequency=ust_satir_hz, duration_minutes=8),
    )
    assert r.status_code == 200, r.text[:300]
    assert o.api._active_session["duration_minutes"] == (3 if ust_satir_hz == 0 else 8)
