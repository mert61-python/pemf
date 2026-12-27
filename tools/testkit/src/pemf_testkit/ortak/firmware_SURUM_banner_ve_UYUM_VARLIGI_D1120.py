# -*- coding: utf-8 -*-
"""`test_firmware_SURUM_banner_ve_UYUM_VARLIGI_D1120` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

import re

from pemf_testkit import kok
from pemf_testkit.c_soyucu import c_soy

KOK = kok()
MAIN_C = KOK / "firmware" / "stm32_pemf" / "Core" / "Src" / "main.c"


def _kaynak_surumu() -> str:
    """main.c (yorumsuz) banner biçim dizesindeki firmware sürümü — YH D7 (Y80): sürüm yayında artar (v2.3 → v2.4 …); kapılar
    "saha kartı ESKİ, kural bir SONRAKİ sürümü ister" senaryosunu sabit sayıyla değil kaynaktan kurar."""
    m = re.search(r'"-> STM_READY: DDS v(\d+(?:\.\d+)+) ', c_soy(MAIN_C.read_text(encoding="utf-8")))
    assert m, "main.c'de (yorum dışı) STM_READY sürüm dizesi yok"
    return m.group(1)


#: Kartın bugünkü kaynaktan bastığı sürüm ve uyum varlığının isteyeceği BİR SONRAKİ sürüm.
KAYNAK_SURUM = _kaynak_surumu()
SONRAKI_SURUM = f"{KAYNAK_SURUM.split('.')[0]}.{int(KAYNAK_SURUM.split('.')[1]) + 1}"
KURALLI = {
    "firmware": {
        "stm32": {
            "version": SONRAKI_SURUM,
            "url": f"https://github.com/mert61-python/pemf-update/releases/download/fw-{SONRAKI_SURUM}/pemf_fw.bin",
            "sha256": "ab" * 32,
        }
    },
    "uyumluluk": [{"clientMin": "", "clientMax": "", "firmwareMin": SONRAKI_SURUM, "firmwareMax": ""}],
}


def saha_banneri() -> str:
    """Firmware'in GERÇEK biçim dizesinden (yorumsuz main.c) 7 kanal · KARMA · 0x60 banner'ı (TD1 · Y68: + proto / pkt)."""
    soy = c_soy(MAIN_C.read_text(encoding="utf-8"))
    m = re.search(r'"(-> STM_READY: DDS v[^"]*)"', soy)
    assert m, "main.c'de (yorum dışı) STM_READY biçim dizesi yok"
    from pemf_backend.device.stm32_transport import STM_PAKET_BOYU, STM_PROTOKOL_REV

    bicim = m.group(1).replace("\\r\\n", "")
    degerler: tuple = (7, "KARMA", 0x60, STM_PROTOKOL_REV, STM_PAKET_BOYU)
    # OF1b (DDS v2.7): kartın 96 bit UID'i — HAL_GetUIDw0..2 (Python % biçimi `l` ekini yok sayar)
    if "uid=%08lX%08lX%08lX" in bicim:
        degerler += (0x0039002A, 0x3436510A, 0x33363538)
    return (bicim % degerler).strip()
