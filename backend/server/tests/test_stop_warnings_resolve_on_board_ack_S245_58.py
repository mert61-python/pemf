# -*- coding: utf-8 -*-
"""2.4.5 #58 / #22 — kablo takılıp kilit açıldıktan sonra «bobinler durmamış olabilir» uyarısı ve kırmızı «Cihaz hazır» KALMAZ.

ÖLÇÜLEN KUSUR: kart çekilince yazılan uyarılar (durdurma doğrulanamadı · bağlantı koptu · kilit kuruldu) zilde hiç çözülmüyordu; kart geri
takılıp bütün çıkışların sıfır olduğunu bildirse ve operatör kilidi açsa da Ana Ekran okunmamış hata bildirimi yüzünden kırmızı kalıyordu.
KURAL (tek yer `live_state.uyarilari_coz`): «durmadı olabilir» uyarısı kartın GERÇEK tüm-sıfır yanıtıyla ya da teyitli ACİL DURDUR'la,
kopma / kilit uyarısı bunun yanında kilit AÇILINCA çözülür. Metin ve düzey değişmez (iz kalır); kanıtsız hiçbir uyarı düşmez."""

from __future__ import annotations

from types import SimpleNamespace

import pytest

ACIL = "bildirim.acilDurdurTeyitsiz"


@pytest.fixture
def o(monkeypatch):
    from pemf_backend.api import api_server as api
    from pemf_backend.common import translate as ceviri
    from pemf_backend.device import estop_latch
    from pemf_backend.device import live_state as ls

    yayin: list = []
    monkeypatch.setattr(ls, "_ws_broadcast_sync", yayin.append)
    monkeypatch.setattr(api, "_ws_broadcast_sync", yayin.append)
    monkeypatch.setattr(ls, "esp_etkin", lambda: False)
    monkeypatch.setitem(ls._live_state, "notifications", [])
    monkeypatch.setitem(ls._live_state, "estopTeyit", None)
    monkeypatch.setitem(ls._live_state, "stm", "online")
    monkeypatch.setattr(ls, "_cozum_bekleyen", {})
    estop_latch.sifirla("test-58")
    yayin.clear()

    def _yaz(anahtar, tur, olay=None, meta=None):
        ls._bildir(lambda d: ceviri.t(anahtar, dil=d), "error", meta=meta or ls.cihaz_meta(tur, olay=olay))

    def _olay(ad, **veri):
        api._handle_backend_event(SimpleNamespace(event_type=ad, data=veri))

    def _acik():
        """Ana Ekran'ın ölçütü (`DashboardScreen` hataBildirimi): okunmamış hata satırları — ilk sözcükleriyle."""
        return [
            n["message"] for n in ls._live_state["notifications"] if n["level"] == "error" and n.get("read") is not True
        ]

    yield SimpleNamespace(
        api=api, ls=ls, latch=estop_latch, yaz=_yaz, olay=_olay, acik=_acik, yayin=yayin, ceviri=ceviri
    )
    estop_latch.sifirla("test-58")


def _sifirla_ucu(o, monkeypatch):
    from fastapi.testclient import TestClient

    monkeypatch.setattr(o.api, "_get_treatment_db", lambda: SimpleNamespace(record_session_event=lambda *a, **k: 1))
    r = TestClient(o.api.app, client=("127.0.0.1", 52358)).post(
        "/api/hardware/estop_mandali/sifirla", json={"onay": True}
    )
    assert r.status_code == 200, r.text[:200]


def _kablo_cekildi(o):
    """Seans sürerken kablo çıktı: ürünün yazdığı üç uyarı + teyitsiz ACİL DURDUR durumu."""
    o.latch.mandalla("stm_disconnected")
    o.yaz("bildirim.mandalStmKopma", "BLD-3", "stm_disconnected")
    o.yaz("bildirim.stmKoptuSeansDurdu", "BLD-3", "stm_disconnected")
    o.ls.estop_teyidi_yaz(False, "estop", calisiyordu=True)
    o.yaz(ACIL, "", meta=o.api._estop_teyitsiz_meta("stm_disconnected"))
    assert len(o.acik()) == 3, "aparat: uyarı yazılmadı"


@pytest.mark.parametrize("once", ["kablo", "kilit"])
def test_KRITIK_58_kablo_takilip_kilit_acilinca_HIC_acik_uyari_kalmaz_sirasi_onemsiz(o, monkeypatch, once):
    _kablo_cekildi(o)
    adimlar = {
        "kablo": lambda: (o.olay("hardware.stm.connected"), o.olay("hardware.stm.stop_onayi", bobin_sayisi=7)),
        "kilit": lambda: _sifirla_ucu(o, monkeypatch),
    }
    adimlar[once]()
    assert o.acik(), f"yalnız {once} yetmemeliydi: kilit / kart kanıtı eksikken uyarı düştü"
    adimlar["kilit" if once == "kablo" else "kablo"]()
    assert o.acik() == [], f"uyarı kaldı → Ana Ekran kırmızı: {o.acik()}"
    assert o.ls._live_state["estopTeyit"]["teyitli"] is True
    son = [y for y in o.yayin if y["type"] == "snapshot"][-1]["data"]["notifications"]
    cozulen = [n for n in son if n.get("cozuldu")]
    assert len(cozulen) == 3, son
    assert all(n["read"] is True and n["level"] == "error" for n in cozulen), "düzey değişti: iz silinmez"
    assert any(n["message"] == o.ceviri.t(ACIL, dil="tr") for n in cozulen), "metin değişti"


def test_KRITIK_durma_uyarisi_kart_kanitiyla_kilit_ACILMADAN_duser_kilit_uyarisi_KALIR(o):
    _kablo_cekildi(o)
    o.olay("hardware.stm.stop_onayi", bobin_sayisi=7)
    assert o.acik() == [o.ceviri.t(a, dil="tr") for a in ("bildirim.stmKoptuSeansDurdu", "bildirim.mandalStmKopma")], (
        "kilit kapalıyken «Kilidi aç» uyarısı düştü ya da «durmadı olabilir» kaldı"
    )


def test_KARSIT_kanit_YOKKEN_uyari_dusmez_kablo_takilmasi_ya_da_kilit_yetmez(o, monkeypatch):
    _kablo_cekildi(o)
    once = o.acik()
    o.olay("hardware.stm.connected")
    _sifirla_ucu(o, monkeypatch)
    assert o.acik() == once, "kart bütün çıkışların sıfır olduğunu bildirmeden uyarı düştü"
    assert o.ls._live_state["estopTeyit"]["teyitli"] is False


def test_KARSIT_ESP_acikken_STM_yaniti_YETMEZ_teyitli_ACIL_DURDUR_yeter(o, monkeypatch):
    monkeypatch.setattr(o.ls, "esp_etkin", lambda: True)
    o.yaz(ACIL, "BLD-1")
    o.olay("hardware.stm.stop_onayi", bobin_sayisi=7)
    assert len(o.acik()) == 1, "ESP bobinleri STM yanıtıyla teyit edilmez (A-63)"
    o.ls.estop_teyidi_yaz(False, "estop")
    assert len(o.acik()) == 1
    o.ls.estop_teyidi_yaz(True, "estop")
    assert o.acik() == []


@pytest.mark.parametrize("sonra_yanit", [True, False])
def test_KRITIK_22_teyitli_ACIL_DURDUR_iletisi_kilit_acilinca_duser_once_DEGIL(o, monkeypatch, sonra_yanit):
    o.latch.mandalla("manual")
    o.yaz("bildirim.acilDurdurUygulandi", "ACIL-DURDUR")
    if (
        sonra_yanit
    ):  # teyit iletiden ÖNCE geldi (ileti yalnız teyitliyken yazılır) → sonradan yanıt gelmese de kilit yeter
        o.olay("hardware.stm.stop_onayi", bobin_sayisi=7)
    assert len(o.acik()) == 1, "kilit kapalıyken ACİL DURDUR iletisi düştü"
    _sifirla_ucu(o, monkeypatch)
    assert o.acik() == []


def test_KRITIK_uyku_kesintisi_zil_satiri_da_cozulur_telefon_IKINCI_kez_calmaz(o, monkeypatch):
    o.latch.mandalla("stm_watchdog_timeout")
    o.api._uyku_kesintisi_bildir(12, 60_000, None)
    assert len(o.acik()) == 1 and not [y for y in o.yayin if y["type"] == "cihaz_bildirimi"]
    o.olay("hardware.stm.stop_onayi", bobin_sayisi=7)
    _sifirla_ucu(o, monkeypatch)
    assert o.acik() == []


def test_KRITIK_ayni_uyari_yeniden_gelirse_COZULMUS_satira_karismaz(o):
    o.yaz(ACIL, "BLD-1")
    o.olay("hardware.stm.stop_onayi", bobin_sayisi=7)
    assert o.acik() == []
    o.yaz(ACIL, "BLD-1")  # 2 sn içinde AYNI metin: çözülmüş satırın sayacı değil YENİ uyarı
    assert len(o.acik()) == 1 and len(o.ls._live_state["notifications"]) == 2


def test_KRITIK_tekrar_birlesen_uyari_kaniti_YENIDEN_ister(o, monkeypatch):
    """Kopma uyarısı kanıtını aldı, kilit kapalı; aynı olay yeniden oldu (satır birleşir) → eski kanıt geçmez."""
    o.latch.mandalla("stm_disconnected")
    o.yaz("bildirim.mandalStmKopma", "BLD-3", "stm_disconnected")
    o.olay("hardware.stm.stop_onayi", bobin_sayisi=7)
    o.yaz("bildirim.mandalStmKopma", "BLD-3", "stm_disconnected")
    assert o.ls._live_state["notifications"][0]["tekrar"] == 2, "aparat: satır birleşmedi"
    _sifirla_ucu(o, monkeypatch)
    assert len(o.acik()) == 1, "ikinci kopmanın kanıtı yokken uyarı düştü"
    o.olay("hardware.stm.stop_onayi", bobin_sayisi=7)
    assert o.acik() == []


def test_KARSIT_baska_hatalar_ve_bilgi_satirlari_DOKUNULMAZ(o):
    from pemf_backend.device import live_state as ls

    o.yaz("bildirim.aiProDozUretmedi", "BLD-6")
    ls._push_notification("etiketsiz hata", "error")
    o.yaz(ACIL, "BLD-1")
    o.olay("hardware.stm.stop_onayi", bobin_sayisi=7)
    assert o.acik() == ["etiketsiz hata", o.ceviri.t("bildirim.aiProDozUretmedi", dil="tr")]
    o.yayin.clear()
    for _ in range(3):  # bekleyen yokken kartın her sıfır yanıtı boşuna yayın üretmez
        o.olay("hardware.stm.stop_onayi", bobin_sayisi=7)
    assert o.yayin == []


def test_zil_temizlenince_ve_50_sinirinda_bekleyen_KALMAZ(o):
    o.yaz(ACIL, "BLD-1")
    o.ls._live_state["notifications"].clear()
    o.yayin.clear()
    o.olay("hardware.stm.stop_onayi", bobin_sayisi=7)
    assert o.yayin == [] and o.ls._cozum_bekleyen == {}
    o.yaz(ACIL, "BLD-1")
    for i in range(55):
        o.ls._push_notification(f"bilgi {i}", "info")
    assert o.ls._cozum_bekleyen == {}, "listeden düşen satırın kaydı birikti"


def test_KRITIK_gercek_cekirdek_yeniden_baglanan_kartin_yaniti_uyariyi_dusurur(o, monkeypatch):
    """Uçtan uca satır yolu: el sıkışmanın yoklaması STOP'tur; kartın ona yanıtı çekirdekten geçip uyarıyı düşürür (ek STOP gerekmez)."""
    import logging
    import threading

    from pemf_backend.device.stm32_transport import DOGRULAMA_YOKLAMA_SAYISI, build_stm32_zero_duty_packet
    from pemf_backend.headless_core import HeadlessCore

    import tools.dev.stm32_simulator as sim

    assert DOGRULAMA_YOKLAMA_SAYISI >= 1 and not any(sim.decode_packet(build_stm32_zero_duty_packet())[0][0])
    cekirdek = HeadlessCore.__new__(HeadlessCore)
    cekirdek.logger = logging.getLogger("test-58")
    cekirdek._stm_state_lock = threading.RLock()
    cekirdek.stm_kimlik, cekirdek.stm_uyumlu, cekirdek.stm_uyumsuzluk_sebebi = None, None, ""
    cekirdek._set_stm_connected = lambda v: o.olay("hardware.stm.connected")
    cekirdek._publish_event = lambda ad, veri=None, **k: o.olay(ad, **(veri or {}))
    _kablo_cekildi(o)
    _sifirla_ucu(o, monkeypatch)
    sifir = "D=0,0,0,0,0,0,0 P=0,0,0,0,0,0,0 F=0,0,0,0,0,0,0 T=0,0,0,0,0,0,0"
    cekirdek._handle_stm_line("-> STM_OK: " + sifir.replace("D=0", "D=10", 1))
    assert len(o.acik()) == 3, "bir bobin sürülürken uyarı düştü"
    cekirdek._handle_stm_line("-> STM_OK: " + sifir)
    assert o.acik() == []
