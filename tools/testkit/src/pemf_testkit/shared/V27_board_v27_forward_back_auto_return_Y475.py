# -*- coding: utf-8 -*-
"""`test_V27_board_v27_forward_back_auto_return_Y475` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_root_isolation.py
"""

from __future__ import annotations

import copy
import hashlib
import json
import sys
from pathlib import Path

from pemf_testkit import kok
from pemf_testkit.shared.OF1e_decision_table_flag_board_manifest_flasher_rule import _Yanit
from pemf_testkit.stlink_fake import liste as stlink_listesi
from pemf_testkit.stlink_fake import probe as stlink_probu

KOK = kok()
PAKET = KOK / "assets" / "release"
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
    taslak = json.loads((PAKET / "fw_compat_v2.7_draft.json").read_text(encoding="utf-8"))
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
        from pemf_backend.device.stm32_id import banner_ayristir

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
            # Y809: ACİL DURDUR kilidi kapalıyken SONRAKİ yakma başlamaz → operatör kilidi açar (sonraki açılışın ön koşulu).
            from pemf_backend.device import estop_latch

            estop_latch.sifirla("v27-operatör")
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


def _son_yakma(o) -> dict | None:
    p = o.tmp / "firmware_yedek" / o.fm.SON_YAKMA_DOSYASI
    return json.loads(p.read_text(encoding="utf-8")) if p.is_file() else None
