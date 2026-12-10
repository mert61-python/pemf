# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""V27 (istem 111) · Y475 — kart yazılımı v2.7 yayını ve SAHADAN OTOMATİK GERİ DÖNÜŞ (uzak uyum varlığı değiştirilerek) uçtan uca.

Yayın planı (Y475): `firmware-uyum` varlığı İLERİ (firmware.stm32 = v2.7 + firmwareMin 2.7) yüklenir; sorun çıkarsa GERİ (firmware.stm32 = v2.6
af85ec8c + firmwareMax 2.6) yüklenir ve kurulu ürün açılışta kartı KENDİLİĞİNDEN v2.6'ya döndürür. Bu dosya o yolu gerçek kartsız ölçer.
Varlıklar depodaki iki kaynaktan TÜRETİLİR (`pemf-app-packages/firmware_uyum.json` v2.6 girdisi + `firmware_uyum_v2.7_taslak.json` v2.7
girdisi; kurallar Y475 / Y322) — DENETIM\\ZINCIR\\V27\\ taslaklarıyla aynı kural.

GERÇEK zincir: `backend_service._donanim_guncellemesi_safe` → `acilis_denetimi` → `manifest_oku` → `plan_yap` → Y80 → `firmware_indir` (gerçek
kaynak pini + SHA) → `yakma_akisi` (gerçek ön kontrol, yedek, yarım kaydı, yak, BAĞIMSIZ geri okuma, yeniden başlat, banner) → durum.
EN ALT kat sahte (OF1e kapısının deseni): ağ `update_manager._pinli_ac` (uzak uyum varlığı + iki ikili), yakıcı süreci `stm_yakma._kos`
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
import json
import logging
import sys
from pathlib import Path

import pytest
from stlink_sahte import liste as stlink_listesi
from stlink_sahte import probe as stlink_probu
from test_OF1e_KARAR_TABLOSU_bayrak_kart_manifest_yakici_kural import _Yanit, hc, ortam  # noqa: F401 — fikstür

KOK = Path(__file__).resolve().parents[1]
PAKET = KOK / "pemf-app-packages"

#: Tezgâhta (09-12 `v27_deneme`, OF2 3b) kartın GERÇEK bastığı satırlar; v2.6 = Y285 banner'ı (UID yok).
BANNER = {
    "2.6": "-> STM_READY: DDS v2.6 (7-ch KARMA uni=0x60 + HW_SYNC@PB1) proto=3 pkt=121 Waiting for commands...",
    "2.7": "-> STM_READY: DDS v2.7 (7-ch KARMA uni=0x60 + HW_SYNC@PB1) proto=3 pkt=121 uid=0040003B3334510433343331 Waiting for commands...",
}
#: Sahte ikililer (SHA bunlardan; gerçek ikililerin SHA'sı aşağıdaki GERÇEK tabloda) — kart öykünmesi içeriği sürüme eşler.
IKILI = {"2.6": b"PEMF-FW-DDS-v2.6-af85ec8c" * 64, "2.7": b"PEMF-FW-DDS-v2.7-a4e8dfef" * 64}
#: Tezgâhta doğrulanmış GERÇEK ikililer (DENETIM\\ZINCIR\\firmware\\SHA256SUMS.txt; kaynak d2d5179b / ce3cb833 bu oturumda yeniden derlendi).
GERCEK = {
    "2.6": ("af85ec8c4abac4126f441534147c3179df574cb71a40f4374b20d5b51d7fc237", 36920),
    "2.7": ("a4e8dfef076a588ea1f6d4a2889ce494fece907ea8f11bca2f0b70a7b18cef9e", 37016),
}


def _varliklar(gercek: bool = False) -> dict[str, dict]:
    """İLERİ / GERİ uzak uyum varlıkları — depodaki iki kaynaktan türetilir (DENETIM\\ZINCIR\\V27\\araclar\\taslak_uret.py ile aynı kural).
    `gercek=False`: girdinin sha / boyutu sahte ikilinin (indirme zinciri SHA'yı doğrular)."""
    canli = json.loads((PAKET / "firmware_uyum.json").read_text(encoding="utf-8"))
    taslak = json.loads((PAKET / "firmware_uyum_v2.7_taslak.json").read_text(encoding="utf-8"))
    kural = canli["uyumluluk"][0]
    girdiler = {"2.6": copy.deepcopy(canli["firmware"]["stm32"]), "2.7": copy.deepcopy(taslak["firmware"]["stm32"])}
    if not gercek:
        for s, g in girdiler.items():
            g.update(sha256=hashlib.sha256(IKILI[s]).hexdigest(), size=len(IKILI[s]))
    return {
        "ILERI": {"firmware": {"stm32": girdiler["2.7"]}, "uyumluluk": [dict(kural, firmwareMin="2.7")]},
        "GERI": {
            "firmware": {"stm32": girdiler["2.6"]},
            "uyumluluk": [dict(kural, firmwareMin="2.5", firmwareMax="2.6")],
        },
    }


class _Kart:
    """Kart + çekirdek yüzü. Flash içeriği hangi ikiliyse kart o sürümün banner'ını basar; `sessiz` sürümde yazımdan sonra banner YOK
    (kart kimliğini söylemedi — T-a geri dönüş yolu)."""

    def __init__(self, surum: str, sessiz: str = ""):
        self.flash = IKILI[surum]
        self.ilk = surum
        self.sessiz = sessiz
        self.n = 0

    @property
    def surum(self) -> str:
        return next((s for s, b in IKILI.items() if b == self.flash), "")

    @property
    def stm_is_connected(self):
        return True

    @property
    def stm_kimlik(self):
        from utils.stm32_kimlik import banner_ayristir

        return banner_ayristir(BANNER[self.ilk])

    def stm_banner_isareti(self):
        return self.n

    def stm_banner_bekle(self, isaret, sure):
        if self.n <= isaret or not self.surum or self.surum == self.sessiz:
            return None
        return BANNER[self.surum]


def _dunya(o, kart: _Kart, varlik: dict, bayrak: str | None = None) -> dict:
    """Kurulu ürün (donmuş + launcher çocuğu) + paketteki st-flash + uzak uyum varlığı + flash öykünmesi. Dönüş: kayıt."""
    mp, fm, sy, tmp = o.mp, o.fm, o.sy, o.tmp
    be = tmp / "kur" / "PEMF_Backend"
    if not be.is_dir():
        be.mkdir(parents=True)
        (be / "PEMF_Backend.exe").write_bytes(b"MZ")
        d = be / "tools" / "stlink"
        icerik = {sy.PAKET_STFLASH_EXE: b"MZ-st-flash-1.9.0", sy.PAKET_STINFO_EXE: b"MZ-st-info-1.9.0"}
        for rel, govde in icerik.items():
            (d / rel).parent.mkdir(parents=True, exist_ok=True)
            (d / rel).write_bytes(govde)
        (d / sy.PAKET_STLINK_LISTESI).write_text(
            json.dumps(
                {
                    "surum": "1.9.0",
                    "dosyalar": {
                        r: {"sha256": hashlib.sha256(g).hexdigest(), "boyut": len(g)} for r, g in icerik.items()
                    },
                }
            ),
            encoding="utf-8",
        )
    mp.setattr(sys, "frozen", True, raising=False)
    mp.setattr(sys, "executable", str(be / "PEMF_Backend.exe"))
    mp.setenv("PEMF_LAUNCHER_VERSION", "1.9.56")
    if bayrak is None:
        mp.delenv("PEMF_FW_AUTO_UPDATE", raising=False)
    else:
        mp.setenv("PEMF_FW_AUTO_UPDATE", bayrak)
    mp.setenv("PATH", str(tmp))
    mp.setattr(fm.um, "get_current_version", lambda: "2.4.0")
    kayit: dict = {"acilan": [], "yaz": [], "estop_pencere": [], "yakiliyor": []}
    urller = {varlik["firmware"]["stm32"]["url"]: IKILI[varlik["firmware"]["stm32"]["version"]]}
    govde = json.dumps(varlik).encode()

    def _pinli_ac(url, **_k):
        kayit["acilan"].append(url)
        if url == fm.UYUM_URL:
            return _Yanit(govde)
        if url in urller:
            return _Yanit(urller[url])
        raise AssertionError(f"beklenmeyen adres: {url}")

    def _kos(cli, arg, timeout=300.0):
        arg = list(arg)
        if arg[:1] == ["-l"]:
            return 0, stlink_listesi()
        if arg == ["--probe"]:
            return 0, stlink_probu()
        if "write" in arg:
            yazilan = Path(arg[arg.index("write") + 1]).read_bytes()
            kart.flash = yazilan
            kayit["yaz"].append(kart.surum or "yedek")
            kayit["yakiliyor"].append(fm.durum().get("yakiliyor"))
            once = o.hc.stop_all_cagri
            o.api._emergency_stop_all("v27-pencere")
            kayit["estop_pencere"].append(o.hc.stop_all_cagri - once)
            kart.n += 1
            return 0, "Flash written and verified! jolly good!"
        if "read" in arg:
            hedef = Path(arg[arg.index("read") + 1])
            hedef.parent.mkdir(parents=True, exist_ok=True)
            hedef.write_bytes(kart.flash)
            return 0, ""
        if arg[-1:] == ["reset"]:
            kart.n += 1
            return 0, ""
        raise AssertionError(f"beklenmeyen yakıcı komutu: {arg}")

    mp.setattr(fm.um, "_pinli_ac", _pinli_ac)
    mp.setattr(sy, "_kos", _kos)
    return kayit


def _ac(o, kart: _Kart, varlik: dict, bayrak: str | None = None) -> tuple[dict, dict]:
    """Bir açılış: dünyayı kur, gerçek açılış denetimini koş; (durum, kayıt)."""
    import backend_service as bs

    kayit = _dunya(o, kart, varlik, bayrak)
    bs._donanim_guncellemesi_safe(kart, logging.getLogger("v27"))
    return copy.deepcopy(o.fm.durum()), kayit


def _son_yakma(o) -> dict | None:
    p = o.tmp / "firmware_yedek" / o.fm.SON_YAKMA_DOSYASI
    return json.loads(p.read_text(encoding="utf-8")) if p.is_file() else None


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
    from servers import firmware_manager as fm
    from utils import surum_uyumu as su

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
