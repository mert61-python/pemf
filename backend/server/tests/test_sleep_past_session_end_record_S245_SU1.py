# -*- coding: utf-8 -*-
"""2.4.5 S-U.1 — seansın süresi bilgisayar UYURKEN dolarsa kayıt kartın gerçekten sürdüğü süreyi ve nedeni («uyku») yazsın.

ÖLÇÜLEN KUSUR (147U kum havuzu, 1 dk'lık seans ~3 sn sürüldükten sonra 64 sn donma): uyanışta «süre doldu» (süre bekçisi) ile «kart kesti»
(kartın satırı / canlılık bekçisi) aynı kaydı ayrı ayrı kapatıyordu, son yazan kazanıyordu → 7 kaydın 4'ünde süre 65 sn, 4'ünde durum
«Tamamlandı», 1'inde neden hiç yok.

İSTENEN: süre dolduğunda kart sürüşü çoktan kesmişse tek kapanış yolu kartın kesme olayıdır. STOP'la biten sürüş (duraklatma) kesinti
sayılmaz; kesintisiz seans «Tamamlandı» kalır; olay seansı kapatamazsa ya da okunamazsa süre bekçisi eskisi gibi durdurur.
"""

from __future__ import annotations

import logging
import queue
import threading
import time
import types

import pytest

from pemf_testkit.loop_one_turn import bir_tur_kos
from pemf_testkit.shared.stm_reject_watchdog_stop_session import _estop_bekle, ortam  # noqa: F401

UYKU_SN = 62.0


@pytest.fixture
def duzen(ortam, monkeypatch):  # noqa: F811
    """1 dk'lık seans 65 sn önce başladı; `kos(...)` karta giden son paketleri ve uyanıştaki sırayı oynatır."""
    import pemf_backend.event_bus as eb
    from pemf_backend.common import off_loop_write
    from pemf_backend.device import estop_latch, liveness_guard
    from pemf_backend.headless_core import HeadlessCore

    api, db, hw, bildirimler = ortam
    estop_latch.sifirla("test-izolasyon")
    core = HeadlessCore.__new__(HeadlessCore)
    core.logger, core.event_bus, core._hw_send_queue = logging.getLogger("su1"), eb, queue.Queue()
    core._canlilik_bekcisi = bekci = liveness_guard.CanlilikBekcisi()
    olaylar: list = []
    eb.subscribe("hardware.stm.watchdog_timeout", lambda e: olaylar.append(e.data), "test.su1")
    hat = object()
    d = types.SimpleNamespace(
        api=api, db=db, hw=hw, core=core, bekci=bekci, olaylar=olaylar, bildirimler=bildirimler, sira=0, hat=hat
    )

    def yaz(run, once=0.0):
        """Karta `once` sn önce yazılmış paket."""
        d.sira += 1
        with monkeypatch.context() as m:
            m.setattr(liveness_guard, "_saat", lambda: time.monotonic() - once)
            bekci.yazildi(run, d.sira, hat)

    def stop_all_coils():
        hw.stop_all += 1
        yaz(False)
        return True

    hw.stop_all_coils = stop_all_coils
    hw.core = types.SimpleNamespace(
        kart_kesintisi_varsa_bildir=getattr(core, "kart_kesintisi_varsa_bildir", None),
        kart_kesintisi=getattr(core, "kart_kesintisi", None),
    )
    d.yaz = yaz
    d.stoplar = []
    gercek = api._stop_session_coils
    monkeypatch.setattr(api, "_stop_session_coils", lambda *a, **k: (d.stoplar.append(a), gercek(*a, **k), [])[2])
    d.sid = db.start_session(treatment_mode="Manuel", target_condition="test", patient_name="Pamuk")
    d.bas = time.monotonic() - 65.0
    with api._session_lock:
        api._active_session.clear()
        api._active_session.update(
            {
                "is_active": True,
                "session_id": "su1",
                "coil_ids": [1],
                "db_session_id": d.sid,
                "started_epoch": time.time() - 65.0,
                "start_mono": d.bas,
                "duration_minutes": 1,
            }
        )
    d.adimlar = {
        "sure": lambda: bir_tur_kos(api._session_duration_watchdog),
        "kart": lambda: core._handle_stm_line("-> STM_ERR: Watchdog Timeout! Tum bobinler sifirlandi.", None),
        "stop": lambda: yaz(False),  # kontrolcünün kendi süre sonu STOP'u
        "kopus": lambda: eb.publish("hardware.stm.disconnected", {}, priority=eb.EventPriority.CRITICAL),
        "gonderici": lambda: (
            bekci.karar(True, d.sira + 1, hat) == liveness_guard.KES
            and core._canlilik_kesigini_isle(types.SimpleNamespace(write=lambda _b: None), bekci)
        ),
    }
    core._hw_yazimi_kaydet = lambda *_a: None

    def kapanis():
        _estop_bekle()
        assert off_loop_write.bosalt(30), "kayıt kuyruğu boşalmadı"
        satir = {s["id"]: s for s in db.get_session_history()}[d.sid]
        ayrinti = db.get_session_details(d.sid)
        return satir, (ayrinti["ended_epoch"] or 0) - (time.time() - (time.monotonic() - d.bas))

    d.kapanis = kapanis
    yield d
    estop_latch.sifirla("test-izolasyon")


@pytest.mark.parametrize(
    "sira",
    [
        "sure",
        "sure kart",
        "kart sure",
        "stop sure",
        "stop sure kart",
        "stop kart sure",
        "gonderici sure",
        "gonderici kart sure",
        "sure gonderici",
    ],
)
def test_KRITIK_SU1_sure_uykuda_dolarsa_kayit_KARTIN_kestigi_an_ve_UYKU_nedeni(duzen, sira):
    from pemf_backend.database.treatment_history_db import SEANS_DURUMU_ACIL_DURDURMA

    d = duzen
    d.yaz(True, once=UYKU_SN)  # seansın 3. sn'sinde son sürüş paketi; kart 4,5. sn'de kesti
    for adim in sira.split():
        d.adimlar[adim]()
    satir, sure = d.kapanis()
    assert satir["session_status"] == SEANS_DURUMU_ACIL_DURDURMA, "yarıda kesilen seans tamamlandı yazıldı"
    assert satir["durdurma_nedeni"] == "uyku"
    assert sure == pytest.approx(4.5, abs=0.5), "kayıt kartın sürdüğü ana dek değil"
    assert satir["duration_minutes"] == 0
    assert len(d.olaylar) == 1, "aynı kesinti birden çok kez işlendi"
    assert d.hw.stop_all >= 1, "STOP gitmedi"
    assert not d.api._active_session["is_active"]


@pytest.mark.parametrize("dakika", [1, 5])
@pytest.mark.parametrize("sira", ["kopus", "kopus sure", "stop kopus", "sure kopus", "kopus kart sure"])
def test_KRITIK_V1_uyaninca_USB_de_dusmusse_kayit_yine_KARTIN_kestigi_an_ve_UYKU(duzen, sira, dakika):
    """147V V-1: uyanışta kopuş olayı önce gelince kayıt «kart koptu» ve uyku dahil 65 sn yazıyordu; seansın süresi dolmamışken de."""
    d = duzen
    with d.api._session_lock:
        d.api._active_session["duration_minutes"] = dakika
    d.yaz(True, once=UYKU_SN)
    for adim in sira.split():
        d.adimlar[adim]()
    satir, sure = d.kapanis()
    assert satir["durdurma_nedeni"] == "uyku"
    assert sure == pytest.approx(4.5, abs=0.5), "kayıt kartın sürdüğü ana dek değil"
    assert "kesinti_uyku" not in d.api._active_session, "uyku işareti sonraki seansa sızar"


@pytest.mark.parametrize("kim", ["gonderici", "kart"])
def test_KRITIK_V1_kopus_kesigi_kaldirirken_yayinlanan_olay_KESTIGI_ANI_kaybetmez(duzen, monkeypatch, kim):
    """Kum havuzu: uyanışta ölü hatta STOP yazılırken okuyucu kopuşu gördü ve kesiği kaldırdı → olay anı boş, kayıt uyku dahil 22 sn yazdı."""
    d = duzen
    d.yaz(True, once=UYKU_SN)
    if kim == "gonderici":
        assert d.bekci.karar(True, d.sira + 1, d.hat) == "kes"
        d.core._canlilik_kesigini_isle(types.SimpleNamespace(write=lambda _b: d.bekci.kaldir()), d.bekci)
    else:
        gercek = d.bekci.kart_watchdog
        monkeypatch.setattr(d.bekci, "kart_watchdog", lambda s: (gercek(s), d.bekci.kaldir())[0])
        d.adimlar["kart"]()
    satir, sure = d.kapanis()
    assert satir["durdurma_nedeni"] == "uyku"
    assert sure == pytest.approx(4.5, abs=0.5), "kayıt kartın sürdüğü ana dek değil"


@pytest.mark.parametrize("once, beklenen_sn", [(0.6, 65.0), (4.0, 62.5)])
def test_KARSIT_V1_kablo_cekilince_neden_KART_KOPTU_kalir(duzen, once, beklenen_sn):
    """Kopuş geç fark edilse de (4 sn) neden kablodur; süre yine bobinin çalıştığı ana dek."""
    from pemf_backend.device import estop_latch

    d = duzen
    d.yaz(True, once=once)
    d.adimlar["kopus"]()
    satir, sure = d.kapanis()
    assert satir["durdurma_nedeni"] == "kart_koptu"
    assert sure == pytest.approx(beklenen_sn, abs=0.6)
    assert estop_latch.durum()["neden"] == "stm_disconnected"


def test_KRITIK_V1_kesinti_okunamazsa_kopus_yine_ACIL_DURDUR(duzen, caplog):
    d = duzen
    d.yaz(True, once=UYKU_SN)

    def _patlar(_bas):
        raise RuntimeError("okunamadı")

    d.hw.core.kart_kesintisi = _patlar
    d.adimlar["kopus"]()
    satir, _sure = d.kapanis()
    assert satir["durdurma_nedeni"] == "kart_koptu" and d.hw.stop_all >= 1
    assert "kopus: kart kesintisi okunamadi" in caplog.text


@pytest.mark.parametrize(
    "durum",
    ["kesintisiz", "duraklatilmis", "onceki_seansin_kesintisi", "kesintiden_sonra_suruluyor", "hic_surulmemis"],
)
def test_KARSIT_SU1_kartin_kesmedigi_seans_UYKU_diye_KAPANMAZ(duzen, durum):
    from pemf_backend.device import estop_latch

    d = duzen
    if durum == "kesintisiz":
        d.yaz(True, once=0.4)
    elif durum == "duraklatilmis":  # STOP olağan akışta gitti, kart kesmedi; uyku duraklatmadayken geldi
        d.yaz(True, once=UYKU_SN)
        d.yaz(False, once=UYKU_SN - 0.4)
    elif durum == "onceki_seansin_kesintisi":
        d.yaz(True, once=90.0)
        d.yaz(False, once=80.0)
    elif durum == "kesintiden_sonra_suruluyor":
        d.yaz(True, once=40.0)
        d.yaz(False, once=30.0)
        d.yaz(True, once=0.4)
    d.adimlar["sure"]()
    satir, sure = d.kapanis()
    assert satir["session_status"] == "completed" and not satir["durdurma_nedeni"]
    assert sure == pytest.approx(65.0, abs=1.0)
    assert d.olaylar == [] and len(d.stoplar) == 1
    assert not estop_latch.mandalli_mi(), "olağan bitişte mandal kuruldu"


def test_SU1_duraklatmadan_sonra_suren_seansin_kesintisi_YENI_surusten_olculur(duzen):
    d = duzen
    d.yaz(True, once=64.0)
    d.yaz(False, once=50.0)  # önce kesinti
    d.yaz(True, once=30.0)  # sonra yeniden sürüldü ve yine kesildi
    d.adimlar["sure"]()
    satir, sure = d.kapanis()
    assert satir["durdurma_nedeni"] == "uyku" and sure == pytest.approx(36.5, abs=0.5)


def test_KRITIK_SU1_kesinti_okunamazsa_sure_bekcisi_yine_DURDURUR(duzen, caplog):
    d = duzen
    d.yaz(True, once=UYKU_SN)

    def _patlar(_bas):
        raise RuntimeError("okunamadı")

    d.hw.core.kart_kesintisi_varsa_bildir = _patlar
    d.adimlar["sure"]()
    assert len(d.stoplar) == 1 and not d.api._active_session["is_active"], "okuma hatası STOP'u atlattı"
    assert "kart kesintisi okunamadi" in caplog.text


def test_KRITIK_SU1_kesme_olayi_seansi_kapatamazsa_sure_bekcisi_DURDURUR(duzen, monkeypatch):
    """Devir sınırlı: `KESINTI_DEVIR_TURU` tur sonra seans hâlâ sürüyorsa süre bekçisi STOP'u kendisi verir. Sayaç seansa aittir: sonraki
    seans da aynı sayıda tur tanır."""
    d = duzen
    d.hw.core.kart_kesintisi_varsa_bildir = lambda _bas: True  # olay işlendi denir ama seans kapanmaz
    turlar: list = []

    class _Bitti(BaseException):
        pass

    ana, gercek_uyku = threading.get_ident(), time.sleep

    def _uyu(sn):
        if threading.get_ident() != ana:  # başka iş parçacıkları gerçekten uyur; fırlatan yama onları öldürürdü
            return gercek_uyku(sn)
        turlar.append(len(d.stoplar))
        if len(d.stoplar) == 2 or len(turlar) > 30:
            raise _Bitti
        if len(d.stoplar) == 1:  # birinci seans kapandı → ikincisi: bir tur sürer, sonra süresi dolar
            with d.api._session_lock:
                yeni = not d.api._active_session["is_active"]
                d.api._active_session.update(is_active=True, session_id="su1-b", db_session_id=None)
                d.api._active_session["duration_minutes"] = 60 if yeni else 1

    with monkeypatch.context() as m:
        m.setattr(time, "sleep", _uyu)
        with pytest.raises(_Bitti):
            d.api._session_duration_watchdog()
    n = d.api.KESINTI_DEVIR_TURU
    assert turlar == [0] * n + [1] + [1] + [1] * n + [2]


@pytest.mark.parametrize("kaynak, bosluk", [("kart", 1.0), ("gonderici", 1.45)])
def test_SU1_olu_adam_suresinden_KISA_gorunen_kesinti_de_STOPtan_sonra_hatirlanir(monkeypatch, kaynak, bosluk):
    """Kart kesti ama uygulamanın ölçtüğü boşluk 1,5 sn'nin altında (iletim payı) → STOP yazılıp kesik kalksa da süre bekçisi görür."""
    from pemf_backend.device import liveness_guard as m

    saat = {"t": 100.0}
    monkeypatch.setattr(m, "_saat", lambda: saat["t"])
    b, hat = m.CanlilikBekcisi(), object()
    b.yazildi(True, 1, hat)
    assert b.kart_kesintisi() is None
    saat["t"] += bosluk
    if kaynak == "kart":
        assert b.kart_watchdog(1) is True
    else:
        assert b.karar(True, 2, hat) == m.KES
    b.yazildi(False, 9, hat)
    assert not b.kesik
    assert b.kart_kesintisi() == (pytest.approx(100.0 + bosluk), pytest.approx(bosluk))


def test_SU1_bekci_kurulmamis_cekirdek_kesinti_YOK_der(duzen):
    del duzen.core._canlilik_bekcisi
    assert duzen.core.kart_kesintisi_varsa_bildir(0.0) is False
