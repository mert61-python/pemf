# Author: mertaygn, cglrgrkn
"""INC-D-52 (Y671 · D-G6a.md DG-1 / GY-1 / G6a-1 / G6a-2) — durdurma TEYİTSİZKEN zil ve telefon YANLIŞ GÜVENCE vermez.

SÖZLEŞME:
  · ACİL DURDUR kartça reddedildi / yanıtsız kaldı / porta yazılamadı / kart o an programlanıyor → telefona BLD-1 (Güvenlik) gider;
    'Acil durdurma uygulandı' (ACIL-DURDUR) yalnız `confirmed` iken — zilde de telefonda da.
  · Otomatik ACİL DURDUR (`_emergency_stop_async` → `_emergency_stop_all`) aynı uyarıyı verir; boştaki kapanış (Y226) sessiz kalır.
  · Süre bekçisi STOP'u teyit edemediyse '✅ Seans tamamlandı' DEMEZ (yalnız BLD-1).
  · Kapanış durdurması teyitsizse mandal iletisi 'bobinler durduruldu' DEMEZ.
  · Kart komut reddi seansı durdurduysa telefon da öğrenir (BLD-3, seans kesildi).
GERÇEK: api_server / live_state işlevleri ve uçları; sahte EN ALTTA — donanım nesnesi (`core` yazım / yanıt izi), MQTT, WS yakalayıcı.
"""

from __future__ import annotations

import copy
import threading
import time
from types import SimpleNamespace

import pytest


@pytest.fixture
def ortam(monkeypatch):
    from fastapi.testclient import TestClient
    from servers import api_server as a
    from servers import live_state as ls
    from servers.seans_alan_kaydi import SeansAlanKaydi
    from utils import estop_mandali

    yayin: list = []
    monkeypatch.setattr(ls, "_ws_broadcast_sync", lambda m, **k: yayin.append(copy.deepcopy(m)))
    monkeypatch.setattr(a, "_ws_broadcast_sync", lambda m, **k: yayin.append(copy.deepcopy(m)))
    monkeypatch.setattr(a, "_mqtt_publish", lambda t, p: False)  # ESP sökülü (varsayılan): yayın yok → `devre_disi`
    # Önceki testin açık bıraktığı alan kaydı burada kapanıp zile "CSV yazıldı" düşürmesin (ortak modül nesnesi).
    monkeypatch.setattr(a, "_seans_alan", SeansAlanKaydi())
    with a._session_lock:
        seans_once = dict(a._active_session)
        a._active_session.clear()
    with ls._live_state_lock:
        canli_once = copy.deepcopy(ls._live_state)
        ls._live_state["notifications"].clear()
    ls._son_bildirim.clear()
    ls._cihaz_son.clear()

    def donanim(yanit="kabul", yazildi=True, calisiyor=False):
        core = SimpleNamespace(
            hw_yazim_isareti=lambda: 1,
            hw_stop_sirasi_yazildi_bekle=lambda s, t: yazildi,
            hw_stop_yazildi_bekle=lambda i, t: yazildi,
            hw_stop_yaniti_bekle=lambda s, t: yanit,
        )
        hc = SimpleNamespace(
            core=core,
            son_stop_sirasi=lambda: 5,
            stop_all_coils=lambda *x, **k: True,
            update_coil=lambda *x, **k: True,
            coils_state={1: {"is_running": calisiyor}},
        )
        monkeypatch.setattr(a.state, "hardware", hc)

    def uc(yol, **k):
        with TestClient(a.app, client=("127.0.0.1", 50252)) as cl:
            yayin.clear()  # açılışın kendi iletileri ölçüme karışmaz
            return cl.post(yol, **k)

    try:
        yield SimpleNamespace(a=a, ls=ls, yayin=yayin, donanim=donanim, uc=uc, mp=monkeypatch)
    finally:
        with a._session_lock:
            a._active_session.clear()
            a._active_session.update(seans_once)
        with ls._live_state_lock:
            ls._live_state.clear()
            ls._live_state.update(canli_once)
        ls._son_bildirim.clear()
        ls._cihaz_son.clear()
        estop_mandali.sifirla("test")


def _cihaz(o):
    return [m["data"] for m in o.yayin if m.get("type") == "cihaz_bildirimi"]


def _zil(o):
    return [m["data"]["message"] for m in o.yayin if m.get("type") == "notification"]


KART_RED = "⛔ Cihaz kartı STOP komutunu reddetti — bobinler durmamış olabilir. Cihazın gücünü kesin ya da USB kablosunu çıkarın."
KART_YANITSIZ = "⛔ Cihaz kartı STOP komutuna yanıt vermedi — bobinler durmamış olabilir. Cihazın gücünü kesin ya da USB kablosunu çıkarın."
ULASMADI = (
    "⛔ ACİL DURDUR doğrulanamadı — STOP komutu cihaz kartına ulaşmamış olabilir, bobinler durmamış olabilir. "
    "Cihazın gücünü kesin ya da USB kablosunu çıkarın."
)
ULASMADI_EN = (
    "⛔ EMERGENCY STOP could not be verified — the STOP command may not have reached the device board, the coils may not have "
    "stopped. Cut the device's power or unplug the USB cable."
)
#: INC-D-77 (3): kart programlanırken USB'yi çekmek yazımı yarıda keser — uyarı AYNI kesinlikte, eylem yalnız gücü kesmek.
KART_YAZILIYOR = {
    "tr": "⛔ ACİL DURDUR doğrulanamadı — cihaz kartının yazılımı güncelleniyor, kart bu sırada STOP komutuna yanıt vermez; "
    "bobinler durmamış olabilir. Bobin çalışıyorsa cihazın gücünü kesin; USB kablosunu güncelleme bitene kadar çıkarmayın.",
    "en": "⛔ EMERGENCY STOP could not be verified — the device board's firmware is being updated and the board does not respond to "
    "the STOP command meanwhile; the coils may not have stopped. If a coil is running, cut the device's power; do not unplug the "
    "USB cable until the update finishes.",
}
KOLLAR = [
    pytest.param({"yanit": "red"}, KART_RED, id="kart-reddetti"),
    pytest.param({"yanit": "yanitsiz"}, KART_YANITSIZ, id="kart-yanitsiz"),
    pytest.param({"yazildi": False}, ULASMADI, id="porta-yazilamadi"),
]


@pytest.mark.parametrize(("kol", "metin"), KOLLAR)
def test_KRITIK_ACIL_DURDUR_ucu_TEYITSIZKEN_uygulandi_DEMEZ_telefona_BLD1(ortam, kol, metin):
    ortam.donanim(**kol)
    r = ortam.uc("/api/hardware/emergency_stop")
    assert r.status_code == 200 and r.json()["confirmed"] is False
    c = _cihaz(ortam)
    assert [(x["tur"], x["kanal"], x["duzey"]) for x in c] == [("BLD-1", "guvenlik", "error")], c
    assert c[0]["mesajlar"]["tr"] == metin
    assert _zil(ortam) == [metin], "teyitsizken zilde de 'Acil durdurma uygulandı' YOK"


def test_KRITIK_ACIL_DURDUR_ucu_TEYITLIYSE_uygulandi_der(ortam):
    ortam.donanim("kabul")
    r = ortam.uc("/api/hardware/emergency_stop")
    assert r.json()["confirmed"] is True
    assert [x["tur"] for x in _cihaz(ortam)] == ["ACIL-DURDUR"]
    assert _zil(ortam) == ["Acil durdurma uygulandı"]


def test_KRITIK_kart_PROGRAMLANIRKEN_yazilan_STOP_teyit_sayilmaz_BLD1(ortam):
    from utils import firmware_yakma_penceresi as fw

    ortam.donanim("kabul")
    ortam.mp.setattr(fw, "acik_mi", lambda: True)
    sonuc = ortam.a._emergency_stop_all("manual")
    assert sonuc["confirmed"] is False and sonuc["firmwareYakiliyor"] is True
    c = _cihaz(ortam)
    assert [x["tur"] for x in c] == ["BLD-1"] and c[0]["mesajlar"] == KART_YAZILIYOR


def test_KRITIK_yazma_penceresi_DISINDA_metin_USB_yi_cikarin_der(ortam):
    """KARŞIT: kart yazımı metni yalnız pencere açıkken; başka her teyitsizlikte güç VE USB yolu söylenir."""
    ortam.donanim(yazildi=False)
    ortam.a._emergency_stop_all("manual")
    assert [x["mesajlar"] for x in _cihaz(ortam)] == [{"tr": ULASMADI, "en": ULASMADI_EN}]


def test_KRITIK_ESP_ACIK_yayin_dusunce_STM_teyitli_olsa_da_BLD1(ortam):
    """INC-D-77 (9) TD-4: teyitsizlik iletisi koşulunun ESP yarısı. ESP söküldü (varsayılan kapalı); kodu duruyor, yeniden açılırsa susmasın."""
    ortam.donanim("kabul")
    ortam.mp.setattr(ortam.ls, "esp_etkin", lambda: True)
    ortam.mp.setattr(ortam.a, "_estop_cloud_mirror", lambda *x, **k: None)
    sonuc = ortam.a._emergency_stop_all("manual")
    assert sonuc["stmStopped"] is True and sonuc["confirmed"] is False
    assert [(x["tur"], x["mesajlar"]["tr"]) for x in _cihaz(ortam)] == [("BLD-1", ULASMADI)]


@pytest.mark.parametrize(("kol", "metin"), KOLLAR)
def test_KRITIK_OTOMATIK_acil_durdurma_teyitsizse_telefona_BLD1(ortam, kol, metin):
    """`_emergency_stop_async` (kopma / watchdog / kart reddi / ESP alarmı) ucu çağırmaz: uyarı `_emergency_stop_all`'dan doğar."""
    ortam.donanim(**kol)
    ortam.a._emergency_stop_async(reason="stm_watchdog_timeout", mode="STM Watchdog")
    son = time.monotonic() + 15
    while time.monotonic() < son and not _cihaz(ortam):
        time.sleep(0.02)
    c = _cihaz(ortam)
    assert [x["tur"] for x in c] == ["BLD-1"] and c[0]["mesajlar"]["tr"] == metin, c


@pytest.mark.parametrize(("kol", "metin"), KOLLAR)
def test_Y226_bosta_kapanis_durdurmasi_teyitsizse_de_ALARM_YOK(ortam, kol, metin):
    ortam.donanim(**kol)
    assert ortam.a._emergency_stop_all("uygulama_kapanisi", "Uygulama Kapanışı", False)["confirmed"] is False
    assert _cihaz(ortam) == [] and metin not in _zil(ortam)


def test_teyitsiz_bildirimi_PATLASA_da_acil_durdurma_sonucu_doner(ortam, caplog):
    ortam.donanim(yazildi=False)

    def _patla(*x, **k):
        raise ConnectionResetError("bildirim kanalı kapandı")

    ortam.mp.setattr(ortam.a, "_push_notification", _patla)
    sonuc = ortam.a._emergency_stop_all("manual")
    assert sonuc["confirmed"] is False and sonuc["stmStopped"] is False
    assert any("teyitsizlik bildirilemedi (durdurma tamam)" in r.getMessage() for r in caplog.records)


@pytest.mark.parametrize(
    ("kol", "turler", "ileti"),
    [
        ({"yanit": "kabul"}, ["BLD-3"], "bobinler durduruldu"),
        ({"yazildi": False}, ["BLD-1", "BLD-3"], None),
    ],
)
def test_KRITIK_seans_surerken_kapanis_teyitsizse_bobinler_durduruldu_DEMEZ(ortam, kol, turler, ileti):
    ortam.donanim(calisiyor=True, **kol)
    r = ortam.uc("/api/hardware/kapanis_durdur", json={"onay": True})
    assert r.status_code == 200 and r.json()["mandalKalici"] is True
    c = _cihaz(ortam)
    assert [x["tur"] for x in c] == turler, c
    son = c[-1]["mesajlar"]
    assert "ACİL DURDUR mandalı kuruldu" in son["tr"] and "EMERGENCY STOP latch was set" in son["en"]
    assert ("bobinler durduruldu" in son["tr"]) is bool(ileti)
    assert ("the coils were stopped" in son["en"]) is bool(ileti)


def _bekci_bir_tur(ortam):
    class _Dur(BaseException):
        pass

    ana, asil_uyu = threading.get_ident(), time.sleep

    def _uyu(s):  # yama iş parçacığına YEREL (D1.41)
        if threading.get_ident() == ana:
            raise _Dur
        return asil_uyu(s)

    a = ortam.a
    with a._session_lock:
        a._active_session.update(
            {
                "is_active": True,
                "session_id": "incd52",
                "coil_ids": [1, 2],
                "duration_minutes": 1,
                "start_mono": time.monotonic() - 61,
            }
        )
    ortam.mp.setattr(a, "_finalize_session_db", lambda *x, **k: None)
    ortam.mp.setattr(time, "sleep", _uyu)
    with pytest.raises(_Dur):
        a._session_duration_watchdog()


def test_KRITIK_sure_bekcisi_STOP_teyitsizse_seans_tamamlandi_DEMEZ(ortam):
    """GERÇEK `_stop_session_coils` (sahte `[]` DEĞİL): STOP porta yazılamadı → yalnız BLD-1; '✅ Seans tamamlandı' yok."""
    ortam.donanim(yazildi=False)
    _bekci_bir_tur(ortam)
    c = _cihaz(ortam)
    assert [x["tur"] for x in c] == ["BLD-1"], c
    assert "[1, 2]" in c[0]["mesajlar"]["tr"] and "DOĞRULANAMADI" in c[0]["mesajlar"]["tr"]
    assert not any("tamamlandı" in z for z in _zil(ortam)), _zil(ortam)
    assert ortam.a._active_session["is_active"] is False, "seans yine kapanır (yalnız ileti değişir)"


def test_sure_bekcisi_STOP_teyitliyse_seans_tamamlandi_der(ortam):
    ortam.donanim()
    _bekci_bir_tur(ortam)
    assert [x["tur"] for x in _cihaz(ortam)] == ["SEANS-BITTI"]


@pytest.mark.parametrize("ham", ["STM_NACK: CRC", "STM_NACK: RANGE coil=1 duty=90.0 kip=UNI tavan=50.0"])
def test_kart_reddi_seansi_durdurunca_telefon_BLD3_ogrenir(ortam, ham):
    a = ortam.a
    durdurma: list = []
    ortam.mp.setattr(a, "_emergency_stop_async", lambda **k: durdurma.append(k["reason"]))
    with a._session_lock:
        a._active_session.update({"is_active": True, "session_id": "red", "coil_ids": [1]})
    assert a._stm_red_aktif_seansi_durdur(ham) is True
    c = _cihaz(ortam)
    assert [(x["tur"], x["kanal"]) for x in c] == [("BLD-3", "guvenlik")], c
    assert durdurma == ["stm_komut_reddi"]
