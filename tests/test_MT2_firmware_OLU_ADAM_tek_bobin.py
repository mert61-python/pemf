# Author: mertaygn, cglrgrkn
"""MT2 (istem 67 · Y326) — kart yazılımı ÖLÜ-ADAM bekçisi (1500 ms) YALNIZ bobin 1 ya da YALNIZ bobin 7 etkinken de tetiklenir.

Mutasyon testinin bulduğu açık: bekçinin "en az bir bobin etkin mi" döngüsü bobin 1'i atlayınca (`for (i = 1U; …)`) bütün testler
yeşildi — mevcut bekçi testleri hep birden çok bobini birlikte sürüyordu (bobin 2-5 etkinliği bobin 1'in atlanmasını örtüyordu).
Yalnız bobin 1 sürülürken bağlantı koparsa bobin 1500 ms'de durmalı; yoksa backend susunca bobin süresiz açık kalır.

Ölçüm aracı: ana döngü koşum takımı (`tools/testkit/src/pemf_testkit/firmware_dongu_aparat.py`; GERÇEK main.c + HAL 1.8.5, sanal zaman). Paket elle kurulur
(yerleşim + CRC32 = main.c). Senaryo: yalnız bobin 1 başlatılır → sessizlik → bekçi; sonra yalnız bobin 7 → sessizlik → bekçi;
bobin yokken sessizlik → bekçi TETİKLENMEZ. ⚠️ Yalnız Windows (VEH): başka platformda gerekçeli SKIP.
"""

from __future__ import annotations

import sys

import pytest

from pemf_testkit.ortak.MT2_firmware_SURE_dolunca_DURDURUR import _bit, _paket

pytestmark = pytest.mark.skipif(
    sys.platform != "win32",
    reason="ana döngü koşum takımı Windows VEH'e dayanır; Linux portu YOK (DUZELTME-D1G açık madde)",
)

B1_US = 2_500_000  # yalnız bobin 1
B7_US = 5_000_000  # yalnız bobin 7
SON_US = 8_500_000  # bobin yokken 1,9 sn+ sessizlik
BEKCI_MS = 1500


@pytest.fixture(scope="module")
def kosu(tmp_path_factory):
    from pemf_testkit import firmware_dongu_aparat as da

    dizin = tmp_path_factory.mktemp("mt2_olu_adam")
    exe = da.derle(dizin)
    s = ["SURE_US %d" % SON_US, "ERISIM_NS 50", "GETTICK_NS 1000"]
    s += [f"ACS {k} 2500" for k in (0, 3, 4, 10, 13)]
    s += ["I2C 1 MLX90614 5A", "I2C 2 MLX90393 18"]
    # ref_ms SIFIR DEĞİL (backend `time.monotonic() % 1000` gönderir): bekçi döngüsü dizi sonrasını okursa (`i <= NUM_COILS`)
    # g_active.ref_ms baytları pozitif "duty" gibi görünür ve bobin yokken de bekçi tetiklenir.
    s += [
        f"PAKET {B1_US} {_paket({1: (100.0, 0.4, 5)}, 777).hex()}",
        f"PAKET {B7_US} {_paket({7: (100.0, 0.4, 5)}, 777).hex()}",
    ]
    return da.kos(exe, "\n".join(s) + "\n", dizin, "mt2_olu_adam", sinir_sn=900)


def _bekci(kosu) -> list[int]:
    return [bas for bas, _bit_, metin in kosu["satirlar"] if "Watchdog Timeout" in metin]


@pytest.mark.parametrize("bobin,bas_us", [(1, B1_US), (7, B7_US)])
def test_KRITIK_MT2_TEK_bobin_etkinken_sessizlikte_BEKCI_tetiklenir(kosu, bobin, bas_us):
    sonraki = [t for t in _bekci(kosu) if bas_us < t < bas_us + 2_000_000]
    assert len(sonraki) == 1, (
        f"yalnız bobin {bobin} etkinken bağlantı sustu — ölü-adam bekçisi tetiklenmedi: {_bekci(kosu)}"
    )
    gecen_ms = (sonraki[0] - bas_us) / 1000
    assert BEKCI_MS <= gecen_ms <= BEKCI_MS + 120, f"bekçi {gecen_ms:.0f} ms'de (beklenen ~{BEKCI_MS} ms)"
    assert _bit(kosu, bobin, sonraki[0] + 5_000, bas_us + 2_400_000) == {0}, f"bekçi sonrası bobin {bobin} KESİLMEDİ"
    assert _bit(kosu, bobin, bas_us + 30_000, bas_us + 1_400_000) == {1}, (
        f"bobin {bobin} bekçiden önce sürülmedi (ölçüm kör)"
    )


def test_KRITIK_MT2_bobin_YOKKEN_sessizlik_bekciyi_TETIKLEMEZ(kosu):
    assert len(_bekci(kosu)) == 2, f"yalnız iki bekçi olayı beklenirdi (bobin 1, bobin 7): {_bekci(kosu)}"
