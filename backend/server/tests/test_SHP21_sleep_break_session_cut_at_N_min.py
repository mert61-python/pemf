# -*- coding: utf-8 -*-
"""SHP-21 (R243 D:G2a · Y554) — uykudan / donmadan uyanınca operatöre "Seans N. dakikada kesildi" denir; kayıtta neden "uyku".

ÖLÇÜLEN KUSUR (istem 135 DY1 olay 3 + DY2 9 / 9): süreç 90 sn donunca kart 1,49 sn'de durdu (güvenli), uyanışta seans mandalla kapandı
ama ileti teknikti ("STM32 watchdog zaman aşımı — seans güvenlik için durduruldu"); uyku / kaçıncı dakika yok, kayıtta neden "kart güvenlik
zaman aşımı". İSTENEN: kartın kestiği boşluk uyku sınıfındaysa (≥ 10 sn — yük boşlukları DY1 / DY2'de en çok 5,7 sn) ileti "Seans N.
dakikada kesildi — bilgisayar uykuya geçti ya da yanıt vermedi; kart bobinleri güvenle durdurdu", kayıt "Acil Durduruldu (bilgisayar
uykuya geçti / yanıt vermedi)", olay `session.sleep_interrupted` TEK kaynak (G6 bildirimi buna abone olur; hasta adı TAŞIMAZ). Mandal
nedeni (`stm_watchdog_timeout`) ve STOP zinciri AYNEN.

GERÇEK zincir (D1.03 düzeni): taze EventBus + `_handle_backend_event` → `estop-…` iş parçacığı → `_emergency_stop_all` →
`_finalize_session_db` → tmp tedavi DB'si.
"""

from __future__ import annotations

import time

import pytest

from pemf_testkit.shared.stm_reject_watchdog_stop_session import _estop_bekle, ortam  # noqa: F401


@pytest.fixture(autouse=True)
def _mandal_temiz():
    from pemf_backend.device import estop_latch

    estop_latch.sifirla("test-izolasyon")
    yield
    estop_latch.sifirla("test-izolasyon")


def _seans(api, db, once_sn=400.0, bobinler=(1,)):
    sid = db.start_session(treatment_mode="Manuel", target_condition="test", patient_name="Pamuk")
    mono = time.monotonic() - once_sn
    with api._session_lock:
        api._active_session.clear()
        api._active_session.update(
            {
                "is_active": True,
                "session_id": "shp21",
                "coil_ids": list(bobinler),
                "db_session_id": sid,
                "started_epoch": time.time() - once_sn,
                "start_mono": mono,
            }
        )
    return sid, mono


def _olaylari_dinle():
    import pemf_backend.event_bus as eb

    gelen: list = []
    assert eb.subscribe("session.*", lambda e: gelen.append((e.event_type, e.data)), "test.shp21")
    return gelen


def _bekle(kosul, sure=5.0):
    bitis = time.monotonic() + sure
    while time.monotonic() < bitis and not kosul():
        time.sleep(0.02)
    return kosul()


def _watchdog(veri):
    import pemf_backend.event_bus as eb
    from pemf_backend.api import api_server

    assert eb.publish("hardware.stm.watchdog_timeout", veri) is True
    # yükte STOP iş parçacığı sayımdan ÖNCE bitebilir (INC-D32: olay aynı iş parçacığında yayınlanır) — kanıt: karta giden STOP
    assert _estop_bekle() or api_server.state.hardware.stop_all, "STOP yolu hiç başlamadı"


def _satir(db, sid):
    from pemf_backend.common import off_loop_write

    assert off_loop_write.bosalt(30), "kayıt kuyruğu 30 sn'de boşalmadı"  # yükte kapanış bekleme süresini aşabilir
    return {s["id"]: s for s in db.get_session_history()}[sid]


def test_KRITIK_SHP21_uyku_bosluğu_SEANS_N_DAKIKADA_KESILDI_kayit_uyku_tek_olay(ortam):  # noqa: F811
    from pemf_backend.database.treatment_history_db import SEANS_DURUMU_ACIL_DURDURMA
    from pemf_backend.device import estop_latch
    from pemf_backend.session.session_status import durum_etiketi

    api, db, hw, bildirimler = ortam
    gelen = _olaylari_dinle()
    sid, mono = _seans(api, db, once_sn=400.0)
    # kart son RUN'dan 1,5 sn sonra durdu: seansın 311,5. sn'si → 6. dakika
    _watchdog({"message": "Watchdog Timeout", "bosluk_ms": 90_000, "surus_bitti_mono": mono + 311.5})
    metinler = [m for m, _t in bildirimler]
    assert any("Seans 6. dakikada kesildi" in m and "uykuya geçti" in m for m in metinler), metinler
    assert not any("bilgisayardan sinyal alamadı — seans" in m for m in metinler), "genel ileti hâlâ gidiyor"
    satir = _satir(db, sid)
    assert satir["session_status"] == SEANS_DURUMU_ACIL_DURDURMA
    assert satir["durdurma_nedeni"] == "uyku"
    assert durum_etiketi(satir["session_status"], "uyku") == "Acil Durduruldu (bilgisayar uykuya geçti / yanıt vermedi)"
    assert _bekle(lambda: gelen), "session.sleep_interrupted olayı yayınlanmadı (G6 bildirimi tek kaynak)"
    assert len(gelen) == 1
    tur, veri = gelen[0]
    assert tur == "session.sleep_interrupted"
    assert veri["dakika"] == 6 and veri["bosluk_ms"] == 90_000 and veri["db_session_id"] == sid
    assert "Pamuk" not in repr(veri), "olay hasta adı taşıyor (kilit ekranı bildirimi)"
    assert estop_latch.mandalli_mi(), "mandal kurulmadı"
    with api._session_lock:
        assert "kesinti_uyku" not in api._active_session, "uyku işareti oturum durumunda kaldı (sonraki seansa sızar)"


def test_SHP21_bitis_ani_YOKSA_dakika_simdiden(ortam):  # noqa: F811
    api, db, hw, bildirimler = ortam
    _seans(api, db, once_sn=125.0)
    _watchdog({"message": "Watchdog Timeout", "bosluk_ms": 30_000})
    assert any("Seans 3. dakikada kesildi" in m for m, _t in bildirimler), bildirimler


def test_SHP21_ilk_dakikada_kesilen_seans_1_dakika_0_DEGIL(ortam):  # noqa: F811
    api, db, hw, bildirimler = ortam
    _sid, mono = _seans(api, db, once_sn=40.0)
    _watchdog({"message": "Watchdog Timeout", "bosluk_ms": 20_000, "surus_bitti_mono": mono + 12.0})
    assert any("Seans 1. dakikada kesildi" in m for m, _t in bildirimler), bildirimler


def test_SHP21_baslangic_ani_YOKSA_eski_ileti_neden_kart_zaman_asimi(ortam):  # noqa: F811
    api, db, hw, bildirimler = ortam
    sid, _mono = _seans(api, db)
    with api._session_lock:
        api._active_session.pop("start_mono")
    gelen = _olaylari_dinle()
    _watchdog({"message": "Watchdog Timeout", "bosluk_ms": 90_000})
    assert any("bilgisayardan sinyal alamadı — seans güvenlik için durduruldu" in m for m, _t in bildirimler)
    assert _satir(db, sid)["durdurma_nedeni"] == "kart_zaman_asimi"
    time.sleep(0.2)
    assert gelen == []


@pytest.mark.parametrize("bosluk", [1_600, 5_700, 9_999, None, "90000", True])
def test_KARSIT_SHP21_YUK_boslugu_ya_da_alan_yok_ESKI_ileti_neden_kart_zaman_asimi_olay_yok(ortam, bosluk):  # noqa: F811
    api, db, hw, bildirimler = ortam
    gelen = _olaylari_dinle()
    sid, mono = _seans(api, db)
    veri = {"message": "Watchdog Timeout", "surus_bitti_mono": mono + 300.0}
    if bosluk is not None:
        veri["bosluk_ms"] = bosluk
    _watchdog(veri)
    metinler = [m for m, _t in bildirimler]
    assert any("bilgisayardan sinyal alamadı — seans güvenlik için durduruldu" in m for m in metinler), metinler
    assert not any("dakikada kesildi" in m for m in metinler)
    assert _satir(db, sid)["durdurma_nedeni"] == "kart_zaman_asimi"
    time.sleep(0.2)
    assert gelen == []


def test_KARSIT_SHP21_SEANS_YOKKEN_uyku_seanssiz_ileti_olay_yok(ortam):  # noqa: F811
    api, db, hw, bildirimler = ortam
    gelen = _olaylari_dinle()
    with api._session_lock:
        api._active_session.clear()
        api._active_session.update({"is_active": False})
    import pemf_backend.event_bus as eb

    assert eb.publish("hardware.stm.watchdog_timeout", {"message": "Watchdog Timeout", "bosluk_ms": 90_000}) is True
    assert _bekle(lambda: bildirimler)
    assert any("aktif seans yoktu" in m for m, _t in bildirimler), bildirimler
    time.sleep(0.2)
    assert gelen == []


def test_SHP21_uyku_isareti_YALNIZ_watchdog_kapanisinda_operator_acil_durdurunda_neden_AYNEN(ortam):  # noqa: F811
    """Watchdog dalı uyku işaretini koydu ama STOP başka yoldan (operatör) geldiyse neden operatörünkü kalır."""
    api, db, hw, _b = ortam
    sid, _mono = _seans(api, db)
    with api._session_lock:
        api._active_session["kesinti_uyku"] = True
    api._emergency_stop_all("manual")
    assert _satir(db, sid)["durdurma_nedeni"] == "operator_acil"


def test_SHP21_neden_eslemesi_ve_iki_dilde_katalog():
    from pemf_backend.api import api_server as api
    from pemf_backend.common import translate as ceviri
    from pemf_backend.session.session_status import DURDURMA_NEDENLERI

    assert api._acil_durdurma_nedeni("acil-durdurma:stm_watchdog_uyku") == "uyku"
    assert DURDURMA_NEDENLERI["uyku"] == "seans.durdurmaNedeni.uyku"
    assert ceviri.t("seans.durdurmaNedeni.uyku", dil="en") == "computer went to sleep / stopped responding"
    en = ceviri.t("bildirim.uykuSeansKesildi", dil="en", dakika=6)
    assert en.startswith("⚠️ Session interrupted at minute 6") and "sleep" in en and "safely" in en


def test_KRITIK_SHP21_olay_YAYINLANAMAZSA_bildirim_ve_STOP_yine_gider(ortam, monkeypatch):  # noqa: F811
    import pemf_backend.event_bus as eb

    api, db, hw, bildirimler = ortam
    sid, mono = _seans(api, db)
    asil = eb.publish

    def _secici(tur, veri, **kw):
        if tur == "session.sleep_interrupted":
            raise RuntimeError("veriyolu patladı")
        return asil(tur, veri, **kw)

    monkeypatch.setattr(eb, "publish", _secici)
    _watchdog({"message": "Watchdog Timeout", "bosluk_ms": 90_000, "surus_bitti_mono": mono + 300.0})
    assert any("dakikada kesildi" in m for m, _t in bildirimler)
    assert _satir(db, sid)["durdurma_nedeni"] == "uyku", "olay hatası STOP / kapanışı durdurdu"


def test_KRITIK_INCD32_uyku_olayi_ACIL_DURDURDAN_SONRA_ve_yayincinin_is_parcaciginda_DEGIL(ortam, monkeypatch):  # noqa: F811
    """INC-D-32 (erken inceleme D-G2a G2a-3): `session.sleep_interrupted` watchdog dalında `_emergency_stop_async`'ten ÖNCE ve
    senkron yayınlanıyordu → G6 aboneliği (K-d15) yayıncının (HWSender / okuyucu) iş parçacığında koşup ACİL DURDUR'u bekletebilirdi.
    İSTENEN: olay ACİL DURDUR başlatıldıktan SONRA, ayrı iş parçacığında; yavaş abone watchdog işleyicisini bekletmez."""
    import threading

    import pemf_backend.event_bus as eb

    api, db, hw, bildirimler = ortam
    sira: list = []
    asil_estop = api._emergency_stop_async
    monkeypatch.setattr(
        api, "_emergency_stop_async", lambda *a, **k: (sira.append(("estop", None)), asil_estop(*a, **k))[1]
    )

    def _yavas_abone(e):
        sira.append(("olay", threading.get_ident()))
        time.sleep(2.0)

    assert eb.subscribe("session.sleep_interrupted", _yavas_abone, "test.incd32")
    sid, mono = _seans(api, db, once_sn=400.0)
    yayinci = threading.get_ident()
    t0 = time.monotonic()
    assert eb.publish(
        "hardware.stm.watchdog_timeout",
        {"message": "Watchdog Timeout", "bosluk_ms": 90_000, "surus_bitti_mono": mono + 300.0},
    )
    gecen = time.monotonic() - t0
    assert _bekle(lambda: any(t == "olay" for t, _ in sira), 5.0), "uyku olayı yayınlanmadı"
    assert [t for t, _ in sira][:2] == ["estop", "olay"], f"olay ACİL DURDUR'dan ÖNCE yayınlandı: {sira}"
    assert [i for t, i in sira if t == "olay"][0] != yayinci, (
        "abone yayıncının (HWSender / okuyucu) iş parçacığında koştu"
    )
    assert gecen < 1.0, f"yavaş abone watchdog işleyicisini {gecen:.2f} sn bekletti"
    assert _estop_bekle()


def test_INCD32_is_parcacigi_ACILAMAZSA_olay_yine_yayinlanir_STOP_suruyor(ortam, monkeypatch):  # noqa: F811
    import threading

    api, db, hw, bildirimler = ortam
    gelen = _olaylari_dinle()
    gercek = threading.Thread

    class _Acilmaz(gercek):
        def start(self):
            if str(self.name).startswith("shp21-"):
                raise RuntimeError("can't start new thread")
            return super().start()

    monkeypatch.setattr(threading, "Thread", _Acilmaz)
    sid, mono = _seans(api, db)
    _watchdog({"message": "Watchdog Timeout", "bosluk_ms": 90_000, "surus_bitti_mono": mono + 300.0})
    assert _bekle(lambda: gelen), "iş parçacığı açılamayınca uyku olayı hiç yayınlanmadı"
    assert [t for t, _ in gelen] == ["session.sleep_interrupted"]
    assert _satir(db, sid)["durdurma_nedeni"] == "uyku"
