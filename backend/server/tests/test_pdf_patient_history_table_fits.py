# -*- coding: utf-8 -*-
"""YENİ-A5 eki (2.4.4) — hasta raporunun "SEANS GEÇMİŞİ" tablosunda hiçbir yazı sütun çizgisini aşmaz.

ÖLÇÜLEN: "Yoğunluk (mT)" sütunu kaldırılırken genişliği listede kaldı (5 sütun, 6 genişlik). ReportLab fazlayı sessizce atar: "Hedef" 3 cm
yerine 2 cm'e düştü, "Enflamasyon Azaltma" çizgiyi aşıyordu; AI Pro modu ve İngilizce "Duration (min)" / "Frequency (Hz)" da sığmıyordu.
Ölçü üretilen PDF'ten alınır: yazının kutusu ile çizilen dikey çizgiler."""

from __future__ import annotations

import json
import re

import pytest

from pemf_testkit import cross as capraz
from pemf_testkit.shared.TE7_pdf_session_report_patient_coil_version import _rapor, _seans, o  # noqa: F401

fitz = capraz.paket_yoksa_atla("fitz", sebep="PyMuPDF yok -> PDF çizimi ölçülemez")

DILLER = ("tr", "en")
SUTUN = 5
CM = 72 / 2.54


def _seanslar() -> list[dict]:
    """Ürünün yazabildiği her mod ve hedef; frekans aralığı ve süre en uzun yazımıyla."""
    from pemf_backend.session import session_status as sd

    ai_pro = [f"Kedi Organ · {organ}" for organ in sd.AI_PRO_ORGAN]
    ai_pro += [f"Fantom Tümör · {h}" for h in ("Tümör T1", "Tümör (otomatik)")]
    ai_pro += [f"Petri Kuyu · {h}" for h in ("Kuyu C2", "Kuyu (otomatik)", *sd.AI_PRO_KAYIT_HEDEFI)]
    modlar = [*sd.MOD_ETIKETLERI, "AI", *(sd.AI_PRO_ONEK + m for m in ai_pro)]
    hedefler = [*sd.HEDEF_ETIKETLERI, *sd.AI_PRO_KAYIT_HEDEFI, "Kuyu C2", "Tümör T1"]
    ayar = {"duty": 25.0, "phase": 0.0, "duration_minutes": 1.0}
    ayarlar = json.dumps([{"coil_id": i, "frequency": f, **ayar} for i, f in ((1, 17.83), (2, 147.25))])
    ortak = {"session_date": "2026-12-29", "duration_minutes": 1440, "frequency_hz": 147.25}
    ortak |= {"baslatma_turu": "bobin", "bobin_ayarlari": ayarlar}
    return [
        {**ortak, "id": 1, "treatment_mode": m, "target_condition": hedefler[i % len(hedefler)]}
        for i, m in enumerate(modlar)
    ]


def _dikey_cizgiler(sayfa) -> list[tuple[float, float, float]]:
    """Sayfadaki dikey çizgiler → (x, üst, alt)."""
    parcalar = [p for c in sayfa.get_drawings() for p in c["items"] if p[0] == "l"]
    return [(a.x, min(a.y, b.y), max(a.y, b.y)) for _, a, b in parcalar if abs(a.x - b.x) < 0.01 and a.y != b.y]


def _asanlar(sayfa) -> list[str]:
    """Bir dikey çizginin üzerinden geçen yazılar."""
    cizgiler = _dikey_cizgiler(sayfa)
    yazilar = [s for b in sayfa.get_text("dict")["blocks"] for satir in b.get("lines", []) for s in satir["spans"]]
    return [
        s["text"]
        for s in yazilar
        for x, ust, alt in cizgiler
        if s["text"].strip()  # iki hücrenin arasına MuPDF'in koyduğu boşluk
        if ust <= (s["bbox"][1] + s["bbox"][3]) / 2 <= alt and s["bbox"][0] + 0.5 < x < s["bbox"][2] - 0.5
    ]


def _dilde(dil, islev, *a):
    from pemf_backend.common import translate as ceviri

    jeton = ceviri.istek_dili_var.set(dil)
    try:
        return islev(*a)
    finally:
        ceviri.istek_dili_var.reset(jeton)


@pytest.mark.parametrize("dil", DILLER)
def test_KRITIK_gecmis_tablosunda_hicbir_yazi_cizgiyi_ASMAZ(o, dil):  # noqa: F811
    story: list = []
    _dilde(dil, o.g._add_patient_treatment_history, story, _seanslar())
    yol = str(o.tmp / f"gecmis_{dil}.pdf")
    o.g._build_pdf(story, yol, "gecmis")
    with fitz.open(yol) as d:
        yazi = " ".join(s.get_text() for s in d)
        assert "17,83–147,25" in yazi or "17.83–147.25" in yazi, "aparat: en uzun frekans aralığı çizilmedi"
        for sayfa in d:
            xler = sorted({round(x, 1) for x, *_ in _dikey_cizgiler(sayfa)})
            assert len(xler) == SUTUN + 1, f"aparat: {SUTUN} sütunun çizgileri bulunamadı: {xler}"
            assert xler[0] >= 2 * CM and xler[-1] <= sayfa.rect.width - 2 * CM, f"tablo kenar boşluğuna taştı: {xler}"
            assert not _asanlar(sayfa), f"sütuna sığmayan yazı: {sorted(set(_asanlar(sayfa)))}"


@pytest.mark.parametrize("dil", DILLER)
def test_hasta_raporunun_butun_tablolarinda_sutun_ve_genislik_sayisi_AYNI(o, dil, monkeypatch):  # noqa: F811
    """ReportLab fazla genişliği sessizce atar; listede kalan artık genişlik sonraki sütunları kaydırır."""
    from pemf_backend.reports import pdf_report_generator as uretec

    sayilar = []

    class _Tablo(uretec.Table):
        def __init__(self, veri, *a, **k):
            if k.get("colWidths"):
                sayilar.append((max(map(len, veri)), len(k["colWidths"])))
            super().__init__(veri, *a, **k)

    monkeypatch.setattr(uretec, "Table", _Tablo)
    _seans(o, sure_sn=450.0, dakika=7)
    yol, _ = _rapor(o, ["hasta"], dil, tur="hasta")
    assert (SUTUN, SUTUN) in sayilar and len(sayilar) >= 3, f"aparat: tablolar sayılmadı {sayilar}"
    assert not [s for s in sayilar if s[0] != s[1]], f"(sütun, genişlik): {sayilar}"
    with fitz.open(yol) as d:
        assert not [y for sayfa in d for y in _asanlar(sayfa)]


def test_KARSIT_olcu_cizgiyi_asan_yaziyi_YAKALAR(tmp_path):
    from reportlab.lib import colors
    from reportlab.platypus import SimpleDocTemplate, Table

    yol = str(tmp_path / "dar.pdf")
    veri = [["Enflamasyon Azaltma", "kısa"], ["kısa", "Enflamasyon Azaltma"]]
    SimpleDocTemplate(yol).build(
        [Table(veri, colWidths=[60, 200], style=[("GRID", (0, 0), (-1, -1), 1, colors.black)])]
    )
    with fitz.open(yol) as d:
        assert [re.sub(r"\s+", " ", y) for y in _asanlar(d[0])] == ["Enflamasyon Azaltma"]
