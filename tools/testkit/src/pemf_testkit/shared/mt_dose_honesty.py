# -*- coding: utf-8 -*-
"""`test_mt_dose_honesty` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_root_isolation.py
"""

from pathlib import Path

# ⚠️ D5.59 TUR 2 (B-10.146; çürütücü n2b / n3b): aşağıdaki iki kapı eskiden kaynak METNİNDE iki literal arıyordu
# (`["Yoğunluk", f"{parameters.get('intensity'…` ve `"Yoğunluk (mT)", "Hedef"`). I18N göçünden beri başlıklar katalog anahtarıyla
# yazılıyor: aynı satır / sütun `ceviri.t("gecmis.csv.ortAlan")` (TR "Ort.Alan(mT)", EN "Avg.Field(mT)") ya da başka bir anahtarla
# geri gelse literal hiç oluşmaz → ikisi de YEŞİL kalıyordu (ölçüldü: rapor yolunu okuyan 25 dosyalık kümede 207 passed).
# Artık GERÇEK üretim yolu koşar: gerçek DB'ye (geçici kök) ayarlanan mT'si BELİRGİN seanslar yazılır, rapor gerçek yöntemle
# üretilir, derlenen story okunur. Bobin koşu tablosu ("Ayarlanan (mT)" başlıklı klinik-içi kayıt — meşru) DIŞINDAKİ HER tabloda
# (1) hiçbir hücre ölçülmüş-gibi / mT etiketi taşımaz, (2) ayarlanan değer hiçbir hücrede yok (etiket masum olsa bile).
# TR + EN. Beklenen başlık testte SABİT (katalogdan okunmaz). Başlığın kendisi: test_pdf_report_real_path_gates_D5_59.py (a).
# ⚠️ D5.59 TUR 3 (çürütücü 2 y1 / y2 / y4 — üçü de TUR 2 kapısında YAŞADI):
#   y1  tablo DIŞI akış öğesi: seans bilgi tablosundan sonra `Paragraph("Ayarlanan (mT): 7.3")` — kapı yalnız tabloları okuyordu →
#       story'deki TÜM Paragraph metinleri de taranır (ürün adı "Pulsed Electromagnetic Field" yüzünden paragrafta alan / field
#       serbest; ayarlanan | set | şiddet | yoğunluk | intensity | (mT) | mT + değer deseni yasak). Story'de tanınmayan bir akış öğesi
#       türü (metni ölçülmeyen) belirirse kapı DÜŞER (fail-closed); tablo hücresindeki Paragraph da metniyle okunur.
#   y2  yalnız ÇOK seansta görünen satır (`if total_sessions > 1: stats_data.append([ortAlan, ort])`) — aparat TEK seans yazıyordu →
#       aparat İKİ seans yazar (ikisi de 7.3; ortalama da 7.3), iki rapor da çok seanslı üretilir.
#   y4  bobin koşu tablosunda İKİZ ölçülmüş-gibi sütun (`ortAlan` başlıklı + aynı değer) — tablo bütünüyle muaftı → başlıkta
#       "Ayarlanan (mT)" / "Set (mT)" DIŞINDA mT / alan etiketi taşıyan hücre YOK ve değer deseni her satırda YALNIZ o sütunda.
_AYARLANAN_MT = 7.3  # belirgin değer: tarih / saat / süre / sayaç hücrelerinde rastlantıyla oluşmaz
# çok seanslı koşullu satır / sütun da üretilsin (y2); ikisi de aynı ayarlanan değer → ortalama da 7.3
_SEANS_SAYISI = 2
# Metni ölçülen akış öğeleri (Paragraph / Table) + metinsizler. Başka bir tür (Preformatted, XPreformatted, KeepTogether …) metni
# ölçülmeden rapora girerdi → tanınmayan tür KIRMIZI (fail-closed; yeni tür eklenirse bu küme bilinçli genişletilir).
_BILINEN_AKIS = {"Paragraph", "Table", "Spacer", "Image", "PageBreak"}
# ⚠️ D5.59 TUR 3b (çürütücü 3 m1b / m2 / m3 — üçü de TUR 3 kapısında YAŞADI):
#   m1b story DIŞI çizim: `doc.build(story, onFirstPage=…, onLaterPages=…)` her sayfanın altına canvas `drawString` ile
#       "Ayarlanan (mT): 7.3" — kapı yalnız story'yi okuyordu → DERLENMİŞ PDF'in metni (PyMuPDF) story ile PARİTE: değer deseni ve
#       "Ayarlanan (mT)" / "Set (mT)" etiketi PDF'te story'de geçtiği kadar geçer (kapalı dünya; story dışı fazlalık → KIRMIZI).
#   m2  yalnız seansların ayarlanan değeri FARKLIYSA görünen satır ("Ort.Alan(mT)  5.1 - 7.3") — aparatın iki seansı da 7.3'tü
#       (dal hiç koşmuyordu) → iki rapor kapısı HOMOJEN (7.3 + 7.3) ve HETEROJEN (7.3 + 5.1) aparatla koşar; desen İKİ değeri arar.
#   m3  bobin koşu tablosuna başlık DIŞI etiket hücresi (alt toplam satırı: "Ort.Alan(mT)" + izinli sütunda ortalama) — kol
#       etiketi yalnız BAŞLIK satırında arıyordu → TÜM satırlarda (başlık + veri) izinli sütun DIŞINDA mT / alan etiketi YOK ve
#       veri satırı sayısı = yazılan bobin koşusu sayısı (seans başına 1).
_IKINCI_MT = 5.1  # heterojen aparatın ikinci seansı (belirgin; tarih / saat / sayaç hücrelerinde rastlantıyla oluşmaz)
_APARATLAR = {"homojen": (_AYARLANAN_MT, _AYARLANAN_MT), "heterojen": (_AYARLANAN_MT, _IKINCI_MT)}


def _hucre_metni(h) -> str:
    """Tablo hücresi: dize / sayı → str; Paragraph → düz metni; liste → öğelerin metni; başka akış öğesi → fail-closed."""
    ad = type(h).__name__
    if ad == "Paragraph":
        return h.getPlainText()
    if isinstance(h, (list, tuple)):
        return " ".join(_hucre_metni(x) for x in h)
    if hasattr(h, "wrap") and hasattr(h, "draw"):  # Flowable (metni ölçülemeyen iç içe öğe)
        raise AssertionError(f"tablo hücresinde metni ölçülmeyen akış öğesi: {ad}")
    return str(h)


def _rapor_yolu(tmp_path, dil: str, rapor: str) -> Path:
    return tmp_path / (f"seans_{dil}.pdf" if rapor == "seans" else f"hasta_{dil}.pdf")


def _rapor_ogeleri(
    tmp_path, monkeypatch, dil: str, rapor: str, degerler: tuple = (_AYARLANAN_MT,) * _SEANS_SAYISI
) -> tuple[list[list[list[str]]], list[str]]:
    """Gerçek DB (İKİ seans; ayarlanan değerler `degerler`) → gerçek `generate_session_report` / `generate_patient_report` →
    (tablo hücreleri, paragraf metinleri). Derlenen PDF `_rapor_yolu(...)`nda kalır (TUR 3b parite kolu onu okur)."""
    assert len(degerler) == _SEANS_SAYISI, f"aparat: {len(degerler)} ayarlanan değer ≠ {_SEANS_SAYISI} seans"
    from pemf_backend.common import translate as ceviri
    from pemf_backend.reports.pdf_report_generator import PDFReportGenerator

    monkeypatch.delenv("PEMF_MASK_HISTORY_PII", raising=False)  # ad AYNEN saklansın (maskeleme opt-in)
    uretici = PDFReportGenerator(app_data_dir=tmp_path)  # DB izolasyonu: gerçek kliniğe dokunma
    db = uretici.db
    sidler = []
    for i, mt in enumerate(degerler):
        sid = db.start_session(treatment_mode="Manuel", patient_name="Pamuk")
        assert sid, "aparat: seans yazılamadı"
        assert db.start_coil_run(
            sid,
            3,
            frequency_hz=50,
            duty_percent=25,
            phase=0,
            intensity_mt=mt,
            hw_type="stm",
            started_epoch=1757000000.0 + i,
        ), "aparat: bobin koşusu yazılamadı"
        db.end_session(
            sid,
            parameters={"frequency_hz": 50, "intensity_mt": mt, "intensity": mt},
            patient_notes="not",
            session_status="completed",
        )
        sidler.append(sid)
    yakalanan: list = []
    gercek = uretici._build_pdf

    def _yakala(story, output_path, label):
        yakalanan.append(list(story))  # doc.build story'yi TÜKETİR → önce kopya
        return gercek(story, output_path, label)

    uretici._build_pdf = _yakala
    jeton = ceviri.istek_dili_var.set(dil)
    try:
        if rapor == "seans":
            uretici.generate_session_report(session_ids=sidler, output_path=str(_rapor_yolu(tmp_path, dil, rapor)))
        else:
            uretici.generate_patient_report(patient_name="Pamuk", output_path=str(_rapor_yolu(tmp_path, dil, rapor)))
    finally:
        ceviri.istek_dili_var.reset(jeton)
    assert len(yakalanan) == 1, "aparat: rapor derlenmedi"
    story = yakalanan[0]
    taninmayan = sorted({type(x).__name__ for x in story} - _BILINEN_AKIS)
    assert not taninmayan, f"rapor story'sinde metni ÖLÇÜLMEYEN akış öğesi türü var ({dil}, {rapor}): {taninmayan}"
    tablolar = [
        [[_hucre_metni(h) for h in satir] for satir in x._cellvalues] for x in story if type(x).__name__ == "Table"
    ]
    paragraflar = [x.getPlainText() for x in story if type(x).__name__ == "Paragraph"]
    assert paragraflar, "aparat: story'de paragraf yok (başlık bile okunmadı)"
    return tablolar, paragraflar
