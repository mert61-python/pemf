# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""MT1 (istem 67 · Y326) A2 — `POST /api/hardware/emergency_stop` + `estop_mandali/sifirla` (api_server) mutasyon testinde HAYATTA
KALAN gerçek test açıkları (cosmic-ray 8.9.0, `DENETIM\\araclar\\mutasyon`).

🔴 ÖLÇÜLEN (28-11):
  1. `_emergency_stop_all(…, kalici: bool = True)` varsayılanı `False` YAŞADI. Elle ACİL DURDUR ucu ve STM kopma / watchdog yolu
     (`_emergency_stop_async`) `kalici`yı VERMEDEN çağırır → mutantla elle durdurma "boşta kapanış" gibi işlenir: mandal arayüze
     ALARM değil nötr satır (`bostaKapanis: true`) olarak gider, diske YAZILMAZ (Y46: yeniden başlatmada geri gelmez) ve kart
     reddi / yanıtsızlığı operatöre BİLDİRİLMEZ. Hiçbir test elle durdurmanın kalıcılığını / alarmını sınamıyordu (yalnız
     `kapanis_durdur`un boşta kolu sınanıyordu).
  2. Sıfırla'nın yazımı 2 sn'de bitmeyince (asılı disk, B-1.1) giden bildirim: `yol_dahil=True` → `False` ve `(mesajlar or {})` →
     `(mesajlar and {})` YAŞADI — kimlikli bildirim dosya YOLUNU söylemez, İngilizce arayüze Türkçe metin gider.
  3. Y45: `_y45_mandal_kur` boştayken `return False` → `True` (kart çıkıp takılınca "kuruldu") ve kopma ↔ bekçi bildirim metni
     seçimi (`==` → `!=`) YAŞADI.
  4. Sıfırla sonrası canlı durum (`if not _aktif` → `if _aktif`: seans sürerken "Sistem Hazır" yazılır / seanssızken "Acil Durdurma"
     kalır) ve 2 sn yazım bütçesi (1,0 / 3,0) YAŞADI.
Eşdeğerler `esdeger.json`'da: günlük `exc_info` bayrakları · iş parçacıklarının `daemon` bayrağı (yalnız süreç çıkışında bekleme) ·
`sifirla(_kim or "operator")` → `and` (`sifirlayan` alanını OKUYAN YOK; denetim izi `_kim`i ayrıca yazar).
"""

from __future__ import annotations

import concurrent.futures as cf
import json
import time
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from pemf_testkit.time_limit import DUZENEK_SN
from pemf_testkit.topology import TUM_STM


@pytest.fixture
def ortam(monkeypatch, tmp_path):
    from pemf_backend.api import api_server as api
    from pemf_backend.device import estop_latch, live_state

    bildirimler: list = []
    yayinlar: list = []
    kart = {"yanit": "kabul"}

    class _SahteHC:
        @property
        def coils_state(self):
            return {b: {"is_running": False} for b in TUM_STM}

        def stop_all_coils(self):
            return True

        def update_coil(self, *a, **k):
            return True

    def _push(mesaj, seviye="info", *a, **k):
        bildirimler.append((mesaj, seviye, dict(live_state._BILDIRIM_MESAJLARI.get(None) or {})))

    monkeypatch.setattr(api.state, "hardware", _SahteHC())
    monkeypatch.setattr(api, "_mqtt_publish", lambda *_a, **_k: False)
    monkeypatch.setattr(api, "_estop_cloud_mirror", lambda *a, **k: None)
    monkeypatch.setattr(api, "_ws_broadcast_sync", yayinlar.append)
    monkeypatch.setattr(live_state, "_ws_broadcast_sync", yayinlar.append)
    monkeypatch.setattr(api, "_push_notification", _push)
    monkeypatch.setattr(api, "_stm_stop_kart_yaniti", lambda *_a, **_k: kart["yanit"])
    with api._session_lock:
        api._active_session.clear()
    with live_state._live_state_lock:
        live_state._live_state["estopTeyit"] = None
    estop_latch.sifirla("test")
    yol = tmp_path / "estop_mandali.json"
    estop_latch.kalicilik_kur(yol)
    c = TestClient(api.app, client=("127.0.0.1", 51262))
    yield SimpleNamespace(
        api=api, mandal=estop_latch, bildirimler=bildirimler, yayinlar=yayinlar, kart=kart, c=c, yol=yol
    )
    estop_latch.kalicilik_kapat()
    estop_latch.sifirla("test")
    with api._session_lock:
        api._active_session.clear()
    with live_state._live_state_lock:
        live_state._live_state["estopTeyit"] = None


def _son_mandal(o):
    v = [m["data"] for m in o.yayinlar if m.get("type") == "estop_mandali"]
    return v[-1] if v else None


def _diskte_kurulu(o, sure: float = 5.0) -> bool:
    son = time.monotonic() + sure
    while time.monotonic() < son:
        try:
            if json.loads(o.yol.read_text(encoding="utf-8")).get("aktif") is True:
                return True
        except (OSError, ValueError):
            pass
        time.sleep(0.02)
    return False


@pytest.mark.parametrize("kart_yaniti", ["red", "yanitsiz"])
def test_KRITIK_MT1_A2_ELLE_acil_durdur_mandali_ALARMDIR_diske_YAZILIR_kart_sorunu_BILDIRILIR(ortam, kart_yaniti):
    o = ortam
    o.kart["yanit"] = kart_yaniti
    r = o.c.post("/api/hardware/emergency_stop")
    assert r.status_code == 200, r.text
    assert o.mandal.mandalli_mi() is True
    d = o.mandal.durum()
    assert d["aktif"] is True and d["bostaKapanis"] is False, f"elle ACİL DURDUR 'boşta kapanış' gibi işlendi: {d}"
    assert _diskte_kurulu(o), "Y46: elle ACİL DURDUR mandalı diske yazılmadı (yeniden başlatmada geri gelmez)"
    hatalar = [m for m, seviye, _ in o.bildirimler if seviye == "error" and m.startswith("⛔")]
    assert hatalar, f"kart {kart_yaniti}: operatöre ALARM bildirimi gitmedi: {o.bildirimler}"


def test_KRITIK_MT1_A2_STM_kopmasi_yolu_da_KALICI_mandal_kurar(ortam):
    o = ortam
    o.api._emergency_stop_async("stm_baglanti_kaybi", "STM bağlantı kaybı")  # kendi daemon iş parçacığında koşar
    assert _diskte_kurulu(o), "STM kopması / watchdog yolunun mandalı diske yazılmadı"
    assert o.mandal.durum()["bostaKapanis"] is False


def test_MT1_A2_sifirla_yazimi_BITMEZSE_bildirim_IKI_DILDE_yol_GUNLUKTE(ortam, monkeypatch, caplog):
    o = ortam
    o.mandal.mandalla("manual")
    asili: cf.Future = cf.Future()  # hiç tamamlanmayan yazım (asılı disk)
    monkeypatch.setattr(o.mandal, "diske_yaz_ayri_is_parcaciginda", lambda: asili)
    r = o.c.post("/api/hardware/estop_mandali/sifirla", json={"onay": True})
    assert r.status_code == 200, r.text
    uyari = [(m, dil) for m, seviye, dil in o.bildirimler if seviye == "error" and m.startswith("⚠️")]
    assert uyari, f"yazım bitmediği halde bildirim yok: {o.bildirimler}"
    mesaj, diller = uyari[-1]
    assert o.yol.name not in mesaj and str(o.yol) in caplog.text, "Y849: yol ekranda değil günlükte"
    assert set(diller) >= {"tr", "en"} and diller["en"] != diller["tr"], f"EN bildirim Türkçe kaldı: {diller}"
    assert "still running" in diller["en"] and o.yol.name not in diller["en"]


@pytest.mark.parametrize("calisiyor", [False, True])
def test_MT1_A2_Y45_mandali_YALNIZ_bobin_calisirken_kurulur_donus_DOGRU(ortam, monkeypatch, calisiyor):
    """`_y45_mandal_kur` dönüşü = "mandal bu çağrıyla kuruldu mu" (çağıran ona göre diske yazar / bildirir) — boştayken `return False`
    → `True` mutantı YAŞADI: kartın çıkıp takılması "mandal kuruldu" bildirimi ve disk yazımı üretirdi (Y45: boştayken KURULMAZ)."""
    o = ortam
    monkeypatch.setattr(o.api, "_herhangi_bobin_calisiyor", lambda: calisiyor)
    assert o.api._y45_mandal_kur("stm_disconnected") is calisiyor
    assert o.mandal.mandalli_mi() is calisiyor


@pytest.mark.parametrize(
    "neden,anahtar",
    [("stm_disconnected", "bildirim.mandalStmKopma"), ("stm_watchdog_timeout", "bildirim.mandalStmWatchdog")],
)
def test_MT1_A2_Y45_bildirimi_NEDENE_gore_kopma_ya_da_bekci(ortam, neden, anahtar):
    from pemf_backend.common import translate as ceviri

    o = ortam
    o.api._y45_mandal_sonrasi(neden)
    assert o.bildirimler, "Y45 sonrası operatöre bildirim gitmedi"
    mesaj, seviye, diller = o.bildirimler[-1]
    assert seviye == "error" and mesaj == ceviri.t(anahtar, dil="tr")
    assert diller.get("en") == ceviri.t(anahtar, dil="en")


@pytest.mark.parametrize("seans_var", [False, True])
def test_MT1_A2_sifirla_canli_durumu_YALNIZ_seans_YOKKEN_sistem_hazira_ceker(ortam, seans_var):
    from pemf_backend.device import live_state

    o = ortam
    o.mandal.mandalla("manual")
    with live_state._live_state_lock:
        live_state._live_state["activeTreatment"]["mode"] = "AI Pro · test" if seans_var else "Acil Durdurma"
    if seans_var:
        with o.api._session_lock:
            o.api._active_session.update(is_active=True, coil_ids=[1])
    r = o.c.post("/api/hardware/estop_mandali/sifirla", json={"onay": True})
    assert r.status_code == 200 and r.json()["mandalKuruluydu"] is True, r.text
    with live_state._live_state_lock:
        mod = live_state._live_state["activeTreatment"]["mode"]
    assert mod == ("AI Pro · test" if seans_var else "Sistem Hazır"), f"Sıfırla sonrası canlı durum yanlış: {mod!r}"


def test_MT1_A2_sifirla_yazim_butcesi_IKI_saniye(ortam, monkeypatch):
    """Y59 / B-1.1: Sıfırla mandal dosyası yazımını EN ÇOK 2 sn bekler (sonra "bitmedi" der) — süre sabiti hiçbir testte yoktu
    (1,0 / 3,0 mutantları YAŞADI). Zamanlamaya bağlı olmamak için `wait_for`'a verilen süre yakalanır."""
    import asyncio

    o = ortam
    o.mandal.mandalla("manual")
    sureler: list = []
    gercek = asyncio.wait_for

    async def _yakala(aw, timeout=None):
        sureler.append(timeout)
        return await gercek(aw, timeout)

    monkeypatch.setattr(o.api.asyncio, "wait_for", _yakala)
    r = o.c.post("/api/hardware/estop_mandali/sifirla", json={"onay": True})
    assert r.status_code == 200, r.text
    assert 2.0 in sureler, f"Sıfırla yazım beklemesi 2 sn değil: {sureler}"


def test_MT1_A2_sifirla_denetim_izi_OPERATORU_kaydeder(ortam, monkeypatch):
    """`_kim = cozumlenmis_operator(request, "") or ""` → `and ""` YAŞADI: Sıfırla'nın denetim izinde (append-only `session_events`)
    KİM sıfırladı alanı hep boş kalırdı (i3-F-6)."""
    from pemf_backend.security import auth

    o = ortam
    o.mandal.mandalla("manual")
    kayitlar: list = []

    class _DB:
        def record_session_event(self, sid, tur, payload=None, severity="info"):
            kayitlar.append((tur, payload))

    monkeypatch.setattr(auth, "cozumlenmis_operator", lambda request, varsayilan="": "vet_ayse")
    monkeypatch.setattr(o.api, "_get_treatment_db", lambda: _DB())
    r = o.c.post("/api/hardware/estop_mandali/sifirla", json={"onay": True})
    assert r.status_code == 200, r.text
    assert kayitlar and kayitlar[-1][0] == "estop_mandali_sifirlandi", kayitlar
    assert kayitlar[-1][1]["operator"] == "vet_ayse", kayitlar[-1]


@pytest.mark.parametrize("aktif", [False, True])
def test_KRITIK_MT1_A2_bostaki_acil_durdur_BITMIS_seansin_kaydina_DOKUNMAZ(ortam, monkeypatch, aktif):
    """`if _was_active and _db_sid` → `or` YAŞADI. Seans bitince (`is_active=False`) `db_session_id` `_active_session`da KALIR
    (bitiş yollarının çoğu yalnız bayrağı indirir) → mutantla boştayken basılan ACİL DURDUR bitmiş seansa "emergency_stop" olayı
    yazar ve onu "acil-durdurma" nedeniyle YENİDEN kapatır (geçmiş / KPI bozulur). Karşıt: aktif seansta ikisi de yapılır."""
    o = ortam
    olaylar: list = []
    kapanan: list = []

    class _DB:
        def record_session_event(self, sid, tur, payload=None, severity="info"):
            olaylar.append((sid, tur))

    monkeypatch.setattr(o.api, "_get_treatment_db", lambda: _DB())
    monkeypatch.setattr(o.api, "_finalize_session_db", lambda sid, *a, **k: kapanan.append(sid) or 0)
    with o.api._session_lock:
        o.api._active_session.update(is_active=aktif, db_session_id=123, coil_ids=[1], started_epoch=1.0)
    r = o.c.post("/api/hardware/emergency_stop")
    assert r.status_code == 200, r.text
    son = time.monotonic() + DUZENEK_SN
    while aktif and time.monotonic() < son and not kapanan:
        time.sleep(0.02)
    if aktif:
        assert (123, "emergency_stop") in olaylar and kapanan == [123], (olaylar, kapanan)
    else:
        time.sleep(0.3)
        assert (123, "emergency_stop") not in olaylar, f"bitmiş seansa acil durdurma olayı yazıldı: {olaylar}"
        assert 123 not in kapanan, "bitmiş seans acil-durdurma nedeniyle YENİDEN kapatıldı"


@pytest.mark.parametrize("puback", ["yeni", "hicbiri"])
def test_MT1_A2_ESP_STOP_IKI_konuya_emergency_ile_gider_onay_YALNIZ_yayin_gidince_izlenir(ortam, monkeypatch, puback):
    """ESP yolu (kodu korunur, Ö.4-Y7): STOP hem yeni (`pemf/coil/8/control`) hem eski (`pemf/esp32_8/command`) konuya
    `emergency: True` ile gider (eskisinde `True` → `False` YAŞADI); yayınlardan BİRİ gittiyse onay izlenir ve yanıt `success`
    (`ok or legacy_ok` → `and` / `not ok or …` YAŞADI); hiçbiri gitmezse izleme açılmaz, bekleyen onay kaydı silinir."""
    o = ortam
    yayinlar: list = []

    def _yayin(konu, yuk):
        yayinlar.append((konu, dict(yuk)))
        return puback == "yeni" and konu.startswith("pemf/coil/")

    monkeypatch.setattr(o.api, "_mqtt_publish", _yayin)
    izlenen: list = []
    monkeypatch.setattr(o.api, "_estop_ack_watch", lambda bobin, cid: izlenen.append((bobin, cid)))
    r = o.c.post("/api/hardware/emergency_stop")
    assert r.status_code == 200, r.text
    stop = [(k, y) for k, y in yayinlar if y.get("command") == "stop"]
    assert {k for k, _ in stop} == {"pemf/coil/8/control", "pemf/esp32_8/command"}, stop
    assert all(y["emergency"] is True for _, y in stop), stop
    son = time.monotonic() + DUZENEK_SN
    while puback == "yeni" and not izlenen and time.monotonic() < son:
        time.sleep(0.01)
    sonuc = {s["coilId"]: s["mqtt"] for s in r.json()["mqttResults"]}
    if puback == "yeni":
        assert [b for b, _ in izlenen] == [8], izlenen
        assert sonuc[8] == "success"
    else:
        time.sleep(0.2)
        assert izlenen == []
        assert sonuc[8] != "success"
        with o.api._pending_acks_lock:
            assert not [c for c in o.api._pending_acks if str(c).startswith("estop_8_")], o.api._pending_acks


def test_MT1_A2_acil_durdur_canli_durumda_SEKIZ_bobini_de_sifirlar(ortam):
    """`for idx in range(8)` → `range(7)` YAŞADI: 8. bobin canlı durumda "çalışıyor / duty" kalır, ekran yanlış gösterirdi."""
    from pemf_backend.device import live_state

    o = ortam
    with live_state._live_state_lock:
        for c in (live_state._live_state["coils"][i] for i in range(8)):
            c["running"] = True
            c["dutyCycle"] = 40.0
    r = o.c.post("/api/hardware/emergency_stop")
    assert r.status_code == 200, r.text
    with live_state._live_state_lock:
        kalan = [
            (c["id"], c["running"], c["dutyCycle"])
            for c in (live_state._live_state["coils"][i] for i in range(8))
            if c["running"] or c["dutyCycle"]
        ]
    assert kalan == [], f"acil durdurmadan sonra canlı durumda çalışan / duty'li bobin: {kalan}"
    yayilan = {m["coilId"] for m in o.yayinlar if m.get("type") == "coil_status"}
    assert yayilan >= set(range(1, 9)), yayilan
