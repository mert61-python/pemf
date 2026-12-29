# -*- coding: utf-8 -*-
"""R4-D.8 (R242 R4 bulgusu, `DENETIM/YAYIN-242.md` "özet satırı hâlâ 1 ondalık (7.83 → "7.8") · hasta raporu "Süre (dk)" sütunu kısa
seansta "0""; R243 D:G2a) — PDF.

ÖLÇÜLEN KUSUR: (1) "Bobin Ayarlarıyla Başlat" seansının PDF özetinde "Frekans" `coil_settings._sayi` ile TEK ondalık (7.83 → "7.8 Hz")
— aynı PDF'in bobin tablosu (TE-7 `_fmt_ayar`) "7.83" diyor; hasta raporunun "Frekans (Hz)" sütunu da tek ondalık. (2) Hasta raporu
geçmiş tablosunda "Süre (dk)" `duration_minutes`'ın TAM SAYI kesimi → 1 dakikanın altındaki seans "0" (TE-7 yalnız seans raporu
satırını ve istatistiği düzeltmişti). İSTENEN: frekans bobin tablosuyla AYNI biçim (en çok 2 ondalık, sondaki sıfır yok); kısa seans
süresi gerçek damgalardan DAKİKA cinsinden (başlık "(dk)" değişmez; 45 sn → "0.75"); damgasız eski kayıt bugünkü gibi.
Aparat `test_TE7_pdf_session_report_patient_coil_version` (gerçek TreatmentHistoryDB + PatientDatabase + rapor yolu).
"""

from __future__ import annotations

import json

import pytest

from pemf_testkit.shared.TE7_pdf_session_report_patient_coil_version import (  # noqa: F401
    _iki_sutunlu,
    _pdf_metni,
    _rapor,
    _seans,
    o,
)

FREKANS = {"tr": "Frekans", "en": "Frequency"}
SURE_DK = {"tr": "Süre (dk)", "en": "Duration (min)"}
FREKANS_HZ = {"tr": "Frekans (Hz)", "en": "Frequency (Hz)"}


def _y(metin, dil):
    """YENİ-A5: PDF ondalığı rapor dilinde (TR virgül, EN nokta)."""
    return metin.replace(".", ",") if dil == "tr" else metin


def _bobin_ayarli(o, sid, frekanslar):
    o.db.set_session_parameter(sid, "baslatma_turu", "bobin", "")
    satirlar = [
        {"coil_id": i + 1, "frequency": f, "duty": 25.0, "phase": 0.0, "duration_minutes": 1.0}
        for i, f in enumerate(frekanslar)
    ]
    o.db.set_session_parameter(sid, "bobin_ayarlari", json.dumps(satirlar), "")


def _hasta_tablosu(story, dil):
    for x in story:
        if type(x).__name__ == "Table" and x._cellvalues and SURE_DK[dil] in [str(h) for h in x._cellvalues[0]]:
            basliklar = [str(h) for h in x._cellvalues[0]]
            return [dict(zip(basliklar, map(str, r))) for r in x._cellvalues[1:]]
    raise AssertionError("hasta raporunda geçmiş tablosu yok")


@pytest.mark.parametrize("dil", ["tr", "en"])
def test_KRITIK_R4D8_ozet_frekansi_bobin_tablosuyla_AYNI_bicim_7_83(o, dil):  # noqa: F811
    sid = _seans(o, kosular=((1, 7.83, 25.0, 0.0),))
    _bobin_ayarli(o, sid, [7.83])
    yol, story = _rapor(o, [sid], dil)
    assert _iki_sutunlu(story, FREKANS[dil])[FREKANS[dil]] == _y("7.83 Hz", dil), (
        "özet frekansı tek ondalığa kesildi (bobin tablosu 7.83)"
    )


def test_R4D8_ozet_frekans_araligi_ve_kayit_frekansi(o):  # noqa: F811
    sid = _seans(o, kosular=((1, 7.83, 25.0, 0.0), (2, 100.0, 25.0, 0.0)))
    _bobin_ayarli(o, sid, [7.83, 100.0])
    _, story = _rapor(o, [sid], "tr")
    assert _iki_sutunlu(story, "Frekans")["Frekans"] == "7,83–100 Hz"
    toplu = _seans(o, hasta=False)
    o.db.set_session_meta(toplu, frequency_hz=12.5)
    _, story = _rapor(o, [toplu], "tr")
    assert _iki_sutunlu(story, "Frekans")["Frekans"] == "12,5 Hz"


@pytest.mark.parametrize("dil", ["tr", "en"])
def test_KRITIK_R4D8_hasta_raporu_kisa_seans_suresi_0_DEGIL_dakika_kesri(o, dil):  # noqa: F811
    kisa = _seans(o, sure_sn=45.0, dakika=0, kosular=((1, 7.83, 25.0, 0.0),))
    _bobin_ayarli(o, kisa, [7.83])
    uzun = _seans(o, hasta=False, sure_sn=750.0, dakika=12)
    damgasiz = _seans(o, hasta=False, dakika=0, epoch=False)
    for sid in (uzun, damgasiz):
        with o.db._get_connection() as conn:
            conn.execute("UPDATE treatment_sessions SET patient_name=? WHERE id=?", ("Pamuk", sid))
    _, story = _rapor(o, [kisa], dil, tur="hasta")
    satirlar = _hasta_tablosu(story, dil)
    sureler = sorted(r[SURE_DK[dil]] for r in satirlar)
    assert sureler == ["0", _y("0.75", dil), "12"], (
        f"kısa seans süresi: {sureler} (45 sn → 0.75 dk; damgasız eski kayıt 0)"
    )
    assert _y("7.83", dil) in [r[FREKANS_HZ[dil]] for r in satirlar], "hasta raporu frekansı tek ondalığa kesildi"


def test_R4D8_frekans_metni_birim():
    from pemf_backend.reports import pdf_report_generator as prg

    assert prg._frekans_metni(7.83, None, None) == "7,83"
    assert prg._frekans_metni(None, None, None) == "0"
    assert prg._frekans_metni(50.0, "toplu", {"frequency": [7.83, 9.0]}) == "50"
    assert prg._frekans_metni(50.0, "bobin", {"frequency": [7.83, 7.83]}) == "7,83"
    assert prg._frekans_metni(50.0, "bobin", {"frequency": [7.8, 100.0]}) == "7,8–100"
    assert prg._frekans_metni(50.0, "bobin", None) == "50"


SURE = {"tr": "Süre", "en": "Duration"}
DAKIKA = {"tr": "0 dakika", "en": "0 min"}
TOPLAM = {"tr": "Toplam Seans Süresi", "en": "Total Session Duration"}


@pytest.mark.parametrize("dil", ["tr", "en"])
def test_KRITIK_INCD27_AI_Pro_SIFIRA_cekilen_seans_DUVAR_SAATIYLE_gorunmez(o, dil):  # noqa: F811
    """INC-D-27 (erken inceleme D-G2a R4D8, ORTA): AI Pro kapanış düzeltmesi hiç sürülmemiş seansın dakikasını BİLEREK 0'a çeker; R4-D.8'in
    kesir kolu `duration_minutes < 1` olan HER seansta duvar saatini yazıyordu → 10 dk görünüyordu. Kesir YALNIZ gerçek süre < 60 sn iken
    (hasta tablosu, seans raporu "Süre", istatistik toplamı)."""
    sifir = _seans(o, sure_sn=600.0, dakika=0, kosular=((1, 7.83, 25.0, 0.0),))
    _bobin_ayarli(o, sifir, [7.83])
    alt = _seans(o, hasta=False, sure_sn=59.0, dakika=0)
    sinir = _seans(o, hasta=False, sure_sn=60.0, dakika=0)
    for sid in (alt, sinir):
        with o.db._get_connection() as conn:
            conn.execute("UPDATE treatment_sessions SET patient_name=? WHERE id=?", ("Pamuk", sid))
    _, story = _rapor(o, [sifir], dil, tur="hasta")
    sureler = sorted(r[SURE_DK[dil]] for r in _hasta_tablosu(story, dil))
    assert sureler == ["0", "0", _y("0.98", dil)], (
        f"sıfıra çekilen seans duvar saatiyle: {sureler} (600 sn / 0 dk → 0; 59 sn → 0.98; 60 sn / 0 dk → 0)"
    )
    _, story = _rapor(o, [sifir], dil)
    assert _iki_sutunlu(story, SURE[dil])[SURE[dil]] == DAKIKA[dil], "seans raporu 'Süre' hücresi 600 saniye yazdı"
    assert _iki_sutunlu(story, TOPLAM[dil])[TOPLAM[dil]] == DAKIKA[dil], "istatistik toplamı duvar saatini topladı"


def test_INCD27_istatistik_KARISIK_kume_kisa_seans_saniyesi_sifirlanan_0(o):  # noqa: F811
    """Kısa (30 sn) + sıfıra çekilmiş (600 sn duvar / 0 dk) seans: toplam 30 sn, ortalama 15 sn (sıfırlanan duvar saatiyle girmez)."""
    kisa = _seans(o, sure_sn=30.0, dakika=0)
    sifir = _seans(o, sure_sn=600.0, dakika=0)
    _, story = _rapor(o, [kisa, sifir], "tr")
    d = _iki_sutunlu(story, TOPLAM["tr"])
    assert d[TOPLAM["tr"]] == "30 saniye", d
    assert d["Ortalama Seans Süresi"] == "15 saniye", d


@pytest.mark.parametrize(("sn", "satir"), [(9.8, "9"), (59.7, "59"), (599.98, "600")])
def test_KRITIK_GK6_C14_bobin_tablosunun_saniyesi_seansin_suresiyle_AYNI(o, sn, satir):  # noqa: F811
    """Aynı raporda seansın süresi «9 saniye», bobin tablosu «10» diyordu (biri aşağı kesiyor, öteki yuvarlıyordu)."""
    sid = _seans(o, sure_sn=sn, dakika=int(sn // 60))
    with o.db._get_connection() as conn:
        conn.execute(
            "UPDATE session_coil_runs SET ended_epoch=started_epoch+?, duration_seconds=? WHERE session_id=?",
            (sn, sn, sid),
        )
        conn.commit()
    _, story = _rapor(o, [sid], "tr")
    tablo = next(x for x in story if type(x).__name__ == "Table" and len(x._cellvalues[0]) == 8)
    assert [r[2] for r in tablo._cellvalues[1:]] == [satir]
    if sn < 60:
        assert _iki_sutunlu(story, "Süre")["Süre"] == f"{satir} saniye"


def test_GK6_C14_konum_diliminin_saniyesi_ve_bos_kayit():
    from pemf_backend.reports import pdf_report_generator as prg

    assert [prg._fmt_calisma_sn(v) for v in (9.8, 59.98, 60.4, 0, None)] == ["9", "59", "60", "0", "-"]
