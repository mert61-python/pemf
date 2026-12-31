# -*- coding: utf-8 -*-
"""DY-1 (R243 D:G2a · Y577, YÜKSEK; istem 135 DY1 + DY2) — kart ölü-adama girdikten sonra GECİKMİŞ canlılık paketi bobini YENİDEN AÇMAZ.

ÖLÇÜLEN KUSUR (`DENETIM/DAYANIKLILIK.md` DY2 "YENİ KOL"): yük altında karta giden paket akışı 1,56–5,7 sn kesildi → kart 1,5 sn
ölü-adamla durdu; gönderici uyanınca kuyruktaki duty > 0 paketi yazdı → bobinler 0,03–0,92 sn yeniden sürüldü (7 / 6), ancak sonra
`STM_ERR` → ACİL DURDUR. İSTENEN (önce-KIRMIZI, Y577): son yazılan RUN'dan bu yana > `ESIK_S` (1,4 sn; INC-D-18 / Y597) geçtiyse yeniden açan paket GİTMEZ;
önce STOP + mandal (operatör Sıfırla bekler); seans ACİL DURDUR. Kartın watchdog satırı önce gelirse de gecikmiş RUN yazılmaz; olay
tek kez. Olağan akış (0,5 sn keep-alive) ve boşta uzun aradan sonra yeni başlatma ETKİLENMEZ.

GERÇEK: HeadlessCore (HWSender + okuyucu) + HardwareController + `api_server._handle_backend_event` / `_emergency_stop_all`
(aparat `test_hwsender_revival_no_stale_RUN._aparat`). Sahte: tek erişimli seri taşıma (yazılan paketler zaman damgalı).
Boşluk GERÇEK saatle kurulur (gönderici 1,5 sn hiçbir şey yazmaz) — eski göndericide de koşar.
"""

from __future__ import annotations

import time

import pytest

from pemf_testkit.shared.DY1_liveness_gap_late_RUN_no_coil_restart import WATCHDOG, _olay_sayaci, _wd
from pemf_testkit.shared.hwsender_revival_no_stale_RUN import _aparat, _bekle, _stop_mu, _surulen_bobin
from pemf_testkit.time_limit import DUZENEK_SN, bekle

_OLUM = pytest.mark.filterwarnings("ignore::pytest.PytestUnhandledThreadExceptionWarning")


def _run_yazildi_mi(d, n0) -> bool:
    return any(not _stop_mu(b) for _, _, b in d.yazilan[n0:])


@_OLUM
def test_KRITIK_DY1_1_5_sn_bosluktan_sonra_gecikmis_RUN_YAZILMAZ_STOP_mandal_seans_ACIL_DURDUR(tmp_path):
    from pemf_backend.device import estop_latch

    with _aparat(tmp_path / "k", olay=True, seans=True) as (core, hc, d, api):
        _surulen_bobin(hc, d)
        time.sleep(1.5)  # gönderici 1,5 sn yazamadı (kart ölü-adam süresi) — bobin HC'de hâlâ "çalışıyor"
        n0 = len(d.yazilan)
        hc._tick()  # gecikmiş keep-alive turu: duty > 0 paket kuyruğa
        assert _bekle(lambda: estop_latch.durum().get("aktif"), 3.0), "mandal kurulmadı (operatör Sıfırla beklemiyor)"
        assert _bekle(lambda: not api._active_session.get("is_active"), 5.0), "seans ACİL DURDUR ile kapanmadı"
        time.sleep(0.3)
        for _ in range(3):
            hc._tick()
        time.sleep(0.3)
        assert not _run_yazildi_mi(d, n0), (
            "kart ölü-adamdan sonra GECİKMİŞ duty > 0 paket porta yazıldı — bobin operatör eylemi olmadan YENİDEN sürüldü"
        )
        assert d.yazilan[n0:] and _stop_mu(d.yazilan[n0][2]), "boşluktan sonraki ilk yazım STOP değil"
        assert not hc.coils_state[1]["is_running"], "HC bobini hâlâ 'çalışıyor' sanıyor (keep-alive yeniden açardı)"


@_OLUM
def test_KRITIK_DY1_kesik_suresince_RUN_yazilmaz_yukaridan_gelen_STOP_ile_kalkar(tmp_path):
    """Olay işleyicisi YOKKEN (HC bobini 'çalışıyor' sanmayı sürdürür): her keep-alive RUN'ı atlanır; durdurma niyeti (STOP) yazılınca
    kesik kalkar ve SONRAKİ başlatma (yeni niyet) yazılır."""
    with _aparat(tmp_path / "k", olay=False) as (core, hc, d, api):
        yayinlanan = _olay_sayaci(core)
        _surulen_bobin(hc, d)
        time.sleep(1.5)
        n0 = len(d.yazilan)
        for _ in range(4):
            hc._tick()
            time.sleep(0.15)
        assert _bekle(lambda: len(d.yazilan) > n0, 2.0), "boşluktan sonra STOP yazılmadı"
        time.sleep(0.3)
        assert not _run_yazildi_mi(d, n0), "kesik sürerken keep-alive RUN'ı porta yazıldı"
        assert len(_wd(yayinlanan)) == 1, f"watchdog olayı {len(_wd(yayinlanan))} kez (TEK olmalı)"
        assert _wd(yayinlanan)[0].get("kaynak") == "uygulama_canlilik"
        from pemf_backend.device.liveness_guard import ESIK_S

        assert _wd(yayinlanan)[0].get("bosluk_ms", 0) >= ESIK_S * 1000
        hc.stop_all_coils()
        n1 = len(d.yazilan)
        assert _bekle(lambda: len(d.yazilan) > n1, 2.0), "STOP yazılmadı"
        _surulen_bobin(hc, d)  # yeni niyet: yazılır (assert içeride)


@_OLUM
def test_KRITIK_DY1_kart_watchdog_satiri_ONCE_islenirse_gecikmis_RUN_yine_YAZILMAZ_olay_TEK(tmp_path):
    with _aparat(tmp_path / "k", olay=False) as (core, hc, d, api):
        yayinlanan = _olay_sayaci(core)
        _surulen_bobin(hc, d)
        core._handle_stm_line(WATCHDOG, None)  # okuyucu kartın satırını gönderici uyanmadan işledi
        n0 = len(d.yazilan)
        hc._tick()  # kuyruğa gecikmiş RUN
        time.sleep(0.4)
        assert not _run_yazildi_mi(d, n0), "kart durdurduktan sonra gecikmiş RUN yazıldı (watchdog satırı önce işlendi)"
        time.sleep(1.4)
        hc._tick()
        time.sleep(0.4)
        assert not _run_yazildi_mi(d, n0)
        assert len(_wd(yayinlanan)) == 1, f"watchdog olayı {len(_wd(yayinlanan))} kez (TEK olmalı)"


@_OLUM
def test_KRITIK_DY1_gonderici_once_keserse_kartin_watchdog_satiri_olayi_IKINCI_kez_yayinlamaz(tmp_path):
    with _aparat(tmp_path / "k", olay=False) as (core, hc, d, api):
        yayinlanan = _olay_sayaci(core)
        sifirlama = []
        orj = core._tum_bobinleri_sifirla_yayinla
        core._tum_bobinleri_sifirla_yayinla = lambda *a, **k: (sifirlama.append(1), orj(*a, **k))
        _surulen_bobin(hc, d)
        time.sleep(1.5)
        hc._tick()
        assert _bekle(lambda: len(_wd(yayinlanan)) == 1, 2.0), "gönderici kesmedi"
        core._handle_stm_line(WATCHDOG, None)
        assert len(_wd(yayinlanan)) == 1, "kartın watchdog satırı aynı kesik için İKİNCİ olay yayınladı (çift bildirim)"
        assert len(sifirlama) == 2, "kartın satırı bobin durumunu yine sıfırlamalı"


@_OLUM
def test_KARSIT_DY1_olagan_akis_0_6_sn_boslukta_RUN_yazilir_olay_yok(tmp_path):
    with _aparat(tmp_path / "k", olay=False) as (core, hc, d, api):
        yayinlanan = _olay_sayaci(core)
        _surulen_bobin(hc, d)
        for _ in range(3):
            time.sleep(0.6)
            n0 = len(d.yazilan)
            hc._tick()
            assert _bekle(lambda: _run_yazildi_mi(d, n0), 2.0), "olağan keep-alive RUN'ı yazılmadı (yanlış kesik)"
        assert not _wd(yayinlanan)


@_OLUM
def test_KARSIT_DY1_STOPtan_sonra_uzun_bosluk_yeni_baslatmayi_KESMEZ(tmp_path):
    with _aparat(tmp_path / "k", olay=False) as (core, hc, d, api):
        yayinlanan = _olay_sayaci(core)
        _surulen_bobin(hc, d)
        hc.stop_all_coils()
        n1 = len(d.yazilan)
        assert _bekle(lambda: len(d.yazilan) > n1, 2.0)
        time.sleep(1.5)  # boşta: kart bobin sürmüyor → ölü-adam yok
        _surulen_bobin(hc, d)
        assert not _wd(yayinlanan)


@_OLUM
def test_KRITIK_DY1_canlandirilan_gonderici_KESIGI_devralir_bayat_RUN_yazmaz(tmp_path):
    """D1.55 canlandırması YENİ bağlantı açar; bekçi sıfırlansaydı kesik sürerken bayat RUN yeni bağlantıdan yazılırdı."""
    from pemf_testkit.shared.hwsender_revival_no_stale_RUN import _gondericiyi_oldur

    with _aparat(tmp_path / "k", olay=False, gecikme=0.15) as (core, hc, d, api):
        _olay_sayaci(core)
        _surulen_bobin(hc, d)
        time.sleep(1.5)
        hc._tick()
        assert _bekle(lambda: core._canlilik_bekcisi.kesik, DUZENEK_SN), "aparat: kesik kurulmadı"
        bekci = core._canlilik_bekcisi
        _gondericiyi_oldur(core)
        n_acilis, n0 = len(d.acilan), len(d.yazilan)
        hc._tick()  # ölü gönderici → canlandırma + RUN kuyrukta
        assert _bekle(lambda: len(d.acilan) > n_acilis and core.stm_is_connected, DUZENEK_SN), (
            "aparat: canlandırma bağlanmadı"
        )
        hc._tick()
        time.sleep(0.5)
        assert core._canlilik_bekcisi is bekci, "canlandırılan çalışan bekçiyi devralmadı"
        assert not _run_yazildi_mi(d, n0), "canlandırılan gönderici kesik sürerken bayat RUN yazdı"


@_OLUM
def test_KARSIT_DY1_sirasiz_paket_yazilir_sira_izini_bozmaz(tmp_path):
    """Sıra taşımayan (düz demet) paket — ör. başka üreticinin STOP'u — yazılır; kesik izinin sırası geri gitmez."""
    from pemf_backend.device.stm32_transport import build_stm32_zero_duty_packet

    with _aparat(tmp_path / "k", olay=False) as (core, hc, d, api):
        _surulen_bobin(hc, d)
        sira = core._hw_son_kuyruk_sira
        assert sira > 0
        n0 = len(d.yazilan)
        core._hw_send_queue.put((build_stm32_zero_duty_packet(), None, None, None))
        assert _bekle(lambda: len(d.yazilan) > n0, 2.0), "sırasız STOP yazılmadı"
        assert core._hw_son_kuyruk_sira == sira


# ── INC-D-26 (YÜKSEK, Y599 — erken inceleme D-G2a DY1-KESIK + GY-1 + GY-2 + G2a-1 + G2a-2) ──────────────────────────────────────────
# Eski kusur: kesik YALNIZ porta yazılan sonraki STOP'la kalkıyordu; uyku sonrası ölü USB tutamağında STOP'lar yazılamayınca kesik yeni
# bağlantıya taşınıyor, Sıfırla + yeni seansın HER RUN'ı sessizce atlanıyor, kayıt "Tamamlandı" diyordu.


def _olu_tutamak(d):
    olu = d.acilan[-1]

    def _kanca(conn, _b):
        if conn is olu:
            raise OSError("aparat: uyku sonrası ölü USB tutamağı")

    d.kanca = _kanca
    return olu


def _kesik_kur(core, hc, d):
    _surulen_bobin(hc, d)
    time.sleep(1.5)
    hc._tick()
    assert _bekle(lambda: core._canlilik_bekcisi.kesik, DUZENEK_SN), "aparat: kesik kurulmadı"


@_OLUM
def test_KRITIK_INCD26_yeniden_baglanmada_kesik_KALKAR_Sifirla_sonrasi_yeni_surus_YAZILIR(tmp_path):
    """Eski "kesik bağlantıdan bağımsız sürer"in tersi (üretim sırası, olay işleyicisi AÇIK): ölü tutamak → STOP'lar yazılamaz → bağlantı
    düşer + HC kopuşta "durdu"ya çekilir → kesik KALKAR; operatör Sıfırla + yeni START → bobin SÜRÜLÜR."""
    from pemf_backend.device import estop_latch

    with _aparat(tmp_path / "k", olay=True) as (core, hc, d, api):
        _surulen_bobin(hc, d)
        time.sleep(1.5)
        olu = _olu_tutamak(d)
        d.acilis_mumkun = False  # uyanışta port bir süre açılamaz → kopukken kuyruktaki STOP'lar porta gitmeden düşer
        hc._tick()  # gecikmiş RUN → KES → STOP yazılamaz
        assert _bekle(lambda: not olu.is_open and not core.stm_is_connected, 3.0), "ölü bağlantı düşmedi"
        assert _bekle(lambda: core._hw_send_queue.empty(), DUZENEK_SN), "aparat: kopukken kuyruk boşalmadı"
        time.sleep(0.3)
        d.acilis_mumkun = True
        assert _bekle(lambda: len(d.acilan) >= 2 and core.stm_is_connected, 5.0), "yeniden bağlanma olmadı"
        assert not core._canlilik_bekcisi.kesik, (
            "yeniden bağlanmada DY-1 kesiği KALKMADI (STOP'u yazılamamış kesik yeni bağlantıya taşındı)"
        )
        assert estop_latch.mandalli_mi(), "olay zinciri mandal kurmadı"
        estop_latch.sifirla("operator")
        n0 = len(d.yazilan)
        _surulen_bobin(hc, d)  # yeni niyet: yazılır (assert içeride)
        assert _run_yazildi_mi(d, n0)


@_OLUM
def test_KRITIK_INCD26_kesik_STOPu_yazilamazsa_BAGLANTI_hemen_GECERSIZLENIR(tmp_path):
    """GY-1: kesiğin STOP'u yazılamazsa bağlantı ana yazım yolundaki gibi düşürülür (eskiden yalnız UYARI: ardından gelen her RUN ATLA
    edildiği için porta hiç yazım denenmiyor, ölü tutamak fark edilmiyordu). Olay işleyicisi YOK → HC bobini hâlâ "çalışıyor" sanır →
    yeni bağlantıda da kesik SÜRER (D1.55 canlandırma KRİTİK'i ile aynı kural)."""
    import pemf_backend.headless_core as hcm

    with _aparat(tmp_path / "k", olay=False) as (core, hc, d, api):
        _olay_sayaci(core)
        _surulen_bobin(hc, d)
        time.sleep(1.5)
        olu = _olu_tutamak(d)
        tasima = hcm.Stm32SerialTransport  # aparatın kendi sınıfı (bu teste özgü)
        asil_kapat, patladi = tasima.close_serial, []

        def _kapatma_bir_kez_patlar(self, c):
            asil_kapat(self, c)
            if not patladi:
                patladi.append(1)
                raise OSError("aparat: ölü tutamağı kapatma da hata verdi")

        tasima.close_serial = _kapatma_bir_kez_patlar  # kapatma hatası düşürmeyi YARIDA bırakmamalı
        hc._tick()
        assert _bekle(lambda: core._canlilik_bekcisi.kesik, DUZENEK_SN), "aparat: kesik kurulmadı"
        assert _bekle(lambda: not olu.is_open, 2.0), (
            "kesik STOP'u yazılamadı ama bağlantı geçersizlenmedi (yalnız uyarı)"
        )
        assert _bekle(lambda: len(d.acilan) >= 2 and core.stm_is_connected, 5.0), "yeniden bağlanma tetiklenmedi"
        assert patladi, "aparat: kapatma hatası kolu koşmadı"
        n0 = len(d.yazilan)
        hc._tick()
        time.sleep(0.4)
        assert not _run_yazildi_mi(d, n0), "HC 'çalışıyor' sanırken yeni bağlantıdan bayat RUN yazıldı"
        assert core._canlilik_bekcisi.kesik


@_OLUM
def test_KRITIK_INCD26_durmus_HCde_yeni_START_kesigi_kaldirir_KARSIT_surerken_kaldirmaz(tmp_path):
    with _aparat(tmp_path / "k", olay=False) as (core, hc, d, api):
        _olay_sayaci(core)
        _kesik_kur(core, hc, d)
        n0 = len(d.yazilan)
        # KARŞIT: HC bobin 1'i hâlâ "çalışıyor" sanıyor → başka bobinin START'ı kesiği KALDIRMAZ (bayat keep-alive da yazılırdı)
        assert hc.update_coil(2, 100.0, 30.0, 0.0, 1, start=True) is True
        time.sleep(0.4)
        assert not _run_yazildi_mi(d, n0), "HC sürerken gelen START kesiği kaldırdı"
        assert core._canlilik_bekcisi.kesik
        # HC durdu ama STOP kuyruğa VERİLEMEDİ (kuyruk dolu) → kesik sürüyor; yeni START kaldırır, sürüş YAZILIR
        orj = hc._send_stm_manual_update
        hc._send_stm_manual_update = lambda: False
        hc.stop_all_coils()
        hc._send_stm_manual_update = orj
        bekle(lambda: core._canlilik_bekcisi.kesik)
        time.sleep(0.2)
        assert core._canlilik_bekcisi.kesik, "aparat: STOP yazılmadan kesik kalktı"
        _surulen_bobin(hc, d)  # assert içeride: RUN yazıldı
        # Kesik kalkmadan ÖNCE üretilmiş (eşik altı sıralı) bir RUN kuyruktan SONRA çıksa da yazılmaz (BAYAT)
        from pemf_backend.device.hardware_controller import _SiraliPaket

        bayat_run = next(b for _, _, b in reversed(d.yazilan) if not _stop_mu(b))
        n1 = len(d.yazilan)
        core._hw_send_queue.put(_SiraliPaket((bayat_run, None, None, None), 1))
        assert _bekle(lambda: core._hw_send_queue.empty(), 2.0)
        time.sleep(0.3)
        assert not _run_yazildi_mi(d, n1), "kesikten önce üretilmiş RUN, kesik kalktıktan sonra porta yazıldı"


@_OLUM
def test_KRITIK_INCD26_Sifirla_kancasi_durmus_HCde_kesigi_kaldirir_surerken_KALDIRMAZ(tmp_path):
    with _aparat(tmp_path / "k", olay=False) as (core, hc, d, api):
        _olay_sayaci(core)
        _kesik_kur(core, hc, d)
        assert hc.canlilik_kesigini_kaldir("sifirla") is False, "HC sürdüğünü sanırken Sıfırla kesiği kaldırdı"
        assert core._canlilik_bekcisi.kesik
        orj = hc._send_stm_manual_update
        hc._send_stm_manual_update = lambda: False
        hc.stop_all_coils()
        hc._send_stm_manual_update = orj
        assert hc.canlilik_kesigini_kaldir("sifirla") is True
        assert not core._canlilik_bekcisi.kesik


@_OLUM
def test_KRITIK_INCD26_kesik_suresince_ATLA_gunluge_ve_olaya_TEK_kez(tmp_path, caplog):
    import logging

    with _aparat(tmp_path / "k", olay=False) as (core, hc, d, api):
        yayinlanan = _olay_sayaci(core)
        _kesik_kur(core, hc, d)
        with caplog.at_level(logging.WARNING):
            for _ in range(4):
                hc._tick()
                time.sleep(0.1)
            assert _bekle(lambda: core._canlilik_bekcisi.atla_sayisi >= 4, DUZENEK_SN), "aparat: RUN'lar atlanmadı"
        atla = [v for t, v in yayinlanan if t == "hardware.stm.canlilik_atlandi"]
        assert len(atla) == 1, f"ATLA olayı {len(atla)} kez (TEK olmalı)"
        assert atla[0]["kesik_sira"] >= 1 and atla[0]["sira"] > 0
        satir = [r for r in caplog.records if "RUN ATLANDI" in r.getMessage()]
        assert len(satir) == 1, f"ATLA günlük satırı {len(satir)} kez (sessiz ya da sel)"


@_OLUM
def test_KRITIK_INCD26_G2a1_uretim_sirasinda_kartin_GEC_satiri_IKINCI_olay_vermez(tmp_path):
    """Olay işleyicisi AÇIK (eski TEK-olay testi olay=False koştuğu için bu sırayı göremiyordu): gönderici keser → işleyicinin STOP'u
    kesiği ms'de kaldırır → kartın tamponlanmış satırı sonra işlenir → ikinci watchdog olayı (çelişkili ikinci bildirim) YOK."""
    with _aparat(tmp_path / "k", olay=True) as (core, hc, d, api):
        yayinlanan = _olay_sayaci(core)
        _surulen_bobin(hc, d)
        time.sleep(1.5)
        hc._tick()
        assert _bekle(lambda: len(_wd(yayinlanan)) == 1, 2.0), "gönderici kesmedi"
        assert _bekle(lambda: not core._canlilik_bekcisi.kesik, DUZENEK_SN), (
            "aparat: işleyicinin STOP'u kesiği kaldırmadı"
        )
        time.sleep(0.2)
        core._handle_stm_line(WATCHDOG, None)  # DY2: satır gönderici uyandıktan 30–920 ms sonra işleniyordu
        bekle(lambda: len(_wd(yayinlanan)) == 1)
        time.sleep(0.2)
        assert len(_wd(yayinlanan)) == 1, "aynı kesik için kartın geç satırı İKİNCİ watchdog olayı yayınladı"


@_OLUM
def test_INCD47_start_all_coils_de_durmus_HCde_kesigi_kaldirir_KARSIT_surerken_kaldirmaz(tmp_path):
    """INC-D-47 (Y658, erken inceleme D:G5-S G5S-INCD26-1): "durmuş HC'de yeni START kesiği kaldırır" kuralı yalnız `update_coil`'deydi;
    aynı mandal / nesil kapısını kendi içinde koşan `start_all_coils` (eski istemci `/api/hardware/command`) kancayı çağırmıyordu → kalıntı
    kesikte her RUN ATLA'ya düşerdi. Simetri: durmuş HC'de kaldırır, HC sürerken kaldırmaz."""
    with _aparat(tmp_path / "k", olay=False) as (core, hc, d, api):
        _olay_sayaci(core)
        _kesik_kur(core, hc, d)
        assert hc.start_all_coils(100.0, 30.0, 0.0, 1) is True  # KARŞIT: HC bobin 1'i "çalışıyor" sanıyor
        assert core._canlilik_bekcisi.kesik, "HC sürerken gelen start_all_coils kesiği kaldırdı"
        orj = hc._send_stm_manual_update
        hc._send_stm_manual_update = lambda: False
        hc.stop_all_coils()
        hc._send_stm_manual_update = orj
        bekle(lambda: core._canlilik_bekcisi.kesik)
        time.sleep(0.2)
        assert core._canlilik_bekcisi.kesik, "aparat: STOP yazılmadan kesik kalktı"
        n0 = len(d.yazilan)
        assert hc.start_all_coils(100.0, 30.0, 0.0, 1) is True
        assert not core._canlilik_bekcisi.kesik, "durmuş HC'de start_all_coils kesiği KALDIRMADI"
        hc._tick()
        assert _bekle(lambda: _run_yazildi_mi(d, n0), 2.0), "kesik kalktı ama yeni sürüş porta yazılmadı"
        hc.stop_all_coils()
