# -*- coding: utf-8 -*-
"""2.4.5 P-5 — bilgisayar, karta paket YAZILIRKEN donar / uyursa uyanınca biten eski sürüş paketi bobini yeniden sürmesin.

ÖLÇÜLEN KUSUR: canlılık bekçisi kararı yazımdan ÖNCE verir (son paketten bu yana ≤ 1,4 sn → yaz). Donma tam yazım sürerken gelirse paket
uyanışta biter: kart 1,5 sn'de kendi kesmişti, eski duty ile YENİDEN sürülür. Yazım damgası da uyanış anına düştüğü için boşluk görünmez
olur, sonraki paketler olağan sayılır. Bobini durduran tek şey kartın «Watchdog Timeout» satırıydı; uyanınca USB hattında o satır
kaybolursa bobin seans sonuna dek sürülüyordu.

İSTENEN: geç biten sürüş paketinin ardından HEMEN STOP + mandal + seans ACİL DURDUR (kartın satırı gelmese de). Kartın kesmediği kısa
takılma seansı durdurmaz.
"""

from __future__ import annotations

import threading
import time

import pytest

from pemf_testkit.shared.DY1_liveness_gap_late_RUN_no_coil_restart import _olay_sayaci, _wd
from pemf_testkit.shared.hwsender_revival_no_stale_RUN import _aparat, _bekle, _stop_mu, _surulen_bobin
from pemf_testkit.time_limit import DUZENEK_SN


def _yazimda_dondur(hc, d, sn):
    """Bir keep-alive paketinin porta yazımı `sn` saniye asılı kalır (uyku / donma yazım sürerken geldi), sonra biter."""
    d.kapida.clear()
    d.kapi = threading.Event()
    n0 = len(d.yazilan)
    hc._tick()
    assert d.kapida.wait(DUZENEK_SN), "aparat: paket yazıma girmedi"
    hc._tick()  # uyanışta kuyrukta bekleyen ikinci (artık bayat) paket
    time.sleep(sn)
    d.kapi.set()
    assert _bekle(lambda: len(d.yazilan) > n0, DUZENEK_SN), "aparat: asılı yazım bitmedi"
    return n0


def test_KRITIK_P5_yazarken_donup_uyaninca_eski_surus_HEMEN_durur_seans_ACIL_DURDUR(tmp_path):
    from pemf_backend.device import estop_latch

    with _aparat(tmp_path / "k", olay=True, seans=True) as (core, hc, d, api):
        _surulen_bobin(hc, d)
        n0 = _yazimda_dondur(hc, d, 1.7)  # kart 1,5 sn'de kesti; «Watchdog Timeout» satırı hiç gelmiyor
        assert not _stop_mu(d.yazilan[n0][2]), "aparat: asılı kalan paket sürüş paketi değil"
        assert _bekle(lambda: len(d.yazilan) > n0 + 1, 2.0), "geç biten sürüş paketinin ardından STOP yazılmadı"
        assert _stop_mu(d.yazilan[n0 + 1][2]), "geç biten sürüş paketinin ardından yine sürüş yazıldı"
        assert d.yazilan[n0 + 1][0] - d.yazilan[n0][0] < 0.25, "STOP gecikti (bobin o sürede yeniden sürüldü)"
        assert _bekle(lambda: estop_latch.durum().get("aktif"), 3.0), "mandal kurulmadı"
        assert _bekle(lambda: not api._active_session.get("is_active"), 5.0), "seans ACİL DURDUR ile kapanmadı"
        for _ in range(3):
            hc._tick()
        time.sleep(0.3)
        assert all(_stop_mu(b) for _, _, b in d.yazilan[n0 + 1 :]), "uyanıştan sonra bobin yeniden sürüldü"
        assert not hc.coils_state[1]["is_running"]


def test_P5_kesinti_olayi_TEK_ve_surusun_bittigi_an_kartin_kestigi_an(tmp_path):
    with _aparat(tmp_path / "k", olay=False) as (core, hc, d, api):
        yayinlanan = _olay_sayaci(core)
        _surulen_bobin(hc, d)
        surus, sira0 = core._canlilik_bekcisi._son_yazim, core._hw_son_kuyruk_sira
        _yazimda_dondur(hc, d, 1.7)
        assert _bekle(lambda: len(_wd(yayinlanan)) == 1, 2.0), "geç yazımda kesinti olayı yayınlanmadı"
        # Kartın kendi satırı sonra gelir.
        core._handle_stm_line("-> STM_ERR: Watchdog Timeout! Tum bobinler sifirlandi.", None)
        olay = _wd(yayinlanan)
        assert len(olay) == 1, "aynı kesinti İKİNCİ kez bildirildi"
        assert olay[0]["bosluk_ms"] >= 1500
        assert core._canlilik_bekcisi.kesik_sira == sira0 + 2, (
            "donmadan önce kuyruğa girmiş paketler kesiğin dışında kaldı"
        )
        assert olay[0]["surus_bitti_mono"] == pytest.approx(surus + 1.5, abs=0.05), "kayıt kartın sürdüğü ana dek değil"


def test_KARSIT_P5_kartin_kesmedigi_kisa_yazim_takilmasi_seansi_DURDURMAZ(tmp_path):
    with _aparat(tmp_path / "k", olay=False) as (core, hc, d, api):
        yayinlanan = _olay_sayaci(core)
        _surulen_bobin(hc, d)
        n0 = _yazimda_dondur(hc, d, 1.2)
        hc._tick()
        assert _bekle(lambda: len(d.yazilan) > n0 + 1, 2.0)
        assert not any(_stop_mu(b) for _, _, b in d.yazilan[n0:]), "sağlam seans kısa takılmada durduruldu"
        assert not _wd(yayinlanan) and not core._canlilik_bekcisi.kesik


def test_P5_yazim_surerken_kartin_kesme_satiri_gelirse_paketin_ardindan_HEMEN_STOP(tmp_path):
    """Okuyucu «Watchdog Timeout»u paket yazılırken işledi: paket yine de karta gitti → ardından STOP yazılır, olay ikinci kez yok."""
    with _aparat(tmp_path / "k", olay=False) as (core, hc, d, api):
        yayinlanan = _olay_sayaci(core)
        _surulen_bobin(hc, d)
        d.kapi, n0 = threading.Event(), len(d.yazilan)
        hc._tick()
        assert d.kapida.wait(DUZENEK_SN)
        core._handle_stm_line("-> STM_ERR: Watchdog Timeout! Tum bobinler sifirlandi.", None)
        d.kapi.set()
        assert _bekle(lambda: len(d.yazilan) > n0 + 1, 2.0), "kart kestikten sonra yazılan sürüşün ardından STOP yok"
        assert _stop_mu(d.yazilan[n0 + 1][2])
        assert len(_wd(yayinlanan)) == 1


def test_KARSIT_P5_kart_satiri_STOP_yazilirken_gelirse_ikinci_STOP_ve_alarm_satiri_YOK(tmp_path):
    """Porta yazılan paket zaten STOP'sa bobini açan bir şey yoktur: kesik sürse de ek STOP yazılmaz, gecikme günlüğü düşmez."""
    with _aparat(tmp_path / "k", olay=False) as (core, hc, d, api):
        _surulen_bobin(hc, d)
        islenen = []
        asil = core._canlilik_kesigini_isle
        core._canlilik_kesigini_isle = lambda *a: islenen.append(a) or asil(*a)
        d.kapida.clear()
        d.kapi, n0 = threading.Event(), len(d.yazilan)
        hc.stop_all_coils()
        assert d.kapida.wait(DUZENEK_SN)
        core._handle_stm_line("-> STM_ERR: Watchdog Timeout! Tum bobinler sifirlandi.", None)
        d.kapi.set()
        assert _bekle(lambda: len(d.yazilan) > n0, DUZENEK_SN) and _stop_mu(d.yazilan[n0][2])
        time.sleep(0.2)
        assert not islenen


def test_P5_gec_yazimin_ardindan_STOP_yazilamazsa_baglanti_duser(tmp_path):
    with _aparat(tmp_path / "k", olay=False) as (core, hc, d, api):
        _surulen_bobin(hc, d)
        olu = d.acilan[-1]

        def _kanca(conn, b):
            if conn is olu and _stop_mu(b):
                raise OSError("aparat: uyku sonrası ölü USB tutamağı")

        d.kanca = _kanca
        _yazimda_dondur(hc, d, 1.7)
        assert _bekle(lambda: not olu.is_open, 2.0), "STOP yazılamadı ama ölü bağlantı düşürülmedi"
