# -*- coding: utf-8 -*-
"""Y659 (R4a-7 `R4a7-TD-1`, KRİTİK — yayını tıkar) — hasta DÜZENLEMESİ gönderilmeyen her alanı SİLİYORDU.

ZİNCİR (ölçüldü): arayüz `utils/hastaGuncelleme.ts` `duzenlemePayloadu` yalnız DEĞİŞEN alanı gönderir (lost-update savunması) →
`POST /api/patients` (`patient_router.add_new_patient`) `payload = patient.dict()` — `PatientInput`'un bütün alanları `str = ""`
varsayılanlı, gönderilmeyen alan "" olarak eklenir → `patient_database.update_patient` her anahtarı yazar. Sonuç: yalnız ırkı
değiştirilen hastanın adı, türü, yaşı, kilosu, sahibi, telefonu ve e-postası BOŞALIYORDU (2.4.2'de de aynı; DB katmanının kısmi
güncellemesi `test_hasta_kismi_guncelleme.py` doğru — kusur uçtaydı).
KURAL: güncelleme kolu YALNIZ GÖNDERİLEN alanları yazar (`exclude_unset`; emsal `settings_router.update_settings` "CANLI KAYIP");
açıkça "" gönderilen alan BOŞALTILIR (kullanıcı kutuyu sildi); ekleme kolu AYNEN.
GERÇEK: hasta router'ı (TestClient), `PatientDatabase` (geçici dosya; şifreleme kapalı — kusur şifrelemeden bağımsız). Sahte yok.
"""

from __future__ import annotations

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

DOLU = {
    "name": "Pamuk",
    "species": "Kedi",
    "breed": "Tekir",
    "age": "0.33",
    "weight": "3.2",
    "owner": "Ayşe Kaya",
    "vet_contact": "0555 000 00 00",
    "owner_email": "ayse@ornek.com",
}


@pytest.fixture
def uc(temp_app_data, monkeypatch):
    import pemf_backend.database.patient_database as pdb
    from pemf_backend.api import patient_router

    monkeypatch.setattr(pdb, "import_sqlcipher", lambda: None)
    monkeypatch.setattr(pdb, "get_sqlcipher_key", lambda *a, **k: "")
    monkeypatch.delenv("PEMF_ENCRYPT_AT_REST", raising=False)
    monkeypatch.delenv("PEMF_REQUIRE_PATIENT_AUTH", raising=False)
    db = pdb.PatientDatabase(str(temp_app_data / "patients.db"))
    monkeypatch.setattr(patient_router, "get_patient_database", lambda: db)
    app = FastAPI()
    app.include_router(patient_router.router)
    istemci = TestClient(app, client=("127.0.0.1", 50123))
    pid = db.add_patient({**DOLU, "operator_email": "dr@klinik.com", "profil": "veterinarian"})
    return istemci, db, pid


def _hasta(db, pid):
    return next(p for p in db.get_all_patients() if str(p.get("id")) == str(pid))


def _alanlar(h):
    return {k: h.get(k) for k in DOLU}


def test_KRITIK_yalniz_irk_duzenlenince_OTEKI_alanlar_YERINDE_kalir(uc):
    istemci, db, pid = uc
    r = istemci.post("/api/patients", json={"id": pid, "breed": "Van"})
    assert r.status_code == 200 and r.json()["status"] == "success", r.text
    assert _alanlar(_hasta(db, pid)) == {**DOLU, "breed": "Van"}


def test_KRITIK_UX012_yas_DEGISMEDIYSE_gonderilmez_ve_KORUNUR(uc):
    """UX-012: '4 ay' (0.33 yıl) kayıtlı hastada yalnız ad değişti → yaş gönderilmez (duzenlemePayloadu) → yaş AYNEN."""
    istemci, db, pid = uc
    assert istemci.post("/api/patients", json={"id": pid, "name": "Pamuk II"}).status_code == 200
    h = _hasta(db, pid)
    assert (h["name"], h["age"], h["weight"]) == ("Pamuk II", "0.33", "3.2")


def test_KRITIK_UX040_arastirma_formu_gizli_yas_kilo_epostayi_EZMEZ(uc):
    """UX-040: araştırma ÖRNEK formu yaş / kilo / e-posta göstermez ve göndermez — eski kaydın gizli değerleri KORUNUR."""
    istemci, db, pid = uc
    govde = {
        "id": pid,
        "name": "P-3",
        "species": "Petri",
        "breed": "HeLa",
        "owner": "Deney grubu",
        "vet_contact": "24 sa",
    }
    assert istemci.post("/api/patients", json=govde).status_code == 200
    h = _hasta(db, pid)
    assert (h["age"], h["weight"], h["owner_email"]) == ("0.33", "3.2", "ayse@ornek.com")
    assert (h["name"], h["species"], h["breed"], h["owner"], h["vet_contact"]) == (
        "P-3",
        "Petri",
        "HeLa",
        "Deney grubu",
        "24 sa",
    )


def test_KRITIK_ACIKCA_bos_gonderilen_alan_BOSALTILIR(uc):
    """Kullanıcı kutuyu sildi (baseline 'X' → '') → duzenlemePayloadu "" gönderir → alan TEMİZLENİR (exclude_unset bunu bozmaz)."""
    istemci, db, pid = uc
    assert istemci.post("/api/patients", json={"id": pid, "owner_email": "", "vet_contact": ""}).status_code == 200
    h = _hasta(db, pid)
    assert (h["owner_email"], h["vet_contact"]) == ("", "")
    assert (h["name"], h["owner"], h["age"]) == ("Pamuk", "Ayşe Kaya", "0.33")


def test_KARSIT_ekleme_kolu_AYNEN_eksik_alan_bos_yazilir_sahiplik_sunucudan(uc):
    istemci, db, _ = uc
    r = istemci.post("/api/patients", json={"name": "Karabaş", "species": "Köpek"})
    assert r.status_code == 200 and r.json()["status"] == "success", r.text
    h = _hasta(db, r.json()["patient_id"])
    assert (h["name"], h["species"], h["breed"], h["age"], h["owner_email"]) == ("Karabaş", "Köpek", "", "", "")


def test_KARSIT_duzenlemede_operator_email_SAHIPLIK_degismez(uc):
    istemci, db, pid = uc
    assert (
        istemci.post(
            "/api/patients", json={"id": pid, "operator_email": "baskasi@klinik.com", "breed": "Van"}
        ).status_code
        == 200
    )
    assert _hasta(db, pid)["operator_email"] == "dr@klinik.com"


def test_KRITIK_hicbir_alan_DEGISMEDEN_guncelle_kayda_DOKUNMAZ_basari_doner(uc):
    """Arayüz değişiklik yokken yalnız `{id}` gönderir — eskiden bu istek BÜTÜN alanları siliyordu; şimdi kayıt aynen, sonuç başarı."""
    istemci, db, pid = uc
    once = _hasta(db, pid).get("updated_at")
    r = istemci.post("/api/patients", json={"id": pid})
    assert r.json() == {"status": "success", "patient_id": pid}
    h = _hasta(db, pid)
    assert _alanlar(h) == DOLU
    assert h.get("updated_at") == once  # yazım YOK


def test_KARSIT_olmayan_hastayi_degisikliksiz_guncelleme_HATA_doner(uc):
    istemci, _, _ = uc
    assert istemci.post("/api/patients", json={"id": "yok-boyle-hasta"}).json()["status"] == "error"
    assert istemci.post("/api/patients", json={"id": "yok-boyle-hasta", "breed": "Van"}).json()["status"] == "error"
