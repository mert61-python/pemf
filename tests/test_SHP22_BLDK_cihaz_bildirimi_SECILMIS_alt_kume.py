# Author: mertaygn, cglrgrkn
"""SHP-22 / BLD-K (Y554 · Y567 · istem 136 D:G6a) — TELEFON (cihaz) BİLDİRİMİ sunucu çekirdeği: zilin SEÇİLMİŞ alt kümesi.

SÖZLEŞME:
  · `_bildir(..., meta=cihaz_meta(tür))` → zil satırı (WS `notification`) + telefon iletisi (WS `cihaz_bildirimi`); meta'sız → YALNIZ zil.
    Meta `_BILDIRIM_META` contextvar'ıyla taşınır — `_push_notification(message, level)` 2 argümanlı imza DEĞİŞMEZ.
  · BLD-K "aynı olay 60 sn içinde TEK bildirim": aynı (tür, metin) 60 sn içinde → AYNI `kimlik`, `tekrar` artar (telefon değiştirir);
    zil yine AYRI satır (INC-D-46). Zilin ≤ 2 sn çift iletisi telefona İKİNCİ kez gitmez.
  · Yük YALNIZ kimlik / tür / kanal / düzey / iki dilli metin / tekrar / zaman: hasta adı / sahip / profil YOK (kilit ekranı).
  · I18NI-O.1: cihaz katmanı HİÇBİR koşulda fırlatmaz — `_bildir` STOP'tan ÖNCE koşan yollarda STOP yine tetiklenir.
  · K-d15: "seans kesildi (uyku)" telefon bildirimi TEK kaynak `session.sleep_interrupted` aboneliği (ayrı olay üretilmez).
  · BLD-5: "seansa 2 dk kaldı" seans başına EN ÇOK bir kez; ilk görüldüğünde zaten 2 dk içindeyse (kısa seans) hiç.
  · SHP-22 "seans bitti": süre bekçisi doğal bitişte zil + telefon (Seans kanalı).
GERÇEK: live_state / api_server işlevleri; sahte yalnız WS yayın yakalayıcı ve saat.
"""

from __future__ import annotations

import copy
import json
from types import SimpleNamespace

import pytest


@pytest.fixture
def ortam(monkeypatch):
    from servers import live_state as ls

    yayin: list = []
    saat = {"t": 5000.0}
    monkeypatch.setattr(ls, "_ws_broadcast_sync", lambda m, **k: yayin.append(copy.deepcopy(m)))
    monkeypatch.setattr(ls, "_bildirim_saati", lambda: saat["t"])
    with ls._live_state_lock:
        once_n = copy.deepcopy(ls._live_state["notifications"])
        once_p = copy.deepcopy(ls._live_state.get("patient"))
        ls._live_state["notifications"].clear()
    ls._son_bildirim.clear()
    ls._cihaz_son.clear()
    try:
        yield SimpleNamespace(ls=ls, yayin=yayin, saat=saat)
    finally:
        with ls._live_state_lock:
            ls._live_state["notifications"][:] = once_n
            ls._live_state["patient"] = once_p
        ls._son_bildirim.clear()
        ls._cihaz_son.clear()


def _cihaz(yayin):
    return [m["data"] for m in yayin if m.get("type") == "cihaz_bildirimi"]


def _zil(yayin):
    return [m["data"] for m in yayin if m.get("type") == "notification"]


def test_KRITIK_SHP22_meta_ile_zil_VE_telefon_meta_siz_YALNIZ_zil(ortam):
    from utils import ceviri

    ls = ortam.ls
    ls._bildir(lambda d: ceviri.t("bildirim.acilDurdurUygulandi", dil=d), "error", meta=ls.cihaz_meta("ACIL-DURDUR"))
    ls._bildir(lambda d: ceviri.t("bildirim.termalSogudu", dil=d, coil=3), "success")  # meta YOK → yalnız zil
    assert len(_zil(ortam.yayin)) == 2
    c = _cihaz(ortam.yayin)
    assert len(c) == 1, c
    assert c[0]["tur"] == "ACIL-DURDUR" and c[0]["kanal"] == "guvenlik" and c[0]["duzey"] == "error"
    assert c[0]["mesajlar"] == {"tr": "Acil durdurma uygulandı", "en": "Emergency stop applied"}
    assert c[0]["tekrar"] == 1 and c[0]["kimlik"]
    assert ls._BILDIRIM_META.get() is None, (
        "meta contextvar bildirimden sonra SIFIRLANMALI (sonraki bildirim telefona sızmaz)"
    )


def test_KRITIK_BLDK_hasta_adi_ve_profil_YUKTE_YOK_yalniz_izinli_alanlar(ortam):
    from servers import api_server as a

    ls = ortam.ls
    with ls._live_state_lock:
        ls._live_state["patient"] = {"name": "Pamuk", "species": "kedi", "breed": "tekir", "owner": "Ayşe Yılmaz"}
    a._bildir_teyitsiz_stop([3, 5], "sure doldu")
    c = _cihaz(ortam.yayin)
    assert len(c) == 1 and c[0]["tur"] == "BLD-1"
    assert set(c[0]) == {"kimlik", "tur", "kanal", "duzey", "mesajlar", "tekrar", "zaman"}
    duz = json.dumps(c[0], ensure_ascii=False)
    assert "Pamuk" not in duz and "Ayşe" not in duz and "Yılmaz" not in duz


def test_KRITIK_BLDK_ayni_olay_60_sn_icinde_TEK_telefon_bildirimi_zil_AYRI_satir(ortam):
    from utils import ceviri

    ls = ortam.ls
    m = ls.cihaz_meta("BLD-3")
    uret = lambda d: ceviri.t("bildirim.stmKoptuSeansDurdu", dil=d)  # noqa: E731
    ls._bildir(uret, "error", meta=m)
    ortam.saat["t"] += 40.0
    ls._bildir(uret, "error", meta=m)
    ortam.saat["t"] += 21.0  # ilk görülmeden 61 sn → pencere DOLDU
    ls._bildir(uret, "error", meta=m)
    c = _cihaz(ortam.yayin)
    assert [x["tekrar"] for x in c] == [1, 2, 1], c
    assert c[0]["kimlik"] == c[1]["kimlik"] != c[2]["kimlik"], (
        "60 sn içinde AYNI kimlik (telefon değiştirir), sonra YENİ"
    )
    assert len(_zil(ortam.yayin)) == 3, "zil her ayrı olayı ayrı satırla gösterir (INC-D-46)"


def test_BLDK_zilin_2_sn_cift_iletisi_telefona_IKINCI_kez_GITMEZ(ortam):
    from utils import ceviri

    ls = ortam.ls
    for _ in range(2):
        ls._bildir(
            lambda d: ceviri.t("bildirim.acilDurdurUygulandi", dil=d), "error", meta=ls.cihaz_meta("ACIL-DURDUR")
        )
    assert len(_cihaz(ortam.yayin)) == 1 and len(_zil(ortam.yayin)) == 1


def test_KRITIK_I18NI_O1_cihaz_katmani_FIRLATMAZ_STOP_yolu_surer(ortam, monkeypatch):
    """Cihaz yayını atsa da (`_ws_broadcast_sync` cihaz iletisinde patlar) `_bildir` döner, zil satırı eklenmiş kalır."""
    ls = ortam.ls

    def _patlak(m, **k):
        if m.get("type") == "cihaz_bildirimi":
            raise RuntimeError("ws yok")
        ortam.yayin.append(m)

    monkeypatch.setattr(ls, "_ws_broadcast_sync", _patlak)
    ls._bildir(
        lambda d: "Acil durdurma uygulandı" if d == "tr" else "Emergency stop applied",
        "error",
        meta=ls.cihaz_meta("BLD-1"),
    )
    assert len(_zil(ortam.yayin)) == 1
    ls.cihaz_bildirimi_yayinla(ls.cihaz_meta("BLD-1"), None, "error")  # bozuk metin → sessiz
    ls.cihaz_bildirimi_yayinla({"tur": "YOK"}, {"tr": "x"}, "error")  # bilinmeyen tür → sessiz
    ls.cihaz_bildirimi_yayinla(None, {"tr": "x"}, "error")
    ls.cihaz_bildirimi_yayinla(ls.cihaz_meta("BLD-1"), {"tr": ""}, "error")  # boş metin → sessiz
    assert _cihaz(ortam.yayin) == []
    with pytest.raises(KeyError):
        ls.cihaz_meta("YOK")


def test_cihaz_iletisi_EN_yoksa_TR_kullanir(ortam):
    ls = ortam.ls
    ls.cihaz_bildirimi_yayinla(ls.cihaz_meta("SEANS-BITTI"), {"tr": "Seans tamamlandı"}, "success")
    assert _cihaz(ortam.yayin)[0]["mesajlar"] == {"tr": "Seans tamamlandı", "en": "Seans tamamlandı"}
    assert _cihaz(ortam.yayin)[0]["kanal"] == "seans"


def test_KRITIK_Kd15_uyku_telefon_bildirimi_session_sleep_interrupted_ABONESINDEN(ortam, monkeypatch):
    from servers import api_server as a

    kayit: list = []
    monkeypatch.setattr(a, "_event_bus_registered", False)
    import event_bus

    monkeypatch.setattr(event_bus, "subscribe", lambda tur, fn, kimlik, **k: kayit.append((tur, fn)) or True)
    a._register_event_bus_handlers()
    abone = [fn for tur, fn in kayit if tur == "session.sleep_interrupted"]
    assert abone == [a._uyku_cihaz_bildirimi], kayit
    abone[0](SimpleNamespace(data={"dakika": 7, "bosluk_ms": 15000, "db_session_id": 3}))
    c = _cihaz(ortam.yayin)
    assert len(c) == 1 and c[0]["tur"] == "BLD-3" and c[0]["kanal"] == "guvenlik"
    assert "7. dakikada" in c[0]["mesajlar"]["tr"] and "minute 7" in c[0]["mesajlar"]["en"]
    assert _zil(ortam.yayin) == [], "abone ZİLE yazmaz (zil satırı `_uyku_kesintisi_bildir`te, STOP'tan önce)"
    a._uyku_cihaz_bildirimi(object())  # bozuk olay → fırlatmaz


def test_Kd15_zil_uyku_satiri_telefona_GITMEZ_tek_kaynak_abone(ortam):
    from servers import api_server as a

    a._uyku_kesintisi_bildir(4, 15000, 1)
    assert len(_zil(ortam.yayin)) == 1 and _cihaz(ortam.yayin) == []


def test_KRITIK_BLD5_iki_dakika_seans_basina_BIR_kez_kisa_seansta_HIC(ortam, monkeypatch):
    from servers import api_server as a

    simdi = {"t": 1000.0}
    import threading
    import time as _time

    ana, asil = threading.get_ident(), _time.monotonic
    # INC-D-53 (G6a-7): yama iş parçacığına YEREL — arkadaki bekçiler donmuş saat görmez.
    monkeypatch.setattr(_time, "monotonic", lambda: simdi["t"] if threading.get_ident() == ana else asil())
    a._iki_dakika_durumu.clear()
    uzun = {"session_id": "s1", "duration_minutes": 10, "start_mono": 1000.0}
    a._iki_dakika_denetle(uzun)  # ilk görüş: 10 dk kaldı
    simdi["t"] = 1000.0 + 7 * 60
    a._iki_dakika_denetle(uzun)  # 3 dk kaldı → yok
    assert _cihaz(ortam.yayin) == []
    simdi["t"] = 1000.0 + 8 * 60 + 1
    a._iki_dakika_denetle(uzun)  # 119 sn kaldı → BİR kez
    a._iki_dakika_denetle(uzun)
    c = _cihaz(ortam.yayin)
    assert len(c) == 1 and c[0]["tur"] == "BLD-5" and c[0]["kanal"] == "seans", c
    assert "2 dk" in c[0]["mesajlar"]["tr"] and "2 min" in c[0]["mesajlar"]["en"]
    kisa = {"session_id": "s2", "duration_minutes": 1, "start_mono": simdi["t"]}
    a._iki_dakika_denetle(kisa)
    simdi["t"] += 30
    a._iki_dakika_denetle(kisa)
    assert len(_cihaz(ortam.yayin)) == 1, "1 dk'lık seansta 2 dk bildirimi YOK"
    assert set(a._iki_dakika_durumu) == {"s2"}, "eski seansın durumu temizlenir"
    a._iki_dakika_denetle({})  # kimliksiz → sessiz
    a._iki_dakika_denetle({"session_id": "s3", "bitis_mono": "bozuk"})  # bozuk → fırlatmaz


def test_KRITIK_SHP22_seans_bitti_sure_bekcisi_dogal_bitiste_zil_ve_telefon(ortam, monkeypatch):
    from servers import api_server as a

    class _Dur(BaseException):
        pass

    import threading
    import time as _time

    ana, asil_uyu = threading.get_ident(), _time.sleep

    def _uyu(s):  # D1.41: yama iş parçacığına YEREL — öteki uyuyan iş parçacıkları (ESP onay bekçisi …) ölmez
        if threading.get_ident() == ana:
            raise _Dur
        return asil_uyu(s)

    monkeypatch.setattr(_time, "sleep", _uyu)
    monkeypatch.setattr(a, "_stop_session_coils", lambda coils, yetkiyi_kes=False: [])
    monkeypatch.setattr(a, "_finalize_session_db", lambda *x, **k: None)
    monkeypatch.setattr(a, "update_live_session_state", lambda **k: None)
    monkeypatch.setattr(a, "_ws_broadcast_sync", lambda m, **k: ortam.yayin.append(m))
    with a._session_lock:
        once = dict(a._active_session)
        a._active_session.clear()
        a._active_session.update(
            {"is_active": True, "session_id": "sb1", "duration_minutes": 1, "start_mono": _time.monotonic() - 61}
        )
    try:
        with pytest.raises(_Dur):
            a._session_duration_watchdog()
    finally:
        with a._session_lock:
            a._active_session.clear()
            a._active_session.update(once)
    c = _cihaz(ortam.yayin)
    assert [x["tur"] for x in c] == ["SEANS-BITTI"], c
    assert c[0]["mesajlar"] == {"tr": "✅ Seans tamamlandı (süre doldu)", "en": "✅ Session completed (time is up)"}
    assert any(z["message"] == "✅ Seans tamamlandı (süre doldu)" for z in _zil(ortam.yayin))


def test_KRITIK_SHP22_ACIL_DURDUR_ucu_telefona_guvenlik_kanalindan(ortam, monkeypatch):
    from fastapi.testclient import TestClient
    from servers import api_server as a

    hc = SimpleNamespace(
        core=SimpleNamespace(hw_yazim_isareti=lambda: (0, 0)),
        son_stop_sirasi=lambda: [],
        stop_all_coils=lambda *x, **k: True,
        coils_state={},
    )
    monkeypatch.setattr(a.state, "hardware", hc)
    monkeypatch.setattr(a, "_mqtt_publish", lambda t, p: True)
    monkeypatch.setattr(a, "_ws_broadcast_sync", lambda m, **k: ortam.yayin.append(m))
    with a._session_lock:
        seans_once = dict(a._active_session)
    try:
        with TestClient(a.app, client=("127.0.0.1", 50202)) as cl:
            assert cl.post("/api/hardware/emergency_stop").status_code == 200
    finally:
        with a._session_lock:
            a._active_session.clear()
            a._active_session.update(seans_once)
        from utils import estop_mandali

        estop_mandali.sifirla("test")
    c = _cihaz(ortam.yayin)
    assert [x["tur"] for x in c] == ["ACIL-DURDUR"] and c[0]["kanal"] == "guvenlik", c


def test_BLD7_kabin_sensoru_telefona_YALNIZ_seans_surerken(monkeypatch):
    from servers import api_server as a

    with a._session_lock:
        once = dict(a._active_session)
        a._active_session["is_active"] = True
    try:
        assert a._seans_suruyor() is True
        a._active_session["is_active"] = False
        assert a._seans_suruyor() is False
    finally:
        with a._session_lock:
            a._active_session.clear()
            a._active_session.update(once)
