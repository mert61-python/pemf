# -*- coding: utf-8 -*-
"""BG59: canlı frekans ondalığıyla gösterilir. BG73: yeni hazırlık bir öncekinin iletisini göstermez. BG7: onay saati kaydın saatiyle aynı
saat diliminde yazılır."""

from __future__ import annotations

from datetime import datetime, timedelta

import pytest
from fastapi.testclient import TestClient


@pytest.mark.parametrize(
    "sent, shown", [(7.83, 7.83), (12.5, 12.5), (100.0, 100), (0.5, 0.5), (0, 0), (33.333333, 33.33)]
)
def test_the_live_card_shows_the_driven_frequency(monkeypatch, sent, shown):
    from pemf_backend.device import live_state as ls

    out = []
    monkeypatch.setattr(ls, "_ws_broadcast_sync", out.append)
    monkeypatch.setitem(ls._live_state, "coils", {i: dict(c) for i, c in ls._live_state["coils"].items()})
    ls.update_live_coil_from_stm(1, 40.0, sent, 0.0, 5, True)
    assert ls._live_state["coils"][0]["frequencyHz"] == shown
    assert out[0]["data"]["frequencyHz"] == shown


STALE = {
    "kapi_eylem": "Kamera oynamış, işaretleri denetleyin.",
    "kapi_eylem_kodu": "kamera_oynamis",
    "kapi_uyari": "Plaka bulunamadı.",
    "kamera_koptu": True,
    "izgara_dogrulanmadi": True,
    "method": "sabit_duzlem",
    "kedi_var": True,
}


@pytest.mark.parametrize("already_running", [False, True])
def test_a_new_preparation_starts_without_the_previous_message(monkeypatch, already_running):
    from pemf_backend.api import ai_router as air
    from pemf_backend.api import api_server as api

    before = dict(air._ai_organ_cache)
    monkeypatch.setattr(air, "_ai_hazirlik_loop", lambda *_: None)  # ilk ölçüm henüz gelmedi
    monkeypatch.setattr(air, "_ai_hazirlik_active", already_running)
    monkeypatch.setattr(air.cabin_camera, "secili_kamera", lambda: {"index": 0})
    client = TestClient(api.app)
    try:
        air._ai_organ_cache.update(STALE, targets=[{"id": 1}], localized=True)
        old = client.get("/api/ai/pro/status").json()
        assert old["kapiEylem"] == STALE["kapi_eylem"] and old["kameraKoptu"] is True
        r = client.post("/api/ai/pro/hazirlik/baslat", json={"organ_id": 1, "model": "kedi"})
        assert r.status_code == 200, r.text
        new = client.get("/api/ai/pro/status").json()
        keys = ("kapiEylem", "kapiEylemKodu", "kapiUyari", "kameraKoptu", "izgaraDogrulanmadi", "method", "localized")
        assert [new[k] for k in keys] == ["", "", "", False, False, "", False]
        assert (new["catDetected"], new["subjectDetected"]) == (False, False), "önceki hazırlığın 'görünüyor'u kaldı"
        assert new["targets"] == [{"id": 1}], "hedef adayları (AP-B5) silindi"
    finally:
        air._ai_hazirlik_durdur_ic()
        air._ai_organ_cache.clear()
        air._ai_organ_cache.update(before)


def test_the_approval_time_is_written_in_the_same_clock_as_the_record(tmp_path, monkeypatch):
    """Ekrandaki 3 saatlik kayma arayüzde: sunucu ikisini de yerel saatle, ofsetsiz yazar. Biri değişirse öteki de değişmeli."""
    from pemf_backend.database import sqlcipher_util as su
    from pemf_backend.database.treatment_history_db import TreatmentHistoryDB

    monkeypatch.setattr(su, "get_sqlcipher_key", lambda *x, **k: "")
    monkeypatch.setattr(TreatmentHistoryDB, "_get_sqlcipher_key_legacy", lambda self: "")
    db = TreatmentHistoryDB(tmp_path)
    try:
        rid = db.add_ai_analysis(module_id="landmark", patient_name="Mia", result_summary="x")
        assert db.set_ai_review(rid, "approved", "", "hekim@example.org")
        row = db.get_ai_analyses(1)[0]
    finally:
        db.close()
    times = [datetime.fromisoformat(row[k]) for k in ("created_at", "reviewed_at")]
    assert all(t.tzinfo is None and abs(datetime.now() - t) < timedelta(minutes=1) for t in times), row
