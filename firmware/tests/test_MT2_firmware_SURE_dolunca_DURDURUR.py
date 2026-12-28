# Author: mertaygn, cglrgrkn
"""MT2 (istem 67 · Y326) — kart yazılımı SÜRE AUTO-STOP: bobinin süresi (dakika) dolunca kart bobini KENDİSİ durdurur.

Mutasyon testinin bulduğu açık: ana döngünün süre denetimi (`/* Süre (Duration) Kontrolü */`) tümüyle silinse de (`if
(g_pwm_started)` → `if (0)`) bütün testler yeşildi — mevcut süre testi yalnız "süre dolmadan DURDURMAZ" yönünü ölçüyordu
(test_firmware_SURE_denetimi_BASLANGIC_YARISI); dakikalık süre koşum takımında dakikalarca TIM1 simülasyonu isterdi.

Ölçüm aracı: ana döngü koşum takımı (`tools/testkit/src/pemf_testkit/firmware_dongu_aparat.py`; GERÇEK main.c + HAL 1.8.5, sanal zaman) + SysTick İLERİ
SARMA (`TICK_ATLA <t_us> <ms>`, firmware/tests/host/dongu/dongu_kosum.c — yalnız ms sayacı ileri alınır; ISR / UART zamanı
değişmez). Senaryo: bobin 1 = 1 dk, bobin 2 = süresiz (0) başlatılır; her döngüde sayaç 1 sn ileri sarılır ve hemen ardından
AYNI paket (keep-alive) gelir → ölü-adam bekçisi (1,5 sn) TETİKLENMEZ; süre dolunca yalnız bobin 1 durur ve `STM_STOPPED` basılır.
Paket elle kurulur (yerleşim + CRC32 = main.c; `test_ref_ms_yerlesimi…` / simülatör aynı çözer).
⚠️ Yalnız Windows (VEH): başka platformda gerekçeli SKIP (ana döngü koşum takımının Linux portu YOK). ⚠️ TEZGÂH: kartta doğrulanır.
"""

from __future__ import annotations

import sys

import pytest

from pemf_testkit.ortak.MT2_firmware_SURE_dolunca_DURDURUR import (
    ATLA_MS,
    BAS_US,
    DONGU_US,
    KA_US,
    SICRAMALAR,
    SURE_DK,
    _bit,
    _paket,
    kosu,
)

pytestmark = pytest.mark.skipif(
    sys.platform != "win32",
    reason="ana döngü koşum takımı Windows VEH'e dayanır; Linux portu YOK (DUZELTME-D1G açık madde)",
)


def _tick_ms(t_us: int) -> int:
    """Sanal t anındaki HAL tick (ms) yaklaşığı: geçen sanal ms + o ana dek yapılan sıçramalar."""
    return t_us // 1000 + ATLA_MS * sum(1 for s in SICRAMALAR if s <= t_us)


def _durdu_satirlari(kosu) -> list[int]:
    return [bas for bas, _bit, metin in kosu["satirlar"] if "STM_STOPPED: Sure(ler) doldu" in metin]


def test_paket_KURGUSU_simulatorle_ayni():
    import tools.dev.stm32_simulator as sim

    sonuc, sebep = sim.decode_packet(_paket({1: (100.0, 0.4, SURE_DK), 2: (100.0, 0.4, 0)}))
    assert sebep is None and sonuc[3][:2] == [SURE_DK, 0] and sonuc[0][0] == pytest.approx(0.4), (sonuc, sebep)


def test_KRITIK_MT2_SURE_dolunca_kart_bobini_DURDURUR_ve_ZAMANINDA(kosu):
    durdu = _durdu_satirlari(kosu)
    assert len(durdu) == 1, (
        f"süre dolunca tam BİR 'STM_STOPPED: Sure(ler) doldu' beklenirdi: {durdu} (auto-stop ÇALIŞMIYOR?)"
    )
    gecen = _tick_ms(durdu[0]) - _tick_ms(BAS_US)
    assert SURE_DK * 60_000 <= gecen <= SURE_DK * 60_000 + ATLA_MS + DONGU_US // 1000 + 400, (
        f"süre {SURE_DK} dk iken {gecen} ms'de durdu (erken ya da geç)"
    )


def test_KRITIK_MT2_sure_dolunca_bobin_1_GERCEKTEN_kesilir(kosu):
    t = _durdu_satirlari(kosu)[0]
    assert 0 in _bit(kosu, 1, t - 5_000, t + KA_US), "STM_STOPPED basıldı ama bobin 1 KESİLMEDİ (duty sıfırlanmadı)"


def test_KRITIK_MT2_sure_dolmadan_bobin_1_KESINTISIZ(kosu):
    t = _durdu_satirlari(kosu)[0]
    assert _bit(kosu, 1, BAS_US + 30_000, t - 5_000) == {1}, "bobin 1 süre dolmadan kesildi"


def test_KRITIK_MT2_SURESIZ_bobin_2_HIC_durmaz_ve_OLU_ADAM_tetiklenmez(kosu):
    son = SICRAMALAR[-1] + DONGU_US
    assert _bit(kosu, 2, BAS_US + 30_000, son) == {1}, (
        "süresiz (0 dk) bobin 2 durdu — süre denetimi süresizi de kesiyor"
    )
    wdt = [m for _b, _bit, m in kosu["satirlar"] if "Watchdog Timeout" in m]
    assert wdt == [], f"ölü-adam tetiklendi (senaryo bekçiyi beslemiyor — ölçüm geçersiz): {wdt[:2]}"
