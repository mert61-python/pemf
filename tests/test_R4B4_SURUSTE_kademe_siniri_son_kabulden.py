# -*- coding: utf-8 -*-
"""R4-B.4 (2.4.2 R4 mercek B, ORTA) — AI Pro SÜRÜŞÜNDE pembe kademe sayısı sınırlı + son kabul edilen kademeden başlar.

ÖLÇÜLEN (R4: `r3\\te6b\\sonuc\\sure_once.json` ↔ `sure_sonra2.json`): TE-6b'den sonra plaka GÖRÜNÜYOR ama geometri kapısından geçmiyorken
(eğik plaka, üstünde el / ışık) her tur 4 ızgara kurar → tur ortanca 0,61 → 2,69 sn, en çok 0,80 → 4,33 sn (×4,4). Sabit numune toleransı
(8 sn) tur SONUNDA denetlendiği için otomatik kayıp STOP'u bu kadar gecikir (bu PC ~1 sn; LattePanda ×3 varsayımıyla en kötü ~13 sn).
R4'ün taslağı (toplam 5 sn süre sınırı) yavaş koşuda TE-6b kazancını geri alıyordu (TE6b 13 / 14) → UYGULANMADI.

SÖZLEŞME: hazırlıkta / Doğrula'da / kalibrasyonda kademe sırası TAM (0 → 3, TE-6b AYNEN). SEANS sürerken (mühürlü ODAK ayarı) kare başına
en çok `SURUS_KADEME_EN_COK` (2) ızgara: önce SON KABUL edilen kademe (ışık seans boyunca çoğunlukla aynı → tek ızgarada kabul), sonra
varsayılan (0); son kabul 0 / bilinmiyorsa 0 ve 1. Hiçbiri kapıdan geçmezse VARSAYILAN eşikli sonuç (bugünkü neden / ölçü) AYNEN. Kapı
GEVŞEMEZ (her kademe aynı `kabul`). Sağlayıcı kabul edilen kademeyi hattan (`kabul_kademesi`) okur; kabul yoksa son değer KALIR.
LattePanda STOP süresi tezgâhta; bu PC'de STOP süresi ölçüsü SESSİZ-ÖLÇÜM altında (DY2 sonrası).
"""

from __future__ import annotations

import ka_fikstur_yardimci as fy
import test_TE16_TE6_izgara_DOGRULANMADI_gercek_neden_ve_surus_BASLAMADI as T
from petri_plaka_aparati import plaka_adaylari
from test_R242_TE6b_fazla_isik_plaka_kademesi import P_KARELER, _hat


def _pg():
    from ai_hub.inference_petri_dish.petri_cv_v2 import plate_grid

    return plate_grid


def _izgara_sayaci(monkeypatch):
    pg = _pg()
    cagri = []
    asil = pg.detect_plate_wells

    def _say(*a, **k):
        cagri.append(k.get("pembe_esigi"))
        return asil(*a, **k)

    monkeypatch.setattr(pg, "detect_plate_wells", _say)
    return cagri


def _geometri_REDDI(monkeypatch, hat):
    """Plaka görünür (ızgara kurulur) ama geometri kapısı reddeder — R4-B.4'ün yolu (eğik / örtülü plaka)."""
    asil = hat._plaka_geometri_denetimi

    def _red(kd, g, olcek):
        r = asil(kd, g, olcek)
        return None if r is None else {**r, "gecti": False}

    monkeypatch.setattr(hat, "_plaka_geometri_denetimi", _red)


# ── ızgara katmanı ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
def test_KRITIK_surus_kademe_sirasi_SON_KABUL_once_varsayilan_sonra_EN_COK_2():
    pg = _pg()
    assert pg.SURUS_KADEME_EN_COK == 2
    assert pg.surus_kademe_sirasi(None) == (0, 1)
    assert pg.surus_kademe_sirasi(0) == (0, 1)
    assert pg.surus_kademe_sirasi(2) == (2, 0)
    assert pg.surus_kademe_sirasi(len(pg.PEMBE_KADEMESI) - 1) == (len(pg.PEMBE_KADEMESI) - 1, 0)
    for bozuk in (-1, len(pg.PEMBE_KADEMESI), "1", 1.0, True):
        assert pg.surus_kademe_sirasi(bozuk) == (0, 1), bozuk


def test_KRITIK_kademeli_SIRA_verilirse_YALNIZ_o_kademeler_hicbiri_gecmezse_VARSAYILAN_AYNEN(monkeypatch):
    pg = _pg()
    und = fy.duzelt(fy.kare(P_KARELER[0]))
    asil = pg.detect_plate_wells
    cagri, on_denetimler = [], []

    def _say(*a, **k):
        cagri.append(k.get("pembe_esigi"))
        on_denetimler.append(k.get("on_denetim"))
        return asil(*a, **k)

    monkeypatch.setattr(pg, "detect_plate_wells", _say)

    def _on(H, kuyu):
        return True

    g = pg.detect_plate_wells_kademeli(und, 24, yolo=None, kabul=lambda _g: False, on_kabul=_on, sira=(2, 0))
    assert cagri == [pg.PEMBE_KADEMESI[2], pg.PEMBE_KADEMESI[0]], cagri
    # ön denetim kademenin KENDİSİNE bağlı (sıradaki yerine değil): gevşek kademe süzgeçli, varsayılan süzgeçsiz
    assert on_denetimler == [_on, None], on_denetimler
    varsayilan = asil(und, 24, yolo=None)
    assert g.pembe_kademesi == 0 and g.error == varsayilan.error and g.plate_quad_px == varsayilan.plate_quad_px


def test_KRITIK_kademeli_son_KABUL_kademesi_ILK_denemede_gecer_TEK_izgara(monkeypatch):
    pg = _pg()
    und = fy.duzelt(fy.kare(fy.DOGRU[0]))
    cagri = _izgara_sayaci(monkeypatch)
    g = pg.detect_plate_wells_kademeli(
        und, 24, yolo=None, kabul=lambda _g: True, on_kabul=lambda H, k: True, sira=(2, 0)
    )
    assert cagri == [pg.PEMBE_KADEMESI[2]] and g.pembe_kademesi == 2 and g.success is True, (cagri, g.error)


# ── AI Pro hattı (GERÇEK kare + sabit düzlem kalibrasyonu) ───────────────────────────────────────────────────────────────────
def test_KRITIK_SURUSTE_plaka_GORUNUR_ama_REDDEDILEN_karede_EN_COK_2_izgara(tmp_path, monkeypatch):
    """Önce: sürüşte de 4 ızgara (tur ×4 → kayıp STOP'u gecikir). Sonra: hattın `kademe_sirasi` (sağlayıcı verir) → ≤ 2."""
    hat = _hat(tmp_path)
    _geometri_REDDI(monkeypatch, hat)
    cagri = _izgara_sayaci(monkeypatch)
    hat.kademe_sirasi = (2, 0)
    res, _ctx = hat.process_image(fy.kare(P_KARELER[0]))
    pg = _pg()
    assert cagri == [pg.PEMBE_KADEMESI[2], pg.PEMBE_KADEMESI[0]], f"sürüşte en çok 2 ızgara kurulmalı: {cagri}"
    assert res.success is False and res.error == "plate_geometry" and hat.kabul_kademesi is None, res.error


def test_KRITIK_kurulan_ama_kapidan_GECMEYEN_izgaranin_kademesi_KABUL_sayilmaz(tmp_path, monkeypatch):
    """Normal ışıkta ızgara KURULUR (geometri ölçülür) ama kapı reddeder → son kabul DEĞİŞMEZ (sürüş sırası yanlış kademeden başlamaz)."""
    hat = _hat(tmp_path)
    _geometri_REDDI(monkeypatch, hat)
    res, _ctx = hat.process_image(fy.kare(fy.DOGRU[0]))
    assert isinstance(res.plate["geometri"], dict) and res.plate["geometri"]["gecti"] is False, res.plate.get(
        "geometri"
    )
    assert hat.kabul_kademesi is None


def test_KARSIT_HAZIRLIKTA_kademe_sirasi_TAM_TE6b_AYNEN(tmp_path, monkeypatch):
    hat = _hat(tmp_path)
    assert hat.kademe_sirasi is None
    _geometri_REDDI(monkeypatch, hat)
    cagri = _izgara_sayaci(monkeypatch)
    hat.process_image(fy.kare(P_KARELER[0]))
    assert cagri == list(_pg().PEMBE_KADEMESI), cagri


def test_KRITIK_hazirlikta_KABUL_kademesi_okunur_suruste_o_kademe_ILK_denemede_AYNI_plaka(tmp_path, monkeypatch):
    pg = _pg()
    hazirlik = _hat(tmp_path / "h")
    res0, _ = hazirlik.process_image(fy.kare(P_KARELER[0]))
    k = hazirlik.kabul_kademesi
    assert res0.plate["geometri"]["gecti"] is True and isinstance(k, int) and k > 0, (k, res0.error)
    surus = _hat(tmp_path / "s")
    surus.kademe_sirasi = pg.surus_kademe_sirasi(k)
    cagri = _izgara_sayaci(monkeypatch)
    res1, _ = surus.process_image(fy.kare(P_KARELER[0]))
    assert cagri == [pg.PEMBE_KADEMESI[k]] and surus.kabul_kademesi == k, cagri
    assert res1.plate["plate_quad_px"] == res0.plate["plate_quad_px"]


# ── sağlayıcı: sıra yalnız SEANSTA, son kabul hattan okunur ─────────────────────────────────────────────────────────────────
def test_KRITIK_saglayici_SEANSTA_surus_sirasi_HAZIRLIKTA_ve_durdurunca_TAM_sira():
    from servers import ai_pro_hedef as hedef

    class _Pl:
        def __init__(self, cfg, **k):
            self.cfg = cfg

    cache = {"cls": _Pl, "cfg": None, "yolo_path": None, "yolo": None}
    s = hedef.PetriSaglayici()
    assert s._son_kademe is None and s._pipeline_kur(cache).kademe_sirasi is None
    s._son_kademe = 2
    assert s._pipeline_kur(cache).kademe_sirasi is None, "hazırlıkta sıra TAM kalmalı (TE-6b)"
    hedef.odak_ayarla(s, {"doz_mT": 0.3, "kip": "KUYUCUK"}, "Kuyu C3")
    # INC-B-4: seansın ilk turu varsayılanı önce dener (yoklama), sonra son kabulden (`test_INCB4_…`)
    assert s._pipeline_kur(cache).kademe_sirasi == (0, 2)
    assert s._pipeline_kur(cache).kademe_sirasi == (2, 0)
    hedef.odak_ayarla(s, None)
    assert s._pipeline_kur(cache).kademe_sirasi is None


def test_KRITIK_saglayici_KABUL_kademesini_hattan_okur_kabul_yoksa_SON_deger_KALIR():
    s = T._saglayici([(plaka_adaylari(), [], T._plaus(True, 22))] * 3)
    asil_kur = s._pipeline_kur
    kademeler = iter([2, None, 1])

    def _kur(cache):
        pl = asil_kur(cache)
        pl.kabul_kademesi = next(kademeler)
        return pl

    s._pipeline_kur = _kur
    s.localize(T.KARE, 0)
    assert s._son_kademe == 2
    s.localize(T.KARE, 0)
    assert s._son_kademe == 2, "kabul olmayan kare son kabulü SİLMEMELİ"
    s.localize(T.KARE, 0)
    assert s._son_kademe == 1
