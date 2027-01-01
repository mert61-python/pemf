# Author: mertaygn, cglrgrkn
"""2.4.5 · Y844 — hasta seçiliyken seans açmadan sürülen bobin de Geçmiş'e yazılır (`session/coil_record.py`).

Büyük deneme (YE-2): «Bobini başlat» hayvana doz veriyor, hiçbir kayda girmiyor, ekran da söylemiyordu. Gerçek uçlar, gerçek
`HardwareController`, gerçek tedavi veritabanı. İki yön ölçülür: her sürüş yazılır ve doğru nedenle kapanır · sürüş ve durdurma kaydı beklemez."""

import threading
import time
import types

import pytest
from pemf_backend.api import api_server as api
from pemf_backend.common import off_loop_write
from pemf_backend.database.treatment_history_db import SEANS_DURUMU_ACIL_DURDURMA, TreatmentHistoryDB
from pemf_backend.device import estop_latch
from pemf_backend.session import coil_record, coil_run_tracker

from pemf_testkit.loop_one_turn import bir_tur_kos
from pemf_testkit.shared.KT1b_two_starts_per_coil_time_Y402 import _govde, _parametreler, ortam  # noqa: F401

_KEDI = {"patient_id": "u-pamuk", "patient_name": "Pamuk", "operator_name": "Dr. Ayşe", "operator_email": "ayse@k.tr"}


@pytest.fixture
def o(ortam, monkeypatch):  # noqa: F811
    ortam.haber = []
    monkeypatch.setattr(api, "_bildir", lambda metin, tur="info", meta=None: ortam.haber.append((tur, metin("tr"))))
    monkeypatch.setattr(api, "_STM_BASLATMA_YANIT_BEKLEME_S", 0.0)
    yield ortam
    estop_latch.sifirla()


def _bas(o, bobin, hasta=_KEDI, sure=1200, hz=100, **ek):
    govde = {"start": True, "freq": hz, "duty": 25, "phase": 0, "duration": sure, **(hasta or {}), **ek}
    r = o.c.post(f"/api/coil/{bobin}/control", json=govde)
    assert r.status_code == 200 and r.json()["status"] == "success", r.text[:300]
    _kuyruk()
    return coil_record.open_records()[-1].sid if coil_record.open_records() else None


def _kuyruk(sn=20):
    """Kayıt kuyruğundaki işler bitsin (sürüş beklemez, test bekler)."""
    bitti = threading.Event()
    off_loop_write.arka_planda(bitti.set)
    assert bitti.wait(sn)


def _dur(o, bobin):
    r = o.c.post(f"/api/coil/{bobin}/control", json={"start": False})
    assert r.status_code == 200 and r.json()["status"] == "success"
    _kuyruk()


def _satirlar(o) -> list:
    return sorted(o.db.get_session_history(limit=50), key=lambda s: s["id"])


def _tek(o) -> dict:
    (satir,) = _satirlar(o)
    return satir


def _durum(o) -> list:
    return [s["session_status"] for s in _satirlar(o)]


def _bekle(kosul, sn=5.0):
    son = time.monotonic() + sn
    while time.monotonic() < son:
        if kosul():
            return True
        time.sleep(0.02)
    return False


def _neden(o, sid) -> str:
    return _parametreler(o.db, sid).get("durdurma_nedeni", {}).get("value", "")


def _acik_kosu(o, sid) -> int:
    return sum(k["ended_epoch"] is None for k in o.db.get_session_coil_runs(sid))


# ── yazılır ──
def test_drive_with_a_patient_opens_a_record_and_the_stop_closes_it(o):
    sid = _bas(o, 1)
    satir = _tek(o)
    assert (satir["id"], satir["session_status"], satir["patient_name"], satir["treatment_mode"]) == (
        sid, "active", "Pamuk", "Manuel",
    )  # fmt: skip
    assert satir["operator_name"] == "Dr. Ayşe" and not api._active_session.get("is_active")
    _dur(o, 1)
    assert _durum(o) == ["stopped"]  # süresi dolmadı
    with o.db._get_connection() as c:
        bas, son = c.execute("SELECT started_epoch, ended_epoch FROM treatment_sessions").fetchone()
    (kosu,) = o.db.get_session_coil_runs(sid)
    assert (int(kosu["coil_id"]), kosu["frequency_hz"], kosu["duty_percent"]) == (1, 100, 25)
    assert (bas, son) == pytest.approx((kosu["started_epoch"], kosu["ended_epoch"]), abs=0.05)
    p = _parametreler(o.db, sid)
    assert p["planlanan_sure_dk"]["value"] == "20" and p["baslatma_turu"]["value"] == "bobin"
    assert coil_record.open_records() == []


@pytest.mark.parametrize("hasta", [None, {"patient_name": "   "}])
def test_drive_without_a_patient_is_not_recorded(o, hasta):
    assert _bas(o, 1, hasta) is None
    _dur(o, 1)
    assert _satirlar(o) == [] and o.haber == []


def test_overlapping_coils_are_one_record_that_ends_with_the_last_coil(o):
    a = _bas(o, 1, sure=600)
    assert _bas(o, 2, sure=1800, hz=50) == a
    _dur(o, 1)
    assert _durum(o) == ["active"] and _acik_kosu(o, a) == 1
    time.sleep(0.3)
    _dur(o, 2)
    with o.db._get_connection() as c:
        son = c.execute("SELECT ended_epoch FROM treatment_sessions").fetchone()[0]
    bitis = {int(k["coil_id"]): k["ended_epoch"] for k in o.db.get_session_coil_runs(a)}
    assert son == pytest.approx(bitis[2], abs=0.05) and bitis[2] - bitis[1] > 0.25
    assert _durum(o) == ["stopped"] and _acik_kosu(o, a) == 0
    p = _parametreler(o.db, a)
    assert p["planlanan_sure_dk"]["value"] == "30"
    ayar = api.bobin_ayarlari.oku(p)
    assert [(b["coil_id"], b["frequency"], b["duration_minutes"]) for b in ayar] == [(1, 100, 10), (2, 50, 30)]
    assert _bas(o, 1) != a  # hepsi durduktan sonraki sürüş yeni kayıttır


def test_another_patient_is_another_record(o):
    a, b = _bas(o, 1), _bas(o, 2, {"patient_name": "Boncuk"})
    assert a != b and [s["patient_name"] for s in _satirlar(o)] == ["Pamuk", "Boncuk"]
    _dur(o, 2)
    assert _durum(o) == ["active", "stopped"]


def test_new_values_for_a_running_coil_stay_in_the_same_record(o):
    a = _bas(o, 1, hz=100)
    assert _bas(o, 1, hz=50, sure=1) == a
    o.saat[0] += 5
    o.hc._tick()
    assert _bekle(lambda: _durum(o) == ["completed"])  # değer değiştirmek «erken durduruldu» sayılmaz
    assert [k["frequency_hz"] for k in o.db.get_session_coil_runs(a)] == [100, 50]


@pytest.mark.parametrize("yol", ["/api/coil/1/control", "/api/coil/batch"])
def test_new_values_sent_without_a_patient_still_reach_the_record(o, yol):
    """«Parametreleri Uygula» hastayı yazmaz: kayıt eski değerle sürerse verilen doz yanlış yazılırdı."""
    sid = _bas(o, 1, hz=100)
    govde = {"start": True, "freq": 50, "duty": 30, "phase": 0, "duration": 600, "coil_ids": [1]}
    assert o.c.post(yol, json=govde).status_code == 200
    _kuyruk()
    kosular = o.db.get_session_coil_runs(sid)
    assert [(k["frequency_hz"], k["duty_percent"]) for k in kosular] == [(100, 25), (50, 30)] and _acik_kosu(
        o, sid
    ) == 1
    assert len(_satirlar(o)) == 1


def test_batch_start_is_recorded_too(o):
    r = o.c.post(
        "/api/coil/batch", json={"coil_ids": [1, 2], "start": True, "freq": 100, "duty": 25, "duration": 600, **_KEDI}
    )
    _kuyruk()
    assert r.status_code == 200 and _acik_kosu(o, _tek(o)["id"]) == 2
    o.c.post("/api/coil/batch", json={"coil_ids": [1, 2], "start": False})
    _kuyruk()
    assert _durum(o) == ["stopped"]


# ── doğru nedenle kapanır ──
def test_time_is_up(o):
    sid = _bas(o, 1, sure=1)
    o.saat[0] += 5
    o.hc._tick()
    assert _bekle(lambda: _durum(o) == ["completed"]) and _acik_kosu(o, sid) == 0


def test_one_coil_stopped_early_means_the_record_was_stopped(o):
    _bas(o, 1, sure=1200)
    _bas(o, 2, sure=1)
    _dur(o, 1)
    o.saat[0] += 5
    o.hc._tick()
    assert _bekle(lambda: _durum(o) == ["stopped"])


def test_emergency_stop(o):
    o.c.post("/api/hardware/emergency_stop")  # kayıt yokken
    estop_latch.sifirla()
    sid = _bas(o, 1)
    o.c.post("/api/hardware/emergency_stop")
    assert _bekle(lambda: _neden(o, sid) == "operator_acil")  # durumdan sonra yazılır
    assert _durum(o) == [SEANS_DURUMU_ACIL_DURDURMA] and _acik_kosu(o, sid) == 0


def _olc(bobin, t):
    """Ölçüm döngüsünün biriktirdiği, henüz yazılmamış yarım dakika."""
    api._minute_acc[bobin] = {
        "t_sum": t,
        "t_min": t,
        "t_max": t,
        "n": 1,
        "t_n": 1,
        "i_sum": 0,
        "b_sum": 0,
        "amb_sum": 0,
    }


def test_emergency_stop_writes_the_unfinished_minute_to_the_open_record(o):
    """Son yarım dakikanın ölçümü koşu kapanmadan yazılır: acil durdurmadan hemen önceki sıcaklık kayıtta kalır."""
    sid = _bas(o, 1)
    _olc(1, 41.5)
    o.c.post("/api/hardware/emergency_stop")
    assert _bekle(lambda: _neden(o, sid) == "operator_acil")
    assert [s["temperature_c"] for s in o.db.get_sensor_samples(sid)] == [41.5]


def test_emergency_stop_without_an_open_record_leaves_the_measurements_alone(o):
    _olc(1, 41.5)
    o.c.post("/api/hardware/emergency_stop")
    _kuyruk()
    assert set(api._minute_acc) == {1} and api._sensor_sample_buffer == []
    api._minute_acc.clear()


def test_first_reason_stays(o):
    """ACİL DURDUR'dan sonra, kayıt kapanmadan kablo da çıktı."""
    sid = _bas(o, 1)
    for neden in ("manual", "stm_disconnected"):
        assert coil_record.set_reason(f"acil-durdurma:{neden}")
    _dur(o, 1)
    assert _neden(o, sid) == "operator_acil"


@pytest.mark.parametrize(
    ("olay", "veri", "neden"),
    [
        ("hardware.stm.disconnected", {}, "kart_koptu"),
        ("hardware.stm.watchdog_timeout", {"bosluk_ms": 2000}, "kart_zaman_asimi"),
        ("hardware.stm.watchdog_timeout", {"bosluk_ms": 600_000}, "uyku"),
    ],
)
def test_board_that_goes_away_closes_the_record_with_its_reason(o, monkeypatch, olay, veri, neden):
    monkeypatch.setattr(estop_latch, "mandalla", lambda *a, **k: None)
    sid = _bas(o, 1)
    api._handle_backend_event(types.SimpleNamespace(event_type=olay, data=veri))
    api._bobin_kayitlarini_denetle()  # süre bekçisinin turu
    assert _bekle(lambda: _neden(o, sid) == neden)
    assert _durum(o) == [SEANS_DURUMU_ACIL_DURDURMA] and _acik_kosu(o, sid) == 0


@pytest.mark.parametrize(
    ("yol", "govde"),
    [
        ("/api/session/stop", None),
        ("/api/hardware/command", {"command": "stop_coil", "params": {"coil_id": 1}}),
        ("/api/hardware/command", {"command": "start_coil", "params": {"coil_id": 1, "freq": 0}}),
        ("/api/hardware/command", {"command": "stop_all_coils", "params": {}}),
        ("/api/hardware/reset_pwm", None),
        ("/api/coil/1/control", {"start": True, "freq": 0}),
    ],
)
def test_every_other_way_of_stopping_the_coil_closes_the_record(o, yol, govde):
    sid = _bas(o, 1)
    assert o.c.post(yol, json=govde).status_code == 200
    assert _bekle(lambda: api._bobin_kayitlarini_denetle() or _durum(o) == ["stopped"]) and _acik_kosu(o, sid) == 0


@pytest.mark.parametrize("params", [{"command": "stop_coil"}, {"command": "start_coil", "freq": 0}])
def test_command_route_closes_the_run_at_once_not_at_the_next_watchdog_turn(o, params):
    sid = _bas(o, 1)
    govde = {
        "command": params["command"],
        "params": {"coil_id": 1, **{k: v for k, v in params.items() if k != "command"}},
    }
    assert o.c.post("/api/hardware/command", json=govde).status_code == 200
    _kuyruk()
    assert _durum(o) == ["stopped"] and _acik_kosu(o, sid) == 0


def test_board_that_had_already_stopped_the_coil_gives_the_end_and_the_reason(o, monkeypatch):
    """Kart sürüşü kesmiş ama olayı henüz gelmemişken Durdur'a basıldı: bitiş ve neden kartınkidir."""
    sid = _bas(o, 1)
    kesti = time.monotonic()
    monkeypatch.setattr(api, "_kart_kestiyse", lambda *_a: (kesti, "kart_zaman_asimi"))
    time.sleep(0.4)
    _dur(o, 1)
    assert _neden(o, sid) == "kart_zaman_asimi"
    with o.db._get_connection() as c:
        son = c.execute("SELECT ended_epoch FROM treatment_sessions").fetchone()[0]
    assert time.time() - son > 0.35


def test_board_that_refuses_the_commands(o):
    sid = _bas(o, 1)
    assert api._stm_red_aktif_seansi_durdur("STM_NACK: CRC") is False  # seans yok
    _dur(o, 1)
    assert _durum(o) == [SEANS_DURUMU_ACIL_DURDURMA] and _neden(o, sid) == "kart_reddetti"


def test_drive_without_a_time_limit_has_no_planned_time_and_counts_as_stopped(o, caplog):
    sid = _bas(o, 1, sure=0)
    assert "planlanan_sure_dk" not in _parametreler(o.db, sid) and "plani yazilamadi" not in caplog.text
    _dur(o, 1)
    assert _durum(o) == ["stopped"]


def test_patient_known_only_by_id(o):
    _bas(o, 1, {"patient_id": "u-1"})
    assert _durum(o) == ["active"]


def test_fault_while_closing_the_program_does_not_stop_the_session_record(o, monkeypatch, caplog):
    assert o.c.post("/api/session/start", json=_govde([1])).status_code == 200
    monkeypatch.setattr(api, "_bobin_kayitlarini_bitir", lambda *_a: 1 / 0)
    api.kapanis_seans_kaydini_kapat(api.kapanis_seansi_pasife_al())
    assert _durum(o) == ["interrupted"] and "bobin kaydi kapatilamadi" in caplog.text


def test_program_that_closes(o):
    _bas(o, 1)
    assert api.kapanis_seansi_pasife_al() is None  # seans yok
    api.kapanis_seans_kaydini_kapat(None)
    assert _durum(o) == ["interrupted"]


def test_program_that_crashes(o, tmp_path):
    sid = _bas(o, 1)
    api._bobin_kaydi_son_gorulme()
    assert "son_gorulme_epoch" in _parametreler(o.db, sid)
    yeniden = TreatmentHistoryDB(tmp_path)  # açılış kurtarması
    assert [s["session_status"] for s in yeniden.get_session_history(limit=5)] == ["ABORTED_DUE_TO_POWER"]
    assert all(k["ended_epoch"] for k in yeniden.get_session_coil_runs(sid))


def test_coil_with_its_own_timer_is_closed_after_its_time(o, monkeypatch):
    """ESP bobininin sürüş durumu sunucuda yoktur: planlanan süresi dolunca, o anla kapanır."""
    kim = coil_record.Subject("", "Pamuk", "", lambda: ("", ""))
    an = (time.time() - 100, time.monotonic() - 100)
    deger = {"frequency": 10, "duty": 25, "phase": 0, "duration_minutes": 1}
    sid = coil_record.start(kim, 8, deger, 60, "esp", an)
    api._bobin_kayitlarini_denetle()
    assert _bekle(lambda: _durum(o) == ["completed"])
    (kosu,) = o.db.get_session_coil_runs(sid)
    assert kosu["duration_seconds"] == pytest.approx(60, abs=1)
    coil_record.start(kim, 8, deger, 60, "esp", (time.time(), time.monotonic()))
    api._bobin_kayitlarini_denetle()
    _kuyruk()
    assert _durum(o) == ["completed", "active"]  # süresi dolmadı
    assert api._bobin_kayitlarini_bitir("kapanis") == {}


@pytest.mark.parametrize("yol", ["/api/coil/8/control", "/api/coil/batch"])
def test_esp_coil_is_recorded_too(o, monkeypatch, yol):
    monkeypatch.setenv("PEMF_ESP_ENABLED", "1")
    govde = {"start": True, "freq": 10, "duty": 25, "duration": 600, "coil_ids": [8], **_KEDI}
    assert o.c.post(yol, json=govde).status_code == 200
    _kuyruk()
    assert _durum(o) == ["active"] and o.db.get_session_coil_runs(_tek(o)["id"])[0]["hw_type"] == "esp"


# ── seansla birlikte ──
def test_coil_started_during_a_session_belongs_to_the_session(o):
    assert o.c.post("/api/session/start", json=_govde([1, 2])).status_code == 200
    assert _bas(o, 3) is None
    assert len(_satirlar(o)) == 1 and _acik_kosu(o, _tek(o)["id"]) == 3
    assert bir_tur_kos(api._sensor_persistence_loop) == (1, [])


def test_new_values_for_a_coil_of_the_session_are_written_to_the_session(o):
    assert o.c.post("/api/session/start", json=_govde([1, 2])).status_code == 200
    assert _bas(o, 1, hz=50) is None
    kosular = [k for k in o.db.get_session_coil_runs(_tek(o)["id"]) if int(k["coil_id"]) == 1]
    assert [k["frequency_hz"] for k in kosular] == [100, 50] and kosular[-1]["ended_epoch"] is None


def test_session_takes_over_and_the_coil_outside_it_keeps_being_recorded(o):
    tek = _bas(o, 3, hz=50)
    assert o.c.post("/api/session/start", json=_govde([1, 2])).status_code == 200
    assert _durum(o) == ["interrupted", "active"] and _acik_kosu(o, tek) == 0
    seans = _satirlar(o)[1]["id"]
    assert {(int(k["coil_id"]), k["frequency_hz"]) for k in o.db.get_session_coil_runs(seans)} == {
        (1, 100),
        (2, 100),
        (3, 50),
    }
    o.c.post("/api/session/stop")
    assert _durum(o) == ["interrupted", "stopped"] and _acik_kosu(o, seans) == 0


def test_session_that_includes_the_running_coil(o):
    tek = _bas(o, 1)
    assert o.c.post("/api/session/start", json=_govde([1, 2])).status_code == 200
    assert _durum(o) == ["interrupted", "active"]
    seans = _satirlar(o)[1]["id"]
    assert (_acik_kosu(o, tek), _acik_kosu(o, seans), len(o.db.get_session_coil_runs(seans))) == (0, 2, 2)


def _araya_gir(monkeypatch, is_):
    """Seans başlatma bobin kaydının kapanmasını beklerken (veritabanı meşgul) `is_` olur; bir kez."""
    asil, bir = api._bobin_kayitlarini_bitir, []

    def _bitir(neden):
        r = asil(neden)
        if not bir:
            bir.append(1)
            is_()
        return r

    monkeypatch.setattr(api, "_bobin_kayitlarini_bitir", _bitir)


def test_stop_and_a_new_session_while_the_first_start_waits_for_the_record(o, monkeypatch):
    """Bayat başlatma isteği yeni seansın koşularını kapatmaz, durmuş bobini ona «sürüyor» diye yazmaz (DZ-2)."""

    def _durdur_ve_yeni_seans():
        assert o.c.post("/api/session/stop").json()["status"] == "success"
        assert o.c.post("/api/session/start", json=_govde([4, 5])).json()["status"] == "success"

    _bas(o, 3, hz=50)
    _araya_gir(monkeypatch, _durdur_ve_yeni_seans)
    r = o.c.post("/api/session/start", json=_govde([1, 2]))
    assert r.json()["status"] == "cancelled"
    _kuyruk()
    assert sorted(k for k, v in o.hc.coils_state.items() if v["is_running"]) == [4, 5]
    acik = [int(k["coil_id"]) for k in o.db.get_session_coil_runs(_satirlar(o)[-1]["id"]) if k["ended_epoch"] is None]
    assert sorted(acik) == [4, 5] and _durum(o) == ["interrupted", "cancelled", "active"]


@pytest.mark.parametrize("sure", [1200, 0])
@pytest.mark.parametrize("nerede", ["bekleme", "park"])
def test_session_that_never_started_does_not_leave_the_running_coil_unrecorded(o, monkeypatch, nerede, sure):
    """Başlatma yarıda kaldı (bobinine durdurma geldi / bütün bobinleri 0 Hz): seans dışındaki bobin sürüyor, kalanı yeni kayda yazılır."""
    _bas(o, 3, hz=50, sure=sure)
    _bas(o, 4)
    govde = _govde([1, 2])
    if nerede == "bekleme":
        _araya_gir(monkeypatch, lambda: (_durdur_sessiz(o, 1), _durdur_sessiz(o, 4)))
    else:
        govde.update(frequency=0)
        _araya_gir(monkeypatch, lambda: _durdur_sessiz(o, 4))
    assert o.c.post("/api/session/start", json=govde).status_code in (409, 503)
    _kuyruk()
    assert _durum(o) == ["interrupted", "cancelled", "active"] and not api._active_session["is_active"]
    son = _satirlar(o)[-1]
    (kosu,) = o.db.get_session_coil_runs(son["id"])
    assert (int(kosu["coil_id"]), kosu["frequency_hz"], kosu["ended_epoch"], son["patient_name"]) == (
        3,
        50,
        None,
        "Pamuk",
    )
    assert ("planlanan_sure_dk" in _parametreler(o.db, son["id"])) is bool(sure)
    _dur(o, 3)
    assert _durum(o)[-1] == "stopped" and not coil_record.busy()


def _durdur_sessiz(o, bobin):
    assert o.c.post(f"/api/coil/{bobin}/control", json={"start": False}).status_code == 200


def test_coil_that_stops_while_the_session_takes_over_is_not_written_as_running(o, monkeypatch):
    _bas(o, 3)
    _araya_gir(monkeypatch, lambda: o.hc.update_coil(3, 0, 0, 0, 0, start=False))
    assert o.c.post("/api/session/start", json=_govde([1, 2])).status_code == 200
    assert {int(k["coil_id"]) for k in o.db.get_session_coil_runs(_satirlar(o)[-1]["id"])} == {1, 2}


def test_ai_pro_takes_over(o, monkeypatch, caplog):
    _bas(o, 1)
    api.start_ai_session(100, 25, 20, list(range(1, 8)), mode="AI Pro (kedi)", tur="ai_pro")
    assert _durum(o)[0] == "interrupted" and coil_record.busy() is False
    monkeypatch.setattr(api, "_bobin_kayitlarini_bitir", lambda *_a: 1 / 0)
    api.start_ai_session(100, 25, 20, list(range(1, 8)), mode="AI Pro (kedi)", tur="ai_pro")
    assert "bobin kaydi kapatilamadi" in caplog.text and api._active_session["is_active"]


# ── sürüş ve durdurma kaydı beklemez ──
def test_record_that_cannot_be_opened_does_not_stop_the_drive_and_is_told(o, monkeypatch):
    monkeypatch.setattr(api, "_kayit_db_hazir", lambda: (False, "disk dolu"))
    assert _bas(o, 1) is None and o.hc.coils_state[1]["is_running"]
    assert [t for t, _ in o.haber] == ["warning"] and "Bobin 1" in o.haber[0][1] and "Geçmiş" in o.haber[0][1]
    _dur(o, 1)
    assert not o.hc.coils_state[1]["is_running"] and _satirlar(o) == []


def test_database_error_is_told(o, monkeypatch):
    monkeypatch.setattr(o.db, "start_session", lambda *a, **k: 1 / 0)
    assert _bas(o, 1) is None and o.hc.coils_state[1]["is_running"] and len(o.haber) == 1


def test_run_that_cannot_be_written_leaves_a_cancelled_row_not_a_finished_one(o, monkeypatch):
    monkeypatch.setattr(o.db, "start_coil_run", lambda *a, **k: None)
    assert _bas(o, 1) is None and _durum(o) == ["cancelled"] and len(o.haber) == 1


def test_drive_does_not_wait_for_the_record_at_all(o, monkeypatch):
    """Sınırlı bekleyen yol da kullanılmaz: kayıt yalnız arka plan kuyruğuna girer."""
    bekleyen = []
    for ad in ("calistir", "sirada_calistir"):
        monkeypatch.setattr(off_loop_write, ad, lambda *a, _ad=ad, **k: bekleyen.append(_ad))
    _bas(o, 1)
    assert bekleyen == [] and _durum(o) == ["active"]


def test_slow_database_delays_neither_the_drive_nor_the_stop(o, monkeypatch):
    birak = threading.Event()
    asil = o.db.start_session
    monkeypatch.setattr(o.db, "start_session", lambda *a, **k: birak.wait(20) and asil(*a, **k))
    monkeypatch.setitem(globals(), "_kuyruk", lambda *_a: None)
    t0 = time.monotonic()
    _bas(o, 1)
    assert o.hc.coils_state[1]["is_running"]
    _dur(o, 1)
    assert time.monotonic() - t0 < 10 and not o.hc.coils_state[1]["is_running"] and _satirlar(o) == []
    birak.set()
    assert _bekle(lambda: _durum(o) == ["stopped"]) and o.haber == []  # kayıt sonradan, eksiksiz


def test_stop_that_arrives_while_the_board_is_answering_closes_the_run(o, monkeypatch):
    """Kartın yanıtı en çok yarım saniye beklenir; o arada durdurulan bobinin koşusu açık kalmaz."""

    async def _yanit(coil_id, *_a):
        o.hc.update_coil(coil_id, 0, 0, 0, 0, start=False)
        api._bobin_kosusunu_kapat(coil_id)
        return ""

    monkeypatch.setattr(api, "_stm_baslatma_kart_yaniti", _yanit)
    _bas(o, 1)
    assert _durum(o) == ["stopped"] and _acik_kosu(o, _tek(o)["id"]) == 0


def test_identity_is_the_proven_one(o, monkeypatch):
    monkeypatch.setattr("pemf_backend.security.auth.cozumlenmis_operator", lambda istek, beyan="": "")
    _bas(o, 1)
    assert not _tek(o)["operator_email"]


def test_session_that_starts_while_the_record_is_still_waiting(o, monkeypatch):
    """Kayıt kuyrukta beklerken başlayan seans: ayrı kayıt açılmaz, seansın koşusu bozulmaz, dışındaki bobin de seansa yazılır."""
    birak = threading.Event()
    off_loop_write.arka_planda(birak.wait, 20)
    with monkeypatch.context() as m:
        m.setitem(globals(), "_kuyruk", lambda *_a: None)
        _bas(o, 1)
        _bas(o, 3, hz=50)
        assert coil_record.busy()
        assert o.c.post("/api/session/start", json=_govde([1, 2])).status_code == 200
    birak.set()
    _kuyruk()
    assert _durum(o) == ["active"] and not coil_record.busy()
    assert not [h for h in o.haber if h[0] == "warning"]
    assert _acik_kosu(o, _tek(o)["id"]) == 3


@pytest.mark.parametrize("nerede", ["upsert_patient", "record_session_event"])
def test_side_write_that_fails_never_leaves_an_orphan_row(o, monkeypatch, nerede):
    def _patla(*_a, **_k):
        raise RuntimeError("disk")

    monkeypatch.setattr(o.db, nerede, _patla)
    _bas(o, 1)
    assert _durum(o) == ["active"] and o.haber == []
    _dur(o, 1)
    assert _durum(o) == ["stopped"]


def test_stop_that_arrives_before_the_plan_is_written_is_not_told_as_a_missing_record(o, monkeypatch, caplog):
    """ACİL DURDUR koşuyu, kuyruk planı yazmadan hemen önce kapatır: kayıt doğrudur, «yazılamadı» denmez (DZ-3)."""
    asil = coil_record._save_plan

    def _araya(kayit):
        coil_record.set_reason("acil-durdurma:manual")
        coil_run_tracker._finish_coil_run_govde(1)
        asil(kayit)

    monkeypatch.setattr(coil_record, "_save_plan", _araya)
    _bas(o, 1)
    assert _durum(o) == [SEANS_DURUMU_ACIL_DURDURMA] and o.haber == [] and "plani yazilamadi" not in caplog.text


def test_plan_that_cannot_be_written_is_in_the_log_and_the_record_goes_on(o, monkeypatch, caplog):
    monkeypatch.setattr(coil_record, "_save_plan", lambda _k: 1 / 0)
    _bas(o, 1)
    assert _durum(o) == ["active"] and o.haber == [] and "bobin kaydinin plani yazilamadi" in caplog.text


def test_record_that_cannot_be_closed_is_in_the_log(o, monkeypatch, caplog):
    _bas(o, 1)
    monkeypatch.setattr(coil_record, "_close_row", lambda *_a: 1 / 0)
    _dur(o, 1)
    assert "bobin kaydi kapatilamadi" in caplog.text


# ── ölçümler ──
def test_measurements_go_to_the_record_of_their_own_run(o):
    a, b = _bas(o, 1), _bas(o, 2, {"patient_name": "Boncuk"})
    _olc(1, 30.0)
    _olc(2, 40.0)
    _dur(o, 1)
    assert [s["temperature_c"] for s in o.db.get_sensor_samples(a)] == [30.0]
    _dur(o, 2)
    assert [s["temperature_c"] for s in o.db.get_sensor_samples(b)] == [40.0]
    assert api._sensor_sample_buffer == []


def test_only_the_recorded_coil_is_measured_while_there_is_no_session(o):
    """Ölçüm döngüsü seans yokken de birikir ama yalnız kaydı açık bobin için: kayıtsız sürüşün ölçümü başka kayda sızmaz."""
    sid = _bas(o, 6)
    _bas(o, 7, None)
    simdi = time.monotonic()
    with api._live_state_lock:
        for bobin in (6, 7):
            api._live_state["coils"][bobin - 1].update(running=True, objectTemp=31.0)
            api._coil_last_telemetry[bobin - 1] = simdi
    assert bir_tur_kos(api._sensor_persistence_loop) == (1, [])
    assert set(api._minute_acc) == {6} and "son_gorulme_epoch" in _parametreler(o.db, sid)
    api._minute_acc.clear()


def test_watchdog_closes_what_was_left_open_and_survives_a_fault(o, monkeypatch):
    _bas(o, 1)
    o.hc.stop_all_coils()
    assert bir_tur_kos(api._session_duration_watchdog)[0] == 1
    _kuyruk()
    assert _durum(o) == ["stopped"]
    soylenen = []
    monkeypatch.setattr(api, "_dongu_hatasini_bildir", soylenen.append)
    monkeypatch.setattr(api, "_bobin_kayitlarini_denetle", lambda: 1 / 0)
    assert bir_tur_kos(api._session_duration_watchdog)[0] == 1 and len(soylenen) == 1


def test_reason_marks_do_nothing_without_a_record(o):
    assert coil_record.set_reason("acil-durdurma:manual") is False and api._bobin_kayitlarini_bitir("kapanis") == {}
    coil_run_tracker._finish_coil_run(5)
    assert bir_tur_kos(api._sensor_persistence_loop) == (1, [])
    api._bobin_kayitlarini_denetle()
    assert _satirlar(o) == []
