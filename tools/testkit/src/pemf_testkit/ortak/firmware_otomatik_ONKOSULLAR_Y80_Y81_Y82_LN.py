# -*- coding: utf-8 -*-
"""`test_firmware_otomatik_ONKOSULLAR_Y80_Y81_Y82_LN` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

import hashlib
import importlib
import io
import json
from pathlib import Path
from types import SimpleNamespace

import pytest

from pemf_testkit.stlink_sahte import liste as stlink_liste

# client 1.9.51 ≥ 1.9.50 → firmware ≥ 2.4 ister; kartta 2.3 → KESİN uyumsuz, manifestteki 2.4 → ileri gidilebilir.
KURAL = [{"clientMin": "1.9.50", "clientMax": "", "firmwareMin": "2.4", "firmwareMax": ""}]
# Y68 beyanlı banner (kart paket boyunu söyler → `uyum_denetle` kesin karar verir; beyansız banner "doğrulanamadı" = kod 9).
BANNER = "-> STM_READY: DDS v{} (7-ch KARMA uni=0x60 + HW_SYNC@PB1) proto=3 pkt=121 Waiting for commands..."


class SahteKart:
    """STM32F429 uygulama alanı + `STM32_Programmer_CLI` komutları (`-r` oku · `-w` yaz · `-rst`)."""

    def __init__(self, eski: bytes = b"ESKI-FW-" * 64):
        self.flash = bytearray(eski)
        self.eski = bytes(eski)
        self.yazilan: list[str] = []
        self.yazmada = None  # `-w` anında çağrılır (ikili yolu) — kayıt ölçümü / süreç ölümü benzetimi

    def kos(self, cli, argumanlar, timeout=300.0):
        a = list(argumanlar)
        if a[:1] == ["-l"]:  # T-b: yakma akışı ST-Link'i seri numarasıyla seçer (tek prob)
            return 0, stlink_liste()
        if "-w" in a:
            ikili = Path(a[a.index("-w") + 1])
            if self.yazmada is not None:
                self.yazmada(ikili)
            veri = ikili.read_bytes()
            self.flash[: len(veri)] = veri
            self.yazilan.append(ikili.name)
            return 0, "sahte: yazıldı + doğrulandı"
        if "-r" in a:
            i = a.index("-r")
            boy, hedef = int(a[i + 2]), Path(a[i + 3])
            hedef.parent.mkdir(parents=True, exist_ok=True)
            hedef.write_bytes(bytes(self.flash[:boy]))
            return 0, "sahte: okundu"
        return 0, "sahte: -rst"


@pytest.fixture()
def ortam(monkeypatch, tmp_path):
    """Taze `firmware_manager` (giriş VE çıkışta) + sahte ağ (EN ALT: `_pinli_ac`) + sahte kart (EN ALT: `_kos`)."""
    import pemf_backend.update.stm_yakma as sy
    import pemf_backend.update.update_manager as um

    fm = importlib.reload(importlib.import_module("pemf_backend.update.firmware_manager"))
    monkeypatch.setattr(um, "get_current_version", lambda: "1.9.51")
    kart = SahteKart()
    monkeypatch.setattr(sy, "_kos", kart.kos)
    monkeypatch.setattr(sy, "programmer_cli", lambda: Path(r"C:\sahte\STM32_Programmer_CLI.exe"))
    monkeypatch.setattr(sy, "BANNER_SURESI", 0.05)
    # Süreç içi seans / bobin ön kontrolü kendi kapılarıyla ölçülür (D1.108 / D1.111); burada "seans yok".
    monkeypatch.setattr(fm, "_surec_ici_guvenlik_kontrolu", lambda: (True, "sahte: seans yok, bobin sürülmüyor"))
    durum = SimpleNamespace(
        ikili=b"YENI-FW-2.4-" * 50, fw_surum="2.4", kart_bildirir="2.3", manifest_istek=0, ikili_istek=0
    )
    fw_url = f"https://github.com/{um._UPDATE_REPO}/releases/download/fw-test/pemf_fw.bin"

    class _Yanit(io.BytesIO):
        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

    def _pinli_ac(url, timeout, headers=None):
        if url == fm.UYUM_URL:
            durum.manifest_istek += 1
            veri = {
                "firmware": {
                    "stm32": {
                        "version": durum.fw_surum,
                        "url": fw_url,
                        "sha256": hashlib.sha256(durum.ikili).hexdigest(),
                    }
                },
                "uyumluluk": KURAL,
            }
            return _Yanit(json.dumps(veri).encode("utf-8"))
        if url == fw_url:
            durum.ikili_istek += 1
            return _Yanit(durum.ikili)
        raise AssertionError(f"beklenmeyen ağ isteği: {url}")

    monkeypatch.setattr(um, "_pinli_ac", _pinli_ac)
    monkeypatch.delenv("PEMF_FW_MANIFEST_AG", raising=False)  # CY2 c2: ağ kolu ölçülür (sahte EN ALT katta)

    def banner_kaynagi():
        return sy.BannerKaynagi(isaret=lambda: 1, bekle=lambda isaret, sure: BANNER.format(durum.kart_bildirir))

    veri_koku = Path(__import__("pemf_backend.common.path_utils", fromlist=["x"]).get_app_data_directory())
    # OFD1 a (istem 82, 03-12): yakma yolu ekrandaki kart bandını (`live_state` `kartGuncelleme`, FW-STLINK / FW-YAKICI) YAZAR — çıkışta
    # geri konmuyordu → aynı işçide sonra koşan bant ölçen kapı (`test_OF1e_yakici_…::test_KARSIT_…_bant_YOK`) sıraya bağlı kırmızıydı
    # (kirleten: `test_Tb_…::test_KRITIK_backend_yakmasi_iki_STLINKte_KARTA_DOKUNMAZ`; taban `c7ba7ce6`'da da ölçüldü).
    from pemf_backend.device import live_state as ls

    with ls._live_state_lock:
        eski_kg = ls._live_state.get("kartGuncelleme", "YOK")
    try:
        yield SimpleNamespace(
            fm=fm, sy=sy, um=um, kart=kart, d=durum, banner=banner_kaynagi, kok=veri_koku / "firmware_yedek"
        )
    finally:
        with ls._live_state_lock:
            if eski_kg == "YOK":
                ls._live_state.pop("kartGuncelleme", None)
            else:
                ls._live_state["kartGuncelleme"] = eski_kg
    # D3I: modül-global `_durum` (son testin gerekçesi — veri kökündeki uzun yedek yolu) süreçte KALMASIN: aynı süreçte sonra koşan
    # `/api/health` ölçen testler (`test_gzip_sikistirma` küçük yanıt) sıraya bağlı kırmızıya dönüyordu (değişen küme koşusunda ölçüldü).
    importlib.reload(importlib.import_module("pemf_backend.update.firmware_manager"))


def _ac(o, *, surum="2.3", bagli=True, uygula=True):
    return o.fm.acilis_denetimi(firmware_surum=surum, stm_bagli=bagli, uygula=uygula, banner_kaynagi=o.banner())


def _yeni_surec(o):
    """Backend yeniden başladı: modül-global durum sıfırlanır, veri kökü (kayıtlar) aynı kalır."""
    o.fm = importlib.reload(o.fm)
    o.fm._surec_ici_guvenlik_kontrolu = lambda: (True, "sahte: seans yok, bobin sürülmüyor")
