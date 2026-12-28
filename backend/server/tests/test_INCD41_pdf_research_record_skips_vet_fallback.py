# -*- coding: utf-8 -*-
"""INC-D-41 (E-G5H-X6, Y647) — seans PDF'inin "Veteriner" satırı ARAŞTIRMA kaydında hasta kaydının `vet_contact`ına DÜŞMEZ.

ÖLÇÜLEN: UX-019 (D:G5-S) veteriner satırına yedek ekledi — seansı yürüten hesap (operator_name) → hasta kaydının / parametrenin
`vet_contact`ı → "Belirtilmemiş". Ama E:G5-H'den beri araştırma profilinde Örnek ekranının "Not" alanı `vet_contact` sütununa yazılır
(PatientScreen). Operatörü boş bir araştırma seansının PDF'i "Veteriner: 24 saat inkübasyon" basıyordu — araştırma notu veteriner adı
gibi. Artık SIRA: operator_name → (araştırma kaydı DEĞİLSE) vet_contact → "Belirtilmemiş". Araştırma kaydı = seans profili araştırma
(`database/profil.seans_profili`: yazılmış profil, yoksa araştırma AI Pro öneki) YA DA hasta / denek kaydının yazılmış profili araştırma.
Veteriner kaydında UX-019 sırası AYNEN.
APARAT: TE-7'nin gerçek yolu (TreatmentHistoryDB + PatientDatabase geçici + generate_session_report) + satır üretecinin doğrudan çağrısı.
"""

from __future__ import annotations

import pytest

from pemf_testkit.shared.TE7_pdf_session_report_patient_coil_version import HASTA, T0, E, _iki_sutunlu, _rapor, o

NOT = "24 saat inkübasyon"


#: BG62 (2.4.4): araştırma raporunda satırın adı da klinik değil — "Araştırmacı" (değer kuralı INC-D-41 AYNEN).
ARASTIRMACI = {"tr": "Araştırmacı", "en": "Researcher"}


def _etiket(session, hasta, dil):
    klinik = "researcher" not in (session.get("profil"), hasta.get("profil")) and not str(
        session.get("treatment_mode")
    ).startswith("AI Pro")
    return E[dil]["veteriner"] if klinik else ARASTIRMACI[dil]


def _vet(session, parameters, hasta, dil="tr"):
    from pemf_backend.common import translate as ceviri
    from pemf_backend.reports.pdf_report_generator import PDFReportGenerator

    g = PDFReportGenerator.__new__(PDFReportGenerator)
    jeton = ceviri.istek_dili_var.set(dil)
    try:
        return dict(map(tuple, g._session_info_rows(session, parameters, False, hasta=hasta)))[
            _etiket(session, hasta, dil)
        ]
    finally:
        ceviri.istek_dili_var.reset(jeton)


ARASTIRMA_KAYITLARI = {
    "seans_profili": ({"profil": "researcher", "operator_name": ""}, {}, {"vet_contact": NOT}),
    "petri_ai_pro_eski_seans": ({"profil": "", "treatment_mode": "AI Pro · Petri Kuyu"}, {}, {"vet_contact": NOT}),
    "fantom_parametre_notu": ({"treatment_mode": "AI Pro · Fantom Tümör"}, {"patient_vet_contact": {"value": NOT}}, {}),
    "denek_kaydi_profili": ({"treatment_mode": "Manuel"}, {}, {"vet_contact": NOT, "profil": "researcher"}),
}


@pytest.mark.parametrize("dil", ["tr", "en"])
@pytest.mark.parametrize("ad", sorted(ARASTIRMA_KAYITLARI))
def test_KRITIK_INCD41_arastirma_kaydinda_NOT_veteriner_diye_BASILMAZ(o, ad, dil):
    session, parameters, hasta = ARASTIRMA_KAYITLARI[ad]
    deger = _vet(session, parameters, hasta, dil)
    assert deger == E[dil]["bos"], f"{ad}: araştırma notu veteriner satırına düştü: {deger!r}"


def test_INCD41_SIRA_arastirmada_da_OPERATOR_once(o):
    assert _vet({"profil": "researcher", "operator_name": "Dr. Ayşe"}, {}, {"vet_contact": NOT}) == "Dr. Ayşe"


def test_INCD41_SIRA_veteriner_kaydinda_UX019_AYNEN(o):
    klinik = {"vet_contact": "Klinik 0000"}
    assert _vet({"profil": "veterinarian"}, {}, klinik) == "Klinik 0000"
    assert _vet({"treatment_mode": "Manuel"}, {}, dict(klinik, profil="veterinarian")) == "Klinik 0000"
    # Profili boş ESKİ kayıt veteriner sayılır (database/profile: araştırmaya düşmez — S-SG.7) → yedek SÜRER.
    assert _vet({"profil": "", "treatment_mode": "Manuel"}, {}, dict(klinik, profil="")) == "Klinik 0000"
    assert _vet({"profil": "veterinarian", "operator_name": "Dr. Ayşe"}, {}, klinik) == "Dr. Ayşe"


@pytest.mark.parametrize("dil", ["tr", "en"])
def test_KRITIK_INCD41_GERCEK_yol_arastirma_seansinin_PDFinde_veteriner_NOT_degil(o, dil):
    kimlik = o.hdb.add_patient(dict(HASTA, vet_contact=NOT, profil="researcher"))
    pid = o.db.upsert_patient({"name": "Pamuk", "patient_uuid": kimlik})
    sid = o.db.start_session(treatment_mode="Manuel", patient_name="Pamuk", profil="researcher")
    assert sid, "aparat: seans yazılamadı"
    o.db.set_session_meta(sid, started_epoch=T0, ended_epoch=T0 + 4.0, patient_id=pid)
    o.db.end_session(sid, duration_minutes=0, session_status="stopped")
    _yol, story = _rapor(o, [sid], dil)
    b = _iki_sutunlu(story, ARASTIRMACI[dil])
    assert b[ARASTIRMACI[dil]] == E[dil]["bos"], f"araştırma seansının PDF'inde yürüten: {b[ARASTIRMACI[dil]]!r}"


@pytest.mark.parametrize("dil", ["tr", "en"])
def test_INCD41_GERCEK_yol_veteriner_seansinda_hasta_kaydi_yedegi_SURER(o, dil):
    kimlik = o.hdb.add_patient(dict(HASTA, profil="veterinarian"))
    pid = o.db.upsert_patient({"name": "Pamuk", "patient_uuid": kimlik})
    sid = o.db.start_session(treatment_mode="Manuel", patient_name="Pamuk", profil="veterinarian")
    o.db.set_session_meta(sid, started_epoch=T0, ended_epoch=T0 + 4.0, patient_id=pid)
    o.db.end_session(sid, duration_minutes=0, session_status="stopped")
    _yol, story = _rapor(o, [sid], dil)
    assert _iki_sutunlu(story, E[dil]["veteriner"])[E[dil]["veteriner"]] == HASTA["vet_contact"]
