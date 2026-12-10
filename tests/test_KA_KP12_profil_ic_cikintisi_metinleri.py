# -*- coding: utf-8 -*-
"""KA KP12 (istem 112 · Y472 (1) · plan `DENETIM\\ZINCIR\\KA\\UYGULAMA-PLANI.md`) — "Sol / Ön cama" → ALÜMİNYUM PROFİLİN İÇ ÇIKINTISI.

KÖK NEDEN (tezgâh 09-12, KI2): Doğrula / elle kalibrasyon kutuları "Sol cama / Ön cama (cm)" diyordu ama çerçeve PROFİL çıkıntısı
referanslı (profille 0,5 cm GEÇTİ, camla 2,6 cm KALDI). SÖZLEŞME: yalnız METİN değişir (kalibrasyon / kayıtlı konum / hesap DEĞİŞMEZ):
köşe ve lens kutuları, ölçü açıklaması, kör bölge metinleri profil çıkıntısını söyler (TR + EN); taban yüksekliği "Taban camına" kalır;
Kontrol › Sensör konumu zaten "çıkıntıdan" (değişmez). Beklenen metinler BURADA sabit (katalogdan okunmaz).
"""

from __future__ import annotations

import i18n_yardimci as iy
import pytest
from test_AP_B6_kapi_uyarisi_NEDEN_ve_EYLEM_soyler import dil  # noqa: F401  (aparat)

SOL_TR, ON_TR = "Sol — profilin iç çıkıntısına (cm)", "Ön — profilin iç çıkıntısına (cm)"
SOL_EN, ON_EN = "Left — to the profile's inner lip (cm)", "Front — to the profile's inner lip (cm)"


def _ui(dil):
    return iy.katalog("arayuz", dil)


def _sv(dil):
    return iy.katalog("sunucu", dil)


def test_KRITIK_kose_ve_lens_kutulari_PROFIL_IC_CIKINTISI_der_TR_EN():
    tr, en = _ui("tr"), _ui("en")
    for a in ("ai.kalibrasyon.solCm", "ai.kalibrasyon.lens.sol"):
        assert tr[a] == SOL_TR and en[a] == SOL_EN, a
    for a in ("ai.kalibrasyon.onCm", "ai.kalibrasyon.lens.on"):
        assert tr[a] == ON_TR and en[a] == ON_EN, a
    assert tr["ai.kalibrasyon.lens.taban"] == "Taban camına (cm)", "yükseklik cam TABANDAN ölçülür — değişmez"


def test_KRITIK_olcu_aciklamasi_CIKINTIYI_ve_CAMA_OLCMEMEYI_soyler():
    tr, en = _ui("tr")["ai.kalibrasyon.olcuAciklama"], _ui("en")["ai.kalibrasyon.olcuAciklama"]
    assert (
        "alüminyum profilin İÇ ÇIKINTISINA" in tr
        and "cama değil" in tr
        and "~1,5 cm" in tr
        and "sol cama ve ön cama" not in tr
    )
    assert "INNER LIP" in en and "aluminium profiles" in en and "not the glass" in en and "~1.5 cm" in en


@pytest.mark.parametrize(
    "katalog, anahtar",
    [
        ("arayuz", "ai.kalibrasyon.gorusAlani"),
        ("sunucu", "ai.pro.ipucu.korBolge"),
        ("sunucu", "ai.pemf.kapi.korBolgeOnSerit"),
    ],
)
def test_kor_bolge_metinleri_ON_PROFIL_CIKINTISINDAN_der(katalog, anahtar):
    tr, en = iy.katalog(katalog, "tr")[anahtar], iy.katalog(katalog, "en")[anahtar]
    assert "ön profil çıkıntısından" in tr and "camdan" not in tr, tr
    assert "front profile lip" in en and "glass" not in en, en


def test_KARSIT_kontrol_sensor_konumu_zaten_CIKINTIDAN_degismez():
    tr = iy.katalog("arayuz", "tr")
    assert (
        tr["kontrol.kabinSensoru.konum.sol"] == "Sol çıkıntıdan (cm)"
        and tr["kontrol.kabinSensoru.konum.on"] == "Ön çıkıntıdan (cm)"
    )


@pytest.mark.parametrize("d", ["tr", "en"])
def test_sunucu_kor_bolge_ipucu_ve_kapi_metni_PROFIL_der(monkeypatch, dil, d):
    from servers import ai_pro_hedef as h

    monkeypatch.setattr(h, "gorus_alani_on_cm", lambda: 4.5)
    dil(d)
    if d == "tr":
        assert (
            h.kor_bolge_ipucu()
            == " Kamera ön profil çıkıntısından ilk ~4.5 cm'yi görmez — numune oraya konmuş olabilir; halkaların içine kaydırın."
        )
        assert h.kapi_metni("kor_bolge_on").endswith(" Kamera ön profil çıkıntısından ilk ~4.5 cm'yi görmüyor.")
    else:
        assert "front profile lip" in h.kor_bolge_ipucu() and "front profile lip" in h.kapi_metni("kor_bolge_on")
