# -*- coding: utf-8 -*-
"""`test_firmware_yakma_sonrasi_SURUM_TEYIDI_H11` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

import copy
import hashlib
import importlib
from pathlib import Path

import pytest

from pemf_testkit.stlink_sahte import listeli

#: TD1 · Y68: yakılan (yeni) firmware paket boyunu BEYAN eder; beyansız `uni=` banner'ı 120 / 121'i ayırt edemez (None).
BANNER_FMT = "-> STM_READY: DDS v{} (7-ch KARMA uni=0x60 + HW_SYNC@PB1) proto=3 pkt=121 Waiting for commands..."


class _Kaynak:
    """Çekirdek okuyucusunun yerine: `-w`'den sonra kartın basacağı banner."""

    def __init__(self, banner):
        self.banner = banner
        self.sayac = 0

    def ver(self):
        self.sayac += 1

    def isaret(self):
        return self.sayac

    def bekle(self, isaret, sure):
        return self.banner if self.sayac > isaret else None


@pytest.fixture()
def zincir(monkeypatch, tmp_path):
    from pemf_backend.api import api_server as api
    from pemf_backend.device import live_state as ls

    fm = importlib.import_module("pemf_backend.update.firmware_manager")
    importlib.reload(fm)
    # Y312 (PX, paralel süit): son dalın durumu (ör. Y80'in uzun "sürüm tutmadı" gerekçesi) süreçte KALIYORDU → sonraki dosyanın
    # `/api/health` gövdesi büyüdü (ölçüldü: D6_73 → test_gzip_sikistirma 1468 > 1024 bayt). Sonda temiz durum geri konur.
    durum_temiz = copy.deepcopy(fm._durum)
    sy = importlib.import_module("pemf_backend.update.stm_yakma")
    ikili = tmp_path / "pemf_fw.bin"
    ikili.write_bytes(b"PEMF-FW-2.4" * 97)
    ozet = hashlib.sha256(ikili.read_bytes()).hexdigest()
    manifest = {
        "firmware": {
            "stm32": {
                "version": "2.4",
                "url": "https://github.com/mert61-python/pemf-update/releases/download/fw-2.4/pemf_fw.bin",
                "sha256": ozet,
            }
        },
        "uyumluluk": [{"clientMin": "", "clientMax": "", "firmwareMin": "2.4", "firmwareMax": ""}],
    }
    monkeypatch.setattr(fm, "manifest_oku", lambda **_k: copy.deepcopy(manifest))
    monkeypatch.setattr(fm.um, "get_current_version", lambda: "1.9.51")
    sayac = [0]

    def _indir(url, sha):  # akış indirilen dosyayı yakmadan sonra siler → her çağrıda TAZE kopya
        sayac[0] += 1
        hedef = tmp_path / f"indir{sayac[0]}" / "pemf_fw.bin"
        hedef.parent.mkdir()
        hedef.write_bytes(ikili.read_bytes())
        return hedef, ""

    monkeypatch.setattr(fm, "firmware_indir", _indir)
    monkeypatch.setattr(fm, "_yedek_dizini", lambda: tmp_path / "firmware_yedek")
    monkeypatch.setattr(sy, "programmer_cli", lambda: Path("sahte_yakici.exe"))
    monkeypatch.setitem(api._active_session, "is_active", False)
    monkeypatch.setattr(api.state, "hardware", None)
    with ls._live_state_lock:
        eski_bobin = copy.deepcopy(ls._live_state["coils"])
        for c in ls._live_state["coils"].values():
            c["running"] = False
    try:
        yield {"fm": fm, "sy": sy, "mp": monkeypatch}
    finally:
        with ls._live_state_lock:
            ls._live_state["coils"].clear()
            ls._live_state["coils"].update(eski_bobin)
        with fm._durum_kilidi:
            fm._durum.clear()
            fm._durum.update(durum_temiz)


def _kos(z, kaynak):
    cagri: list[str] = []

    def _sahte_kos(cli, argumanlar, timeout=300.0):
        if "-r" in argumanlar:
            cagri.append("yedek")
            Path(argumanlar[-1]).parent.mkdir(parents=True, exist_ok=True)
            Path(argumanlar[-1]).write_bytes(b"ESKI-FW")
            return 0, ""
        cagri.append("yak")
        kaynak.ver()
        return 0, ""

    z["mp"].setattr(z["sy"], "_kos", listeli(_sahte_kos))
    # TD1-e: yakma sonrası geri okuma + yeniden başlatma BU kapının konusu değil (başarılı — gerçek çıktı uzayından); gerçek akış EN ALT katta: test_TD1_yakma_ve_kimlik_betigi_KANITLA (flash öykünmesi).
    z["mp"].setattr(z["sy"], "geri_oku", lambda _c, _i, _h: (True, "geri okuma: (aparat) bayt bayt AYNI"))
    z["mp"].setattr(z["sy"], "baslat", lambda _c: (True, ""))
    d = dict(z["fm"].acilis_denetimi(firmware_surum="2.3", stm_bagli=True, uygula=True, banner_kaynagi=kaynak))
    return cagri, d
