# -*- coding: utf-8 -*-
"""TE-7 (istem 120 R1c · tezgâh 15-12, `DENETIM\\TEZGAH-GUNU\\2026-12-15\\NOTLAR-KOORDINATOR.md` "KT PDF") — PDF SEANS RAPORU.

ÖLÇÜLEN KUSURLAR (sahibin 4 sn'lik "Bobin Ayarlarıyla Başlat" seansının PDF'i, `ekran\\kt_1_pdf_bobin_tablosu.png`):
  1. hasta kaydında tür / ırk / yaş DOLU iken PDF'te Hasta Yaşı "Belirtilmemiş", Tür/Irk BOŞ; boş alanlar tutarsız (kimi "Belirtilmemiş",
     kimi boş hücre). KÖK: satırlar YALNIZ seans parametresinden (`patient_age` / `patient_species` / `patient_breed`) okunuyordu —
     hiçbir üretim yolu onları seansa yazmaz (başlatma yalnız ad + hasta kimliği + sahip e-postası; ayna `patients` satırı tür / ırk /
     yaş taşımaz). Asıl kaynak hasta DB'sindeki kayıt (`patients.id` = seansın ayna satırının `patient_uuid`'i).
  2. bobin tablosunda "Ayarlanan (mT)" duty'li sürüşte hepsi "0.0" (yanıltıcı) ve başlık 2 cm'lik hücreye sığmıyor.
  3. B5 7,8 Hz tabloda "8" (yuvarlama; özet satırı 7.8 diyor).
  4. alt bilgi "Veteriner PEMF Seans Sistemi v1.0" (ürün 2.4.1).
  5. 4 sn'lik seans "Süre: 0 dakika".
APARAT: gerçek TreatmentHistoryDB (tmp) + gerçek PatientDatabase (tmp; `get_patient_database` ona bağlı) + gerçek
`generate_session_report` / `generate_patient_report`. Metin derlenen PDF'ten (PyMuPDF) ve story hücrelerinden. SENTETİK kayıt.
Beklenen etiketler ürün kataloğundan OKUNMAZ (mutasyon hedefi) — TR / EN burada sabittir.
"""

from __future__ import annotations

import logging
from pathlib import Path
from types import SimpleNamespace

import capraz
import pytest

KOK = Path(__file__).resolve().parents[1]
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
            "Species:": "Kedi",
            "Breed:": "Tekir",
            "Weight:": "4.2 kg",
            "Owner:": "Deneme Sahip",
        },  # UX-019: birimli
        "hastaVet": "Veterinarian:",
    },
}


@pytest.fixture
def o(temp_app_data, tmp_path, monkeypatch):
    from database.patient_database import PatientDatabase
    from utils.pdf_report_generator import PDFReportGenerator

    monkeypatch.delenv("PEMF_MASK_HISTORY_PII", raising=False)  # ad / sahip AYNEN saklansın (maskeleme opt-in)
    hdb = PatientDatabase(str(tmp_path / "patients.db"))
    monkeypatch.setattr("database.patient_database.get_patient_database", lambda *a, **k: hdb)
    kok = tmp_path / "gecmis"
    kok.mkdir()
    g = PDFReportGenerator(app_data_dir=kok)  # DB izolasyonu: gerçek kliniğe dokunma
    return SimpleNamespace(g=g, db=g.db, hdb=hdb, tmp=tmp_path)


def _seans(o, *, hasta=True, sure_sn=4.0, dakika=0, kosular=((5, 7.8, 25.0, 0.0),), epoch=True):
    """Sahibin seansının eşi: hasta kaydı (hasta DB) + ayna satır bağı + gerçek damgalar + bobin koşuları (bobin, Hz, duty, mT)."""
    pid = None
    if hasta:
        kimlik = o.hdb.add_patient(dict(HASTA))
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
    from utils import ceviri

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


def _bobin_tablosu(story):
    t = [x for x in story if type(x).__name__ == "Table" and "Hz" in [str(h) for h in x._cellvalues[0]]]
    assert len(t) == 1, f"bobin çalışmaları tablosu rapora girmedi (ya da çift): {len(t)}"
    return t[0]


def _surum() -> str:
    return (KOK / "VERSION").read_text(encoding="utf-8").strip()


# ── 1 · hasta kaydındaki yaş / tür / ırk PDF'te; boş alan TEK biçim ─────────────────────────────────────────────────────────


@pytest.mark.parametrize("dil", ["tr", "en"])
def test_TE7_KRITIK_hasta_KAYDINDAKI_yas_tur_irk_seans_PDF_inde_gorunur(o, dil):
    sid = _seans(o)
    yol, story = _rapor(o, [sid], dil)
    e = E[dil]
    b = _iki_sutunlu(story, e["yas"])
    alinan = {k: b.get(e[k]) for k in ("yas", "turIrk", "agirlik", "sahip")}
    agirlik = {"tr": "4,2 kg", "en": "4.2 kg"}[dil]  # UX-019: birimli + dil ondalığı (eskiden "4.2")
    yas = {"tr": "3 yıl", "en": "3 years"}[dil]  # INC-E-22: birimli (eskiden "3")
    assert alinan == {"yas": yas, "turIrk": "Kedi / Tekir", "agirlik": agirlik, "sahip": "Deneme Sahip"}, (
        f"hasta kaydında DOLU bilgi PDF'te yok ({dil}): {alinan}"
    )
    metin = _pdf_metni(yol)
    assert "Kedi / Tekir" in metin and "Deneme Sahip" in metin, metin[:400]


@pytest.mark.parametrize("dil", ["tr", "en"])
def test_TE7_KRITIK_HASTA_raporu_basligi_da_KAYITTAN_okur(o, dil):
    _seans(o)
    _, story = _rapor(o, ["hasta"], dil, tur="hasta")
    e = E[dil]
    b = _iki_sutunlu(story, next(iter(e["hasta"])))
    alinan = {k: b.get(k) for k in e["hasta"]}
    assert alinan == e["hasta"], f"hasta raporu başlığı kayıttaki bilgiyi göstermiyor ({dil}): {alinan}"
    assert b.get(e["hastaVet"]) == "Klinik 0000", b


@pytest.mark.parametrize("dil", ["tr", "en"])
def test_TE7_KRITIK_bos_alan_TEK_bicim_bos_hucre_YOK(o, dil):
    """Kimliksiz seans (hasta kaydı bağı yok, hedef / veteriner yok): her boş değer "Belirtilmemiş" — boş hücre YOK."""
    sid = _seans(o, hasta=False)
    _, story = _rapor(o, [sid], dil)
    e = E[dil]
    b = _iki_sutunlu(story, e["yas"])
    bos_hucre = [k for k, v in b.items() if v is None or not str(v).strip()]
    assert not bos_hucre, f"boş hücre kaldı ({dil}): {bos_hucre}"
    alinan = {k: b.get(e[k]) for k in ("yas", "turIrk", "agirlik", "sahip", "hedef", "veteriner")}
    assert set(alinan.values()) == {e["bos"]}, f"boş alan gösterimi tek biçim değil ({dil}): {alinan}"


def test_TE7_seans_PARAMETRESI_varsa_once_o_bos_parametre_kayda_duser():
    """Eski kayıt (seans parametresi dolu) aynen; boş / yalnız boşluk parametre hasta kaydına düşer."""
    from utils.pdf_report_generator import PDFReportGenerator

    g = PDFReportGenerator.__new__(PDFReportGenerator)
    prm = {"patient_age": {"value": "7"}, "patient_species": {"value": "  "}}
    satir = dict(g._session_info_rows({}, prm, True, hasta={"age": "3", "species": "Köpek"}))
    assert (satir["Hasta Yaşı"], satir["Tür/Irk"]) == ("7 yıl", "Köpek"), (
        satir
    )  # INC-E-22: yaş birimli (parametre 7, kayıt 3)


def test_TE7_hasta_kaydi_OKUNAMAZSA_rapor_yine_uretilir_ve_uyarir(o, caplog, monkeypatch):
    sid = _seans(o)

    def _patla(self, _sid):
        raise RuntimeError("tedavi DB kilitli")

    monkeypatch.setattr(type(o.db), "seans_hasta_kimligi", _patla)
    with caplog.at_level(logging.WARNING, logger="utils.pdf_report_generator"):
        assert o.g._hasta_kaydi(sid) == {}
    kayit = [r for r in caplog.records if "hasta kaydi okunamadi" in r.getMessage()]
    assert kayit and kayit[0].exc_info, "hata izi (traceback) günlükte yok — kök neden bulunamaz"


def test_TE7_seans_hasta_kimligi_bagli_seansta_UUID_bagsizda_None(o):
    bagli, bagsiz = _seans(o), _seans(o, hasta=False)
    kimlik = o.db.seans_hasta_kimligi(bagli)
    assert kimlik is not None, "bağlı seansın hasta kimliği (ayna satırın patient_uuid'i) okunmadı"
    assert o.hdb.get_patient(kimlik)["species"] == "Kedi", kimlik
    assert o.db.seans_hasta_kimligi(bagsiz) is None
    assert o.db.seans_hasta_kimligi(999_999) is None


# ── 2 · "Ayarlanan (mT)" duty'li sürüşte 0.0 değil; başlıklar sütuna sığar ─────────────────────────────────────────────────


@pytest.mark.parametrize("dil", ["tr", "en"])
def test_TE7_KRITIK_ayarlanan_mT_duty_surusunde_0_0_DEGIL_girilen_hedef_AYNEN(o, dil):
    sid = _seans(o, kosular=((5, 7.8, 25.0, 0.0), (1, 100.0, 30.0, None), (2, 100.0, 30.0, 2.5)))
    _, story = _rapor(o, [sid], dil)
    t = _bobin_tablosu(story)
    sutun = [str(h) for h in t._cellvalues[0]].index(E[dil]["ayarlanan"])
    degerler = {str(r[0]): str(r[sutun]) for r in t._cellvalues[1:]}
    assert degerler == {"5": "-", "1": "-", "2": "2.5"}, f"Ayarlanan (mT) sütunu ({dil}): {degerler}"


@pytest.mark.parametrize("dil", ["tr", "en"])
def test_TE7_KRITIK_bobin_tablosu_basliklari_SUTUNUNA_SIGAR(o, dil):
    """Her başlığın çizim genişliği kendi sütununun iç genişliğini (dolgu 6 + 6 pt) AŞMAZ — düz metin hücrede sarılmaz, taşar."""
    from reportlab.pdfbase.pdfmetrics import stringWidth

    sid = _seans(o)
    _, story = _rapor(o, [sid], dil)
    t = _bobin_tablosu(story)
    tasan = [
        (str(h), round(stringWidth(str(h), o.g.unicode_font_bold, 8), 1), round(gen - 12.0, 1))
        for h, gen in zip(t._cellvalues[0], t._colWidths)
        if stringWidth(str(h), o.g.unicode_font_bold, 8) > gen - 12.0 + 0.01
    ]
    assert not tasan, f"bobin tablosu başlığı sütununa sığmıyor ({dil}): {tasan}"
    assert sum(t._colWidths) <= 17 * 28.3465 + 0.01, "tablo A4 metin alanından (17 cm) geniş"


# ── 3 · frekans yuvarlanmaz ─────────────────────────────────────────────────────────────────────────────────────────────────


def test_TE7_KRITIK_bobin_frekansi_ve_duty_YUVARLANMAZ(o):
    sid = _seans(o, kosular=((5, 7.8, 25.0, 0.0), (1, 100.0, 25.5, 0.0), (2, 7.83, 30.0, 0.0)))
    yol, story = _rapor(o, [sid], "tr")
    t = _bobin_tablosu(story)
    baslik = [str(h) for h in t._cellvalues[0]]
    hz, duty = baslik.index("Hz"), baslik.index("Duty (%)")
    alinan = {str(r[0]): (str(r[hz]), str(r[duty])) for r in t._cellvalues[1:]}
    assert alinan == {"5": ("7.8", "25"), "1": ("100", "25.5"), "2": ("7.83", "30")}, alinan
    assert "7.8" in _pdf_metni(yol)


def test_TE7_ayar_bicimleyici_kenar_kollari():
    from utils import pdf_report_generator as prg

    assert [prg._fmt_ayar(v) for v in (None, "olculmedi", 0, 7.8, "7.80")] == ["-", "olculmedi", "0", "7.8", "7.8"]
    assert [prg._fmt_ayarlanan(v) for v in (None, "olculmedi", 0, -1, 0.04, 2.5)] == ["-", "-", "-", "-", "0.04", "2.5"]


# ── 4 · alt bilgi ürün sürümü ───────────────────────────────────────────────────────────────────────────────────────────────


@pytest.mark.parametrize("dil", ["tr", "en"])
def test_TE7_KRITIK_alt_bilgi_URUN_SURUMUNU_yazar_v1_0_DEGIL(o, dil):
    sid = _seans(o)
    yol, story = _rapor(o, [sid], dil)
    beklenen = E[dil]["altBilgi"].format(_surum())
    paragraflar = " ".join(" ".join(x.getPlainText().split()) for x in story if type(x).__name__ == "Paragraph")
    assert beklenen in paragraflar and "v1.0" not in paragraflar, paragraflar[-300:]
    assert beklenen in _pdf_metni(yol)


# ── 5 · 1 dk altı seans saniyeyle ───────────────────────────────────────────────────────────────────────────────────────────


@pytest.mark.parametrize("dil", ["tr", "en"])
def test_TE7_KRITIK_1_dk_alti_seans_SANIYEYLE_0_dakika_DEGIL(o, dil):
    sid = _seans(o, sure_sn=4.0, dakika=0)
    yol, story = _rapor(o, [sid], dil)
    e = E[dil]
    assert _iki_sutunlu(story, e["sure"])[e["sure"]] == e["sn"].format(4), "Süre satırı saniye değil"
    ist = _iki_sutunlu(story, e["toplam"])
    assert (ist[e["toplam"]], ist[e["ortalama"]]) == (e["sn"].format(4), e["sn"].format(4)), ist
    if dil == "tr":
        metin = _pdf_metni(yol)
        assert "0 dakika" not in metin and "4 saniye" in metin, metin[:400]


def test_TE7_KARSIT_dakikalik_seans_ve_damgasiz_kayit_DAKIKA_kalir(o):
    e = E["tr"]
    uzun = _seans(o, sure_sn=90.0, dakika=1)
    _, story = _rapor(o, [uzun], "tr")
    assert _iki_sutunlu(story, e["sure"])[e["sure"]] == e["dk"].format(1)
    assert _iki_sutunlu(story, e["toplam"])[e["toplam"]] == e["dk"].format(1)
    damgasiz = _seans(o, hasta=False, dakika=0, epoch=False)  # eski / kurtarılmış kayıt: gerçek süre bilinmiyor
    _, story = _rapor(o, [damgasiz], "tr")
    assert _iki_sutunlu(story, e["sure"])[e["sure"]] == e["dk"].format(0)
    assert _iki_sutunlu(story, e["toplam"])[e["toplam"]] == e["dk"].format(0)


def test_TE7_hasta_raporu_istatistigi_de_SANIYEYLE(o):
    _seans(o, sure_sn=4.0)
    _seans(o, sure_sn=6.0)
    _, story = _rapor(o, ["hasta"], "tr", tur="hasta")
    e = E["tr"]
    ist = _iki_sutunlu(story, e["toplam"])
    assert (ist[e["toplam"]], ist[e["ortalama"]]) == ("10 saniye", "5 saniye"), ist


def test_TE7_seans_saniyesi_bozuk_ya_da_ters_damgada_None():
    from utils import pdf_report_generator as prg

    assert prg._seans_saniyesi(None) is None
    assert prg._seans_saniyesi({"started_epoch": T0, "ended_epoch": None}) is None
    assert prg._seans_saniyesi({"started_epoch": T0, "ended_epoch": T0 - 5}) is None
    assert prg._seans_saniyesi({"started_epoch": T0, "ended_epoch": T0 + 4.5}) == 4.5
