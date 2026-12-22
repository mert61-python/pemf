# -*- coding: utf-8 -*-
"""R4-B.3 (istem 120 R4, 2.4.2 bağımsız incelemesi) — KÜÇÜK KAMERA KAYMASI AI Pro'yu KALICI KİLİTLEMEZ.

KÖK: TE-3 (2.4.2) "oynamış" eşiğini (`POZ_FARK_MM`) 3 → 10 mm yükseltti; `_guncelle` farkı ≤ 10 mm ise kaydı "güncel" sayıp YAZMIYORDU. Kare
başına sabit sahne denetimi ise 12 px'te (≈ 5–6 mm) `kamera_oynamis` ile KESER. Aradaki bantta (kamera 0,6–0,8° dönmüş) "İşaretleri denetle"
"konum güncel" deyip referans kareyi yenilemiyor, her hazırlık yine kilitleniyordu (2.4.1'de 3 mm eşiği yazıyordu).
SÖZLEŞME: "güncel" kısa yolu yalnız SAHNE DE kaymamışsa alınır; kaydıysa çözüm ARDIŞIK DOĞRULAMADAN (3 mm) geçip yazılır → kilit açılır.
"Oynamış" kaydı / uyarısı yalnız > 10 mm (TE-3 AYNEN); dokunulmamış kameranın poz gürültüsü yine hiçbir şey YAZMAZ.
Gerçek tezgâh karesi, gerçek `poz_coz` + `kaydet` + `yukle` + `sahne_denetle`; geçici veri kökü. Donanım / kamera yok."""

from __future__ import annotations

import cv2
import ka_fikstur_yardimci as fy
import numpy as np
import pytest

KARE = {"indeks": 0, "kimlik": None}
#: (eksen, derece) — kameranın kendi merkezi etrafında dönmesi. Bu karede sahne 12,8–20,3 px, poz farkı 5,9–9,4 mm (iki eşiğin ARASI).
KUCUK_KAYMALAR = [((1, 0, 0), 0.7), ((0, 1, 0), 0.7), ((0, 1, 0), -0.7)]


def _kik():
    from servers import kabin_isaret_konumu

    return kabin_isaret_konumu


def _sd():
    from ai_hub.cv_ortak import sabit_duzlem

    return sabit_duzlem


def _dondur(bgr, eksen, derece):
    """HAM kare, kamera merkezi etrafında `derece` dönmüş (bozulma dahil)."""
    intr = fy.intr()
    dR, _ = cv2.Rodrigues(np.deg2rad(derece) * np.asarray(eksen, float) / np.linalg.norm(eksen))
    h, w = bgr.shape[:2]
    u, v = np.meshgrid(np.arange(w), np.arange(h))
    n = cv2.undistortPoints(np.stack([u, v], -1).reshape(-1, 1, 2).astype(np.float64), intr.K, intr.D).reshape(-1, 2)
    r = np.c_[n, np.ones(len(n))] @ dR
    p, _ = cv2.projectPoints(r.reshape(-1, 1, 3), np.zeros(3), np.zeros(3), intr.K, intr.D)
    m = p.reshape(h, w, 2).astype(np.float32)
    return cv2.remap(bgr, m[..., 0], m[..., 1], cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)


@pytest.fixture(scope="module")
def ham():
    return fy.kare(fy.DOGRU[0])


@pytest.fixture()
def kok(monkeypatch, tmp_path, ham):
    """Kabin konumu ürünün KENDİ yoluyla yazılmış (poz + referans kare) geçici veri kökü."""
    import servers.ai_pro_hedef as hedef

    monkeypatch.setattr(hedef, "duzlem_veri_koku", lambda: tmp_path)
    izler = []
    monkeypatch.setattr(_kik(), "_denetim_izi", lambda olay, yuk: izler.append(olay) or True)
    _kik()._aday.clear()
    o = _kik().guncelle([ham, ham, ham], dict(KARE), kaynak="ekran")
    assert o["yazildi"] is True and o["kameraOynadi"] is False, o
    kal, hata = _sd().yukle(tmp_path)
    assert hata is None and kal["referans"]["sahne_denetimi"] is True and kal["_referans_gri"] is not None
    izler.clear()
    yield {"yol": tmp_path, "izler": izler}
    _kik()._aday.clear()


def _dosya(kok) -> bytes:
    return (kok["yol"] / "kabin_kalibrasyonu" / "duzlem_kalibrasyonu.json").read_bytes()


def _kapi(kok, bgr) -> tuple[list[str], float | None]:
    """Hatların kare başına koştuğu GERÇEK sabit sahne denetimi → (engel kodları, kayma px)."""
    sd = _sd()
    h, w = bgr.shape[:2]
    kd = sd.kare_hazirla(sd.yukle(kok["yol"]), kare_boyutu=(w, h), kamera_indeksi=0)
    sd.sahne_denetle(kd, fy.duzelt(bgr))
    return [e.split(":")[0] for e in kd.engeller], (kd.olcum.get("sahne") or {}).get("kayma_px")


@pytest.mark.parametrize("eksen,derece", KUCUK_KAYMALAR)
def test_KRITIK_kucuk_kaymada_ISARETLERI_DENETLE_kilidi_ACAR(kok, ham, eksen, derece):
    """MUTASYON: `_sahne_kaymis` koşulu kısa yoldan silinirse → yazılmaz, `kamera_oynamis` kalır → KIRMIZI."""
    kaymis = _dondur(ham, eksen, derece)
    engel, px = _kapi(kok, kaymis)
    assert engel == ["kamera_oynamis"] and px > _sd().SAHNE_KAYMA_ESIGI_PX, (engel, px)
    o = _kik().guncelle([kaymis, kaymis, kaymis], dict(KARE), kaynak="ekran")
    assert 3.0 < o["farkMm"] <= 10.0, f"senaryo iki eşiğin arasında değil: {o}"
    assert o["yazildi"] is True and o["neden"] is None, (
        f"'İşaretleri denetle' konumu yazmadı — kilit KALIR (sahne {px} px): {o}"
    )
    assert _kapi(kok, kaymis)[0] == [], "'İşaretleri denetle' sonrası kamera_oynamis KALDI — AI Pro kalıcı kilitli"


def test_KRITIK_kucuk_kayma_yazimi_OYNAMIS_kaydi_URETMEZ_TE3(kok, ham):
    """TE-3 (Y522) AYNEN: ≤ 10 mm fark "kamera oynamış" kaydı / uyarısı üretmez — yalnız poz + referans kare tazelenir."""
    kaymis = _dondur(ham, *KUCUK_KAYMALAR[0])
    o = _kik().guncelle([kaymis, kaymis, kaymis], dict(KARE), kaynak="ekran")
    kal, _h = _sd().yukle(kok["yol"])
    assert o["yazildi"] is True and o["kameraOynadi"] is False and kal["oynamalar"] == [], o
    assert kok["izler"] == ["kabin_isaret_pozu_yazildi"]


def test_KRITIK_surus_dongusunde_kucuk_kayma_IKINCI_uyumlu_olcumde_yazilir(kok, ham):
    """Seansta (tek kare) ardışık doğrulama AYNEN: ilk çözüm ADAY, ikinci uyumlu çözüm yazar → kapı açılır (Sürdür işe yarar)."""
    once = _dosya(kok)
    kaymis = _dondur(ham, *KUCUK_KAYMALAR[1])
    o1 = _kik().guncelle([kaymis], dict(KARE), kaynak="surus")
    assert o1["neden"] == "aday" and o1["yazildi"] is False and _dosya(kok) == once, o1
    o2 = _kik().guncelle([kaymis], dict(KARE), kaynak="surus")
    assert o2["yazildi"] is True and _kapi(kok, kaymis)[0] == [], o2


def test_KRITIK_TE3_dokunulmamis_kamera_poz_GURULTUSU_yazim_URETMEZ(kok, ham):
    """Kamera OYNAMADI (sahne eşikte), kayıtlı poz çözümden 3–10 mm farklı (işaret çözümünün gürültüsü) → dosya YAZILMAZ, iz YOK.
    MUTASYON: kısa yol büsbütün kaldırılırsa → yazılır → KIRMIZI."""
    sd = _sd()
    kal, _h = sd.yukle(kok["yol"])
    gurultulu = {k: v for k, v in kal.items() if k != "_referans_gri"}
    gurultulu["t_mm"] = [float(gurultulu["t_mm"][0]) + 6.0, *(float(v) for v in gurultulu["t_mm"][1:])]
    sd.kaydet(kok["yol"], gurultulu)
    once = _dosya(kok)
    assert _kapi(kok, ham)[0] == [], "sahne kaymadı → kapı açık olmalı"
    o = _kik().guncelle([ham, ham, ham], dict(KARE), kaynak="ekran")
    assert 3.0 < o["farkMm"] <= 10.0 and o["yazildi"] is False and o["neden"] is None, o
    assert _dosya(kok) == once and kok["izler"] == []


def test_referans_YOKSA_kaymis_SAYILMAZ(kok, ham):
    """Referans kare yoksa karar poz farkında kalır (kısa yol önceki gibi). R4-F.1: sahne ÖLÇÜLEMEZSE artık kapıyla aynı karar
    ("kaymış" — `test_R4F1_…`); burada referanssız kol."""
    kal, _h = _sd().yukle(kok["yol"])
    und = fy.duzelt(ham)
    assert _kik()._sahne_kaymis(kal, und) is False
    assert _kik()._sahne_kaymis({k: v for k, v in kal.items() if k != "_referans_gri"}, np.zeros_like(und)) is False
