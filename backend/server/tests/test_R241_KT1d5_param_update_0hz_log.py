# -*- coding: utf-8 -*-
"""S-KT1d.5 (istem 110 R1 · Y425) — `/session/parametre_guncelle`'ye tam 0 Hz gelirse kart + değişiklik kaydı "0" yazar ("1" DEĞİL).

ÖLÇÜLEN KUSUR (KT1d raporu): bizim arayüz 0 Hz'i artık parametre güncellemesine göndermez (bobini durdurur), ama BAŞKA bir istemci
gönderirse kayıt protokol tabanıyla (`normalize_frequency_hz`, 1 Hz — Ö.4-Y9 TAŞIYICI, KALIR) "1 Hz" yazıyordu. Oysa tam 0 Hz bobin
için STOP'tur (A-05 · `sifir_hz_durdurma_mi`): telde 1 Hz sürüş YOK → kayıt "1 Hz" uygulanmamış bir doz yazar.
Kapı: GERÇEK uçlar + GERÇEK `HardwareController` + tmp tedavi DB'si (D1.99 düzeneği). Sıfır olmayan değerlerde taban AYNEN (karşıt).
"""

from __future__ import annotations

import pytest

from pemf_testkit.shared.record_stores_value_sent_hardware import (  # noqa: F401 — düzenek (fikstür) paylaşılır
    _B1,
    _seans,
    ortam,
)


def _degisiklik_frekanslari(db, sid) -> list[float]:
    with db._get_connection() as conn:
        satirlar = conn.execute(
            "SELECT parameter_name, parameter_value FROM session_parameters WHERE session_id=? AND parameter_name LIKE ?",
            (sid, "degisiklik_frekans_hz@%"),
        ).fetchall()
    return [float(v) for _k, v in satirlar]


@pytest.mark.parametrize(("istek", "beklenen"), [(0, 0.0), (0.0, 0.0), (0.5, 1.0), (-5, 1.0), (30000, 25000.0)])
def test_KRITIK_tam_0_Hz_kayit_0_sifir_olmayan_protokol_tabani_AYNEN(ortam, istek, beklenen):  # noqa: F811
    api, _hc, db, c = ortam
    _seans(c, 100, 30)
    with api._session_lock:
        sid = api._active_session.get("db_session_id")
    r = c.post("/api/session/parametre_guncelle", json={"frequency": istek, "coil_ids": [_B1]})
    assert r.status_code == 200 and r.json().get("kayda_yazildi") is True, r.text[:200]
    assert _degisiklik_frekanslari(db, sid) == [pytest.approx(beklenen)], f"{istek} Hz isteği kayda yanlış girdi"
    with api._live_state_lock:
        kart = api._live_state["activeTreatment"]["frequencyHz"]
    assert kart == pytest.approx(beklenen)


def test_KARSIT_frekanssiz_guncelleme_frekans_KAYDI_ve_KARTI_DEGISTIRMEZ(ortam):  # noqa: F811
    api, _hc, db, c = ortam
    _seans(c, 100, 30)
    with api._session_lock:
        sid = api._active_session.get("db_session_id")
    r = c.post("/api/session/parametre_guncelle", json={"duty": 40, "coil_ids": [_B1]})
    assert r.status_code == 200 and r.json().get("kayda_yazildi") is True, r.text[:200]
    assert _degisiklik_frekanslari(db, sid) == []
    with api._live_state_lock:
        assert api._live_state["activeTreatment"]["frequencyHz"] == pytest.approx(100.0)
