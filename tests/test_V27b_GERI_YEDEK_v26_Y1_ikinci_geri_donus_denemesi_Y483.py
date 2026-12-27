# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""V27b (istem 111 V2) · Y483 — YEDEK v2.6 İKİLİSİ: GERİ (v2.6 af85ec8c) otomatik yazımı bir kez TUTMAZSA ikinci deneme.

Sorun (V1 BULGU V27-Y80): Y80 (sahip) hedefe ulaşamayan otomatik yakmanın SHA'sını `son_yakma.json`a yazar ve aynı SHA'yı bir daha
OTOMATİK yazmaz → sahada v2.7 → v2.6 geri yazımı bir kez tutmazsa kart v2.7'de kalır. Çözüm (Y483, UYGULAMA KODU DEĞİŞMEZ): davranışı
v2.6 ile BİREBİR, SHA'sı farklı bir yedek ikili (`pemf-stm32-DDS-v2.6-Y1.bin`, bb4386bd — v2.6 kaynağı d2d5179b, TEK fark banner
kuyruğu `Waiting for commands...` → `Waiting for commands Y1`, 3 bayt) + ona işaret eden GERİ-YEDEK uyum varlığı (kural GERİ ile AYNI:
firmwareMin 2.5 / firmwareMax 2.6). İlk geri yazım tutmazsa koordinatör uzak varlığı GERİ-YEDEK ile değiştirir → SHA farklı → Y80
engellemez → uygulama bir kez daha dener; yedek kart `DDS v2.6` bildirir → uyumlu, DOKUNULMAZ (döngü yok).

Düzenek V1'inki (`test_V27_…_Y475.py`: GERÇEK açılış zinciri, EN ALT kat sahte — ağ / paketteki st-flash + flash öykünmesi / çekirdek
yüzü); burada kart öykünmesine yedek ikili ve onun GERÇEK banner'ı eklenir. Yedek ikilinin kanıtları (derleme, cmp, kart tutarlılık
kapısı) `DENETIM\\ZINCIR\\V27\\yedek\\` ve `V27-HAZIRLIK.md` V2.
"""

from __future__ import annotations

import copy
import dataclasses
import hashlib
import json
import logging

import pytest

from pemf_testkit.ortak.OF1e_KARAR_TABLOSU_bayrak_kart_manifest_yakici_kural import (  # noqa: F401 — fikstür
    _Yanit,
    hc,
    ortam,
)
from pemf_testkit.ortak.V27_kart_v27_ILERI_GERI_otomatik_donus_Y475 import (
    BANNER,
    GERCEK,
    IKILI,
    _dunya,
    _Kart,
    _son_yakma,
    _varliklar,
)

Y1 = "2.6-Y1"
YEDEK_AD = "pemf-stm32-DDS-v2.6-Y1.bin"
#: Yedek ikilinin bastığı satır: v2.6 banner'ının AYNISI, yalnız ` Waiting`DEN SONRAKİ kuyruk farklı (STM_ID gövdesi değişmez).
BANNER_Y = {
    **BANNER,
    Y1: "-> STM_READY: DDS v2.6 (7-ch KARMA uni=0x60 + HW_SYNC@PB1) proto=3 pkt=121 Waiting for commands Y1",
}
IKILI_Y = {**IKILI, Y1: b"PEMF-FW-DDS-v2.6-Y1-bb4386bd" * 64}
#: Yedek ikilinin GERÇEK kimliği (DENETIM\\ZINCIR\\V27\\yedek\\SHA256SUMS.txt; boyut v2.6 ile aynı).
GERCEK_Y = {**GERCEK, Y1: ("bb4386bde77deaf1c99ed140e87e0f82b37a44e7c10316b8a83a610bb303763f", 36920)}
_AD_SURUM = {"pemf-stm32-DDS-v2.6.bin": "2.6", "pemf-stm32-DDS-v2.7.bin": "2.7", YEDEK_AD: Y1}


class _KartY(_Kart):
    """V1 kartı + yedek ikili: flash içeriği hangi ikiliyse kart o banner'ı basar (yedek Y1 dahil)."""

    def __init__(self, surum: str, sessiz: str = ""):
        self.flash = IKILI_Y[surum]
        self.ilk = surum
        self.sessiz = sessiz
        self.n = 0

    @property
    def surum(self) -> str:
        return next((s for s, b in IKILI_Y.items() if b == self.flash), "")

    @property
    def stm_kimlik(self):
        from pemf_backend.device.stm32_kimlik import banner_ayristir

        return banner_ayristir(BANNER_Y[self.ilk])

    def stm_banner_bekle(self, isaret, sure):
        if self.n <= isaret or not self.surum or self.surum == self.sessiz:
            return None
        return BANNER_Y[self.surum]


def _varliklar_y(gercek: bool = False) -> dict[str, dict]:
    """V1'in İLERİ / GERİ'si + GERİ-YEDEK: GERİ'nin kuralı AYNEN, `firmware.stm32` yalnız url adı + sha256 (+ boyut) yedek ikilinin
    (DENETIM\\ZINCIR\\V27\\araclar\\yedek_taslak_uret.py ile aynı kural)."""
    v = _varliklar(gercek)
    g = copy.deepcopy(v["GERI"]["firmware"]["stm32"])
    g["url"] = g["url"].rsplit("/", 1)[0] + "/" + YEDEK_AD
    sha, boy = GERCEK_Y[Y1] if gercek else (hashlib.sha256(IKILI_Y[Y1]).hexdigest(), len(IKILI_Y[Y1]))
    g.update(sha256=sha, size=boy)
    v["GERI_YEDEK"] = {"firmware": {"stm32": g}, "uyumluluk": copy.deepcopy(v["GERI"]["uyumluluk"])}
    return v


def _ac_y(o, kart: _KartY, varlik: dict, bayrak: str | None = None) -> tuple[dict, dict]:
    """Bir açılış (V1 dünyası); ağ katmanı varlığın url'ini ADINA göre ikiliye eşler (GERİ ve GERİ-YEDEK ikisi de sürüm 2.6)."""
    import pemf_backend.backend_service as bs

    kayit = _dunya(o, kart, varlik, bayrak)
    govde = json.dumps(varlik).encode()
    url = varlik["firmware"]["stm32"]["url"]
    ikili = IKILI_Y[_AD_SURUM[url.rsplit("/", 1)[-1]]]

    def _pinli_ac(u, **_k):
        kayit["acilan"].append(u)
        if u == o.fm.UYUM_URL:
            return _Yanit(govde)
        if u == url:
            return _Yanit(ikili)
        raise AssertionError(f"beklenmeyen adres: {u}")

    o.mp.setattr(o.fm.um, "_pinli_ac", _pinli_ac)
    bs._donanim_guncellemesi_safe(kart, logging.getLogger("v27b"))
    return copy.deepcopy(o.fm.durum()), kayit


def _sha(s: str) -> str:
    return hashlib.sha256(IKILI_Y[s]).hexdigest()


def _indirilen_ikili(kayit: dict) -> list[str]:
    return [u for u in kayit["acilan"] if u.endswith(".bin")]


def test_V27b_yedek_banner_v26_ile_AYNI_kimlik_yalniz_kuyruk_farkli_Y483():
    """Yedek ikilinin beyanı ürünün her okuyucusunda v2.6 ile AYNI: banner kimliği (sürüm / kanal / kip / maske / proto / pkt / uid),
    karşılaştırılabilir sürüm 2.6 ve kimlik yanıtı (STM_ID — firmware'de banner'ın ` Waiting` ÖNCESİNDEN türer) bayt bayt aynı."""
    from pemf_backend.device import stm32_kimlik as sk
    from pemf_backend.update import firmware_manager as fm

    v26, y1 = BANNER_Y["2.6"], BANNER_Y[Y1]
    assert len(v26) == len(y1) and sum(a != b for a, b in zip(v26, y1)) == 3, (v26, y1)
    a, b = sk.banner_ayristir(v26), sk.banner_ayristir(y1)
    assert a is not None and b is not None
    assert dataclasses.replace(a, ham="") == dataclasses.replace(b, ham=""), (a, b)
    assert (sk.firmware_surumu(b.surum), fm._banner_surumu(y1)) == ("2.6", "2.6")
    assert fm._ayni_surum(fm._banner_surumu(y1), "2.6"), "yedek kart yazımdan sonra hedef 2.6'yı bildirmiş sayılmıyor"

    def govde(s: str) -> str:
        return s.split("STM_READY:", 1)[1].split(" Waiting", 1)[0]

    assert govde(v26) == govde(y1)
    k26, ky = (sk.kimlik_yaniti_ayristir(f"-> STM_ID:{govde(s)}") for s in (v26, y1))
    assert k26 == ky and ky.surum == "DDS v2.6" and ky.kaynak == "sorgu", (k26, ky)


def test_V27b_GERI_YEDEK_girdisi_GERCEK_yedek_ikili_ve_GERI_ile_AYNI_kural():
    """GERİ-YEDEK: sürüm 2.6, GERÇEK yedek ikili (bb4386bd, v2.6 ile aynı boy, FARKLI SHA), kural GERİ ile birebir."""
    v = _varliklar_y(gercek=True)
    g, geri = v["GERI_YEDEK"]["firmware"]["stm32"], v["GERI"]["firmware"]["stm32"]
    assert g["version"] == "2.6" and (g["sha256"], g["size"]) == GERCEK_Y[Y1], g
    assert g["size"] == GERCEK["2.6"][1] and g["sha256"] != GERCEK["2.6"][0], (
        "yedek SHA'sı v2.6 ile aynı — Y80'i aşamaz"
    )
    assert (
        g["url"].endswith(f"/firmware-uyum/{YEDEK_AD}") and g["yakmaAdresi"] == geri["yakmaAdresi"] == "0x08000000"
    ), g
    assert {k: x for k, x in g.items() if k not in ("url", "sha256")} == {
        k: x for k, x in geri.items() if k not in ("url", "sha256")
    }
    assert (
        v["GERI_YEDEK"]["uyumluluk"]
        == v["GERI"]["uyumluluk"]
        == [{"clientMin": "1.9.51", "clientMax": "", "firmwareMin": "2.5", "firmwareMax": "2.6"}]
    )


@pytest.mark.parametrize("istemci", ["1.9.53", "2.4.0"])
@pytest.mark.parametrize(
    "kart,eylem,hedef",
    [
        ("2.4", "firmware_guncelle", "2.6"),
        ("2.5", "yok", ""),
        ("2.6", "yok", ""),
        ("2.7", "firmware_guncelle", "2.6"),
        (Y1, "yok", ""),
    ],
)
def test_V27b_GERI_YEDEK_URUN_okuma_yolu_plan_tablosu(kart, eylem, hedef, istemci):
    """Kâhin Y483: GERİ-YEDEK yalnız [2.5, 2.6] dışındaki kartı yedeğe yazar; yedek kart (banner'ından okunan sürüm) uyumlu → dokunulmaz."""
    from pemf_backend.update import firmware_manager as fm
    from pemf_backend.update import surum_uyumu as su

    varlik = _varliklar_y(gercek=True)["GERI_YEDEK"]
    girdi = fm._stm32_girdisi(varlik)
    surum = fm._banner_surumu(BANNER_Y[kart]) if kart in BANNER_Y else kart
    plan = su.plan_yap(
        istemci, surum, fm._kurallar(varlik), yeni_firmware=str(girdi.get("version", "")), stm_bagli=True
    )
    assert (plan.eylem, plan.hedef_surum) == (eylem, hedef), f"kart {kart} ({surum}) · istemci {istemci}: {plan}"


def test_KRITIK_V27b_GERI_tutmazsa_GERI_YEDEK_ikinci_denemeyi_yapar_dongu_YOK(ortam):
    """Y483 senaryosu: kart v2.7 + GERİ → v2.6 yazımı TUTMAZ (Y80 kaydı) → ikinci açılış GERİ ile DENEMEZ → uzak varlık GERİ-YEDEK →
    üçüncü açılış yedeği yazar → kart 2.6 bildirir → TAMAM → dördüncü açılış DOKUNMAZ (ikili bile indirilmez)."""
    o = ortam
    v = _varliklar_y()
    # 1. açılış: v2.6 yazıldı, kart kimliğini söylemedi → yedekten v2.7'ye dönüldü (T-a) → Y80 kaydı = v2.6 SHA
    kart = _KartY("2.7", sessiz="2.6")
    d1, k1 = _ac_y(o, kart, v["GERI"])
    assert k1["yaz"] == ["2.6", "2.7"] and kart.surum == "2.7" and d1["uygulandi"] is False, f"{k1['yaz']} · {d1}"
    assert (_son_yakma(o) or {}).get("sha256") == _sha("2.6"), f"Y80 kaydı v2.6 SHA'sını tutmuyor: {_son_yakma(o)}"
    # 2. açılış: aynı GERİ → Y80 ENGELLER (V1 iii)
    kart2 = _KartY("2.7")
    d2, k2 = _ac_y(o, kart2, v["GERI"])
    assert k2["yaz"] == [] and not _indirilen_ikili(k2) and "sürüm tutmadı" in d2["hata"], (k2, d2)
    # 3. açılış: koordinatör uzak varlığı GERİ-YEDEK ile değiştirdi → farklı SHA → Y80 engellemez → yedek yazılır
    kart3 = _KartY("2.7")
    d3, k3 = _ac_y(o, kart3, v["GERI_YEDEK"])
    assert d3["eylem"] == "firmware_guncelle" and d3["hedefSurum"] == "2.6", (
        f"GERİ-YEDEK planı geri dönüş üretmedi: {d3}"
    )
    assert "sürüm tutmadı" not in d3["hata"], f"Y80 farklı SHA'lı yedeği ENGELLEDİ: {d3}"
    assert k3["yaz"] == [Y1] and kart3.surum == Y1, f"yedek yazılmadı: {k3['yaz']} · {d3}"
    assert _indirilen_ikili(k3) == [v["GERI_YEDEK"]["firmware"]["stm32"]["url"]], k3["acilan"]
    assert d3["uygulandi"] is True and d3["firmwareSurum"] == "2.6" and d3["uyum"] is True and d3["hata"] == "", d3
    assert d3["istemciGeriAlinmali"] is False, d3
    assert k3["yakiliyor"] == [True] and k3["estop_pencere"] == [1], (
        f"yakma penceresinde ACİL DURDUR STOP'u vermedi: {k3}"
    )
    assert (_son_yakma(o) or {}).get("sha256") == _sha("2.6"), "başarılı yedek yazımı Y80 kaydını değiştirdi"
    assert not (o.tmp / "firmware_yedek" / o.fm.YARIM_YAKMA_DOSYASI).exists(), (
        "doğrulanmış yakmadan sonra yarım kaydı kaldı"
    )
    # 4. açılış: kart yedek (DDS v2.6 … Y1) + GERİ-YEDEK → uyumlu, dokunulmaz — DÖNGÜ YOK
    kart4 = _KartY(Y1)
    d4, k4 = _ac_y(o, kart4, v["GERI_YEDEK"])
    assert d4["eylem"] == "yok" and d4["uyum"] is True and k4["yaz"] == [] and not _indirilen_ikili(k4), (d4, k4)
    assert d4["firmwareSurum"] == "2.6" and d4["istemciGeriAlinmali"] is False, d4


def test_KRITIK_V27b_yedek_de_TUTMAZSA_Y80_ENGELLER_tek_kayit_ozgun_GERIye_bir_deneme_daha_verir(ortam):
    """Yedek de hedefe ulaşmazsa Y80 onun SHA'sını kaydeder → GERİ-YEDEK bir daha denenmez (→ ST-Link elle kurtarma). `son_yakma.json`
    TEK kayıttır (son başarısız deneme): yedeğin kaydı özgün v2.6'nın kaydının YERİNE geçer → uzak varlık özgün GERİ'ye geri alınırsa
    af85ec8c bir kez daha denenir (GERI-DONUS-PROSEDURU.md: iki deneme tuttuysa sorun ikilide değil — elle bakılır)."""
    o = ortam
    v = _varliklar_y()
    o.fm._kayit_yaz(
        o.tmp / "firmware_yedek",
        o.fm.SON_YAKMA_DOSYASI,
        {
            "sha256": _sha("2.6"),
            "hedef": "2.6",
            "kartin_bildirdigi": "",
            "zaman": "2026-12-10T16:00:00+0300",
            "kod": 15,
        },
    )
    # yedek yazıldı ama kart kimliğini söylemedi → v2.7'ye geri dönüldü → Y80 kaydı artık YEDEĞİN SHA'sı
    kart = _KartY("2.7", sessiz=Y1)
    d1, k1 = _ac_y(o, kart, v["GERI_YEDEK"])
    assert k1["yaz"] == [Y1, "2.7"] and kart.surum == "2.7" and d1["uygulandi"] is False, f"{k1['yaz']} · {d1}"
    assert (_son_yakma(o) or {}).get("sha256") == _sha(Y1), f"Y80 kaydı yedeğin SHA'sını tutmuyor: {_son_yakma(o)}"
    # aynı GERİ-YEDEK → Y80 engeller, launcher'a geri alma sinyali (Y81)
    kart2 = _KartY("2.7")
    d2, k2 = _ac_y(o, kart2, v["GERI_YEDEK"])
    assert k2["yaz"] == [] and not _indirilen_ikili(k2) and "sürüm tutmadı" in d2["hata"], (k2, d2)
    assert d2["uyum"] is False and d2["istemciGeriAlinmali"] is True, d2
    # uzak varlık özgün GERİ'ye geri alındı → kayıt artık af85ec8c'yi tutmuyor → bir deneme daha (kart bu kez söylüyor → TAMAM)
    kart3 = _KartY("2.7")
    d3, k3 = _ac_y(o, kart3, v["GERI"])
    assert k3["yaz"] == ["2.6"] and d3["uygulandi"] is True and d3["firmwareSurum"] == "2.6", f"{k3['yaz']} · {d3}"


def test_V27b_GERI_YEDEK_saglam_v26_kartina_DOKUNMAZ_yedek_kart_ILERI_ile_v27ye_gecer(ortam):
    """GERİ-YEDEK özgün v2.6 kartı (geri dönüşü zaten tutmuş cihaz) DEĞİŞTİRMEZ; yedek kart sonraki İLERİ yayınında v2.7'ye geçer."""
    o = ortam
    v = _varliklar_y()
    kart = _KartY("2.6")
    d1, k1 = _ac_y(o, kart, v["GERI_YEDEK"])
    assert d1["eylem"] == "yok" and d1["uyum"] is True and k1["yaz"] == [] and not _indirilen_ikili(k1), (d1, k1)
    kart2 = _KartY(Y1)
    d2, k2 = _ac_y(o, kart2, v["ILERI"])
    assert k2["yaz"] == ["2.7"] and kart2.surum == "2.7", f"yedek kart v2.7'ye geçmedi: {k2['yaz']} · {d2}"
    assert d2["uygulandi"] is True and d2["firmwareSurum"] == "2.7" and d2["uyum"] is True, d2


def test_V27b_otomatik_yakma_KAPALI_GERI_YEDEK_yalniz_olculur(ortam):
    o = ortam
    kart = _KartY("2.7")
    d, kayit = _ac_y(o, kart, _varliklar_y()["GERI_YEDEK"], bayrak="0")
    assert kayit["yaz"] == [] and kart.surum == "2.7" and not _indirilen_ikili(kayit), kayit
    assert d["eylem"] == "firmware_guncelle" and d["hedefSurum"] == "2.6" and d["uygulandi"] is False, d
    assert "yalnız ölçüldü" in d["gerekce"] and d["istemciGeriAlinmali"] is True, d
