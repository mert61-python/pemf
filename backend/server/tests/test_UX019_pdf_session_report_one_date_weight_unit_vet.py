# -*- coding: utf-8 -*-
"""UX-019 + UX-077 sunucu kolu (R243 D:G5-S) — seans PDF'i:
  · alt başlık İngilizce ifadeyle karışıktı ("Pulsed Electromagnetic Field Therapy - Veteriner Uygulaması") → cümle rapor dilinde, teknoloji
    adı "PEMF" ve İngilizce açılımı PARANTEZDE ("PEMF (Pulsed Electromagnetic Field Therapy) — Veteriner Uygulaması");
  · tarih DÖRT biçimdeydi (rapor tarihi 21/12/2026, seans tarihi 2026-12-21, ekranda 21.12.2026) → TEK biçim: TR "21.12.2026 23:22" (seans günü
    "21.12.2026"), EN dile göre (en-GB "21/12/2026"); PDF'te ISO "YYYY-MM-DD" kalmaz;
  · ağırlık birimsiz ve noktalı ("4.2") → "4,2 kg" (EN "4.2 kg");
  · "Veteriner: Belirtilmemiş" — seansı yürüten hesap (operator_name) VARKEN bile hasta kaydının iletişimine / boşa düşülüyordu → sıra: seansın
    operatörü → hasta kaydının veteriner iletişimi → "Belirtilmemiş" (Y631 / K-d26: "hesaptan" kısmı 2.4.4 INC-D-38);
  · tek seans İKİ sayfa (2. sayfada YALNIZ alt bilgi — ölçüldü) → bölüm arası boşluklar daraltıldı → tek sayfa (istatistik bölümü KALIR).
APARAT: TE-7'nin gerçek yolu (TreatmentHistoryDB + PatientDatabase geçici + generate_session_report); metin PyMuPDF.
"""

from __future__ import annotations

import re
from datetime import datetime

import pytest

from pemf_testkit import cross as capraz
from pemf_testkit.shared.TE7_pdf_session_report_patient_coil_version import (
    E,
    _iki_sutunlu,
    _pdf_metni,
    _rapor,
    _seans,
    o,
)

ALT = {
    # Teknoloji adı İngilizce açılımıyla PARANTEZDE (tools/i18n/terms.json istisnası + Y163: "PEMF açılımı … TR metinde de aynen") — cümlenin
    # kendisi rapor dilinde; Türkçe çeviri ("Darbeli Elektromanyetik Alan") sahibin kararına ([SAHİBE] S-d3).
    "tr": "PEMF (Pulsed Electromagnetic Field Therapy) — Veteriner Uygulaması",
    "en": "PEMF (Pulsed Electromagnetic Field Therapy) — Veterinary Application",
}
TARIH_SAAT = {"tr": r"^\d{2}\.\d{2}\.\d{4} \d{2}:\d{2}$", "en": r"^\d{2}/\d{2}/\d{4} \d{2}:\d{2}$"}
GUN = {"tr": "%d.%m.%Y", "en": "%d/%m/%Y"}
RAPOR_TARIHI = {"tr": "Rapor Tarihi:", "en": "Report Date:"}
TARIH = {"tr": "Tarih", "en": "Date"}


@pytest.mark.parametrize("dil", ["tr", "en"])
def test_KRITIK_UX019_alt_baslik_rapor_dilinde_TEK_dil(o, dil):
    sid = _seans(o)
    yol, _story = _rapor(o, [sid], dil)
    metin = _pdf_metni(yol)
    assert ALT[dil] in metin, metin[:300]
    assert "Pulsed Electromagnetic Field Therapy - Veteriner" not in metin


@pytest.mark.parametrize("dil", ["tr", "en"])
def test_KRITIK_UX077_tek_tarih_bicimi_ISO_kalmaz(o, dil):
    sid = _seans(o)
    yol, story = _rapor(o, [sid], dil)
    rapor_tarihi = str(_iki_sutunlu(story, RAPOR_TARIHI[dil])[RAPOR_TARIHI[dil]])
    assert re.match(TARIH_SAAT[dil], rapor_tarihi), rapor_tarihi
    seans_tarihi = str(_iki_sutunlu(story, TARIH[dil])[TARIH[dil]])
    assert seans_tarihi == datetime.now().strftime(GUN[dil]), seans_tarihi
    metin = _pdf_metni(yol)
    assert not re.search(r"\b\d{4}-\d{2}-\d{2}\b", metin), "PDF'te ISO tarih kaldı"


@pytest.mark.parametrize("dil,beklenen", [("tr", "4,2 kg"), ("en", "4.2 kg")])
def test_KRITIK_UX019_agirlik_BIRIMLI_ve_dil_ondaligi(o, dil, beklenen):
    sid = _seans(o)
    _yol, story = _rapor(o, [sid], dil)
    b = _iki_sutunlu(story, E[dil]["agirlik"])
    assert b[E[dil]["agirlik"]] == beklenen


def test_KRITIK_UX019_veteriner_SIRASI_operator_sonra_hasta_kaydi(o):
    from pemf_backend.reports.pdf_report_generator import PDFReportGenerator

    g = PDFReportGenerator.__new__(PDFReportGenerator)
    v = E["tr"]["veteriner"]

    def _vet(session, parameters, hasta):
        from pemf_backend.common import translate as ceviri

        jeton = ceviri.istek_dili_var.set("tr")
        try:
            return dict(map(tuple, g._session_info_rows(session, parameters, False, hasta=hasta)))[v]
        finally:
            ceviri.istek_dili_var.reset(jeton)

    hasta = {"vet_contact": "Klinik 0000"}
    assert _vet({"operator_name": "Dr. Ayşe"}, {}, hasta) == "Dr. Ayşe", (
        "seansı yürüten hekim varken hasta kaydına düşüldü"
    )
    assert _vet({"operator_name": ""}, {}, hasta) == "Klinik 0000"
    assert _vet({}, {"patient_vet_contact": {"value": "Param Klinik"}}, {}) == "Param Klinik"
    assert _vet({}, {}, {}) == "Belirtilmemiş"


def test_KRITIK_UX019_tek_seans_TEK_sayfa(o):
    fitz = capraz.paket_yoksa_atla("fitz", sebep="PyMuPDF yok")
    sid = _seans(o)
    yol, _story = _rapor(o, [sid], "tr")
    with fitz.open(yol) as d:
        assert d.page_count == 1, f"tek seans {d.page_count} sayfa"


def test_KARSIT_UX019_tek_seansta_da_istatistik_KALIR(o):
    from pemf_backend.common import translate as ceviri

    _yol, story = _rapor(o, [_seans(o)], "tr")
    basliklar = [x.text for x in story if type(x).__name__ == "Paragraph"]
    assert any(ceviri.t("pdf.seans.istatistikler", dil="tr") in s for s in basliklar), basliklar[:10]


def test_UX019_UX077_yardimcilar_cozulemeyen_degeri_AYNEN_birakir():
    """Uydurma yok: çözülemeyen tarih / ağırlık olduğu gibi kalır; boş ağırlık boş kalır (satır "Belirtilmemiş"e düşer)."""
    from pemf_backend.common import translate as ceviri
    from pemf_backend.reports.pdf_report_generator import _agirlik_metni, _tarih_metni

    jeton = ceviri.istek_dili_var.set("tr")
    try:
        assert _tarih_metni("2026-13-45") == "2026-13-45"  # ay 13 — taşan değer başka güne yuvarlanmaz
        assert _tarih_metni("bilinmiyor") == "bilinmiyor"
        assert _tarih_metni("2026-12-21 23:22:05", saat=True) == "21.12.2026 23:22"
        assert _agirlik_metni("yaklaşık dört") == "yaklaşık dört"
        assert _agirlik_metni("4,25 KG") == "4,25 kg" and _agirlik_metni(12) == "12 kg"
        assert _agirlik_metni(None) is None and _agirlik_metni("") == ""
    finally:
        ceviri.istek_dili_var.reset(jeton)
