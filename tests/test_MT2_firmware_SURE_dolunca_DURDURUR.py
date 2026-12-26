# Author: mertaygn, cglrgrkn
"""MT2 (istem 67 · Y326) — kart yazılımı SÜRE AUTO-STOP: bobinin süresi (dakika) dolunca kart bobini KENDİSİ durdurur.

Mutasyon testinin bulduğu açık: ana döngünün süre denetimi (`/* Süre (Duration) Kontrolü */`) tümüyle silinse de (`if
(g_pwm_started)` → `if (0)`) bütün testler yeşildi — mevcut süre testi yalnız "süre dolmadan DURDURMAZ" yönünü ölçüyordu
(test_firmware_SURE_denetimi_BASLANGIC_YARISI); dakikalık süre koşum takımında dakikalarca TIM1 simülasyonu isterdi.

Ölçüm aracı: ana döngü koşum takımı (`tests/firmware_dongu_aparat.py`; GERÇEK main.c + HAL 1.8.5, sanal zaman) + SysTick İLERİ
SARMA (`TICK_ATLA <t_us> <ms>`, tests/firmware_host/dongu/dongu_kosum.c — yalnız ms sayacı ileri alınır; ISR / UART zamanı
değişmez). Senaryo: bobin 1 = 1 dk, bobin 2 = süresiz (0) başlatılır; her döngüde sayaç 1 sn ileri sarılır ve hemen ardından
AYNI paket (keep-alive) gelir → ölü-adam bekçisi (1,5 sn) TETİKLENMEZ; süre dolunca yalnız bobin 1 durur ve `STM_STOPPED` basılır.
Paket elle kurulur (yerleşim + CRC32 = main.c; `test_ref_ms_yerlesimi…` / simülatör aynı çözer).
⚠️ Yalnız Windows (VEH): başka platformda gerekçeli SKIP (ana döngü koşum takımının Linux portu YOK). ⚠️ TEZGÂH: kartta doğrulanır.
"""

from __future__ import annotations

import struct
import sys
import zlib

import pytest

pytestmark = pytest.mark.skipif(
    sys.platform != "win32",
    reason="ana döngü koşum takımı Windows VEH'e dayanır; Linux portu YOK (DUZELTME-D1G açık madde)",
)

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


def _tick_ms(t_us: int) -> int:
    """Sanal t anındaki HAL tick (ms) yaklaşığı: geçen sanal ms + o ana dek yapılan sıçramalar."""
    return t_us // 1000 + ATLA_MS * sum(1 for s in SICRAMALAR if s <= t_us)


@pytest.fixture(scope="module")
def kosu(tmp_path_factory):
    import firmware_dongu_aparat as da

    dizin = tmp_path_factory.mktemp("mt2_sure")
    exe = da.derle(dizin)
    paket = _paket({1: (100.0, 0.4, SURE_DK), 2: (100.0, 0.4, 0)})
    s = ["SURE_US %d" % (SICRAMALAR[-1] + DONGU_US + 300_000), "ERISIM_NS 50", "GETTICK_NS 1000"]
    s += [f"ACS {k} 2500" for k in (0, 3, 4, 10, 13)]
    s += ["I2C 1 MLX90614 5A", "I2C 2 MLX90393 18"]
    s += [f"TICK_ATLA {t} {ATLA_MS}" for t in SICRAMALAR]
    s += [f"PAKET {t} {paket.hex()}" for t in [BAS_US] + [t + KA_US for t in SICRAMALAR]]
    return da.kos(exe, "\n".join(s) + "\n", dizin, "mt2_sure", sinir_sn=900)


def _durdu_satirlari(kosu) -> list[int]:
    return [bas for bas, _bit, metin in kosu["satirlar"] if "STM_STOPPED: Sure(ler) doldu" in metin]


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
