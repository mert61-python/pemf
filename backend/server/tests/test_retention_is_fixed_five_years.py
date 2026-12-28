# -*- coding: utf-8 -*-
"""DS-10 (2.4.4 · K-e37 = SHP-8 b · Y549, sahip): seans kayıtlarındaki adların saklama süresi SABİT 5 yıldır.

* Kapalı / 1 / 2 / 5 yıl seçimi ve `PEMF_RETAIN_PII_DAYS` ortam değişkeni süreyi değiştirmez.
* Başka süre ya da Kapalı seçmiş kurulum 5 yıla geçer; eski onay TAŞINMAZ (iz bir kez yazılır).
* Onaysız maskeleme YOK (A-09 / A-27 aynen). Ayarlar'daki kart yalnız karar beklenirken çıkar (`needsDecision`): süresi dolan kayıt var,
  sayılamadı ya da cihaz saati şüpheli.
GERÇEK: TreatmentHistoryDB (sentetik, tmp), `/api/settings/retention` uçları, headless bakım turunun gerçek gövdesi.
"""

from __future__ import annotations

import json
from datetime import datetime, timedelta
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

BES_YIL = 1825
UC = "/api/settings/retention"


def _seans(db, ad, gun_once):
    tarih = (datetime.now() - timedelta(days=gun_once)).strftime("%Y-%m-%d")
    with db._get_connection() as c:
        c.execute(
            "INSERT INTO treatment_sessions (session_date, start_time, treatment_mode, patient_name, operator_name) "
            "VALUES (?,?,?,?,?)",
            (tarih, "10:00", "Manuel", ad, "Dr. Test"),
        )
        c.commit()


def _adlar(db):
    with db._get_connection() as c:
        return sorted(r[0] for r in c.execute("SELECT patient_name FROM treatment_sessions"))


def _tur(db):
    from pemf_backend.maintenance.headless_db_maintenance import HeadlessDBMaintenance

    bakim = HeadlessDBMaintenance.__new__(HeadlessDBMaintenance)
    bakim.db = db
    bakim._run_maintenance()


@pytest.fixture
def o(tmp_path, monkeypatch):
    import pemf_backend.database.patient_database as pdbm
    from pemf_backend.api import api_server as api
    from pemf_backend.api import system_router as sr
    from pemf_backend.database import treatment_history_db as thm

    for ad in ("PEMF_RETAIN_PII_DAYS", "PEMF_MASK_HISTORY_PII"):
        monkeypatch.delenv(ad, raising=False)
    for ad in ("PEMF_RETAIN_SENSOR_DAYS", "PEMF_RETAIN_DOSE_DAYS", "PEMF_RETAIN_EVENT_DAYS", "PEMF_RETAIN_OUTBOX_DAYS"):
        monkeypatch.setenv(ad, "0")
    db = thm.TreatmentHistoryDB(tmp_path / "gecmis")
    pdb = pdbm.PatientDatabase(str(tmp_path / "patients.db"))
    monkeypatch.setattr(api, "_app_data_dir", lambda: tmp_path)
    monkeypatch.setattr(sr, "_pii_ayar_db", lambda: db)
    monkeypatch.setattr(pdbm, "get_patient_database", lambda *a, **k: pdb)
    c = TestClient(api.app, client=("127.0.0.1", 51960))
    try:
        yield SimpleNamespace(
            db=db, pdb=pdb, mp=monkeypatch, durum=lambda: c.get(UC).json(), yaz=lambda **g: c.post(UC, json=g)
        )
    finally:
        db.close_connections()


def _eski_ayar(db, deger: str, onay_gunu: int | None = None) -> None:
    """2.4.3 kurulumunun kaydı: seçilmiş süre ve (varsa) o süreye verilmiş onay."""
    db._set_system_setting(db.PII_SURE_ANAHTARI, deger, "2.4.3 ayari")
    if onay_gunu is not None:
        db.pii_onayla(gun=onay_gunu, sayi=1, kim="dr@test")


@pytest.mark.parametrize("ortam", [None, "30", "0", ""])
def test_the_period_is_five_years_whatever_was_chosen_before(o, ortam):
    if ortam is not None:
        o.mp.setenv("PEMF_RETAIN_PII_DAYS", ortam)
    assert (o.durum()["days"], o.durum()["fixed"]) == (BES_YIL, True)
    for secim in ("0", "365", "730"):
        _eski_ayar(o.db, secim)
        assert o.durum()["days"] == BES_YIL, f"eski seçim ({secim}) hâlâ geçerli"


@pytest.mark.parametrize("secim", ["0", "365", "730"])
def test_an_old_choice_moves_to_five_years_without_its_approval(o, secim):
    _seans(o.db, "Dört Yüz", 400)
    _seans(o.db, "Altı Yıl", 2200)
    _eski_ayar(o.db, secim, onay_gunu=int(secim) or None)
    _tur(o.db)
    assert _adlar(o.db) == ["Altı Yıl", "Dört Yüz"], "eski onayla maskelendi"
    d = o.durum()
    assert (d["acknowledged"], d["pending"], d["needsDecision"]) == (False, 1, True), d
    assert o.db.pii_suresi_oku() == BES_YIL
    izler = o.db.denetim_oku(10, "retention.sure")
    assert len(izler) == 1 and izler[0]["item_count"] == BES_YIL, izler
    assert json.loads(izler[0]["detail"])["onceki"] == secim
    _tur(o.db)
    assert len(o.db.denetim_oku(10, "retention.sure")) == 1, "geçiş izi her bakım turunda yeniden yazılıyor"


def test_a_five_year_approval_left_under_another_choice_is_not_revived(o):
    """5 yıl onaylanıp sonra 1 yıl seçilmiş (süre değişince onay düşer): 5 yıla geçiş o eski onayı canlandırmaz — maskeleme geri alınamaz."""
    _seans(o.db, "Altı Yıl", 2200)
    _eski_ayar(o.db, "365", onay_gunu=BES_YIL)
    _tur(o.db)
    assert _adlar(o.db) == ["Altı Yıl"], "eski onay canlandı, ad geri dönüşsüz maskelendi"
    assert o.durum()["acknowledged"] is False


def test_an_approval_given_for_five_years_stays(o):
    _seans(o.db, "Dört Yüz", 400)
    _seans(o.db, "Altı Yıl", 2200)
    _eski_ayar(o.db, str(BES_YIL), onay_gunu=BES_YIL)
    assert o.durum()["acknowledged"] is True and o.durum()["needsDecision"] is False
    _tur(o.db)
    assert _adlar(o.db) == ["Dört Yüz", "[REDACTED]"], "yalnız 5 yılı dolan kayıt maskelenmeli"
    assert o.db.denetim_oku(10, "retention.sure") == []


def test_nothing_is_masked_without_approval_and_only_expired_records_after_it(o):
    _seans(o.db, "Dört Yıl", 1500)
    _seans(o.db, "Altı Yıl", 2200)
    _tur(o.db)
    assert "Altı Yıl" in _adlar(o.db), "onaysız maskeleme yapıldı"
    assert o.yaz(acknowledge=True, acknowledge_days=365).status_code == 409, (
        "eski ekranın 365 günlük onayı kabul edildi"
    )
    assert o.yaz(acknowledge=True).status_code == 409
    _tur(o.db)
    assert "Altı Yıl" in _adlar(o.db)
    assert o.yaz(acknowledge=True, acknowledge_days=BES_YIL).status_code == 200
    _tur(o.db)
    assert _adlar(o.db) == ["Dört Yıl", "[REDACTED]"]


@pytest.mark.parametrize("gun", [0, 30, 365, 730, -5, 999999])
def test_the_period_cannot_be_changed_any_more(o, gun):
    from pemf_backend.common import translate as ceviri

    r = o.yaz(days=gun)
    assert r.status_code == 400 and r.json()["detail"] == ceviri.t("sistem.hata.saklamaSabit"), r.text
    assert o.db.pii_suresi_oku() is None and o.durum()["days"] == BES_YIL
    assert o.yaz(days=gun, acknowledge=True, acknowledge_days=BES_YIL).status_code == 400
    assert o.db.pii_onayi_oku() is None, "reddedilen istek onayı yazdı"


def test_an_old_screen_that_sends_five_years_is_accepted(o):
    assert o.yaz(days=BES_YIL).status_code == 200
    assert o.db.pii_suresi_oku() is None, "sabit süre ayar olarak yazıldı"


def test_the_card_is_needed_only_when_someone_must_decide(o):
    _seans(o.db, "Dört Yıl", 1500)
    assert o.durum()["needsDecision"] is False, "süresi dolan kayıt yokken kart isteniyor"
    _seans(o.db, "Altı Yıl", 2200)
    assert o.durum()["needsDecision"] is True
    assert o.yaz(acknowledge=True, acknowledge_days=BES_YIL).status_code == 200
    assert o.durum()["needsDecision"] is False, "onaylanmış iş için kart yeniden isteniyor"


def test_the_card_is_needed_when_the_count_is_unknown_or_the_clock_is_doubtful(o):
    o.mp.setattr(o.db, "redaksiyon_bekleyen_sayisi", lambda gun: None)
    d = o.durum()
    assert d["pending"] is None and d["needsDecision"] is True, d
    o.mp.setattr(o.db, "redaksiyon_bekleyen_sayisi", lambda gun: 0)
    assert o.durum()["needsDecision"] is False
    o.mp.setattr(o.db, "saat_supheli_mi", lambda: "geri:2026-12-01T00:00:00")
    assert o.durum()["needsDecision"] is True


def test_the_card_is_needed_when_patients_wait_for_anonymization(o):
    from pemf_backend.maintenance import kvkk_anonymization as kv

    bekleyen = {"n": 2}
    o.mp.setattr(kv, "bekleyen_sayisi", lambda *a, **k: bekleyen["n"])
    assert o.durum()["needsDecision"] is True
    assert o.yaz(anonymize_acknowledge=True).status_code == 200
    assert o.durum()["needsDecision"] is False, "onaylanmış anonimleştirme için kart yeniden isteniyor"
    assert o.yaz(anonymize_revoke=True).status_code == 200
    bekleyen["n"] = 0
    assert o.durum()["needsDecision"] is False

    def _bozuk(*_a, **_k):
        raise RuntimeError("hasta veritabanı okunamadı")

    o.mp.setattr(kv, "bekleyen_sayisi", _bozuk)
    assert o.durum()["needsDecision"] is True


def test_names_and_anonymization_share_the_same_period():
    from pemf_backend.database.thdb_pii import PiiKarisimi
    from pemf_backend.maintenance import kvkk_anonymization as kv

    assert PiiKarisimi.PII_SAKLAMA_GUN == kv.ESIK_GUN == BES_YIL
