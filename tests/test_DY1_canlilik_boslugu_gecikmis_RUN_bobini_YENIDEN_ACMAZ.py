# -*- coding: utf-8 -*-
"""DY-1 (R243 D:G2a · Y577, YÜKSEK; istem 135 DY1 + DY2) — kart ölü-adama girdikten sonra GECİKMİŞ canlılık paketi bobini YENİDEN AÇMAZ.

ÖLÇÜLEN KUSUR (`DENETIM/DAYANIKLILIK.md` DY2 "YENİ KOL"): yük altında karta giden paket akışı 1,56–5,7 sn kesildi → kart 1,5 sn
ölü-adamla durdu; gönderici uyanınca kuyruktaki duty > 0 paketi yazdı → bobinler 0,03–0,92 sn yeniden sürüldü (7 / 6), ancak sonra
`STM_ERR` → ACİL DURDUR. İSTENEN (önce-KIRMIZI, Y577): son yazılan RUN'dan bu yana > `ESIK_S` (1,4 sn; INC-D-18 / Y597) geçtiyse yeniden açan paket GİTMEZ;
önce STOP + mandal (operatör Sıfırla bekler); seans ACİL DURDUR. Kartın watchdog satırı önce gelirse de gecikmiş RUN yazılmaz; olay
tek kez. Olağan akış (0,5 sn keep-alive) ve boşta uzun aradan sonra yeni başlatma ETKİLENMEZ.

GERÇEK: HeadlessCore (HWSender + okuyucu) + HardwareController + `api_server._handle_backend_event` / `_emergency_stop_all`
(aparat `test_hwsender_CANLANDIRMA_bayat_RUN_yazmaz._aparat`). Sahte: tek erişimli seri taşıma (yazılan paketler zaman damgalı).
Boşluk GERÇEK saatle kurulur (gönderici 1,5 sn hiçbir şey yazmaz) — eski göndericide de koşar.
"""

from __future__ import annotations

import time

import pytest
from test_hwsender_CANLANDIRMA_bayat_RUN_yazmaz import _aparat, _bekle, _stop_mu, _surulen_bobin

_OLUM = pytest.mark.filterwarnings("ignore::pytest.PytestUnhandledThreadExceptionWarning")
WATCHDOG = "-> STM_ERR: Watchdog Timeout! Tum bobinler sifirlandi."


def _run_yazildi_mi(d, n0) -> bool:
    return any(not _stop_mu(b) for _, _, b in d.yazilan[n0:])


def _olay_sayaci(core) -> list:
    yayinlanan = []
    orj = core._publish_event

    def _sayan(tur, veri=None, *a, **k):
        yayinlanan.append((tur, dict(veri or {})))
        return orj(tur, veri, *a, **k)

    core._publish_event = _sayan
    return yayinlanan


def _wd(yayinlanan) -> list:
    return [v for t, v in yayinlanan if t == "hardware.stm.watchdog_timeout"]


@_OLUM
def test_KRITIK_DY1_1_5_sn_bosluktan_sonra_gecikmis_RUN_YAZILMAZ_STOP_mandal_seans_ACIL_DURDUR(tmp_path):
    from utils import estop_mandali

    with _aparat(tmp_path / "k", olay=True, seans=True) as (core, hc, d, api):
        _surulen_bobin(hc, d)
        time.sleep(1.5)  # gönderici 1,5 sn yazamadı (kart ölü-adam süresi) — bobin HC'de hâlâ "çalışıyor"
        n0 = len(d.yazilan)
        hc._tick()  # gecikmiş keep-alive turu: duty > 0 paket kuyruğa
        assert _bekle(lambda: estop_mandali.durum().get("aktif"), 3.0), "mandal kurulmadı (operatör Sıfırla beklemiyor)"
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
        from utils.canlilik_bekcisi import ESIK_S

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
    from test_hwsender_CANLANDIRMA_bayat_RUN_yazmaz import _gondericiyi_oldur

    with _aparat(tmp_path / "k", olay=False, gecikme=0.15) as (core, hc, d, api):
        _olay_sayaci(core)
        _surulen_bobin(hc, d)
        time.sleep(1.5)
        hc._tick()
        assert _bekle(lambda: core._canlilik_bekcisi.kesik, 2.0), "aparat: kesik kurulmadı"
        bekci = core._canlilik_bekcisi
        _gondericiyi_oldur(core)
        n_acilis, n0 = len(d.acilan), len(d.yazilan)
        hc._tick()  # ölü gönderici → canlandırma + RUN kuyrukta
        assert _bekle(lambda: len(d.acilan) > n_acilis and core.stm_is_connected, 3.0), "aparat: canlandırma bağlanmadı"
        hc._tick()
        time.sleep(0.5)
        assert core._canlilik_bekcisi is bekci, "canlandırılan çalışan bekçiyi devralmadı"
        assert not _run_yazildi_mi(d, n0), "canlandırılan gönderici kesik sürerken bayat RUN yazdı"


@_OLUM
def test_KARSIT_DY1_sirasiz_paket_yazilir_sira_izini_bozmaz(tmp_path):
    """Sıra taşımayan (düz demet) paket — ör. başka üreticinin STOP'u — yazılır; kesik izinin sırası geri gitmez."""
    from utils.stm32_transport import build_stm32_zero_duty_packet

    with _aparat(tmp_path / "k", olay=False) as (core, hc, d, api):
        _surulen_bobin(hc, d)
        sira = core._hw_son_kuyruk_sira
        assert sira > 0
        n0 = len(d.yazilan)
        core._hw_send_queue.put((build_stm32_zero_duty_packet(), None, None, None))
        assert _bekle(lambda: len(d.yazilan) > n0, 2.0), "sırasız STOP yazılmadı"
        assert core._hw_son_kuyruk_sira == sira
