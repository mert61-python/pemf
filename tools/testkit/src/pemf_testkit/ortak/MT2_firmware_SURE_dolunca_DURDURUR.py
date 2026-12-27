# -*- coding: utf-8 -*-
"""`test_MT2_firmware_SURE_dolunca_DURDURUR` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

import struct
import zlib

import pytest

BAS_US = 2_500_000  # başlatma paketi
ILK_US = 200_000  # başlatmadan ilk sıçramaya
DONGU_US = 150_000  # sıçrama aralığı (sanal)
KA_US = 40_000  # sıçramadan sonra keep-alive (121 bayt ≈ 10,5 ms UART)
ATLA_MS = 1000  # her sıçrama (ölü-adam 1500 ms'nin ALTINDA)
N_DONGU = 58  # ≈ 58 × 1,15 sn ≈ 66 sn > 60 sn
SURE_DK = 1


def _paket(bobinler: dict[int, tuple[float, float, int]], ref_ms: int = 0) -> bytes:
    """bobin → (Hz, duty ORANI, dakika); diğer bobinler 100 Hz · duty 0 · süre 0. kip 0, CRC32 (zlib)."""
    duty, faz, frek, sure = [0.0] * 7, [0.0] * 7, [100.0] * 7, [0] * 7
    for b, (hz, d, dk) in bobinler.items():
        frek[b - 1], duty[b - 1], sure[b - 1] = hz, d, dk
    govde = struct.pack("<BB7f7f7f7IHB", 0xAA, 0x55, *duty, *faz, *frek, *sure, ref_ms, 0)
    return govde + struct.pack("<I", zlib.crc32(govde) & 0xFFFFFFFF)


SICRAMALAR = [BAS_US + ILK_US + k * DONGU_US for k in range(N_DONGU)]


@pytest.fixture(scope="module")
def kosu(tmp_path_factory):
    from pemf_testkit import firmware_dongu_aparat as da

    dizin = tmp_path_factory.mktemp("mt2_sure")
    exe = da.derle(dizin)
    paket = _paket({1: (100.0, 0.4, SURE_DK), 2: (100.0, 0.4, 0)})
    s = ["SURE_US %d" % (SICRAMALAR[-1] + DONGU_US + 300_000), "ERISIM_NS 50", "GETTICK_NS 1000"]
    s += [f"ACS {k} 2500" for k in (0, 3, 4, 10, 13)]
    s += ["I2C 1 MLX90614 5A", "I2C 2 MLX90393 18"]
    s += [f"TICK_ATLA {t} {ATLA_MS}" for t in SICRAMALAR]
    s += [f"PAKET {t} {paket.hex()}" for t in [BAS_US] + [t + KA_US for t in SICRAMALAR]]
    return da.kos(exe, "\n".join(s) + "\n", dizin, "mt2_sure", sinir_sn=900)


def _bit(kosu, bobin: int, bas_us: int, son_us: int) -> set:
    """[bas, son) aralığında bobinin GÖRÜLEN etkinlik değerleri (aralık başındaki geçerli değer dahil)."""
    gecerli, gorulen = 0, set()
    for t, m in kosu["aktif"]:
        b = (m >> (bobin - 1)) & 1
        if t <= bas_us:
            gecerli = b
        elif t < son_us:
            gorulen.add(b)
    return gorulen | {gecerli}
