# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""V27 (istem 111) · Y475 — kart yazılımı v2.7 yayını ve SAHADAN OTOMATİK GERİ DÖNÜŞ (uzak uyum varlığı değiştirilerek) uçtan uca.

Yayın planı (Y475): `firmware-uyum` varlığı İLERİ (firmware.stm32 = v2.7 + firmwareMin 2.7) yüklenir; sorun çıkarsa GERİ (firmware.stm32 = v2.6
af85ec8c + firmwareMax 2.6) yüklenir ve kurulu ürün açılışta kartı KENDİLİĞİNDEN v2.6'ya döndürür. Bu dosya o yolu gerçek kartsız ölçer.
Varlıklar depodaki iki kaynaktan TÜRETİLİR (`assets/release/firmware_uyum.json` v2.6 girdisi + `fw_compat_v2.7_draft.json` v2.7
girdisi; kurallar Y475 / Y322) — DENETIM\\ZINCIR\\V27\\ taslaklarıyla aynı kural.

GERÇEK zincir: `backend_service._donanim_guncellemesi_safe` → `acilis_denetimi` → `manifest_oku` → `plan_yap` → Y80 → `firmware_indir` (gerçek
kaynak pini + SHA) → `yakma_akisi` (gerçek ön kontrol, yedek, yarım kaydı, yak, BAĞIMSIZ geri okuma, yeniden başlat, banner) → durum.
EN ALT kat sahte (OF1e kapısının deseni): ağ `update_manager._pinli_ac` (uzak uyum varlığı + iki ikili), yakıcı süreci `stm_flash._kos`
(paketteki st-flash; FLASH ÖYKÜNMESİ: yazılan ikili hangi sürümse kart o banner'ı basar — v2.7 GERÇEK tezgâh satırıyla `uid=`), çekirdek
yüzü (banner işaret / bekle). Gerçek yakıcı / seri port / ağ YOK. Kurulu ürün = donmuş EXE + launcher çocuğu (Y321 varsayılan AÇIK).

ÖLÇÜLENLER (istem 111 V1 madde 3):
  (i)   kart v2.6 + İLERİ → v2.7 yazılır, kart 2.7 bildirir → TAMAM. Y80 kaydı (`son_yakma.json`) YAZILMAZ: Y80 (sahip) kaydı YALNIZ kart
        hedefi bildirmediğinde tutar — başarılı yakma kayıt bırakmaz (istemdeki "son_yakma = v2.7 sha" beklentisi Y80 metniyle çelişir).
  (ii)  kart v2.7 + GERİ → plan FIRMWARE_GUNCELLE 2.6 (kart > firmwareMax), Y80 ENGELLEMEZ (aynı veri kökünde (i)'den sonra da, başka bir
        SHA'nın eski Y80 kaydı dururken de), v2.6 yazılır, kart 2.6 bildirir → TAMAM; üçüncü açılış dokunmaz.
  (iii) GERİ v2.6 SHA'sı bu cihazda daha önce otomatik denenip HEDEFE ULAŞMADIYSA (kayıt doğal yolla üretilir: yazımdan sonra kart
        kimliğini söylemedi → eskiye geri dönüldü) → Y80 ENGELLER: karta yazılmaz, "sürüm tutmadı — elle bakın", `istemciGeriAlinmali` true.
  (iv)  otomatik yakma kapalı (`PEMF_FW_AUTO_UPDATE=0`) → yalnız ölçülür: indirme / yazma YOK, gerekçe "yalnız ölçüldü"; kesin uyumsuz +
        STM bağlı → `istemciGeriAlinmali` true (Y81).
  Ek: GERÇEK ikili kimlikleriyle (af85ec8c / a4e8dfef) ürünün okuma yolu (`_stm32_girdisi` / `_kurallar` → `plan_yap`) kart 2.4…2.7 ×
  istemci {1.9.53, 2.4.0} tablosu; yakma penceresinde ACİL DURDUR STOP'u donanıma verir (Ö.4-Y8).
"""

from __future__ import annotations

import copy
import hashlib
import logging

import pytest

from pemf_testkit import kok
from pemf_testkit.shared.OF1e_decision_table_flag_board_manifest_flasher_rule import (  # noqa: F401 — fikstür
    _Yanit,
    hc,
    ortam,
)
from pemf_testkit.shared.V27_board_v27_forward_back_auto_return_Y475 import (
    GERCEK,
    IKILI,
    _dunya,
    _Kart,
    _son_yakma,
    _varliklar,
)

KOK = kok()


def _ac(o, kart: _Kart, varlik: dict, bayrak: str | None = None) -> tuple[dict, dict]:
    """Bir açılış: dünyayı kur, gerçek açılış denetimini koş; (durum, kayıt)."""
    import pemf_backend.backend_service as bs

    kayit = _dunya(o, kart, varlik, bayrak)
    bs._donanim_guncellemesi_safe(kart, logging.getLogger("v27"))
    return copy.deepcopy(o.fm.durum()), kayit


def _sha(s: str) -> str:
    return hashlib.sha256(IKILI[s]).hexdigest()


def test_V27_varlik_girdileri_GERCEK_tezgah_ikilileri_ve_kurallar_Y475():
    """Türetilen İLERİ / GERİ girdileri tezgâhta doğrulanmış ikililer (af85ec8c / a4e8dfef) ve Y475 kuralları."""
    v = _varliklar(gercek=True)
    for ad, s in (("ILERI", "2.7"), ("GERI", "2.6")):
        g = v[ad]["firmware"]["stm32"]
        assert g["version"] == s and (g["sha256"], g["size"]) == GERCEK[s], (ad, g)
        assert g["url"].endswith(f"/firmware-uyum/pemf-stm32-DDS-v{s}.bin") and g["yakmaAdresi"] == "0x08000000", g
    assert v["ILERI"]["uyumluluk"] == [
        {"clientMin": "1.9.51", "clientMax": "", "firmwareMin": "2.7", "firmwareMax": ""}
    ]
    assert v["GERI"]["uyumluluk"] == [
        {"clientMin": "1.9.51", "clientMax": "", "firmwareMin": "2.5", "firmwareMax": "2.6"}
    ]


@pytest.mark.parametrize("istemci", ["1.9.53", "2.4.0"])
@pytest.mark.parametrize(
    "ad,kart,eylem,hedef",
    [
        ("ILERI", "2.4", "firmware_guncelle", "2.7"),
        ("ILERI", "2.5", "firmware_guncelle", "2.7"),
        ("ILERI", "2.6", "firmware_guncelle", "2.7"),
        ("ILERI", "2.7", "yok", ""),
        ("GERI", "2.4", "firmware_guncelle", "2.6"),
        ("GERI", "2.5", "yok", ""),
        ("GERI", "2.6", "yok", ""),
        ("GERI", "2.7", "firmware_guncelle", "2.6"),
    ],
)
def test_V27_GERCEK_varlik_URUN_okuma_yolu_plan_tablosu(ad, kart, eylem, hedef, istemci):
    """Kâhin Y475 / Y322'den: İLERİ 2.7'nin ALTINDAKİ kartı 2.7'ye yazar; GERİ yalnız [2.5, 2.6] dışındaki kartı 2.6'ya yazar (2.7 dahil)."""
    from pemf_backend.update import firmware_manager as fm
    from pemf_backend.update import version_compat as su

    varlik = _varliklar(gercek=True)[ad]
    girdi = fm._stm32_girdisi(varlik)
    plan = su.plan_yap(istemci, kart, fm._kurallar(varlik), yeni_firmware=str(girdi.get("version", "")), stm_bagli=True)
    assert (plan.eylem, plan.hedef_surum) == (eylem, hedef), f"{ad} · kart {kart} · istemci {istemci}: {plan}"


def test_KRITIK_V27_i_kart_v26_ILERI_v27_yazilir_TAMAM_ve_Y80_kaydi_YOK(ortam):
    o = ortam
    kart = _Kart("2.6")
    d, kayit = _ac(o, kart, _varliklar()["ILERI"])
    assert kayit["yaz"] == ["2.7"] and kart.surum == "2.7", f"v2.7 yazılmadı: {kayit['yaz']} · {d}"
    assert d["eylem"] == "firmware_guncelle" and d["hedefSurum"] == "2.7", d
    assert d["uygulandi"] is True and d["firmwareSurum"] == "2.7" and d["uyum"] is True and d["hata"] == "", d
    assert d["istemciGeriAlinmali"] is False, d
    assert _son_yakma(o) is None, (
        f"başarılı yakma Y80 kaydı bıraktı (Y80: kayıt yalnız kart hedefi BİLDİRMEDİĞİNDE): {_son_yakma(o)}"
    )
    assert not (o.tmp / "firmware_yedek" / o.fm.YARIM_YAKMA_DOSYASI).exists(), (
        "doğrulanmış yakmadan sonra yarım kaydı kaldı (Y82)"
    )
    assert kayit["yakiliyor"] == [True] and kayit["estop_pencere"] == [1], kayit


def test_KRITIK_V27_ii_ILERI_sonra_GERI_ayni_veri_kokunde_v26_yazilir_Y80_ENGELLEMEZ(ortam):
    o = ortam
    kart = _Kart("2.6")
    d1, _k1 = _ac(o, kart, _varliklar()["ILERI"])
    assert d1["uygulandi"] is True and kart.surum == "2.7", d1
    # ikinci açılış: uzak varlık GERİ ile değiştirildi, kart v2.7 (resetli açılış: banner 2.7)
    kart2 = _Kart("2.7")
    d2, k2 = _ac(o, kart2, _varliklar()["GERI"])
    assert d2["eylem"] == "firmware_guncelle" and d2["hedefSurum"] == "2.6", f"GERİ planı v2.6'ya dönüş üretmedi: {d2}"
    assert "sürüm tutmadı" not in d2["hata"], f"Y80 v2.6'yı ENGELLEDİ: {d2}"
    assert k2["yaz"] == ["2.6"] and kart2.surum == "2.6", f"v2.6 yazılmadı: {k2['yaz']} · {d2}"
    assert d2["uygulandi"] is True and d2["firmwareSurum"] == "2.6" and d2["uyum"] is True and d2["hata"] == "", d2
    assert d2["istemciGeriAlinmali"] is False and _son_yakma(o) is None, (d2, _son_yakma(o))
    assert k2["estop_pencere"] == [1], f"yakma penceresinde ACİL DURDUR STOP'u vermedi: {k2}"
    # üçüncü açılış: kart v2.6, GERİ varlığı → uyumlu, dokunulmaz
    kart3 = _Kart("2.6")
    d3, k3 = _ac(o, kart3, _varliklar()["GERI"])
    assert d3["eylem"] == "yok" and d3["uyum"] is True and k3["yaz"] == [], (d3, k3)
    assert all(not u.endswith(".bin") for u in k3["acilan"]), f"uyumlu kartta ikili indirildi: {k3['acilan']}"


def test_KRITIK_V27_ii_baska_SHAnin_ESKI_Y80_kaydi_GERI_donusu_ENGELLEMEZ(ortam):
    """Cihazda başka bir ikilinin eski Y80 kaydı (ör. tezgâhtaki uyumsuz imaj denemesi, kod 8) dururken GERİ yine v2.6 yazar."""
    o = ortam
    o.fm._kayit_yaz(
        o.tmp / "firmware_yedek",
        o.fm.SON_YAKMA_DOSYASI,
        {"sha256": "ab" * 32, "hedef": "2.6", "kartin_bildirdigi": "", "zaman": "2026-12-09T15:00:00+0300", "kod": 8},
    )
    kart = _Kart("2.7")
    d, kayit = _ac(o, kart, _varliklar()["GERI"])
    assert kayit["yaz"] == ["2.6"] and d["uygulandi"] is True and d["firmwareSurum"] == "2.6", f"{kayit['yaz']} · {d}"
    assert _son_yakma(o)["sha256"] == "ab" * 32, "başarılı yakma eski Y80 kaydını değiştirdi"


def test_KRITIK_V27_iii_v26_SHAsi_daha_once_HEDEFE_ULASMADIYSA_Y80_GERI_donusu_ENGELLER(ortam):
    """BULGU V27-Y80 (davranış): GERİ ikilisinin SHA'sı bu cihazda bir kez otomatik denenip hedefe ulaşmadıysa ikinci GERİ denemesi YOK."""
    o = ortam
    # ilk deneme: v2.6 yazıldı ama kart kimliğini söylemedi → yedekten v2.7'ye geri dönüldü (T-a) → Y80 kaydı doğal yolla
    kart = _Kart("2.7", sessiz="2.6")
    d1, k1 = _ac(o, kart, _varliklar()["GERI"])
    assert k1["yaz"] == ["2.6", "2.7"] and kart.surum == "2.7", f"aparat: T-a geri dönüşü olmadı: {k1['yaz']} · {d1}"
    assert d1["uygulandi"] is False, d1
    son = _son_yakma(o)
    assert son and son["sha256"] == _sha("2.6") and son["hedef"] == "2.6", f"Y80 kaydı v2.6 SHA'sını tutmuyor: {son}"
    # ikinci açılış: kart (artık normal) v2.7, aynı GERİ varlığı → Y80 engeller
    kart2 = _Kart("2.7")
    d2, k2 = _ac(o, kart2, _varliklar()["GERI"])
    assert k2["yaz"] == [] and kart2.surum == "2.7", f"Y80 kaydına rağmen v2.6 yeniden yazıldı: {k2['yaz']}"
    assert d2["eylem"] == "firmware_guncelle" and d2["uygulandi"] is False and "sürüm tutmadı" in d2["hata"], d2
    assert d2["uyum"] is False and d2["istemciGeriAlinmali"] is True, (
        f"Y80 engelinde launcher'a geri alma sinyali (Y81) beklenirdi: {d2}"
    )
    assert all(not u.endswith(".bin") for u in k2["acilan"]), f"Y80 engelinde ikili indirildi: {k2['acilan']}"


@pytest.mark.parametrize("ad,ilk", [("ILERI", "2.6"), ("GERI", "2.7")])
def test_KRITIK_V27_iv_otomatik_yakma_KAPALI_yalniz_olculur_Y81(ortam, ad, ilk):
    o = ortam
    kart = _Kart(ilk)
    d, kayit = _ac(o, kart, _varliklar()[ad], bayrak="0")
    hedef = "2.7" if ad == "ILERI" else "2.6"
    assert kayit["yaz"] == [] and kart.surum == ilk, f"kill-switch'te karta yazıldı: {kayit['yaz']}"
    assert all(not u.endswith(".bin") for u in kayit["acilan"]), f"kill-switch'te ikili indirildi: {kayit['acilan']}"
    assert d["eylem"] == "firmware_guncelle" and d["hedefSurum"] == hedef and d["uygulandi"] is False, d
    assert "yalnız ölçüldü" in d["gerekce"] and d["otomatikYakma"] == "kapali", d
    assert d["uyum"] is False and d["istemciGeriAlinmali"] is True, (
        f"Y81: kesin uyumsuz + kill-switch → geri alma sinyali: {d}"
    )
    once = o.hc.stop_all_cagri
    o.api._emergency_stop_all("v27-son")
    assert o.hc.stop_all_cagri - once >= 1, "ACİL DURDUR STOP'u vermedi"
