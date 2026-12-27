# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""S-OF2.1 (OF2 tezgâhı 02-12, sahip Y376) — oto-firmware açılış kararı kart sürümünü banner YOKKEN kimlik sorgusunun yanıtından
(`STM_ID`) alır.

ÖLÇÜLEN KUSUR (LattePanda, 2.4.0 adayı; `DENETIM\\OTO-FIRMWARE.md` OF2 1 ve 3b B): kart iki açılış arasında RESETLENMEDİ → el sıkışma
`STM_READY` görmeden yoklamanın `STM_OK`'uyla bitti; kart kimlik sorgusuna `-> STM_ID: DDS v2.7 (…) proto=3 pkt=121 uid=…` ile yanıt
verdi (çekirdek bunu `_stm_kanit()["sorgu"]`ya yazdı) ama karar sürümü YALNIZ banner'dan (`core.stm_kimlik`) aldığı için "karar
verilemedi → dokunulmuyor (firmware sürümü ayrıştırılamadı: '')" dedi — 16:02 (v2.6) ve 17:44 (v2.7), iki kez. Sahada: uygulama
güncellemesi / yeniden açılış sonrası kart sıfırlanmadıysa otomatik kart güncellemesi bir sonraki kart açılışına kalıyordu.

KAPI (GERÇEK `HeadlessCore._handle_stm_line` → GERÇEK `backend_service._donanim_guncellemesi_safe` → GERÇEK `acilis_denetimi` /
`plan_yap`; sahte yalnız uyum varlığı (`manifest_oku`; kural ≥ 2.5 AYNEN — Y375) ve client sürümü; yakma KAPALI — conftest
`_oto_firmware_kapali`, karta yazma yolu bu kapının konusu değil):
  * banner yok + sorgu = tezgâhtaki GERÇEK satır AYNEN (v2.7 · v2.6) ve v2.4 eşdeğeri → 2.7 / 2.6 `yok` "eşleşti", 2.4 `firmware_guncelle`;
  * banner ↔ sorgu ÇELİŞİRSE ya da ikisi de yoksa bugünkü fail-safe AYNEN: `yok` "karar verilemedi → dokunulmuyor", sürüm "" (yazma YOK);
  * günlük hangi kaynağın kullanıldığını söyler (banner / sorgu / çelişki / yok).
"""

from __future__ import annotations

import copy
import importlib
import logging
import threading

import pytest

#: OF2 3b B (17:44:02, LattePanda) — v2.7 kartın kimlik sorgusuna GERÇEK yanıtı, AYNEN.
GERCEK_STM_ID_V27 = (
    "-> STM_ID: DDS v2.7 (7-ch KARMA uni=0x60 + HW_SYNC@PB1) proto=3 pkt=121 uid=0040003B3334510433343331"
)
#: OF2 1 (16:02:27, LattePanda) — v2.6 kartın GERÇEK yanıtı, AYNEN.
GERCEK_STM_ID_V26 = "-> STM_ID: DDS v2.6 (7-ch KARMA uni=0x60 + HW_SYNC@PB1) proto=3 pkt=121"
#: v2.4 eşdeğeri (gövde firmware'de banner'dan türer — `main.c` kimlik_govde; yalnız sürüm dizesi eski).
STM_ID_V24 = "-> STM_ID: DDS v2.4 (7-ch KARMA uni=0x60 + HW_SYNC@PB1) proto=3 pkt=121"
BANNER = "-> STM_READY: DDS v{} (7-ch KARMA uni=0x60 + HW_SYNC@PB1) proto=3 pkt=121 Waiting for commands..."
#: Y375: 2.4.0'da kart uyum kuralı ≥ 2.5 (canlı `firmware_uyum.json` ile AYNI biçim).
KURAL = [{"clientMin": "1.9.51", "clientMax": "", "firmwareMin": "2.5", "firmwareMax": ""}]
FW_URL = "https://github.com/mert61-python/pemf-update/releases/download/firmware-uyum/pemf-stm32-DDS-v2.6.bin"
KAYITCI = "test-ofd1-karar"


@pytest.fixture()
def karar(monkeypatch, tmp_path, caplog):
    import pemf_backend.backend_service as bs
    import pemf_backend.headless_core as hcm

    fm = importlib.import_module("pemf_backend.update.firmware_manager")
    durum_temiz = copy.deepcopy(fm._durum)
    manifest = {
        "firmware": {"stm32": {"version": "2.6", "url": FW_URL, "sha256": "a" * 64}},
        "uyumluluk": copy.deepcopy(KURAL),
    }
    monkeypatch.setattr(fm, "manifest_oku", lambda **_k: copy.deepcopy(manifest))
    monkeypatch.setattr(fm.um, "get_current_version", lambda: "2.4.0")
    monkeypatch.setattr(fm, "_yedek_dizini", lambda: tmp_path / "firmware_yedek")
    # Banner hiç gelmeyecek (kart resetlenmedi) — gerçek 3 sn bekleme yerine kısa; davranış AYNI (bekleme None döner).
    monkeypatch.setattr(bs, "DONANIM_BANNER_BEKLEME_S", 0.05)
    caplog.set_level(logging.INFO, logger=KAYITCI)

    def _kos(*satirlar: str) -> dict:
        c = hcm.HeadlessCore.__new__(hcm.HeadlessCore)
        c.logger = logging.getLogger("test-ofd1-cekirdek")
        c._stm_state_lock = threading.RLock()
        c.stm_kimlik = None
        c.stm_uyumlu = None
        c.stm_uyumsuzluk_sebebi = ""
        c.stm_is_connected = True  # el sıkışma (yoklamanın STM_OK'u) bitti
        c.olaylar = []
        c._set_stm_connected = lambda v: setattr(c, "stm_is_connected", v)
        c._publish_event = lambda tur, veri=None, **k: c.olaylar.append((tur, veri))
        for s in satirlar:
            c._handle_stm_line(s, retry_last_payload=lambda: None)
        caplog.clear()
        bs._donanim_guncellemesi_safe(c, logging.getLogger(KAYITCI))
        d = dict(fm.durum())
        d["_gunluk"] = "\n".join(r.getMessage() for r in caplog.records if r.name == KAYITCI)
        return d

    try:
        yield _kos
    finally:
        with fm._durum_kilidi:
            fm._durum.clear()
            fm._durum.update(durum_temiz)


@pytest.mark.parametrize(
    ("satir", "surum", "eylem"),
    [
        (GERCEK_STM_ID_V27, "2.7", "yok"),
        (GERCEK_STM_ID_V26, "2.6", "yok"),
        (STM_ID_V24, "2.4", "firmware_guncelle"),
    ],
    ids=["v2.7-GERCEK", "v2.6-GERCEK", "v2.4"],
)
def test_KRITIK_SOF21_banner_YOKKEN_karar_STM_ID_sorgusundan(karar, satir, surum, eylem):
    d = karar(satir)
    assert d["firmwareSurum"] == surum, (
        f"kart resetlenmeden bağlandı (banner yok) ve kimlik sorgusuna '{satir}' ile yanıt verdi ama karar sürümü "
        f"OKUNMADI (S-OF2.1): {d}"
    )
    assert d["eylem"] == eylem, f"kural ≥ 2.5 ile kart {surum} → {eylem} beklenirdi: {d}"
    if eylem == "yok":
        assert "eşleşti" in d["gerekce"] and d["uyum"] is True, f"uyumlu kartta 'eşleşti' kararı beklenirdi: {d}"
    else:
        assert d["uyum"] is False and d["hedefSurum"] == "2.6", (
            f"uyumsuz kart → 2.6'ya güncelleme planı beklenirdi: {d}"
        )
        assert d["uygulandi"] is False, f"yakma KAPALI (test) iken karta yazılmış görünüyor: {d}"
    assert "kaynak: sorgu" in d["_gunluk"], f"günlük sürümün kimlik SORGUSUNDAN alındığını söylemiyor: {d['_gunluk']!r}"


@pytest.mark.parametrize(
    ("banner", "sorgu"),
    [("2.6", STM_ID_V24), ("2.4", GERCEK_STM_ID_V26)],
    ids=["banner-2.6_sorgu-2.4", "banner-2.4_sorgu-2.6"],
)
def test_KRITIK_SOF21_banner_ile_sorgu_CELISIRSE_karar_VERILMEZ_failsafe_AYNEN(karar, banner, sorgu):
    d = karar(BANNER.format(banner), sorgu)
    assert d["firmwareSurum"] == "" and d["eylem"] == "yok", (
        f"banner {banner} ile kimlik sorgusu ÇELİŞİYOR — hangisi doğru bilinmeden karar VERİLMEMELİ (fail-safe): {d}"
    )
    assert "karar verilemedi" in d["gerekce"] and d["uyum"] is None, d
    assert d["istemciGeriAlinmali"] is False and d["uygulandi"] is False, f"çelişkide yazma / geri alma sinyali: {d}"
    assert "kaynak: celiski" in d["_gunluk"] and "ÇELİŞİYOR" in d["_gunluk"], (
        f"günlük çelişkiyi söylemiyor: {d['_gunluk']!r}"
    )


def test_KRITIK_SOF21_banner_da_sorgu_da_YOKSA_failsafe_AYNEN(karar):
    d = karar()
    assert d["firmwareSurum"] == "" and d["eylem"] == "yok" and "karar verilemedi" in d["gerekce"], d
    assert d["uyum"] is None and d["istemciGeriAlinmali"] is False and d["uygulandi"] is False, d
    assert "kaynak: yok" in d["_gunluk"], f"günlük kaynağın olmadığını söylemiyor: {d['_gunluk']!r}"


@pytest.mark.parametrize("sorgu", [None, GERCEK_STM_ID_V26], ids=["yalniz-banner", "banner+ayni-sorgu"])
def test_KARSIT_SOF21_banner_VARKEN_karar_bugunku_gibi_banner_dan(karar, sorgu):
    satirlar = [BANNER.format("2.6")] + ([sorgu] if sorgu else [])
    d = karar(*satirlar)
    assert d["firmwareSurum"] == "2.6" and d["eylem"] == "yok" and "eşleşti" in d["gerekce"], d
    assert "kaynak: banner" in d["_gunluk"], f"günlük banner kaynağını söylemiyor: {d['_gunluk']!r}"
