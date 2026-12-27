# Author: mertaygn, cglrgrkn
"""MT2 (istem 67 · Y326) — kart yazılımı paket doğrulayıcısı `ref_ms` ARALIĞINI NACK'ler (mutasyon testinin bulduğu açık).

`Coil_DecodeAndValidatePacket` faz hizalama referansını (`ref_ms`, GUI `time.monotonic() % 1000`) `REF_MS_MAX` (999) ile sınırlar;
sınır dışı paket NACK'lenir ve PWM durumuna DOKUNMAZ. Mutasyon koşusunda bu kolun üç mutantı HAYATTA kaldı (hiçbir test sınır
dışı `ref_ms` göndermiyordu): denetim silinince (`if (0)`) sınır dışı paket uygulanıyor; `>` → `>=` olunca sınıra EŞİT (999)
geçerli paket reddediliyor; NACK'ten sonra `return 1U` olunca paket hem NACK'leniyor hem SÜRÜLÜYOR.

Ölçüm aracı: ana döngü koşum takımı (`tools/testkit/src/pemf_testkit/firmware_dongu_aparat.py`; GERÇEK main.c + HAL 1.8.5, sanal zaman) — paket backend'in
GERÇEK kurucusundan (`HardwareController`), yalnız `ref_ms` alanı değiştirilip CRC32 yeniden hesaplanır (zlib = main.c
`calculate_crc32`). Beklenen NACK metni BURADA yazılı (kaynaktan okunmaz). Simülatör aynı paketi reddeder / kabul eder.
⚠️ Yalnız Windows (VEH): başka platformda gerekçeli SKIP (ana döngü koşum takımının Linux portu YOK).
"""

from __future__ import annotations

import struct
import sys
import zlib

import pytest

from pemf_testkit.ortak.firmware_DUTY_TAVANI_NACK_D1101 import (
    _ack_yuzdeleri,
    _durdurma_paketi,
    _hc_paketi,
    _maske_araligi,
    _yanit,
)

pytestmark = pytest.mark.skipif(
    sys.platform != "win32",
    reason="ana döngü koşum takımı Windows VEH'e dayanır; Linux portu YOK (DUZELTME-D1G açık madde)",
)

BAS_US = 2_500_000
VAKA_US = 300_000
PAKET_US = 150_000
REF_MS_KONUM = 2 + 4 * 7 * 4  # header(2) + duty / phase / freq / duration (7'şer × 4 bayt)

#: (ad, ref_ms, beklenen) — beklenen: ("NACK", "<firmware metni>") | ("OK", {bobin: ACK D yüzdesi})
VAKALAR = [
    ("ref_ms_1000_SINIR_USTU", 1000, ("NACK", "RANGE ref_ms value=1000 min=0 max=999")),
    ("ref_ms_999_SINIRA_ESIT", 999, ("OK", {1: 30})),
    ("ref_ms_65535_EN_UST", 65535, ("NACK", "RANGE ref_ms value=65535 min=0 max=999")),
    ("ref_ms_0_EN_ALT", 0, ("OK", {1: 30})),
]


def _ref_ms_ile(paket: bytes, ref_ms: int) -> bytes:
    """Paketin `ref_ms` alanını değiştir, CRC32'yi (son 4 bayt) yeniden hesapla."""
    assert len(paket) == 121, len(paket)
    govde = paket[:REF_MS_KONUM] + struct.pack("<H", ref_ms) + paket[REF_MS_KONUM + 2 : -4]
    return govde + struct.pack("<I", zlib.crc32(govde) & 0xFFFFFFFF)


@pytest.fixture(scope="module")
def kosu(tmp_path_factory):
    from pemf_testkit import firmware_dongu_aparat as da

    dizin = tmp_path_factory.mktemp("mt2_ref_ms")
    exe = da.derle(dizin)
    dur = _durdurma_paketi()
    taban = _hc_paketi([(1, 100.0, 30.0)], 0x00)
    akis, plan = [], []
    for k, (ad, ref_ms, beklenen) in enumerate(VAKALAR):
        t0 = BAS_US + k * VAKA_US
        paket = _ref_ms_ile(taban, ref_ms)
        akis += [(t0, dur), (t0 + PAKET_US, paket)]
        plan.append(
            {"ad": ad, "t": t0 + PAKET_US, "son": t0 + VAKA_US, "paket": paket, "beklenen": beklenen, "vaka": [1]}
        )
    s = ["SURE_US %d" % (BAS_US + len(VAKALAR) * VAKA_US), "ERISIM_NS 50", "GETTICK_NS 1000"]
    s += [f"ACS {k} 2500" for k in (0, 3, 4, 10, 13)]
    s += ["I2C 1 MLX90614 5A", "I2C 2 MLX90393 18"]
    s += [f"PAKET {t} {p.hex()}" for t, p in akis]
    k = da.kos(exe, "\n".join(s) + "\n", dizin, "mt2_ref_ms", sinir_sn=900)
    k["plan"] = plan
    return k


def test_ref_ms_yerlesimi_paket_bicimiyle_AYNI():
    """Konum kurgusu kör değil: değiştirilen paket simülatörün (main.c ile identik yerleşim) çözdüğü `ref_ms`'i taşır."""
    import tools.dev.stm32_simulator as sim

    paket = _ref_ms_ile(_hc_paketi([(1, 100.0, 30.0)], 0x00), 777)
    sonuc, sebep = sim.decode_packet(paket)
    assert sebep is None and sonuc[4] == 777, (sonuc, sebep)


@pytest.mark.parametrize("ad", [v[0] for v in VAKALAR])
def test_KRITIK_MT2_ref_ms_SINIR_DISI_NACK_sinirdaki_KABUL(kosu, ad):
    v = next(x for x in kosu["plan"] if x["ad"] == ad)
    yanit = _yanit(kosu, v)
    tur, deger = v["beklenen"]
    if tur == "NACK":
        assert "STM_NACK" in yanit, f"{ad}: sınır dışı ref_ms KABUL edildi: {yanit!r}"
        assert yanit.split("STM_NACK: ", 1)[1].strip() == deger, f"{ad}: NACK metni sözleşmeden farklı: {yanit!r}"
    else:
        assert "STM_OK" in yanit, f"{ad}: aralık içi ref_ms reddedildi (faz hizalaması kırılır): {yanit!r}"
        assert _ack_yuzdeleri(yanit)[0] == deger[1], yanit


@pytest.mark.parametrize("ad", [v[0] for v in VAKALAR])
def test_KRITIK_MT2_ref_ms_reddedilen_paket_bobini_HIC_surmez(kosu, ad):
    v = next(x for x in kosu["plan"] if x["ad"] == ad)
    surulen = any(m & 1 for m in _maske_araligi(kosu, v["t"], v["son"]))
    assert surulen == (v["beklenen"][0] == "OK"), (
        f"{ad}: {'reddedilen paket bobini SÜRDÜ' if surulen else 'kabul edilen paket bobini sürmedi'}"
    )


@pytest.mark.parametrize("ad", [v[0] for v in VAKALAR])
def test_simulator_ayni_ref_ms_paketini_FIRMWARE_gibi_karar_verir(kosu, ad):
    import tools.dev.stm32_simulator as sim

    v = next(x for x in kosu["plan"] if x["ad"] == ad)
    sonuc, sebep = sim.decode_packet(v["paket"])
    assert (sonuc is None) == (v["beklenen"][0] == "NACK"), f"{ad}: simülatör {sebep!r} — firmware {v['beklenen']}"
