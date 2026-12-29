# -*- coding: utf-8 -*-
"""YC1c (istem 77 · Y439): sıraya / ortama bağlı kapsanan satırlar BELİRLENİMCİ testle kapanır (CLAUDE.md "Test kapsamı" madde 4 —
tolerans ölçüm gürültüsü içindir; satır düzeltilir, taban düşürülmez).

YC1c yerel tam pytest'i (39022955, 5 işçi, `--cov`) `backend/server/src/pemf_backend/database/thdb_session.py:382`'yi — `end_session`'ın "seans yok" kolu —
KOŞMADI: hiçbir test bu kolu doğrudan istemiyordu, yalnız başka testlerin akışında rastlantısal koşuyordu (işçi dağılımına bağlı).
"""

import pytest


def test_YC1c_end_session_OLMAYAN_seans_ValueError_verir_mevcut_seansa_DOKUNMAZ(temp_app_data):
    from pemf_backend.database.treatment_history_db import TreatmentHistoryDB

    db = TreatmentHistoryDB(temp_app_data)
    sid = db.start_session("Manuel", patient_name="Q")
    with pytest.raises(ValueError, match="Seans bulunamadı"):
        db.end_session(sid + 1000, duration_minutes=5)
    satir = next(h for h in db.get_session_history(limit=10) if h["id"] == sid)
    assert satir["session_status"] != "completed", "olmayan seansı kapatma isteği mevcut seansı kapattı"
    assert satir["duration_minutes"] in (None, 0), "olmayan seansın süresi mevcut seansa yazıldı"
