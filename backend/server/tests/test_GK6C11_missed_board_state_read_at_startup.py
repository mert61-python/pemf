# -*- coding: utf-8 -*-
# Author: mertaygn, cglrgrkn
"""GK6 YENİ-C11 — kart, olay dinleyicileri kaydolmadan bağlanırsa durumu açılışta çekirdekten okunur.

ÖLÇÜLEN KUSUR (T25, açılış 21 sn): takılı ama yazılımı uyumsuz kartta `hardware.stm.connected` ve `hardware.stm.uyum`, dinleyicilerden önce
yayınlanıp kaçıyordu. Ekran "Cihaz bulunamadı. USB kablosunu kontrol edin" diyor, kırmızı uyumsuzluk bandı hiç çıkmıyordu; uyumsuz kart
`STM_OK` göndermediği için sonradan da düzelmiyordu.

Kapı: GERÇEK `HeadlessCore` satır işleyicisi (banner → uyum kararı) → GERÇEK `backend_service._wire_api_server` → GERÇEK `live_state`.
"""

from __future__ import annotations

import copy
import logging
import threading

import pytest
from pemf_backend import backend_service as bs

from pemf_testkit.time_limit import DUZENEK_SN

#: Eski paket biçimli kart (uyumsuz) ve bugünkü kart (uyumlu).
_UYUMSUZ = "-> STM_READY: DDS v2.3 (6-ch KARMA uni=0x60 + HW_SYNC@PB1)"


@pytest.fixture
def ortam(monkeypatch, tmp_path):
    import pemf_backend.event_bus as eb
    import pemf_backend.headless_core as hcm
    from pemf_backend.api import api_server as api
    from pemf_backend.common.simple_signal import SimpleSignal
    from pemf_backend.device import estop_latch
    from pemf_backend.device import live_state as ls

    yayinlar: list = []
    monkeypatch.setattr(ls, "_ws_broadcast_sync", lambda m: yayinlar.append(copy.deepcopy(m)))
    monkeypatch.setattr(estop_latch, "kalicilik_kur", lambda _yol: None)
    bus = eb.EventBus()
    monkeypatch.setattr(eb, "_event_bus_instance", bus)
    monkeypatch.setattr(api, "_event_bus_registered", False)
    monkeypatch.setattr(api.state, "core", api.state.core)
    monkeypatch.setattr(api.state, "hardware", api.state.hardware)
    monkeypatch.setitem(ls._live_state, "stm", "warning")
    monkeypatch.setitem(ls._live_state, "stmUyum", None)
    monkeypatch.setitem(ls._live_state, "coils", copy.deepcopy(ls._live_state["coils"]))

    core = hcm.HeadlessCore.__new__(hcm.HeadlessCore)
    core.app_data_dir = str(tmp_path)
    core.logger = logging.getLogger("test-gk6c11")
    core.event_bus = bus
    core._stm_state_lock = threading.RLock()
    core.stm_is_connected = False
    core.stm_kimlik = None
    core.stm_uyumlu = None
    core.stm_uyumsuzluk_sebebi = ""
    core.stm_uyum_kodu = None
    core.stm_connected_signal = SimpleSignal()
    core.stm_connected_signal.connect(core._on_stm_connected_slot)
    yield type("O", (), {"core": core, "api": api, "ls": ls, "yayinlar": yayinlar})
    hw = api.state.hardware
    if hw is not None and getattr(hw, "core", None) is core:
        hw.stop()
        if getattr(hw, "_keep_alive_thread", None) is not None:
            hw._keep_alive_thread.join(timeout=DUZENEK_SN)


def _ekran(o) -> tuple:
    a = o.ls._build_ws_snapshot() if hasattr(o.ls, "_build_ws_snapshot") else o.ls._live_state
    return a["stm"], a["stmUyum"]


def test_KRITIK_uyumsuz_kart_dinleyicilerden_ONCE_baglanirsa_uyumsuzluk_gorunur(ortam):
    """Olaylar kaçtı → bağlantı "online", bant metni ve kodu dolu; kart bir daha hiçbir şey göndermese de."""
    o = ortam
    o.core._handle_stm_line(_UYUMSUZ, None)
    assert o.core.stm_is_connected is True and o.core.stm_uyumlu is False, "aparat: kart bagli ve uyumsuz olmali"
    assert _ekran(o) == ("warning", None), "aparat: olaylar kacmis olmali"
    bs._wire_api_server(o.core)
    stm, uyum = _ekran(o)
    assert stm == "online"
    assert uyum["uyumlu"] is False and uyum["kod"] == o.core.stm_uyum_kodu and uyum["mesaj"]
    assert uyum["ayrinti"] == o.core.stm_uyumsuzluk_sebebi and uyum["surum"] == "DDS v2.3"


def test_KRITIK_acilista_okunan_durum_olayla_gelenle_AYNI(ortam):
    """Aynı kart dinleyicilerden SONRA bağlansaydı yazılacak durum neyse o yazılır (iki yol ayrışmaz)."""
    o = ortam
    o.core._handle_stm_line(_UYUMSUZ, None)
    bs._wire_api_server(o.core)
    acilista = _ekran(o)
    o.ls._live_state["stmUyum"] = None
    o.core.stm_uyum_kodu = None  # karar değişmiş sayılsın → olay yeniden yayınlanır
    o.core._stm_uyumu_hesapla("banner")
    assert _ekran(o) == acilista


def test_kart_hic_baglanmadiysa_hicbir_sey_yazilmaz(ortam):
    """Kart yok → durum "warning" kalır, uyum bilinmiyor, istemciye yayın gitmez."""
    o = ortam
    bs._wire_api_server(o.core)
    assert _ekran(o) == ("warning", None)
    assert [y["type"] for y in o.yayinlar if y["type"] in ("stm_status", "stm_uyum")] == []


def test_kart_baglanip_KOPTUYSA_bagli_gorunmez(ortam):
    """Dinleyiciler kaydolmadan bağlanıp çıkan kart "online" yazılmaz; son bilinen uyum kararı kalır (olay yolundaki gibi)."""
    o = ortam
    o.core._handle_stm_line(_UYUMSUZ, None)
    o.core._set_stm_connected(False)
    bs._wire_api_server(o.core)
    assert o.ls._live_state["stm"] == "warning"


def test_KRITIK_okuma_surerken_verilen_yeni_karar_ESKISIYLE_ezilmez(ortam, monkeypatch):
    """Karar, okuma ile yazma arasında değişmeye kalkarsa bekler ve SON yazan o olur."""
    o = ortam
    o.core._handle_stm_line(_UYUMSUZ, None)
    asil, isler = o.ls.stm_uyum_yaz, []

    def _araya_gir(veri):
        if not isler:
            t = threading.Thread(
                target=o.core._handle_stm_line,
                args=("-> STM_READY: DDS v2.7 (7-ch KARMA uni=0x60 + HW_SYNC@PB1)", None),
            )
            isler.append(t)
            t.start()
            t.join(timeout=0.3)  # kilit tutulduğu için burada BİTEMEZ
        return asil(veri)

    monkeypatch.setattr(o.ls, "stm_uyum_yaz", _araya_gir)
    bs._wire_api_server(o.core)
    isler[0].join(timeout=DUZENEK_SN)
    assert o.ls._live_state["stmUyum"]["surum"] == "DDS v2.7" == o.core.stm_uyum_surum


def test_okuma_hata_verirse_acilis_DUSMEZ(ortam, monkeypatch, caplog):
    """Canlı durum yazılamazsa ERROR + iz; API bağlantısı yine tamamlanır."""
    o = ortam
    o.core._handle_stm_line(_UYUMSUZ, None)
    monkeypatch.setattr(o.ls, "stm_uyum_yaz", lambda _v: (_ for _ in ()).throw(RuntimeError("yazilamadi")))
    with caplog.at_level(logging.ERROR):
        assert bs._wire_api_server(o.core) is o.api
    assert any("kacirilan STM durumu okunamadi" in r.getMessage() and r.exc_info for r in caplog.records)
