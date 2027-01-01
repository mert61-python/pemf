# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""MT1 (istem 67 · Y326) D3 — `backend/ai/src/pemf_ai/cv_common/pemf_gate` (hoca modeli sonucunun bobine gidip gitmeyeceği, FAIL-CLOSED) mutasyon
testinde HAYATTA KALAN gerçek test açıkları (cosmic-ray 8.9.0, `DENETIM\\araclar\\mutasyon`).

🔴 ÖLÇÜLEN (28-11):
  1. `uyari_kodlari`: `len(parcalar) > 1` → `>= 1` / `> 0` YAŞADI — iki noktasız ÇIPLAK kod (`"layout_mismatch"`) tek parça olduğu için
     mutantla "açıklama" sayılıp atılır → engelleyici uyarı görülmez, sonuç SÜRÜLEBİLİR olur (fail-open). Testler hep `kod: açıklama`
     biçimini veriyordu.
  2. `degerlendir(…, kosulsuz: bool = False)` varsayılanı `True` YAŞADI — modül sözleşmesi "varsayılan KOŞULLU (davranış aynı)";
     `kosulsuz`u vermeyen bir çağıran engelleyici / güvenilmez nedenleri sürüşü KESMEYEN uyarıya çevirirdi. Bugünkü üç çağıran açıkça
     verir; varsayılan hiçbir testte sabit değildi.
Eşdeğer `esdeger.json`'da: `*` → `/` (çağıranlar `sonuc`u konumsal, kalanları anahtarla verir).
"""

from __future__ import annotations

import pytest
from pemf_ai.cv_common import pemf_gate as pk


@pytest.mark.parametrize("kod", ["layout_mismatch", "ring_partial", "control_cancer_missed"])
def test_MT1_D3_IKI_NOKTASIZ_ciplak_kod_KOD_sayilir(kod):
    assert pk.uyari_kodlari([kod]) == [kod]
    assert pk.uyari_kodlari(kod) == [kod]  # tek dize de (AII-2.2)


def test_MT1_D3_ciplak_ENGELLEYICI_kod_sonucu_SURULEMEZ_yapar():
    sonuc = {"success": True, "pemf_valid": True, "warnings": ["layout_mismatch"]}
    k = pk.degerlendir(sonuc, model="petri")
    assert k["surulebilir"] is False and "layout_mismatch" in k["engelleyici"], k


def test_MT1_D3_kosulsuz_VARSAYILANI_KOSULLU_fail_closed():
    """`kosulsuz` verilmezse KOŞULLU: güvenilmez fantom sonucu sürülemez (koşulsuz kipte yalnız fiziksel nedenler keserdi)."""
    sonuc = {"success": True, "pemf_valid": True, "reliable": False, "warnings": []}
    k = pk.degerlendir(sonuc, model="fantom")
    assert k["kosulsuz"] is False
    assert k["surulebilir"] is False and "guvenilir_degil" in k["nedenler"], k
    assert pk.degerlendir(sonuc, model="fantom", kosulsuz=True)["surulebilir"] is True  # karşıt: açıkça koşulsuz


def test_MT1_D3_eylem_metni_NESNEYI_ve_HATAYI_dogru_soyler_ILK_neden_eylemdir():
    """Operatör eylem metni: `nesne_yalin` petri → "plakaya", fantom → "fantoma" (`== "petri"` → `!=` YAŞADI); `{hata}` hatanın
    KENDİSİ (`or` → `and` YAŞADI: "bilinmeyen hata" / "None"); `eylem` = §3 sırasıyla İLK neden (`[0]` → `[-1]` YAŞADI)."""
    petri = pk.degerlendir(
        {"success": True, "pemf_valid": True, "warnings": ["oblique_view: 31 derece"]}, model="petri"
    )
    assert "plakaya" in petri["eylem"], petri["eylem"]
    fantom = pk.degerlendir(
        {"success": True, "pemf_valid": True, "reliable": True, "warnings": ["oblique_view: 31 derece"]}, model="fantom"
    )
    assert "fantoma" in fantom["eylem"], fantom["eylem"]
    hatali = pk.degerlendir({"success": False, "error": "pose çözülemedi", "pemf_valid": False}, model="petri")
    assert hatali["nedenler"][:2] == ["basarisiz", "pemf_gecersiz"], hatali["nedenler"]
    assert hatali["eylem"] == hatali["mesajlar"][0]["metin"] and "pose çözülemedi" in hatali["eylem"], hatali["eylem"]
    hatasiz = pk.degerlendir({"success": False, "pemf_valid": True}, model="petri")
    assert "bilinmeyen hata" in hatasiz["eylem"], hatasiz["eylem"]


def test_kullaniciya_giden_petri_metinleri_tek_soz_kullanir():
    """Ekranda «kuyu» yazarken kapının iletileri «kuyucuk» diyordu: aynı şeyin iki adı vardı (2.4.5 GA-2)."""
    from pemf_ai.inference_petri_dish import petri_config, plausibility

    metinler = [
        *pk._EYLEM.values(),
        *pk._VARSAYIM.values(),
        plausibility.user_message({}),
        plausibility.plate_user_message({}),
    ]
    with pytest.raises(petri_config.AyarHatasi) as hata:
        petri_config._kuyu_listesi("Sağlıklı kontrol kuyuları", "Z99")
    metinler.append(str(hata.value))
    assert sum("kuyu" in m.lower() for m in metinler) >= 8
    assert [m for m in metinler if "kuyucu" in m.lower()] == []
