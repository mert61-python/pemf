# Author: mertaygn, cglrgrkn
"""MT2 (istem 67 · Y326) — ISR çıkış kesme (STOP) sonrası BOŞTA dal: pinler STOP tick'inde LOW'a çekilir, sonra her tick'te
yeniden YAZILMAZ (durum `g_prev_state = 2 / IDLE` ile izlenir). Mutasyon testinin bulduğu açık: IDLE dalının durum
karşılaştırması / kaydı bozulunca (`!= 2U` → `!= 3U`, `= 2U` → `= 1U / 3U`) ISR boştaki 7 bobinin pinlerine HER tick'te (50 kHz)
yeniden yazıyordu — ve `g_prev_state = 1U` ile yeniden başlatmada ilk A darbesi "zaten açık" sanılıp hiç sürülmüyordu; hiçbir
test yakalamıyordu.

Ölçüm aracı: ISR koşum takımı (`tools/testkit/src/pemf_testkit/firmware_host_aparat.py`, GERÇEK main.c; her BSRR yazımı tick'iyle kaydedilir) — `isr` kipi,
iki evre: bobinler 100 Hz %40 sürülür → t2'de duty 0 (STOP) → boşta bekler. Platformdan bağımsız (MSVC ya da gcc).
"""

from __future__ import annotations

import pytest

from pemf_testkit import firmware_host_aparat as fw

N_TICK = 3000
T2 = 1200  # STOP (duty 0) tick'i — 100 Hz'de 500 tick'lik periyot: iki tam periyot sürüldükten sonra
MASKE = 0x7F


@pytest.fixture(scope="module")
def kosu(tmp_path_factory):
    exe = fw.derle(fw.MAIN_C.read_text(encoding="utf-8"), tmp_path_factory.mktemp("mt2_bosta"))
    pinler, _uni = fw.harita(exe)
    olaylar = fw.bsrr_olaylari(fw.kos(exe, "isr", N_TICK, MASKE, 100, 0.4, 0, T2, 100, 0.0, 0))
    bobin_bitleri: dict[str, int] = {}
    for port_a, pin_a, port_b, pin_b in pinler.values():
        bobin_bitleri[port_a] = bobin_bitleri.get(port_a, 0) | pin_a  # harita pin MASKESİ basar (GPIO_PIN_x)
        bobin_bitleri[port_b] = bobin_bitleri.get(port_b, 0) | pin_b

    def bobine_mi(port: str, deger: int) -> bool:
        bit = bobin_bitleri.get(port, 0)
        return bool((deger & 0xFFFF) & bit or ((deger >> 16) & 0xFFFF) & bit)

    return [(t, p, d) for t, p, d, _nop in olaylar if bobine_mi(p, d)], pinler


def test_olcum_KOR_degil_surulurken_bobin_pinlerine_yazilir(kosu):
    olaylar, pinler = kosu
    assert len(pinler) == 7
    assert sum(1 for t, _p, _d in olaylar if t < T2) >= 7 * 4, "sürüş evresinde bobin pinlerine yazım yok — ölçüm kör"


def test_KRITIK_MT2_STOP_tickinde_her_bobin_LOW_a_cekilir(kosu):
    olaylar, pinler = kosu
    kesme = [(p, d) for t, p, d in olaylar if T2 <= t <= T2 + 1]
    for port_a, pin_a, port_b, pin_b in pinler.values():
        for port, pin in ((port_a, pin_a), (port_b, pin_b)):
            assert any(p == port and (d >> 16) & pin for p, d in kesme), (
                f"{port} 0x{pin:04X} STOP tick'inde LOW'a çekilmedi"
            )


def test_KRITIK_MT2_BOSTA_pinlere_her_tick_YENIDEN_yazilmaz(kosu):
    olaylar, _ = kosu
    sonra = [(t, p, hex(d)) for t, p, d in olaylar if t > T2 + 2]
    assert sonra == [], f"boştaki bobinlerin pinlerine {len(sonra)} kez yeniden yazıldı (ilk: {sonra[:3]})"
