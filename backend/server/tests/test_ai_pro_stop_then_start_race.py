# -*- coding: utf-8 -*-
"""2.4.5 Y-4: Durdur'dan hemen sonra Başlat — geç kalan ESKİ başlatma YENİ seansın üstüne yazmaz.

🔴 `start_ai_session` satırını açtıktan sonra (DB yazımı) oturumu KOŞULSUZ kuruyordu. O arada Durdur + yeni Başlat geldiyse yeni seansın
kaydı (kimlik, bobinler, süre) eskisiyle eziliyor, `/start` sonra "bayat" deyip oturumu kapatıyordu → yeni seansın bobinleri süre bekçisi
ve kayıt olmadan sürüyordu. ÖLÇÜT: nesil oturum kilidi ALTINDA, yazmadan önce denetlenir; eski başlatma 409, satırı "İptal Edildi"."""

from __future__ import annotations

import pytest

from pemf_testkit import ai_pro_rig as ap
from pemf_testkit.kd_calibration_helper import (
    odak_tahminci,  # noqa: F401 — kedi önerisi ODAK'tan; sahte plan
)
from pemf_testkit.shared.ai_pro_session_tied_to_patient_closed_E15_E07 import (
    _taze_lokalizasyon,
    o,  # noqa: F401
)


def status_of(o, sid):
    with o.db._get_connection() as c:
        return c.execute("SELECT session_status, ended_epoch FROM treatment_sessions WHERE id = ?", (sid,)).fetchone()


def start_while(o, monkeypatch, event):
    """Öner → onayla → `/start`; `event` seans satırı yazılırken olur. → (yanıt, bu başlatmanın satırı)."""
    rows, write = [], o.db.start_session

    def slow_write(*a, **k):
        rows.append(write(*a, **k))
        if len(rows) == 1:
            event()
        return rows[-1]

    monkeypatch.setattr(o.db, "start_session", slow_write)
    _taze_lokalizasyon(o.air)
    pid = o.c.post("/api/ai/pro/propose", json={"organ_id": 2, "duration_minutes": 5}).json()["proposalId"]
    r = o.c.post("/api/ai/pro/approve", json={"proposal_id": pid, "operator_email": "hekim@test.local"})
    assert r.status_code == 200, r.text
    return o.c.post("/api/ai/pro/start", json={"proposal_id": pid}), rows[0]


@pytest.mark.parametrize("new_kind", ["ai_pro", "manual"])
def test_CRITICAL_a_late_old_start_does_not_overwrite_the_new_session(o, monkeypatch, new_kind):  # noqa: F811
    from pemf_backend.ai import ai_pro_drive_accounting as acc

    seen = {}

    def stop_then_new_session():
        o.air.stop_ai_pro()
        new = {"session_id": "yeni-seans", "db_session_id": 987654, "coil_ids": [1, 2]}
        ap.muhurlu_seans_yaz(o.api, onay_kimligi="yeni-onay", **new)
        if new_kind == "manual":
            with o.api._session_lock:
                o.api._active_session.update(tur=None, onay_kimligi=None, mode="Manuel")
        acc.basla(987654)
        acc.surdu(987654)
        with o.api._session_lock:
            seen.update(o.api._active_session)

    r, old_row = start_while(o, monkeypatch, stop_then_new_session)
    assert r.status_code == 409, r.text
    with o.api._session_lock:
        now = dict(o.api._active_session)
    assert now == seen, "yeni seansın kaydı eski başlatmayla ezildi"
    assert acc.surdu_mu(987654) is True, "yeni seansın süre sayacı sıfırlandı"
    status, ended = status_of(o, old_row)
    assert (status, bool(ended)) == ("cancelled", True), "başlamayan seans Geçmiş'te açık kaldı"
    assert o.air._ai_loop_active is False


def test_the_new_session_keeps_its_time_when_the_stop_comes_after_registration(o, monkeypatch):  # noqa: F811
    """Eski başlatma oturumu kurdu, `/start` dönmeden Durdur + yeni Başlat: süre sayacı YENİ seansın satırında sıfırlanmaz."""
    from pemf_backend.ai import ai_pro_drive_accounting as acc

    register = o.api.start_ai_session

    def then_stop_and_new(*a, **k):
        out = register(*a, **k)
        o.air.stop_ai_pro()
        ap.muhurlu_seans_yaz(o.api, onay_kimligi="yeni-onay", session_id="yeni-seans", db_session_id=987655)
        acc.basla(987655)
        acc.surdu(987655)
        return out

    monkeypatch.setattr(o.api, "start_ai_session", then_stop_and_new)
    r, _row = start_while(o, monkeypatch, lambda: None)
    assert r.status_code == 409, r.text
    assert acc.surdu_mu(987655) is True
    assert o.api._active_session["session_id"] == "yeni-seans" and o.api._active_session["is_active"] is True


def test_an_undisturbed_start_still_registers_the_session(o, monkeypatch):  # noqa: F811
    r, row = start_while(o, monkeypatch, lambda: None)
    assert r.status_code == 200, r.text
    assert o.api._active_session["is_active"] is True and o.api._active_session["db_session_id"] == row
