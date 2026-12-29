# -*- coding: utf-8 -*-
"""BG43 · BG49 · BG62 · BG93 (gerçek kullanıcı denemesi, 2.4.4) — PDF okuyucusunun diliyle konuşur.

ÖLÇÜLEN: hayvan sahibinin seans PDF'inde kendi hayvanı "Hasta"; araştırma raporunda "Veteriner Uygulaması", "Veteriner: …", analiz
PDF'inde "Hayvan sahibi ve veteriner hekim için özet", "Hasta: Petri 24-1" ve ham uyarı ("oblique_view: olcek degisimi …"); ekrandaki
çekince (örtülü kulak / göz skoru yanıltır) veterinere giden PDF'te yoktu; hasta adındaki emoji boş kare çıkıyordu ("Pati □").
Beklenen metinler burada SABİT; PDF gerçek yoldan üretilir (geçici DB)."""

from __future__ import annotations

import pytest

from pemf_testkit import cross as capraz
from pemf_testkit.shared.ai_report_pdf import analiz  # noqa: F401
from pemf_testkit.shared.TE7_pdf_session_report_patient_coil_version import T0, _pdf_metni, _rapor, o  # noqa: F401

PROFILES = ("veterinarian", "pet_owner", "researcher")
#: profil → (dil → (seans raporunda OLAN, OLMAYAN))
SESSION_TEXT = {
    "veterinarian": {
        "tr": (
            ["Hasta Adı", "Hasta Yaşı", "Hasta Notları:", "Veteriner Uygulaması", "Veteriner PEMF Seans"],
            ["Örnek", "Hayvan"],
        ),
        "en": (["Patient Name", "Patient Notes:", "Veterinary Application"], ["Sample", "Pet "]),
    },
    "pet_owner": {
        "tr": (["Hayvanın Adı", "Yaş", "Notlar:"], ["Hasta", "Örnek"]),
        "en": (["Pet Name", "Age", "Notes:"], ["Patient", "Sample"]),
    },
    "researcher": {
        "tr": (
            ["Örnek Adı", "Örnek Notları:", "Araştırma Uygulaması", "Araştırmacı", "PEMF Araştırma Sistemi"],
            ["Hasta", "Veteriner"],
        ),
        "en": (
            ["Sample Name", "Sample Notes:", "Research Application", "Researcher", "PEMF Research System"],
            ["Patient", "Veterinar"],
        ),
    },
}
PATIENT_TEXT = {
    "veterinarian": {"tr": (["HASTA RAPORU: PAMUK", "Hasta Soyadı:", "HASTA İSTATİSTİKLERİ"], ["HAYVAN"]), "en": (["PATIENT REPORT: PAMUK"], ["PET"])},
    "pet_owner": {"tr": (["HAYVAN RAPORU: PAMUK", "Hayvanın Adı:", "HAYVANIN İSTATİSTİKLERİ"], ["Hasta", "HASTA", "Soyadı"]), "en": (["PET REPORT: PAMUK", "Pet Name:", "PET STATISTICS"], ["Patient", "PATIENT", "Surname"])},
    "researcher": {"tr": (["ÖRNEK RAPORU: PAMUK", "Araştırma Uygulaması", "PEMF Araştırma Sistemi"], ["HASTA", "Veteriner"]), "en": (["SAMPLE REPORT: PAMUK", "Research Application"], ["PATIENT", "Veterinar"])},
}  # fmt: skip


def _session(o, profile, name="Pamuk", surname=None):
    uuid = o.hdb.add_patient({"name": name, "species": "Kedi", "age": "3", "profil": profile})
    pid = o.db.upsert_patient({"name": name, "patient_uuid": uuid})
    sid = o.db.start_session(treatment_mode="Manuel", patient_name=name, profil=profile)
    o.db.set_session_meta(sid, started_epoch=T0, ended_epoch=T0 + 90.0, patient_id=pid)
    if surname:
        o.db.set_session_parameter(sid, "patient_surname", surname, "")
    o.db.end_session(sid, duration_minutes=1, patient_notes="iyi", session_status="completed")
    return sid


def _check(text, expected):
    present, absent = expected
    assert not [x for x in present if x not in text], text
    assert not [x for x in absent if x in text], text


@pytest.mark.parametrize("lang", ["tr", "en"])
@pytest.mark.parametrize("profile", PROFILES)
def test_session_report_names_the_subject(o, profile, lang):  # noqa: F811
    path, _story = _rapor(o, [_session(o, profile)], lang)
    _check(_pdf_metni(path), SESSION_TEXT[profile][lang])


@pytest.mark.parametrize("lang", ["tr", "en"])
@pytest.mark.parametrize("profile", PROFILES)
def test_patient_report_names_the_subject(o, profile, lang):  # noqa: F811
    path, _story = _rapor(o, [_session(o, profile)], lang, tur="hasta")
    _check(_pdf_metni(path), PATIENT_TEXT[profile][lang])


def test_owner_surname_is_written_only_when_present(o):  # noqa: F811
    from pemf_backend.common import translate as ceviri

    sid, story = _session(o, "pet_owner", surname="Kara"), []
    token = ceviri.istek_dili_var.set("tr")
    try:
        o.g._add_patient_header(story, {"id": sid, "patient_name": "Pamuk", "profil": "pet_owner"}, "Pamuk")
    finally:
        ceviri.istek_dili_var.reset(token)
    table = next(x for x in story if type(x).__name__ == "Table")
    assert table._cellvalues[:2] == [["Hayvanın Adı:", "Pamuk"], ["Soyadı:", "Kara"]]


def test_mixed_report_keeps_the_general_header(o):  # noqa: F811
    path, _story = _rapor(o, [_session(o, "researcher"), _session(o, "veterinarian", name="Boncuk")], "tr")
    text = _pdf_metni(path)
    assert "Veteriner Uygulaması" in text and "Örnek Adı" in text and "Hasta Adı" in text


def test_empty_report_keeps_the_general_header(o):  # noqa: F811
    path, _story = _rapor(o, [987654], "tr")
    assert "Veteriner Uygulaması" in _pdf_metni(path)


def test_ampersand_in_the_name_is_readable_in_the_title(o):  # noqa: F811
    from pemf_backend.common import translate as ceviri

    story: list = []
    token = ceviri.istek_dili_var.set("tr")
    try:
        o.g._add_patient_header(story, {"id": 1, "patient_name": "Ali & Can"}, "Ali & Can")
    finally:
        ceviri.istek_dili_var.reset(token)
    assert story[0].getPlainText() == "HASTA RAPORU: ALI & CAN"


@pytest.mark.parametrize(
    "raw, printed",
    [
        ("Pati 🐶", "Pati"),
        ("Pati 🐶 Can", "Pati Can"),
        ("👩🏽‍🦰 Ayşe", "Ayşe"),
        ("🇹🇷 Efe", "Efe"),
        ("Şeker • 39 °C — iyi", "Şeker • 39 °C — iyi"),
        ("猫", "猫"),  # yazı tipinin bilmediği HARF silinmez (metin eksilmiş sanılmasın)
        ("  iki  boşluk ", "  iki  boşluk "),
    ],
)
def test_emoji_is_skipped_not_boxed(o, raw, printed):  # noqa: F811
    from pemf_backend.reports.pdf_report_generator import _basilabilir

    assert _basilabilir(raw) == printed


def test_emoji_name_in_the_real_report(o):  # noqa: F811
    path, story = _rapor(o, [_session(o, "veterinarian", name="Pati 🐶")], "tr")
    text = _pdf_metni(path)
    assert "Pati" in text and "🐶" not in text and "\ufffd" not in text and "□" not in text
    tables = [x for x in story if type(x).__name__ == "Table"]
    cells = [str(c) for t in tables for r in t._cellvalues for c in r]
    assert "Pati" in cells and not [c for c in cells if "🐶" in c]


def test_without_unicode_font_only_symbols_are_dropped(monkeypatch):
    from pemf_backend.reports import pdf_report_generator as pg

    monkeypatch.setitem(pg._SEKILLER, "tablo", None)
    assert pg._basilabilir("Pati ☂ 39 °C") == "Pati 39 °C"


# ------------------------------------------------------------------ yapay zekâ analiz PDF'i


def _items(record, lang="tr"):
    from pemf_backend.common import translate as ceviri
    from pemf_backend.reports.ai_report_items import analiz_pdf_ogeleri

    token = ceviri.istek_dili_var.set(lang)
    try:
        return analiz_pdf_ogeleri(record)
    finally:
        ceviri.istek_dili_var.reset(token)


@pytest.mark.parametrize(
    "mode, tr, en",
    [("veterinarian", "Hasta", "Patient"), ("pet_owner", "Hayvan", "Pet"), ("researcher", "Örnek", "Sample")],
)
def test_analysis_names_the_subject(mode, tr, en):
    record = {"mode": mode, "module_id": "em_petri", "patient_name": "Petri 24-1"}
    assert _items(record)[0] == {"etiket": tr, "aciklama": "Petri 24-1"}
    assert _items(record, "en")[0] == {"etiket": en, "aciklama": "Petri 24-1"}


def test_research_analysis_has_no_clinical_sentence():
    record = {
        "mode": "researcher",
        "module_id": "em_petri",
        "review_note": "tamam",
        "result_detail": {"low_confidence": True},
    }
    flat = " ".join(x["etiket"] + " " + x["aciklama"] for x in _items(record))
    assert "Araştırmacının değerlendirmesi tamam" in flat and "ölçümü yineleyin" in flat and "araştırma içindir" in flat
    assert "eteriner" not in flat and "tanı" not in flat
    clinical = " ".join(x["etiket"] + " " + x["aciklama"] for x in _items({**record, "mode": "veterinarian"}))
    assert "Veteriner hekim değerlendirmesi tamam" in clinical and "Kesin tanı" in clinical and "danışın" in clinical


@pytest.mark.parametrize("lang, start", [("tr", "Bu model yüz noktalarının"), ("en", "This model does not report")])
def test_covered_face_caveat_reaches_the_veterinarian(lang, start):
    shown = [
        x["aciklama"]
        for x in _items({"result_detail": {"nokta_gorunurlugu_dogrulanmadi": True}}, lang)
        if "aciklama" in x
    ]
    assert [x for x in shown if x.startswith(start)]
    hidden = [x["aciklama"] for x in _items({"result_detail": {"nokta_gorunurlugu_dogrulanmadi": False}}, lang)]
    assert not [x for x in hidden if x.startswith(start)]


def test_raw_warning_codes_are_translated():
    from pemf_backend.common import translate as ceviri
    from pemf_backend.reports.ai_report_items import UYARI_KODLARI, uyari_satirlari

    token = ceviri.istek_dili_var.set("tr")
    try:
        lines, skipped = uyari_satirlari(
            [
                "oblique_view: olcek degisimi x1.34, egiklik 12 derece",
                "ring_unavailable: ring_partial: halkanin %31'i gorunur",
                "kd_ayar_gudumlu: 3 tumor",
                "few_candidates",
                "Kedi görüntüde kısmen kesilmiş",
                "oblique_view: ikinci kez",
                " ",
            ]
        )
        assert lines == [
            "Kamera örneğe dik değildi; tam tepeden yeniden çekin.",
            "Yeşil bobin halkasının büyük kısmı görüntüde yok; halkayı kadraja alıp yeniden çekin.",
            "Kuyular görüntüden yeterince doğrulanamadı; iyi ışıkta, dik ve yakından yeniden çekin.",
            "Kedi görüntüde kısmen kesilmiş",
        ]
        assert skipped == 1
        assert uyari_satirlari("oblique_view: x") == ([lines[0]], 0) and uyari_satirlari(None) == ([], 0)
        for code, key in UYARI_KODLARI.items():
            assert ceviri.t(key) != key and code not in ceviri.t(key)
    finally:
        ceviri.istek_dili_var.reset(token)
    record = {"mode": "researcher", "result_detail": {"warnings": ["oblique_view: olcek", "kd_ayar_gudumlu: 3"]}}
    items = _items(record)
    assert {"etiket": "Uyarılar", "satirlar": ["Kamera örneğe dik değildi; tam tepeden yeniden çekin."]} in items
    assert [x for x in items if "bu rapora alınmadı" in x.get("aciklama", "")], "atlanan kod not olarak söylenir"
    many = _items({"result_detail": {"warnings": [f"uyarı {i}" for i in range(30)]}})[0]["satirlar"]
    assert len(many) == 9 and many[-1] == "… (30 öğe)", "uzun liste kırpılır ve kırpıldığı söylenir"
    assert len(_items({"result_detail": {"warnings": [f"uyarı {i}" for i in range(8)]}})[0]["satirlar"]) == 8


@pytest.mark.parametrize(
    "mode, present, absent",
    [
        ("researcher", ["Araştırma kaydı özeti", "Örnek"], ["veteriner hekim için özet", "Hasta"]),
        ("pet_owner", ["Hayvan sahibi ve veteriner hekim için özet", "Hayvan"], ["Araştırma kaydı özeti", "Hasta"]),
    ],
)
def test_analysis_pdf_end_to_end(analiz, mode, present, absent):  # noqa: F811
    from fastapi.testclient import TestClient
    from pemf_backend.api import api_server

    fitz = capraz.paket_yoksa_atla("fitz", sebep="PyMuPDF yok -> PDF metni cikarilamaz")
    db, _sid = analiz
    sid = db.add_ai_analysis(mode=mode, module_id="cell_scratch", module_label="Yara", patient_name="Mia 🐱")
    with db._get_connection() as conn:
        conn.execute("UPDATE ai_analyses SET created_at = '2026-12-05T09:10:11' WHERE id = ?", (sid,))
        conn.commit()
    with TestClient(api_server.app, client=("127.0.0.1", 51234)) as c:
        r = c.get(f"/api/ai/log/{sid}/pdf", headers={"X-PEMF-Dil": "tr"})
    assert r.status_code == 200, r.text
    assert f'filename="PEMF_Yapay_Zeka_Mia_2026-12-05_{sid}.pdf"' in r.headers["content-disposition"]
    with fitz.open(stream=r.content, filetype="pdf") as d:
        text = " ".join(" ".join(page.get_text().split()) for page in d)
    _check(text, (present, absent))
