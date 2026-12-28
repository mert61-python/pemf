# -*- coding: utf-8 -*-
"""F2-1.6 (2-F incelemesi · A1) · A-09 — PII maskeleme onayı, ekranın GÖSTERDİĞİ süre (`acknowledge_days`) gönderilmeden yazılmaz.

ÖLÇÜLEN KUSUR (`_inceleme\\K2\\sonda_k2_onay_ucu.py`, GERÇEK uç + GERÇEK headless tur): D2.55'in 409 koruması YALNIZ istemci
`acknowledge_days` gönderirse çalışıyor. (a) Ekran "1 seans, 365 gün" gösterdi; süre arada ortamla 30'a düştü; `{"acknowledge": true}`
(eski / başka istemci) → 200, onay `{'gun': 30, 'sayi': 3}`, sonraki tur 3 seansı maskeledi — operatörün GÖRMEDİĞİ kapsam. (b) Tek istekte
`{"days": 30, "acknowledge": true}` → 200, 30 günlük kapsamın sayısı hiçbir ekranda gösterilmeden onaylandı ve maskelendi.
A-09: "etkilenecek kayıt sayısı GÖSTERİLİR" — sunucu, onayın gösterilen süreye verildiğini istemcinin beyanı olmadan bilemez.
DS-10 (2.4.4): süre SABİT 5 yıl — (b) senaryosu (aynı istekte süre değişikliği) artık 400 (`test_retention_is_fixed_five_years.py`).
"""

from __future__ import annotations

from datetime import datetime, timedelta

import pytest
from fastapi.testclient import TestClient


@pytest.fixture
def o(tmp_path, monkeypatch):
    from pemf_backend.api import api_server as api
    from pemf_backend.api import system_router as sr
    from pemf_backend.database import treatment_history_db as thm

    for ad in ("PEMF_RETAIN_PII_DAYS", "PEMF_MASK_HISTORY_PII"):
        monkeypatch.delenv(ad, raising=False)
    db = thm.TreatmentHistoryDB(tmp_path / "gecmis")
    monkeypatch.setattr(api, "_app_data_dir", lambda: tmp_path)
    monkeypatch.setattr(sr, "_pii_ayar_db", lambda: db)
    monkeypatch.setattr(api, "_get_treatment_db", lambda: db)
    with db._get_connection() as c:
        for g in (2000, 400, 40):
            c.execute(
                "INSERT INTO treatment_sessions (session_date, start_time, treatment_mode, patient_name, operator_name) "
                "VALUES (?,?,?,?,?)",
                ((datetime.now() - timedelta(days=g)).strftime("%Y-%m-%d"), "10:00", "Manuel", f"Hasta{g}", "Dr F216"),
            )
        c.commit()
    try:
        yield type("O", (), {"db": db, "c": TestClient(api.app, client=("127.0.0.1", 51216))})
    finally:
        db.close_connections()


def test_KRITIK_ekranin_suresi_GONDERILMEDEN_onay_YAZILMAZ(o):
    """MUTASYON: `acknowledge_days` zorunluluğu kaldırılır → KIRMIZI."""
    assert o.c.get("/api/settings/retention").json()["pending"] == 1  # ekran: 1 seans, 5 yıl
    r = o.c.post("/api/settings/retention", json={"acknowledge": True})
    assert r.status_code == 409, f"ekranın süresi bilinmeden onay kabul edildi: {r.status_code} {o.db.pii_onayi_oku()}"
    assert o.db.pii_onayi_oku() is None


def test_KARSIT_ekranin_gosterdigi_sureyle_onay_YAZILIR(o):
    g = o.c.get("/api/settings/retention").json()
    assert (g["days"], g["pending"]) == (1825, 1), g
    r = o.c.post("/api/settings/retention", json={"acknowledge": True, "acknowledge_days": g["days"]})
    assert r.status_code == 200 and o.db.pii_onayi_var_mi(1825), r.text
