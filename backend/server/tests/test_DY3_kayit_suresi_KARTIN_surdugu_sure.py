# -*- coding: utf-8 -*-
"""DY-3 (R243 D:G2a; istem 135 DY1 olay 3, DY2 uyku 9/9) — donma / uyku sonrası ACİL DURDUR'la kapanan seansın kayıtlı süresi KARTIN
gerçekten sürdüğü süre.

ÖLÇÜLEN KUSUR: 90 sn donmuş 3 dk'lık seans kayıtta "1 dk" (duvar saati: başlangıç → backend'in uyanıp watchdog satırını işlediği an);
kart gerçekte 16,4–16,7 sn sürdü (bobinler donmanın 1,5. sn'sinde ölü-adamla durmuştu). İSTENEN: kapanışta süre kartın sürdüğü ana
dek. Kaynak: canlılık bekçisi (son RUN yazımı + 1,5 sn ölü-adam; boşluk kısaysa şimdi) → `hardware.stm.watchdog_timeout` olay yükü
`surus_bitti_mono` → seans kaydı (`duration_minutes`, `ended_epoch`) + açık bobin koşuları aynı ana dek. Olay bu alanı taşımıyorsa
(eski yol) ya da gelecek bir an verirse bugünkü gibi ŞİMDİ.
"""

from __future__ import annotations

import time

import pytest

from pemf_testkit.ortak.stm_red_ve_watchdog_seansi_DURDURUR import _estop_bekle, ortam  # noqa: F401


@pytest.fixture(autouse=True)
def _mandal_temiz():
    from pemf_backend.device import estop_mandali

    estop_mandali.sifirla("test-izolasyon")
    yield
    estop_mandali.sifirla("test-izolasyon")


def _seans(api, db, once_sn=180.0):
    sid = db.start_session(treatment_mode="Manuel", target_condition="test", patient_name="Pamuk")
    ep, mono = time.time() - once_sn, time.monotonic() - once_sn
    with api._session_lock:
        api._active_session.clear()
        api._active_session.update(
            {
                "is_active": True,
                "session_id": "dy3",
                "coil_ids": [1],
                "db_session_id": sid,
                "started_epoch": ep,
                "start_mono": mono,
            }
        )
    db.set_session_meta(sid, started_epoch=ep)
    return sid, ep, mono


def _kayit(db, sid):
    with db._get_connection() as conn:
        sure = conn.execute("SELECT duration_minutes FROM treatment_sessions WHERE id=?", (sid,)).fetchone()[0]
    return sure, db.get_session_details(sid)


def _watchdog(veri):
    import pemf_backend.event_bus as eb

    assert eb.publish("hardware.stm.watchdog_timeout", veri) is True
    assert _estop_bekle()


def test_KRITIK_DY3_kart_70_sn_surdu_kayit_3_dk_DEGIL_1_dk_bitis_damgasi_kartin_durdugu_an(ortam):  # noqa: F811
    api, db, hw, _b = ortam
    sid, ep, mono = _seans(api, db)
    _watchdog({"message": "Watchdog Timeout", "surus_bitti_mono": mono + 70.0})
    sure, det = _kayit(db, sid)
    assert sure == 1, f"kayıt süresi {sure} dk — duvar saati (3 dk) yazıldı, kart 70 sn sürmüştü"
    assert abs(float(det["ended_epoch"]) - (ep + 70.0)) < 2.0, (det["ended_epoch"], ep)
    with api._session_lock:
        assert "kart_surus_bitti_mono" not in api._active_session, (
            "kart bitiş anı oturum durumunda kaldı (sonraki seansa sızar)"
        )


def test_KARSIT_DY3_olay_alani_YOKSA_bugunku_gibi_simdi(ortam):  # noqa: F811
    api, db, hw, _b = ortam
    sid, ep, _mono = _seans(api, db)
    _watchdog({"message": "Watchdog Timeout"})
    sure, det = _kayit(db, sid)
    assert sure == 3
    assert abs(float(det["ended_epoch"]) - time.time()) < 5.0


@pytest.mark.parametrize("bozuk", ["metin", None, True])
def test_KARSIT_DY3_alan_SAYI_degilse_yok_sayilir(ortam, bozuk):  # noqa: F811
    api, db, hw, _b = ortam
    sid, _ep, _mono = _seans(api, db)
    _watchdog({"message": "Watchdog Timeout", "surus_bitti_mono": bozuk})
    assert _kayit(db, sid)[0] == 3


def test_KARSIT_DY3_seans_basindan_ONCEKI_an_baslangica_kirpilir(ortam):  # noqa: F811
    api, db, hw, _b = ortam
    sid, ep, mono = _seans(api, db)
    _watchdog({"message": "Watchdog Timeout", "surus_bitti_mono": mono - 500.0})
    sure, det = _kayit(db, sid)
    assert sure == 0
    assert abs(float(det["ended_epoch"]) - ep) < 2.0, "bitiş damgası başlangıçtan önce yazıldı"


def test_KARSIT_DY3_gelecek_an_SIMDIYE_kirpilir(ortam):  # noqa: F811
    api, db, hw, _b = ortam
    sid, _ep, mono = _seans(api, db)
    _watchdog({"message": "Watchdog Timeout", "surus_bitti_mono": time.monotonic() + 600.0})
    assert _kayit(db, sid)[0] == 3


def test_DY3_kart_surus_bitisi_ve_kayit_suresi_birim():
    from pemf_backend.api import api_server as api

    simdi = time.monotonic()
    assert api._kart_surus_bitisi(None) == pytest.approx(time.monotonic(), abs=0.5)
    assert api._kart_surus_bitisi(simdi - 30) == simdi - 30
    assert api._kart_surus_bitisi(simdi + 30) == pytest.approx(time.monotonic(), abs=0.5)
    assert api._kart_surus_bitisi("bozuk") == pytest.approx(time.monotonic(), abs=0.5)
    assert api._kart_surus_bitisi(simdi - 300, simdi - 100) == simdi - 100
    assert api._kart_surus_bitisi(None, simdi - 100) == pytest.approx(time.monotonic(), abs=0.5)
    assert api._kayit_suresi_dk(simdi - 200, None, simdi - 200 + 75) == 1
    assert api._kayit_suresi_dk(simdi - 200, None) == 3


def test_DY3_bobin_kosusu_verilen_anda_biter_gelecek_kirpilir(monkeypatch):
    from pemf_backend.session import coil_run_tracker as crt

    gelen = []

    def _yakala(fn, *a, _bitis_an=None, ad=None):
        gelen.append(_bitis_an)

    monkeypatch.setattr("pemf_backend.common.dongu_disi_yazim.calistir", _yakala)
    simdi_m, simdi_d = time.monotonic(), time.time()
    crt._finish_coil_run(1, bitis_mono=simdi_m - 40)
    crt._finish_coil_run(1, bitis_mono=simdi_m + 40)
    crt._finish_coil_run(1)
    (d1, m1), (d2, m2), (d3, m3) = gelen
    assert m1 == simdi_m - 40 and d1 == pytest.approx(simdi_d - 40, abs=0.5)
    assert m2 == pytest.approx(simdi_m, abs=0.5) and d2 == pytest.approx(simdi_d, abs=0.5)
    assert m3 == pytest.approx(simdi_m, abs=0.5) and d3 == pytest.approx(simdi_d, abs=0.5)


def test_DY3_bekci_kartin_durdugu_an(monkeypatch):
    from pemf_backend.device import canlilik_bekcisi as cb

    saat = {"t": 100.0}
    monkeypatch.setattr(cb, "_saat", lambda: saat["t"])
    c = object()
    b = cb.CanlilikBekcisi()
    assert b.surus_bitti_mono is None
    b.yazildi(True, 1, c)
    saat["t"] = 101.45  # boşluk 1,45: eşiğin (1,4) üstünde, ölü-adamın (1,5) altında → kart hâlâ sürüyordu, STOP şimdi
    assert b.karar(True, 2, c) == cb.KES
    assert b.surus_bitti_mono == 101.45
    assert b.kart_watchdog(2) is True
    assert b.surus_bitti_mono == 101.45  # kesik zaten kurulu: ilk değer korunur
    b.yazildi(False, 3, c)
    assert b.surus_bitti_mono is None  # kesik kalktı
    b.yazildi(True, 4, c)
    saat["t"] = 104.0  # boşluk 3 sn → kart son RUN + 1,5'te durdu
    assert b.karar(True, 5, c) == cb.KES
    assert b.surus_bitti_mono == pytest.approx(101.45 + 1.5)
    b2 = cb.CanlilikBekcisi()
    b2.yazildi(True, 1, c)
    saat["t"] = 200.0  # donma: kartın satırı uyanınca işlendi
    b2.kart_watchdog(1)
    assert b2.surus_bitti_mono == pytest.approx(104.0 + 1.5)
    b3 = cb.CanlilikBekcisi()
    b3.kart_watchdog(0)  # hiç yazım yok → şimdi
    assert b3.surus_bitti_mono == 200.0


def test_DY3_olu_adam_esligi():
    from pemf_backend.device import canlilik_bekcisi as cb
    from pemf_backend.device.hardware_controller import HardwareController as HC

    assert cb.OLU_ADAM_S == HC._FIRMWARE_DEADMAN_MS / 1000.0


_OLUM = pytest.mark.filterwarnings("ignore::pytest.PytestUnhandledThreadExceptionWarning")


@_OLUM
def test_KRITIK_DY3_gonderici_kesiginde_olay_yuku_kartin_durdugu_ani_tasir(tmp_path):
    from pemf_testkit.ortak.DY1_canlilik_boslugu_gecikmis_RUN_bobini_YENIDEN_ACMAZ import _olay_sayaci, _wd
    from pemf_testkit.ortak.hwsender_CANLANDIRMA_bayat_RUN_yazmaz import _aparat, _bekle, _surulen_bobin

    with _aparat(tmp_path / "k", olay=False) as (core, hc, d, api):
        yayinlanan = _olay_sayaci(core)
        _surulen_bobin(hc, d)
        t_once = time.monotonic()
        time.sleep(1.6)
        hc._tick()
        assert _bekle(lambda: len(_wd(yayinlanan)) == 1, 2.0)
        assert "surus_bitti_mono" in _wd(yayinlanan)[0]
        bitti = _wd(yayinlanan)[0]["surus_bitti_mono"]
        assert t_once + 1.0 <= bitti <= t_once + 1.51, bitti - t_once


@_OLUM
def test_KRITIK_DY3_kartin_watchdog_satiri_olay_yuku_kartin_durdugu_ani_tasir(tmp_path):
    from pemf_testkit.ortak.DY1_canlilik_boslugu_gecikmis_RUN_bobini_YENIDEN_ACMAZ import WATCHDOG, _olay_sayaci, _wd
    from pemf_testkit.ortak.hwsender_CANLANDIRMA_bayat_RUN_yazmaz import _aparat, _surulen_bobin

    with _aparat(tmp_path / "k", olay=False) as (core, hc, d, api):
        yayinlanan = _olay_sayaci(core)
        _surulen_bobin(hc, d)
        core._handle_stm_line(WATCHDOG, None)
        veri = _wd(yayinlanan)[0]
        assert veri["message"] == WATCHDOG
        assert "surus_bitti_mono" in veri, (
            "kartın watchdog olayı kartın durduğu anı taşımıyor (kayıt duvar saatine döner)"
        )
        assert veri["surus_bitti_mono"] <= time.monotonic()
