# Author: mertaygn, cglrgrkn
"""T-b (Y195) — sahte yakıcıların ortak `-l st-link` yanıtı: yakma akışı artık ST-Link'i SERİ NUMARASIYLA seçer (`stm_yakma.stlink_sec`),
yani her yakıcı sahtesi (EN ALT kat, `stm_yakma._kos`) prob listesini de GERÇEK biçimde vermeli. Biçim tezgâh çıktısındaki satır:
`ST-LINK SN  : <SN>` (`DENETIM/t2/kanit/C1_rst_once.txt`)."""

from __future__ import annotations

TEK_SN = "066DFF565251887067064422"


def liste(*sn_ler: str) -> str:
    """`STM32_Programmer_CLI -l st-link` çıktısı (prob başına bir blok)."""
    govde = "".join(
        f"ST-Link Probe {i} :\n   ST-LINK SN  : {sn}\n   ST-LINK FW  : V2J46M31\n   Board Name  : NUCLEO-F429ZI\n"
        for i, sn in enumerate(sn_ler or (TEK_SN,))
    )
    return (
        "-------- Connected ST-LINK Probes List --------\n\n"
        + govde
        + "-----------------------------------------------\n"
    )


def probe(*sn_ler: str) -> str:
    """OF1c: `st-info --probe` çıktısı (stlink 1.9.0 `src/st-info/info.c` `stlink_probe` / `stlink_print_info` biçimi; birden çok probta
    her bloğun önünde `<n>.` satırı). Varsayılan tek prob `TEK_SN`; prob yoksa çağıran `"Found 0 stlink programmers"` verir."""
    sn_ler = sn_ler or (TEK_SN,)
    govde = "".join(
        (f"{i + 1}.\n" if len(sn_ler) > 1 else "")
        + f"  version:    V2J46S31\n  serial:     {sn}\n  flash:      2097152 (pagesize: 16384)\n  sram:       262144\n"
        "  chipid:     0x419\n  dev-type:   STM32F42x_F43x\n  voltage:    3256 mV\n"
        for i, sn in enumerate(sn_ler)
    )
    return f"Found {len(sn_ler)} stlink programmers\n" + govde


def listeli(kos, *sn_ler: str):
    """Bir `_kos` sahtesini sarar: `-l st-link` (CubeProgrammer) / `st-info --probe` (OF1c st-flash) → prob listesi (varsayılan tek prob
    `TEK_SN`); diğer komutlar sahteye gider."""

    def _kos(cli, argumanlar, timeout=300.0):
        if list(argumanlar)[:1] == ["-l"]:
            return 0, liste(*sn_ler)
        if list(argumanlar) == ["--probe"]:
            return 0, probe(*sn_ler)
        return kos(cli, argumanlar, timeout)

    return _kos
