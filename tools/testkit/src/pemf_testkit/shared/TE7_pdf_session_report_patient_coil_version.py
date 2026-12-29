# -*- coding: utf-8 -*-
"""`test_TE7_pdf_session_report_patient_coil_version` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_root_isolation.py
"""

from __future__ import annotations

from types import SimpleNamespace

import pytest

from pemf_testkit import cross as capraz

T0 = 1_792_800_000.0
HASTA = {
    "name": "Pamuk",
    "species": "Kedi",
    "breed": "Tekir",
    "age": "3",
    "weight": "4.2",
    "owner": "Deneme Sahip",
    "vet_contact": "Klinik 0000",
}
E = {
    "tr": {
        "yas": "Hasta Yaşı",
        "turIrk": "Tür/Irk",
        "agirlik": "Ağırlık",
        "sahip": "Sahip",
        "sure": "Süre",
        "hedef": "Hedef Durum",
        "veteriner": "Veteriner",
        "toplam": "Toplam Seans Süresi",
        "ortalama": "Ortalama Seans Süresi",
        "bos": "Belirtilmemiş",
        "ayarlanan": "Ayarlanan (mT)",
        "sn": "{} saniye",
        "dk": "{} dakika",
        "altBilgi": "Veteriner PEMF Seans Sistemi v{}",
        "hasta": {
            "Yaş:": "3 yıl",  # INC-E-22: arayüz kartıyla aynı (eskiden birimsiz "3")
            "Tür:": "Kedi",
            "Irk:": "Tekir",
            "Ağırlık:": "4,2 kg",
            "Sahip:": "Deneme Sahip",
        },  # UX-019: birimli
        "hastaVet": "Veteriner:",
    },
    "en": {
        "yas": "Patient Age",
        "turIrk": "Species/Breed",
        "agirlik": "Weight",
        "sahip": "Owner",
        "sure": "Duration",
        "hedef": "Target Condition",
        "veteriner": "Veterinarian",
        "toplam": "Total Session Duration",
        "ortalama": "Average Session Duration",
        "bos": "Not specified",
        "ayarlanan": "Set (mT)",
        "sn": "{} s",
        "dk": "{} min",
        "altBilgi": "Veterinary PEMF Session System v{}",
        "hasta": {
            "Age:": "3 years",  # INC-E-22
            "Species:": "Cat",  # YENİ-A6: tür rapor dilinde
            "Breed:": "Tekir",
            "Weight:": "4.2 kg",
            "Owner:": "Deneme Sahip",
        },  # UX-019: birimli
        "hastaVet": "Veterinarian:",
    },
}


@pytest.fixture
def o(temp_app_data, tmp_path, monkeypatch):
    from pemf_backend.database.patient_database import PatientDatabase
    from pemf_backend.reports.pdf_report_generator import PDFReportGenerator

    monkeypatch.delenv("PEMF_MASK_HISTORY_PII", raising=False)  # ad / sahip AYNEN saklansın (maskeleme opt-in)
    hdb = PatientDatabase(str(tmp_path / "patients.db"))
    monkeypatch.setattr("pemf_backend.database.patient_database.get_patient_database", lambda *a, **k: hdb)
    kok = tmp_path / "gecmis"
    kok.mkdir()
    g = PDFReportGenerator(app_data_dir=kok)  # DB izolasyonu: gerçek kliniğe dokunma
    return SimpleNamespace(g=g, db=g.db, hdb=hdb, tmp=tmp_path)


def _seans(o, *, hasta=True, sure_sn=4.0, dakika=0, kosular=((5, 7.8, 25.0, 0.0),), epoch=True):
    """Sahibin seansının eşi: hasta kaydı (hasta DB) + ayna satır bağı + gerçek damgalar + bobin koşuları (bobin, Hz, duty, mT)."""
    pid = None
    if hasta:
        # her çağrı AYNI hastanın yeni bir seansı: ikinci bir "Pamuk" açılmaz (aynı adlı iki hastada adla istenen rapor verilmez)
        kayitli = [p["id"] for p in o.hdb.get_all_patients() if p["name"] == HASTA["name"]]
        kimlik = kayitli[0] if kayitli else o.hdb.add_patient(dict(HASTA))
        # başlatmadaki ayna satır (yalnız ad + kimlik — tür / ırk / yaş TAŞIMAZ)
        pid = o.db.upsert_patient({"name": "Pamuk", "patient_uuid": kimlik})
    sid = o.db.start_session(treatment_mode="Manuel", patient_name="Pamuk")
    assert sid, "aparat: seans yazılamadı"
    if epoch or pid:
        o.db.set_session_meta(
            sid, started_epoch=T0 if epoch else None, ended_epoch=(T0 + sure_sn) if epoch else None, patient_id=pid
        )
    for bobin, hz, duty, mt in kosular:
        assert o.db.start_coil_run(
            sid, bobin, frequency_hz=hz, duty_percent=duty, phase=0, intensity_mt=mt, hw_type="stm", started_epoch=T0
        ), "aparat: bobin koşusu yazılamadı"
    o.db.end_session(sid, duration_minutes=dakika, session_status="stopped")
    return sid


def _rapor(o, sidler, dil, tur="seans"):
    """Gerçek rapor yolu → (pdf yolu, derlenen story kopyası)."""
    from pemf_backend.common import translate as ceviri

    yakalanan: list = []
    gercek = o.g._build_pdf

    def _yakala(story, output_path, label):
        yakalanan.append(list(story))  # doc.build story'yi TÜKETİR → önce kopya
        return gercek(story, output_path, label)

    o.g._build_pdf = _yakala
    yol = str(o.tmp / f"{tur}_{dil}_{sidler[0]}.pdf")
    jeton = ceviri.istek_dili_var.set(dil)
    try:
        if tur == "seans":
            o.g.generate_session_report(session_ids=list(sidler), output_path=yol)
        else:
            o.g.generate_patient_report(patient_name="Pamuk", output_path=yol)
    finally:
        ceviri.istek_dili_var.reset(jeton)
        o.g._build_pdf = gercek
    assert len(yakalanan) == 1, "aparat: rapor derlenmedi"
    return yol, yakalanan[0]


def _pdf_metni(yol) -> str:
    fitz = capraz.paket_yoksa_atla("fitz", sebep="PyMuPDF yok -> PDF metni çıkarılamaz")
    with fitz.open(yol) as d:
        return " ".join(" ".join(sayfa.get_text().split()) for sayfa in d)


def _iki_sutunlu(story, etiket) -> dict:
    """`etiket`i ilk sütununda taşıyan iki sütunlu (etiket / değer) tablo → {etiket: değer}."""
    for x in story:
        if type(x).__name__ == "Table" and all(len(r) == 2 for r in x._cellvalues):
            d = {str(r[0]): r[1] for r in x._cellvalues}
            if etiket in d:
                return d
    raise AssertionError(f"'{etiket}' satırlı tablo rapora girmedi")
