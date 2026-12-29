# -*- coding: utf-8 -*-
"""YENİ-A6 (gerçek kullanıcı denemesi, 2.4.4) — PDF hayvan türünü rapor dilinde yazar.

ÖLÇÜLEN: İngilizce seans raporunda "Species/Breed: Köpek / Kangal"; ekranda aynı hasta "Dog · Kangal". Tür kayıtta seçildiği dildeki
sözcükle durur ("Köpek" ya da "Dog"); ekran (`utils/species.ts`) gösterirken çevirir, PDF ham sözcüğü basıyordu.
KURAL: tanınan tür rapor dilinde, tanınmayan tür ve ırk yazıldığı gibi. Sunucunun tablosu ekranınkinden ayrışırsa eşlik testi düşer."""

from __future__ import annotations

import json
import re

import pytest

from pemf_testkit import kok
from pemf_testkit.shared.TE7_pdf_session_report_patient_coil_version import T0, _pdf_metni, _rapor, o  # noqa: F401

ARAYUZ = kok() / "frontend" / "ui" / "src"
DILLER = ("tr", "en")


def _tur(deger, dil):
    from pemf_backend.common import translate as ceviri
    from pemf_backend.reports.pdf_report_generator import _tur_metni

    jeton = ceviri.istek_dili_var.set(dil)
    try:
        return _tur_metni(deger)
    finally:
        ceviri.istek_dili_var.reset(jeton)


def _seans(o, tur, irk, profil="veterinarian"):  # noqa: F811
    uuid = o.hdb.add_patient({"name": "Karabaş", "species": tur, "breed": irk, "profil": profil})
    pid = o.db.upsert_patient({"name": "Karabaş", "patient_uuid": uuid})
    sid = o.db.start_session(treatment_mode="Manuel", patient_name="Karabaş", profil=profil)
    o.db.set_session_meta(sid, started_epoch=T0, ended_epoch=T0 + 90.0, patient_id=pid)
    o.db.end_session(sid, duration_minutes=1, session_status="completed")
    return sid


def _hasta_raporu(o, dil) -> str:  # noqa: F811
    from pemf_backend.common import translate as ceviri

    yol, jeton = str(o.tmp / f"hasta_{dil}.pdf"), ceviri.istek_dili_var.set(dil)
    try:
        o.g.generate_patient_report(patient_name="Karabaş", output_path=yol)
    finally:
        ceviri.istek_dili_var.reset(jeton)
    return _pdf_metni(yol)


@pytest.mark.parametrize(
    "profil, kayitli, irk, seans, hasta",
    [
        (
            "veterinarian",
            "Köpek",
            "Kangal",
            {"tr": "Tür/Irk Köpek / Kangal", "en": "Species/Breed Dog / Kangal"},
            {"tr": "Tür: Köpek Irk: Kangal", "en": "Species: Dog Breed: Kangal"},
        ),
        (
            "veterinarian",
            "Dog",
            "Kangal",
            {"tr": "Tür/Irk Köpek / Kangal", "en": "Species/Breed Dog / Kangal"},
            {"tr": "Tür: Köpek", "en": "Species: Dog"},
        ),
        (
            "researcher",
            "Fantom",
            "F-12",
            {"tr": "Fantom / F-12", "en": "Phantom / F-12"},
            {"tr": "Örnek Türü: Fantom", "en": "Sample Type: Phantom"},
        ),
        (
            "veterinarian",
            "Tavşan",
            "Van",
            {"tr": "Tür/Irk Tavşan / Van", "en": "Species/Breed Tavşan / Van"},
            {"tr": "Tür: Tavşan", "en": "Species: Tavşan"},
        ),
    ],
)
@pytest.mark.parametrize("dil", DILLER)
def test_KRITIK_iki_raporda_tur_RAPOR_DILINDE(o, profil, kayitli, irk, seans, hasta, dil):  # noqa: F811
    sid = _seans(o, kayitli, irk, profil)
    metin = _pdf_metni(_rapor(o, [sid], dil)[0])
    assert seans[dil] in metin, metin
    metin = _hasta_raporu(o, dil)
    assert hasta[dil] in metin, metin


def test_tur_yazimi_harf_ve_bosluk_duyarsiz_taninmayan_AYNEN():
    assert [_tur(v, "en") for v in ("KEDİ", " kedi ", "cat", "Petri", "petri dish", "Doku")] == [
        "Cat",
        "Cat",
        "Cat",
        "Petri dish",
        "Petri dish",
        "Tissue",
    ]
    assert _tur("Petri dish", "tr") == "Petri" and _tur("Kedi (sokak)", "en") == "Kedi (sokak)"


def test_IRK_cevrilmez_ve_silinen_tur_bos_kalir():
    from pemf_backend.common import translate as ceviri
    from pemf_backend.reports.pdf_report_generator import _hasta_degeri

    hasta = {"species": "Kedi", "breed": "Kedi", "owner": "Kedi"}
    jeton = ceviri.istek_dili_var.set("en")
    try:
        assert [_hasta_degeri({}, hasta, a) for a in ("species", "breed", "owner")] == ["Cat", "Kedi", "Kedi"]
        assert _hasta_degeri({}, {"species": " "}, "species") is None
        assert _hasta_degeri({"patient_species": {"value": "Köpek"}}, hasta, "species") == "Dog"
    finally:
        ceviri.istek_dili_var.reset(jeton)


# ── ekranın tablosuyla eşlik ────────────────────────────────────────────────────────────────────────────────────────────────


def _ekran_tablosu(kaynak: str) -> dict[str, dict[str, str]]:
    """`species.ts:NAMES` + arayüz kataloğu → {tür: {dil: ad}}."""
    govde = kaynak.split("const NAMES = {", 1)[1].split("} as const;", 1)[0]
    satirlar = [s for s in govde.splitlines() if s.strip() and not s.strip().startswith("//")]
    esler = re.findall(r'^\s*(\w+): .*\bt\("([\w.]+)"', govde, re.M)
    assert len(esler) == len(satirlar) >= 5, "ekranın tür tablosu okunamadı (biçim değişti mi?)"
    kataloglar = {
        dil: json.loads((ARAYUZ / "i18n" / dil / "patient.json").read_text(encoding="utf-8")) for dil in DILLER
    }

    def _ad(dil, anahtar):
        d = {"hasta": kataloglar[dil]}
        for parca in anahtar.split("."):
            d = d[parca]
        return d

    return {tur: {dil: _ad(dil, anahtar) for dil in DILLER} for tur, anahtar in esler}


def _ayrisan(ekran: dict[str, dict[str, str]]) -> list[tuple]:
    from pemf_backend.reports.pdf_report_generator import _tur_adlari

    sunucu = {dil: _tur_adlari(dil) for dil in DILLER}
    return [
        (tur, dil, ekran.get(tur, {}).get(dil), sunucu[dil].get(tur))
        for tur in sorted(set(ekran) | set(sunucu["tr"]))
        for dil in DILLER
        if ekran.get(tur, {}).get(dil) != sunucu[dil].get(tur)
    ]


def test_KRITIK_sunucunun_tur_tablosu_EKRANINKIYLE_ayni():
    kaynak = (ARAYUZ / "utils" / "species.ts").read_text(encoding="utf-8")
    assert not _ayrisan(_ekran_tablosu(kaynak)), "PDF ile ekran aynı türü farklı adla yazar (tür, dil, ekran, sunucu)"


def test_KARSIT_eslik_testi_eklenen_ve_degisen_turu_YAKALAR():
    kaynak = (ARAYUZ / "utils" / "species.ts").read_text(encoding="utf-8")
    yeni = kaynak.replace("const NAMES = {\n", 'const NAMES = {\n  rabbit: (t) => t("hasta.form.turDoku", o),\n')
    assert yeni != kaynak and {a[0] for a in _ayrisan(_ekran_tablosu(yeni))} == {"rabbit"}
    ekran = _ekran_tablosu(kaynak)
    assert _ayrisan({**ekran, "dog": {"tr": "Köpek", "en": "Canine"}}) == [("dog", "en", "Canine", "Dog")]
