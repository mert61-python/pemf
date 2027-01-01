# -*- coding: utf-8 -*-
"""2.4.5 S-U.1 — seansın süresi bilgisayar UYURKEN dolarsa kayıt kartın gerçekten sürdüğü süreyi ve nedeni («uyku») yazsın.

ÖLÇÜLEN KUSUR (147U kum havuzu, 1 dk'lık seans ~3 sn sürüldükten sonra 64 sn donma): uyanışta «süre doldu» (süre bekçisi) ile «kart kesti»
(kartın satırı / canlılık bekçisi) aynı kaydı ayrı ayrı kapatıyordu, son yazan kazanıyordu → 7 kaydın 4'ünde süre 65 sn, 4'ünde durum
«Tamamlandı», 1'inde neden hiç yok.

İSTENEN: süre dolduğunda kart sürüşü çoktan kesmişse tek kapanış yolu kartın kesme olayıdır. STOP'la biten sürüş (duraklatma) kesinti
sayılmaz; kesintisiz seans «Tamamlandı» kalır; olay seansı kapatamazsa ya da okunamazsa süre bekçisi eskisi gibi durdurur.
"""

from __future__ import annotations

import asyncio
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
    hw.update_coil = lambda *_a, **_k: (yaz(False), True)[1]
    hw.core = types.SimpleNamespace(
        kart_kesintisi_varsa_bildir=getattr(core, "kart_kesintisi_varsa_bildir", None),
        kart_kesintisi=getattr(core, "kart_kesintisi", None),
    )
    d.yaz = yaz
    d.stoplar = []
    gercek = api._stop_session_coils
    monkeypatch.setattr(api, "_stop_session_coils", lambda *a, **k: (d.stoplar.append(a), gercek(*a, **k), [])[2])
    monkeypatch.setitem(
        api._tamamlandi_bildirilen, "seans", None
    )  # süreç geneli: haber seans kimliği başına bir kez gider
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


def _durdurma_aninda(d, sure: float) -> None:
    """Seans 65 sn önce başladı; süre durdurma anına dek sayılır. Makine o arada takılırsa gerçekten o kadar uzar, daha fazla değil."""
    assert 64.0 <= sure <= time.monotonic() - d.bas + 1.0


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
    _durdurma_aninda(d, sure)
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


# ── V-4: kaydı kapatan öteki yollar ─────────────────────────────────────────────────────────────────────────────────────────────
def _ai_pro_yap(d, once):
    """Süren seansı AI Pro'ya çevirir: bobinler baştan beri sürülüyor, konum bekçisi son kez `once` sn önce baktı."""
    from pemf_backend.ai import ai_pro_drive_accounting as muhasebe

    with d.api._session_lock:
        d.api._active_session.update(tur="ai_pro", mode="AI Pro · Petri Kuyu", onay_kimligi="v4")
    muhasebe.basla(d.sid, d.bas)
    muhasebe.surdu(d.sid, d.bas)
    muhasebe.yokla(time.monotonic() - once)


def _durdur(d):
    asyncio.run(d.api.stop_session())


def _servis_kapanisi(d):
    anlik = d.api.kapanis_seansi_pasife_al()
    d.hw.stop_all_coils()
    d.api.kapanis_seans_kaydini_kapat(anlik)


def _sure_bekcisi_olaysiz(d):
    """Kesme olayı işlenemiyor (yayın hata veriyor): süre bekçisi seansı kendisi kapatır."""

    def _patlar(_bas):
        raise RuntimeError("olay yayınlanamadı")

    d.hw.core.kart_kesintisi_varsa_bildir = _patlar
    d.adimlar["sure"]()


def _ai_pro_dongusu(d):
    """Döngünün kendi kesintisi (uyanışta kamera yok): STOP, sonra satır. Gerçek döngü: `test_ai_pro_time_counts_only_driving.py`."""
    from pemf_backend.api import ai_router

    with d.api._session_lock:
        anlik = dict(d.api._active_session)
        d.api._active_session["is_active"] = False
    an = time.monotonic()
    d.hw.stop_all_coils()
    ai_router._ai_pro_satirini_kapat(anlik, "ai-pro-kesinti", an)


def _ai_pro_durdur(_d):
    from pemf_backend.api import ai_router

    ai_router.stop_ai_pro()


def _ai_pro_baslayamadi(d):
    from pemf_backend.api import ai_router

    d.hw.coils_state = {1: {"is_running": True}}  # kare yolu bobinleri sürmüştü
    ai_router._ai_seansi_pasife_al("kamera açılamadı")


def _ai_devralma(d):
    d.api.start_ai_session(50.0, 20.0, 5, [1], mode="AI Pro · Petri Kuyu", tur="ai_pro")


_ACIL = "EMERGENCY_STOPPED"
#: yol → (AI Pro seansı mı, kapanış, kart kesmediyse (durum, neden), kart uykuda kestiyse (durum, neden))
KAPANIS_YOLLARI = {
    "durdur": (False, _durdur, ("completed", None), ("stopped", "uyku")),
    "durdur_ai_pro": (True, _durdur, ("completed", None), ("stopped", "uyku")),
    "acil_durdur": (
        False,
        lambda d: d.api._emergency_stop_all("manual"),
        (_ACIL, "operator_acil"),
        (_ACIL, "operator_acil"),
    ),
    "cikista": (False, lambda d: d.api._emergency_stop_all("cikista_durdurma"), (_ACIL, "cikista"), (_ACIL, "cikista")),
    "pencere_kapandi": (
        False,
        lambda d: d.api._emergency_stop_all("uygulama_kapanisi"),
        (_ACIL, "cikista"),
        (_ACIL, "cikista"),
    ),
    "servis_kapandi": (False, _servis_kapanisi, ("interrupted", None), ("interrupted", "uyku")),
    "sure_bekcisi_olaysiz": (False, _sure_bekcisi_olaysiz, ("completed", None), ("stopped", "uyku")),
    "ai_pro_durdur": (True, _ai_pro_durdur, ("stopped", None), ("stopped", "uyku")),
    "ai_pro_durdur_elle_seans": (False, _ai_pro_durdur, ("interrupted", None), ("interrupted", "uyku")),
    "ai_pro_dongusu": (True, _ai_pro_dongusu, ("interrupted", None), ("interrupted", "uyku")),
    "ai_pro_baslayamadi": (True, _ai_pro_baslayamadi, ("interrupted", None), ("interrupted", "uyku")),
    "ai_devralma": (False, _ai_devralma, ("interrupted", None), ("interrupted", "uyku")),
}


def _yoldan_kapat(d, yol, paketler, bobin=1):
    """`paketler`: karta giden (sürüş mü, kaç sn önce). Dönen: satır, seansın süresi (sn), bobin koşusunun süresi (sn)."""
    from pemf_backend.session import coil_run_tracker

    ai_pro, kapat, *_ = KAPANIS_YOLLARI[yol]
    if ai_pro:
        _ai_pro_yap(d, UYKU_SN if paketler[-1] == (True, UYKU_SN) else 0.4)
    coil_run_tracker._begin_coil_run_govde(
        bobin, 50.0, 20.0, 0.0, 5.0, "stm", _baslangic=(time.time() - (time.monotonic() - d.bas), d.bas)
    )
    for run, once in paketler:
        d.yaz(run, once=once)
    kapat(d)
    satir, sure = d.kapanis()
    with d.db._get_connection() as c:
        kosu = c.execute("SELECT duration_seconds FROM session_coil_runs WHERE session_id = ?", (d.sid,)).fetchone()[0]
    print(
        f"\nOLCUM {yol}: {satir['session_status']} · {satir['durdurma_nedeni']} · seans {sure:.1f} sn · koşu {kosu:.1f} sn"
    )
    return satir, sure, kosu


@pytest.mark.parametrize("yol", KAPANIS_YOLLARI)
def test_KRITIK_V4_kesme_olayindan_ONCE_kapanan_seansin_kaydi_KARTIN_kestigi_an(duzen, yol):
    """Kart uykuda kesti; uyanışta kesme olayı işlenmeden seansı bu yol kapattı. Süre, bitiş ve bobin koşusu kartın kestiği ana dek."""
    satir, sure, kosu = _yoldan_kapat(duzen, yol, [(True, UYKU_SN)])
    assert sure == pytest.approx(4.5, abs=0.5), "kayıt uykuyu da sürüş saydı"
    assert kosu == pytest.approx(4.5, abs=0.5), "bobin koşusu uykuyu da sürüş saydı"
    assert satir["duration_minutes"] == 0
    assert (satir["session_status"], satir["durdurma_nedeni"]) == KAPANIS_YOLLARI[yol][3]
    assert not any("tamamlandı" in m for m, _t in duzen.bildirimler), "yarıda kesilen seansa «tamamlandı» haberi gitti"


@pytest.mark.parametrize(
    "durum", ["kesintisiz", "duraklatilmis", "onceki_seansin_kesintisi", "okunamadi", "STOP_yazilamadi"]
)
@pytest.mark.parametrize("yol", KAPANIS_YOLLARI)
def test_KARSIT_V4_kartin_kesmedigi_seansin_kaydi_AYNEN(duzen, monkeypatch, yol, durum):
    """STOP_yazilamadi: kart ancak durdurmadan SONRA, STOP'u alamadığı için kendisi kesti → olağan durdurma."""
    from pemf_backend.device import liveness_guard

    d = duzen
    paketler = {
        "duraklatilmis": [(True, UYKU_SN), (False, UYKU_SN - 0.4)],
        "onceki_seansin_kesintisi": [(True, 90.0), (False, 80.0)],
        "okunamadi": [(True, UYKU_SN)],
    }.get(durum, [(True, 0.4)])
    if durum == "okunamadi":

        def _patlar(_bas):
            raise RuntimeError("okunamadı")

        d.hw.core.kart_kesintisi = _patlar
    elif durum == "STOP_yazilamadi":

        def _stop_gitmedi(*_a, **_k):
            monkeypatch.setattr(liveness_guard, "_saat", lambda: time.monotonic() + 3.0)
            return True

        d.hw.stop_all_coils = d.hw.update_coil = _stop_gitmedi
    ai_pro = KAPANIS_YOLLARI[yol][0]
    satir, sure, kosu = _yoldan_kapat(d, yol, paketler)
    _durdurma_aninda(d, sure)
    _durdurma_aninda(d, kosu)
    if not (ai_pro and durum == "okunamadi"):  # AI Pro muhasebesi uykuyu kendisi düşer (Y776)
        assert satir["duration_minutes"] == 1
        assert (satir["session_status"], satir["durdurma_nedeni"]) == KAPANIS_YOLLARI[yol][2]
    if yol == "sure_bekcisi_olaysiz":
        assert any("tamamlandı" in m for m, _t in d.bildirimler), "süresi dolan seansın haberi kayboldu"


@pytest.mark.parametrize(
    "yol", [y for y in KAPANIS_YOLLARI if y != "ai_devralma"]
)  # devralmada bobinler yeni seansa geçer
def test_KRITIK_V4_kesinti_yalniz_STOPtan_SONRA_okunur(duzen, yol):
    """Okuma takılsa ya da hata verse STOP çoktan gitmiştir."""
    d, okumalar = duzen, []
    gercek_oku, gercek_stop, gercek_bobin = d.core.kart_kesintisi, d.hw.stop_all_coils, d.hw.update_coil
    stoplar: list = []
    d.hw.stop_all_coils = lambda: (stoplar.append(1), gercek_stop())[1]
    d.hw.update_coil = lambda *a, **k: (stoplar.append(1), gercek_bobin(*a, **k))[1]
    d.hw.core.kart_kesintisi = lambda bas: (okumalar.append(len(stoplar)), gercek_oku(bas))[1]
    _yoldan_kapat(d, yol, [(True, UYKU_SN)])
    assert okumalar and min(okumalar) >= 1, "kesinti STOP'tan önce okundu"


@pytest.mark.parametrize("yol, bobin", [(y, 1) for y in KAPANIS_YOLLARI if y != "ai_devralma"] + [("acil_durdur", 2)])
def test_KARSIT_V4_kart_durdurmadan_SONRA_keserse_kesinti_SAYILMAZ(duzen, monkeypatch, yol, bobin):
    """STOP yazılamadı ve kapanış uzadı: kart, durdurma isteğinden sonra ama kayıt kapanmadan önce kendisi kesti → olağan durdurma."""
    d, kesti, kosu_bitisleri = duzen, [], []

    def _stop_gitmedi(*_a, **_k):
        an = time.monotonic()
        while time.monotonic() <= an:  # saatin sonraki adımı (≤ 16 ms): kesme durdurma isteğiyle aynı ana düşmesin
            pass
        kesti.append(time.monotonic())
        return True

    d.hw.stop_all_coils = d.hw.update_coil = _stop_gitmedi
    d.hw.core.kart_kesintisi = lambda _bas: (kesti[0], UYKU_SN) if kesti else None
    gercek = d.api._finish_coil_run
    monkeypatch.setattr(
        d.api, "_finish_coil_run", lambda c, **k: (kosu_bitisleri.append(k.get("bitis_mono")), gercek(c, **k))[1]
    )
    satir, _sure, _kosu = _yoldan_kapat(d, yol, [(True, 0.4)], bobin=bobin)  # 2 = seans dışında çalıştırılan bobin
    assert kesti and set(kosu_bitisleri) <= {None}, "bobin koşusu durdurmadan sonraki kesmeye bağlandı"
    assert (satir["session_status"], satir["durdurma_nedeni"]) == KAPANIS_YOLLARI[yol][2]
    if yol == "sure_bekcisi_olaysiz":
        assert any("tamamlandı" in m for m, _t in d.bildirimler), "süresi dolan seansın haberi kayboldu"


def test_KRITIK_V4_kesme_olayinin_bildirdigi_an_ortak_okuma_BOS_olsa_da_KORUNUR(duzen):
    """USB kopuşu canlılık kesiğini kaldırınca okuma boş döner; seansın ve seans dışı bobinin kaydı yine olayın verdiği anda biter."""
    d = duzen
    d.hw.core.kart_kesintisi = lambda _bas: None
    with d.api._session_lock:
        d.api._active_session["kart_surus_bitti_mono"] = d.bas + 4.5
    _satir, sure, kosu = _yoldan_kapat(d, "acil_durdur", [(True, 0.4)], bobin=2)
    assert sure == pytest.approx(4.5, abs=0.5) and kosu == pytest.approx(4.5, abs=0.5)


@pytest.mark.parametrize("dakika", [1, 5])
@pytest.mark.parametrize(
    "sira",
    ["durdur", "durdur gonderici", "durdur kart", "durdur sure", "durdur kopus", "gonderici durdur", "kart durdur"],
)
def test_KRITIK_V4_uyanista_DURDUR_hangi_sirada_islenirse_islensin_kayit_AYNI(duzen, sira, dakika):
    d = duzen
    with d.api._session_lock:
        d.api._active_session["duration_minutes"] = dakika
    d.adimlar["durdur"] = lambda: _durdur(d)
    d.yaz(True, once=UYKU_SN)
    for adim in sira.split():
        d.adimlar[adim]()
    satir, sure = d.kapanis()
    assert satir["session_status"] == ("stopped" if sira.startswith("durdur") else _ACIL)
    assert satir["durdurma_nedeni"] == "uyku" and sure == pytest.approx(4.5, abs=0.5)


@pytest.mark.parametrize("yol", ["durdur", "servis_kapandi"])
def test_V4_kisa_takilmada_neden_KART_ZAMAN_ASIMI_uyku_DEGIL(duzen, yol):
    satir, sure, kosu = _yoldan_kapat(duzen, yol, [(True, 6.0)])
    assert satir["durdurma_nedeni"] == "kart_zaman_asimi" and satir["session_status"] == KAPANIS_YOLLARI[yol][3][0]
    assert sure == pytest.approx(60.5, abs=0.5) and kosu == pytest.approx(60.5, abs=0.5)


def test_V4_seans_disinda_calistirilan_bobinin_kosusu_da_KARTIN_kestigi_an(duzen):
    from pemf_backend.session import coil_run_tracker

    _satir, _sure, kosu = _yoldan_kapat(duzen, "acil_durdur", [(True, UYKU_SN)], bobin=2)
    assert kosu == pytest.approx(4.5, abs=0.5)
    # satırı seans kapanışı da kapatır; koşu kapanışı hata verirse koşu bellekte açık kalır ve sonraki seansa sızar
    assert 2 not in coil_run_tracker._active_coil_runs, "koşu bellekte açık kaldı"


@pytest.mark.parametrize("sebep, durum", [("donanim-reddi", "HARDWARE_REJECTED"), ("iptal", "cancelled")])
def test_KARSIT_V4_hic_surulmeyen_baslatmaya_kesinti_nedeni_YAZILMAZ(duzen, sebep, durum):
    d = duzen
    d.yaz(True, once=UYKU_SN)
    d.api._seansi_geri_al(sebep)
    satir, _sure = d.kapanis()
    assert (satir["session_status"], satir["durdurma_nedeni"]) == (durum, None)


@pytest.mark.parametrize("olcum", [False, True])
def test_KRITIK_V4_uyanista_program_OLURSE_acilista_kurtarilan_kayit_uykuyu_SAYMAZ(duzen, monkeypatch, olcum):
    """Uyanınca sensör döngüsü kesme olayından önce koştu, sonra program öldü: son görülme damgası ve dakikalık ölçüm kanıt sayılır."""
    from pemf_backend.session import last_seen

    d = duzen
    last_seen.reset()
    d.db.set_session_parameter(d.sid, last_seen.PARAMETER, f"{time.time() - 62.0:.1f}", "epoch")  # uykudan hemen önce
    bas = time.localtime(time.time() - 65.0)
    with d.db._get_connection() as c:
        c.execute(
            "UPDATE treatment_sessions SET session_date = ?, start_time = ? WHERE id = ?",
            (time.strftime("%Y-%m-%d", bas), time.strftime("%H:%M:%S", bas), d.sid),
        )
        c.commit()
    d.yaz(True, once=UYKU_SN)
    if olcum:
        with d.api._minute_acc_lock:
            d.api._minute_acc[1] = {
                "n": 1,
                "b_sum": 1.0,
                "b_n": 1,
                "t_sum": 0.0,
                "i_sum": 0.0,
                "freq": 50,
                "duty": 20,
                "phase": 0,
            }
    bir_tur_kos(d.api._sensor_persistence_loop, dakika_atla=olcum)
    with monkeypatch.context() as m:  # program 10 dk sonra yeniden açıldı
        m.setattr(time, "time", lambda simdi=time.time() + 600.0: simdi)
        d.db.recover_stale_active_sessions(max_age_hours=0)
    ayrinti = d.db.get_session_details(d.sid)
    d.api._minute_acc.clear()
    assert ayrinti["session_status"] == "ABORTED_DUE_TO_POWER"
    sure = ayrinti["ended_epoch"] - (time.time() - 65.0)
    print(f"\nOLCUM acilis olcum={olcum}: seans {sure:.1f} sn")
    assert sure == pytest.approx(3.0, abs=1.0), "kurtarılan kayıt uykuyu da sürüş saydı"


# ── Tek bobinin durdurulması: seans sürer (ya da çoktan bitmiştir), yalnız o bobinin koşusu kapanır ──────────────────────────────
def _tekil(hiz, basla):
    return lambda api, bobin: asyncio.run(api.control_single_coil(bobin, api.CoilControlPayload(freq=hiz, start=basla)))


def _toplu(hiz, basla):
    return lambda api, bobin: asyncio.run(
        api.control_batch_coils(api.BatchCoilPayload(coil_ids=[bobin], freq=hiz, start=basla))
    )


def _toplu_bobine_0hz(api, bobin):
    p = api.BobinParametresi(coil_id=bobin, frequency=0.0, duty=20.0, phase=0.0)
    asyncio.run(api.control_batch_coils(api.BatchCoilPayload(coil_ids=[bobin], bobin_parametreleri=[p])))


def _sure_kapagi(api, bobin):
    api._bobin_suresi_doldu([bobin])
    for t in [t for t in threading.enumerate() if t.name == "sure-kapagi-kayit"]:
        t.join(10)


#: yol → (kapanış, seans hâlâ sürüyor mu)
TEK_BOBIN_YOLLARI = {
    "tekil": (_tekil(50.0, False), True),
    "tekil_seans_bittikten_sonra": (_tekil(50.0, False), False),
    "tekil_0hz": (_tekil(0.0, True), True),
    "toplu": (_toplu(50.0, False), True),
    "toplu_0hz": (_toplu(0.0, True), True),
    "toplu_bobine_0hz": (_toplu_bobine_0hz, True),
    "bobinin_suresi_doldu": (_sure_kapagi, True),
    "seanssiz_durdur": (lambda api, _bobin: api._seanssiz_durdur(), False),
}


def _kosuyu_ac(d, bobin, once=65.0):
    from pemf_backend.session import coil_run_tracker

    coil_run_tracker._begin_coil_run_govde(
        bobin, 50.0, 20.0, 0.0, 5.0, "stm", _baslangic=(time.time() - once, time.monotonic() - once)
    )


def _tek_bobini_durdur(d, yol, paketler, bobin=1):
    """Dönen: bobin koşusunun süresi (sn) ve seansın hâlâ sürüp sürmediği."""
    from pemf_backend.common import off_loop_write
    from pemf_backend.session import coil_run_tracker

    durdur, seans_suruyor = TEK_BOBIN_YOLLARI[yol]
    _kosuyu_ac(d, bobin)
    if not seans_suruyor:
        with d.api._session_lock:
            d.api._active_session.clear()
            d.api._active_session["is_active"] = False
    for run, once in paketler:
        d.yaz(run, once=once)
    durdur(d.api, bobin)
    assert off_loop_write.bosalt(30), "kayıt kuyruğu boşalmadı"
    assert bobin not in coil_run_tracker._active_coil_runs, "koşu bellekte açık kaldı"
    with d.db._get_connection() as c:
        kosu = c.execute("SELECT duration_seconds FROM session_coil_runs WHERE session_id = ?", (d.sid,)).fetchone()[0]
    return kosu, bool(d.api._active_session.get("is_active"))


@pytest.mark.parametrize("yol", TEK_BOBIN_YOLLARI)
def test_KRITIK_tek_bobin_durdurulunca_kosu_KARTIN_kestigi_anda_biter(duzen, yol):
    """Uyanıştan sonraki ilk yarım saniyede (kesme olayı işlenmeden) yalnız o bobin durduruldu: koşu uykuyu sürüş saymaz, seans sürer."""
    kosu, suruyor = _tek_bobini_durdur(duzen, yol, [(True, UYKU_SN)])
    assert kosu == pytest.approx(4.5, abs=0.5), "bobin koşusu uykuyu da sürüş saydı"
    assert suruyor is TEK_BOBIN_YOLLARI[yol][1]


@pytest.mark.parametrize("durum", ["kesintisiz", "duraklatilmis", "okunamadi"])
@pytest.mark.parametrize("yol", TEK_BOBIN_YOLLARI)
def test_KARSIT_tek_bobin_kart_kesmediyse_kosu_DURDURMA_aninda_biter(duzen, monkeypatch, yol, durum):
    d = duzen
    if durum == "okunamadi":

        def _patlar(_bas):
            raise RuntimeError("okunamadı")

        d.hw.core.kart_kesintisi = _patlar
    paketler = {"duraklatilmis": [(True, UYKU_SN), (False, UYKU_SN - 0.4)], "okunamadi": [(True, UYKU_SN)]}
    kosu, _suruyor = _tek_bobini_durdur(d, yol, paketler.get(durum, [(True, 0.4)]))
    _durdurma_aninda(d, kosu)


def test_KARSIT_kosudan_ONCEKI_kesinti_ve_ESP_bobini_kosuyu_KISALTMAZ(duzen):
    """Kesinti bu koşu başlamadan önceyse ona ait değildir; kartın sürmediği bobin (8) kartın kesmesiyle durmaz."""
    d, kapananlar = duzen, []
    d.hw.core.kart_kesintisi = lambda bas: (time.monotonic() - 30.0, 20.0) if time.monotonic() - 30.0 >= bas else None
    _kosuyu_ac(d, 2, once=10.0)
    _kosuyu_ac(d, 8, once=65.0)
    gercek = d.api._finish_coil_run
    d.api._finish_coil_run = lambda c, **k: (kapananlar.append((c, k["bitis_mono"])), gercek(c, **k))[1]
    try:
        for bobin in (2, 8):
            d.api._bobin_kosusunu_kapat(bobin)
    finally:
        d.api._finish_coil_run = gercek
    assert kapananlar == [(2, None), (8, None)]


@pytest.mark.parametrize("yol", ["tekil", "toplu", "seanssiz_durdur"])
def test_KRITIK_tek_bobinde_kesinti_STOPtan_SONRA_okunur(duzen, yol):
    d, okumalar, stoplar = duzen, [], []
    gercek_oku, gercek_stop, gercek_bobin = d.core.kart_kesintisi, d.hw.stop_all_coils, d.hw.update_coil
    d.hw.stop_all_coils = lambda: (stoplar.append(1), gercek_stop())[1]
    d.hw.update_coil = lambda *a, **k: (stoplar.append(1), gercek_bobin(*a, **k))[1]
    d.hw.core.kart_kesintisi = lambda bas: (okumalar.append(len(stoplar)), gercek_oku(bas))[1]
    _tek_bobini_durdur(d, yol, [(True, UYKU_SN)])
    assert okumalar and min(okumalar) >= 1, "kesinti STOP'tan önce okundu"


def test_KRITIK_onceki_seanstan_kalan_kosu_yeni_seans_baslarken_KARTIN_kestigi_anda_biter(duzen):
    """Seans bitti, kapsamı dışındaki bobin sürmeye devam etti, bilgisayar uyudu; yeni seans başlarken açık koşu kapatılır."""
    from pemf_backend.common import off_loop_write

    d = duzen
    _kosuyu_ac(d, 3)
    with d.api._session_lock:
        d.api._active_session.clear()
        d.api._active_session["is_active"] = False
    d.yaz(True, once=UYKU_SN)
    kapananlar: list = []
    gercek = d.api._finish_coil_run
    d.api._finish_coil_run = lambda c, **k: (kapananlar.append((c, k.get("bitis_mono"))), gercek(c, **k))[1]
    try:
        try:
            istek = d.api.SessionStartPayload(frequency=50.0, duty=20.0, duration_minutes=1, coil_ids=[1])
            asyncio.run(d.api.start_session(istek, None))
        except d.api.HTTPException:
            pass  # sahte kart sürmeyi teyit etmez; ölçülen, ondan önce kapatılan koşudur
    finally:
        d.api._finish_coil_run = gercek
    assert off_loop_write.bosalt(30)
    kesti = dict(kapananlar)[3]
    assert kesti is not None and time.monotonic() - kesti == pytest.approx(UYKU_SN - 1.5, abs=1.0)


def test_KARSIT_suresi_dolan_kosunun_yerine_yenisi_basladiysa_o_KAPANMAZ(duzen):
    from pemf_backend.common import off_loop_write
    from pemf_backend.session import coil_run_tracker

    _kosuyu_ac(duzen, 1)
    surmekte = coil_run_tracker._active_coil_runs[1]
    duzen.api._bobin_kosusunu_kapat(1, only_run_id=surmekte + 1)
    assert off_loop_write.bosalt(30)
    assert coil_run_tracker._active_coil_runs.get(1) == surmekte
    duzen.api._bobin_kosusunu_kapat(1, only_run_id=surmekte)
    assert off_loop_write.bosalt(30)
    assert 1 not in coil_run_tracker._active_coil_runs
