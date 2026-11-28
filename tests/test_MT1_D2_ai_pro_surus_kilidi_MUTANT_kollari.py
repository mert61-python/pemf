# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""MT1 (istem 67 · Y326) D2 — `servers/ai_pro_hedef` AI Pro sürüş kilidi / hedef geçerliliği mutasyon testinde HAYATTA KALAN gerçek
test açıkları (cosmic-ray 8.9.0, `DENETIM\\araclar\\mutasyon`).

🔴 ÖLÇÜLEN (28-11):
  1. `odak_plani` KEDI_TV ↔ KEDI_ORGAN hedef seçimi (`kip == "KEDI_TV"` → `!=` / `not`) YAŞADI: Tüm Vücut planı gövde MERKEZİNE,
     organ planı organın KONUMUNA gitmeli — testler hangisine gittiğine bakmıyordu (ODAK yanlış noktaya odaklardı).
  2. `_aralik_disi` (eğitim aralığı dışı / OOD işareti) hiç doğrudan sınanmıyordu: sınır eşitliği (`<` → `<=`, `>` → `>=`), `or` →
     `and`, boş aralık kolu (kapsamsız), sıfır yinelemeli döngü ve `return True` → `False` YAŞADI.
  3. `duzlem_surus_engeli` fantom kalınlığı `> 0` → `> 1` YAŞADI: 0 < kalınlık ≤ 1 mm geçerli ayar engellenirdi.
  4. `hedef_kabin_disi_nedeni` operatör / günlük gerekçesindeki koordinat yuvarlaması (1 ondalık) sınanmıyordu.
Eşdeğerler `esdeger.json`'da (tip ek açıklaması ×3 · geçersiz kalınlığın 0,0 yerine −1,0 olması — ikisi de `> 0` değil).
"""

from __future__ import annotations

import pytest
from servers import ai_pro_hedef

ARALIK = ((-10.0, 10.0), (-20.0, 20.0), (0.0, 5.0))


@pytest.mark.parametrize(
    "x,y,z,beklenen",
    [
        (0.0, 0.0, 2.0, False),  # içeride
        (-10.0, -20.0, 0.0, False),  # alt sınırlar DAHİL
        (10.0, 20.0, 5.0, False),  # üst sınırlar DAHİL
        (-10.01, 0.0, 2.0, True),  # x altında
        (0.0, 20.01, 2.0, True),  # y üstünde
        (0.0, 0.0, 5.01, True),  # yalnız SON eksen dışarıda
        (0.0, 0.0, -0.01, True),
    ],
)
def test_MT1_D2_aralik_disi_SINIRLAR_dahil_her_eksen_ayri(x, y, z, beklenen):
    assert ai_pro_hedef._aralik_disi(ARALIK, x, y, z) is beklenen


@pytest.mark.parametrize("aralik", [None, (), []])
def test_MT1_D2_aralik_disi_ARALIK_YOKSA_disarida_SAYILMAZ(aralik):
    assert ai_pro_hedef._aralik_disi(aralik, 1e6, -1e6, 1e6) is False


class _Kedi:
    ad = "kedi"

    def son_lokalizasyon_meta(self):
        return {}

    def odak_kedi_girdisi(self):
        return {"merkez_P": [11.0, 22.0, 33.0], "theta": 0.25}


@pytest.fixture
def oner_yakala(monkeypatch):
    from ai_hub.odak import oneri as odak_oneri

    yakalanan: dict = {}
    monkeypatch.setattr(odak_oneri, "alan_modeli", lambda *_a, **_k: "A")

    def _oner(kip, A, doz, **k):
        yakalanan.update(kip=kip, A=A, doz=doz, **k)
        return {"engel": None, "kip": kip}

    monkeypatch.setattr(odak_oneri, "oner", _oner)
    return yakalanan


def test_MT1_D2_odak_plani_KEDI_TV_hedefi_GOVDE_MERKEZI(oner_yakala):
    konum = {"x_mm": 1.0, "y_mm": 2.0, "z_mm": 3.0, "target_label": ""}
    ai_pro_hedef.odak_plani(_Kedi(), konum, 0, 0.4)
    assert oner_yakala["kip"] == "KEDI_TV"
    assert oner_yakala["hedef_P"] == [11.0, 22.0, 33.0], "Tüm Vücut planı gövde MERKEZİNE odaklanır"
    assert oner_yakala["kedi"] == {"merkez_P": [11.0, 22.0, 33.0], "theta": 0.25}


def test_MT1_D2_odak_plani_KEDI_ORGAN_hedefi_ORGAN_KONUMU(oner_yakala):
    konum = {"x_mm": 1.0, "y_mm": 2.0, "z_mm": 3.0, "target_label": ""}
    ai_pro_hedef.odak_plani(_Kedi(), konum, 7, 0.4)
    assert oner_yakala["kip"] == "KEDI_ORGAN"
    assert oner_yakala["hedef_P"] == [1.0, 2.0, 3.0], "organ planı organın KONUMUNA odaklanır (gövde merkezine DEĞİL)"


class _Fantom:
    ad = "fantom"


@pytest.mark.parametrize(
    "kalinlik,engel", [(0.5, None), (1.0, None), (0.0, "fantom_ayari_yok"), ("yok", "fantom_ayari_yok")]
)
def test_MT1_D2_fantom_kalinligi_SIFIRDAN_buyukse_gecerli(monkeypatch, kalinlik, engel):
    monkeypatch.setattr(
        ai_pro_hedef, "duzlem_durumu", lambda: ({"kamera": {}, "fantom": {"kalinlik_mm": kalinlik}}, None)
    )
    monkeypatch.setattr(ai_pro_hedef, "secili_kamera_kimligi", lambda: None)
    monkeypatch.setattr(ai_pro_hedef, "secili_kamera_indeksi", lambda: None)
    assert ai_pro_hedef.duzlem_surus_engeli(_Fantom()) == engel


def test_MT1_D2_kabin_disi_gerekcesi_koordinati_BIR_ONDALIKLA_soyler(monkeypatch):
    monkeypatch.setattr(ai_pro_hedef, "kabin_yari_boyut_mm", lambda: (325.0, 250.0, 250.0))
    neden = ai_pro_hedef.hedef_kabin_disi_nedeni(330.04, -12.36, 0.0)
    assert "(330.0, -12.4, 0.0) mm" in neden
    assert neden.endswith("eksen x)")
    assert ai_pro_hedef.hedef_kabin_disi_nedeni(325.0, 250.0, -250.0) == "", "sınır DAHİL (abs(a) > s)"
