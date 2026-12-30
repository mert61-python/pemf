# -*- coding: utf-8 -*-
"""TE-1 + TE-3 · Y522 (tezgâh 15-12) — kabin kamera konumu ÖLÇÜMLE: yazım sınırı, "oynamış" eşiği, GERÇEK neden, kilitten çıkış.

ÖLÇÜLEN (NOTLAR 142–147, 160–202, 246, 315, 327–328): (TE-1) ~5,7 cm kaymış kamerada işaret çözümü rms 7,084 px > yazım sınırı 7,0 →
konum YENİLENMEDİ, ileti "8 / 9 görünüyor — Yeterli işaret görülmedi (plaka / numune işaretleri örtüyor olabilir) — son geçerli konum
kullanılıyor." (YANLIŞ neden + "son geçerli konum" iki kez), AI Pro `kamera_oynamis` ile 16:48–19:09 KİLİTLİ (hazırlıkta konum yalnız
sürüş döngüsünde tazelendiği ve önizleme kamerayı tuttuğu için çıkış yolu yok); LattePanda'da da. (TE-3) dokunulmamış kamerada 6
"oynamış" kaydı (3,19–7,77 mm).

DÜZELTME: yazım sınırı 8,5 px + "oynamış" eşiği 10 mm (KA1 + 15-12 ölçümü — `test_KA_KP3_*`) · neden ayrımı `yetersiz` (sayı) /
`kamera_yeri` (artık) · "son geçerli konum" bir kez · kapının makine kodu (`kapiEylemKodu`) → panelde "İşaretleri denetle" çıkış düğmesi
(hazırlık durur, kamera bırakılır, işaretlerden konum). GERÇEK: katalog, `_saglayici_cache_alanlari` + `/ai/pro/status`, KA KP9 süzgeci.
"""

from __future__ import annotations

import json

from pemf_backend.ai import ai_pro_target as ai_pro_hedef
from pemf_backend.api import ai_router as air

from pemf_testkit import i18n_helper as iy
from pemf_testkit import kok
from pemf_testkit.shared.KD3a_verify_2cm_AIPro_100Hz_gate_action import _meta

_KOK = kok()


def _ui(dil: str) -> dict:
    return json.loads((_KOK / "frontend" / "ui" / "src" / "i18n" / dil / "ai.json").read_text(encoding="utf-8"))


def test_KRITIK_TE1_son_gecerli_konum_TEK_kez_TR_ve_EN():
    """Kart şablonu (`durumSonGecerli`) "Son geçerli konum kullanılıyor." der; neden metni (`yetersiz`) bunu YİNELEMEZ (15-12'de iki kez).
    MUTASYON: eski `yetersiz` metni geri gelirse → iki kez → KIRMIZI."""
    for dil, ifade in (("tr", "son geçerli konum"), ("en", "last valid position")):
        sablon = _ui(dil)["kalibrasyon"]["isaret"]["durumSonGecerli"]
        for neden in ("yetersiz", "kameraYeri"):
            metin = sablon.replace("{{neden}}", iy.katalog("sunucu", dil)[f"ai.kalibrasyon.isaret.neden.{neden}"])
            metin = metin.replace("{{n}}", "8").replace("{{toplam}}", "9")
            assert metin.lower().count(ifade) == 1, (dil, neden, metin)


def test_KRITIK_TE1_ORTUYOR_yalniz_SAYI_nedeninde_KAMERA_YERI_gercek_nedeni_soyler():
    tr = iy.katalog("sunucu", "tr")
    en = iy.katalog("sunucu", "en")
    assert "örtüyor olabilir" in tr["ai.kalibrasyon.isaret.neden.yetersiz"]
    yeri = tr["ai.kalibrasyon.isaret.neden.kameraYeri"]
    assert (
        "örtüyor" not in yeri
        and "Kamera yeri değişmiş" in yeri
        and "'İşaretleri denetle'" in yeri
        and "'Kalibre et'" in yeri
    )
    assert "'Check markers'" in en["ai.kalibrasyon.isaret.neden.kameraYeri"]
    assert "'Calibrate'" in en["ai.kalibrasyon.isaret.neden.kameraYeri"]
    # düğme adları GERÇEK (arayüz katalogu)
    ui = _ui("tr")["kalibrasyon"]
    assert ui["isaret"]["denetle"] == "İşaretleri denetle" and ui["kalibreEt"] == "Kalibre et"


def test_KRITIK_TE1_kamera_oynamis_iletisi_CIKIS_yolunu_soyler_kendiliginden_DEMEZ():
    """Hazırlıkta konum KENDİLİĞİNDEN yenilenmiyordu (yalnız sürüş döngüsünde) — ileti bunu vaat etmez, düğmeyi söyler.
    INC-B-20 (R4a-6 MET-2): panelin düğmesi UX-080'den beri "İşaretleri denetle ve sürdür" — ileti o adı söyler."""
    for dil, dugme, yasak in (
        ("tr", "'İşaretleri denetle ve sürdür'", "kendiliğinden"),
        ("en", "'Check markers and continue'", "automatically"),
    ):
        m = iy.katalog("sunucu", dil)["ai.pemf.kapi.kameraOynamis"]
        assert dugme in m and yasak not in m, (dil, m)


def test_KRITIK_TE1_kapi_eylem_KODU_eylemle_BIRLIKTE_durum_ucunda(monkeypatch):
    """`kapiEylemKodu` yalnız eylem gösterilirken dolu (KA KP9: ilk engelde ikisi de boş, ikincide ikisi de) — panel metne bakmadan
    düğmeyi çizer. MUTASYON: kod eylemden bağımsız yazılırsa ya da durum ucunda yoksa → KIRMIZI."""
    meta = _meta("kamera_oynamis")
    monkeypatch.setattr(air, "_saglayici_meta", lambda: meta)
    monkeypatch.setattr(air, "_ai_organ_cache", dict(air._ai_organ_cache))
    air._kapi_ardisik_sifirla()
    ilk = air._saglayici_cache_alanlari()
    assert ilk["kapi_eylem"] == "" and ilk["kapi_eylem_kodu"] == "", ilk
    ikinci = air._saglayici_cache_alanlari()
    assert (
        ikinci["kapi_eylem"] == ai_pro_hedef.kapi_metni("kamera_oynamis")
        and ikinci["kapi_eylem_kodu"] == "kamera_oynamis"
    )
    air._ai_organ_cache.update(ikinci)
    assert air.ai_pro_status().get("kapiEylemKodu") == "kamera_oynamis"
    # kapı geçti → kod da kalkar
    monkeypatch.setattr(air, "_saglayici_meta", lambda: _meta("kamera_oynamis", surulebilir=True))
    ucuncu = air._saglayici_cache_alanlari()
    assert ucuncu["kapi_eylem"] == "" and ucuncu["kapi_eylem_kodu"] == ""
    air._ai_organ_cache.update(ucuncu)
    assert air.ai_pro_status().get("kapiEylemKodu") == ""
    air._kapi_ardisik_sifirla()


def test_TE1_kapi_fiziksel_kodu_kollari():
    assert air._kapi_fiziksel_kodu(None) == "" and air._kapi_fiziksel_kodu({"surulebilir": True}) == ""
    assert air._kapi_fiziksel_kodu({"surulebilir": False, "mesajlar": [{"kod": "netlik"}, "x"]}) == ""
    assert air._kapi_fiziksel_kodu({"surulebilir": False, "mesajlar": [{"kod": "kor_bolge_on"}]}) == "kor_bolge_on"


def test_TE1_kalite_kalan_karede_ve_kamera_kopunca_kod_TEMIZ(monkeypatch):
    monkeypatch.setattr(
        air.ai_pro_hedef, "duzlem_durumu", lambda: ({"kamera": {}}, None)
    )  # kalibrasyon var (#42 değil)
    kalite = air._kalite_alanlari("karanlik")
    assert kalite["kapi_eylem"] == "" and kalite["kapi_eylem_kodu"] == ""
    monkeypatch.setattr(air, "_ai_organ_cache", dict(air._ai_organ_cache, kapi_eylem_kodu="kamera_oynamis"))
    air._kamera_koptu_isaretle()
    assert air._ai_organ_cache["kapi_eylem_kodu"] == ""
