# Author: mertaygn, cglrgrkn
"""MT2 (istem 67 · Y326) — kart yazılımı PAKET DOĞRULAYICISI birim sınaması (mutasyon testinin bulduğu açıklar).

`Coil_DecodeAndValidatePacket` kartın TEK sınır denetimidir (backend'e / arayüze duty sınırı EKLENMEZ — Ö.4-Y9, Y20): sonlu olmayan
(NaN / sonsuz) alan, faz / frekans / süre aralığı, kipine göre duty tavanı, başlık. Mutasyon koşusunda bu kolların mutantları
HAYATTA kaldı: ana döngü testleri yalnız backend'in GERÇEK kurucusunun ürettiği (zaten geçerli) paketleri gönderiyordu — NaN
denetimi silinince NaN duty kabul ediliyor ve sürülüyordu; `ref_ms_valid = 0` olunca yeni paket faz hizalamasını hiç tetiklemiyordu.

Ölçüm aracı: ISR koşum takımının `coz` sondası (`firmware/tests/host/isr_kosum.c` `#ifdef PEMF_HOST_COZ_SONDASI` — makroyu
YALNIZ bu dosya main.c metninin SONUNA ekler; ürün kodu DEĞİŞMEZ). GERÇEK main.c derlenir, doğrulayıcı doğrudan çağrılır, karar
(OK / NACK metni) ve çözülen alanlar okunur. Beklenen NACK metinleri BURADA yazılı (kaynaktan okunmaz).
Frekans tavanının ÜSTÜ (doğrulayıcıdan önce gelemez ama `Coil_EtkinDutyBinde` kendi kırpar) `etkin` sondasıyla ölçülür.
"""

from __future__ import annotations

import struct

import pytest

from pemf_testkit import firmware_host_aparat as fw

SONDA = (
    "\n/* MT2 sondası (test_MT2_firmware_PAKET_DOGRULAYICI_birim.py ekler) */\n"
    "#define PEMF_HOST_COZ_SONDASI 1\n#define PEMF_HOST_ETKIN_SONDASI 1\n"
)
N = 7
BICIM = f"<BB{N}f{N}f{N}f{N}IHBI"


@pytest.fixture(scope="module")
def exe(tmp_path_factory):
    return fw.derle(fw.MAIN_C.read_text(encoding="utf-8") + SONDA, tmp_path_factory.mktemp("mt2_coz"))


def _paket(degis: dict | None = None, baslik: tuple[int, int] = (0xAA, 0x55), ref_ms: int = 123, kip: int = 0) -> bytes:
    """Geçerli taban: her bobin 100 Hz · duty 0 · faz 0 · süre 0; bobin 1 duty 0,3 faz 90 süre 5. `degis` = {(alan, bobin): değer}."""
    alan = {"duty": [0.0] * N, "phase": [0.0] * N, "freq": [100.0] * N, "duration": [0] * N}
    alan["duty"][0], alan["phase"][0], alan["duration"][0] = 0.3, 90.0, 5
    for (ad, bobin), deger in (degis or {}).items():
        alan[ad][bobin - 1] = deger
    return struct.pack(BICIM, *baslik, *alan["duty"], *alan["phase"], *alan["freq"], *alan["duration"], ref_ms, kip, 0)


def _coz(exe, paket: bytes) -> list[str]:
    assert len(paket) == 121, len(paket)
    return fw.kos(exe, "coz", paket.hex())


def _milli(x: float) -> int:
    """main.c `Coil_FloatMilliForLog`: float32 çarpım (`value * 1000.0f`) sonra tamsayıya KESME."""
    return int(struct.unpack("<f", struct.pack("<f", x * 1000.0))[0])


def _nack(bobin: int, ek: str) -> str:
    return f"NACK RANGE coil={bobin} {ek}"


NAN, INF = float("nan"), float("inf")
#: (ad, paket kurucu argümanları, beklenen ilk satır)
RET = [
    ("baslik_ikinci_bayt", {"baslik": (0xAA, 0x54)}, "NACK RANGE header expected=AA55 got=AA54"),
    ("baslik_ilk_bayt", {"baslik": (0xAB, 0x55)}, "NACK RANGE header expected=AA55 got=AB55"),
    ("ref_ms_1000", {"ref_ms": 1000}, "NACK RANGE ref_ms value=1000 min=0 max=999"),
    ("duty_NaN_bobin3", {"degis": {("duty", 3): NAN}}, _nack(3, "field=duty value=nonfinite")),
    ("faz_sonsuz_bobin2", {"degis": {("phase", 2): INF}}, _nack(2, "field=phase value=nonfinite")),
    ("frekans_NaN_bobin7", {"degis": {("freq", 7): NAN}}, _nack(7, "field=freq value=nonfinite")),
    ("duty_negatif", {"degis": {("duty", 1): -0.001}}, _nack(1, "field=duty value_milli=-1 min_milli=0")),
    (
        "faz_360_5",
        {"degis": {("phase", 4): 360.5}},
        _nack(4, "field=phase value_milli=360500 min_milli=0 max_milli=360000"),
    ),
    (
        "faz_eksi",
        {"degis": {("phase", 4): -0.5}},
        _nack(4, "field=phase value_milli=-500 min_milli=0 max_milli=360000"),
    ),
    (
        "frekans_0_5",
        {"degis": {("freq", 5): 0.5}},
        _nack(5, "field=freq value_milli=500 min_milli=1000 max_milli=25000000"),
    ),
    (
        "frekans_25001",
        {"degis": {("freq", 5): 25001.0}},
        _nack(5, "field=freq value_milli=25001000 min_milli=1000 max_milli=25000000"),
    ),
    ("sure_10000", {"degis": {("duration", 6): 10000}}, _nack(6, "field=duration value=10000 min=0 max=9999")),
    (
        "bipolar_duty_0_6",
        {"degis": {("duty", 1): 0.6}},
        _nack(1, "field=duty value_milli=600 max_milli=500 kip=bipolar"),
    ),
    (
        "unipolar_yetenek_6_duty_1_25",
        {"degis": {("duty", 6): 1.25}},
        _nack(6, "field=duty value_milli=1250 max_milli=1000 kip=unipolar"),
    ),
    (
        "unipolar_istek_1_duty_1_25",
        {"degis": {("duty", 1): 1.25}, "kip": 0x01},
        _nack(1, "field=duty value_milli=1250 max_milli=1000 kip=unipolar"),
    ),
]


@pytest.mark.parametrize("ad,arg,beklenen", RET, ids=[r[0] for r in RET])
def test_KRITIK_MT2_dogrulayici_GECERSIZ_paketi_NACKler(exe, ad, arg, beklenen):
    satirlar = _coz(exe, _paket(**arg))
    assert satirlar and satirlar[0] == beklenen, f"{ad}: {satirlar[:2]}"
    assert not any(s.startswith(("OK", "C ")) for s in satirlar), f"{ad}: reddedilen paket ÇÖZÜLDÜ: {satirlar}"


#: (ad, paket kurucu argümanları) — sınıra EŞİT değerler KABUL edilir
KABUL = [
    ("temel", {}),
    ("ref_ms_999", {"ref_ms": 999}),
    ("ref_ms_0", {"ref_ms": 0}),
    ("faz_360", {"degis": {("phase", 4): 360.0}}),
    ("frekans_1", {"degis": {("freq", 5): 1.0}}),
    ("frekans_25000", {"degis": {("freq", 5): 25000.0}}),
    ("sure_9999", {"degis": {("duration", 6): 9999}}),
    ("bipolar_duty_0_5", {"degis": {("duty", 1): 0.5}}),
    ("unipolar_yetenek_7_duty_1", {"degis": {("duty", 7): 1.0}}),
    ("unipolar_istek_1_duty_0_8", {"degis": {("duty", 1): 0.8}, "kip": 0x01}),
]


@pytest.mark.parametrize("ad,arg", KABUL, ids=[k[0] for k in KABUL])
def test_KRITIK_MT2_dogrulayici_GECERLI_paketi_ALANLARIYLA_cozer(exe, ad, arg):
    paket = _paket(**arg)
    satirlar = _coz(exe, paket)
    assert satirlar[0] == f"OK 1 ref_ms_valid=1 ref_ms={arg.get('ref_ms', 123)}", f"{ad}: {satirlar[:2]}"
    alanlar = struct.unpack(BICIM, paket)
    duty, faz, frek, sure = (alanlar[2 + k * N : 2 + (k + 1) * N] for k in range(4))
    cozulen = [s.split() for s in satirlar if s.startswith("C ")]
    assert len(cozulen) == N, satirlar
    for b in range(N):
        beklenen = [str(b + 1), *(str(_milli(x)) for x in (duty[b], faz[b], frek[b])), str(sure[b])]
        assert cozulen[b][1:] == beklenen, f"{ad}: bobin {b + 1} çözülen {cozulen[b][1:]} ≠ paket {beklenen}"


def test_KRITIK_MT2_frekans_tavanin_USTU_etkin_duty_raporunda_TAVANLA_ayni(exe):
    """`Coil_EtkinDutyBinde` frekansı kendi kırpar (25 kHz): tavanın üstündeki istek tavandakiyle AYNI etkin duty'yi raporlar
    (kırpma silinirse 50 kHz'de periyot 1 tick'e düşer ve 0 raporlanır)."""
    sat = [s.split() for s in fw.kos(exe, "etkin", 25000.0, 0.5, 0, 50000.0, 0.5, 0) if s.startswith("E ")]
    assert len(sat) == 2 and int(sat[0][4]) == int(sat[1][4]) == 500, sat
