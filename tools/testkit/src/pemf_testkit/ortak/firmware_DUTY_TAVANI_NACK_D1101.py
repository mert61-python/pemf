# -*- coding: utf-8 -*-
"""`test_firmware_DUTY_TAVANI_NACK_D1101` ile başka testlerin paylaştığı parça (C7: test → test import'u yerine).

Kapı: test_C7_testkit_kok_ve_yalitim.py
"""

from __future__ import annotations

import pytest

BAS_US = 2_500_000
VAKA_US = 300_000
ON_US = 100_000  # vaka başından ön pakete
PAKET_US = 150_000  # vaka başından vaka paketine
YANIT_US = 120_000  # vaka paketinden sonra yanıt penceresi


def _red(bobin: int, istenen: int, tavan: int, kip: str) -> tuple:
    return ("NACK", f"RANGE coil={bobin} field=duty value_milli={istenen} max_milli={tavan} kip={kip}")


#: (ad, ön komutlar, vaka komutları, kip isteği, beklenen) — komut = (bobin, Hz, %duty).
#: beklenen: ("NACK", "<firmware metni>") | ("OK", {bobin: ACK D yüzdesi}). Beklenen metin BURADA yazılı (kaynaktan okunmaz).
VAKALAR = [
    ("bipolar_80", [], [(1, 100.0, 80.0)], 0x00, _red(1, 800, 500, "bipolar")),
    ("bipolar_son_bobin_80", [], [(5, 100.0, 80.0)], 0x00, _red(5, 800, 500, "bipolar")),
    ("bipolar_50_TAVANA_ESIT", [], [(1, 100.0, 50.0)], 0x00, ("OK", {1: 50})),
    ("bipolar_50_1_ORAN_olcutu", [], [(1, 100.0, 50.1)], 0x00, _red(1, 501, 500, "bipolar")),
    ("bipolar_25kHz_99_TICK_deligi", [], [(1, 25000.0, 99.0)], 0x00, _red(1, 990, 500, "bipolar")),
    ("bipolar_25kHz_50", [], [(1, 25000.0, 50.0)], 0x00, ("OK", {1: 50})),
    ("unipolar_yetenek_6_80", [], [(6, 100.0, 80.0)], 0x00, ("OK", {6: 80})),
    ("unipolar_yetenek_7_100", [], [(7, 100.0, 100.0)], 0x00, ("OK", {7: 100})),
    ("unipolar_yetenek_6_120", [], [(6, 100.0, 120.0)], 0x00, _red(6, 1200, 1000, "unipolar")),
    ("unipolar_ISTEK_1_80", [], [(1, 100.0, 80.0)], 0x01, ("OK", {1: 80})),
    (
        "calisan_bobin_2_ve_1_80",
        [(2, 100.0, 30.0)],
        [(2, 100.0, 30.0), (1, 100.0, 80.0)],
        0x00,
        _red(1, 800, 500, "bipolar"),
    ),
]


def _hc_paketi(komutlar, kip: int) -> bytes:
    from pemf_backend.device import live_state as ls

    from pemf_testkit.kayitci_donanim import gercek_hc

    ls.stm_komut_kabulu_bildir()  # HC başlatma kapısı süreç-geneli red kararına (önceki testlerden) takılmasın
    with gercek_hc() as hc:
        hc.surus_kipi_ayarla(kip)
        for bobin, hz, duty in komutlar:
            assert hc.update_coil(bobin, hz, duty, 0.0, 5, start=True) is True, f"aparat: HC {bobin}'i kabul etmedi"
        return hc.core._hw_send_queue.paketler[-1]


def _durdurma_paketi() -> bytes:
    from pemf_testkit.kayitci_donanim import gercek_hc

    with gercek_hc() as hc:
        hc.stop_all_coils()
        return hc.core._hw_send_queue.paketler[-1]


@pytest.fixture(scope="module")
def kosu(tmp_path_factory):
    from pemf_testkit import firmware_dongu_aparat as da

    dizin = tmp_path_factory.mktemp("d1101")
    exe = da.derle(dizin)
    dur = _durdurma_paketi()
    akis, plan = [], []
    for k, (ad, on, vaka, kip, beklenen) in enumerate(VAKALAR):
        t0 = BAS_US + k * VAKA_US
        akis.append((t0, dur))
        if on:
            akis.append((t0 + ON_US, _hc_paketi(on, 0x00)))
        paket = _hc_paketi(vaka, kip)
        akis.append((t0 + PAKET_US, paket))
        plan.append(
            {
                "ad": ad,
                "t": t0 + PAKET_US,
                "son": t0 + VAKA_US,
                "paket": paket,
                "beklenen": beklenen,
                "on": [b for b, *_ in on],
                "vaka": [b for b, *_ in vaka],
            }
        )
    s = ["SURE_US %d" % (BAS_US + len(VAKALAR) * VAKA_US), "ERISIM_NS 50", "GETTICK_NS 1000"]
    s += [f"ACS {k} 2500" for k in (0, 3, 4, 10, 13)]
    s += ["I2C 1 MLX90614 5A", "I2C 2 MLX90393 18"]
    s += [f"PAKET {t} {p.hex()}" for t, p in akis]
    k = da.kos(exe, "\n".join(s) + "\n", dizin, "d1101", sinir_sn=1500)
    k["plan"] = plan
    return k


def _yanit(kosu, v) -> str:
    """Vaka paketinden sonraki ilk STM_OK / STM_NACK satırı ("" = yanıt yok)."""
    for bas, _bit, metin in kosu["satirlar"]:
        if v["t"] < bas <= v["t"] + YANIT_US and ("STM_OK" in metin or "STM_NACK" in metin):
            return metin
    return ""


def _maske_araligi(kosu, bas_us: int, son_us: int) -> set:
    """[bas, son) aralığında GÖRÜLEN etkin maskeler (aralık başındaki geçerli değer dahil)."""
    gecerli, gorulen = 0, set()
    for t, m in kosu["aktif"]:
        if t <= bas_us:
            gecerli = m
        elif t < son_us:
            gorulen.add(m)
    return gorulen | {gecerli}


def _ack_yuzdeleri(metin: str) -> list[int]:
    d = metin.split("D=", 1)[1].split()[0]
    return [int(x) for x in d.split(",")]
