# -*- coding: utf-8 -*-
"""DY-1 (R243 D:G2a) — `device/liveness_guard` karar tablosu, ölçü özeti, firmware ölü-adam eşliği ve HWSender kancalarının hata kolları.
Tümleşik kol: backend/server/tests/test_DY1_liveness_gap_late_RUN_no_coil_restart.py. Saat sahte (`_saat`)."""

from __future__ import annotations

import logging
import struct
import types

import pytest

STOP_BAG = object()


@pytest.fixture
def cb(monkeypatch):
    from pemf_backend.device import liveness_guard as m

    saat = {"t": 100.0}
    monkeypatch.setattr(m, "_saat", lambda: saat["t"])
    m.saat = saat
    return m


def _paket(*duty):
    from pemf_backend.device.stm32_transport import STM_PAKET_BOBIN_SAYISI

    d = list(duty) + [0.0] * (STM_PAKET_BOBIN_SAYISI - len(duty))
    return struct.pack("<BB", 0xAA, 0x55) + struct.pack(f"<{STM_PAKET_BOBIN_SAYISI}f", *d) + b"\x00" * 40


def test_run_paketi_mi_yalniz_bicimli_ve_duty_sifirdan_buyuk(cb):
    from pemf_backend.device.stm32_transport import build_stm32_zero_duty_packet

    assert cb.run_paketi_mi(_paket(30.0)) is True
    assert cb.run_paketi_mi(_paket(0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 5.0)) is True
    assert cb.run_paketi_mi(build_stm32_zero_duty_packet()) is False
    assert cb.run_paketi_mi(b"PING\n") is False
    assert cb.run_paketi_mi("metin") is False
    bozuk = bytearray(_paket(30.0))
    bozuk[1] = 0x56
    assert cb.run_paketi_mi(bytes(bozuk)) is False
    bozuk[0], bozuk[1] = 0xAB, 0x55
    assert cb.run_paketi_mi(bytes(bozuk)) is False
    assert cb.run_paketi_mi(_paket(30.0)[:20]) is False


def test_esik_firmware_olu_adamindan_KISA_keep_alive_ikilisinden_UZUN():
    from pemf_backend.device import liveness_guard as m
    from pemf_backend.device.hardware_controller import HardwareController as HC

    assert m.ESIK_S < HC._FIRMWARE_DEADMAN_MS / 1000.0, "eşik ölü-adamdan uzun → kart durduktan SONRA da yazardı"
    assert m.ESIK_S > 2 * HC.KEEP_ALIVE_INTERVAL_S, "eşik olağan keep-alive boşluğuna çok yakın → yanlış kesik"
    assert m.UYARI_S < m.ESIK_S


def test_KRITIK_P5_gec_biten_RUN_yazimi_kesik_kurar_STOP_yazimi_KURMAZ(cb):
    """2.4.5 P-5: karar "yaz" dedi, yazım donma / uyku yüzünden kart kestikten SONRA bitti → kesik; kuyrukta bekleyen bayat paketler de
    (GY-2) yazılmaz, arkadan gelen eski STOP kesiği kaldırmaz. Geç biten STOP bobini açmaz → kesik kurmaz (seans bugünkü yolla biter)."""
    b, c = cb.CanlilikBekcisi(), object()
    b.yazildi(True, 1, c)
    assert b.karar(True, 2, c, lambda: 5) == cb.YAZ
    cb.saat["t"] += 60.0
    b.yazildi(True, 2, c, lambda: 5)
    assert b.kesik and b.kesik_sira == 5 and b.son_bosluk_s == pytest.approx(60.0)
    assert b.surus_bitti_mono == pytest.approx(101.5), "kart 1,5 sn'de kesti; sürüş o anda bitti"
    b.yazildi(False, 4, c)
    assert b.kesik and b.karar(True, 5, c) == cb.ATLA, "tetikten önce kuyruğa girmiş paket yazılacaktı"
    b.yazildi(False, 6, c)
    assert not b.kesik

    b = cb.CanlilikBekcisi()
    b.yazildi(True, 1, c)
    cb.saat["t"] += 60.0
    b.yazildi(False, 2, c)
    assert not b.kesik and b.surus_bitti_mono is None


def test_KRITIK_INC_D18_esik_SAHIP_KARARI_1_4_sn_yukteki_olagan_aralik_KESMEZ(cb):
    """INC-D-18 (Y597 SAHİP KARARI 22-12 20:3x): yükte 1,31 sn olağan paket aralığı ölçüldü → 1,2 sn eşik gereksiz ACİL DURDUR
    verirdi; eşik 1,4 sn. Kartın 1,5 sn ölü-adamına ≥ 100 ms pay KALIR (ölü-adam / ACİL DURDUR DEĞİŞMEZ)."""
    assert cb.ESIK_S == pytest.approx(1.4), "DY-1 bekçi eşiği sahip kararı 1,4 sn değil"
    assert cb.OLU_ADAM_S == pytest.approx(1.5), "ölü-adam süresi DEĞİŞMEZ"
    assert cb.OLU_ADAM_S - cb.ESIK_S >= 0.1 - 1e-9, "eşik ile kartın kesmesi arasında 100 ms pay kalmadı"
    b = cb.CanlilikBekcisi()
    c = object()
    b.yazildi(True, 1, c)
    cb.saat["t"] += 1.31  # DY2 yük ölçüsündeki olağan en uzun aralık
    assert b.karar(True, 2, c) == cb.YAZ, "yükteki olağan 1,31 sn aralık kesildi (gereksiz ACİL DURDUR)"
    b.yazildi(True, 2, c)
    cb.saat["t"] += 1.39
    assert b.karar(True, 3, c) == cb.YAZ
    b.yazildi(True, 3, c)
    cb.saat["t"] += 1.41
    assert b.karar(True, 4, c) == cb.KES, "eşiğin üstündeki boşlukta gecikmiş RUN yine yazılıyor"


def test_karar_tablosu_esik_siniri_ve_baglanti(cb):
    b = cb.CanlilikBekcisi()
    c1, c2 = object(), object()
    assert b.karar(True, 1, c1) == cb.YAZ  # ilk yazım: geçmiş yok
    b.yazildi(True, 1, c1)
    cb.saat["t"] += cb.ESIK_S - 0.01
    assert b.karar(True, 2, c1) == cb.YAZ  # eşiğin ALTINDA
    cb.saat["t"] += 0.0
    assert b.karar(False, 2, c1) == cb.YAZ  # STOP her zaman yazılır
    assert b.karar(True, 2, c2) == cb.YAZ  # bağlantı değişti → boşluk sayılmaz
    cb.saat["t"] += 0.02  # eşik + 0,01 sn
    assert b.karar(True, 3, c2) == cb.YAZ  # eşiğin ÜSTÜNDE ama bağlantı değişti (yeniden bağlanma) → boşluk sayılmaz
    assert b.karar(True, 3, c1) == cb.KES
    assert b.kesik and abs(b.son_bosluk_s - (cb.ESIK_S + 0.01)) < 1e-6
    assert b.karar(True, 4, c1) == cb.ATLA
    # Bağlantı KİMLİĞİ tek başına kesiği kaldırmaz: D1.55 canlandırması yeni bağlantı açar ama HC bobini hâlâ "çalışıyor" sanır →
    # kuyruktaki bayat RUN yazılırdı. Kesik HC "durdu"ya çekilince kalkar: kopuş (`on_disconnect`) / Sıfırla / yeni START
    # (INC-D-26 — tümleşik kolu `test_KRITIK_INCD26_yeniden_baglanmada_kesik_KALKAR…`).
    assert b.karar(True, 4, c2) == cb.ATLA


def test_KRITIK_INCD26_kaldir_kesigi_kaldirir_BAYAT_sira_yazilmaz_yeni_niyet_YAZ(cb):
    """INC-D-26 (YÜKSEK, Y599): kesik eskiden YALNIZ porta yazılan sonraki STOP'la kalkıyordu → STOP yazılamayınca (uyku sonrası ölü USB)
    yeniden bağlanma / Sıfırla / yeni START sonrası HER RUN sessizce atlanıyor, kayıt "Tamamlandı" diyordu. `kaldir(bayat_sira)`: kesik
    kalkar; o ana dek ÜRETİLMİŞ (sıra ≤ bayat_sira) RUN yine YAZILMAZ (bayat niyet), yeni niyet aynı bağlantıda uzun boşluktan sonra
    bile YAZ (yeni sürüşün ilk paketi boşluk sayılmaz)."""
    b = cb.CanlilikBekcisi()
    c = object()
    b.yazildi(True, 5, c)
    cb.saat["t"] += 2.0
    assert b.karar(True, 6, c) == cb.KES
    assert b.karar(True, 7, c) == cb.ATLA
    assert b.karar(True, 8, c) == cb.ATLA
    assert b.atla_sayisi == 2
    assert b.kaldir(9) == 2, "kaldır atlanan RUN sayısını döndürmeli"
    assert not b.kesik and b.surus_bitti_mono is None and b.atla_sayisi == 0
    cb.saat["t"] += 10.0  # STOP hiç yazılamadı: son yazım RUN 5, 12 sn önce
    assert b.karar(True, 9, c) == cb.BAYAT, "kesik sürerken üretilmiş RUN kaldırmadan sonra yazıldı"
    assert b.karar(True, 10, c) == cb.YAZ, "kaldırmadan sonraki yeni niyet yazılmadı (sessiz atlanan seans)"
    b.yazildi(True, 10, c)
    assert b.kaldir(30) is None, "kesik yokken kaldır no-op (eşik de değişmez)"
    assert b.karar(True, 11, c) == cb.YAZ
    assert b.karar(False, 3, c) == cb.YAZ, "STOP bayat sırada da yazılır"


def test_INCD26_kaldir_esigi_kesik_sirasindan_KUCUK_verilse_de_tetik_sirasi_bayat(cb):
    b = cb.CanlilikBekcisi()
    c = object()
    b.yazildi(True, 5, c)
    cb.saat["t"] += 2.0
    assert b.karar(True, 8, c, kuyruk_azami=lambda: 9) == cb.KES
    assert b.kaldir(0) == 0
    assert b.karar(True, 9, c) == cb.BAYAT and b.karar(True, 10, c) == cb.YAZ


def test_INCD26_bekcisiz_cekirdekte_kaldir_NO_OP():
    import pemf_backend.headless_core as hcm

    o = types.SimpleNamespace(_canlilik_bekcisi=None)
    assert hcm.HeadlessCore.canlilik_kesigini_kaldir(o, "baglanti", uretilen=5) is False


def test_INCD26_GY2_kesik_esigi_TETIK_ANINDA_kuyruktaki_en_buyuk_sira(cb):
    """GY-2: kuyruk [RUN10, STOP11, RUN12] — tetikten ÖNCE kuyruğa girmiş STOP11 kesiği kaldırırsa RUN12 kart durduktan sonra yazılırdı."""
    b = cb.CanlilikBekcisi()
    c = object()
    b.yazildi(True, 9, c)
    cb.saat["t"] += 2.0
    assert b.karar(True, 10, c, kuyruk_azami=lambda: 12) == cb.KES
    b.yazildi(False, 11, c)
    assert b.kesik, "tetikten ÖNCE kuyruğa girmiş STOP kesiği kaldırdı"
    assert b.karar(True, 12, c) == cb.ATLA
    b.yazildi(False, 13, c)  # işleyicinin (tetikten SONRA) STOP'u
    assert not b.kesik
    assert b.karar(True, 14, c, kuyruk_azami=lambda: 99) == cb.YAZ, "kuyruk azamisi yalnız tetikte okunur"


def test_INCD26_G2a1_STOP_ile_kalktiktan_sonra_kartin_GEC_satiri_ikinci_olay_VERMEZ(cb):
    """G2a-1: gönderici keser → işleyicinin STOP'u kesiği ms'de kaldırır → kartın tamponlanmış satırı 30–920 ms sonra işlenir (DY2):
    aynı olay İKİNCİ kez yayınlanmaz, kesik yeniden kurulmaz. Ölü-adam süresinden sonra gelen satır YENİ olaydır."""
    b = cb.CanlilikBekcisi()
    c = object()
    b.yazildi(True, 5, c)
    cb.saat["t"] += 2.0
    assert b.karar(True, 6, c) == cb.KES
    assert b.olay_yayinlanacak_mi() is True
    b.yazildi(False, 7, c)
    assert not b.kesik
    cb.saat["t"] += 0.9
    assert b.kart_watchdog(7) is False, "aynı kesik için kartın geç satırı İKİNCİ olay"
    assert not b.kesik
    cb.saat["t"] += 0.7  # kalkıştan 1,6 sn sonra
    assert b.kart_watchdog(7) is True and b.kesik


def test_kesik_yalniz_TETIKTEN_SONRAKI_STOP_ile_kalkar_olay_TEK(cb):
    """Tetik anındaki kuyruk azamisi burada tetikleyen paketin sırası (kuyruk boş); GY-2 kolu ayrı testte."""
    b = cb.CanlilikBekcisi()
    c = object()
    b.yazildi(True, 5, c)
    cb.saat["t"] += 2.0
    assert b.karar(True, 9, c) == cb.KES
    assert b.olay_yayinlanacak_mi() is True
    assert b.olay_yayinlanacak_mi() is False
    b.yazildi(False, 0, c)  # göndericinin kendi STOP'u (sıra 0) kesiği KALDIRMAZ
    assert b.karar(True, 10, c) == cb.ATLA
    b.yazildi(False, 9, c)  # tetikleyen paketle aynı sıra → kaldırmaz
    assert b.kesik
    b.yazildi(False, 11, c)  # yukarıdan gelen durdurma niyeti
    assert not b.kesik
    assert b.karar(True, 12, c) == cb.YAZ
    assert b.olay_yayinlanacak_mi() is True  # yeni kesik dönemi için yeniden hak


def test_STOPtan_sonra_uzun_bosluk_yeni_RUN_kesmez(cb):
    b = cb.CanlilikBekcisi()
    c = object()
    b.yazildi(True, 1, c)
    b.yazildi(False, 2, c)
    cb.saat["t"] += 30.0
    assert b.karar(True, 3, c) == cb.YAZ


def test_kart_watchdog_kesik_kurar_olay_bir_kez(cb):
    b = cb.CanlilikBekcisi()
    c = object()
    b.yazildi(True, 3, c)
    assert b.kart_watchdog(7) is True
    assert b.kart_watchdog(7) is False
    assert b.karar(True, 8, c) == cb.ATLA
    b.yazildi(False, 7, c)
    assert b.kesik
    b.yazildi(False, 8, c)
    assert not b.kesik


def test_kart_watchdog_gonderici_zaten_yayinladiysa_False(cb):
    b = cb.CanlilikBekcisi()
    c = object()
    b.yazildi(True, 3, c)
    cb.saat["t"] += 1.5
    assert b.karar(True, 4, c) == cb.KES
    assert b.olay_yayinlanacak_mi() is True
    assert b.kart_watchdog(4) is False


def test_aralik_olcusu_ve_dakikalik_ozet(cb):
    b = cb.CanlilikBekcisi()
    c, c2 = object(), object()
    assert b.yazildi(True, 1, c) is None  # önceki yazım yok
    for adim in (0.5, 0.5, 0.7, 1.1):
        cb.saat["t"] += adim
        assert b.yazildi(True, 2, c) == pytest.approx(adim)
    cb.saat["t"] += 0.5
    assert b.yazildi(True, 3, c2) is None  # bağlantı değişti → aralık sayılmaz
    cb.saat["t"] += 0.5
    assert b.yazildi(False, 4, c2) == pytest.approx(0.5)
    cb.saat["t"] += 0.5
    assert b.yazildi(True, 5, c2) is None  # önceki STOP → aralık değil
    assert b.ozet_al() is None  # 60 sn dolmadı
    cb.saat["t"] += cb.OZET_ARALIGI_S
    oz = b.ozet_al()
    assert oz["n"] == 5 and oz["azami"] == pytest.approx(1.1) and oz["p50"] == pytest.approx(0.5)
    assert oz["p99"] == pytest.approx(1.1)
    assert b.ozet_al(zorla=True) is None  # boş dönem


def test_ozet_bellek_tavani(cb, monkeypatch):
    monkeypatch.setattr(cb, "_OZET_AZAMI", 3)
    b = cb.CanlilikBekcisi()
    c = object()
    b.yazildi(True, 1, c)
    for _ in range(6):
        cb.saat["t"] += 0.5
        b.yazildi(True, 1, c)
    assert b.ozet_al(zorla=True)["n"] == 3


class _Kaydedici:
    def __init__(self):
        self.kayit = []

    def log(self, seviye, msg, *a, **_k):  # dongu_hatasini_bildir yolu
        self.kayit.append((logging.getLevelName(seviye).lower(), msg % a if a else msg))

    def __getattr__(self, duzey):
        def _yaz(msg, *a, **k):
            self.kayit.append((duzey, msg % a if a else msg))

        return _yaz


def _sahte_cekirdek():
    import pemf_backend.headless_core as hcm

    o = types.SimpleNamespace(logger=_Kaydedici(), yazim=[], olay=[], sifirla=[])
    o._hw_yazimi_kaydet = lambda m, s=0: o.yazim.append((bytes(m), s))
    o._publish_event = lambda tur, veri=None, priority=None: o.olay.append((tur, veri))
    o._tum_bobinleri_sifirla_yayinla = lambda: o.sifirla.append(1)
    o._canlilik_olcusu = types.MethodType(hcm.HeadlessCore._canlilik_olcusu, o)
    o._canlilik_kesigini_isle = types.MethodType(hcm.HeadlessCore._canlilik_kesigini_isle, o)
    return o


def test_olcu_gunlugu_uyari_ve_ozet(cb):
    o = _sahte_cekirdek()
    b = cb.CanlilikBekcisi()
    o._canlilik_olcusu(None, b)
    o._canlilik_olcusu(0.6, b)
    assert o.logger.kayit == []
    o._canlilik_olcusu(1.25, b)
    assert o.logger.kayit[-1][0] == "warning" and "1250 ms" in o.logger.kayit[-1][1]
    c = object()
    b.yazildi(True, 1, c)
    cb.saat["t"] += 0.5
    b.yazildi(True, 1, c)
    cb.saat["t"] += cb.OZET_ARALIGI_S
    o._canlilik_olcusu(None, b)
    assert o.logger.kayit[-1][0] == "info" and "p99=" in o.logger.kayit[-1][1]


class _YazilamayanBag:
    def write(self, _b):
        raise OSError("port gitti")


class _Bag:
    def __init__(self):
        self.yazilan = []

    def write(self, b):
        self.yazilan.append(bytes(b))


def test_kesik_isleme_STOP_yazar_olayi_bir_kez_yayinlar(cb, monkeypatch):
    from pemf_backend.device import stm32_transport
    from pemf_backend.device.stm32_transport import build_stm32_zero_duty_packet

    # Paket kurulduğu anın milisaniyesini taşır: saat durmazsa ürünün paketi ile testinki farklı anda kurulup farklı çıkar.
    monkeypatch.setattr(stm32_transport, "time", types.SimpleNamespace(monotonic=lambda: 5.0))
    o = _sahte_cekirdek()
    b = cb.CanlilikBekcisi()
    bag = _Bag()
    b.yazildi(True, 1, bag)
    cb.saat["t"] += 1.45
    assert b.karar(True, 2, bag) == cb.KES
    assert o._canlilik_kesigini_isle(bag, b) is True
    assert bag.yazilan == [build_stm32_zero_duty_packet()]
    assert o.yazim == [(build_stm32_zero_duty_packet(), 0)]
    assert o.olay == [
        (
            "hardware.stm.watchdog_timeout",
            {"kaynak": "uygulama_canlilik", "bosluk_ms": 1450, "surus_bitti_mono": 101.45},
        )
    ]
    assert o.sifirla == [1]
    assert any(d == "warning" and "1450 ms" in m for d, m in o.logger.kayit)
    o._canlilik_kesigini_isle(bag, b)  # aynı kesik: olay tekrarlanmaz
    assert len(o.olay) == 1 and o.sifirla == [1]


def test_kesik_isleme_STOP_yazilamasa_da_olay_yayinlanir(cb, caplog):
    o = _sahte_cekirdek()
    b = cb.CanlilikBekcisi()
    bag = _YazilamayanBag()
    b.yazildi(True, 1, bag)
    cb.saat["t"] += 1.45
    assert b.karar(True, 2, bag) == cb.KES
    with caplog.at_level(logging.WARNING):
        assert o._canlilik_kesigini_isle(bag, b) is False, (
            "STOP yazılamadı ama çağıran bağlantıyı düşürmesin diye haber almadı"
        )
    assert o.yazim == []
    assert len(o.olay) == 1 and o.sifirla == [1]
    assert b.kesik
