# -*- coding: utf-8 -*-
"""2.4.5 #A09: duraklatma göründüğü anda «Bitir» denirse durma nedeni kayda yine yazılır.

🔴 Kayıp STOP'u önce duraklatmayı kurar (panel onu görür), sonra bobinleri durdurur, EN SON nedeni süre sayacına yazar. Operatör o < 0,1 sn'de
«Bitir» derse seans nedensiz kapanıyordu (`durdurma_nedeni` boş; süre, durum, doz doğru). ÖLÇÜT: neden STOP'tan SONRA, duraklatmanın
nedeninden tamamlanır; STOP'un sırası ve sayısı değişmez; operatörün kendi durdurmasına neden uydurulmaz."""

from __future__ import annotations

import time

import pytest

from pemf_testkit.kd_calibration_helper import (
    odak_tahminci,  # noqa: F401 — kedi önerisi ODAK'tan; sahte plan
)
from pemf_testkit.shared.ai_pro_session_tied_to_patient_closed_E15_E07 import (
    _taze_lokalizasyon,
    o,  # noqa: F401
)


def running_session(o):
    from pemf_backend.ai import ai_pro_drive_accounting as acc

    _taze_lokalizasyon(o.air)
    pid = o.c.post("/api/ai/pro/propose", json={"organ_id": 2, "duration_minutes": 5}).json()["proposalId"]
    assert o.c.post("/api/ai/pro/approve", json={"proposal_id": pid, "operator_email": "a@b.c"}).status_code == 200
    assert o.c.post("/api/ai/pro/start", json={"proposal_id": pid}).status_code == 200
    sid = o.api._active_session["db_session_id"]
    acc.surdu(sid)
    return sid


def finish(o, sid):
    from pemf_backend.common import off_loop_write

    o.air.stop_ai_pro()
    assert off_loop_write.bosalt(5.0)
    d = o.db.get_session_details(sid)
    p = {k: v.get("value") for k, v in (d.get("parameters") or {}).items()}
    return d["session_status"], p.get("durdurma_nedeni"), p.get("kapanis_nedeni")


@pytest.mark.parametrize(
    "pause, moved, reason",
    [
        ("hedef", False, "hedef_kaybi"),
        ("kamera", False, "hedef_kaybi"),
        ("yavas", False, "olcum_yavas"),
        ("plaka", False, "plaka_dogrulanamadi"),
        ("plaka", True, "plaka_kaydi"),
    ],
)
def test_CRITICAL_finish_in_the_gap_keeps_the_reason(o, monkeypatch, pause, moved, reason):  # noqa: F811
    from pemf_backend.device import estop_latch

    sid = running_session(o)
    if moved:
        monkeypatch.setattr(o.air.ai_pro_hedef, "plaka_engel_plani", lambda _m: {"engel": "plakaKaydi"})
    estop_latch.kayip_nesli_artir(neden=pause)  # duraklatma göründü; bobin STOP'u ve kayıt henüz yok
    assert finish(o, sid) == ("stopped", reason, "operator")


def test_an_operators_own_stop_gets_no_reason(o):  # noqa: F811
    assert finish(o, running_session(o)) == ("stopped", None, None)


def test_a_loss_after_the_finish_is_not_the_reason(o, monkeypatch):  # noqa: F811
    from pemf_backend.device import estop_latch

    sid, stop = running_session(o), o.api._stop_session_coils

    def stop_then_late_loss(*a, **k):
        out = stop(*a, **k)
        time.sleep(0.05)
        estop_latch.kayip_nesli_artir(neden="hedef")
        return out

    monkeypatch.setattr(o.api, "_stop_session_coils", stop_then_late_loss)
    assert finish(o, sid) == ("stopped", None, None)


def test_a_reason_already_written_is_not_replaced(o):  # noqa: F811
    from pemf_backend.ai import ai_pro_drive_accounting as acc
    from pemf_backend.device import estop_latch

    sid = running_session(o)
    estop_latch.kayip_nesli_artir(neden="plaka")
    acc.durdu(sid, acc.NEDEN_PLAKA_KAYDI)
    assert finish(o, sid) == ("stopped", "plaka_kaydi", "operator")


def test_CRITICAL_the_coils_get_their_stop_before_the_reason_and_even_if_it_fails(o, monkeypatch):  # noqa: F811
    from pemf_backend.ai import ai_pro_drive_accounting as acc
    from pemf_backend.device import estop_latch

    sid, order, stop = running_session(o), [], o.api._stop_session_coils

    def _broken(*_a):
        order.append("reason")
        raise RuntimeError("kayıt bozuk")

    monkeypatch.setattr(o.api, "_stop_session_coils", lambda *a, **k: order.append("stop") or stop(*a, **k))
    monkeypatch.setattr(acc, "nedeni_tamamla", _broken)
    estop_latch.kayip_nesli_artir(neden="hedef")
    assert finish(o, sid)[0] == "stopped" and order == ["stop", "reason"]


def test_the_counter_ignores_unknown_rows():
    from pemf_backend.ai import ai_pro_drive_accounting as acc

    acc.nedeni_tamamla(None, acc.NEDEN_HEDEF_KAYBI)
    acc.nedeni_tamamla(424242, acc.NEDEN_HEDEF_KAYBI)
    assert acc.surulen_s(424242) is None, "kapanmış seans için kayıt açıldı"
