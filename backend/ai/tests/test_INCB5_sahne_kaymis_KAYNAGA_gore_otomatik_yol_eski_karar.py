# -*- coding: utf-8 -*-
"""INC-B-5 (erken inceleme B:G2b — B-G2b-R4F1-1, B-G2b-GY-1, B-G2b-GY-2, G2b-R4F1-1; istem 136B G5b-3a) — `_sahne_kaymis` KAYNAĞA göre.

ÖLÇÜLEN (R4-F.1 sonrası `kabin_isaret_konumu._sahne_kaymis`, tek karar her kaynak için):
- (GY-1) Seans içi OTOMATİK yol (`surus_karesi` → `guncelle(kaynak="surus")`, 10 sn'de bir): sahne ölçülemeyince (kabine el / nesne
  girdi, işaretler görünür) "kaymış" sayılıp iki uyumlu işaret çözümünden sonra ÖRTÜLÜ kare operatörsüz yeni sahne referansı oluyordu —
  8 sn kayıp toleransı dolmadan olursa STOP / TE-4 Sürdür onayı atlanır. Eski karar (2.4.2): ölçülemeyen sahne yazdırmaz.
- (GY-2) Referans sahne denetimine UYGUN DEĞİLKEN erken `False`: ölçülüp eşiği AŞAN kaymada da "konum güncel" kısa yolu → yazılmıyor
  (2.4.2'de yazılıyordu — commit "AYNEN" diyordu, değildi).
- (R4F1-1) Fantom hattı uygun olmayan referansla HER karede `kamera_oynamis` keser (`phantom_cv_v3._duzlem_denetle`: "sahne" ölçümü
  yok); "İşaretleri denetle" erken `False` yüzünden referansı hiç YENİLEMİYOR → kilit elle kalibrasyona dek sürer.
SÖZLEŞME: operatör eylemi (`kaynak="ekran"`, "İşaretleri denetle") → R4-F.1 AYNEN (ölçülemeyen sahne "kaymış") + uygun olmayan
referans "kaymış" YALNIZ yeni kare uygun referans olacaksa (öznitelik ≥ SAHNE_ASGARI_OZNITELIK; yeni kare ardışık doğrulamadan
geçerse referans olur, fantom kilidi açılabilir) — yeni kare de az öznitelikliyse 2.4.2 kararı (aynı poz yeniden yazılmaz, KI1). Otomatik yollar (`surus`, `kapi`) →
2.4.2 kararı: ölçülüp eşiği aşan sahne "kaymış", ölçülemeyen "kaymamış" (referans uygun olsun olmasın). Referans kare yok → False AYNEN.
Kapı GEVŞEMEZ: yazım yine ≥ 2 uyumlu işaret çözümü + ≤ POZ_FARK_MM; kare başı `sahne_denetle` değişmedi.
"""

from __future__ import annotations

import cv2
import numpy as np

from pemf_testkit import ka_fikstur_yardimci as fy
from pemf_testkit.ortak.R4B3_kucuk_kamera_kaymasi_ISARETLERI_DENETLE_kilidi_ACAR import (
    KARE,
    KUCUK_KAYMALAR,
    _dondur,
    _dosya,
    _kapi,
    _kik,
    _sd,
    ham,
    kok,
)
from pemf_testkit.ortak.R4F1_sahne_ESLESMEZSE_isaretleri_denetle_kilidi_ACAR import _eski_referans_ESLESMEZ


def _referans_UYGUNSUZ(kok):
    """Kayıtlı referansı 'sahne denetimine uygun değil' yap (az öznitelikli referans — kapı yalnız uyarır, fantom keser)."""
    sd = _sd()
    kal, _h = sd.yukle(kok["yol"])
    kal = {k: v for k, v in kal.items() if k != "_referans_gri"}
    kal["referans"] = {**kal["referans"], "sahne_denetimi": False}
    sd.kaydet(kok["yol"], kal)
    kal2, hata = sd.yukle(kok["yol"])
    assert hata is None and kal2["referans"]["sahne_denetimi"] is False and kal2["_referans_gri"] is not None
    return kal2


def test_KRITIK_SEANS_ici_surus_karesi_OLCULEMEYEN_sahnede_ortulu_kareyi_referans_YAZMAZ(kok, ham, monkeypatch):
    """GY-1: kabine el girdi — sahne eşleşmiyor, işaretler görünür, poz ≤ 10 mm. Otomatik yol 3 denemede de YAZMAZ, kilit kalır."""
    _eski_referans_ESLESMEZ(monkeypatch, kok)
    ortulu = cv2.convertScaleAbs(ham, alpha=1.0, beta=3)
    assert _kapi(kok, ortulu)[0] == ["kamera_oynamis"], "senaryo: kare başı kapı ölçülemeyen sahnede kesmeli"
    once = _dosya(kok)
    for _ in range(3):
        _kik().surus_karesi(ortulu, dict(KARE), zorla=True)
        assert _kik().son_durum().get("yazildi") is False, _kik().son_durum()
    assert _dosya(kok) == once, (
        "seans içi otomatik yol örtülü kareyi sahne referansı yaptı — STOP / Sürdür onayı atlanır"
    )
    assert _kapi(kok, ortulu)[0] == ["kamera_oynamis"]


def test_KRITIK_otomatik_yol_UYGUNSUZ_referansta_OLCULUP_kaymis_sahneyi_YAZAR_eski_karar(kok, ham):
    """GY-2: referans uygun değil, kamera 0,7° döndü (sahne ölçülür, > 12 px; poz ≤ 10 mm) → 2.4.2'deki gibi aday + ikinci uyumlu yazar."""
    _referans_UYGUNSUZ(kok)
    kaymis = _dondur(ham, *KUCUK_KAYMALAR[1])
    o1 = _kik().guncelle([kaymis], dict(KARE), kaynak="surus")
    assert o1["neden"] == "aday" and o1["yazildi"] is False, f"ölçülen kayma 'konum güncel' sayıldı (erken False): {o1}"
    o2 = _kik().guncelle([kaymis], dict(KARE), kaynak="surus")
    assert o2["yazildi"] is True and 3.0 < o2["farkMm"] <= 10.0, o2
    kal, _h = _sd().yukle(kok["yol"])
    assert kal["referans"]["sahne_denetimi"] is True, (
        "yeni referans yeterli öznitelikli kareden — sahne kapısı yeniden silahlanır"
    )


def test_KRITIK_ISARETLERI_DENETLE_UYGUNSUZ_referansi_YENILER_fantom_kilidi_acilabilir(kok, ham):
    """R4F1-1: uygun olmayan referans (fantom hattı her karede `kamera_oynamis`); operatör 'İşaretleri denetle'ye basar → referans
    yeni kareyle yazılır (poz değişmedi, ≥ 2 uyumlu çözüm), yeni referans sahne denetimine uygun → kapı ölçüp geçer."""
    _referans_UYGUNSUZ(kok)
    o = _kik().guncelle([ham, ham, ham], dict(KARE), kaynak="ekran")
    assert o["yazildi"] is True and o["neden"] is None and o["kameraOynadi"] is False, (
        f"'İşaretleri denetle' uygun olmayan referansı yenilemedi — fantom kilidi elle kalibrasyona dek sürer: {o}"
    )
    kal, _h = _sd().yukle(kok["yol"])
    assert kal["referans"]["sahne_denetimi"] is True
    engel, px = _kapi(kok, ham)
    assert engel == [] and px is not None, (engel, px)


def test_KARSIT_karar_tablosu_KAYNAGA_gore(kok, ham):
    kal, _h = _sd().yukle(kok["yol"])
    und = fy.duzelt(ham)
    bos = np.zeros_like(und)
    uygunsuz = {**kal, "referans": {**kal["referans"], "sahne_denetimi": False}}
    kaymis = fy.duzelt(_dondur(ham, *KUCUK_KAYMALAR[0]))
    # UX-080: hazırlık başı kendiliğinden denetim de OTOMATİK yol · "dogrula": kalibrasyonun "Doğrula" karesi pozu kendiliğinden tazeler
    for kaynak in ("surus", "kapi", "hazirlik", "dogrula"):
        assert _kik()._sahne_kaymis(kal, bos, kaynak) is False, (
            f"{kaynak}: ölçülemeyen sahne otomatik yolda kaymış SAYILMAZ"
        )
        assert _kik()._sahne_kaymis(uygunsuz, bos, kaynak) is False, kaynak
        assert _kik()._sahne_kaymis(kal, und, kaynak) is False, kaynak
        assert _kik()._sahne_kaymis(uygunsuz, kaymis, kaynak) is True, kaynak
        assert _kik()._sahne_kaymis(kal, kaymis, kaynak) is True, kaynak
    # operatör eylemi: R4-F.1 AYNEN + uygun olmayan referans yenilenir
    assert _kik()._sahne_kaymis(kal, bos, "ekran") is True
    assert _kik()._sahne_kaymis(kal, und, "ekran") is False, "ölçülen ve eşikte sahne kaymış SAYILMAZ (TE-3)"
    assert _kik()._sahne_kaymis(uygunsuz, und, "ekran") is True
    assert _kik()._sahne_kaymis(uygunsuz, bos, "ekran") is False, (
        "yeni kare de az öznitelikli — yenileme fayda vermez, aynı poz her basışta yeniden yazılır (KI1)"
    )
    # referans kare yok → her kaynakta False AYNEN
    refsiz = {k: v for k, v in kal.items() if k != "_referans_gri"}
    for kaynak in ("ekran", "surus", "kapi", "dogrula"):
        assert _kik()._sahne_kaymis(refsiz, bos, kaynak) is False, kaynak


def test_KARSIT_UYGUNSUZ_referans_yenileme_ESIGI_kal_kur_olcutuyle_AYNI(kok, monkeypatch):
    """Yeni kare `kal_kur`'un ölçütüyle (öznitelik ≥ SAHNE_ASGARI_OZNITELIK) uygun referans olacaksa yenilenir; bir eksiği yenilemez."""
    sd = _sd()
    kal, _h = sd.yukle(kok["yol"])
    uygunsuz = {**kal, "referans": {**kal["referans"], "sahne_denetimi": False}}
    bos = np.zeros_like(kal["_referans_gri"])
    monkeypatch.setattr(sd, "sahne_ozniteligi_say", lambda _und: sd.SAHNE_ASGARI_OZNITELIK)
    assert _kik()._sahne_kaymis(uygunsuz, bos, "ekran") is True
    assert _kik()._sahne_kaymis(uygunsuz, bos, "surus") is False, "otomatik yol öznitelik sayısına bakmaz (2.4.2)"
    monkeypatch.setattr(sd, "sahne_ozniteligi_say", lambda _und: sd.SAHNE_ASGARI_OZNITELIK - 1)
    assert _kik()._sahne_kaymis(uygunsuz, bos, "ekran") is False
