# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""mT DOZU DÜRÜSTLÜĞÜ (2026-08-09 denetimi, Tier 2).

ÖLÇÜLEN DURUM: operatörün girdiği yoğunluk (mT) CİHAZA HİÇ ULAŞMIYOR.
  • STM binary paketi: `<BB Nf Nf Nf NI H` = başlık + duty[N] + phase[N] + freq[N] + duration[N]
    + ref_ms (N = `STM_PAKET_BOBIN_SAYISI`). **mT alanı YOK.**
    `update_coil(coil_id, freq, duty, phase, duration)` imzasında da yok.
  • ESP MQTT komutu: `{command, freq, duty, phase, duration}`. **mT alanı YOK.**
Değer yalnız veritabanına yazılıyor.

ARIZA: buna rağmen HASTA SAHİBİNE GİDEN PDF'te `Yoğunluk: X mT` satırı basılıyordu — yani
uygulanmamış bir doz, uygulanmış gibi üçüncü kişiye beyan ediliyordu. Klinik-içi tablolarda da
"Şiddet (mT)" deniyordu; "şiddet" ölçülmüş bir büyüklük gibi okunur.

⚠️ Bu testler dozu UYGULATMAZ — gerçek çözüm firmware'dedir (paketi genişlet + osiloskopla
doğrula). Yaptıkları, yazılımın uygulamadığı bir şeyi İDDİA ETMEMESİNİ kilitlemektir.
"""

import re

import pytest

from pemf_testkit import kok
from pemf_testkit.shared.mt_dose_honesty import _APARATLAR, _SEANS_SAYISI, _rapor_ogeleri, _rapor_yolu

KOK = kok()
from pemf_testkit import cross as capraz  # noqa: E402  — kardeş-depo kaynakları için atlama yardımcısı

# ── dayanak: mT gerçekten taşınmıyor ─────────────────────────────────────────


def test_KRITIK_STM_paketi_mT_TASIMIYOR():
    """İddianın dayanağı: pakette YALNIZ duty/phase/freq/duration + ref_ms + crc32 var.

    ⚠️ ÇIPA DEĞİŞTİRİLDİ (2026-09-10). Eskiden `"'<BB 5f 5f 5f 5I H'" in hc` yazıyordu, yani
    çıpa ELLE yazılmış bir bicim dizesineydi. O gün paket 5 bobinden 7'ye çıkarıldı (bobin 6-7
    ESP'den STM'e taşındı) ve bu kapı, mT ile İLGİSİ OLMAYAN bir değişiklikte kırıldı — üstelik
    dize tek kaynağa taşındığı için ARTIK HİÇ eşleşmeyecekti (dosyada literal kalmadı) ve
    "mT eklendi mi?" sorusu bir daha ASLA sorulmayacaktı: sahte-kırmızı, sonra sahte-yeşil.

    Yeni çıpa GENİŞLİKTEN BAĞIMSIZ ama ALAN EKLEMEYE duyarlı: biçim dizesi tek kaynaktan
    okunur ve alan gruplarının SAYISI (3 float grubu + 1 uint32 grubu + ref_ms + crc32)
    ölçülür. Bobin sayısı serbestçe değişebilir; yeni bir ALAN eklenirse kapı düşer.

    MUTASYON: `STM_PAKET_FMT`e bir grup ekle (ör. `... {n}f H` → yoğunluk) → KIRMIZI.
    """
    import re as _re

    from pemf_backend.device.stm32_transport import STM_PAKET_BOBIN_SAYISI, STM_PAKET_FMT

    n = STM_PAKET_BOBIN_SAYISI
    # ⚠️ 2026-09-11: `B` = `unipolar_maskesi` (bobin başına bipolar/unipolar İSTEĞİ).
    # Bu kapı "pakete YOĞUNLUK (mT) alanı sızdı mı?" diye sorar. Kip alanı bir doz
    # büyüklüğü DEĞİL, bir dalga-biçimi anahtarıdır: uygulanan mT'yi beyan etmez, cihazın
    # ürettiği alanı ölçmez. Yine de kapı bilerek DAR: yeni bir alan eklenirse düşer ve
    # "bu alan doz beyan ediyor mu?" sorusu TEKRAR sorulur. Genişletmeden önce oku.
    beklenen = "<BB {n}f {n}f {n}f {n}I H B".format(n=n)
    assert STM_PAKET_FMT == beklenen, (
        f"STM paket bicimi {STM_PAKET_FMT!r}, beklenen {beklenen!r} — YENI BIR ALAN mi eklendi? "
        "mT/yogunluk eklendiyse PDF ve arayuz etiketleri GOZDEN GECIRILMELI (uygulanmayan doz "
        "beyan edilmesin)."
    )
    # Bobin genisligindeki grup sayisi: 3 float + 1 uint32. Fazlasi = yeni alan.
    gruplar = _re.findall(r"(\d+)([fI])", STM_PAKET_FMT)
    assert [g[1] for g in gruplar] == ["f", "f", "f", "I"], f"paket alan gruplari degismis: {gruplar}"
    assert all(int(g[0]) == n for g in gruplar), gruplar

    hc = (KOK / "backend" / "server" / "src" / "pemf_backend" / "device" / "hardware_controller.py").read_text(
        encoding="utf-8"
    )
    # `update_coil` imzasında yoğunluk parametresi YOK.
    imza = hc.split("def update_coil(")[1].split(")")[0]
    assert "intensity" not in imza and "magnetic" not in imza, (
        f"update_coil artik yogunluk aliyor — PDF/UI etiketleri GUNCELLENMELI: {imza}"
    )


def test_KRITIK_ESP_komutu_mT_TASIMIYOR():
    api = (KOK / "backend" / "server" / "src" / "pemf_backend" / "api" / "api_server.py").read_text(encoding="utf-8")
    # Seans başlatmada ESP'ye giden mqtt_payload gövdesi. (3. tur E1: command_id artık değişkene
    # çıkarıldı — D1.E10'dan beri `command_id = _komut_kimligi("sess", coil_id)`; anchor o atamaya
    # pinlenir, gövde mqtt_payload dict'idir. `payload.intensity` DB-run kaydında geçer ama tırnaksızdır;
    # kapı '"intensity"' JSON-anahtarını arar → yalnız komut gövdesine eklenirse düşer.)
    i = api.find('command_id = _komut_kimligi("sess", coil_id)')
    assert i > 0, "ESP seans komutu bulunamadi"
    j = api.index("mqtt_payload = {", i)  # seans yolundaki komut gövdesi (bu satırdan hemen sonra)
    govde = api[j : api.index("}", j)]  # dict'in kapanışına kadar (değerlerde iç içe süslü yok)
    assert '"intensity"' not in govde, "ESP komutuna yogunluk eklendi — etiketler GUNCELLENMELI"


# ── hasta sahibine giden PDF ─────────────────────────────────────────────────


_DEGER_DESENI = re.compile(r"(?<!\d)7[.,]3")
_MT_ETIKETI = re.compile(
    r"(?i)şiddet|siddet|yoğunluk|yogunluk|intensity|strength|ölçülen|olculen|measured|\balan|field|\(\s*mt\s*\)|\bmt\b|tesla|gauss"
)
# Paragraflar: ürün adı (Pulsed Electromagnetic FIELD) yüzünden alan / field serbest; "ayarlanan / set" paragrafta da yasak (y1).
_PARAGRAF_MT_ETIKETI = re.compile(
    r"(?i)ayarlanan|\bset\b|şiddet|siddet|yoğunluk|yogunluk|intensity|strength|ölçülen|olculen|measured|\(\s*mt\s*\)|\bmt\b|tesla|gauss"
)
_AYARLANAN_BASLIK = {"tr": "Ayarlanan (mT)", "en": "Set (mT)"}
_SEANS_BASINA_KOSU = 1  # aparat her seansa TEK bobin koşusu yazar


def _deger_deseni(degerler) -> re.Pattern:
    """Ayarlanan değer(ler)in metin deseni — `_DEGER_DESENI` ile AYNI biçim (önü rakamsız, sonu açık: 7.30 da yakalanır)."""
    parcalar = sorted({"[.,]".join(f"{float(v):.1f}".split(".")) for v in degerler})
    return re.compile(r"(?<!\d)(?:" + "|".join(parcalar) + ")")


def _bosluk(metin: str) -> str:
    """Satır sonu / çoklu boşluk → tek boşluk (PDF metninde hücre içi satır kırılması etiketi bölmesin)."""
    return " ".join(metin.split())


def _mT_ihlalleri(tablolar, desen: re.Pattern = _DEGER_DESENI) -> list[str]:
    return [h for t in tablolar for satir in t for h in satir if _MT_ETIKETI.search(h) or desen.search(h)]


def _paragraf_ihlalleri(paragraflar, desen: re.Pattern = _DEGER_DESENI) -> list[str]:
    return [p for p in paragraflar if _PARAGRAF_MT_ETIKETI.search(p) or desen.search(p)]


@pytest.mark.parametrize("aparat", sorted(_APARATLAR))
@pytest.mark.parametrize("dil", ["tr", "en"])
def test_KRITIK_seans_raporunda_YOGUNLUK_SATIRI_ve_mT_YOK(temp_app_data, tmp_path, monkeypatch, dil, aparat):
    """Uygulanmamış bir dozu uygulanmış gibi beyan etmek, üçüncü kişiye yanlış tıbbi bilgidir.

    SEANS raporu (`generate_session_report`, İKİ seans; aparat HOMOJEN 7.3 + 7.3 ve HETEROJEN 7.3 + 5.1) hasta sahibine gider:
    rapor bilgisi / istatistik / seans BİLGİ tablosu (2026-08-09'da "Yoğunluk: X mT" SATIRI buradan kaldırıldı) ve TÜM paragraflar
    ayarlanan mT'yi ne etiketle ne değerle taşır; ayarlanan değer yalnız bobin koşu tablosunun "Ayarlanan (mT)" / "Set (mT)"
    sütununda durur, o tablonun HİÇBİR satırında (başlık + veri) başka mT / alan etiketi yoktur ve veri satırı sayısı yazılan koşu
    sayısıdır. MUTASYON: `_session_info_rows`a `[ceviri.t("gecmis.csv.ortAlan"), <ayarlanan>]` (n2b) / "Yoğunluk (mT)" literali
    (n2) / masum etiketli değer / bilgi tablosundan sonra "Ayarlanan (mT): 7.3" paragrafı (y1) / bobin tablosuna ikiz `ortAlan`
    sütunu (y4) / bobin tablosuna "Ort.Alan(mT)" alt toplam satırı (m3) → KIRMIZI.
    """
    degerler = _APARATLAR[aparat]
    desen = _deger_deseni(degerler)
    tablolar, paragraflar = _rapor_ogeleri(tmp_path, monkeypatch, dil, "seans", degerler)
    bobin = [i for i, t in enumerate(tablolar) if "Hz" in t[0]]
    assert len(bobin) == _SEANS_SAYISI, (
        f"her seansın bobin koşu tablosu rapora girmedi ({len(bobin)} ≠ {_SEANS_SAYISI}): {[t[0] for t in tablolar]}"
    )
    beklenen = _AYARLANAN_BASLIK[dil]
    gorulen: set = set()
    for i in bobin:
        baslik = tablolar[i][0]
        assert beklenen in baslik, f"bobin koşu tablosu başlığı '{beklenen}' değil ({dil}): {baslik}"
        fazla = [h for h in baslik if h != beklenen and _MT_ETIKETI.search(h)]
        assert not fazla, (
            f"bobin koşu tablosunda '{beklenen}' DIŞINDA ölçülmüş-gibi mT / alan sütunu var ({dil}): {fazla}"
        )
        sutun = baslik.index(beklenen)
        # TUR 3b (m3): yalnız başlık değil TÜM satırlar — alt toplam / özet satırının ilk hücresindeki "Ort.Alan(mT)" görünmüyordu.
        etiketli = [
            (s, j, h)
            for s, satir in enumerate(tablolar[i])
            for j, h in enumerate(satir)
            if j != sutun and _MT_ETIKETI.search(h)
        ]
        assert not etiketli, (
            f"bobin koşu tablosunda '{beklenen}' sütunu DIŞINDA mT / alan etiketli hücre var (veri / alt toplam satırı dahil; "
            f"(satır, sütun, hücre)) ({dil}, {aparat}): {etiketli}"
        )
        veri = tablolar[i][1:]
        assert len(veri) == _SEANS_BASINA_KOSU, (
            f"bobin koşu tablosunda yazılan koşu ({_SEANS_BASINA_KOSU}) DIŞINDA satır var (alt toplam / ortalama satırı?) "
            f"({dil}, {aparat}): {veri}"
        )
        assert all(desen.search(satir[sutun]) for satir in veri), (
            f"ayarlanan değer bobin koşu tablosunda '{beklenen}' sütununda yok (kayıt rapora ulaşmıyor; yokluk ölçümü de "
            f"anlamsızlaşır): {tablolar[i]}"
        )
        gorulen.update(m.replace(",", ".") for satir in veri for m in desen.findall(satir[sutun]))
        ikiz = [(baslik[j], h) for satir in veri for j, h in enumerate(satir) if j != sutun and desen.search(h)]
        assert not ikiz, f"ayarlanan değer bobin koşu tablosunda BAŞKA sütunda da var ({dil}): {ikiz}"
    yazilan = {f"{v:.1f}" for v in degerler}
    assert gorulen == yazilan, (
        f"aparat: yazılan ayarlanan değerler {sorted(yazilan)} bobin koşu tablolarına ulaşmadı ({aparat}): {sorted(gorulen)}"
    )
    digerleri = [t for i, t in enumerate(tablolar) if i not in bobin]
    assert sum(1 for t in digerleri for satir in t for h in satir if h == "Pamuk") == _SEANS_SAYISI, (
        "aparat: her seansın BİLGİ tablosu (hasta adı satırı) okunmadı"
    )
    ihlal = _mT_ihlalleri(digerleri, desen)
    assert not ihlal, (
        f"hasta sahibine giden seans raporunda bobin tablosu DIŞINDA ayarlanan mT / ölçülmüş-gibi etiket var ({dil}, {aparat}): {ihlal}"
    )
    p_ihlal = _paragraf_ihlalleri(paragraflar, desen)
    assert not p_ihlal, (
        f"hasta sahibine giden seans raporunun PARAGRAFINDA ayarlanan mT var ({dil}, {aparat}): {p_ihlal}"
    )


@pytest.mark.parametrize("aparat", sorted(_APARATLAR))
@pytest.mark.parametrize("dil", ["tr", "en"])
def test_KRITIK_hasta_raporunda_YOGUNLUK_SUTUNU_ve_mT_YOK(temp_app_data, tmp_path, monkeypatch, dil, aparat):
    """HASTA raporu (`generate_patient_report`, İKİ seanslı hasta; aparat HOMOJEN 7.3 + 7.3 ve HETEROJEN 7.3 + 5.1): hasta bilgisi /
    istatistik / tedavi GEÇMİŞİ tablosu ("Yoğunluk (mT)" SÜTUNU kaldırıldı) ve TÜM paragraflar ayarlanan mT'yi ne etiketle ne
    değerle (iki değerden HİÇBİRİ) taşır. MUTASYON: geçmiş tablosuna `ceviri.t("gecmis.csv.ortAlan")` sütunu + değer (n3b) /
    "Yoğunluk (mT)" literali (n3) / yalnız çok seansta eklenen ortalama alan satırı (y2) / yalnız değerler FARKLIYSA eklenen
    "Ort.Alan(mT)  5.1 - 7.3" aralık satırı (m2) → KIRMIZI."""
    degerler = _APARATLAR[aparat]
    desen = _deger_deseni(degerler)
    tablolar, paragraflar = _rapor_ogeleri(tmp_path, monkeypatch, dil, "hasta", degerler)
    seans_satirlari = [satir for t in tablolar for satir in t[1:] if any(re.fullmatch(r"50(\.0+)?", h) for h in satir)]
    assert len(seans_satirlari) == _SEANS_SAYISI, (
        f"aparat: tedavi geçmişi tablosu her seansın satırını (50 Hz) taşımıyor ({len(seans_satirlari)} ≠ {_SEANS_SAYISI}): {tablolar}"
    )
    ihlal = _mT_ihlalleri(tablolar, desen)
    assert not ihlal, f"hasta raporunda ayarlanan mT / ölçülmüş-gibi etiket var ({dil}, {aparat}): {ihlal}"
    p_ihlal = _paragraf_ihlalleri(paragraflar, desen)
    assert not p_ihlal, f"hasta raporunun PARAGRAFINDA ayarlanan mT var ({dil}, {aparat}): {p_ihlal}"


@pytest.mark.parametrize("rapor", ["seans", "hasta"])
@pytest.mark.parametrize("dil", ["tr", "en"])
def test_KRITIK_DERLENMIS_PDF_metni_story_ile_PARITE_story_DISI_mT_cizimi_YOK(
    temp_app_data, tmp_path, monkeypatch, dil, rapor
):
    """TUR 3b (çürütücü 3 m1b): yukarıdaki kapılar derlenmeden ÖNCEKİ story'yi okur; `doc.build(story, onFirstPage=…,
    onLaterPages=…)` ile canvas'a çizilen sayfa alt bilgisi ("Ayarlanan (mT): 7.3") story'de YOKTUR ama hasta sahibinin aldığı
    PDF'te VARDIR. Kapı: gerçek üretim yolunun DERLEDİĞİ PDF'in metni (PyMuPDF) ile story PARİTESİ — ayarlanan değer deseni ve
    "Ayarlanan (mT)" / "Set (mT)" etiketi PDF'te story'de (yalnız bobin tablosunun izinli hücreleri) geçtiği kadar geçer (kapalı
    dünya: story dışı her çizim fazlalıktır). MUTASYON: sayfa alt bilgisine ayarlanan mT → KIRMIZI."""
    fitz = capraz.paket_yoksa_atla("fitz", sebep="PyMuPDF (fitz) yok — derlenmiş PDF metni ölçülemez")
    tablolar, paragraflar = _rapor_ogeleri(tmp_path, monkeypatch, dil, rapor)
    with fitz.open(str(_rapor_yolu(tmp_path, dil, rapor))) as d:
        metin = _bosluk(" ".join(sayfa.get_text() for sayfa in d))
    assert "PAMUK" in metin.upper(), f"aparat: derlenmiş PDF metni okunamadı ({dil}, {rapor}): {metin[:200]!r}"
    story = [_bosluk(h) for t in tablolar for satir in t for h in satir] + [_bosluk(p) for p in paragraflar]
    etiket = _AYARLANAN_BASLIK[dil]
    story_sayi = (sum(len(_DEGER_DESENI.findall(x)) for x in story), sum(x.count(etiket) for x in story))
    pdf_sayi = (len(_DEGER_DESENI.findall(metin)), metin.count(etiket))
    if rapor == "seans":
        assert story_sayi[0] >= _SEANS_SAYISI and story_sayi[1] >= _SEANS_SAYISI, (
            f"aparat: seans story'sinde bobin tablosunun ayarlanan değeri / başlığı yok ({dil}): {story_sayi}"
        )
    assert pdf_sayi == story_sayi, (
        f"derlenmiş PDF'te story DIŞINDA çizilmiş ayarlanan mT var ({dil}, {rapor}): PDF (değer, etiket) = {pdf_sayi} ≠ story "
        f"{story_sayi} — hasta sahibinin aldığı PDF, kapıların okuduğu story'den FAZLASINI taşıyor (sayfa alt / üst bilgisi?)"
    )


def test_klinik_ici_tablo_AYARLANAN_der_siddet_DEMEZ():
    """Kaydı tutmak meşru; "şiddet" demek ölçülmüş gibi okutur."""
    pdf = (KOK / "backend" / "server" / "src" / "pemf_backend" / "reports" / "pdf_report_generator.py").read_text(
        encoding="utf-8"
    )
    # ⚠️ D5.59 (B-10.146): eskiden burada `'"Ayarlanan (mT)"' in pdf` vardı — I18N göçünden beri o dize YALNIZ bir YORUMDA (başlık
    # `ceviri.t("pdf.seans.ayarlananMt")`); başlık "Yoğunluk (mT)" literaline ya da başka anahtara çevrilse de YEŞİLDİ (ölçüldü).
    # Başlığın KENDİSİ rapor üretim yolunda (gerçek DB → generate_session_report → bobin tablosu başlık hücresi, TR + EN) ölçülür:
    # backend/server/tests/test_pdf_report_real_path_gates_D5_59.py::test_KRITIK_D559a_bobin_kosu_tablosu_basligi_AYARLANAN_mT_rapor_yolunda.
    # Burada kalan: "Şiddet (mT)" bir veri DİZESİ olarak geri gelmesin (yorum satırları elenir).
    #
    # ⚠️ Eskiden `pdf.split("table_data = [[")` ile ayrıştırılıyordu — `ruff format` listeyi
    # çok satıra açınca (`table_data = [\n    [...]`) desen tutmadı ve test kırıldı. Biçime
    # değil ANLAMA bak: "Şiddet (mT)" bir DİZE OLARAK hiçbir yerde geçmemeli; yorumda geçmesi
    # serbest (yorum satırları elenir).
    kod = "\n".join(s for s in pdf.splitlines() if not s.lstrip().startswith("#"))
    assert '"Şiddet (mT)"' not in kod, "veri basliginda hala 'Siddet (mT)'"


def test_CSV_basliklari_AYARLANAN_der():
    hr = (KOK / "backend" / "server" / "src" / "pemf_backend" / "api" / "history_router.py").read_text(encoding="utf-8")
    assert "Siddet(mT)" not in hr, "CSV basligi hala 'Siddet(mT)'"
    # I18N: CSV basligi kataloga tasindi — olcut GEVSEMEDI, yer degistirdi (kaynak anahtari KULLANIR + TR birebir "Ayarlanan(mT)" + EN dolu).
    from pemf_testkit import i18n_helper as iy

    iy.metin_kapisi(
        "backend/server/src/pemf_backend/api/history_router.py", "gecmis.csv.ayarlanan", "Ayarlanan(mT)", yuzey="sunucu"
    )


# ── arayüz ───────────────────────────────────────────────────────────────────


def test_KRITIK_UI_alani_YALNIZ_KAYIT_oldugunu_soyler():
    """Etiket bunu söylemezse operatör yoğunluğu ayarladığını sanır ve gerçek doz
    beklediğinden farklı olur.

    ⚠️ `frontend/ui/` (Expo mobil) AYRI projedir ve bu depoda izlenmez → CI'da dosya YOKTUR ve test
    `FileNotFoundError` ile düşerdi (2026-08-12). Atlanır; `PEMF_CAPRAZ_KAYNAK_ZORUNLU=1`
    ile atlama yasaklanabilir. Bu dosyadaki DİĞER testler (STM paketi / ESP komutu / PDF /
    history_router) depo içi kaynakları okur ve CI'da tam koşmaya devam eder.
    """
    cs = capraz.oku("frontend/ui/src/screens/ControlScreen.tsx")
    # I18N: etiket kataloğa taşındı — ölçüt GEVŞEMEDİ, yer değiştirdi (aynı alan etiketi `t(anahtar)`; kaynak anahtarı kullanıyor + TR birebir + EN dolu).
    # İşlev içinde içe aktarım: meta kapılar (D404) asgari ağaca yalnız cross.py + c_strip.py kopyalar (dosya yoksa yukarıda atlanır).
    from pemf_testkit import i18n_helper as iy

    iy.metin_kapisi(
        "frontend/ui/src/screens/ControlScreen.tsx", "kontrol.ekran.yogunlukKayit", "Alan şiddeti (mT, yalnız kayıt)"
    )
    assert 'label={t("kontrol.ekran.yogunlukKayit")}' in cs, "UI etiketi hala cihaza gidiyormus gibi gosteriyor"


# ── veri KAYBEDİLMEDİ ────────────────────────────────────────────────────────


def test_deger_VERITABANINDA_korunur(temp_app_data):
    """Etiketleri düzeltmek veriyi silmek değildir: operatörün girdiği hedef kayıtta kalmalı
    (klinik notu + ileride firmware desteği gelirse karşılaştırma tabanı)."""
    from pemf_backend.database.treatment_history_db import TreatmentHistoryDB

    db = TreatmentHistoryDB(temp_app_data)
    try:
        with db._get_connection() as c:
            cur = c.cursor()
            cur.execute(
                "INSERT INTO session_coil_runs (coil_id, started_epoch, intensity_mt, created_at) VALUES (?,?,?,?)",
                (3, 1.0, 2.5, 1.0),
            )
            c.commit()
        satir = db.export_rows()["session_coil_runs"][0]
        assert satir["intensity_mt"] == 2.5, "operatorun girdigi hedef kayittan silindi"
    finally:
        db.close_connections()
