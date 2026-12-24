# -*- coding: utf-8 -*-
"""INC-E-26 (Y658, D-G5-S erken incelemesi DG-3 / X-D-G5S-4) + INC-E-22 (Y639, E:G5-H K-e22 (b)) — PDF'te ARAŞTIRMA kaydının etiketleri.

ÖLÇÜLEN: E:G5-H'den (UX-040) beri araştırma profilinin ÖRNEK formu mevcut sütunlara eşlenir — Örnek adı → name · Örnek türü →
species · Hücre hattı / fantom kodu → breed · Grup → owner · Not → vet_contact (PatientScreen `formAlanlari`; yaş / kilo YOK). PDF bunu
bilmiyordu: hasta raporunun BAŞLIK tablosu (`_add_patient_header`) araştırma notunu "Veteriner: 24 saat inkübasyon", grubu "Sahip: Deney
grubu", petriyi "Yaş: Belirtilmemiş" diye basıyordu (INC-D-41 yalnız seans tablosunun veteriner YEDEĞİNİ kapattı). Artık araştırma kaydında
(aynı `_arastirma_kaydi_mi` koşulu: seans profili araştırma YA DA kaydın profili araştırma) başlık ve seans tablosu UX-040 etiketleriyle;
boş yaş / ağırlık satırı basılmaz (doluysa basılır — eski kayıt). Veteriner kaydında tablo AYNEN. İlk sütun en uzun etiketi taşır (taşma yok).
APARAT: TE-7'nin gerçek yolu (TreatmentHistoryDB + PatientDatabase geçici + generate_patient_report / generate_session_report). Beklenen
etiketler ürün kataloğundan OKUNMAZ — TR / EN burada sabit.
"""

from __future__ import annotations

import pytest
from test_TE7_pdf_seans_raporu_hasta_bobin_surum_sure import (  # noqa: F401
    HASTA,
    T0,
    _rapor,
    o,
)

NOT = "24 saat inkübasyon"
ORNEK = {
    "name": "Pamuk",
    "species": "Hücre kültürü",
    "breed": "HeLa",
    "owner": "Deney grubu",
    "vet_contact": NOT,
    "profil": "researcher",
}
B = {  # hasta raporu BAŞLIK tablosu
    "tr": {
        "vet": [
            "Hasta Adı:",
            "Hasta Soyadı:",
            "Yaş:",
            "Tür:",
            "Irk:",
            "Ağırlık:",
            "Sahip:",
            "Veteriner:",
            "İlk Seans:",
        ],
        "ornek": ["Örnek Adı:", "Örnek Türü:", "Hücre Hattı / Fantom Kodu:", "Grup:", "Not:", "İlk Seans:"],
        "ornekDolu": [
            "Örnek Adı:",
            "Yaş:",
            "Örnek Türü:",
            "Hücre Hattı / Fantom Kodu:",
            "Ağırlık:",
            "Grup:",
            "Not:",
            "İlk Seans:",
        ],
        "deger": {
            "Örnek Adı:": "Pamuk",
            "Örnek Türü:": "Hücre kültürü",
            "Hücre Hattı / Fantom Kodu:": "HeLa",
            "Grup:": "Deney grubu",
            "Not:": NOT,
        },
    },
    "en": {
        "vet": [
            "Patient Name:",
            "Patient Surname:",
            "Age:",
            "Species:",
            "Breed:",
            "Weight:",
            "Owner:",
            "Veterinarian:",
            "First Session:",
        ],
        "ornek": ["Sample Name:", "Sample Type:", "Cell Line / Phantom Code:", "Group:", "Note:", "First Session:"],
        "ornekDolu": [
            "Sample Name:",
            "Age:",
            "Sample Type:",
            "Cell Line / Phantom Code:",
            "Weight:",
            "Group:",
            "Note:",
            "First Session:",
        ],
        "deger": {
            "Sample Name:": "Pamuk",
            "Sample Type:": "Hücre kültürü",
            "Cell Line / Phantom Code:": "HeLa",
            "Group:": "Deney grubu",
            "Note:": NOT,
        },
    },
}
S = {  # seans raporu bilgi tablosunun hasta bölümü (satır 4 → "Tedavi Modu"ndan önce)
    "tr": {
        "vet": ["Hasta Adı", "Hasta Yaşı", "Tür/Irk", "Ağırlık", "Sahip"],
        "ornek": ["Örnek Adı", "Tür / Hücre Hattı", "Grup"],
        "deger": {"Örnek Adı": "Pamuk", "Tür / Hücre Hattı": "Hücre kültürü / HeLa", "Grup": "Deney grubu"},
        "sonraki": "Durum",
    },
    "en": {
        "vet": ["Patient Name", "Patient Age", "Species/Breed", "Weight", "Owner"],
        "ornek": ["Sample Name", "Type / Cell Line", "Group"],
        "deger": {"Sample Name": "Pamuk", "Type / Cell Line": "Hücre kültürü / HeLa", "Group": "Deney grubu"},
        "sonraki": "Status",
    },
}


def _kayitli_seans(o, kayit, seans_profili):
    kimlik = o.hdb.add_patient(dict(kayit))
    pid = o.db.upsert_patient({"name": "Pamuk", "patient_uuid": kimlik})
    sid = o.db.start_session(treatment_mode="Manuel", patient_name="Pamuk", profil=seans_profili)
    assert sid, "aparat: seans yazılamadı"
    o.db.set_session_meta(sid, started_epoch=T0, ended_epoch=T0 + 4.0, patient_id=pid)
    o.db.end_session(sid, duration_minutes=0, session_status="stopped")
    return sid


def _tablo(story, etiket):
    """`etiket`i ilk sütununda taşıyan iki sütunlu tablo (sıra korunur)."""
    for x in story:
        if type(x).__name__ == "Table" and all(len(r) == 2 for r in x._cellvalues):
            if etiket in [str(r[0]) for r in x._cellvalues]:
                return x
    return None


def _baslik(o, dil, kayit, seans_profili="researcher"):
    _kayitli_seans(o, kayit, seans_profili)
    _yol, story = _rapor(o, ["hasta"], dil, tur="hasta")
    t = _tablo(story, B[dil]["vet"][-1])  # "İlk Seans:" iki tabloda da var
    assert t is not None, "aparat: hasta raporu başlık tablosu yok"
    return t


def _satirlar(t):
    return [str(r[0]) for r in t._cellvalues], {str(r[0]): r[1] for r in t._cellvalues}


@pytest.mark.parametrize("dil", ["tr", "en"])
def test_KRITIK_INCE26_hasta_raporu_basliginda_arastirma_NOTU_veteriner_diye_BASILMAZ(o, dil):
    etiketler, d = _satirlar(_baslik(o, dil, ORNEK))
    vet_etiketi = B[dil]["vet"][7]
    assert d.get(vet_etiketi) != NOT and NOT not in [d.get(k) for k in B[dil]["vet"]], (
        f"araştırma notu başlıkta veteriner / sahip etiketiyle basıldı ({dil}): {d}"
    )
    assert d.get(B[dil]["ornek"][4]) == NOT, f"araştırma notu 'Not' satırında değil ({dil}): {d}"


@pytest.mark.parametrize("dil", ["tr", "en"])
def test_INCE22_hasta_raporu_basligi_arastirma_kaydinda_UX040_etiketleri_ve_SIRA(o, dil):
    etiketler, d = _satirlar(_baslik(o, dil, ORNEK))
    assert etiketler == B[dil]["ornek"], f"araştırma başlığı etiketleri / sırası ({dil}): {etiketler}"
    assert {k: d[k] for k in B[dil]["deger"]} == B[dil]["deger"], d


@pytest.mark.parametrize("dil", ["tr", "en"])
def test_INCE22_arastirma_kaydinda_DOLU_yas_agirlik_BASILIR(o, dil):
    etiketler, d = _satirlar(_baslik(o, dil, dict(ORNEK, age="2", weight="0.03")))
    assert etiketler == B[dil]["ornekDolu"], f"dolu yaş / ağırlık satırı düştü ({dil}): {etiketler}"
    # INC-E-22 / INC-E-31 (2): arayüz kartı biçimi
    beklenen = {"tr": ("2 yıl", "0,03 kg"), "en": ("2 years", "0.03 kg")}[dil]
    assert (d[B[dil]["ornekDolu"][1]], d[B[dil]["ornekDolu"][4]]) == beklenen, d


@pytest.mark.parametrize(
    "kayit,seans_profili",
    [
        (dict(ORNEK, profil="veterinarian"), "researcher"),  # yalnız SEANS araştırma
        (ORNEK, "veterinarian"),  # yalnız KAYIT araştırma
    ],
    ids=["seans_profili", "kayit_profili"],
)
def test_INCE26_arastirma_kosulu_INCD41_ile_AYNI(o, kayit, seans_profili):
    etiketler, _d = _satirlar(_baslik(o, "tr", kayit, seans_profili))
    assert etiketler == B["tr"]["ornek"], etiketler


@pytest.mark.parametrize("dil", ["tr", "en"])
def test_INCE26_veteriner_kaydinda_baslik_AYNEN(o, dil):
    etiketler, d = _satirlar(_baslik(o, dil, dict(HASTA, profil="veterinarian"), "veterinarian"))
    assert etiketler == B[dil]["vet"], f"veteriner başlığı değişti ({dil}): {etiketler}"
    assert d[B[dil]["vet"][7]] == HASTA["vet_contact"] and d[B[dil]["vet"][6]] == HASTA["owner"], d


def _seans_tablosu(o, dil, kayit, seans_profili):
    sid = _kayitli_seans(o, kayit, seans_profili)
    _yol, story = _rapor(o, [sid], dil)
    t = _tablo(story, S[dil]["sonraki"])
    assert t is not None, "aparat: seans bilgi tablosu yok"
    etiketler = [str(r[0]) for r in t._cellvalues]
    return etiketler[4 : etiketler.index(S[dil]["sonraki"])], {str(r[0]): r[1] for r in t._cellvalues}


@pytest.mark.parametrize("dil", ["tr", "en"])
def test_INCE22_seans_raporu_arastirma_kaydinda_ORNEK_etiketleri(o, dil):
    hasta_bolumu, d = _seans_tablosu(o, dil, ORNEK, "researcher")
    assert hasta_bolumu == S[dil]["ornek"], f"seans tablosu araştırma etiketleri ({dil}): {hasta_bolumu}"
    assert {k: d[k] for k in S[dil]["deger"]} == S[dil]["deger"], d


@pytest.mark.parametrize(
    "dil, beklenen",
    [
        ("tr", ["Örnek Adı", "Yaş", "Tür / Hücre Hattı", "Ağırlık", "Grup"]),
        ("en", ["Sample Name", "Age", "Type / Cell Line", "Weight", "Group"]),
    ],
)
def test_INCE22_seans_raporu_arastirma_kaydinda_DOLU_yas_agirlik_BASILIR(o, dil, beklenen):
    """INC-E-34 (3) (Y679, E-G5b-5 G5b5-D5 / PUI-8): yaşı dolu eski araştırma örneğinde seans tablosu klinik "Hasta Yaşı" / "Patient Age"
    basıyordu (başlık tablosu nötr "Yaş:"); INC-E-26'nın gidermeye çalıştığı klinik terim sızıntısı — satır nötr "Yaş" / "Age"."""
    hasta_bolumu, _d = _seans_tablosu(o, dil, dict(ORNEK, age="2", weight="0.03"), "researcher")
    assert hasta_bolumu == beklenen, hasta_bolumu
    assert not any(e in hasta_bolumu for e in ("Hasta Yaşı", "Patient Age")), "araştırma raporunda klinik terim"


def test_KRITIK_INCE26_GERCEK_yol_seansin_YAZILI_profili_okunur_INCD41_esi(o):
    """Geçmiş satırı (`get_session_history`) seansın yazılı profilini TAŞIMAZ: Manuel araştırma seansı + profili veteriner / boş kayıt
    eskiden veteriner sayılıyordu (INC-D-41'in yedek atlaması gerçek yolda yalnız AI Pro önekinde çalışıyordu). Ayrıntı satırından okunur."""
    kayit = dict(ORNEK, profil="")
    hasta_bolumu, d = _seans_tablosu(o, "tr", kayit, "researcher")
    assert hasta_bolumu == S["tr"]["ornek"], hasta_bolumu
    assert d["Veteriner"] == "Belirtilmemiş", f"araştırma notu seans tablosunda veteriner diye: {d['Veteriner']!r}"


@pytest.mark.parametrize("dil", ["tr", "en"])
def test_INCE22_seans_raporu_veteriner_kaydinda_AYNEN(o, dil):
    hasta_bolumu, _d = _seans_tablosu(o, dil, dict(HASTA, profil="veterinarian"), "veterinarian")
    assert hasta_bolumu == S[dil]["vet"], hasta_bolumu


@pytest.mark.parametrize("dil", ["tr", "en"])
@pytest.mark.parametrize("kip", ["vet", "ornek"])
def test_INCE22_baslik_etiketleri_ILK_SUTUNA_SIGAR(o, dil, kip):
    """Düz metin hücre sarılmaz, taşar: her etiketin çizim genişliği ilk sütunun iç genişliğini (dolgu 6 + 6 pt) AŞMAZ."""
    from reportlab.pdfbase.pdfmetrics import stringWidth

    kayit = dict(HASTA, profil="veterinarian") if kip == "vet" else ORNEK
    t = _baslik(o, dil, kayit, "veterinarian" if kip == "vet" else "researcher")
    tasan = [
        (str(r[0]), round(stringWidth(str(r[0]), o.g.unicode_font_bold, 11), 1), round(t._colWidths[0] - 12.0, 1))
        for r in t._cellvalues
        if stringWidth(str(r[0]), o.g.unicode_font_bold, 11) > t._colWidths[0] - 12.0 + 0.01
    ]
    assert not tasan, f"başlık etiketi ilk sütuna sığmıyor ({dil}, {kip}): {tasan}"
    assert sum(t._colWidths) <= 17 * 28.3465 + 0.01, "tablo A4 metin alanından (17 cm) geniş"
