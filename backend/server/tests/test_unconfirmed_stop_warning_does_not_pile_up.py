# Author: mertaygn, cglrgrkn
"""2.4.5 · YE-13 — kart takılı değilken ACİL DURDUR'a her basış Ana Ekran'a aynı kırmızı uyarıdan bir satır daha ekliyordu; dördü ekranı
dolduruyor, cihaz durumu ve düğmeler aşağıda kalıyordu. «Bobinler durmamış olabilir» kanıt gelene dek süren bir DURUMDUR: uyarı kalır, satırı
tektir ve en son basışın saatini taşır. Her basışın kaydı, yayını ve telefon bildirimi sürer."""

from types import SimpleNamespace

import pytest

from pemf_testkit.shared.stop_warning_rig import ACIL, o


@pytest.fixture
def clock(o, monkeypatch):
    """Basışlar 5 sn arayla: iki saniyelik çift ileti birleştirmesi (INC-D-46) karışmaz."""
    now = [100.0]
    monkeypatch.setattr(o.ls, "_bildirim_saati", lambda: now[0])
    monkeypatch.setattr(o.ls, "_son_bildirim", {})
    monkeypatch.setattr(o.ls, "_cihaz_son", {})

    def press(key=ACIL, reason="manual", seconds=5.0):
        now[0] += seconds
        o.yaz(key, "", meta=o.api._estop_teyitsiz_meta(reason))
        return o.ls._live_state["notifications"][0]

    return press


def _rows(o):
    return o.ls._live_state["notifications"]


def test_CRITICAL_pressing_again_keeps_one_row_that_is_new_and_unread(o, clock):
    first = dict(clock())
    second = clock()
    third = clock()
    assert [n["id"] for n in _rows(o)] == [third["id"]] and len(o.acik()) == 1
    assert first["id"] < second["id"] < third["id"] and third["tekrar"] == 3
    assert third["timestamp"] >= first["timestamp"] and "read" not in third
    assert third["message"] == o.ceviri.t(ACIL, dil="tr")


def test_CRITICAL_every_press_is_still_broadcast_and_reaches_the_phone(o, clock):
    for _ in range(3):
        clock()
    kinds = [m["type"] for m in o.yayin]
    assert kinds.count("notification") == 3 and kinds.count("cihaz_bildirimi") == 3
    snapshots = [m["data"]["notifications"] for m in o.yayin if m["type"] == "snapshot"]
    assert [len(s) for s in snapshots] == [1, 1]  # yenisi eskinin yerine geçtiği iki basışta


def test_unlocking_without_proof_does_not_open_a_second_row(o, clock):
    clock()
    o.latch.sifirla("test")
    o.ls.uyarilari_coz()
    clock()
    assert len(_rows(o)) == 1


def test_CRITICAL_after_the_board_proves_the_stop_a_new_press_is_a_new_row(o, clock):
    clock()
    o.ls.uyarilari_coz(durdu=True)
    clock()
    assert [n.get("cozuldu") is True for n in _rows(o)] == [False, True] and "tekrar" not in _rows(o)[0]


def test_another_sentence_and_a_second_cable_pull_keep_their_own_rows(o, clock):
    clock()
    clock("bildirim.acilDurdurKartYaziliyor")
    assert len(_rows(o)) == 2
    clock(reason="stm_disconnected")
    clock(reason="stm_disconnected")
    assert len(_rows(o)) == 4  # tek olayın iletileri arayüzde toplanır; ikinci çekiliş ayrı olaydır


def test_two_confirmed_stops_are_two_events(o, clock, monkeypatch):
    """«ACİL DURDUR uygulandı» durum değil olaydır: iki basış iki satır (INC-D-46)."""
    now = [900.0]
    monkeypatch.setattr(o.ls, "_bildirim_saati", lambda: now[0])
    for _ in range(2):
        now[0] += 5
        o.yaz("bildirim.acilDurdurUygulandi", "ACIL-DURDUR")
    assert len(_rows(o)) == 2 and "tekrar" not in _rows(o)[0]


def test_cleared_list_starts_again(o, clock):
    clock()
    _rows(o).clear()
    assert "tekrar" not in clock() and len(_rows(o)) == 1


def test_CRITICAL_real_endpoint_without_a_board(o, clock, monkeypatch):
    """Üç gerçek basış: ekranda tek uyarı, kilit kurulu, üç teyitsiz yanıt."""
    from fastapi.testclient import TestClient

    monkeypatch.setattr(o.api, "_get_treatment_db", lambda: SimpleNamespace(record_session_event=lambda *_a, **_k: 1))
    monkeypatch.setattr(o.api.state, "hardware", SimpleNamespace(stop_all_coils=lambda *_a, **_k: False))
    client = TestClient(o.api.app, client=("127.0.0.1", 52361))
    now = [500.0]
    monkeypatch.setattr(o.ls, "_bildirim_saati", lambda: now[0])
    for _ in range(3):
        now[0] += 5
        r = client.post("/api/hardware/emergency_stop")
        assert r.status_code == 200 and r.json()["confirmed"] is False
    assert o.latch.mandalli_mi() and len(o.acik()) == 1
